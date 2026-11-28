# optkit

Small, reliable email for your list, on Cloudflare.

Built with Effect v4, `@effect/ui`, Tailwind v4, Vite 8, and Alchemy 2.0.

## The promise

One Worker runs subscribe, confirm, campaign, unsubscribe, dashboard, API, and MCP. D1 holds state, Queues fan out campaigns with a DLQ, and Cloudflare Email Sending delivers natively via the `SEND_EMAIL` binding. Every user path is a prod test.

## Run it

```sh
npm install
npm run typecheck
npm run lint
npm test
npm run build:client
npm run set-password
npm run deploy -- --stage production
npm run test:prod
```

## How it works

D1 holds accounts, lists, subscribers, consents, campaigns, sends, events, inbox messages, and hashed API keys. A campaign queues one message per confirmed subscriber. The queue consumer delivers through `SEND_EMAIL`, with per-send idempotency on `(campaign_id, subscriber_id)`. A third attempt lands on the DLQ. Every message carries `List-Unsubscribe` and `List-Unsubscribe-Post` (RFC 8058) plus a signed one-click link.

## Default email template & CI/CD

Every confirm, welcome, and campaign email uses `src/template.ts` (a 560px editorial HTML layout + plain-text copy + signed `Unsubscribe` footer). Preview any draft from `/dashboard` via **Preview**.

To publish from GitHub Actions or any CI job:

1. In `/dashboard`, click **Mint CI/CD publish key** (`read,write,ci:send`).
2. Save it as `OPTKIT_CI_KEY` in your repo secrets.
3. Call `POST /api/v1/publish` (or run `node scripts/publish.mjs`) with `externalId` (your post slug) and `mode: "draft" | "test" | "send"`. Re-running CI with the same `externalId` is an idempotent no-op.

## Auth

Owner dashboard: signed session cookie from an owner password hash. No default credentials. Deploy fails fast if required secrets (`OWNER_PASSWORD_HASH`, `SESSION_SECRET`, `SIGNING_SECRET`) are unset. API and MCP: scoped keys, stored hashed; `send_campaign` requires a single-use owner confirmation token.

## What it deliberately does not do

No per-user inference. No host-pays-per-user compute. No third-party SMTP vendor.
