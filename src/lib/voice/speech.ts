"use client";

import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { isFillerOnlyTranscript, normalizeRecognitionTimeout, normalizeSilenceTimeout, speechEndpointDelay } from "./speechEndpoint";
import { splitSpeechText } from "./speechText";

const speech = registerPlugin<{
  addListener(event: "speechActivity", callback: () => void): Promise<PluginListenerHandle>;
  addListener(event: "speechPartial", callback: (data: { transcript: string }) => void): Promise<PluginListenerHandle>;
  listen(): Promise<{ transcript: string; confidence?: number }>;
  finishListening(): Promise<void>;
  stop(): Promise<void>;
  speak(options: { text: string }): Promise<void>;
  stopSpeaking(): Promise<void>;
  startWake(): Promise<void>;
  stopWake(): Promise<void>;
  resumeWake(): Promise<void>;
  wakeState(): Promise<{ status: string; enabled: boolean; openedFromWake: boolean; wakeCommand?: string; wakeConfidence?: number }>;
}>("GitGudSpeech");

function usableConfidence(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** Ask Android's active recognizer to finalize the words captured so far. */
export async function finishCurrentListening(): Promise<boolean> {
  if (Capacitor.getPlatform() !== "android") return false;
  try {
    await speech.finishListening();
    return true;
  } catch {
    return false;
  }
}

export type VoiceState = "idle" | "listening" | "thinking" | "speaking" | "error";
export const DEFAULT_RECOGNITION_TIMEOUT_MS = 30_000;
export const androidWake = {
  supported: () => Capacitor.getPlatform() === "android",
  start: () => speech.startWake(),
  stop: () => speech.stopWake(),
  state: () => speech.wakeState(),
  resume: () => speech.resumeWake(),
};

export function isSpeechRecognitionSupported(): boolean {
  if (Capacitor.getPlatform() === "android") return true;
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

function recognizeSegment(
  onResult: (transcript: string, confidence?: number) => void,
  onError: (err: string) => void,
  onActivity: () => void,
  onPartial?: (transcript: string) => void
): () => void {
  if (Capacitor.getPlatform() === "android") {
    let stopped = false;
    const activity = speech.addListener("speechActivity", () => {
      if (!stopped) onActivity();
    });
    const partial = speech.addListener("speechPartial", data => {
      if (!stopped && data.transcript) onPartial?.(data.transcript);
    });
    void Promise.all([activity, partial]).then(() => {
      if (!stopped) return speech.listen();
    }).then(result => {
      if (!stopped && result) onResult(result.transcript, usableConfidence(result.confidence) ? result.confidence : undefined);
    }).catch(error => { if (!stopped) onError(error.message ?? "Recognition failed"); });
    return () => {
      stopped = true;
      void activity.then(handle => handle.remove()).catch(() => {});
      void partial.then(handle => handle.remove()).catch(() => {});
      void speech.stop().catch(() => {});
    };
  }
  if (typeof window === "undefined") {
    onError("Speech recognition unavailable on server");
    return () => {};
  }
  const w = window as unknown as {
    SpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number; isFinal?: boolean }>> }) => void;
      onspeechstart: () => void;
      onerror: (e: { error: string }) => void;
      start: () => void;
      stop: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number; isFinal?: boolean }>> }) => void;
      onspeechstart: () => void;
      onerror: (e: { error: string }) => void;
      start: () => void;
      stop: () => void;
    };
  };

  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onError("Speech recognition is not supported in this browser");
    return () => {};
  }

  const rec = new Ctor();
  let stopped = false;
  rec.lang = "en-US";
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    if (stopped) return;
    const text = e.results?.[0]?.[0]?.transcript ?? "";
    if (text && e.results?.[0]?.[0]?.isFinal === false) onPartial?.(text);
    else if (text) {
      const confidence = e.results?.[0]?.[0]?.confidence;
      onResult(text, usableConfidence(confidence) ? confidence : undefined);
    }
    else onError("No speech recognized");
  };
  rec.onspeechstart = onActivity;
  rec.onerror = (e) => { if (!stopped) onError(e.error || "Speech recognition error"); };
  try {
    rec.start();
  } catch {
    queueMicrotask(() => onError("Could not start browser speech recognition"));
  }

  return () => {
    stopped = true;
    try {
      rec.stop();
    } catch {
      // ignore
    }
  };
}

