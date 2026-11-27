import { Effect, Schema } from "effect";
import {
  CampaignDraftInput,
  CreateApiKeyInput,
  ImportLegacyInput,
  PublishInput,
  SubscribeInput,
  TestSendInput,
} from "../shared/protocol";
import { AuthService, clearSessionCookie, SESSION_TTL_SECONDS, sessionCookie } from "./auth";
import { makeUnsubscribeToken, verifyToken } from "./crypto";
import type { Env } from "./env";
import {
  type AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
} from "./errors";
import { Mailer } from "./mail";
import { fanOutCampaign } from "./queue";
import { OptkitStore, type VerifiedApiKey } from "./store";
import { escapeHtml, isFullHtmlDocument, renderEmailTemplate, wrapCampaignContent } from "./template";

const ACCOUNT_ID = "account-1";
const LIST_ID = "list-1";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function baseUrl(request: Request): string {
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

function withPoweredBy(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Powered-By", "optkit");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function textResponse(body: string, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...extraHeaders },
  });
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

function minimalPage(title: string, kicker: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — optkit</title>
<style>
body{font-family:ui-sans-serif,system-ui,sans-serif;color:#172019;background:#fff;margin:0}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;border-bottom:1px solid #eee}
header a{font-family:ui-monospace,Menlo,monospace;font-weight:900;color:#172019;text-decoration:none}
main{max-width:640px;margin:0 auto;padding:36px 20px}
.kicker{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#ff5a36;margin:0}
h1{font-size:36px;letter-spacing:-0.03em;line-height:1.05;margin:10px 0}
p{font-size:16px;color:#172019aa;line-height:1.5}
.btn{background:#172019;color:#f1efe7;border:0;padding:10px 16px;font:inherit;cursor:pointer}
</style>
</head>
<body>
<header><a href="/">optkit</a></header>
<main><p class="kicker">${escapeHtml(kicker)}</p>${body}</main>
</body></html>`;
}

const parseJsonBody = <A>(
  request: Request,
  schema: Schema.Codec<A, unknown, never, never>,
): Effect.Effect<A, BadRequestError> =>
  Effect.tryPromise({
    try: () => request.json(),
    catch: () => new BadRequestError({ message: "Invalid JSON body" }),
  }).pipe(
    Effect.flatMap((raw) =>
      Schema.decodeUnknownEffect(schema)(raw).pipe(
        Effect.mapError(() => new BadRequestError({ message: "Invalid request payload" })),
      ),
    ),
  );

const parseUnknownJson = (request: Request): Effect.Effect<unknown, BadRequestError> =>
  Effect.tryPromise({
    try: () => request.json(),
    catch: () => new BadRequestError({ message: "Invalid JSON body" }),
  });

const requireOwner = (request: Request): Effect.Effect<void, ForbiddenError, AuthService> =>
  Effect.gen(function* () {
    const auth = yield* AuthService;
    const ok = yield* auth.readSession(request.headers.get("cookie"));
    if (!ok) return yield* Effect.fail(new ForbiddenError({ message: "Forbidden" }));
  });

const requireApiKey = (
  request: Request,
  requiredScope?: "read" | "write" | "ci:send",
): Effect.Effect<VerifiedApiKey, AppError, OptkitStore> =>
  Effect.gen(function* () {
    const header = request.headers.get("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return yield* Effect.fail(new ForbiddenError({ message: "Forbidden" }));
    const store = yield* OptkitStore;
    const key = yield* store.verifyApiKey(token);
    if (!key) return yield* Effect.fail(new ForbiddenError({ message: "Forbidden" }));
    if (requiredScope && !key.scopes.includes(requiredScope)) {
      return yield* Effect.fail(new ForbiddenError({ message: "Forbidden" }));
    }
    return key;
  });

const embedScript = () => {
  const js = `(function () {
  var mount = document.querySelector("[data-optkit]");
  if (!mount) return;
  var account = mount.getAttribute("data-optkit-account") || "account-1";
  var list = mount.getAttribute("data-optkit-list") || "list-1";
  mount.innerHTML = '<form style="display:flex;gap:8px"><input type="email" required placeholder="you@domain.com" style="flex:1;padding:8px;border:1px solid #ccc;border-radius:6px"><button type="submit" style="padding:8px 14px;border-radius:6px;background:#111;color:#fff;border:0;cursor:pointer">Subscribe</button></form><p style="font-size:12px;color:#666;margin-top:6px"></p>';
  var form = mount.querySelector("form");
  var note = mount.querySelector("p");
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var email = form.querySelector("input").value;
    fetch("https://optkit.com/api/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, account: account, list: list, source: "embed" }),
    }).then(async function (res) {
      if (res.ok) { note.textContent = "Check your inbox to confirm."; form.reset(); return; }
      if (res.status === 409) { note.textContent = "Already subscribed."; return; }
      note.textContent = "Subscribe failed.";
    }).catch(function () { note.textContent = "Could not reach the server."; });
  });
})();`;
  return new Response(js, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    },
  });
};

const routeRequest = (
  request: Request,
  env: Env,
): Effect.Effect<Response, AppError, OptkitStore | Mailer | AuthService> =>
  Effect.gen(function* () {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const method = request.method.toUpperCase();
    const store = yield* OptkitStore;
    const mailer = yield* Mailer;
    const auth = yield* AuthService;

    if (method === "GET" && pathname === "/embed.js") {
      return embedScript();
    }

    if (method === "OPTIONS" && pathname === "/api/subscribe") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (method === "POST" && pathname === "/api/subscribe") {
      const ip = request.headers.get("cf-connecting-ip") || "unknown";
      const body = yield* parseJsonBody(request, SubscribeInput);
      const emailAddress = body.email.trim().toLowerCase();
      if (!EMAIL_RE.test(emailAddress)) {
        return yield* Effect.fail(new BadRequestError({ message: "Invalid email" }));
      }
      const accountId = body.account || ACCOUNT_ID;
      const listId = body.list || LIST_ID;
      const allowedIp = yield* store.checkRateLimit(`ip:${ip}`, 5, 60_000);
      if (!allowedIp) return yield* Effect.fail(new RateLimitedError({ message: "Too many requests" }));
      const allowedEmail = yield* store.checkRateLimit(`email:${accountId}:${emailAddress}`, 5, 60_000);
      if (!allowedEmail) return yield* Effect.fail(new RateLimitedError({ message: "Too many requests" }));
      const turnstileOk = yield* auth.verifyTurnstile(body.turnstile ?? null);
      if (!turnstileOk) return yield* Effect.fail(new ForbiddenError({ message: "Verification failed" }));
      yield* store.ensureAccount(accountId, accountId === ACCOUNT_ID ? "coey.dev" : accountId);
      yield* store.ensureList(accountId, listId, listId === LIST_ID ? "coey.dev newsletter" : listId);
      const existing = yield* store.getSubscriber(accountId, listId, emailAddress);
      if (existing?.status === "confirmed") {
        return yield* Effect.fail(new ConflictError({ message: "Already subscribed" }));
      }
      const { id, token } = yield* store.subscribe(
        env.SIGNING_SECRET,
        accountId,
        listId,
        emailAddress,
        body.source || "web",
      );
      const origin = baseUrl(request);
      const confirmUrl = `${origin}/api/confirm?token=${token}`;
      const unsubToken = yield* makeUnsubscribeToken(env.SIGNING_SECRET, id);
      const unsubscribeUrl = `${origin}/api/unsubscribe?token=${unsubToken}`;
      const confirmMail = renderEmailTemplate({
        siteName: accountId === ACCOUNT_ID ? "coey.dev" : "optkit",
        kicker: "Confirm",
        title: "Confirm your subscription",
        lede: "One click puts you on the list. This link expires in 24 hours.",
        ctaLabel: "Confirm subscription",
        ctaUrl: confirmUrl,
        unsubscribeUrl,
      });
      yield* mailer
        .send({
          to: emailAddress,
          subject: "Confirm your subscription",
          html: confirmMail.html,
          text: confirmMail.text,
          unsubscribeUrl,
        })
        .pipe(
          Effect.catch((error) =>
            store
              .logEvent(accountId, "email.send_failed", { kind: "confirm", error: error.message }, id)
              .pipe(Effect.ignore),
          ),
        );
      return jsonResponse({ ok: true }, 200, CORS_HEADERS);
    }

    if (method === "GET" && pathname === "/api/confirm") {
      const token = searchParams.get("token") || "";
      const row = yield* store.confirmSubscription(token);
      if (!row) return yield* Effect.fail(new ForbiddenError({ message: "Invalid or expired token" }));
      const unsubToken = yield* makeUnsubscribeToken(env.SIGNING_SECRET, row.id);
      const unsubscribeUrl = `${baseUrl(request)}/api/unsubscribe?token=${unsubToken}`;
      const welcomeMail = renderEmailTemplate({
        siteName: row.account_id === ACCOUNT_ID ? "coey.dev" : "optkit",
        kicker: "Welcome",
        title: "You are on the list.",
        lede: "Your address is confirmed. You will get one email when a new post ships.",
        unsubscribeUrl,
      });
      yield* mailer
        .send({
          to: row.email,
          subject: "Welcome to optkit",
          html: welcomeMail.html,
          text: welcomeMail.text,
          unsubscribeUrl,
        })
        .pipe(
          Effect.catch((error) =>
            store
              .logEvent(row.account_id, "email.send_failed", { kind: "welcome", error: error.message }, row.id)
              .pipe(Effect.ignore),
          ),
        );
      return htmlResponse(
        minimalPage(
          "Confirmed",
          "Confirmed",
          `<h1>Subscription confirmed.</h1><p>${escapeHtml(row.email)} is now confirmed.</p><p><a href="/">Back to optkit</a></p>`,
        ),
      );
    }

    if (method === "POST" && pathname === "/api/unsubscribe") {
      let token = searchParams.get("token") || "";
      if (!token) {
        const raw = yield* parseUnknownJson(request).pipe(Effect.catch(() => Effect.succeed(null)));
        if (raw && typeof raw === "object" && "token" in raw && typeof raw.token === "string") {
          token = raw.token;
        }
      }
      if (!token) return yield* Effect.fail(new BadRequestError({ message: "Token required" }));
      const verified = yield* verifyToken(env.SIGNING_SECRET, token);
      if (!verified?.startsWith("unsub:")) {
        return yield* Effect.fail(new ForbiddenError({ message: "Invalid token" }));
      }
      const subscriberId = verified.slice("unsub:".length);
      const row = yield* store.unsubscribe(subscriberId, "one-click");
      if (!row) return yield* Effect.fail(new NotFoundError({ message: "Not found" }));
      return textResponse("Unsubscribed.");
    }

    if (method === "GET" && pathname === "/api/unsubscribe") {
      const token = searchParams.get("token") || "";
      if (!token) {
        return htmlResponse(
          minimalPage("Unsubscribe", "Unsubscribe", `<h1>Unsubscribe</h1><p>Provide a token from an optkit email.</p>`),
        );
      }
      const verified = yield* verifyToken(env.SIGNING_SECRET, token);
      if (!verified?.startsWith("unsub:")) {
        return yield* Effect.fail(new ForbiddenError({ message: "Invalid token" }));
      }
      const safeToken = escapeHtml(token);
      return htmlResponse(
        minimalPage(
          "Unsubscribe",
          "Unsubscribe",
          `<h1>Leave this list?</h1><p>One click removes your address from future campaigns.</p><form method="post" action="/api/unsubscribe?token=${safeToken}"><button class="btn" type="submit">Unsubscribe</button></form>`,
        ),
      );
    }

    if (method === "POST" && pathname === "/dashboard/login") {
      const contentType = request.headers.get("content-type") || "";
      let password = "";
      let wantsJson = false;
      if (contentType.includes("application/json")) {
        wantsJson = true;
        const raw = yield* parseUnknownJson(request).pipe(Effect.catch(() => Effect.succeed(null)));
        if (raw && typeof raw === "object" && "password" in raw && typeof raw.password === "string") {
          password = raw.password;
        }
      } else {
        const text = yield* Effect.tryPromise({
          try: () => request.text(),
          catch: () => new BadRequestError({ message: "Invalid body" }),
        });
        password = new URLSearchParams(text).get("password") || "";
      }
      const ok = yield* auth.checkOwnerPassword(password);
      if (!ok) {
        const headers = new Headers({ "Set-Cookie": clearSessionCookie() });
        return wantsJson
          ? new Response(JSON.stringify({ ok: false, error: "Invalid password" }), {
              status: 403,
              headers: { ...Object.fromEntries(headers), "Content-Type": "application/json" },
            })
          : new Response("Invalid password", { status: 403, headers });
      }
      const session = yield* auth.makeSession();
      const cookie = sessionCookie(session, SESSION_TTL_SECONDS);
      if (wantsJson) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json", "Set-Cookie": cookie },
        });
      }
      return new Response(null, {
        status: 303,
        headers: { Location: "/dashboard", "Set-Cookie": cookie },
      });
    }

    if (method === "POST" && pathname === "/dashboard/logout") {
      const accept = request.headers.get("accept") || "";
      const cookie = clearSessionCookie();
      if (accept.includes("application/json")) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json", "Set-Cookie": cookie },
        });
      }
      return new Response(null, {
        status: 303,
        headers: { Location: "/dashboard", "Set-Cookie": cookie },
      });
    }

    if (method === "GET" && pathname === "/api/admin/me") {
      const ok = yield* auth.readSession(request.headers.get("cookie"));
      if (!ok) {
        return jsonResponse({
          authed: false,
          accountId: ACCOUNT_ID,
          listId: LIST_ID,
          total: 0,
          subscribers: [],
          campaigns: [],
        });
      }
      const search = searchParams.get("search") || "";
      const { rows, total } = yield* store.listSubscribers(ACCOUNT_ID, LIST_ID, search, "", 25, 0);
      const campaigns = yield* store.listCampaigns(ACCOUNT_ID);
      return jsonResponse({
        authed: true,
        accountId: ACCOUNT_ID,
        listId: LIST_ID,
        total,
        subscribers: rows.map((row) => ({
          id: row.id,
          email: row.email,
          status: row.status,
          created_at: row.created_at,
        })),
        campaigns: campaigns.map((row) => ({
          id: row.id,
          subject: row.subject,
          status: row.status,
          total: row.total,
          sent: row.sent,
          failed: row.failed,
          created_at: row.created_at,
        })),
      });
    }

    if (method === "GET" && pathname === "/api/admin/subscribers") {
      yield* requireOwner(request);
      const search = searchParams.get("search") || "";
      const status = searchParams.get("status") || "";
      const limit = Math.min(Number(searchParams.get("limit") || 100), 1000);
      const offset = Number(searchParams.get("offset") || 0);
      const { rows, total } = yield* store.listSubscribers(ACCOUNT_ID, LIST_ID, search, status, limit, offset);
      return jsonResponse({ ok: true, subscribers: rows, total });
    }

    if (method === "GET" && pathname === "/api/admin/subscribers.csv") {
      yield* requireOwner(request);
      let offset = 0;
      const lines: string[] = ["email,status,created_at"];
      for (;;) {
        const { rows } = yield* store.listSubscribers(ACCOUNT_ID, LIST_ID, "", "", 1000, offset);
        for (const row of rows) lines.push(`${row.email},${row.status},${row.created_at}`);
        if (rows.length < 1000) break;
        offset += rows.length;
      }
      return new Response(lines.join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": "attachment; filename=subscribers.csv",
        },
      });
    }

    const adminDeleteSub = pathname.match(/^\/api\/admin\/subscribers\/([^/]+)$/);
    if (method === "DELETE" && adminDeleteSub) {
      yield* requireOwner(request);
      yield* store.deleteSubscriber(adminDeleteSub[1]!);
      return jsonResponse({ ok: true });
    }

    if (method === "POST" && pathname === "/api/admin/import") {
      yield* requireOwner(request);
      const text = yield* Effect.tryPromise({
        try: () => request.text(),
        catch: () => new BadRequestError({ message: "Invalid body" }),
      });
      const emails = text
        .split(/[\r\n,]+/)
        .map((part) => part.trim().toLowerCase())
        .filter((part) => EMAIL_RE.test(part));
      yield* store.ensureAccount(ACCOUNT_ID, "coey.dev");
      yield* store.ensureList(ACCOUNT_ID, LIST_ID, "coey.dev newsletter");
      let imported = 0;
      for (const email of emails) {
        const inserted = yield* store.insertConfirmedSubscriber(ACCOUNT_ID, LIST_ID, email);
        if (inserted) imported += 1;
      }
      yield* store.logEvent(ACCOUNT_ID, "subscribers.import", { imported });
      return jsonResponse({ ok: true, imported });
    }

    if (method === "POST" && pathname === "/api/admin/campaigns") {
      yield* requireOwner(request);
      const body = yield* parseJsonBody(request, CampaignDraftInput);
      if (!body.subject.trim() || !body.html.trim()) {
        return yield* Effect.fail(new BadRequestError({ message: "Subject and HTML required" }));
      }
      const rendered = wrapCampaignContent({
        subject: body.subject,
        html: body.html,
        text: body.text,
        siteName: "coey.dev",
      });
      const campaign = yield* store.createCampaign(ACCOUNT_ID, LIST_ID, body.subject, rendered.html, rendered.text);
      return jsonResponse({ ok: true, campaign });
    }

    if (method === "GET" && pathname === "/api/admin/campaigns") {
      yield* requireOwner(request);
      const campaigns = yield* store.listCampaigns(ACCOUNT_ID);
      return jsonResponse({ ok: true, campaigns });
    }

    const adminCamp = pathname.match(/^\/api\/admin\/campaigns\/([^/]+)(?:\/(preview|preview\.html|test-send|send))?$/);
    if (adminCamp) {
      yield* requireOwner(request);
      const id = adminCamp[1]!;
      const action = adminCamp[2];
      const campaign = yield* store.getCampaign(id);
      if (!campaign) return yield* Effect.fail(new NotFoundError({ message: "Not found" }));

      if (method === "GET" && !action) {
        return jsonResponse({ ok: true, campaign });
      }
      if (method === "GET" && action === "preview.html") {
        const previewHtml = campaign.html
          .replaceAll("{{email}}", "you@domain.com")
          .replaceAll("{{unsubscribe_url}}", "/api/unsubscribe?token=preview");
        return htmlResponse(previewHtml);
      }
      if (method === "POST" && action === "preview") {
        return jsonResponse({
          ok: true,
          preview: {
            subject: campaign.subject,
            html: campaign.html
              .replaceAll("{{email}}", "you@domain.com")
              .replaceAll("{{unsubscribe_url}}", "/api/unsubscribe?token=preview"),
          },
        });
      }
      if (method === "POST" && action === "test-send") {
        const body = yield* parseJsonBody(request, TestSendInput);
        const to = body.to.trim().toLowerCase();
        if (!EMAIL_RE.test(to)) return yield* Effect.fail(new BadRequestError({ message: "Valid to required" }));
        yield* mailer.send({
          to,
          subject: `[test] ${campaign.subject}`,
          html: campaign.html.replaceAll("{{email}}", to),
          text: campaign.text_body.replaceAll("{{email}}", to),
          unsubscribeUrl: `${baseUrl(request)}/api/unsubscribe`,
        });
        return jsonResponse({ ok: true });
      }
      if (method === "POST" && action === "send") {
        yield* store.updateCampaign(campaign.id, { status: "queued" });
        const enqueued = yield* fanOutCampaign(env.CAMPAIGN_QUEUE, campaign.id);
        return jsonResponse({ ok: true, campaign: { ...campaign, total: enqueued, status: "sending" } });
      }
    }

    if (method === "POST" && pathname === "/api/admin/api-keys") {
      yield* requireOwner(request);
      const body = yield* parseJsonBody(request, CreateApiKeyInput).pipe(
        Effect.catch(() => Effect.succeed({ label: undefined, scopes: undefined })),
      );
      const { id, key } = yield* store.createApiKey(
        ACCOUNT_ID,
        body.label || "agent",
        body.scopes || "read,write",
      );
      return jsonResponse({ ok: true, id, key });
    }

    if (method === "GET" && pathname === "/api/admin/inbox") {
      yield* requireOwner(request);
      const limit = Math.min(Number(searchParams.get("limit") || 20), 100);
      const messages = yield* store.listInboxMessages(limit);
      return jsonResponse({ ok: true, messages });
    }

    if (method === "GET" && pathname === "/api/admin/events") {
      yield* requireOwner(request);
      const limit = Math.min(Number(searchParams.get("limit") || 30), 100);
      const events = yield* store.listEvents(ACCOUNT_ID, limit);
      return jsonResponse({ ok: true, events });
    }

    if (method === "POST" && pathname === "/api/import-legacy") {
      yield* requireOwner(request);
      const body = yield* parseJsonBody(request, ImportLegacyInput);
      const addresses = body.addresses
        .map((address) => address.trim().toLowerCase())
        .filter((address) => EMAIL_RE.test(address));
      const unique = [...new Set(addresses)];
      yield* store.ensureAccount(ACCOUNT_ID, "coey.dev");
      yield* store.ensureList(ACCOUNT_ID, LIST_ID, "coey.dev newsletter");
      let imported = 0;
      let skipped = 0;
      for (const email of unique) {
        const inserted = yield* store.insertConfirmedSubscriber(ACCOUNT_ID, LIST_ID, email);
        if (inserted) imported += 1;
        else skipped += 1;
      }
      const { total } = yield* store.listSubscribers(ACCOUNT_ID, LIST_ID, "", "", 1, 0);
      return jsonResponse({
        ok: true,
        received: addresses.length,
        unique: unique.length,
        imported,
        skipped,
        totalInList: total,
      });
    }

    if (method === "POST" && pathname === "/api/v1/subscribe") {
      const key = yield* requireApiKey(request);
      if (!key.scopes.includes("write") && !key.scopes.includes("read")) {
        return yield* Effect.fail(new ForbiddenError({ message: "Forbidden" }));
      }
      const body = yield* parseJsonBody(request, SubscribeInput);
      const emailAddress = body.email.trim().toLowerCase();
      if (!EMAIL_RE.test(emailAddress)) {
        return yield* Effect.fail(new BadRequestError({ message: "Invalid email" }));
      }
      const listId = body.list || LIST_ID;
      yield* store.ensureAccount(key.accountId, key.accountId);
      yield* store.ensureList(key.accountId, listId, listId);
      const { id, token } = yield* store.subscribe(env.SIGNING_SECRET, key.accountId, listId, emailAddress, "api");
      const unsubToken = yield* makeUnsubscribeToken(env.SIGNING_SECRET, id);
      const origin = baseUrl(request);
      yield* mailer
        .send({
          to: emailAddress,
          subject: "Confirm your subscription",
          html: `<p>Confirm: ${origin}/api/confirm?token=${token}</p>`,
          text: `Confirm: ${origin}/api/confirm?token=${token}`,
          unsubscribeUrl: `${origin}/api/unsubscribe?token=${unsubToken}`,
        })
        .pipe(
          Effect.catch((error) =>
            store
              .logEvent(key.accountId, "email.send_failed", { kind: "v1-confirm", error: error.message }, id)
              .pipe(Effect.ignore),
          ),
        );
      return jsonResponse({ ok: true });
    }

    const v1List = pathname.match(/^\/api\/v1\/lists\/([^/]+)$/);
    if (method === "GET" && v1List) {
      const key = yield* requireApiKey(request);
      const { rows, total } = yield* store.listSubscribers(key.accountId, v1List[1]!, "", "confirmed", 5, 0);
      return jsonResponse({ ok: true, subscribers: rows, total });
    }

    if (method === "POST" && pathname === "/api/v1/campaigns") {
      const key = yield* requireApiKey(request, "write");
      const body = yield* parseJsonBody(request, CampaignDraftInput);
      if (!body.subject.trim() || !body.html.trim()) {
        return yield* Effect.fail(new BadRequestError({ message: "Subject and HTML required" }));
      }
      const rendered = wrapCampaignContent({
        subject: body.subject,
        html: body.html,
        text: body.text,
        siteName: key.accountId === ACCOUNT_ID ? "coey.dev" : "optkit",
      });
      const campaign = yield* store.createCampaign(
        key.accountId,
        body.list || LIST_ID,
        body.subject,
        rendered.html,
        rendered.text,
      );
      return jsonResponse({ ok: true, campaign });
    }

    if (method === "POST" && pathname === "/api/v1/publish") {
      const body = yield* parseJsonBody(request, PublishInput);
      const mode = body.mode ?? "draft";
      const key = yield* requireApiKey(request, mode === "send" ? "ci:send" : "write");
      const externalId = body.externalId.trim();
      const subject = body.subject.trim();
      if (!externalId || !subject) {
        return yield* Effect.fail(new BadRequestError({ message: "externalId and subject required" }));
      }
      const listId = body.list || LIST_ID;
      yield* store.ensureAccount(key.accountId, key.accountId === ACCOUNT_ID ? "coey.dev" : key.accountId);
      yield* store.ensureList(key.accountId, listId, listId === LIST_ID ? "coey.dev newsletter" : listId);
      const rendered =
        body.html && isFullHtmlDocument(body.html)
          ? wrapCampaignContent({ subject, html: body.html, text: body.body })
          : renderEmailTemplate({
              siteName: body.siteName || (key.accountId === ACCOUNT_ID ? "coey.dev" : "optkit"),
              kicker: body.kicker || "New post",
              title: body.title || subject,
              lede: body.lede,
              body: body.body,
              bodyHtml: body.html,
              ctaLabel: body.ctaLabel,
              ctaUrl: body.ctaUrl,
              footerNote: body.footerNote,
              unsubscribeUrl: "{{unsubscribe_url}}",
            });
      const { campaign, alreadySent } = yield* store.upsertDraftByExternalId(
        key.accountId,
        listId,
        externalId,
        subject,
        rendered.html,
        rendered.text,
      );
      if (alreadySent) {
        return jsonResponse({ ok: true, mode, alreadySent: true, campaign });
      }
      if (mode === "test") {
        const to = body.testTo?.trim().toLowerCase() || "";
        if (!EMAIL_RE.test(to)) {
          return yield* Effect.fail(new BadRequestError({ message: "Valid testTo email required for test mode" }));
        }
        const unsubscribeUrl = `${baseUrl(request)}/api/unsubscribe`;
        yield* mailer.send({
          to,
          subject: `[test] ${campaign.subject}`,
          html: campaign.html.replaceAll("{{email}}", to).replaceAll("{{unsubscribe_url}}", unsubscribeUrl),
          text: campaign.text_body.replaceAll("{{email}}", to).replaceAll("{{unsubscribe_url}}", unsubscribeUrl),
          unsubscribeUrl,
        });
        yield* store.logEvent(key.accountId, "campaign.ci_test", { externalId, to }, undefined, campaign.id);
        return jsonResponse({ ok: true, mode, alreadySent: false, testSentTo: to, campaign });
      }
      if (mode === "send") {
        yield* store.updateCampaign(campaign.id, { status: "queued" });
        const enqueued = yield* fanOutCampaign(env.CAMPAIGN_QUEUE, campaign.id);
        yield* store.logEvent(key.accountId, "campaign.ci_send", { externalId, enqueued }, undefined, campaign.id);
        return jsonResponse({
          ok: true,
          mode,
          alreadySent: false,
          campaign: { ...campaign, total: enqueued, status: "sending" },
        });
      }
      yield* store.logEvent(key.accountId, "campaign.ci_draft", { externalId }, undefined, campaign.id);
      return jsonResponse({ ok: true, mode, alreadySent: false, campaign });
    }

    const v1Camp = pathname.match(/^\/api\/v1\/campaigns\/([^/]+)(?:\/(preview|test-send|request-send|send))?$/);
    if (v1Camp) {
      const id = v1Camp[1]!;
      const action = v1Camp[2];
      const key = yield* requireApiKey(
        request,
        action === "test-send" || action === "request-send" || action === "send" ? "write" : undefined,
      );
      const campaign = yield* store.getCampaign(id);
      if (!campaign || campaign.account_id !== key.accountId) {
        return yield* Effect.fail(new NotFoundError({ message: "Not found" }));
      }
      if (method === "GET" && !action) {
        return jsonResponse({ ok: true, campaign });
      }
      if (method === "POST" && action === "preview") {
        return jsonResponse({ ok: true, preview: { subject: campaign.subject, html: campaign.html } });
      }
      if (method === "POST" && action === "test-send") {
        const body = yield* parseJsonBody(request, TestSendInput);
        const to = body.to.trim().toLowerCase();
        if (!EMAIL_RE.test(to)) return yield* Effect.fail(new BadRequestError({ message: "Valid to required" }));
        yield* mailer.send({
          to,
          subject: `[test] ${campaign.subject}`,
          html: campaign.html.replaceAll("{{email}}", to),
          text: campaign.text_body.replaceAll("{{email}}", to),
          unsubscribeUrl: `${baseUrl(request)}/api/unsubscribe`,
        });
        return jsonResponse({ ok: true });
      }
      if (method === "POST" && action === "request-send") {
        const token = yield* store.createApiKeyConfirmation(key.id, campaign.id);
        yield* store.logEvent(key.accountId, "campaign.send_requested", { campaignId: campaign.id }, undefined, campaign.id);
        return jsonResponse({ ok: true, confirmationToken: token });
      }
      if (method === "POST" && action === "send") {
        const raw = yield* parseUnknownJson(request).pipe(Effect.catch(() => Effect.succeed(null)));
        const confirmationToken =
          raw && typeof raw === "object" && "confirmationToken" in raw && typeof raw.confirmationToken === "string"
            ? raw.confirmationToken
            : "";
        const consumed = confirmationToken
          ? yield* store.consumeApiKeyConfirmation(key.id, campaign.id, confirmationToken)
          : false;
        if (!consumed) {
          yield* store.logEvent(
            key.accountId,
            "campaign.send_refused",
            { campaignId: campaign.id, reason: "owner confirmation required or invalid" },
            undefined,
            campaign.id,
          );
          return jsonResponse({ ok: false, error: "Owner confirmation required" }, 403);
        }
        yield* store.updateCampaign(campaign.id, { status: "queued" });
        const enqueued = yield* fanOutCampaign(env.CAMPAIGN_QUEUE, campaign.id);
        return jsonResponse({ ok: true, campaign: { ...campaign, total: enqueued, status: "sending" } });
      }
    }

    if (method === "POST" && pathname === "/mcp") {
      const key = yield* requireApiKey(request);
      const raw = yield* parseUnknownJson(request).pipe(Effect.catch(() => Effect.succeed(null)));
      const payload = raw as {
        jsonrpc?: string;
        id?: string | number;
        method?: string;
        params?: { name?: string; arguments?: Record<string, unknown> };
      } | null;
      if (!payload || payload.jsonrpc !== "2.0") {
        return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
      }
      const outcome = yield* dispatchMcp(payload, key, request, env);
      return jsonResponse({ jsonrpc: "2.0", id: payload.id ?? null, ...outcome });
    }

    if (method === "GET" && env.ASSETS) {
      const assetResponse = yield* Effect.tryPromise({
        try: () => env.ASSETS!.fetch(request),
        catch: () => new NotFoundError({ message: "Asset fetch failed" }),
      });
      if (assetResponse.status !== 404) return assetResponse;
      if (pathname === "/" || pathname === "/docs" || pathname === "/dashboard") {
        return yield* Effect.tryPromise({
          try: () => env.ASSETS!.fetch(new Request(new URL("/index.html", request.url), request)),
          catch: () => new NotFoundError({ message: "Index asset missing" }),
        });
      }
    }

    return yield* Effect.fail(new NotFoundError({ message: "Not found" }));
  });

const dispatchMcp = (
  payload: {
    method?: string;
    params?: { name?: string; arguments?: Record<string, unknown> };
  },
  key: VerifiedApiKey,
  request: Request,
  env: Env,
): Effect.Effect<
  { result?: unknown; error?: { code: number; message: string } },
  AppError,
  OptkitStore | Mailer
> =>
  Effect.gen(function* () {
    const store = yield* OptkitStore;
    const mailer = yield* Mailer;
    if (payload.method === "initialize") {
      return {
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "optkit", version: "0.1.0" },
        },
      };
    }
    if (payload.method === "tools/list") {
      return {
        result: {
          tools: [
            { name: "list_lists", description: "List campaign lists", inputSchema: { type: "object" } },
            { name: "list_subscribers", description: "List confirmed subscribers", inputSchema: { type: "object", properties: { list: { type: "string" } } } },
            { name: "draft_campaign", description: "Draft a campaign without sending", inputSchema: { type: "object", properties: { subject: { type: "string" }, html: { type: "string" }, list: { type: "string" } }, required: ["subject", "html"] } },
            { name: "preview_campaign", description: "Preview a campaign", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
            { name: "send_test", description: "Send a test email", inputSchema: { type: "object", properties: { id: { type: "string" }, to: { type: "string" } }, required: ["id", "to"] } },
            { name: "send_campaign", description: "Send a campaign. Requires owner confirmation token.", inputSchema: { type: "object", properties: { id: { type: "string" }, confirmationToken: { type: "string" } }, required: ["id"] } },
            { name: "campaign_status", description: "Campaign status", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
          ],
        },
      };
    }
    if (payload.method === "tools/call") {
      const name = payload.params?.name || "";
      const args = payload.params?.arguments || {};
      const text = (value: unknown) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
      if (name === "list_lists") {
        const { total } = yield* store.listSubscribers(key.accountId, LIST_ID, "", "confirmed", 1, 0);
        return { result: text({ lists: [{ id: LIST_ID }], total }) };
      }
      if (name === "list_subscribers") {
        const list = String(args.list || LIST_ID);
        const { rows, total } = yield* store.listSubscribers(key.accountId, list, "", "confirmed", 10, 0);
        return { result: text({ subscribers: rows.map((row) => row.email), total }) };
      }
      if (name === "draft_campaign") {
        if (!key.scopes.includes("write")) return { error: { code: -32001, message: "Forbidden" } };
        const rendered = wrapCampaignContent({
          subject: String(args.subject),
          html: String(args.html),
          siteName: key.accountId === ACCOUNT_ID ? "coey.dev" : "optkit",
        });
        const campaign = yield* store.createCampaign(
          key.accountId,
          String(args.list || LIST_ID),
          String(args.subject),
          rendered.html,
          rendered.text,
        );
        return { result: text({ campaign }) };
      }
      if (name === "preview_campaign") {
        const campaign = yield* store.getCampaign(String(args.id));
        if (!campaign || campaign.account_id !== key.accountId) {
          return { error: { code: -32602, message: "Not found" } };
        }
        return { result: text({ preview: { subject: campaign.subject, html: campaign.html } }) };
      }
      if (name === "send_test") {
        if (!key.scopes.includes("write")) return { error: { code: -32001, message: "Forbidden" } };
        const campaign = yield* store.getCampaign(String(args.id));
        if (!campaign || campaign.account_id !== key.accountId) {
          return { error: { code: -32602, message: "Not found" } };
        }
        const to = String(args.to);
        yield* mailer.send({
          to,
          subject: `[test] ${campaign.subject}`,
          html: campaign.html.replaceAll("{{email}}", to),
          text: campaign.text_body.replaceAll("{{email}}", to),
          unsubscribeUrl: `${baseUrl(request)}/api/unsubscribe`,
        });
        return { result: text({ ok: true }) };
      }
      if (name === "send_campaign") {
        if (!key.scopes.includes("write")) return { error: { code: -32001, message: "Forbidden" } };
        const campaign = yield* store.getCampaign(String(args.id));
        if (!campaign || campaign.account_id !== key.accountId) {
          return { error: { code: -32602, message: "Not found" } };
        }
        const consumed = args.confirmationToken
          ? yield* store.consumeApiKeyConfirmation(key.id, campaign.id, String(args.confirmationToken))
          : false;
        if (!consumed) return { error: { code: -32001, message: "Owner confirmation required" } };
        yield* store.updateCampaign(campaign.id, { status: "queued" });
        const enqueued = yield* fanOutCampaign(env.CAMPAIGN_QUEUE, campaign.id);
        return { result: text({ ok: true, total: enqueued }) };
      }
      if (name === "campaign_status") {
        const campaign = yield* store.getCampaign(String(args.id));
        if (!campaign || campaign.account_id !== key.accountId) {
          return { error: { code: -32602, message: "Not found" } };
        }
        return { result: text({ campaign }) };
      }
      return { error: { code: -32601, message: "Unknown tool" } };
    }
    return { error: { code: -32601, message: "Method not found" } };
  });

export const handleRequest = (
  request: Request,
  env: Env,
): Effect.Effect<Response, never, OptkitStore | Mailer | AuthService> => {
  const isSubscribe = new URL(request.url).pathname === "/api/subscribe";
  const cors = isSubscribe ? CORS_HEADERS : undefined;
  return routeRequest(request, env).pipe(
    Effect.catchTags({
      BadRequestError: (error) => Effect.succeed(textResponse(error.message, 400, cors)),
      ForbiddenError: (error) => Effect.succeed(textResponse(error.message, 403, cors)),
      NotFoundError: (error) => Effect.succeed(textResponse(error.message, 404, cors)),
      ConflictError: (error) => Effect.succeed(textResponse(error.message, 409, cors)),
      RateLimitedError: (error) => Effect.succeed(textResponse(error.message, 429, cors)),
      DbError: (error) => {
        console.error("db error", error.operation, error.cause);
        return Effect.succeed(textResponse("Internal Server Error", 500, cors));
      },
      CryptoError: (error) => {
        console.error("crypto error", error.message, error.cause);
        return Effect.succeed(textResponse("Internal Server Error", 500, cors));
      },
      MailError: (error) => {
        console.error("mail error", error.message, error.cause);
        return Effect.succeed(textResponse("Email delivery failed", 502, cors));
      },
      QueueError: (error) => {
        console.error("queue error", error.message, error.cause);
        return Effect.succeed(textResponse("Queue error", 500, cors));
      },
    }),
    Effect.map(withPoweredBy),
  );
};
