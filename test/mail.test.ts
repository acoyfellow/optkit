import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { signToken, verifyToken } from "../src/crypto";
import worker from "../src/index";
import { buildRawMessage, encodeHeaderValue, encodeQuotedPrintable } from "../src/mail";

describe("quoted-printable", () => {
  it("escapes high bytes and wraps lines", () => {
    const encoded = encodeQuotedPrintable("é".repeat(50));
    expect(encoded).toContain("=C3=A9");
    for (const line of encoded.split("\r\n")) {
      expect(line.length).toBeLessThanOrEqual(76);
    }
  });

  it("keeps ascii readable", () => {
    expect(encodeQuotedPrintable("plain text")).toBe("plain text");
  });
});

describe("headers", () => {
  it("encodes non-ascii subjects", () => {
    expect(encodeHeaderValue("olá")).toContain("=?utf-8?b?");
    expect(encodeHeaderValue("hello")).toBe("hello");
  });
});

describe("raw message", () => {
  it("includes parts and RFC 8058 headers", () => {
    const raw = buildRawMessage({
      from: "newsletter@optkit.com",
      fromName: "optkit",
      to: "a@example.com",
      subject: "Hi",
      html: "<p>Hi {{email}}</p>",
      text: "Hi",
      unsubscribeUrl: "https://optkit.com/api/unsubscribe?token=x",
      messageId: "abc@optkit.com",
      date: new Date("2026-11-07T00:00:00Z"),
    });
    expect(raw).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
    expect(raw).toContain("multipart/alternative");
    expect(raw).toContain("Content-Type: text/plain");
    expect(raw).toContain("Content-Type: text/html");
    expect(raw).toContain("Message-ID: <abc@optkit.com>");
  });
});

describe("tokens", () => {
  it("round-trips and rejects tampering", async () => {
    const token = await Effect.runPromise(signToken("secret", "body"));
    expect(await Effect.runPromise(verifyToken("secret", token))).toBe("body");
    expect(await Effect.runPromise(verifyToken("secret", `${token}x`))).toBeNull();
    expect(await Effect.runPromise(verifyToken("other", token))).toBeNull();
  });

  it("returns null instead of throwing when secret or token is empty", async () => {
    expect(await Effect.runPromise(verifyToken("", "bad.token"))).toBeNull();
    expect(await Effect.runPromise(verifyToken("secret", ""))).toBeNull();
  });
});

describe("worker entrypoint", () => {
  it("exposes fetch, queue, and email handlers on default export", () => {
    expect(typeof worker.fetch).toBe("function");
    expect(typeof worker.queue).toBe("function");
    expect(typeof worker.email).toBe("function");
  });
});
