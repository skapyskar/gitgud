import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { approveChanges } from "@/lib/assistant/approval";
import { TaskDomainError } from "@/lib/services/taskService";
import { prisma } from "@/lib/db";
import { transitionAssistantWorkflow } from "@/lib/assistant/workflow";

export async function POST(request: Request) {
  const auth = await requireUser().catch(() => null);
  if (!auth) return NextResponse.json({ error: "GitGud could not check your session. Try Approve changes again." }, { status: 503 });
  if (auth.error) return auth.error;
  if (request.headers.get("X-GitGud-Account") !== auth.user.id) {
    return NextResponse.json({ error: "Session account changed. Sign in again to continue." }, { status: 403 });
  }
  if (request.headers.get("X-GitGud-Approval") !== "user") {
    return NextResponse.json({ error: "Use the approval control" }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.approvalId !== "string") return NextResponse.json({ error: "Missing approval" }, { status: 400 });
  try {
    return NextResponse.json(await approveChanges(auth.user.id, body.approvalId));
  } catch (error) {
    if (error instanceof TaskDomainError && error.status === 409) {
      const proposal = await prisma.assistantActionLog.findFirst({ where: { id: body.approvalId, userId: auth.user.id },
        select: { workflowId: true } }).catch(() => null);
      if (proposal?.workflowId) await transitionAssistantWorkflow(auth.user.id, proposal.workflowId, "CONFLICT", "approval_revalidation_failed").catch(() => false);
    }
    if (error instanceof TaskDomainError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Assistant approval failed", error);
    return NextResponse.json({ error: "GitGud could not confirm the approval. Try Approve changes again." }, { status: 503 });
  }
}
