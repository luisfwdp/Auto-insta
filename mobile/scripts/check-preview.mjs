import assert from "node:assert/strict";

const origin = new URL(process.env.EXPO_PUBLIC_PING_CHAT_URL);
assert.equal(origin.protocol, "https:", "Set an HTTPS staging origin");
assert.equal(origin.pathname, "/", "Set an origin without a path");
assert.ok(!origin.username && !origin.password && !origin.search && !origin.hash, "Set an origin without credentials or parameters");
assert.ok(!["pingchatbr.app", "www.pingchatbr.app", "auto-insta-pi.vercel.app"].includes(origin.hostname), "Use the isolated staging backend");

async function request(path, init) {
  return fetch(new URL(path, origin), {
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    ...init,
  });
}

const [session, auth, health] = await Promise.all([
  request("/api/mobile/session"),
  request("/api/mobile/auth/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }),
  request("/api/health"),
]);
assert.equal(session.status, 401, "The staging session endpoint should reject an unauthenticated request");
assert.equal((await session.json()).success, false, "Expect the Ping Chat session response");
assert.equal(auth.status, 400, "The login endpoint should reach validation with Redis connected");
assert.equal((await auth.json()).success, false, "Expect the Ping Chat login response");
const { checks } = await health.json();
assert.equal(checks?.database?.status, "ok", "The staging Postgres check should pass");
assert.equal(checks?.redis?.status, "ok", "The staging Redis check should pass");

console.log("The staging API passed the mobile session, login validation, Postgres and Redis checks.");
