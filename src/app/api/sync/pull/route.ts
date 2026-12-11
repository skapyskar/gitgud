import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { dayLogKey } from "@/lib/dates";
import { prisma } from "@/lib/db";

const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 250;

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;
  const userId = auth.user.id;

  if (req.headers.get("X-GitGud-Account") !== userId) {
    return NextResponse.json({ error: "Account mismatch. Reauthenticate to synchronize." }, { status: 403 });
  }

  const after = req.nextUrl.searchParams.get("after") ?? "0";
  if (!/^(0|[1-9]\d{0,18})$/.test(after) || BigInt(after) > BigInt("9223372036854775807")) {
    return NextResponse.json({ error: "Invalid cursor" }, { status: 400 });
  }
  const sharedAfter = req.nextUrl.searchParams.get("sharedAfter") ?? "0";
  if (!/^(0|[1-9]\d{0,18})$/.test(sharedAfter) || BigInt(sharedAfter) > BigInt("9223372036854775807")) {
    return NextResponse.json({ error: "Invalid shared cursor" }, { status: 400 });
  }
  const sharedBootstrap = req.nextUrl.searchParams.get("sharedBootstrap") === "1";
  const hasSharedCursor = req.nextUrl.searchParams.has("sharedAfter");
  const requested = Number(req.nextUrl.searchParams.get("limit") ?? DEFAULT_PAGE_SIZE);
  const limit = Number.isSafeInteger(requested) ? Math.max(1, Math.min(MAX_PAGE_SIZE, requested)) : DEFAULT_PAGE_SIZE;

  const page = await prisma.$transaction(async tx => {
    if (after !== "0") {
      const clock = await tx.taskChangeClock.findUnique({ where: { userId } });
      if (!clock || BigInt(after) > clock.revision) return null;
    }
    const changes = await tx.taskChange.findMany({
      where: { userId, revision: { gt: BigInt(after) } }, orderBy: { revision: "asc" }, take: limit + 1,
    });
    const sharedClock = await tx.syncChangeClock.findUnique({ where: { userId }, select: { revision: true } });
    const sharedRevision = sharedClock?.revision ?? BigInt(0);
    const sharedChanged = BigInt(sharedAfter) !== sharedRevision;
    let sharedKinds: string[] = [];
    if (sharedChanged) {
      if (!hasSharedCursor || sharedBootstrap) {
        sharedKinds = ["*"];
      } else {
        const firstRetained = await tx.syncChange.findFirst({
          where: { userId }, orderBy: { revision: "asc" }, select: { revision: true },
        });
        if (!firstRetained || BigInt(sharedAfter) < firstRetained.revision - BigInt(1)) {
          sharedKinds = ["*"];
        } else {
          const changedKinds = await tx.syncChange.findMany({
            where: { userId, revision: { gt: BigInt(sharedAfter), lte: sharedRevision } },
            select: { entityType: true }, distinct: ["entityType"],
          });
          sharedKinds = changedKinds.length ? changedKinds.map(change => change.entityType) : ["*"];
        }
      }
    }
    const includeSharedSnapshot = !hasSharedCursor || sharedBootstrap || sharedKinds.some(kind =>
      kind === "User" || kind === "DayLog" || kind === "*" || kind.startsWith("Fam"));
    const rows = changes.slice(0, limit);
    const ids = [...new Set(rows.map(row => row.taskId))];
    const tasks = await tx.task.findMany({ where: { userId, id: { in: ids } } });
    const existing = new Set(tasks.map(task => task.id));
    return {
      tasks,
      deletedTaskIds: ids.filter(id => !existing.has(id)),
      hasMore: changes.length > limit,
      nextCursor: rows.at(-1)?.revision.toString() ?? after,
      sharedCursor: sharedRevision.toString(),
      sharedChanged,
      sharedKinds,
      includeSharedSnapshot,
    };
  }, { isolationLevel: "RepeatableRead" });

  if (!page) return NextResponse.json({ code: "CURSOR_RESET" }, { status: 409 });

  const [dayLogs, user, famMemberships] = page.includeSharedSnapshot ? await Promise.all([
      prisma.dayLog.findMany({ where: { userId }, orderBy: { date: "desc" }, take: 60 }),
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, username: true, email: true, xp: true, level: true,
          coins: true, streakDays: true, multiplier: true },
      }),
      prisma.famMembership.findMany({
        where: { userId },
        include: { fam: { select: { id: true, name: true, description: true, icon: true, xp: true, level: true } } },
      }),
    ]) : [null, null, null] as const;

  const { includeSharedSnapshot, ...cursorPage } = page;
  return NextResponse.json({
    success: true, serverTime: new Date().toISOString(), ...cursorPage,
    sharedSnapshotIncluded: includeSharedSnapshot,
    user,
    dayLogs: dayLogs?.map(log => ({ ...log, dateKey: dayLogKey(log.date) })) ?? null,
    famMemberships,
  });
}
