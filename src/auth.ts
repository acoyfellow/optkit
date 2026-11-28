import { Context, Effect, Layer } from "effect";
import { constantTimeEqual, hmacHex, pbkdf2Hex, sha256Hex } from "./crypto";
import type { CryptoError } from "./errors";
import type { Env } from "./env";

export const COOKIE_NAME = "__Host-optkit_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export function sessionCookie(value: string, maxAge: number): string {
  return [
    `${COOKIE_NAME}=${value}`,
    "Path=/",
    "Secure",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ].join("; ");
}

export function clearSessionCookie(): string {
  return sessionCookie("", 0);
}

export interface AuthServiceShape {
  readonly makeSession: () => Effect.Effect<string, CryptoError>;
  readonly readSession: (cookieHeader: string | null) => Effect.Effect<boolean>;
  readonly checkOwnerPassword: (candidate: string) => Effect.Effect<boolean>;
  readonly verifyTurnstile: (token: string | null) => Effect.Effect<boolean>;
}

export class AuthService extends Context.Service<AuthService, AuthServiceShape>()("optkit/AuthService") {}

export const AuthLive = (
  env: Pick<Env, "OWNER_PASSWORD_HASH" | "SESSION_SECRET" | "TURNSTILE_SECRET">,
) =>
  Layer.succeed(AuthService, {
    makeSession: () => {
      const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
      const body = `owner:${expires}`;
      return hmacHex(env.SESSION_SECRET, body).pipe(Effect.map((sig) => `${body}.${sig}`));
    },
    readSession: (cookieHeader) => {
      if (!env.SESSION_SECRET || !cookieHeader) return Effect.succeed(false);
      const match = cookieHeader
        .split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${COOKIE_NAME}=`));
      if (!match) return Effect.succeed(false);
      const token = match.slice(COOKIE_NAME.length + 1);
      const separator = token.lastIndexOf(".");
      if (separator <= 0) return Effect.succeed(false);
      const body = token.slice(0, separator);
      const signature = token.slice(separator + 1);
      return hmacHex(env.SESSION_SECRET, body).pipe(
        Effect.map((expected) => {
          if (!constantTimeEqual(signature, expected)) return false;
          const [subject, expiresRaw] = body.split(":");
          if (subject !== "owner") return false;
          const expires = Number(expiresRaw);
          return Number.isFinite(expires) && expires * 1000 >= Date.now();
        }),
        Effect.catch(() => Effect.succeed(false)),
      );
    },
    checkOwnerPassword: (candidate) => {
      const stored = env.OWNER_PASSWORD_HASH;
      if (!stored || !candidate) return Effect.succeed(false);
      if (stored.startsWith("pbkdf2$")) {
        const [, iterRaw, saltHex, expected] = stored.split("$");
        const iterations = Number(iterRaw);
        if (!saltHex || !expected || !Number.isFinite(iterations) || iterations < 10_000) {
          return Effect.succeed(false);
        }
        return pbkdf2Hex(candidate, saltHex, iterations).pipe(
          Effect.map((hash) => constantTimeEqual(hash, expected)),
          Effect.catch(() => Effect.succeed(false)),
        );
      }
      return sha256Hex(candidate).pipe(
        Effect.map((hash) => constantTimeEqual(hash, stored)),
        Effect.catch(() => Effect.succeed(false)),
      );
    },
    verifyTurnstile: (token) => {
      const secret = env.TURNSTILE_SECRET;
      if (!secret) return Effect.succeed(true);
      if (!token) return Effect.succeed(false);
      return Effect.tryPromise({
        try: async () => {
          const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ secret, response: token }),
          });
          const result = (await response.json()) as { success?: boolean };
          return result.success === true;
        },
        catch: () => false,
      }).pipe(Effect.catch(() => Effect.succeed(false)));
    },
  });
