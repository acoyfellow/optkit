import { Effect } from "effect";
import type { Env } from "./env";
import { OptkitStore, newId } from "./store";

export const handleInbound = (
  message: ForwardableEmailMessage,
  env: Pick<Env, "INBOX_QUEUE">,
): Effect.Effect<void, never, OptkitStore> =>
  Effect.gen(function* () {
    const store = yield* OptkitStore;
    const id = newId();
    const raw = yield* Effect.tryPromise({
      try: () => new Response(message.raw).text(),
      catch: () => "",
    }).pipe(Effect.catch(() => Effect.succeed("")));
    yield* store.saveInboxMessage(id, raw).pipe(Effect.ignore);
    yield* Effect.tryPromise({
      try: () => env.INBOX_QUEUE.send({ messageId: id, to: message.to }),
      catch: () => undefined,
    }).pipe(Effect.ignore);
  });
