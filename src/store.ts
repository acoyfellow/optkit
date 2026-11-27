import { Context, Effect, Layer } from "effect";
import { makeConfirmToken, randomToken, sha256Hex } from "./crypto";
import { type CryptoError, DbError } from "./errors";

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

export type SubscriberRow = {
  readonly id: string;
  readonly account_id: string;
  readonly list_id: string;
  readonly email: string;
  readonly status: string;
  readonly confirm_token_hash: string | null;
  readonly confirm_expires_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
};

export type CampaignRow = {
  readonly id: string;
  readonly account_id: string;
  readonly list_id: string;
  readonly external_id?: string | null;
  readonly subject: string;
  readonly html: string;
  readonly text_body: string;
  readonly status: string;
  readonly total: number;
  readonly sent: number;
  readonly failed: number;
  readonly created_at: string;
  readonly updated_at: string;
};

export type InboxMessageRow = {
  readonly id: string;
  readonly raw: string;
  readonly created_at: string;
};

export type EventRow = {
  readonly id: string;
  readonly account_id: string;
  readonly kind: string;
  readonly subscriber_id: string | null;
  readonly campaign_id: string | null;
  readonly data: string;
  readonly created_at: string;
};

export type SubscribeResult = {
  readonly id: string;
  readonly token: string;
  readonly isNew: boolean;
};

export type VerifiedApiKey = {
  readonly id: string;
  readonly accountId: string;
  readonly scopes: ReadonlyArray<string>;
};

export interface OptkitStoreShape {
  readonly ensureAccount: (accountId: string, name: string) => Effect.Effect<void, DbError>;
  readonly ensureList: (accountId: string, listId: string, name: string) => Effect.Effect<string, DbError>;
  readonly getSubscriber: (accountId: string, listId: string, email: string) => Effect.Effect<SubscriberRow | null, DbError>;
  readonly getSubscriberById: (id: string) => Effect.Effect<SubscriberRow | null, DbError>;
  readonly subscribe: (
    signingSecret: string,
    accountId: string,
    listId: string,
    email: string,
    source: string,
  ) => Effect.Effect<SubscribeResult, DbError | CryptoError>;
  readonly confirmSubscription: (token: string) => Effect.Effect<SubscriberRow | null, DbError | CryptoError>;
  readonly unsubscribe: (subscriberId: string, source: string) => Effect.Effect<SubscriberRow | null, DbError>;
  readonly listSubscribers: (
    accountId: string,
    listId: string,
    search: string,
    status: string,
    limit: number,
    offset: number,
  ) => Effect.Effect<{ rows: ReadonlyArray<SubscriberRow>; total: number }, DbError>;
  readonly deleteSubscriber: (id: string) => Effect.Effect<void, DbError>;
  readonly insertConfirmedSubscriber: (accountId: string, listId: string, email: string) => Effect.Effect<boolean, DbError>;
  readonly createCampaign: (
    accountId: string,
    listId: string,
    subject: string,
    html: string,
    textBody: string,
  ) => Effect.Effect<CampaignRow, DbError>;
  readonly getCampaign: (id: string) => Effect.Effect<CampaignRow | null, DbError>;
  readonly getCampaignByExternalId: (
    accountId: string,
    externalId: string,
  ) => Effect.Effect<CampaignRow | null, DbError>;
  readonly upsertDraftByExternalId: (
    accountId: string,
    listId: string,
    externalId: string,
    subject: string,
    html: string,
    textBody: string,
  ) => Effect.Effect<{ campaign: CampaignRow; alreadySent: boolean }, DbError>;
  readonly updateCampaign: (
    id: string,
    fields: Partial<Pick<CampaignRow, "status" | "total" | "sent" | "failed">>,
  ) => Effect.Effect<void, DbError>;
  readonly listCampaigns: (accountId: string) => Effect.Effect<ReadonlyArray<CampaignRow>, DbError>;
  readonly claimSend: (campaignId: string, subscriberId: string) => Effect.Effect<boolean, DbError>;
  readonly markSend: (
    campaignId: string,
    subscriberId: string,
    status: string,
    error?: string,
  ) => Effect.Effect<void, DbError>;
  readonly createApiKey: (
    accountId: string,
    label: string,
    scopes: string,
  ) => Effect.Effect<{ id: string; key: string }, DbError | CryptoError>;
  readonly verifyApiKey: (key: string) => Effect.Effect<VerifiedApiKey | null, DbError | CryptoError>;
  readonly createApiKeyConfirmation: (
    keyId: string,
    campaignId: string,
  ) => Effect.Effect<string, DbError | CryptoError>;
  readonly consumeApiKeyConfirmation: (
    keyId: string,
    campaignId: string,
    token: string,
  ) => Effect.Effect<boolean, DbError | CryptoError>;
  readonly checkRateLimit: (key: string, limit: number, windowMs: number) => Effect.Effect<boolean, DbError>;
  readonly logEvent: (
    accountId: string,
    kind: string,
    data: Record<string, unknown>,
    subscriberId?: string,
    campaignId?: string,
  ) => Effect.Effect<void, DbError>;
  readonly listEvents: (accountId: string, limit?: number) => Effect.Effect<ReadonlyArray<EventRow>, DbError>;
  readonly saveInboxMessage: (id: string, raw: string) => Effect.Effect<void, DbError>;
  readonly listInboxMessages: (limit?: number) => Effect.Effect<ReadonlyArray<InboxMessageRow>, DbError>;
}

