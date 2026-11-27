export type EmailTemplateInput = {
  readonly siteName?: string;
  readonly kicker?: string;
  readonly title: string;
  readonly lede?: string;
  readonly body?: string;
  readonly bodyHtml?: string;
  readonly ctaLabel?: string;
  readonly ctaUrl?: string;
  readonly unsubscribeUrl?: string;
  readonly footerNote?: string;
};

export type RenderedEmail = {
  readonly html: string;
  readonly text: string;
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const BOLD_RE = new RegExp("\\*\\*([^*]+)\\*\\*", "g");

function renderInlineMarkdown(line: string): string {
  const escaped = escapeHtml(line);
  return escaped
    .replace(
      /`([^`]+)`/g,
      '<code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;background:#f7f7f5;padding:1px 5px;border-radius:4px;">$1</code>',
    )
    .replace(BOLD_RE, "<strong>$1</strong>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" style="color:#172019;text-decoration:underline;">$1</a>',
    );
}

export function markdownToHtml(markdown: string): string {
  const blocks = markdown
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trim());
      if (lines.every((line) => line.startsWith("- ") || line.startsWith("* "))) {
        const items = lines
          .map((line) => `<li style="margin:0 0 6px;">${renderInlineMarkdown(line.slice(2))}</li>`)
          .join("");
        return `<ul style="margin:0 0 18px;padding-left:20px;color:#2b352d;font-size:16px;line-height:1.6;">${items}</ul>`;
      }
      if (block.startsWith("## ")) {
        return `<h2 style="margin:24px 0 8px;font-size:20px;line-height:1.25;letter-spacing:-0.02em;color:#172019;">${renderInlineMarkdown(block.slice(3))}</h2>`;
      }
      return `<p style="margin:0 0 16px;color:#2b352d;font-size:16px;line-height:1.6;">${lines.map(renderInlineMarkdown).join("<br>")}</p>`;
    })
    .join("\n");
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|li)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderEmailTemplate(input: EmailTemplateInput): RenderedEmail {
  const siteName = input.siteName?.trim() || "optkit";
  const kicker = input.kicker?.trim() || siteName;
  const unsubscribeUrl = input.unsubscribeUrl || "{{unsubscribe_url}}";
  const footerNote = input.footerNote?.trim() || "One email per post. Leave any time.";
  const bodyHtml = input.bodyHtml
    ? input.bodyHtml
    : input.body
      ? markdownToHtml(input.body)
      : "";

  const ledeHtml = input.lede
    ? `<p style="margin:0 0 22px;font-size:18px;line-height:1.5;color:#4a524c;">${escapeHtml(input.lede)}</p>`
    : "";

  const ctaHtml =
    input.ctaLabel && input.ctaUrl
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px;"><tr><td style="background:#172019;"><a href="${escapeHtml(input.ctaUrl)}" style="display:inline-block;padding:12px 20px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;color:#f1efe7;text-decoration:none;">${escapeHtml(input.ctaLabel)}</a></td></tr></table>`
      : "";

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(input.title)}</title>
</head>
<body style="margin:0;padding:0;background:#ffffff;color:#172019;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;">
<tr><td align="center" style="padding:28px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;text-align:left;">
<tr><td style="padding:0 0 16px;border-bottom:1px solid #eeeeee;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;font-weight:700;color:#172019;">${escapeHtml(siteName)}</td></tr>
<tr><td style="padding:28px 0 8px;">
<p style="margin:0 0 10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#ff5a36;">${escapeHtml(kicker)}</p>
<h1 style="margin:0 0 16px;font-size:30px;line-height:1.12;letter-spacing:-0.025em;color:#172019;">${escapeHtml(input.title)}</h1>
${ledeHtml}
${bodyHtml}
${ctaHtml}
</td></tr>
<tr><td style="padding:24px 0 0;border-top:1px solid #eeeeee;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.6;color:#737b75;">
<p style="margin:0 0 6px;">${escapeHtml(footerNote)}</p>
<p style="margin:0;"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#737b75;text-decoration:underline;">Unsubscribe</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const textParts = [
    kicker,
    input.title,
    "",
    ...(input.lede ? [input.lede, ""] : []),
    ...(input.body ? [input.body.trim(), ""] : input.bodyHtml ? [stripHtml(input.bodyHtml), ""] : []),
    ...(input.ctaLabel && input.ctaUrl ? [`${input.ctaLabel}: ${input.ctaUrl}`, ""] : []),
    "---",
    footerNote,
    `Unsubscribe: ${unsubscribeUrl}`,
  ];

  return {
    html,
    text: textParts.join("\n"),
  };
}

export function isFullHtmlDocument(html: string): boolean {
  const trimmed = html.trimStart().toLowerCase();
  return trimmed.startsWith("<!doctype") || trimmed.startsWith("<html");
}

export function wrapCampaignContent(input: {
  readonly subject: string;
  readonly html: string;
  readonly text?: string;
  readonly siteName?: string;
  readonly kicker?: string;
}): RenderedEmail {
  if (isFullHtmlDocument(input.html)) {
    return {
      html: input.html,
      text: input.text?.trim() ? input.text : stripHtml(input.html),
    };
  }
  const rendered = renderEmailTemplate({
    siteName: input.siteName || "optkit",
    kicker: input.kicker || "Newsletter",
    title: input.subject,
    bodyHtml: input.html,
    unsubscribeUrl: "{{unsubscribe_url}}",
  });
  return {
    html: rendered.html,
    text: input.text?.trim() ? `${input.text.trim()}\n\nUnsubscribe: {{unsubscribe_url}}` : rendered.text,
  };
}
