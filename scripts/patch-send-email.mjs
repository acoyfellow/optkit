const accountId = process.env.CLOUDFLARE_PERSONAL_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_PERSONAL_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
const workerName = process.env.OPTKIT_WORKER_NAME || "optkit-worker";

if (!accountId || !token) {
  console.error("CLOUDFLARE_PERSONAL_ACCOUNT_ID and CLOUDFLARE_PERSONAL_API_TOKEN are required");
  process.exit(1);
}

const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/settings`;
const authHeaders = { authorization: `Bearer ${token}` };

const currentRes = await fetch(base, { headers: authHeaders });
const currentBody = await currentRes.json();
if (!currentRes.ok || !currentBody.success) {
  console.error("failed to fetch settings", currentRes.status, JSON.stringify(currentBody.errors));
  process.exit(1);
}

const existingBindings = currentBody.result?.bindings || [];
if (existingBindings.some((binding) => binding.type === "send_email" && binding.name === "SEND_EMAIL")) {
  console.log("send_email binding already present");
  process.exit(0);
}

const nonSecretBindings = existingBindings.filter((binding) => binding.type !== "secret_text");
const nextSettings = {
  bindings: [...nonSecretBindings, { type: "send_email", name: "SEND_EMAIL" }],
  keep_bindings: ["secret_text"],
};

const form = new FormData();
form.append("settings", JSON.stringify(nextSettings));

const patchRes = await fetch(base, {
  method: "PATCH",
  headers: authHeaders,
  body: form,
});
const patchBody = await patchRes.json();
if (!patchRes.ok || !patchBody.success) {
  console.error("patch failed", patchRes.status, JSON.stringify(patchBody.errors));
  process.exit(1);
}

console.log("attached SEND_EMAIL binding:", (patchBody.result?.bindings || []).map((b) => `${b.name}:${b.type}`).join(", "));
