import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { runAssistantTurn, type ConversationTurn } from "@/lib/assistant/provider";
import type { SceneContext } from "@/lib/assistant/tools";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;

  const rl = checkRateLimit(`assistant:${auth.user.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before sending more assistant requests." },
      { status: 429 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    message?: string;
    scene?: SceneContext;
    history?: ConversationTurn[];
  } | null;

  if (!body?.message || typeof body.message !== "string") {
    return NextResponse.json({ error: "Message is required" }, { status: 400 });
  }

  const response = await runAssistantTurn(
    auth.user.id,
    body.message.slice(0, 2000),
    body.scene ?? { screen: "overview" },
    Array.isArray(body.history) ? body.history : []
  );
  return NextResponse.json({ success: true, ...response });
}
