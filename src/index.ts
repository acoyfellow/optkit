import { Effect, Layer } from "effect";
import { handleRequest } from "./app";
import { AuthLive } from "./auth";
import type { Env } from "./env";
import { handleInbound } from "./inbox";
import { MailerLive } from "./mail";
import { type CampaignMessage, consumeBatch } from "./queue";
import { OptkitStoreLive } from "./store";

const runtimeLayer = (env: Env) =>
  Layer.mergeAll(OptkitStoreLive(env.DB), MailerLive(env), AuthLive(env));

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return Effect.runPromise(handleRequest(request, env).pipe(Effect.provide(runtimeLayer(env))));
  },
  queue(batch: MessageBatch<CampaignMessage>, env: Env): Promise<void> {
    return Effect.runPromise(
      consumeBatch(batch, env).pipe(
        Effect.provide(Layer.mergeAll(OptkitStoreLive(env.DB), MailerLive(env))),
      ),
    );
  },
  email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    return Effect.runPromise(handleInbound(message, env).pipe(Effect.provide(OptkitStoreLive(env.DB))));
  },
};
