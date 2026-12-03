"use client";

import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

const speech = registerPlugin<{
  addListener(event: "speechActivity", callback: () => void): Promise<PluginListenerHandle>;
  listen(): Promise<{ transcript: string }>;
  stop(): Promise<void>;
  speak(options: { text: string }): Promise<void>;
  stopSpeaking(): Promise<void>;
  startWake(): Promise<void>;
  stopWake(): Promise<void>;
  resumeWake(): Promise<void>;
  wakeState(): Promise<{ status: string; enabled: boolean; openedFromWake: boolean }>;
}>("GitGudSpeech");

export type VoiceState = "idle" | "listening" | "thinking" | "speaking" | "error";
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
  onResult: (transcript: string) => void,
  onError: (err: string) => void,
  onActivity: () => void
): () => void {
  if (Capacitor.getPlatform() === "android") {
    let stopped = false;
    const activity = speech.addListener("speechActivity", () => {
      if (!stopped) onActivity();
    });
    void activity.then(() => {
      if (!stopped) return speech.listen();
    }).then(result => {
      if (!stopped && result) onResult(result.transcript);
    }).catch(error => { if (!stopped) onError(error.message ?? "Recognition failed"); });
    return () => {
      stopped = true;
      void activity.then(handle => handle.remove()).catch(() => {});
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
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onspeechstart: () => void;
      onerror: (e: { error: string }) => void;
      start: () => void;
      stop: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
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
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (e) => {
    if (stopped) return;
    const text = e.results?.[0]?.[0]?.transcript ?? "";
    if (text) onResult(text);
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

// Some recognizers close the microphone after a short pause. Keep collecting
// segments until the app's own silence window expires.
export function startListening(onResult: (text: string) => void, onError: (error: string) => void): () => void {
  const silenceMs = 2000;
  const segments: string[] = [];
  const filler = /^(?:a+|u+h*|u+m+|e+r+|h+m+|m+|h+|ah+|eh+|oh+)$/i;
  let closed = false;
  let stopSegment: (() => void) | undefined;
  let silence: ReturnType<typeof setTimeout>;
  let restart: ReturnType<typeof setTimeout>;
  let lastActivity = Date.now();

  function close() {
    closed = true;
    clearTimeout(silence);
    clearTimeout(restart);
    stopSegment?.();
  }

  function finish() {
    close();
    if (segments.length) onResult(segments.join(" "));
    else onError("no-speech");
  }

  function listen() {
    if (closed) return;
    stopSegment = recognizeSegment(text => {
      if (closed) return;
      const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
      if (words.some(word => !filler.test(word))) segments.push(text.trim());
      lastActivity = Date.now();
      clearTimeout(silence);
      silence = setTimeout(finish, silenceMs);
      stopSegment?.();
      restart = setTimeout(listen, 150);
    }, error => {
      if (closed) return;
      if (/^(?:no-speech|no-match|aborted)$/i.test(error)) {
        stopSegment?.();
        restart = setTimeout(listen, 150);
      } else {
        close();
        onError(error);
      }
    }, () => {
      if (closed) return;
      lastActivity = Date.now();
      clearTimeout(silence);
      silence = setTimeout(function checkSilence() {
        const remaining = silenceMs - (Date.now() - lastActivity);
        if (remaining > 0) silence = setTimeout(checkSilence, remaining);
        else finish();
      }, silenceMs);
    });
  }

  silence = setTimeout(finish, Capacitor.getPlatform() === "android" ? 20_000 : silenceMs);
  listen();
  return close;
}

let finishBrowserSpeech: (() => void) | undefined;

export function speakText(text: string): Promise<void> {
  if (Capacitor.getPlatform() === "android") {
    return speech.speak({ text: text.slice(0, 4000) });
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.reject(new Error("Speech output unavailable"));
  stopSpeaking();
  return new Promise((resolve, reject) => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    finishBrowserSpeech = () => { finishBrowserSpeech = undefined; reject(new Error("Speech stopped")); };
    utter.onend = () => { finishBrowserSpeech = undefined; resolve(); };
    utter.onerror = () => { finishBrowserSpeech = undefined; reject(new Error("Speech output unavailable")); };
    window.speechSynthesis.speak(utter);
  });
}

export function stopSpeaking(): void {
  if (Capacitor.getPlatform() === "android") {
    void speech.stopSpeaking().catch(() => {});
    return;
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  finishBrowserSpeech?.();
  window.speechSynthesis.cancel();
}
