# Card-free trial and Asaas transport contract

Explicit scope extension requested by the product owner: automatic billing through
Asaas and a **three-day trial without registering a card**, replacing the earlier
seven-day proposal. This is a backend foundation, not an enabled commercial release.

## Trial

`BILLING_ENABLED` defaults to disabled. When disabled, the new endpoints never query
the new tables. Existing self-hosted behavior remains unchanged.

- `GET /api/billing/status`: authenticated active-workspace status, with no provider
  identifiers, payment data or secrets. Response is `Cache-Control: no-store`.
- `POST /api/billing/trial`: trusted browser origin, authenticated workspace owner
  only. The workspace comes from the server context; request body identifiers are
  ignored. No card, CPF, Asaas customer, provider call or automatic charge is needed.
- Exactly 72 hours from the first owner redemption, stored atomically. Retries,
  concurrent requests, multiple workspaces and workspace replacement preserve the
  owner's original deadline. Database triggers also prevent rewriting either date.
  Different owners have independent redemptions; retries do not rewrite updatedAt.
- The DTO expires at the exact deadline. Canceling renewal retains an already paid
  period; suspension does not. Only a future canonical financial reconciler may
  update paid status; neither route can grant it.
- Both tables are server-only, have RLS enabled and revoke anonymous/browser grants.
  The additive migration must be reviewed and applied by a human, never an agent.

### Workspace precondition for financial requests

The selected workspace is a user preference shared across browser tabs. Financial
writes (`POST /api/billing/trial`, `/checkout`, `/cancel`) must therefore include
`x-cria-workspace-id` with the workspace displayed when the user confirmed the
action. This is a precondition compared against the authenticated server context,
never authority to choose a tenant. Missing, empty, duplicated/comma-separated or
malformed values return400 `WORKSPACE_CONTEXT_REQUIRED`; a different valid ID
returns409 `WORKSPACE_CHANGED`. No financial service, body parsing or provider
operation occurs on either failure. Responses are no-store and never echo IDs.

Origin, authentication, owner RBAC and deployment flags retain their precedence;
rollback cancellation remains available with a valid configured provider scope.
The captured context is copied and frozen. A later selection cannot redirect
an already accepted request to another workspace. Cancellation/checkout services
still receive only that server workspace and validated intent/resource IDs.

`GET /api/billing/checkout`, `/cancel`, `/status` and `/usage` compare the same
header when present. Requests without a header remain compatible with older read
clients. Status/usage remain readable by authenticated workspace members. Clients
should pin reads too, stop displaying stale financial data on a mismatch, refresh
selection and require a new explicit decision; never replay a financial mutation
automatically in the newly selected workspace. A precondition failure proves no
effect in that attempt, not that an earlier timed-out intent never persisted:
preserve the original requestId until its outcome is known.

The status DTO is **not yet enforcement of access or quotas**. Before enabling
commercial signup, integrate entitlement checks at HTTP, MCP and actual worker
side effects, with rate limits and trial quotas. Without explicit subscription,
expiry must never charge the user. Preserve data and allow billing, cancellation,
disconnection and history access after expiry. A new verified user can still
attempt another trial; card-free signup requires abuse monitoring and bounded use.

## Provider adapter (server-only, not exposed as a checkout endpoint)

Configuration names: `ASAAS_ENVIRONMENT` (`sandbox` or `production`),
`ASAAS_API_KEY`, canonical `NEXTAUTH_URL`/`AUTH_URL`, and a **distinct**
`ASAAS_WEBHOOK_TOKEN`. Keep secret values in the platform's secret manager.
Never send them through chat, logs, client bundles or build arguments.

The transport fixes Asaas API/payer hosts by environment, refuses redirects,
bounds responses to 64 KiB, uses a ten-second timeout and returns minimal DTOs.
Amounts use integer cents; a future checkout route must use a server-side catalog,
never a browser-supplied price. Recurrence is monthly; `nextDueDate` is a date.
Hosted Asaas collects payment details; this app does not store card data.

