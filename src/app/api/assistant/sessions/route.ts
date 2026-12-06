import { NextResponse } from "next/server";
import { Prisma } from "../../../../../prisma/generated/client";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { mergeAssistantSessions, normalizeAssistantSessions } from "@/lib/assistant/sessionSync";

export const runtime = "nodejs";
const MAX_BODY_BYTES = 1_000_000;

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

async function parseBody(req: Request) {
  const length = Number(req.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return { error: json({ error: "Chat sync request is too large." }, 413) } as const;
  const raw = await req.text().catch(() => "");
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return { error: json({ error: "Chat sync request is too large." }, 413) } as const;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return { body: value as Record<string, unknown> } as const;
  } catch { return { error: json({ error: "Send a valid chat sync request." }, 400) } as const; }
}

function authorizedToSync(userId: string) {
  return checkRateLimit(`assistant-sessions:${userId}`, 30, 60_000).allowed;
}

export async function GET(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!authorizedToSync(userId)) return json({ error: "Too many chat sync requests. Try again shortly." }, 429);
  try {
    const settings = await prisma.assistantSettings.findUnique({ where: { userId }, select: { sessionSyncEnabled: true } });
    if (!settings?.sessionSyncEnabled) return json({ enabled: false, sessions: [] });
    const rows = await prisma.assistantSession.findMany({ where: { userId }, orderBy: { updatedAt: "desc" },
      select: { id: true, starred: true, updatedAt: true, messages: true } });
    const normalized = normalizeAssistantSessions(rows.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() })));
    if (normalized.error) return json({ error: "Saved chats need repair before they can sync." }, 503);
    return json({ enabled: true, sessions: normalized.sessions });
  } catch { return json({ error: "Saved chats are temporarily unavailable." }, 503); }
}

export async function PATCH(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!authorizedToSync(userId)) return json({ error: "Too many chat sync requests. Try again shortly." }, 429);
  const parsed = await parseBody(req);
  if ("error" in parsed) return parsed.error;
  if (typeof parsed.body.enabled !== "boolean") return json({ error: "Choose whether chat sync is enabled." }, 400);
  try {
    const result = await prisma.$transaction(async tx => {
      const settings = await tx.assistantSettings.upsert({ where: { userId },
        create: { userId, onlineEnabled: false, sessionSyncEnabled: parsed.body.enabled as boolean },
        update: { sessionSyncEnabled: parsed.body.enabled as boolean }, select: { sessionSyncEnabled: true } });
      if (!settings.sessionSyncEnabled) await tx.assistantSession.deleteMany({ where: { userId } });
      return settings;
    });
    return json({ enabled: result.sessionSyncEnabled, deletedRemoteChats: !result.sessionSyncEnabled });
  } catch { return json({ error: "Could not update the chat sync setting." }, 503); }
}

export async function PUT(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!authorizedToSync(userId)) return json({ error: "Too many chat sync requests. Try again shortly." }, 429);
  const parsed = await parseBody(req);
  if ("error" in parsed) return parsed.error;
  const normalized = normalizeAssistantSessions(parsed.body.sessions);
  if (normalized.error) return json({ error: normalized.error }, 413);
  try {
    const result = await prisma.$transaction(async tx => {
      const settings = await tx.assistantSettings.findUnique({ where: { userId }, select: { sessionSyncEnabled: true } });
      if (!settings?.sessionSyncEnabled) return null;
      for (const session of normalized.sessions) {
        const updatedAt = new Date(session.updatedAt);
        const existing = await tx.assistantSession.findUnique({ where: { userId_id: { userId, id: session.id } }, select: { updatedAt: true } });
        if (!existing) await tx.assistantSession.create({ data: { userId, id: session.id, starred: session.starred,
          messages: session.messages as unknown as Prisma.InputJsonValue, updatedAt } });
        else if (updatedAt > existing.updatedAt) await tx.assistantSession.updateMany({
          where: { userId, id: session.id, updatedAt: { lt: updatedAt } },
          data: { starred: session.starred, messages: session.messages as unknown as Prisma.InputJsonValue, updatedAt },
        });
      }
      const current = await tx.assistantSession.findMany({ where: { userId }, orderBy: { updatedAt: "desc" },
        select: { id: true, starred: true, updatedAt: true, messages: true } });
      const currentNormalized = normalizeAssistantSessions(current.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() })));
      if (currentNormalized.error) throw new Error("Stored assistant session is invalid");
      const merged = mergeAssistantSessions(currentNormalized.sessions, normalized.sessions);
      const retained = new Set(merged.map(session => session.id));
      const remove = current.filter(session => !retained.has(session.id) && !session.starred).map(session => session.id);
      if (remove.length) await tx.assistantSession.deleteMany({ where: { userId, id: { in: remove }, starred: false } });
      return merged;
    });
    if (!result) return json({ error: "Enable chat sync before uploading saved sessions." }, 409);
    return json({ enabled: true, sessions: result });
  } catch { return json({ error: "Could not sync saved chats." }, 503); }
}
