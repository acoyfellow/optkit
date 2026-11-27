import { Schema } from "effect";

export const DocsPage = Schema.Literals([
  "tutorial",
  "team",
  "howto",
  "reference",
  "explain",
  "pricing",
]);
export type DocsPage = typeof DocsPage.Type;

export const SubscriberSummary = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  status: Schema.String,
  created_at: Schema.String,
});
export type SubscriberSummary = typeof SubscriberSummary.Type;

export const CampaignSummary = Schema.Struct({
  id: Schema.String,
  subject: Schema.String,
  status: Schema.String,
  total: Schema.Number,
  sent: Schema.Number,
  failed: Schema.Number,
  created_at: Schema.String,
});
export type CampaignSummary = typeof CampaignSummary.Type;

export const DashboardData = Schema.Struct({
  authed: Schema.Boolean,
  accountId: Schema.String,
  listId: Schema.String,
  total: Schema.Number,
  subscribers: Schema.Array(SubscriberSummary),
  campaigns: Schema.Array(CampaignSummary),
});
export type DashboardData = typeof DashboardData.Type;

export const SubscribeInput = Schema.Struct({
  email: Schema.String,
  account: Schema.optional(Schema.String),
  list: Schema.optional(Schema.String),
  source: Schema.optional(Schema.String),
  turnstile: Schema.optional(Schema.NullOr(Schema.String)),
});
export type SubscribeInput = typeof SubscribeInput.Type;

export const CampaignDraftInput = Schema.Struct({
  subject: Schema.String,
  html: Schema.String,
  text: Schema.optional(Schema.String),
  list: Schema.optional(Schema.String),
});
export type CampaignDraftInput = typeof CampaignDraftInput.Type;

export const TestSendInput = Schema.Struct({
  to: Schema.String,
});
export type TestSendInput = typeof TestSendInput.Type;

export const CreateApiKeyInput = Schema.Struct({
  label: Schema.optional(Schema.String),
  scopes: Schema.optional(Schema.String),
});
export type CreateApiKeyInput = typeof CreateApiKeyInput.Type;

export const ApiKeyResponse = Schema.Struct({
  ok: Schema.Boolean,
  id: Schema.String,
  key: Schema.String,
});
export type ApiKeyResponse = typeof ApiKeyResponse.Type;

export const PublishMode = Schema.Literals(["draft", "test", "send"]);
export type PublishMode = typeof PublishMode.Type;

export const PublishInput = Schema.Struct({
  externalId: Schema.String,
  subject: Schema.String,
  kicker: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  lede: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  html: Schema.optional(Schema.String),
  ctaLabel: Schema.optional(Schema.String),
  ctaUrl: Schema.optional(Schema.String),
  siteName: Schema.optional(Schema.String),
  footerNote: Schema.optional(Schema.String),
  list: Schema.optional(Schema.String),
  mode: Schema.optional(PublishMode),
  testTo: Schema.optional(Schema.String),
});
export type PublishInput = typeof PublishInput.Type;

export const ImportLegacyInput = Schema.Struct({
  addresses: Schema.Array(Schema.String),
});
export type ImportLegacyInput = typeof ImportLegacyInput.Type;
