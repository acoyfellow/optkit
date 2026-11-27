import { UiSchema } from "@effect/ui";
import { Schema } from "effect";
import { DashboardData } from "../../shared/protocol";
import { Route, SubscribePhase } from "./model";

export const Message = UiSchema.TaggedEnum({
  Navigated: { route: Route },
  EditedEmail: { value: Schema.String },
  SubmittedSubscribe: {},
  GotSubscribePhase: { phase: SubscribePhase },
  EditedPassword: { value: Schema.String },
  SubmittedLogin: {},
  GotLoginResult: { ok: Schema.Boolean, error: Schema.Option(Schema.String) },
  ClickedLogout: {},
  GotDashboard: { data: DashboardData },
  EditedSearch: { value: Schema.String },
  SubmittedSearch: {},
  EditedDraftSubject: { value: Schema.String },
  EditedDraftHtml: { value: Schema.String },
  SubmittedDraft: {},
  ClickedSendCampaign: { id: Schema.String },
  ClickedMintKey: { label: Schema.String, scopes: Schema.String },
  GotApiKey: { key: Schema.String },
  GotNotice: { text: Schema.String },
});
export type Message = typeof Message.Type;
