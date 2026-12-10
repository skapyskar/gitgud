export const TODAY_BRIEFING_TOKEN = "{TODAY_BRIEFING}";

type BriefingTask = {
  title?: unknown;
  type?: unknown;
  tier?: unknown;
  isCompleted?: unknown;
  isSkipped?: unknown;
  scheduledDate?: unknown;
  deadline?: unknown;
  deadlineTime?: unknown;
  plannedStartTime?: unknown;
  repeatDays?: unknown;
  templateId?: unknown;
  id?: unknown;
};

function localDateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function scheduledDateKey(value: unknown) {
  if (typeof value === "string") {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1]; // scheduledDate is a canonical UTC-midnight date-only field.
  }
  const date = new Date(String(value ?? ""));
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

function deadlineDateKey(value: unknown, timeZone: string) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(String(value ?? ""));
  return Number.isFinite(date.getTime()) ? localDateKey(date, timeZone) : null;
}

function validTimestamp(value: unknown) {
  const time = value ? new Date(String(value)).getTime() : Number.NaN;
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

export function createTodayBriefing(tasks: readonly BriefingTask[], now = new Date(), timeZone = "UTC") {
  const today = localDateKey(now, timeZone);
  const todayWeekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(now);
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(todayWeekday);
  const openTasks = tasks.filter(task => task.isCompleted !== true && task.isSkipped !== true);
  const todayInstances = new Set(tasks.filter(task => scheduledDateKey(task.scheduledDate) === today && typeof task.templateId === "string")
    .map(task => task.templateId));
  const scheduledToday = openTasks.filter(task => task.type !== "WEEKLY" &&
    (scheduledDateKey(task.scheduledDate) === today || deadlineDateKey(task.deadlineTime ?? task.deadline, timeZone) === today));
  const activeHabits = openTasks.filter(task => task.type === "WEEKLY" && String(task.repeatDays ?? "").split(",").includes(String(weekdayIndex)) &&
    !(typeof task.id === "string" && todayInstances.has(task.id)));
  const overdue = openTasks.filter(task => {
    if (task.type === "WEEKLY" || task.type === "BACKLOG") return false;
    const due = Math.min(validTimestamp(task.deadline), validTimestamp(task.deadlineTime));
    if (due < now.getTime()) return true;
    const scheduled = scheduledDateKey(task.scheduledDate);
    return scheduled !== null && scheduled < today && !Number.isFinite(due);
  });
  const priority = (task: BriefingTask) => ({ S: 0, A: 1, B: 2, C: 3 } as Record<string, number>)[String(task.tier)] ?? 4;
  const first = [...scheduledToday, ...activeHabits].sort((a, b) => priority(a) - priority(b) ||
    validTimestamp(a.plannedStartTime ?? a.deadlineTime ?? a.deadline) - validTimestamp(b.plannedStartTime ?? b.deadlineTime ?? b.deadline) ||
    String(a.title ?? "").localeCompare(String(b.title ?? "")))[0];
  const taskCount = scheduledToday.length;
  const habitCount = activeHabits.length;
  if (!taskCount && !habitCount && !overdue.length) return "Nothing is scheduled yet.";
  const plan = [taskCount ? `${taskCount} ${taskCount === 1 ? "task" : "tasks"}` : "", habitCount ? `${habitCount} ${habitCount === 1 ? "habit" : "habits"}` : ""]
    .filter(Boolean).join(" and ");
  const parts = [plan ? `${plan} planned today` : "No tasks are scheduled today", overdue.length ? `${overdue.length} overdue` : ""]
    .filter(Boolean);
  if (typeof first?.title === "string" && first.title.trim()) parts.push(`First up: ${first.title.trim().slice(0, 80)}`);
  return `${parts.join(". ")}.`.slice(0, 220);
}

export function renderAssistantRuleBody(body: string, triggerType: string, tasks: readonly BriefingTask[], now = new Date(), timeZone = "UTC") {
  if (triggerType !== "DAY_START" || !body.includes(TODAY_BRIEFING_TOKEN)) return body;
  return body.split(TODAY_BRIEFING_TOKEN).join(createTodayBriefing(tasks, now, timeZone)).slice(0, 240);
}
