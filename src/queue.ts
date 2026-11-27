import { Effect } from "effect";
import { makeUnsubscribeToken } from "./crypto";
import type { Env } from "./env";
import { type CryptoError, type DbError, type MailError, QueueError } from "./errors";
import { Mailer } from "./mail";
import { OptkitStore } from "./store";

export type CampaignMessage = {
  readonly campaignId: string;
  readonly subscriberId: string;
  readonly accountId: string;
  readonly listId: string;
};

export const fanOutCampaign = (
  queue: Queue,
  campaignId: string,
): Effect.Effect<number, DbError | QueueError, OptkitStore> =>
  Effect.gen(function* () {
    const store = yield* OptkitStore;
    const campaign = yield* store.getCampaign(campaignId);
    if (!campaign) return 0;
    let offset = 0;
    const pageSize = 500;
    let enqueued = 0;
    for (;;) {
      const { rows } = yield* store.listSubscribers(
        campaign.account_id,
        campaign.list_id,
        "",
        "confirmed",
        pageSize,
        offset,
      );
      if (rows.length === 0) break;
      for (const row of rows) {
        yield* Effect.tryPromise({
          try: () =>
            queue.send({
              campaignId,
              subscriberId: row.id,
              accountId: campaign.account_id,
              listId: campaign.list_id,
            } satisfies CampaignMessage),
          catch: (cause) => new QueueError({ message: "campaign enqueue failed", cause }),
        });
        enqueued += 1;
      }
      offset += rows.length;
      if (rows.length < pageSize) break;
    }
    yield* store.updateCampaign(campaignId, { total: enqueued, status: "sending" });
    yield* store.logEvent(campaign.account_id, "campaign.fanout", { campaignId, enqueued }, undefined, campaignId);
    return enqueued;
  });

const deliver = (
  body: CampaignMessage,
  signingSecret: string,
): Effect.Effect<void, DbError | CryptoError | MailError, OptkitStore | Mailer> =>
  Effect.gen(function* () {
    const store = yield* OptkitStore;
    const mailer = yield* Mailer;
    const claimed = yield* store.claimSend(body.campaignId, body.subscriberId);
    const campaign = yield* store.getCampaign(body.campaignId);
    const subscriber = yield* store.getSubscriberById(body.subscriberId);
    if (!claimed || !campaign || !subscriber || subscriber.status !== "confirmed") {
      if (subscriber && subscriber.status !== "confirmed" && campaign) {
        yield* store.markSend(body.campaignId, body.subscriberId, "failed", "not confirmed");
      }
      return;
    }
    const token = yield* makeUnsubscribeToken(signingSecret, subscriber.id);
    const unsubscribeUrl = `https://optkit.com/api/unsubscribe?token=${token}`;
    const messageId = `${body.campaignId}-${body.subscriberId}@optkit.com`;
    const html = campaign.html
      .replaceAll("{{email}}", subscriber.email)
      .replaceAll("{{unsubscribe_url}}", unsubscribeUrl);
    const text = campaign.text_body
      .replaceAll("{{email}}", subscriber.email)
      .replaceAll("{{unsubscribe_url}}", unsubscribeUrl);
    yield* mailer
      .send({
        to: subscriber.email,
        subject: campaign.subject,
        html,
        text,
        unsubscribeUrl,
        messageId,
      })
      .pipe(
        Effect.tap(() => store.markSend(body.campaignId, body.subscriberId, "sent")),
        Effect.tapError((error) =>
          store.markSend(body.campaignId, body.subscriberId, "failed", error.message).pipe(Effect.ignore),
        ),
      );
  });

export const consumeBatch = (
  batch: MessageBatch<CampaignMessage>,
  env: Pick<Env, "CAMPAIGN_DLQ" | "SIGNING_SECRET">,
): Effect.Effect<void, never, OptkitStore | Mailer> =>
  Effect.gen(function* () {
    const store = yield* OptkitStore;
    for (const message of batch.messages) {
      yield* deliver(message.body, env.SIGNING_SECRET).pipe(
        Effect.tap(() => Effect.sync(() => message.ack())),
        Effect.catch((error) =>
          Effect.gen(function* () {
            const attempts = message.attempts ?? 0;
            if (attempts >= 2) {
              yield* Effect.tryPromise({
                try: () => env.CAMPAIGN_DLQ.send(message.body),
                catch: () => undefined,
              }).pipe(Effect.ignore);
              yield* store
                .markSend(message.body.campaignId, message.body.subscriberId, "failed", String(error))
                .pipe(Effect.ignore);
              message.ack();
            } else {
              message.retry();
            }
          }),
        ),
      );
    }
  });
