import { registerPlugin } from "@capacitor/core";

interface NativeRequest {
  request(options: { path: string; method?: string; account?: string; body?: string; approval?: boolean }):
    Promise<{ status: number; body: string }>;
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
    if (reply.status === 401 && !input.includes("credentials-login")) {
      window.dispatchEvent(new Event("gitgud:reauthenticate"));
    }
    return new Response(reply.status === 204 ? null : reply.body, { status: reply.status });
  };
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
