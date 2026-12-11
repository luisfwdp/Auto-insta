import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import pg from "pg";

const origin = new URL(process.env.PING_CHAT_SMOKE_ORIGIN ?? "http://127.0.0.1:3108");
const database = new URL(process.env.TEST_DATABASE_URL ?? "postgresql://localhost/ping_chat_smoke");
const mailbox = process.env.PING_CHAT_SMOKE_MAILBOX;
const hash = (value, encoding = "hex") => createHash("sha256").update(value).digest(encoding);

if (!["http:", "https:"].includes(origin.protocol) || !["127.0.0.1", "localhost"].includes(origin.hostname) ||
  !["127.0.0.1", "localhost"].includes(database.hostname) || !mailbox) {
  throw new Error("The mobile smoke test requires a loopback Next.js server, throwaway local Postgres, and a local mail capture file.");
}

const request = (path, { token, cookie, workspaceId, method = "GET", body } = {}) => fetch(new URL(path, origin), {
  method, redirect: "manual", headers: {
    Origin: new URL(process.env.NEXTAUTH_URL ?? origin.href).origin,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(cookie ? { Cookie: cookie } : {}),
    ...(workspaceId ? { "x-cria-workspace-id": workspaceId } : {}),
    ...(body ? { "Content-Type": "application/json" } : {}),
  },
  body: body ? JSON.stringify(body) : undefined,
});
async function json(path, options, status = 200) {
  const response = await request(path, options);
  assert.equal(response.status, status, `${options?.method ?? "GET"} ${path}`);
  return (await response.json()).data;
}

