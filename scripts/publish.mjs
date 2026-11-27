const args = process.argv.slice(2);
const opts = {};
for (let i = 0; i < args.length; i += 1) {
  const token = args[i];
  if (token.startsWith("--")) {
    const key = token.slice(2);
    const next = args[i + 1];
    if (next && !next.startsWith("--")) {
      opts[key] = next;
      i += 1;
    } else {
      opts[key] = "true";
    }
  }
}

const baseUrl = opts.url || process.env.OPTKIT_URL || "https://optkit.com";
const apiKey = opts["api-key"] || process.env.OPTKIT_API_KEY || process.env.OPTKIT_CI_KEY || "";
const payload = {
  externalId: opts["external-id"] || process.env.OPTKIT_EXTERNAL_ID || "",
  subject: opts.subject || process.env.OPTKIT_SUBJECT || "",
  kicker: opts.kicker || process.env.OPTKIT_KICKER || undefined,
  title: opts.title || process.env.OPTKIT_TITLE || undefined,
  lede: opts.lede || process.env.OPTKIT_LEDE || undefined,
  body: opts.body || process.env.OPTKIT_BODY || undefined,
  ctaLabel: opts["cta-label"] || process.env.OPTKIT_CTA_LABEL || undefined,
  ctaUrl: opts["cta-url"] || process.env.OPTKIT_CTA_URL || undefined,
  siteName: opts["site-name"] || process.env.OPTKIT_SITE_NAME || undefined,
  list: opts.list || process.env.OPTKIT_LIST || "list-1",
  mode: opts.mode || process.env.OPTKIT_MODE || "draft",
  testTo: opts["test-to"] || process.env.OPTKIT_TEST_TO || undefined,
};

if (!payload.externalId || !payload.subject) {
  console.error("Usage: node scripts/publish.mjs --external-id <slug> --subject <subject> [--mode draft|test|send] [--kicker ...] [--lede ...] [--body ...] [--cta-label ...] [--cta-url ...] [--test-to ...]");
  process.exit(1);
}

if (opts["dry-run"] === "true") {
  console.log(JSON.stringify({ dryRun: true, url: `${baseUrl}/api/v1/publish`, payload }, null, 2));
  process.exit(0);
}

if (!apiKey) {
  console.error("OPTKIT_CI_KEY or OPTKIT_API_KEY is required");
  process.exit(1);
}

const response = await fetch(`${baseUrl}/api/v1/publish`, {
  method: "POST",
  headers: {
    authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(payload),
});
const text = await response.text();
console.log(text);
if (!response.ok) process.exit(1);
