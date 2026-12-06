import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { reminderRequestMatches, reminderTimeAllowed, validReminderCreate } from "@/lib/assistant/reminderPolicy";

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
    const reminders = await prisma.reminder.findMany({ where: { userId, status: { in: ["PENDING_DELIVERY", "SCHEDULED", "FAILED"] } },
      select: { id: true, title: true, scheduledAt: true, timeZone: true, status: true, taskId: true, repeatDays: true,
        deliveries: { select: { deviceId: true, notificationId: true, notificationIds: true, status: true, scheduledAt: true,
          lastAction: true, lastActionAt: true, snoozedUntil: true } } },
      orderBy: { scheduledAt: "asc" }, take: 100 });
    return json({ reminders });
  } catch { return json({ error: "Reminders are temporarily unavailable." }, 503); }
}

export async function POST(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!checkRateLimit(`assistant-reminders:${userId}`, 30, 60_000).allowed) return json({ error: "Too many reminder requests. Try again shortly." }, 429);
  const input = await body(req);
  if (!validReminderCreate(input)) return json({ error: "Enter a title, future time, timezone, and request ID." }, 400);
  if (!reminderTimeAllowed(input.scheduledAt)) return json({ error: "Choose a reminder time within the next year." }, 400);
  try { new Intl.DateTimeFormat("en", { timeZone: input.timeZone }).format(new Date(input.scheduledAt)); }
  catch { return json({ error: "Choose a valid timezone." }, 400); }
  try {
    if (input.taskId) {
      const task = await prisma.task.findFirst({ where: { id: input.taskId, userId }, select: { id: true } });
      if (!task) return json({ error: "That task is not available in this account." }, 404);
    }
    const existing = await prisma.reminder.findUnique({
      where: { userId_clientRequestId: { userId, clientRequestId: input.clientRequestId } },
      select: { id: true, title: true, scheduledAt: true, timeZone: true, taskId: true, status: true, repeatDays: true },
    });
    if (existing) {
      if (!reminderRequestMatches(existing, input)) return json({ error: "This reminder request ID was already used for different details." }, 409);
      return json({ reminder: existing, reused: true });
    }
    const reminder = await prisma.reminder.upsert({
      where: { userId_clientRequestId: { userId, clientRequestId: input.clientRequestId } },
      create: { userId, clientRequestId: input.clientRequestId, title: input.title.trim(), scheduledAt: new Date(input.scheduledAt),
        timeZone: input.timeZone, taskId: input.taskId, repeatDays: input.repeatDays },
      update: {},
      select: { id: true, title: true, scheduledAt: true, timeZone: true, taskId: true, status: true, repeatDays: true },
    });
    if (!reminderRequestMatches(reminder, input)) return json({ error: "This reminder request ID was already used for different details." }, 409);
    return json({ reminder }, 201);
  } catch { return json({ error: "Could not save this reminder." }, 503); }
}
