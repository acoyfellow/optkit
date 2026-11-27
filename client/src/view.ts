import type { Html } from "@effect/ui/html";
import { Option } from "effect";
import type { DocsPage } from "../../shared/protocol";
import { Message } from "./message";
import { DashboardState, type Model, Route, SubscribePhase } from "./model";

type H = Html.H<Message>;

const DOC_RAIL: ReadonlyArray<{ readonly page: DocsPage; readonly label: string }> = [
  { page: "tutorial", label: "Learn Tutorial" },
  { page: "team", label: "Join Your team" },
  { page: "howto", label: "Do How-to" },
  { page: "reference", label: "Look up Reference" },
  { page: "explain", label: "Understand Explanation" },
  { page: "pricing", label: "Pricing" },
];

const navButton = (
  h: H,
  label: string,
  route: Route,
  style = "text-[13px] font-mono text-ink/55 hover:text-ink cursor-pointer bg-transparent border-0 p-0",
) => h.button.attr("type", "button").class(style).on("click", Message.Navigated({ route })).children(label);

const topHeader = (h: H, model: Model) => {
  const signedIn = DashboardState.is("SignedIn")(model.dashboard);
  return h.header.class("flex items-center justify-between px-5 py-3.5 border-b border-line").children(
    navButton(h, "optkit", Route.Home(), "font-mono font-black text-ink cursor-pointer bg-transparent border-0 p-0 text-[16px]"),
    h.nav.class("flex items-center gap-3.5").children(
      navButton(h, "Docs", Route.Docs({ page: "tutorial" })),
      navButton(h, "How it works", Route.Docs({ page: "explain" })),
      navButton(h, "Pricing", Route.Docs({ page: "pricing" })),
      navButton(h, "API", Route.Docs({ page: "reference" })),
      h.a
        .attrs({ href: "https://github.com/acoyfellow/optkit", target: "_blank", rel: "noreferrer" })
        .class("text-[13px] font-mono text-ink/55 hover:text-ink no-underline")
        .children("GitHub"),
      navButton(
        h,
        signedIn ? "Dashboard" : "Sign in",
        Route.Dashboard(),
        "bg-ink text-cream px-3 py-1.5 rounded-full text-[13px] font-mono cursor-pointer border-0",
      ),
    ),
  );
};

const footer = (h: H) =>
  h.footer.class("border-t border-line px-5 py-3.5 font-mono text-[12px] text-ink/45 flex gap-4").children(
    h.span.children("optkit"),
    h.a
      .attrs({ href: "https://github.com/acoyfellow/optkit", target: "_blank", rel: "noreferrer" })
      .class("text-inherit underline")
      .children("GitHub"),
    navButton(
      h,
      "Docs",
      Route.Docs({ page: "tutorial" }),
      "text-inherit underline cursor-pointer bg-transparent border-0 p-0 font-mono text-[12px]",
    ),
  );

const homeView = (h: H, model: Model) => {
  const sending = SubscribePhase.is("Sending")(model.subscribePhase);
  const statusText = SubscribePhase.match(model.subscribePhase, {
    Idle: () => "",
    Sending: () => "Sending…",
    Done: () => "Check your inbox to confirm.",
    Known: () => "You are already subscribed.",
    Failed: ({ message }) => message,
  });

  return h.article.class("col-span-full").children(
    h.p.class("font-mono text-[12px] text-kicker m-0").children("Newsletter"),
    h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children(
      "Small, reliable email for your list.",
    ),
    h.p.class("text-[16px] text-ink/70 leading-relaxed my-3").children(
      "Your list lives in D1. Campaigns go through queues. Every email carries a real one-click unsubscribe.",
    ),
    h.p.class("text-[16px] text-ink/70 leading-relaxed my-3").children(
      "Pricing stance: bring your account, pay Cloudflare direct. No per-seat markup.",
    ),
    h.form
      .id("optkit-form")
      .class("flex max-w-[26rem] border-2 border-ink mt-4")
      .on("submit", Message.SubmittedSubscribe())
      .children(
        h.label.class("sr-only").attr("for", "email").children("Email"),
        h.input
          .id("email")
          .attrs({ type: "email", required: "", placeholder: "you@domain.com" })
          .value(model.email)
          .disabled(sending)
          .class("flex-1 min-w-0 px-3 py-2.5 border-0 outline-none text-[15px]")
          .on("input", ({ value }) => Message.EditedEmail({ value })),
        h.button
          .attr("type", "submit")
          .disabled(sending)
          .class("border-0 border-l-2 border-ink bg-ink text-cream px-3.5 cursor-pointer text-[14px]")
          .children(sending ? "…" : "Subscribe"),
      ),
    h.p.id("optkit-msg").class("font-mono text-[12px] text-ink/60 mt-2 min-h-[1.25rem]").children(statusText),
    h.p.class("font-mono text-[12px] text-ink/55 mt-1").children(
      "One email per post. Leave any time. ",
      navButton(
        h,
        "Read the tutorial",
        Route.Docs({ page: "tutorial" }),
        "underline text-ink cursor-pointer bg-transparent border-0 p-0 font-mono text-[12px]",
      ),
    ),
  );
};

