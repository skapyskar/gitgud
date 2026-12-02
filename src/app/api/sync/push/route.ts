import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { processTaskMutation, type PushMutation } from "@/lib/services/taskMutation";

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;
  if (req.headers.get("X-GitGud-Account") !== auth.user.id) {
    return NextResponse.json({ error: "Account mismatch. Reauthenticate to synchronize." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.mutations) || body.mutations.length > 100 ||
      !body.mutations.every((m: PushMutation) => m && typeof m.clientMutationId === "string" &&
        m.clientMutationId.length > 0 && m.clientMutationId.length <= 200 &&
        typeof m.entityType === "string" && typeof m.operation === "string" &&
        (m.entityId == null || typeof m.entityId === "string"))) {
    return NextResponse.json({ error: "Invalid mutation batch" }, { status: 400 });
  }
  const results = [];
  for (const mutation of body.mutations) {
    const outcome = await processTaskMutation(auth.user.id, mutation);
    results.push({ clientMutationId: mutation.clientMutationId, ...outcome });
  }
  return NextResponse.json({ success: true, results });
}