// Browser recognizers may close after a phrase and are safely restarted until
// the endpoint window expires. Android uses one bounded on-device recognizer
// session and lets its endpoint detection finish the utterance.
export function startListening(onResult: (text: string, confidence?: number) => void, onError: (error: string) => void, onActivity?: () => void,
  onPartial?: (text: string) => void, timeoutConfig?: { recognitionTimeoutMs?: number; silenceTimeoutMs?: number }): () => void {
  const segments: string[] = [];
  const confidences: number[] = [];
  let closed = false;
  let stopSegment: (() => void) | undefined;
  let silence: ReturnType<typeof setTimeout>;
  let restart: ReturnType<typeof setTimeout>;
  let lastActivity = Date.now();
  const androidOneShot = Capacitor.getPlatform() === "android";
  const recognitionTimeout = normalizeRecognitionTimeout(timeoutConfig?.recognitionTimeoutMs ?? DEFAULT_RECOGNITION_TIMEOUT_MS);
  const silenceTimeout = normalizeSilenceTimeout(timeoutConfig?.silenceTimeoutMs);

  function resetEndpoint() {
    clearTimeout(silence);
    onActivity?.();
    const quietMs = speechEndpointDelay(segments.length > 0, silenceTimeout);
    silence = setTimeout(function checkSilence() {
      const remaining = quietMs - (Date.now() - lastActivity);
      if (remaining > 0) silence = setTimeout(checkSilence, remaining);
      else finish();
    }, quietMs);
  }

  function close() {
    closed = true;
    clearTimeout(silence);
    clearTimeout(hardStop);
    clearTimeout(restart);
    stopSegment?.();
  }

  function finish() {
    close();
    if (segments.length) onResult(segments.join(" "), confidences.length ? Math.min(...confidences) : undefined);
    else onError("no-speech");
  }

  function listen() {
    if (closed) return;
    stopSegment = recognizeSegment((text, confidence) => {
      if (closed) return;
      if (!isFillerOnlyTranscript(text)) {
        segments.push(text.trim());
        if (usableConfidence(confidence)) confidences.push(confidence);
      }
      lastActivity = Date.now();
      resetEndpoint();
      stopSegment?.();
      if (!androidOneShot) restart = setTimeout(listen, 150);
    }, error => {
      if (closed) return;
      if (/^(?:no-speech|no-match|aborted)$/i.test(error)) {
        if (androidOneShot) finish();
        else {
          stopSegment?.();
          restart = setTimeout(listen, 150);
        }
      } else {
        close();
        onError(error);
      }
    }, () => {
      if (closed) return;
      lastActivity = Date.now();
      resetEndpoint();
    }, partial => {
      if (closed) return;
      lastActivity = Date.now();
      resetEndpoint();
      onPartial?.(partial);
    });
  }

  const hardStop = setTimeout(finish, recognitionTimeout);
  silence = setTimeout(finish, speechEndpointDelay(false, silenceTimeout));
  listen();
  return close;
}

let finishBrowserSpeech: (() => void) | undefined;
let browserSpeechRun = 0;

export function speakText(text: string): Promise<void> {
  const chunks = splitSpeechText(text);
  if (!chunks.length) return Promise.resolve();
  if (Capacitor.getPlatform() === "android") {
    return chunks.reduce((queue, chunk) => queue.then(() => speech.speak({ text: chunk })), Promise.resolve());
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.reject(new Error("Speech output unavailable"));
  stopSpeaking();
  const run = ++browserSpeechRun;
  return new Promise((resolve, reject) => {
    let index = 0;
    let settled = false;
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      if (browserSpeechRun === run) finishBrowserSpeech = undefined;
      reject(new Error(message));
    };
    finishBrowserSpeech = () => fail("Speech stopped");
    const speakNext = () => {
      if (settled || browserSpeechRun !== run) return;
      if (index >= chunks.length) {
        settled = true;
        finishBrowserSpeech = undefined;
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(chunks[index++]);
      utter.rate = 1.05;
      utter.onend = speakNext;
      utter.onerror = () => fail("Speech output unavailable");
      window.speechSynthesis.speak(utter);
    };
    speakNext();
  });
}

export function stopSpeaking(): void {
  if (Capacitor.getPlatform() === "android") {
    void speech.stopSpeaking().catch(() => {});
    return;
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  browserSpeechRun++;
  finishBrowserSpeech?.();
  finishBrowserSpeech = undefined;
  window.speechSynthesis.cancel();
}

export function pauseSpeaking(): boolean {
  if (Capacitor.getPlatform() === "android") return false;
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !window.speechSynthesis.speaking) return false;
  window.speechSynthesis.pause();
  return true;
}

export function resumeSpeaking(): boolean {
  if (Capacitor.getPlatform() === "android") return false;
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !window.speechSynthesis.paused) return false;
  window.speechSynthesis.resume();
  return true;
}
