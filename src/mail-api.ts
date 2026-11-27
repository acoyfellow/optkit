import { buildRawMessage, type MailOptions } from "./mail";

export type EmailApiOptions = {
  accountId: string;
  token: string;
};

export function buildSendRawPayload(options: MailOptions): {
  from: string;
  recipients: string[];
  mime_message: string;
} {
  return {
    from: options.from,
    recipients: [options.to],
    mime_message: buildRawMessage(options),
  };
}

export async function sendMailViaApi(
  api: EmailApiOptions,
  options: MailOptions,
): Promise<void> {
  if (!api.accountId || !api.token) {
    throw new Error("email api is not configured");
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${api.accountId}/email/sending/send_raw`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${api.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildSendRawPayload(options)),
    },
  );
  const body = (await response.json()) as { success?: boolean; errors?: Array<{ message?: string }> };
  if (!response.ok || body.success !== true) {
    throw new Error(`email send failed: ${body.errors?.map((error) => error.message).join(", ") || response.status}`);
  }
}
