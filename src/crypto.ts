import { Effect } from "effect";
import { CryptoError } from "./errors";

export function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export const pbkdf2Hex = (
  password: string,
  saltHex: string,
  iterations: number,
): Effect.Effect<string, CryptoError> =>
  Effect.tryPromise({
    try: async () => {
      const salt = new Uint8Array(saltHex.length / 2);
      for (let index = 0; index < salt.length; index += 1) {
        salt[index] = Number.parseInt(saltHex.slice(index * 2, index * 2 + 2), 16);
      }
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(password),
        "PBKDF2",
        false,
        ["deriveBits"],
      );
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        key,
        256,
      );
      return toHex(bits);
    },
    catch: (cause) => new CryptoError({ message: "pbkdf2 derive failed", cause }),
  });

export const sha256Hex = (input: string): Effect.Effect<string, CryptoError> =>
  Effect.tryPromise({
    try: async () => {
      const data = new TextEncoder().encode(input);
      return toHex(await crypto.subtle.digest("SHA-256", data));
    },
    catch: (cause) => new CryptoError({ message: "sha256 digest failed", cause }),
  });

export const hmacHex = (secret: string, input: string): Effect.Effect<string, CryptoError> => {
  if (!secret) {
    return Effect.fail(new CryptoError({ message: "signing secret is not configured" }));
  }
  return Effect.tryPromise({
    try: async () => {
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"],
      );
      return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input)));
    },
    catch: (cause) => new CryptoError({ message: "hmac sign failed", cause }),
  });
};

export function randomToken(bytes = 32): string {
  const array = new Uint8Array(bytes);
  crypto.getRandomValues(array);
  return [...array].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(left: string, right: string): boolean {
  const max = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let index = 0; index < max; index += 1) {
    diff |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return diff === 0;
}

export const signToken = (secret: string, body: string): Effect.Effect<string, CryptoError> =>
  hmacHex(secret, body).pipe(Effect.map((signature) => `${body}.${signature}`));

export const verifyToken = (secret: string, token: string): Effect.Effect<string | null> => {
  if (!secret || !token) return Effect.succeed(null);
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return Effect.succeed(null);
  const body = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  return hmacHex(secret, body).pipe(
    Effect.map((expected) => (constantTimeEqual(signature, expected) ? body : null)),
    Effect.catch(() => Effect.succeed(null)),
  );
};

export const makeConfirmToken = (secret: string): Effect.Effect<string, CryptoError> =>
  signToken(secret, `${randomToken(16)}:${Date.now().toString(36)}`);

export const makeUnsubscribeToken = (
  secret: string,
  subscriberId: string,
): Effect.Effect<string, CryptoError> => signToken(secret, `unsub:${subscriberId}`);
