"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";

const speech = registerPlugin<{
  listen(): Promise<{ transcript: string }>;
  stop(): Promise<void>;
  speak(options: { text: string }): Promise<void>;
  stopSpeaking(): Promise<void>;
}>("GitGudSpeech");

export type VoiceState = "idle" | "listening" | "thinking" | "speaking" | "error";

export function isSpeechRecognitionSupported(): boolean {
  if (Capacitor.getPlatform() === "android") return true;
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startListening(
  onResult: (transcript: string) => void,
  onError: (err: string) => void
): () => void {
  if (Capacitor.getPlatform() === "android") {
    let stopped = false;
    void speech.listen().then(({ transcript }) => {
      if (!stopped) onResult(transcript);
    }).catch(error => { if (!stopped) onError(error.message ?? "Recognition failed"); });
    return () => { stopped = true; void speech.stop().catch(() => {}); };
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
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: (e: { error: string }) => void;
      start: () => void;
      stop: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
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
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    if (stopped) return;
    const text = e.results?.[0]?.[0]?.transcript ?? "";
    if (text) onResult(text);
    else onError("No speech recognized");
  };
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

export function speakText(text: string): void {
  if (Capacitor.getPlatform() === "android") {
    void speech.speak({ text: text.slice(0, 4000) }).catch(() => {});
    return;
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = 1.05;
  window.speechSynthesis.speak(utter);
}

export function stopSpeaking(): void {
  if (Capacitor.getPlatform() === "android") {
    void speech.stopSpeaking().catch(() => {});
    return;
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
}
