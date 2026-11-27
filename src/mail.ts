import { EmailMessage } from "cloudflare:email";
import { Context, Effect, Layer } from "effect";
import { MailError } from "./errors";
import type { Env } from "./env";

export type MailOptions = {
  readonly from: string;
  readonly fromName: string;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly unsubscribeUrl: string;
  readonly messageId: string;
  readonly date: Date;
};

export type SendTransactionalInput = {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly unsubscribeUrl: string;
  readonly messageId?: string;
};

export function encodeQuotedPrintable(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let output = "";
  let lineLength = 0;
  for (const byte of bytes) {
    if (byte === 10) {
      output += "\r\n";
      lineLength = 0;
      continue;
    }
    if (byte === 13) continue;
    const isSafe =
      (byte >= 33 && byte <= 60) ||
      (byte >= 62 && byte <= 126) ||
      byte === 32 ||
      byte === 9;
    const escaped = isSafe
      ? String.fromCharCode(byte)
      : `=${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    if (lineLength + escaped.length > 74) {
      output += "=\r\n";
      lineLength = 0;
    }
    output += escaped;
    lineLength += escaped.length;
  }
  return output;
}

export function encodeHeaderValue(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(value)));
  return `=?utf-8?b?${base64}?=`;
}

export function buildRawMessage(options: MailOptions): string {
  const boundary = `----optkit_${options.messageId.replace(/[^A-Za-z0-9]/g, "")}`;
  const textPart = encodeQuotedPrintable(options.text);
  const htmlPart = encodeQuotedPrintable(options.html);
  const headers = [
    `From: ${encodeHeaderValue(options.fromName)} <${options.from}>`,
    `To: ${options.to}`,
    `Subject: ${encodeHeaderValue(options.subject)}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    `Message-ID: <${options.messageId}>`,
    `Date: ${options.date.toUTCString()}`,
    `List-Unsubscribe: <${options.unsubscribeUrl}>`,
    `List-Unsubscribe-Post: List-Unsubscribe=One-Click`,
  ];
  return [
    ...headers,
    "",
    `--${boundary}`,
    `Content-Type: text/plain; charset=utf-8`,
    `Content-Transfer-Encoding: quoted-printable`,
    "",
    textPart,
    `--${boundary}`,
    `Content-Type: text/html; charset=utf-8`,
    `Content-Transfer-Encoding: quoted-printable`,
    "",
    htmlPart,
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

export interface MailerShape {
  readonly send: (input: SendTransactionalInput) => Effect.Effect<void, MailError>;
}

export class Mailer extends Context.Service<Mailer, MailerShape>()("optkit/Mailer") {}

export const MailerLive = (env: Pick<Env, "SEND_EMAIL" | "SENDER_EMAIL" | "FROM_NAME">) =>
  Layer.succeed(Mailer, {
    send: (input) => {
      if (!env.SEND_EMAIL) {
        return Effect.fail(new MailError({ message: "SEND_EMAIL binding is not configured" }));
      }
      const raw = buildRawMessage({
        from: env.SENDER_EMAIL,
        fromName: env.FROM_NAME,
        to: input.to,
        subject: input.subject,
        html: input.html,
        text: input.text,
        unsubscribeUrl: input.unsubscribeUrl,
        messageId: input.messageId ?? `${crypto.randomUUID()}@optkit.com`,
        date: new Date(),
      });
      return Effect.tryPromise({
        try: async () => {
          const message = new EmailMessage(env.SENDER_EMAIL, input.to, raw);
          await env.SEND_EMAIL.send(message);
        },
        catch: (cause) => new MailError({ message: `email send failed: ${String(cause)}`, cause }),
      });
    },
  });
