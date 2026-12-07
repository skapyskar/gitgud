import { prisma } from "@/lib/db";

/** Read the authenticated account's active reminder records for APIs and assistant tools. */
export function findActiveRemindersForUser(userId: string) {
  return prisma.reminder.findMany({
    where: { userId, status: { in: ["PENDING_DELIVERY", "SCHEDULED", "FAILED"] } },
    select: {
      id: true,
      title: true,
      scheduledAt: true,
      timeZone: true,
      status: true,
      taskId: true,
      repeatDays: true,
      deliveries: {
        select: {
          deviceId: true,
          notificationId: true,
          notificationIds: true,
          status: true,
          scheduledAt: true,
          lastAction: true,
          lastActionAt: true,
          snoozedUntil: true,
        },
      },
    },
    orderBy: { scheduledAt: "asc" },
    take: 100,
  });
}
