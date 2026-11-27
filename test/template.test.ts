import { describe, expect, it } from "vitest";
import { markdownToHtml, renderEmailTemplate, wrapCampaignContent } from "../src/template";

describe("default email template", () => {
  it("renders structured post email with CTA and unsubscribe footer", () => {
    const rendered = renderEmailTemplate({
      siteName: "coey.dev",
      kicker: "coey.dev · 053",
      title: "Layering model calls",
      lede: "Eight ways to stack fast and slow models.",
      body: "Read **notes** and check `optkit`.\n\n- First\n- Second",
      ctaLabel: "Read the post",
      ctaUrl: "https://coey.dev/layers",
      unsubscribeUrl: "https://optkit.com/api/unsubscribe?token=abc",
    });
    expect(rendered.html).toContain("<!doctype html>");
    expect(rendered.html).toContain("coey.dev · 053");
    expect(rendered.html).toContain("Layering model calls");
    expect(rendered.html).toContain("<strong>notes</strong>");
    expect(rendered.html).toContain("Read the post");
    expect(rendered.html).toContain("https://optkit.com/api/unsubscribe?token=abc");
    expect(rendered.text).toContain("Read the post: https://coey.dev/layers");
    expect(rendered.text).toContain("Unsubscribe: https://optkit.com/api/unsubscribe?token=abc");
  });

  it("wraps HTML fragments while preserving full HTML documents", () => {
    const wrapped = wrapCampaignContent({
      subject: "Issue 1",
      html: "<p>Hello {{email}}</p>",
    });
    expect(wrapped.html).toContain("<!doctype html>");
    expect(wrapped.html).toContain("{{unsubscribe_url}}");

    const rawDoc = "<!doctype html><html><body>Custom</body></html>";
    const passthrough = wrapCampaignContent({
      subject: "Custom",
      html: rawDoc,
      text: "Custom",
    });
    expect(passthrough.html).toBe(rawDoc);
  });

  it("escapes HTML inside markdown safely", () => {
    const html = markdownToHtml("Check <script>alert(1)</script> now");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
