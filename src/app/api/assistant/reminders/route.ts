import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { checkRateLimit } from "@/lib/rate-limit";
import { ReminderCreateError, createReminderForUser, findActiveRemindersForUser } from "@/lib/assistant/reminderService";

export const runtime = "nodejs";

function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function authorize(req: Request) {
  const auth = await requireUser().catch(() => null);
  if (!auth) return json({ error: "GitGud could not check your session. Try again." }, 503);
  if (auth.error) return auth.error;
  if (req.headers.get("X-GitGud-Account") !== auth.user.id) return json({ error: "Session account changed. Sign in again." }, 403);
  return auth.user.id;
}

async function body(req: Request) {
  const length = Number(req.headers.get("content-length"));
  if (Number.isFinite(length) && length > 4096) return null;
  const raw = await req.text().catch(() => "");
  if (new TextEncoder().encode(raw).byteLength > 4096) return null;
  try { return JSON.parse(raw) as unknown; } catch { return null; }
}

export async function GET(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  try {
    const reminders = await findActiveRemindersForUser(userId);
    return json({ reminders });
  } catch { return json({ error: "Reminders are temporarily unavailable." }, 503); }
}

export async function POST(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!checkRateLimit(`assistant-reminders:${userId}`, 30, 60_000).allowed) return json({ error: "Too many reminder requests. Try again shortly." }, 429);
  const input = await body(req);
  try {
    const created = await createReminderForUser(userId, input);
    return json(created, created.reused ? 200 : 201);
  } catch (error) {
    if (error instanceof ReminderCreateError) return json({ error: error.message }, error.status);
    return json({ error: "Could not save this reminder." }, 503);
  }
}
