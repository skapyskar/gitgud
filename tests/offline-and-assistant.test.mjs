import test from "node:test";
import assert from "node:assert/strict";

test("offline warning threshold defaults to 10 minutes (600,000 ms)", () => {
  const mins = Number(process.env.NEXT_PUBLIC_OFFLINE_WARNING_MINUTES ?? 10);
  const ms = (Number.isFinite(mins) && mins > 0 ? mins : 10) * 60_000;
  assert.equal(ms, 600_000);
});

test("client mutation IDs are unique", () => {
  const ids = new Set();
  for (let i = 0; i < 100; i++) {
    ids.add(crypto.randomUUID());
  }
  assert.equal(ids.size, 100);
});
