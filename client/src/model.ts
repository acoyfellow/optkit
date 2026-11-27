import { UiSchema } from "@effect/ui";
import { Schema } from "effect";
import { DashboardData, DocsPage } from "../../shared/protocol";

export const Route = UiSchema.TaggedEnum({
  Home: {},
  Docs: { page: DocsPage },
  Dashboard: {},
});
export type Route = typeof Route.Type;

export const SubscribePhase = UiSchema.TaggedEnum({
  Idle: {},
  Sending: {},
  Done: {},
  Known: {},
  Failed: { message: Schema.String },
});
export type SubscribePhase = typeof SubscribePhase.Type;

export const DashboardState = UiSchema.TaggedEnum({
  Loading: {},
  SignedOut: {},
  SignedIn: { data: DashboardData },
});
export type DashboardState = typeof DashboardState.Type;

export const Model = Schema.Struct({
  route: Route,
  email: Schema.String,
  subscribePhase: SubscribePhase,
  dashboard: DashboardState,
  password: Schema.String,
  loginError: Schema.Option(Schema.String),
  search: Schema.String,
  draftSubject: Schema.String,
  draftHtml: Schema.String,
  notice: Schema.Option(Schema.String),
  mintedKey: Schema.Option(Schema.String),
  busy: Schema.Boolean,
});
export type Model = typeof Model.Type;
