import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

const COMPATIBILITY_DATE = "2026-10-01";

export default Alchemy.Stack(
  "optkit",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const ownerPasswordHash = yield* Config.Redacted("OWNER_PASSWORD_HASH");
    const sessionSecret = yield* Config.Redacted("SESSION_SECRET");
    const signingSecret = yield* Config.Redacted("SIGNING_SECRET");
    const senderEmail = yield* Config.String("SENDER_EMAIL").pipe(
      Config.withDefault("newsletter@optkit.com"),
    );

    const db = yield* Cloudflare.D1.Database("db", {
      name: "optkit-database",
      migrations: "migrations",
    });

    const campaignQueue = yield* Cloudflare.Queues.Queue("campaign-queue", {
      name: "optkit-campaign-queue",
    });

    const campaignDlq = yield* Cloudflare.Queues.Queue("campaign-dlq", {
      name: "optkit-campaign-dlq",
    });

    const inboxQueue = yield* Cloudflare.Queues.Queue("inbox-queue", {
      name: "optkit-inbox-queue",
    });

    const sendEmail = yield* Cloudflare.Email.SendEmail("SEND_EMAIL");

    const worker = yield* Cloudflare.Worker("optkit", {
      name: "optkit-worker",
      main: "./src/index.ts",
      compatibility: { date: COMPATIBILITY_DATE },
      observability: { enabled: true },
      domain: "optkit.com",
      assets: {
        directory: "./public",
        runWorkerFirst: true,
        notFoundHandling: "single-page-application",
      },
      env: {
        DB: db,
        CAMPAIGN_QUEUE: campaignQueue,
        CAMPAIGN_DLQ: campaignDlq,
        INBOX_QUEUE: inboxQueue,
        SEND_EMAIL: sendEmail,
        SENDER_EMAIL: senderEmail,
        FROM_NAME: "optkit",
        OWNER_PASSWORD_HASH: ownerPasswordHash,
        SESSION_SECRET: sessionSecret,
        SIGNING_SECRET: signingSecret,
      },
    });

    yield* Cloudflare.Queues.Consumer("campaign-consumer", {
      queueId: campaignQueue.queueId,
      scriptName: worker.workerName,
      deadLetterQueue: campaignDlq.queueName,
      settings: {
        batchSize: 10,
        maxRetries: 3,
      },
    });

    return {
      url: worker.url,
      databaseId: db.databaseId,
      campaignQueueId: campaignQueue.queueId,
    };
  }),
);