POST has no automatic retry: network/5xx/malformed success means
`UNKNOWN_OUTCOME`, not a safe invitation to create another subscription. GET
failures use distinct error codes. Paginated reads return one bounded page and
explicit `hasMore`; consumers must not silently truncate financial reconciliation.
Provider errors and unknown fields are excluded from DTOs. Webhook authentication
uses `asaas-access-token` and timing-safe digest comparison, never the API key.
Reads accept at most 20 items per page to leave room for provider-only fields
within the 64 KiB response budget. Actual sandbox sizes still need validation.
POST HTTP 408/409 remain unknown outcomes and must not trigger a blind retry.

Before exposing checkout, implement durable intent **before** POST, unique
environment/account-scoped event inbox, reconciliation/outbox with recovery,
canonical checkout-to-payment-to-subscription linkage, and a financial ledger.
Duplicate CONFIRMED/RECEIVED events must not extend a period twice; stale overdue
events must not revoke a newer paid period. A callback, CHECKOUT_PAID, or an ACTIVE
subscription by itself must not grant paid access. Test unknown outcomes, crashes,
out-of-order events, tenant boundaries and real sandbox payments/refunds.

## Validation and rollout

Local PostgreSQL tests cover concurrency, immutable deadlines, workspace isolation,
roles, Origin, exact expiry, paid cancellation and RLS. Adapter tests use fictitious
payloads and mocked fetch; they do not prove a real checkout/payment.

No production migration, credentials, payment, resource purchase, or UI change is
part of this contract. Keep the flag disabled. Per AGENTS.md, the backend contract
needs Claude Code/Codex review and specific human schema approval/merge before its
UI integration. Integrate the existing security release first (#96, then #95).
This branch is based on #96; do not merge it before that dependency.

Rollback: disable the flag and revert the contract consumers while preserving the
additive tables and trial deadlines. Do not drop trial records or reset expired
trials during rollback. No destructive down migration is supplied.

## Official provider references

- [Create checkout](https://docs.asaas.com/reference/criar-novo-checkout)
- [Recurring checkout](https://docs.asaas.com/docs/checkout-com-assinatura-recorrente)
- [Hosted checkout URL](https://docs.asaas.com/docs/link-do-checkout-e-redirecionamento-do-cliente)
- [Payment list/filter](https://docs.asaas.com/reference/listar-cobrancas)
- [Payment retrieval](https://docs.asaas.com/reference/recuperar-uma-unica-cobranca)
- [Subscription retrieval](https://docs.asaas.com/reference/recuperar-uma-unica-assinatura)
- [Checkout webhooks](https://docs.asaas.com/docs/eventos-para-checkout)
- [Retries and idempotency](https://docs.asaas.com/docs/retries-e-idempot%C3%AAncia)

### Indicações da Batida Mídia

O link de indicação guarda o código em um cookie restrito ao checkout. Ao
contratar em um workspace autorizado, a primeira criação de checkout indicado
usa a Batida e o Pulso para registrar a atribuição. O processamento monetário
e a liberação de acesso do Ping Chat consultam a mesma conta Asaas já
configurada para o workspace. Configure `BATIDA_AFFILIATE_CHECKOUT_SECRET`
somente com a Batida apontando para o mesmo ambiente e a mesma conta Asaas.
Retomadas seguem o fluxo de reuso e conciliação do checkout existente.

Com `BATIDA_UNIVERSAL_AFFILIATE_ENABLED=true` e o checkout nativo do Pulso
habilitado, o servidor registra o pedido na Batida antes de criar o checkout.
O registro usa o e-mail verificado do titular autorizado do workspace e o
código de indicação disponível. O Pulso notifica a Batida sobre pagamentos
confirmados para calcular comissões. Ative o recurso após validar o receptor
da Batida e configurar a mesma chave de indicação nos dois lados.
