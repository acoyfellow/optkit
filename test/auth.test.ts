import { pbkdf2Sync } from "node:crypto";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { AuthLive, AuthService } from "../src/auth";
import { sha256Hex } from "../src/crypto";

describe("owner password auth", () => {
  it("verifies salted PBKDF2 hashes", async () => {
    const saltHex = "00112233445566778899aabbccddeeff";
    const hashHex = pbkdf2Sync("super-secret-pass", Buffer.from(saltHex, "hex"), 100_000, 32, "sha256").toString("hex");
    const layer = AuthLive({
      OWNER_PASSWORD_HASH: `pbkdf2$100000$${saltHex}$${hashHex}`,
      SESSION_SECRET: "session-secret",
    });
    const ok = await Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService;
        return yield* auth.checkOwnerPassword("super-secret-pass");
      }).pipe(Effect.provide(layer)),
    );
    const bad = await Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService;
        return yield* auth.checkOwnerPassword("wrong-pass");
      }).pipe(Effect.provide(layer)),
    );
    expect(ok).toBe(true);
    expect(bad).toBe(false);
  });

  it("remains backwards-compatible with legacy sha256 hashes", async () => {
    const hash = await Effect.runPromise(sha256Hex("legacy-pass"));
    const layer = AuthLive({ OWNER_PASSWORD_HASH: hash, SESSION_SECRET: "session-secret" });
    const ok = await Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService;
        return yield* auth.checkOwnerPassword("legacy-pass");
      }).pipe(Effect.provide(layer)),
    );
    expect(ok).toBe(true);
  });
});
