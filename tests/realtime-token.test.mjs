import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const candidate = fileURLToPath(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url));
      if (existsSync(candidate)) return nextResolve(candidate);
    }
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { createRealtimeAccessToken } = await import("../src/lib/realtime-token.ts");

test("Realtime token is short lived, authenticated, and scoped to one account", () => {
  const now = 1_800_000_000;
  const secret = "test-only-secret";
  const { token, expiresAt } = createRealtimeAccessToken("acct_test_123", secret, now);
  const [header, body, signature] = token.split(".");
  const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString("utf8")), { alg: "HS256", typ: "JWT" });
  assert.match(claims.sub, /^[0-9a-f-]{36}$/i);
  assert.equal(claims.app_user_id, "acct_test_123");
  assert.equal(claims.role, "authenticated");
  assert.equal(claims.aud, "authenticated");
  assert.equal(claims.iat, now);
  assert.equal(claims.exp - claims.iat, 300);
  assert.equal(expiresAt, claims.exp * 1000);
  const expected = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  assert.equal(signature, expected);
  assert.notEqual(createRealtimeAccessToken("another_account", secret, now).token, token);
});
