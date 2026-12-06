import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { FILLER_RECOVERY_QUIET_MS, MEANINGFUL_SPEECH_QUIET_MS, isFillerOnlyTranscript, speechEndpointDelay } =
  await import("../src/lib/voice/speechEndpoint.ts");

test("filler and repeated-noise transcripts extend listening and are not commands", () => {
  for (const transcript of ["aaaaa", "um", "uh hmm", "mmm", "zzzz"]) {
    assert.equal(isFillerOnlyTranscript(transcript), true, transcript);
  }
  assert.equal(isFillerOnlyTranscript("I need to move math to tomorrow"), false);
  assert.equal(isFillerOnlyTranscript("okay"), false);
});

test("normal speech keeps a 2 second endpoint; hesitation gets a 5 second recovery window", () => {
  assert.equal(speechEndpointDelay(true), 2_000);
  assert.equal(speechEndpointDelay(false), 5_000);
  assert.equal(MEANINGFUL_SPEECH_QUIET_MS, 2_000);
  assert.equal(FILLER_RECOVERY_QUIET_MS, 5_000);
});
