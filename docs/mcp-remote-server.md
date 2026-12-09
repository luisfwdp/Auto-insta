# PING CHAT remote MCP server

The remote MCP endpoint lets ChatGPT, Claude, and other compatible hosts manage PING CHAT
campaign drafts, scheduled publications, and Speed Post batches without receiving Instagram
passwords or Meta access tokens.

## Production URLs

- MCP Streamable HTTP: `https://www.pingchatbr.app/api/mcp`
- Protected resource metadata: `https://www.pingchatbr.app/.well-known/oauth-protected-resource/mcp`
- Authorization server metadata: `https://www.pingchatbr.app/.well-known/oauth-authorization-server`

The deployment URL is derived from `NEXTAUTH_URL`; use the matching host in staging.

## Authentication and isolation

The server implements OAuth Authorization Code with PKCE `S256`, dynamic client
registration, rotating refresh tokens, and revocation. Access and refresh credentials are
opaque; only SHA-256 hashes are stored. During consent, the signed-in PING CHAT user chooses
one workspace. Every tool then derives `workspaceId` from the grant and revalidates current
membership and role before serving the request.

Available scopes:

| Scope | Access |
| --- | --- |
| `accounts:read` | List Instagram accounts in the selected workspace |
| `campaigns:read` | List campaigns and read aggregate comment delivery |
| `campaigns:activate` | Approve activation of a reviewed comment campaign (ADMIN/OWNER, also requires `drafts:write`) |
| `drafts:write` | Create and preview inactive campaign drafts (ADMIN/OWNER) |
| `publishing:read` | List private media, scheduled posts, history, and batches |
| `publishing:write` | Create posts/batches and manage batches (ADMIN/OWNER) |

Removing a membership or downgrading it to `MEMBER` removes write tools on the next call.
Revoked and expired grants/tokens return `401` with RFC 9728 resource metadata discovery.

O [guia público de conexão](https://www.pingchatbr.app/docs/mcp) traz os passos de configuração e um pedido de campanha pronto para copiar.

## ChatGPT

In ChatGPT Plugins, add a custom MCP server and enter the `/api/mcp` URL. Choose OAuth when
prompted. ChatGPT discovers the authorization server, registers its public client, redirects
to PING CHAT for login/workspace consent, and completes PKCE. Keep approval enabled for every
write tool.

Reference: [OpenAI remote MCP documentation](https://developers.openai.com/api/docs/mcp).

## Claude

In Claude, open **Customize → Connectors → Add custom connector**, enter the `/api/mcp` URL,
and use the detected OAuth configuration. Choose **Register automatically** when Claude offers an
OAuth client option. Each user signs in and chooses their own workspace;
do not configure a shared API-key header.

Reference: [Claude custom connector documentation](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

## Safety properties

- The MCP never exposes Meta tokens, media signed URLs, contact PII, or database credentials.
- Campaign creation accepts a recent Instagram post or Reel URL, a keyword for a standalone DM, or
  an active Meta Story URL. Uploaded Instagram media is read through the connected account.
- Drafts remain inactive. Authorized MCP clients can activate a campaign for comments on one
  verified post after showing its preview and obtaining explicit approval of that revision.
  Other campaigns can be reviewed and activated in the authenticated dashboard.
- Publishing and Speed Post tools are declared as write actions; the host should request user
  approval before calling them.
- Trial Reels remain conditional on actual Meta/account eligibility.
- Inputs use the same Zod schemas and limits as the web application.
- Registration and token endpoints are rate-limited by IP through Redis.

## Validation before rollout

1. Apply the additive `20261111110000_add_mcp_oauth` migration through the reviewed production
   database workflow. Do not use `prisma db push`.
2. Verify both metadata endpoints and an unauthenticated `/api/mcp` response (`401` plus
   `WWW-Authenticate`).
3. Connect a PING CHAT test workspace in ChatGPT and Claude.
4. Confirm a read-only grant does not list write tools.
5. Create a campaign draft and verify it remains inactive.
6. Create one future scheduled publication and one Speed Post batch with authorized media.
7. Revoke the connector and confirm the following MCP call returns `401`.

## Comment campaigns in the MCP client

1. List the Instagram accounts and select the requested profile. Create an inactive draft with
   `post_url`, `match_any_word: true` and no keywords when every comment should match. Use
   `public_replies` for up to 10 variations. Set both opening DM fields for the first button and
   the existing follow fields if users must follow before receiving the link.
2. Preview the draft to review the account, post, DM, buttons and replies. For a connection with
   `drafts:write` and `campaigns:activate`, call `activate_comment_campaign` with the revision
   from the preview and `confirm: true` only after the user approves activation. An overlapping
   active campaign, stale revision or revoked grant prevents the operation.
3. Use `get_campaign_comment_delivery` with the campaign ID. Set `commented_before` to verify an
   earlier cohort. The tool counts visible comments in the last 72 hours (up to 200) and distinguishes
   initial DM delivery, final link recipients and public replies using the existing delivery records.
   The existing worker handles eligible comments. An initial DM is not proof that the recipient
   pressed a button, received the final link or read either message.

Existing OAuth grants must reconnect with the new activation scope. In Codex, a connector defined
with a loopback URL points to an installed local server. Use the remote endpoint with OAuth for
the reviewed activation tool. Loopback mode does not advertise activation.