const codeBlock = (h: H, text: string) =>
  h.pre.class("bg-panel border border-line rounded-lg p-3 overflow-auto font-mono text-[12px] my-3").children(text);

const docsBody = (h: H, page: DocsPage) => {
  if (page === "team") {
    return h.article.children(
      h.p.class("font-mono text-[12px] text-kicker m-0").children("Join"),
      h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Bring your own account"),
      h.p.class("text-[16px] text-ink/70 leading-relaxed").children(
        "optkit runs on your Cloudflare account. Your D1, queues, and Email Sending are yours.",
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Use"),
      h.p.class("text-[15px] text-ink/80").children("Sign in as owner, create a list, import CSV, compose a campaign, send it."),
    );
  }
  if (page === "howto") {
    return h.article.children(
      h.p.class("font-mono text-[12px] text-kicker m-0").children("Do"),
      h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Embed and publish from CI/CD"),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Embed the form"),
      h.p.class("text-[16px] text-ink/70 leading-relaxed").children("One script tag. The form posts to the public API."),
      codeBlock(
        h,
        `<script src="https://optkit.com/embed.js"></script>\n<div data-optkit data-optkit-account="account-1" data-optkit-list="list-1"></div>`,
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Publish from CI/CD (GitHub Actions)"),
      h.p.class("text-[15px] text-ink/80 leading-relaxed").children(
        "1. Open Dashboard → click Mint CI/CD publish key (scope: read,write,ci:send).",
      ),
      h.p.class("text-[15px] text-ink/80 leading-relaxed").children(
        "2. Add it to your repo as GitHub Actions secret OPTKIT_CI_KEY.",
      ),
      h.p.class("text-[15px] text-ink/80 leading-relaxed").children(
        "3. Call POST /api/v1/publish with an externalId (your post slug). optkit wraps your post in the default email template and refuses to send the same externalId twice.",
      ),
      codeBlock(
        h,
        [
          "name: Publish Newsletter",
          "on:",
          "  workflow_dispatch:",
          "    inputs:",
          "      mode: { type: choice, default: draft, options: [draft, test, send] }",
          "      test_to: { type: string, required: false }",
          "  push:",
          "    branches: [main]",
          '    paths: ["src/lib/articles.ts"]',
          "",
          "jobs:",
          "  publish:",
          "    runs-on: ubuntu-latest",
          "    steps:",
          "      - uses: actions/checkout@v4",
          "      - name: Publish to optkit",
          "        env:",
          "          OPTKIT_CI_KEY: ${{ secrets.OPTKIT_CI_KEY }}",
          "          OPTKIT_MODE: ${{ github.event_name == 'workflow_dispatch' && inputs.mode || 'draft' }}",
          "        run: bun run scripts/publish-newsletter.mjs",
        ].join("\n"),
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Default email template"),
      h.p.class("text-[15px] text-ink/80 leading-relaxed").children(
        "Pass structured fields (kicker, title, lede, body markdown, ctaLabel, ctaUrl) or an HTML fragment. optkit renders a clean 560px email + plain-text copy with a signed Unsubscribe footer. Preview any draft in Dashboard → Preview before sending.",
      ),
    );
  }
  if (page === "reference") {
    return h.article.children(
      h.p.class("font-mono text-[12px] text-kicker m-0").children("Look up"),
      h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("API and tools"),
      h.p.class("text-[16px] text-ink/70 leading-relaxed").children(
        "Every route needs an owner session or an API key, and only ever shows your own lists.",
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("API"),
      codeBlock(
        h,
        `POST /api/subscribe            subscribe (double opt-in)
GET  /api/confirm              confirm via signed link
POST /api/unsubscribe          one-click unsubscribe
GET  /api/v1/lists/:id         list subscribers (key)
POST /api/v1/campaigns         draft (key)
POST /api/v1/campaigns/:id/send send (owner confirm)\nPOST /api/v1/publish           idempotent CI/CD publish (draft|test|send)`,
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("POST /api/v1/publish fields"),
      codeBlock(
        h,
        `externalId  required  unique slug (e.g. "coey.dev:layers") — never sent twice
subject     required  email subject line
mode        optional  "draft" (default) | "test" | "send" (requires ci:send scope)
testTo      optional  recipient email when mode is "test"
siteName    optional  header brand name (default: "optkit")
kicker      optional  small orange monospace label above the title
title       optional  email heading (defaults to subject)
lede        optional  one-sentence subhead
body        optional  plain text or lightweight markdown (paragraphs, lists, **bold**, \`code\`, links)
ctaLabel    optional  button label (e.g. "Read the post")
ctaUrl      optional  button URL`,
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("MCP"),
      h.table.class("w-full border-collapse text-[13px]").children(
        h.thead.children(
          h.tr.children(
            h.th.class("border-b border-line py-1.5 pr-3 text-left").children("Tool"),
            h.th.class("border-b border-line py-1.5 text-left").children("What it does"),
          ),
        ),
        h.tbody.children(
          ...[
            ["list_lists", "Your lists and totals."],
            ["list_subscribers", "Confirmed subscribers."],
            ["draft_campaign", "Draft without sending."],
            ["preview_campaign", "Preview with substitutions."],
            ["send_test", "Send a test email."],
            ["send_campaign", "Needs an owner confirmation token."],
            ["campaign_status", "Send counts."],
          ].map(([tool, desc]) =>
            h.tr.children(
              h.td.class("border-b border-line py-1.5 pr-3 font-mono").children(tool!),
              h.td.class("border-b border-line py-1.5").children(desc!),
            ),
          ),
        ),
      ),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Limits"),
      h.p.class("text-[15px] text-ink/70").children(
        "5 subscribes per IP or email per minute. Unconfirmed addresses never receive campaigns.",
      ),
    );
  }
  if (page === "explain") {
    return h.article.children(
      h.p.class("font-mono text-[12px] text-kicker m-0").children("Understand"),
      h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("How it works"),
      h.p.class("text-[16px] text-ink/70 leading-relaxed").children("D1 is the source of truth. Queues fan out. Email Sending delivers."),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Idempotent sends"),
      h.p.class("text-[15px] text-ink/80").children("Every (campaign, subscriber) pair is claimed once. A retry cannot double-send."),
      h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("One-click unsubscribe"),
      h.p.class("text-[15px] text-ink/80").children("List-Unsubscribe and List-Unsubscribe-Post headers plus a signed link in the body (RFC 8058)."),
    );
  }
  if (page === "pricing") {
    return h.article.children(
      h.p.class("font-mono text-[12px] text-kicker m-0").children("Pricing"),
      h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Bring your account"),
      h.p.class("text-[16px] text-ink/70 leading-relaxed").children(
        "optkit has no per-seat markup. You pay Cloudflare direct for D1, Queues, and Email Sending usage. The Worker runs on the free tier for most lists.",
      ),
    );
  }
  return h.article.children(
    h.p.class("font-mono text-[12px] text-kicker m-0").children("Learn"),
    h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Run your first list"),
    h.p.class("text-[16px] text-ink/70 leading-relaxed").children("About two minutes. Subscribe, confirm, send one campaign."),
    h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("1. Subscribe"),
    codeBlock(h, `POST /api/subscribe
{ "email": "you@domain.com" }`),
    h.p.class("text-[15px] text-ink/80").children("A confirm email arrives within seconds. Confirm links expire in 24 hours."),
    h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("2. Confirm"),
    h.p.class("text-[15px] text-ink/80").children("Click the confirm link. You are confirmed and safe to receive campaigns."),
    h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("3. Send"),
    codeBlock(h, `POST /api/admin/campaigns
{ "subject": "Hello", "html": "<p>Hi {{email}}</p>" }`),
    h.p.class("text-[15px] text-ink/80").children("Send enqueues one message per confirmed subscriber. Retries land on the DLQ after three attempts."),
  );
};

const docsView = (h: H, page: DocsPage) => [
  h.aside.class("flex flex-col gap-0.5 pt-2").children(
    ...DOC_RAIL.map((item) =>
      h.button
        .attr("type", "button")
        .class(
          "text-left font-mono text-[13px] px-2 py-1.5 rounded-md border-0 cursor-pointer",
          item.page === page ? "bg-ink text-cream" : "bg-transparent text-ink/55 hover:bg-cream/60 hover:text-ink",
        )
        .on("click", Message.Navigated({ route: Route.Docs({ page: item.page }) }))
        .children(item.label),
    ),
  ),
  docsBody(h, page),
];

const dashboardView = (h: H, model: Model) =>
  DashboardState.match(model.dashboard, {
    Loading: () =>
      h.article.class("col-span-full").children(
        h.p.class("font-mono text-[12px] text-kicker m-0").children("Owner"),
        h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Loading…"),
      ),
    SignedOut: () =>
      h.article.class("col-span-full").children(
        h.p.class("font-mono text-[12px] text-kicker m-0").children("Owner"),
        h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Owner sign in"),
        h.p.class("text-[16px] text-ink/70 leading-relaxed").children("Sign in to manage lists, campaigns, and API keys."),
        h.form
          .class("flex max-w-[26rem] border-2 border-ink mt-4")
          .on("submit", Message.SubmittedLogin())
          .children(
            h.label.class("sr-only").attr("for", "password").children("Password"),
            h.input
              .id("password")
              .attrs({ type: "password", name: "password", required: "", placeholder: "Owner password" })
              .value(model.password)
              .disabled(model.busy)
              .class("flex-1 min-w-0 px-3 py-2.5 border-0 outline-none text-[15px]")
              .on("input", ({ value }) => Message.EditedPassword({ value })),
            h.button
              .attr("type", "submit")
              .disabled(model.busy)
              .class("border-0 border-l-2 border-ink bg-ink text-cream px-3.5 cursor-pointer text-[14px]")
              .children(model.busy ? "…" : "Sign in"),
          ),
        ...Option.match(model.loginError, {
          onNone: () => [],
          onSome: (err) => [h.p.class("font-mono text-[12px] text-kicker mt-2").children(err)],
        }),
      ),
    SignedIn: ({ data }) =>
      h.article.class("col-span-full").children(
        h.p.class("font-mono text-[12px] text-kicker m-0").children("Owner"),
        h.h1.class("text-[40px] font-black tracking-[-0.03em] leading-[1.05] my-2.5").children("Dashboard"),
        h.p.class("text-[15px] text-ink/70").children(
          "Account ",
          h.code.class("font-mono text-[12px]").children(data.accountId),
          " · list ",
          h.code.class("font-mono text-[12px]").children(data.listId),
          ` · ${data.total} subscribers · `,
          h.a.attr("href", "/api/admin/subscribers.csv").class("underline text-ink").children("Export CSV"),
        ),
        ...Option.match(model.notice, {
          onNone: () => [],
          onSome: (text) => [h.p.class("font-mono text-[12px] text-kicker my-2").children(text)],
        }),
        h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Subscribers"),
        h.form
          .class("flex max-w-[22rem] border border-line mb-3")
          .on("submit", Message.SubmittedSearch())
          .children(
            h.input
              .attrs({ type: "search", placeholder: "Search email…" })
              .value(model.search)
              .class("flex-1 min-w-0 px-2.5 py-1.5 border-0 outline-none text-[13px]")
              .on("input", ({ value }) => Message.EditedSearch({ value })),
            h.button
              .attr("type", "submit")
              .class("border-0 border-l border-line bg-panel px-3 text-[12px] font-mono cursor-pointer")
              .children("Filter"),
          ),
        h.table.class("w-full border-collapse text-[13px]").children(
          h.thead.children(
            h.tr.children(
              h.th.class("border-b border-line py-1.5 pr-3 text-left").children("Email"),
              h.th.class("border-b border-line py-1.5 pr-3 text-left").children("Status"),
              h.th.class("border-b border-line py-1.5 text-left").children("Added"),
            ),
          ),
          h.tbody.children(
            ...(data.subscribers.length > 0
              ? data.subscribers.map((sub) =>
                  h.tr.children(
                    h.td.class("border-b border-line py-1.5 pr-3 font-mono").children(sub.email),
                    h.td.class("border-b border-line py-1.5 pr-3").children(sub.status),
                    h.td.class("border-b border-line py-1.5 font-mono text-ink/60").children(sub.created_at.slice(0, 10)),
                  ),
                )
              : [h.tr.children(h.td.attrs({ colspan: "3" }).class("py-2 text-ink/50").children("None yet"))]),
          ),
        ),
        h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Campaigns"),
        h.table.class("w-full border-collapse text-[13px]").children(
          h.thead.children(
            h.tr.children(
              h.th.class("border-b border-line py-1.5 pr-3 text-left").children("Subject"),
              h.th.class("border-b border-line py-1.5 pr-3 text-left").children("Status"),
              h.th.class("border-b border-line py-1.5 pr-3 text-left").children("Sent"),
              h.th.class("border-b border-line py-1.5 text-left").children("Action"),
            ),
          ),
          h.tbody.children(
            ...(data.campaigns.length > 0
              ? data.campaigns.map((camp) =>
                  h.tr.children(
                    h.td.class("border-b border-line py-1.5 pr-3").children(camp.subject),
                    h.td.class("border-b border-line py-1.5 pr-3 font-mono").children(camp.status),
                    h.td.class("border-b border-line py-1.5 pr-3 font-mono").children(`${camp.sent}/${camp.total}`),
                    h.td.class("border-b border-line py-1.5").children(
                      h.div.class("flex items-center gap-2").children(
                        h.a
                          .attrs({ href: `/api/admin/campaigns/${camp.id}/preview.html`, target: "_blank", rel: "noreferrer" })
                          .class("font-mono text-[12px] underline text-ink")
                          .children("Preview"),
                        ...(camp.status === "draft"
                          ? [
                              h.button
                                .attr("type", "button")
                                .disabled(model.busy)
                                .class("bg-ink text-cream border-0 px-2.5 py-1 text-[12px] font-mono cursor-pointer")
                                .on("click", Message.ClickedSendCampaign({ id: camp.id }))
                                .children("Send"),
                            ]
                          : []),
                      ),
                    ),
                  ),
                )
              : [h.tr.children(h.td.attrs({ colspan: "4" }).class("py-2 text-ink/50").children("None yet"))]),
          ),
        ),
        h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("Draft a campaign"),
        h.form
          .class("flex flex-col gap-2 max-w-[32rem]")
          .on("submit", Message.SubmittedDraft())
          .children(
            h.input
              .id("camp-subject")
              .attrs({ required: "", placeholder: "Subject" })
              .value(model.draftSubject)
              .class("px-2.5 py-2 border border-line text-[14px]")
              .on("input", ({ value }) => Message.EditedDraftSubject({ value })),
            h.textarea
              .id("camp-html")
              .attrs({ rows: "4", required: "", placeholder: "<p>Hello {{email}}</p>" })
              .value(model.draftHtml)
              .class("px-2.5 py-2 border border-line text-[14px] font-mono")
              .on("input", ({ value }) => Message.EditedDraftHtml({ value })),
            h.button
              .attr("type", "submit")
              .disabled(model.busy)
              .class("self-start bg-ink text-cream border-0 px-3.5 py-2 text-[13px] cursor-pointer")
              .children("Create draft"),
          ),
        h.h2.class("text-[20px] font-bold tracking-[-0.02em] mt-7 mb-2").children("API keys"),
        h.div.class("flex flex-wrap items-center gap-2.5").children(
          h.button
            .attr("type", "button")
            .disabled(model.busy)
            .class("bg-transparent border border-ink px-3 py-1.5 text-[13px] font-mono cursor-pointer")
            .on("click", Message.ClickedMintKey({ label: "agent", scopes: "read,write" }))
            .children("Mint agent key"),
          h.button
            .attr("type", "button")
            .disabled(model.busy)
            .class("bg-ink text-cream border-0 px-3 py-1.5 text-[13px] font-mono cursor-pointer")
            .on("click", Message.ClickedMintKey({ label: "ci-cd", scopes: "read,write,ci:send" }))
            .children("Mint CI/CD publish key"),
        ),
        ...Option.match(model.mintedKey, {
          onNone: () => [],
          onSome: (key) => [codeBlock(h, key)],
        }),
        h.div.class("mt-8").children(
          h.button
            .attr("type", "button")
            .class("bg-transparent border border-ink px-3 py-1.5 text-[13px] cursor-pointer")
            .on("click", Message.ClickedLogout())
            .children("Sign out"),
        ),
      ),
  });

export const appView = (h: H, model: Model) =>
  h.div.class("min-h-screen flex flex-col").children(
    topHeader(h, model),
    h.main
      .class("grid grid-cols-1 md:grid-cols-[220px_minmax(0,640px)] gap-8 md:gap-12 max-w-[960px] w-full mx-auto px-5 py-7 flex-1")
      .children(
        ...Route.match(model.route, {
          Home: () => [homeView(h, model)],
          Docs: ({ page }) => docsView(h, page),
          Dashboard: () => [dashboardView(h, model)],
        }),
      ),
    footer(h),
  );
