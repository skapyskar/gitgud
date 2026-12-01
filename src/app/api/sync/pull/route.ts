import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";

const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 250;

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;
  const userId = auth.user.id;

  const sinceParam = req.nextUrl.searchParams.get("since");
  const cursorParam = req.nextUrl.searchParams.get("cursor");
  const limitParam = Number(req.nextUrl.searchParams.get("limit") ?? DEFAULT_PAGE_SIZE);
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.isFinite(limitParam) ? limitParam : DEFAULT_PAGE_SIZE));

  const sinceDate = sinceParam ? new Date(sinceParam) : null;
  const validSince = sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate : null;

  const [tasksRaw, tombstones, dayLogs, user, famMemberships] = await Promise.all([
    prisma.task.findMany({
      where: {
        userId,
        ...(validSince ? { updatedAt: { gt: validSince } } : {}),
      },
      ...(cursorParam ? { cursor: { id: cursorParam }, skip: 1 } : {}),
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit + 1,
    }),
    validSince
      ? prisma.taskTombstone.findMany({
          where: { userId, deletedAt: { gt: validSince } },
          select: { taskId: true, deletedAt: true },
        })
      : Promise.resolve([]),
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

  const hasMore = tasksRaw.length > limit;
  const tasks = hasMore ? tasksRaw.slice(0, limit) : tasksRaw;
  const nextCursor = hasMore ? tasks[tasks.length - 1]?.id ?? null : null;

  return NextResponse.json({
    success: true,
    serverTime: new Date().toISOString(),
    incremental: !!validSince,
    hasMore,
    nextCursor,
    user,
    tasks,
    deletedTaskIds: tombstones.map((t) => t.taskId),
    dayLogs,
    famMemberships,
  });
}
