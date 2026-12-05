import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { runAssistantTurn, type ConversationTurn } from "@/lib/assistant/provider";
import type { SceneContext } from "@/lib/assistant/tools";
import { checkRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/db";
import { openRouterCredentials } from "@/lib/assistant/openRouterConnection";
import { ASSISTANT_MESSAGE_MAX_LENGTH } from "@/lib/assistant/chatLimits";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await requireUser().catch(() => null);
  if (!auth) return NextResponse.json({ error: "GitGud could not check your session. Try again.", issue: "session-unavailable" }, { status: 503 });
  if (auth.error) return auth.error;
  if (req.headers.get("X-GitGud-Account") !== auth.user.id) {
    return NextResponse.json({ error: "Session account changed. Sign in again to continue." }, { status: 403 });
  }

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
  if (body.message.length > ASSISTANT_MESSAGE_MAX_LENGTH) {
    return NextResponse.json({ error: "Keep your message to 5,000 characters or fewer." }, { status: 400 });
  }

  const inputScene = body.scene;
  const start = Date.parse(inputScene?.availability?.start ?? "");
  const end = Date.parse(inputScene?.availability?.end ?? "");
  const scene: SceneContext = {
    screen: typeof inputScene?.screen === "string" ? inputScene.screen.slice(0, 40) : "overview",
    selectedTaskId: typeof inputScene?.selectedTaskId === "string" ? inputScene.selectedTaskId.slice(0, 100) : null,
    activeDate: typeof inputScene?.activeDate === "string" ? inputScene.activeDate.slice(0, 40) : null,
    pendingSyncCount: Number.isSafeInteger(inputScene?.pendingSyncCount) ? inputScene?.pendingSyncCount : undefined,
    timeZone: typeof inputScene?.timeZone === "string" ? inputScene.timeZone.slice(0, 100) : undefined,
    availability: start < end && end - start <= 86_400_000
      ? { start: new Date(start).toISOString(), end: new Date(end).toISOString() } : undefined,
  };
  let personal: ReturnType<typeof openRouterCredentials> | undefined;
  try {
    const connection = await prisma.assistantConnection.findUnique({ where: { userId: auth.user.id } });
    if (connection) personal = openRouterCredentials(auth.user.id, connection);
  } catch (error) {
    // Deployments still applying the additive migration can serve the existing shared provider.
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2021")) {
      return NextResponse.json({ error: "Could not load your OpenRouter connection. Reconnect it in Assistant settings." }, { status: 503 });
    }
  }
  try {
    const response = await runAssistantTurn(
      auth.user.id, body.message, scene, Array.isArray(body.history) ? body.history : [], personal,
    );
    const toolResults = response.toolResults.filter(result => result.tool !== "get_scene");
    return NextResponse.json({ success: true, ...response, toolResults });
  } catch (error) {
    console.error("Assistant turn failed", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "GitGud could not finish the assistant request. Try again.",
      issue: "server-error" }, { status: 503 });
  }
}
