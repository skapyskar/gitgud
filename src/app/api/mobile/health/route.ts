import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  let status: "ready" | "schema_pending" | "unavailable";
  try {
    const [row] = await prisma.$queryRaw<Array<{ ready: boolean }>>`
      SELECT
        to_regclass('"VerificationToken"') IS NOT NULL AND
        to_regclass('"Session"') IS NOT NULL AND
        to_regclass('"SyncMutation"') IS NOT NULL AND
        to_regclass('"TaskChange"') IS NOT NULL AND
        to_regclass('"TaskChangeClock"') IS NOT NULL AND
        to_regclass('"TaskTombstone"') IS NOT NULL AND
        to_regclass('"TaskReward"') IS NOT NULL AND
        to_regclass('"AssistantActionLog"') IS NOT NULL AND
        EXISTS (SELECT 1 FROM pg_attribute
          WHERE attrelid = to_regclass('"Task"') AND attname = 'version' AND NOT attisdropped) AND
        EXISTS (SELECT 1 FROM pg_attribute
          WHERE attrelid = to_regclass('"Task"') AND attname = 'venue' AND NOT attisdropped) AND
        EXISTS (SELECT 1 FROM pg_trigger
          WHERE tgrelid = to_regclass('"Task"') AND tgname = 'gitgud_task_changed' AND tgenabled IN ('O', 'A'))
        AS ready
    `;
    status = row?.ready ? "ready" : "schema_pending";
  } catch {
    status = "unavailable";
  }
  return NextResponse.json({ status }, {
    status: status === "ready" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
