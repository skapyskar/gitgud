import test from "node:test";
import assert from "node:assert/strict";
import { VoiceSessionController } from "../src/lib/voice/voiceSession.ts";

test("voice session rejects stale callbacks and duplicate transcript submissions", () => {
  const session = new VoiceSessionController();
  const id = session.startListening();
  assert.ok(id);
  assert.equal(session.acceptTranscript(id, "start focus", 0.9), true);
  assert.equal(session.acceptTranscript(id, "start focus", 0.9), false);
  assert.equal(session.transition("idle", id), true);
  const next = session.startListening();
  assert.ok(next);
  assert.equal(session.acceptTranscript(id, "old callback", 1), false);
});

test("spoken approval requires a bounded confident transcript; ordinary commands tolerate missing confidence", () => {
  const session = new VoiceSessionController();
  const id = session.startListening();
  assert.equal(session.acceptTranscript(id, "approve"), true, "ordinary speech remains usable even when OS confidence is omitted");
  assert.equal(session.isConfidentForApproval(undefined), false);
  assert.equal(session.isConfidentForApproval(0.6), false);
  assert.equal(session.isConfidentForApproval(0.8), true);
  assert.equal(session.isConfidentForApproval(1.01), false);
  assert.equal(session.isConfidentForApproval(Number.NaN), false);
});

test("session lifecycle permits explicit speaking, follow-up, interruption, cancellation and errors", () => {
  const session = new VoiceSessionController();
  const id = session.startListening();
  assert.equal(session.acceptTranscript(id, "hello", 0.9), true);
  assert.equal(session.transition("speaking", id), true);
  assert.equal(session.startListening(), null, "microphone cannot be claimed during speech output");
  assert.equal(session.interrupt(), true, "the visible mic control can interrupt speech and release the session");
  assert.equal(session.state, "idle");
  const afterInterrupt = session.startListening();
  assert.ok(afterInterrupt);
  assert.equal(session.acceptTranscript(afterInterrupt, "hello again", 0.9), true);
  assert.equal(session.transition("speaking", afterInterrupt), true);
  assert.equal(session.transition("follow-up", afterInterrupt), true);
  assert.equal(session.transition("listening", afterInterrupt), true);
  assert.equal(session.interrupt(), true);
  assert.equal(session.state, "idle");
  const next = session.startListening();
  assert.ok(next);
  assert.equal(session.cancel(), true);
  assert.equal(session.state, "cancelled");
  const retry = session.startListening();
  assert.ok(retry);
  assert.equal(session.transition("error", retry), true);
  assert.equal(session.state, "error");
});