export class OptkitStore extends Context.Service<OptkitStore, OptkitStoreShape>()("optkit/Store") {}

const runDb = <A>(operation: string, thunk: () => Promise<A>): Effect.Effect<A, DbError> =>
  Effect.tryPromise({
    try: thunk,
    catch: (cause) => new DbError({ operation, cause }),
  });

export const OptkitStoreLive = (db: D1Database) =>
  Layer.succeed(OptkitStore, {
    ensureAccount: (accountId, name) =>
      runDb("ensureAccount", () =>
        db
          .prepare(`INSERT OR IGNORE INTO accounts (id, name, created_at) VALUES (?, ?, ?)`)
          .bind(accountId, name, nowIso())
          .run(),
      ).pipe(Effect.asVoid),

    ensureList: (accountId, listId, name) =>
      Effect.gen(function* () {
        const existing = yield* runDb("ensureList.select", () =>
          db
            .prepare(`SELECT id FROM lists WHERE account_id = ? AND id = ?`)
            .bind(accountId, listId)
            .first<{ id: string }>(),
        );
        if (existing) return existing.id;
        yield* runDb("ensureList.insert", () =>
          db
            .prepare(`INSERT INTO lists (id, account_id, name, created_at) VALUES (?, ?, ?, ?)`)
            .bind(listId, accountId, name, nowIso())
            .run(),
        );
        return listId;
      }),

    getSubscriber: (accountId, listId, email) =>
      runDb("getSubscriber", () =>
        db
          .prepare(`SELECT * FROM subscribers WHERE account_id = ? AND list_id = ? AND email = ?`)
          .bind(accountId, listId, email)
          .first<SubscriberRow>(),
      ),

    getSubscriberById: (id) =>
      runDb("getSubscriberById", () =>
        db.prepare(`SELECT * FROM subscribers WHERE id = ?`).bind(id).first<SubscriberRow>(),
      ),

    subscribe: (signingSecret, accountId, listId, email, source) =>
      Effect.gen(function* () {
        const normalized = email.trim().toLowerCase();
        const now = nowIso();
        const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        const existing = yield* runDb("subscribe.lookup", () =>
          db
            .prepare(`SELECT * FROM subscribers WHERE account_id = ? AND list_id = ? AND email = ?`)
            .bind(accountId, listId, normalized)
            .first<SubscriberRow>(),
        );
        if (existing?.status === "confirmed") {
          return { id: existing.id, token: "", isNew: false };
        }
        const token = yield* makeConfirmToken(signingSecret);
        const tokenHash = yield* sha256Hex(token);
        if (existing) {
          yield* runDb("subscribe.update", () =>
            db
              .prepare(
                `UPDATE subscribers SET status = 'pending', confirm_token_hash = ?, confirm_expires_at = ?, updated_at = ? WHERE id = ?`,
              )
              .bind(tokenHash, expires, now, existing.id)
              .run(),
          );
          yield* runDb("subscribe.consent", () =>
            db
              .prepare(`INSERT INTO consents (id, subscriber_id, action, source, created_at) VALUES (?, ?, ?, ?, ?)`)
              .bind(newId(), existing.id, "subscribe", source, now)
              .run(),
          );
          return { id: existing.id, token, isNew: false };
        }
        const id = newId();
        yield* runDb("subscribe.insert", () =>
          db
            .prepare(
              `INSERT INTO subscribers (id, account_id, list_id, email, status, confirm_token_hash, confirm_expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
            )
            .bind(id, accountId, listId, normalized, tokenHash, expires, now, now)
            .run(),
        );
        yield* runDb("subscribe.consent", () =>
          db
            .prepare(`INSERT INTO consents (id, subscriber_id, action, source, created_at) VALUES (?, ?, ?, ?, ?)`)
            .bind(newId(), id, "subscribe", source, now)
            .run(),
        );
        return { id, token, isNew: true };
      }),

    confirmSubscription: (token) =>
      Effect.gen(function* () {
        if (!token) return null;
        const tokenHash = yield* sha256Hex(token);
        const row = yield* runDb("confirm.lookup", () =>
          db
            .prepare(`SELECT * FROM subscribers WHERE confirm_token_hash = ? AND status = 'pending'`)
            .bind(tokenHash)
            .first<SubscriberRow>(),
        );
        if (!row) return null;
        if (row.confirm_expires_at && new Date(row.confirm_expires_at).getTime() < Date.now()) {
          return null;
        }
        const now = nowIso();
        yield* runDb("confirm.update", () =>
          db
            .prepare(
              `UPDATE subscribers SET status = 'confirmed', confirm_token_hash = NULL, confirm_expires_at = NULL, updated_at = ? WHERE id = ?`,
            )
            .bind(now, row.id)
            .run(),
        );
        yield* runDb("confirm.consent", () =>
          db
            .prepare(`INSERT INTO consents (id, subscriber_id, action, source, created_at) VALUES (?, ?, ?, ?, ?)`)
            .bind(newId(), row.id, "confirm", "email-link", now)
            .run(),
        );
        return { ...row, status: "confirmed" };
      }),

    unsubscribe: (subscriberId, source) =>
      Effect.gen(function* () {
        const row = yield* runDb("unsubscribe.lookup", () =>
          db.prepare(`SELECT * FROM subscribers WHERE id = ?`).bind(subscriberId).first<SubscriberRow>(),
        );
        if (!row) return null;
        const now = nowIso();
        yield* runDb("unsubscribe.update", () =>
          db
            .prepare(`UPDATE subscribers SET status = 'unsubscribed', updated_at = ? WHERE id = ?`)
            .bind(now, subscriberId)
            .run(),
        );
        yield* runDb("unsubscribe.consent", () =>
          db
            .prepare(`INSERT INTO consents (id, subscriber_id, action, source, created_at) VALUES (?, ?, ?, ?, ?)`)
            .bind(newId(), subscriberId, "unsubscribe", source, now)
            .run(),
        );
        return { ...row, status: "unsubscribed" };
      }),

    listSubscribers: (accountId, listId, search, status, limit, offset) =>
      Effect.gen(function* () {
        const clauses: string[] = [`account_id = ?`, `list_id = ?`];
        const params: unknown[] = [accountId, listId];
        if (status) {
          clauses.push(`status = ?`);
          params.push(status);
        }
        if (search) {
          clauses.push(`email LIKE ?`);
          params.push(`%${search.toLowerCase()}%`);
        }
        const where = clauses.join(" AND ");
        const totalRow = yield* runDb("listSubscribers.count", () =>
          db
            .prepare(`SELECT COUNT(*) AS n FROM subscribers WHERE ${where}`)
            .bind(...params)
            .first<{ n: number }>(),
        );
        const rows = yield* runDb("listSubscribers.select", () =>
          db
            .prepare(`SELECT * FROM subscribers WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
            .bind(...params, limit, offset)
            .all<SubscriberRow>(),
        );
        return { rows: rows.results, total: totalRow?.n ?? 0 };
      }),

    deleteSubscriber: (id) =>
      Effect.gen(function* () {
        yield* runDb("deleteSubscriber.sends", () =>
          db.prepare(`DELETE FROM sends WHERE subscriber_id = ?`).bind(id).run(),
        );
        yield* runDb("deleteSubscriber.consents", () =>
          db.prepare(`DELETE FROM consents WHERE subscriber_id = ?`).bind(id).run(),
        );
        yield* runDb("deleteSubscriber.row", () =>
          db.prepare(`DELETE FROM subscribers WHERE id = ?`).bind(id).run(),
        );
      }),

    insertConfirmedSubscriber: (accountId, listId, email) =>
      Effect.gen(function* () {
        const existing = yield* runDb("insertConfirmed.lookup", () =>
          db
            .prepare(`SELECT id FROM subscribers WHERE account_id = ? AND list_id = ? AND email = ?`)
            .bind(accountId, listId, email)
            .first<{ id: string }>(),
        );
        if (existing) return false;
        const now = nowIso();
        yield* runDb("insertConfirmed.insert", () =>
          db
            .prepare(
              `INSERT OR IGNORE INTO subscribers (id, account_id, list_id, email, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'confirmed', ?, ?)`,
            )
            .bind(newId(), accountId, listId, email, now, now)
            .run(),
        );
        return true;
      }),

    createCampaign: (accountId, listId, subject, html, textBody) =>
      Effect.gen(function* () {
        const id = newId();
        const now = nowIso();
        yield* runDb("createCampaign", () =>
          db
            .prepare(
              `INSERT INTO campaigns (id, account_id, list_id, subject, html, text_body, status, total, sent, failed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', 0, 0, 0, ?, ?)`,
            )
            .bind(id, accountId, listId, subject, html, textBody, now, now)
            .run(),
        );
        return {
          id,
          account_id: accountId,
          list_id: listId,
          subject,
          html,
          text_body: textBody,
          status: "draft",
          total: 0,
          sent: 0,
          failed: 0,
          created_at: now,
          updated_at: now,
        };
      }),

    getCampaign: (id) =>
      runDb("getCampaign", () =>
        db.prepare(`SELECT * FROM campaigns WHERE id = ?`).bind(id).first<CampaignRow>(),
      ),

    getCampaignByExternalId: (accountId, externalId) =>
      runDb("getCampaignByExternalId", () =>
        db
          .prepare(`SELECT * FROM campaigns WHERE account_id = ? AND external_id = ?`)
          .bind(accountId, externalId)
          .first<CampaignRow>(),
      ),

    upsertDraftByExternalId: (accountId, listId, externalId, subject, html, textBody) =>
      Effect.gen(function* () {
        const existing = yield* runDb("upsertDraftByExternalId.lookup", () =>
          db
            .prepare(`SELECT * FROM campaigns WHERE account_id = ? AND external_id = ?`)
            .bind(accountId, externalId)
            .first<CampaignRow>(),
        );
        if (existing) {
          if (existing.status !== "draft") {
            return { campaign: existing, alreadySent: true };
          }
          const now = nowIso();
          yield* runDb("upsertDraftByExternalId.update", () =>
            db
              .prepare(`UPDATE campaigns SET subject = ?, html = ?, text_body = ?, list_id = ?, updated_at = ? WHERE id = ?`)
              .bind(subject, html, textBody, listId, now, existing.id)
              .run(),
          );
          return {
            campaign: { ...existing, subject, html, text_body: textBody, list_id: listId, updated_at: now },
            alreadySent: false,
          };
        }
        const id = newId();
        const now = nowIso();
        yield* runDb("upsertDraftByExternalId.insert", () =>
          db
            .prepare(
              `INSERT INTO campaigns (id, account_id, list_id, external_id, subject, html, text_body, status, total, sent, failed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', 0, 0, 0, ?, ?)`,
            )
            .bind(id, accountId, listId, externalId, subject, html, textBody, now, now)
            .run(),
        );
        return {
          campaign: {
            id,
            account_id: accountId,
            list_id: listId,
            external_id: externalId,
            subject,
            html,
            text_body: textBody,
            status: "draft",
            total: 0,
            sent: 0,
            failed: 0,
            created_at: now,
            updated_at: now,
          },
          alreadySent: false,
        };
      }),

    updateCampaign: (id, fields) =>
      Effect.gen(function* () {
        const sets: string[] = [];
        const params: unknown[] = [];
        for (const [column, value] of Object.entries(fields)) {
          if (value !== undefined) {
            sets.push(`${column} = ?`);
            params.push(value);
          }
        }
        if (sets.length === 0) return;
        sets.push(`updated_at = ?`);
        params.push(nowIso(), id);
        yield* runDb("updateCampaign", () =>
          db.prepare(`UPDATE campaigns SET ${sets.join(", ")} WHERE id = ?`).bind(...params).run(),
        );
      }),

    listCampaigns: (accountId) =>
      runDb("listCampaigns", () =>
        db
          .prepare(`SELECT * FROM campaigns WHERE account_id = ? ORDER BY created_at DESC LIMIT 50`)
          .bind(accountId)
          .all<CampaignRow>(),
      ).pipe(Effect.map((result) => result.results)),

    claimSend: (campaignId, subscriberId) =>
      Effect.gen(function* () {
        const now = nowIso();
        const result = yield* runDb("claimSend.insert", () =>
          db
            .prepare(
              `INSERT OR IGNORE INTO sends (campaign_id, subscriber_id, status, attempts, created_at, updated_at) VALUES (?, ?, 'queued', 0, ?, ?)`,
            )
            .bind(campaignId, subscriberId, now, now)
            .run(),
        );
        if ((result.meta.changes ?? 0) > 0) return true;
        const row = yield* runDb("claimSend.select", () =>
          db
            .prepare(`SELECT status FROM sends WHERE campaign_id = ? AND subscriber_id = ?`)
            .bind(campaignId, subscriberId)
            .first<{ status: string }>(),
        );
        if (row?.status === "failed") {
          yield* runDb("claimSend.requeue", () =>
            db
              .prepare(
                `UPDATE sends SET status = 'queued', attempts = 0, error = NULL, updated_at = ? WHERE campaign_id = ? AND subscriber_id = ?`,
              )
              .bind(now, campaignId, subscriberId)
              .run(),
          );
          return true;
        }
        return false;
      }),

    markSend: (campaignId, subscriberId, status, error) =>
      Effect.gen(function* () {
        yield* runDb("markSend.update", () =>
          db
            .prepare(`UPDATE sends SET status = ?, error = ?, updated_at = ? WHERE campaign_id = ? AND subscriber_id = ?`)
            .bind(status, error ?? null, nowIso(), campaignId, subscriberId)
            .run(),
        );
        const campaign = yield* runDb("markSend.campaign", () =>
          db
            .prepare(`SELECT sent, failed, total FROM campaigns WHERE id = ?`)
            .bind(campaignId)
            .first<{ sent: number; failed: number; total: number }>(),
        );
        if (!campaign) return;
        const column = status === "sent" ? "sent" : status === "failed" ? "failed" : null;
        if (column) {
          yield* runDb("markSend.bump", () =>
            db
              .prepare(`UPDATE campaigns SET ${column} = ${column} + 1, updated_at = ? WHERE id = ?`)
              .bind(nowIso(), campaignId)
              .run(),
          );
        }
        const delta = column ? 1 : 0;
        if (campaign.sent + campaign.failed + delta >= campaign.total && campaign.total > 0) {
          yield* runDb("markSend.complete", () =>
            db
              .prepare(`UPDATE campaigns SET status = 'completed', updated_at = ? WHERE id = ? AND status = 'sending'`)
              .bind(nowIso(), campaignId)
              .run(),
          );
        }
      }),

    createApiKey: (accountId, label, scopes) =>
      Effect.gen(function* () {
        const id = newId();
        const key = `sk_${randomToken(24)}`;
        const keyHash = yield* sha256Hex(key);
        yield* runDb("createApiKey", () =>
          db
            .prepare(`INSERT INTO api_keys (id, account_id, label, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
            .bind(id, accountId, label, keyHash, scopes, nowIso())
            .run(),
        );
        return { id, key };
      }),

    verifyApiKey: (key) =>
      Effect.gen(function* () {
        const keyHash = yield* sha256Hex(key);
        const row = yield* runDb("verifyApiKey.lookup", () =>
          db
            .prepare(`SELECT id, account_id, scopes FROM api_keys WHERE key_hash = ?`)
            .bind(keyHash)
            .first<{ id: string; account_id: string; scopes: string }>(),
        );
        if (!row) return null;
        yield* runDb("verifyApiKey.touch", () =>
          db.prepare(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`).bind(nowIso(), row.id).run(),
        );
        return {
          id: row.id,
          accountId: row.account_id,
          scopes: row.scopes.split(",").map((scope) => scope.trim()),
        };
      }),

    createApiKeyConfirmation: (keyId, campaignId) =>
      Effect.gen(function* () {
        const id = newId();
        const token = randomToken(16);
        const tokenHash = yield* sha256Hex(token);
        const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        yield* runDb("createApiKeyConfirmation", () =>
          db
            .prepare(
              `INSERT INTO api_key_confirmations (id, key_id, campaign_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
            )
            .bind(id, keyId, campaignId, tokenHash, expires, nowIso())
            .run(),
        );
        return token;
      }),

    consumeApiKeyConfirmation: (keyId, campaignId, token) =>
      Effect.gen(function* () {
        const tokenHash = yield* sha256Hex(token);
        const row = yield* runDb("consumeApiKeyConfirmation.lookup", () =>
          db
            .prepare(
              `SELECT id, expires_at FROM api_key_confirmations WHERE key_id = ? AND campaign_id = ? AND token_hash = ? AND consumed_at IS NULL`,
            )
            .bind(keyId, campaignId, tokenHash)
            .first<{ id: string; expires_at: string }>(),
        );
        if (!row) return false;
        if (new Date(row.expires_at).getTime() < Date.now()) return false;
        yield* runDb("consumeApiKeyConfirmation.consume", () =>
          db.prepare(`UPDATE api_key_confirmations SET consumed_at = ? WHERE id = ?`).bind(nowIso(), row.id).run(),
        );
        return true;
      }),

    checkRateLimit: (key, limit, windowMs) =>
      Effect.gen(function* () {
        const now = Date.now();
        const row = yield* runDb("checkRateLimit.lookup", () =>
          db.prepare(`SELECT count, window_start FROM rate_limits WHERE key = ?`).bind(key).first<{
            count: number;
            window_start: string;
          }>(),
        );
        if (!row) {
          yield* runDb("checkRateLimit.insert", () =>
            db
              .prepare(`INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)`)
              .bind(key, new Date(now).toISOString())
              .run(),
          );
          return true;
        }
        if (new Date(row.window_start).getTime() + windowMs < now) {
          yield* runDb("checkRateLimit.reset", () =>
            db
              .prepare(`UPDATE rate_limits SET count = 1, window_start = ? WHERE key = ?`)
              .bind(new Date(now).toISOString(), key)
              .run(),
          );
          return true;
        }
        if (row.count >= limit) return false;
        yield* runDb("checkRateLimit.inc", () =>
          db.prepare(`UPDATE rate_limits SET count = count + 1 WHERE key = ?`).bind(key).run(),
        );
        return true;
      }),

    logEvent: (accountId, kind, data, subscriberId, campaignId) =>
      runDb("logEvent", () =>
        db
          .prepare(
            `INSERT INTO events (id, account_id, kind, subscriber_id, campaign_id, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(newId(), accountId, kind, subscriberId ?? null, campaignId ?? null, JSON.stringify(data), nowIso())
          .run(),
      ).pipe(Effect.asVoid),

    listEvents: (accountId, limit = 30) =>
      runDb("listEvents", () =>
        db
          .prepare(`SELECT * FROM events WHERE account_id = ? ORDER BY created_at DESC LIMIT ?`)
          .bind(accountId, limit)
          .all<EventRow>(),
      ).pipe(Effect.map((result) => result.results)),

    saveInboxMessage: (id, raw) =>
      runDb("saveInboxMessage", () =>
        db.prepare(`INSERT INTO inbox_messages (id, raw, created_at) VALUES (?, ?, ?)`).bind(id, raw, nowIso()).run(),
      ).pipe(Effect.asVoid),

    listInboxMessages: (limit = 20) =>
      runDb("listInboxMessages", () =>
        db
          .prepare(`SELECT id, raw, created_at FROM inbox_messages ORDER BY created_at DESC LIMIT ?`)
          .bind(limit)
          .all<InboxMessageRow>(),
      ).pipe(Effect.map((result) => result.results)),
  });