test("Auth.js to mobile handoff and bidirectional shared API parity", async () => {
  const db = new pg.Client({ connectionString: database.toString() });
  await db.connect();
  const ownerId = process.env.PING_CHAT_SMOKE_OWNER_ID ?? randomUUID();
  const ownerEmail = `mobile-owner-${ownerId}@example.test`;
  const memberId = process.env.PING_CHAT_SMOKE_MEMBER_ID ?? randomUUID();
  const memberEmail = `mobile-member-${memberId}@example.test`;
  const otherId = randomUUID();
  const workspaces = [randomUUID(), randomUUID()];
  const accounts = [randomUUID(), randomUUID()];
  const assetId = randomUUID();

  async function handoff(email, otherBrowserCookie) {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = hash(verifier, "base64url");
    await json("/api/mobile/auth/request", { method: "POST", body: { email, challenge, variant: "preview" } }, 202);
    const messages = (await readFile(mailbox, "utf8")).trim().split("\n").map(line => JSON.parse(line));
    const emailText = messages.findLast(message => message.to === email)?.text;
    assert.ok(emailText, "The real Auth.js provider passed the email to the local capture");
    const href = emailText.match(/https?:\/\/[^\s]+\/api\/mobile\/auth\/confirm\?[^\s]+/)?.[0];
    assert.ok(href, "Email contains a mobile confirmation link");
    const magicLink = new URL(href);
    const callback = new URL(magicLink.searchParams.get("callbackUrl"));
    assert.equal(callback.pathname, "/api/mobile/auth/complete");
    assert.equal(callback.searchParams.get("challenge"), challenge);
    assert.match(callback.searchParams.get("attempt") ?? "", /^[A-Za-z0-9_-]{43}$/);
    const verificationTokens = async () => Number((await db.query(
      'SELECT count(*) AS count FROM "VerificationToken" WHERE identifier = $1', [email],
    )).rows[0].count);
    assert.equal(await verificationTokens(), 1);
    for (const method of ["HEAD", "GET", "GET"]) {
      const preview = await fetch(magicLink, { method, redirect: "manual" });
      assert.equal(preview.status, 200);
      assert.equal(preview.headers.get("location"), null);
      assert.equal(preview.headers.get("set-cookie"), null);
      assert.match(preview.headers.get("cache-control") ?? "", /no-store/);
      assert.equal(preview.headers.get("referrer-policy"), "strict-origin");
      assert.match(preview.headers.get("content-security-policy") ?? "", /form-action 'self'/);
      if (method === "GET") {
        const page = await preview.text();
        assert.match(page, /<meta name="referrer" content="strict-origin">/);
        assert.match(page, /<form method="post">/);
      }
    }
    const outside = await fetch(magicLink, {
      method: "POST", headers: { Origin: "https://example.test" }, redirect: "manual",
    });
    assert.equal(outside.status, 403);
    const unrelatedCallback = new URL(magicLink);
    unrelatedCallback.searchParams.set("callbackUrl", new URL("/dashboard", magicLink).href);
    const unrelated = await fetch(unrelatedCallback, {
      method: "POST", headers: { Origin: magicLink.origin }, redirect: "manual",
    });
    assert.equal(unrelated.status, 400);
    assert.equal(unrelated.headers.get("location"), null);
    assert.equal(await verificationTokens(), 1);

    const confirmed = await fetch(magicLink, {
      method: "POST", headers: { Origin: magicLink.origin }, redirect: "manual",
    });
    assert.equal(confirmed.status, 303);
    const verification = new URL(confirmed.headers.get("location"));
    assert.equal(verification.origin, magicLink.origin);
    assert.equal(verification.pathname, "/api/auth/callback/resend");
    const verified = await request(verification.pathname + verification.search);
    assert.equal(verified.status, 302);
    assert.equal(await verificationTokens(), 0);
    const location = new URL(verified.headers.get("location"));
    assert.equal(location.origin, callback.origin);
    assert.equal(location.pathname + location.search, callback.pathname + callback.search);
    const cookie = verified.headers.getSetCookie().find(line => /^(?:__Secure-)?authjs\.session-token=/.test(line))?.split(";")[0];
    assert.ok(cookie, "Auth.js issued a real browser session");
    if (otherBrowserCookie) {
      assert.equal((await request(callback.pathname + callback.search, { cookie: otherBrowserCookie })).status, 401);
    }
    const wrongVariant = new URLSearchParams(callback.search);
    wrongVariant.set("variant", "production");
    assert.equal((await request(`${callback.pathname}?${wrongVariant}`, { cookie })).status, 401);
    const completions = await Promise.all([1, 2].map(() => request(callback.pathname + callback.search, { cookie })));
    assert.deepEqual(completions.map(response => response.status), [200, 200]);
    assert.match(completions[0].headers.get("cache-control") ?? "", /no-store/);
    const codes = await Promise.all(completions.map(async response =>
      (await response.text()).match(/pingchatmobile\.preview:\/\/auth\?code=([A-Za-z0-9_-]{43})/)?.[1]));
    const [code, duplicate] = codes;
    assert.ok(code, "The server returned a device handoff link");
    assert.equal(duplicate, code, "Repeated browser completions must return the same code");
    const exchange = (candidate) => request("/api/mobile/auth/exchange", { method: "POST", body: { code, verifier: candidate } });
    assert.equal((await exchange(randomBytes(32).toString("base64url"))).status, 401);
    const attempts = await Promise.all([exchange(verifier), exchange(verifier)]);
    assert.deepEqual(attempts.map(item => item.status).sort(), [200, 401]);
    const issued = (await attempts.find(item => item.ok).json()).data;
    assert.match(issued.token, /^pingmobile\.[A-Za-z0-9_-]{43}$/);
    assert.ok(Date.parse(issued.expires) > Date.now());
    return { cookie, token: issued.token };
  }

  try {
    await db.query('INSERT INTO "User" (id, email, "emailVerified", "updatedAt") VALUES ($1, $2, now(), now()), ($3, $4, now(), now()), ($5, $6, now(), now())',
      [ownerId, ownerEmail, memberId, memberEmail, otherId, `mobile-other-${otherId}@example.test`]);
    await db.query('INSERT INTO "Workspace" (id, name, "ownerId", "updatedAt") VALUES ($1, $2, $3, now()), ($4, $5, $6, now())',
      [workspaces[0], "Equipe de teste", ownerId, workspaces[1], "Outra equipe", otherId]);
    await db.query('INSERT INTO "WorkspaceMember" (id, "workspaceId", "userId", role) VALUES ($1, $2, $3, \'OWNER\'), ($4, $2, $5, \'MEMBER\'), ($6, $7, $8, \'OWNER\')',
      [randomUUID(), workspaces[0], ownerId, randomUUID(), memberId, randomUUID(), workspaces[1], otherId]);
    await db.query('INSERT INTO "InstagramAccount" (id, "workspaceId", "instagramId", username, "accessToken", "updatedAt") VALUES ($1, $2, $1, $3, \'fixture\', now()), ($4, $5, $4, $6, \'fixture\', now())',
      [accounts[0], workspaces[0], "mobile_smoke", accounts[1], workspaces[1], "outside_mobile_smoke"]);
    await db.query('INSERT INTO "PublishingAsset" (id, "workspaceId", filename, "storagePath", "mimeType", "mediaType", "byteSize", status, "updatedAt") VALUES ($1, $2, \'fixture.jpg\', $1, \'image/jpeg\', \'IMAGE\', 1, \'READY\', now())',
      [assetId, workspaces[0]]);

    await json("/api/mobile/session", {}, 401);
    const invalidCallback = new URLSearchParams({ variant: "preview", challenge: randomBytes(32).toString("base64url"),
      attempt: randomBytes(32).toString("base64url") });
    assert.equal((await request(`/api/mobile/auth/complete?${invalidCallback}`)).status, 401);
    const owner = await handoff(ownerEmail);
    const browser = { cookie: owner.cookie };
    const mobile = { token: owner.token, workspaceId: workspaces[0] };
    const member = await handoff(memberEmail, owner.cookie);

    assert.equal((await json("/api/mobile/session", mobile)).workspace.id, workspaces[0]);
    assert.equal((await json("/api/mobile/session", { token: member.token })).workspace.role, "MEMBER");
    assert.equal((await json("/api/instagram/accounts", mobile)).instagramAccounts[0].id, accounts[0]);
    await json("/api/instagram/accounts", { ...mobile, workspaceId: workspaces[1] }, 401);
    const fingerprint = "pingmobile." + hash(owner.token.split(".")[1]);
    const stored = await db.query('SELECT "sessionToken" FROM "Session" WHERE "sessionToken" = $1', [fingerprint]);
    assert.equal(stored.rowCount, 1);
    const forgedCookie = owner.cookie.split("=")[0] + "=" + fingerprint;
    await json("/api/instagram/accounts", { cookie: forgedCookie }, 401);
    await json("/api/instagram/accounts", { token: fingerprint }, 401);

    const draft = { name: "Campanha criada na web", instagramAccountId: accounts[0], matchAnyPost: true,
      matchAnyWord: true, dmMessage: "Olá do teste.", isActive: false };
    await json("/api/automations", { token: member.token, method: "POST", body: draft }, 403);
    await json("/api/automations", { ...mobile, method: "POST", body: { ...draft, instagramAccountId: accounts[1] } }, 400);
    const campaign = await json("/api/automations", { ...browser, method: "POST", body: draft }, 201);
    assert.equal((await json("/api/automations", mobile)).find(item => item.id === campaign.id)?.name, draft.name);
    const automationPath = `/api/automations?id=${campaign.id}`;
    await json(automationPath, { ...mobile, method: "PATCH", body: { name: "Editada no mobile" } });
    assert.equal((await json("/api/automations", browser)).find(item => item.id === campaign.id)?.name, "Editada no mobile");
    await json(automationPath, { ...mobile, method: "DELETE" });
    assert.ok(!(await json("/api/automations", browser)).some(item => item.id === campaign.id));
    const second = await json("/api/automations", { ...mobile, method: "POST", body: draft }, 201);
    assert.ok((await json("/api/automations", browser)).some(item => item.id === second.id));
    await json(`/api/automations?id=${second.id}`, { ...browser, method: "DELETE" });
    assert.ok(!(await json("/api/automations", mobile)).some(item => item.id === second.id));

    const publication = await json("/api/publishing/publications", { ...browser, method: "POST", body: {
      instagramAccountId: accounts[0], type: "IMAGE_POST", assetIds: [assetId], timezone: "America/Sao_Paulo",
    } }, 201);
    assert.equal((await json("/api/publishing/publications", mobile)).find(item => item.id === publication.id)?.status, "DRAFT");
    const publicationPath = `/api/publishing/publications?id=${publication.id}`;
    await json(publicationPath, { ...mobile, method: "PATCH", body: { action: "schedule", scheduledFor: new Date(Date.now() + 86_400_000).toISOString() } });
    assert.equal((await json("/api/publishing/publications", browser)).find(item => item.id === publication.id)?.status, "SCHEDULED");
    await json(publicationPath, { ...mobile, method: "PATCH", body: { action: "cancel" } });
    assert.equal((await json("/api/publishing/publications", browser)).find(item => item.id === publication.id)?.status, "CANCELLED");

    const inviteToken = randomBytes(18).toString("base64url");
    await db.query(`INSERT INTO "WorkspaceInvitation" (id, "workspaceId", email, token, "expiresAt", "updatedAt")
        VALUES ($1, $2, $3, $4, now() + interval '1 day', now())`, [randomUUID(), workspaces[1], memberEmail, inviteToken]);
    const invitePath = "/api/workspace/invitations/accept";
    await json(invitePath, { token: owner.token, method: "POST", body: { token: inviteToken } }, 403);
    assert.equal((await json(invitePath, { token: member.token, method: "POST", body: { token: inviteToken } })).workspaceName, "Outra equipe");
    await json(invitePath, { token: member.token, method: "POST", body: { token: inviteToken } }, 404);

    const deletionPath = "/api/mobile/account-deletion";
    await json(deletionPath, { method: "POST" }, 401);
    await json(deletionPath, { ...mobile, method: "POST" }, 202);
    await json(deletionPath, { ...mobile, method: "POST" }, 202);
    const privacyEmails = (await readFile(mailbox, "utf8")).trim().split("\n").map(line => JSON.parse(line))
      .filter(item => item.to === "mobile-privacy@example.test" && item.text.includes(ownerId));
    assert.equal(privacyEmails.length, 1, "Account deletion reports acceptance only once per account");

    await json("/api/mobile/session", { ...mobile, method: "DELETE" });
    await json("/api/mobile/session", mobile, 401);
    assert.ok((await json("/api/instagram/accounts", browser)).instagramAccounts.length);
  } finally {
    const scoped = [workspaces[0], workspaces[1]];
    await db.query('DELETE FROM "ScheduledPublication" WHERE "workspaceId" = ANY($1)', [scoped]);
    await db.query('DELETE FROM "PublishingAsset" WHERE "workspaceId" = ANY($1)', [scoped]);
    await db.query('DELETE FROM "VerificationToken" WHERE identifier = ANY($1)', [[ownerEmail, memberEmail]]);
    await db.query('DELETE FROM "User" WHERE id = ANY($1)', [[ownerId, memberId, otherId]]);
    await db.end();
  }
});
