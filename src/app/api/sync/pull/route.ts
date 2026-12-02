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
    const rows = changes.slice(0, limit);
    const ids = [...new Set(rows.map(row => row.taskId))];
    const tasks = await tx.task.findMany({ where: { userId, id: { in: ids } } });
    const existing = new Set(tasks.map(task => task.id));
    return { tasks, deletedTaskIds: ids.filter(id => !existing.has(id)), hasMore: changes.length > limit,
      nextCursor: rows.at(-1)?.revision.toString() ?? after };
  }, { isolationLevel: "RepeatableRead" });

  if (!page) return NextResponse.json({ code: "CURSOR_RESET" }, { status: 409 });

  const [dayLogs, user, famMemberships] = await Promise.all([
    prisma.dayLog.findMany({
      where: { userId },
      orderBy: { date: "desc" },
      take: 60,
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        xp: true,
        level: true,
        coins: true,
        streakDays: true,
        multiplier: true,
      },
    }),
    prisma.famMembership.findMany({
      where: { userId },
      include: {
        fam: {
          select: { id: true, name: true, description: true, icon: true, xp: true, level: true },
        },
      },
    }),
  ]);

  return NextResponse.json({
    success: true, serverTime: new Date().toISOString(), ...page, user,
    dayLogs: dayLogs.map(log => ({ ...log, dateKey: dayLogKey(log.date) })),
    famMemberships,
  });
}
