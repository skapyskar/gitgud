import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { runAssistantTurn } from "@/lib/assistant/provider";
import type { SceneContext } from "@/lib/assistant/tools";

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    message?: string;
    scene?: SceneContext;
  } | null;

  if (!body?.message || typeof body.message !== "string") {
    return NextResponse.json({ error: "Message is required" }, { status: 400 });
  }

  const response = await runAssistantTurn(auth.user.id, body.message.slice(0, 2000), body.scene ?? { screen: "overview" });
  return NextResponse.json({ success: true, ...response });
}
