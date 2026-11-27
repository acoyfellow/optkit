import { Command, Component } from "@effect/ui";
import { Effect, Layer, Option, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { ApiKeyResponse, DashboardData } from "../../shared/protocol";
import { Message } from "./message";
import { Route, SubscribePhase } from "./model";

const routeToHref = (route: Route): string => {
  if (Route.is("Home")(route)) return "/";
  if (Route.is("Dashboard")(route)) return "/dashboard";
  return `/docs?page=${route.page}`;
};

export const PushUrl = Command.make("PushUrl", { args: { route: Route } }, ({ route }) =>
  Effect.sync(() => {
    const next = routeToHref(route);
    if (globalThis.location.pathname + globalThis.location.search !== next) {
      globalThis.history.pushState(null, "", next);
    }
    return Component.noop;
  }),
);

export class SubscribeCmd extends Command.Service<SubscribeCmd>()("optkit/SubscribeCmd", {
  args: { email: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ email }) =>
        HttpClientRequest.post("/api/subscribe").pipe(
          HttpClientRequest.bodyJsonUnsafe({ email, source: "web" }),
          client.execute,
          Effect.flatMap((response) => {
            if (response.status >= 200 && response.status < 300) {
              return Effect.succeed(Message.GotSubscribePhase({ phase: SubscribePhase.Done() }));
            }
            if (response.status === 409) {
              return Effect.succeed(Message.GotSubscribePhase({ phase: SubscribePhase.Known() }));
            }
            return response.text.pipe(
              Effect.map((text) =>
                Message.GotSubscribePhase({
                  phase: SubscribePhase.Failed({ message: text || `Subscribe failed (${response.status})` }),
                }),
              ),
            );
          }),
          Effect.catch(() =>
            Effect.succeed(
              Message.GotSubscribePhase({
                phase: SubscribePhase.Failed({ message: "Could not reach the server. Try again." }),
              }),
            ),
          ),
        );
    }),
  );
}

export class LoadDashboardCmd extends Command.Service<LoadDashboardCmd>()("optkit/LoadDashboardCmd", {
  args: { search: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ search }) => {
        const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
        return HttpClientRequest.get(`/api/admin/me${query}`).pipe(
          client.execute,
          Effect.flatMap((response) => response.json),
          Effect.flatMap((json) => Schema.decodeUnknownEffect(DashboardData)(json)),
          Effect.map((data) => Message.GotDashboard({ data })),
          Effect.catch(() => Effect.succeed(Message.GotNotice({ text: "Could not load dashboard." }))),
        );
      };
    }),
  );
}

export class LoginCmd extends Command.Service<LoginCmd>()("optkit/LoginCmd", {
  args: { password: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ password }) =>
        HttpClientRequest.post("/dashboard/login").pipe(
          HttpClientRequest.bodyJsonUnsafe({ password }),
          client.execute,
          Effect.map((response) =>
            response.status >= 200 && response.status < 300
              ? Message.GotLoginResult({ ok: true, error: Option.none() })
              : Message.GotLoginResult({ ok: false, error: Option.some("Invalid password") }),
          ),
          Effect.catch(() =>
            Effect.succeed(Message.GotLoginResult({ ok: false, error: Option.some("Sign in failed") })),
          ),
        );
    }),
  );
}

export class LogoutCmd extends Command.Service<LogoutCmd>()("optkit/LogoutCmd", {
  args: {},
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return () =>
        HttpClientRequest.post("/dashboard/logout").pipe(
          HttpClientRequest.setHeader("Accept", "application/json"),
          client.execute,
          Effect.as(
            Message.GotDashboard({
              data: {
                authed: false,
                accountId: "account-1",
                listId: "list-1",
                total: 0,
                subscribers: [],
                campaigns: [],
              },
            }),
          ),
          Effect.catch(() => Effect.succeed(Message.GotNotice({ text: "Sign out failed." }))),
        );
    }),
  );
}

export class CreateDraftCmd extends Command.Service<CreateDraftCmd>()("optkit/CreateDraftCmd", {
  args: { subject: Schema.String, html: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ subject, html }) =>
        Effect.gen(function* () {
          const response = yield* client.execute(
            HttpClientRequest.post("/api/admin/campaigns").pipe(
              HttpClientRequest.bodyJsonUnsafe({
                subject,
                html,
                text: html.replace(/<[^>]+>/g, ""),
              }),
            ),
          );
          if (response.status < 200 || response.status >= 300) {
            const text = yield* response.text;
            return Message.GotNotice({ text: text || "Draft failed." }) as Message;
          }
          const me = yield* client.execute(HttpClientRequest.get("/api/admin/me"));
          const raw = yield* me.json;
          const data = yield* Schema.decodeUnknownEffect(DashboardData)(raw);
          return Message.GotDashboard({ data }) as Message;
        }).pipe(Effect.catch(() => Effect.succeed(Message.GotNotice({ text: "Could not create draft." }))));
    }),
  );
}

export class SendCampaignCmd extends Command.Service<SendCampaignCmd>()("optkit/SendCampaignCmd", {
  args: { id: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ id }) =>
        Effect.gen(function* () {
          const response = yield* client.execute(
            HttpClientRequest.post(`/api/admin/campaigns/${encodeURIComponent(id)}/send`),
          );
          if (response.status < 200 || response.status >= 300) {
            const text = yield* response.text;
            return Message.GotNotice({ text: text || "Send failed." }) as Message;
          }
          const me = yield* client.execute(HttpClientRequest.get("/api/admin/me"));
          const raw = yield* me.json;
          const data = yield* Schema.decodeUnknownEffect(DashboardData)(raw);
          return Message.GotDashboard({ data }) as Message;
        }).pipe(Effect.catch(() => Effect.succeed(Message.GotNotice({ text: "Could not enqueue campaign." }))));
    }),
  );
}

export class MintApiKeyCmd extends Command.Service<MintApiKeyCmd>()("optkit/MintApiKeyCmd", {
  args: { label: Schema.String, scopes: Schema.String },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      return ({ label, scopes }) =>
        HttpClientRequest.post("/api/admin/api-keys").pipe(
          HttpClientRequest.bodyJsonUnsafe({ label, scopes }),
          client.execute,
          Effect.flatMap((response) => response.json),
          Effect.flatMap((json) => Schema.decodeUnknownEffect(ApiKeyResponse)(json)),
          Effect.map(({ key }) => Message.GotApiKey({ key })),
          Effect.catch(() => Effect.succeed(Message.GotNotice({ text: "Could not mint API key." }))),
        );
    }),
  );
}

export const OptkitCommandsLive = Layer.mergeAll(
  SubscribeCmd.layer,
  LoadDashboardCmd.layer,
  LoginCmd.layer,
  LogoutCmd.layer,
  CreateDraftCmd.layer,
  SendCampaignCmd.layer,
  MintApiKeyCmd.layer,
);
