import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { ASSISTANT_MEMORY_MAX_ITEMS, validateAssistantMemory } from "@/lib/assistant/memoryPolicy";

export const runtime = "nodejs";

function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function readBody(req: Request): Promise<{ body: Record<string, unknown> } | { error: NextResponse }> {
  const length = Number(req.headers.get("content-length"));
  if (Number.isFinite(length) && length > 2048) return { error: json({ error: "Preference request is too large." }, 413) };
  const raw = await req.text().catch(() => "");
  if (new TextEncoder().encode(raw).byteLength > 2048) return { error: json({ error: "Preference request is too large." }, 413) };
  try {
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) return { error: json({ error: "Enter a valid preference request." }, 400) };
    return { body: body as Record<string, unknown> };
  } catch {
    return { error: json({ error: "Enter a valid preference request." }, 400) };
  }
}

async function authorize(req: Request) {
  const auth = await requireUser().catch(() => null);
  if (!auth) return json({ error: "GitGud could not check your session. Try again." }, 503);
  if (auth.error) return auth.error;
  if (req.headers.get("X-GitGud-Account") !== auth.user.id) return json({ error: "Session account changed. Sign in again." }, 403);
  return auth.user.id;
}

export async function GET(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  try {
    const settings = await prisma.assistantSettings.findUnique({ where: { userId }, select: { memoryEnabled: true } });
    const enabled = settings?.memoryEnabled ?? false;
    const memories = enabled ? await prisma.assistantMemory.findMany({
      where: { userId, kind: "preference", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: { id: true, content: true, scope: true, createdAt: true, updatedAt: true },
      orderBy: { updatedAt: "desc" }, take: ASSISTANT_MEMORY_MAX_ITEMS,
    }) : [];
    return json({ enabled, memories });
  } catch {
    return json({ error: "Saved preferences are temporarily unavailable." }, 503);
  }
}

export async function PATCH(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!checkRateLimit(`assistant-memory:${userId}`, 30, 60_000).allowed) return json({ error: "Too many memory changes. Try again shortly." }, 429);
  const parsed = await readBody(req);
  if ("error" in parsed) return parsed.error;
  if (typeof parsed.body.enabled !== "boolean") return json({ error: "Choose whether Skar memory is enabled." }, 400);
  try {
    const result = await prisma.assistantSettings.upsert({
      where: { userId }, create: { userId, onlineEnabled: false, memoryEnabled: parsed.body.enabled },
      update: { memoryEnabled: parsed.body.enabled }, select: { memoryEnabled: true },
    });
    return json({ enabled: result.memoryEnabled });
  } catch {
    return json({ error: "Could not update the Skar memory setting." }, 503);
  }
}

export async function POST(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!checkRateLimit(`assistant-memory:${userId}`, 30, 60_000).allowed) return json({ error: "Too many memory changes. Try again shortly." }, 429);
  const parsed = await readBody(req);
  if ("error" in parsed) return parsed.error;
  const validated = validateAssistantMemory(parsed.body.content);
  if (!validated.valid) return json({ error: validated.error }, 400);
  const scope = typeof parsed.body.scope === "string" && ["general", "schedule", "focus", "communication"].includes(parsed.body.scope) ? parsed.body.scope : "general";
  try {
    const settings = await prisma.assistantSettings.findUnique({ where: { userId }, select: { memoryEnabled: true } });
    if (!settings?.memoryEnabled) return json({ error: "Enable Skar memory in Assistant settings before saving preferences." }, 409);
    const count = await prisma.assistantMemory.count({ where: { userId, kind: "preference" } });
    if (count >= ASSISTANT_MEMORY_MAX_ITEMS) return json({ error: `You can save up to ${ASSISTANT_MEMORY_MAX_ITEMS} preferences. Remove one before adding another.` }, 409);
    const memory = await prisma.assistantMemory.create({ data: { userId, content: validated.content, scope },
      select: { id: true, content: true, scope: true, createdAt: true, updatedAt: true } });
    return json({ memory }, 201);
  } catch {
    return json({ error: "Could not save this preference." }, 503);
  }
}

export async function PUT(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!checkRateLimit(`assistant-memory:${userId}`, 30, 60_000).allowed) return json({ error: "Too many memory changes. Try again shortly." }, 429);
  const parsed = await readBody(req);
  if ("error" in parsed) return parsed.error;
  if (typeof parsed.body.id !== "string" || parsed.body.id.length > 100) return json({ error: "Choose a saved preference to edit." }, 400);
  const validated = validateAssistantMemory(parsed.body.content);
  if (!validated.valid) return json({ error: validated.error }, 400);
  const scope = typeof parsed.body.scope === "string" && ["general", "schedule", "focus", "communication"].includes(parsed.body.scope) ? parsed.body.scope : "general";
  try {
    const settings = await prisma.assistantSettings.findUnique({ where: { userId }, select: { memoryEnabled: true } });
    if (!settings?.memoryEnabled) return json({ error: "Skar memory is off, so I did not update the preference." }, 409);
    const result = await prisma.assistantMemory.updateMany({ where: { id: parsed.body.id, userId, kind: "preference" }, data: { content: validated.content, scope } });
    if (!result.count) return json({ error: "That preference no longer exists." }, 404);
    const memory = await prisma.assistantMemory.findFirst({ where: { id: parsed.body.id, userId }, select: { id: true, content: true, scope: true, createdAt: true, updatedAt: true } });
    return json({ memory });
  } catch {
    return json({ error: "Could not update this preference." }, 503);
  }
}

export async function DELETE(req: Request) {
  const userId = await authorize(req);
  if (typeof userId !== "string") return userId;
  if (!checkRateLimit(`assistant-memory:${userId}`, 30, 60_000).allowed) return json({ error: "Too many memory changes. Try again shortly." }, 429);
  const parsed = await readBody(req);
  if ("error" in parsed) return parsed.error;
  if (typeof parsed.body.id !== "string" || parsed.body.id.length > 100) return json({ error: "Choose a saved preference to delete." }, 400);
  try {
    const removed = await prisma.assistantMemory.deleteMany({ where: { id: parsed.body.id, userId, kind: "preference" } });
    if (!removed.count) return json({ error: "That preference no longer exists." }, 404);
    return json({ deleted: true });
  } catch {
    return json({ error: "Could not delete this preference." }, 503);
  }
}
