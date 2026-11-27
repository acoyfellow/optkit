import { Head } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Option, Schema } from "effect";
import { DocsPage } from "../../shared/protocol";
import {
  CreateDraftCmd,
  LoadDashboardCmd,
  LoginCmd,
  LogoutCmd,
  MintApiKeyCmd,
  PushUrl,
  SendCampaignCmd,
  SubscribeCmd,
} from "./command";
import { Message } from "./message";
import { DashboardState, Model, Route, SubscribePhase } from "./model";
import { appView } from "./view";

const decodeDocsPage = Schema.decodeUnknownOption(DocsPage);

export const Flags = Schema.Struct({
  route: Route,
});
export type Flags = typeof Flags.Type;

export const readLocationRoute = (): Route => {
  const { pathname, search } = globalThis.location;
  if (pathname.startsWith("/dashboard")) return Route.Dashboard();
  if (pathname.startsWith("/docs")) {
    const raw = new URLSearchParams(search).get("page");
    const page = Option.getOrElse(decodeDocsPage(raw), () => "tutorial" as const);
    return Route.Docs({ page });
  }
  return Route.Home();
};

export const flags: Effect.Effect<Flags> = Effect.sync(() => ({
  route: readLocationRoute(),
}));

export const initialModel = ({ route }: Flags): Model => ({
  route,
  email: "",
  subscribePhase: SubscribePhase.Idle(),
  dashboard: DashboardState.Loading(),
  password: "",
  loginError: Option.none(),
  search: "",
  draftSubject: "",
  draftHtml: "",
  notice: Option.none(),
  mintedKey: Option.none(),
  busy: false,
});

const titleFor = (route: Route): string =>
  Route.match(route, {
    Home: () => "optkit — small, reliable email for your list",
    Docs: ({ page }) => `Docs (${page}) — optkit`,
    Dashboard: () => "Dashboard — optkit",
  });

export const OptkitApp = Html.component({
  name: "OptkitApp",
  props: Flags,
  model: Model,
  message: Message,
}).make({
  init: ($) => {
    const model = initialModel($.props);
    return Route.is("Dashboard")($.props.route)
      ? $.set(model).run(LoadDashboardCmd.make({ search: "" }))
      : model;
  },
  update: {
    Navigated: ($, { route }) => {
      const next = $.evolve({ route, notice: Option.none() });
      return Route.is("Dashboard")(route)
        ? next
            .evolve({ dashboard: DashboardState.Loading() })
            .run(PushUrl.make({ route }), LoadDashboardCmd.make({ search: $.model.search }))
        : next.run(PushUrl.make({ route }));
    },
    EditedEmail: ($, { value }) => $.evolve({ email: value }),
    SubmittedSubscribe: ($) => {
      const email = $.model.email.trim();
      if (!email) return $.model;
      return $.evolve({ subscribePhase: SubscribePhase.Sending() }).run(SubscribeCmd.make({ email }));
    },
    GotSubscribePhase: ($, { phase }) =>
      $.evolve({
        subscribePhase: phase,
        email: SubscribePhase.is("Done")(phase) ? "" : $.model.email,
      }),
    EditedPassword: ($, { value }) => $.evolve({ password: value }),
    SubmittedLogin: ($) => {
      if (!$.model.password) return $.model;
      return $.evolve({ busy: true, loginError: Option.none() }).run(LoginCmd.make({ password: $.model.password }));
    },
    GotLoginResult: ($, { ok, error }) =>
      ok
        ? $.evolve({ busy: false, password: "", loginError: Option.none(), dashboard: DashboardState.Loading() }).run(
            LoadDashboardCmd.make({ search: "" }),
          )
        : $.evolve({ busy: false, loginError: error }),
    ClickedLogout: ($) => $.evolve({ busy: true, mintedKey: Option.none() }).run(LogoutCmd.make({})),
    GotDashboard: ($, { data }) =>
      $.evolve({
        busy: false,
        draftSubject: "",
        draftHtml: "",
        dashboard: data.authed ? DashboardState.SignedIn({ data }) : DashboardState.SignedOut(),
      }),
    EditedSearch: ($, { value }) => $.evolve({ search: value }),
    SubmittedSearch: ($) => $.run(LoadDashboardCmd.make({ search: $.model.search })),
    EditedDraftSubject: ($, { value }) => $.evolve({ draftSubject: value }),
    EditedDraftHtml: ($, { value }) => $.evolve({ draftHtml: value }),
    SubmittedDraft: ($) => {
      const subject = $.model.draftSubject.trim();
      const html = $.model.draftHtml.trim();
      if (!subject || !html) return $.model;
      return $.evolve({ busy: true, notice: Option.none() }).run(CreateDraftCmd.make({ subject, html }));
    },
    ClickedSendCampaign: ($, { id }) =>
      $.evolve({ busy: true, notice: Option.some("Enqueuing campaign…") }).run(SendCampaignCmd.make({ id })),
    ClickedMintKey: ($, { label, scopes }) =>
      $.evolve({ busy: true, notice: Option.none() }).run(MintApiKeyCmd.make({ label, scopes })),
    GotApiKey: ($, { key }) => $.evolve({ busy: false, mintedKey: Option.some(key) }),
    GotNotice: ($, { text }) => $.evolve({ busy: false, notice: Option.some(text) }),
  },
  head: ({ model }) => [Head.title(titleFor(model.route))],
  view: (h, model) => appView(h, model),
});
