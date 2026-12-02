import { registerPlugin } from "@capacitor/core";

interface NativeRequest {
  request(options: { path: string; method?: string; account?: string; body?: string; approval?: boolean }):
    Promise<{ status: number; body: string }>;
  openGoogleSignIn(options: { challenge: string }): Promise<void>;
  clearSession(): Promise<void>;
}
const api = registerPlugin<NativeRequest>("GitGudApi");
export const activeKey = "gitgud.mobile.account";
const browserFetch = globalThis.fetch.bind(globalThis);

export function installMobileTransport() {
  globalThis.fetch = async (input, init) => {
    if (typeof input !== "string" || !input.startsWith("/api/")) return browserFetch(input, init);
    const headers = new Headers(init?.headers);
    const reply = await api.request({ path: input, method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : undefined,
      account: headers.get("X-GitGud-Account") ?? localStorage.getItem(activeKey) ?? undefined,
      approval: headers.get("X-GitGud-Approval") === "user" });
    if (reply.status === 401 && !["/api/auth/credentials-login", "/api/auth/mobile-exchange"].includes(input)) {
      window.dispatchEvent(new Event("gitgud:reauthenticate"));
    }
    return new Response(reply.status === 204 ? null : reply.body, { status: reply.status });
  };
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
const googlePendingKey = "gitgud.mobile.google-sign-in";

export async function openGoogleSignIn() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  localStorage.setItem(googlePendingKey, JSON.stringify({ verifier, challenge }));
  await api.openGoogleSignIn({ challenge });
}

export async function finishGoogleSignIn(link: string) {
  const url = new URL(link);
  if (url.protocol !== "com.gitgud.app:" || url.host !== "auth" || url.pathname) return null;
  const pending = localStorage.getItem(googlePendingKey);
  if (!pending) return null;
  const { verifier, challenge } = JSON.parse(pending);
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("challenge") !== challenge) return null;
  localStorage.removeItem(googlePendingKey);
  return fetch("/api/auth/mobile-exchange", { method: "POST", body: JSON.stringify({ code, verifier }) });
}

export async function signOut() {
  try {
    if (navigator.onLine) await fetch("/api/auth/mobile-logout", { method: "POST" });
  } finally {
    await api.clearSession();
    localStorage.removeItem(activeKey);
    location.reload();
  }
}

export function useRouter() {
  return {
    refresh: () => window.dispatchEvent(new Event("gitgud:sync-updated")),
    replace: (url: string) => history.replaceState(null, "", url),
  };
}

export function useSearchParams() { return new URLSearchParams(location.search); }
