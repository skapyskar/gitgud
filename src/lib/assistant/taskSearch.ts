export type TaskSearchList = "today" | "tomorrow" | "habits" | "backlog" | "overdue" | "all";
export type TaskSearchStatus = "open" | "completed" | "all";
export type TaskSearchSort = "priority" | "deadline" | "schedule" | "title" | "newest";

export interface TaskSearchFilters {
  query?: string;
  list?: TaskSearchList;
  status?: TaskSearchStatus;
  tier?: "S" | "A" | "B" | "C";
  category?: "DEV" | "ACADEMICS" | "HEALTH" | "LIFE";
  sortBy?: TaskSearchSort;
  limit?: number;
  offset?: number;
}

export interface TaskSearchQuery {
  where: Record<string, unknown>;
  orderBy: Array<Record<string, unknown>>;
  take: number;
  skip: number;
}

/** Calendar date key in the user's IANA timezone (not the server timezone). */
export function localCalendarDateKey(instant: Date, timeZone = "UTC") {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** Canonical UTC-midnight representation used by date-only task fields. */
export function localCalendarDateStart(instant: Date, timeZone = "UTC", offsetDays = 0) {
  const key = localCalendarDateKey(instant, timeZone);
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + offsetDays));
}

/** Construct a user-scoped, bounded Prisma query for assistant task search. */
export function buildTaskSearchQuery(
  userId: string,
  filters: TaskSearchFilters,
  referenceDate = new Date(),
  timeZone = "UTC",
): TaskSearchQuery {
  const where: Record<string, unknown> = { userId };
  const clauses: Record<string, unknown>[] = [];
  const list = filters.list ?? "all";

  if (filters.status !== "all") where.isCompleted = filters.status === "completed";
  where.isSkipped = false;
  if (filters.tier) where.tier = filters.tier;
  if (filters.category) where.category = filters.category;
  if (filters.query?.trim()) {
    const contains = filters.query.trim().slice(0, 120);
    clauses.push({ OR: [
      { title: { contains, mode: "insensitive" } },
      { description: { contains, mode: "insensitive" } },
      { venue: { contains, mode: "insensitive" } },
    ] });
  }

  if (list === "habits") where.type = "WEEKLY";
  else if (list === "backlog") where.type = "BACKLOG";
  else if (list === "today" || list === "tomorrow") {
    where.type = "DAILY";
    const start = localCalendarDateStart(referenceDate, timeZone, list === "tomorrow" ? 1 : 0);
    const end = localCalendarDateStart(referenceDate, timeZone, list === "tomorrow" ? 2 : 1);
    where.scheduledDate = { gte: start, lt: end };
  } else if (list === "overdue") {
    where.deadline = { lt: referenceDate };
    clauses.push({ deadline: { not: null } });
  }

  if (clauses.length) where.AND = clauses;

  const orderBy: Array<Record<string, unknown>> = filters.sortBy === "title"
    ? [{ title: "asc" }, { id: "asc" }]
    : filters.sortBy === "schedule"
      ? [{ scheduledDate: "asc" }, { plannedStartTime: "asc" }, { id: "asc" }]
      : filters.sortBy === "newest"
        ? [{ createdAt: "desc" }, { id: "desc" }]
        : filters.sortBy === "deadline"
          ? [{ deadline: "asc" }, { id: "asc" }]
          : [{ tier: "asc" }, { deadline: "asc" }, { id: "asc" }];

  const limit = Number.isInteger(filters.limit) ? Math.min(20, Math.max(1, filters.limit!)) : 10;
  const offset = Number.isSafeInteger(filters.offset) ? Math.min(1000, Math.max(0, filters.offset!)) : 0;
  return { where, orderBy, take: limit + 1, skip: offset };
}
