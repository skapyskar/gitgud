import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;
  const userId = auth.user.id;

  const sinceParam = req.nextUrl.searchParams.get("since");
  const sinceDate = sinceParam ? new Date(sinceParam) : null;
  const validSince = sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate : null;

  const [tasks, dayLogs, user] = await Promise.all([
    prisma.task.findMany({
      where: {
        userId,
        ...(validSince ? { updatedAt: { gt: validSince } } : {}),
      },
      orderBy: { updatedAt: "asc" },
    }),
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
  ]);

  return NextResponse.json({
    success: true,
    serverTime: new Date().toISOString(),
    incremental: !!validSince,
    user,
    tasks,
    dayLogs,
  });
}
