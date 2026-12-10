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
  allocatedDuration?: unknown;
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

function deadlineDateKey(value: unknown, timeZone: string, calendarDate = false) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(String(value ?? ""));
  if (calendarDate && Number.isFinite(date.getTime()) && date.getUTCHours() === 0 && date.getUTCMinutes() === 0 &&
      date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0) return date.toISOString().slice(0, 10);
  return Number.isFinite(date.getTime()) ? localDateKey(date, timeZone) : null;
}

function validTimestamp(value: unknown) {
  const time = value ? new Date(String(value)).getTime() : Number.NaN;
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

function shortTaskNames(tasks: readonly BriefingTask[]) {
  const names = tasks.map(task => typeof task.title === "string" ? task.title.trim().slice(0, 34) : "")
    .filter(Boolean).slice(0, 2);
  const remainder = tasks.length - names.length;
  return `${names.join(", ")}${remainder > 0 ? `, and ${remainder} more` : ""}`;
}

export function createTodayBriefing(tasks: readonly BriefingTask[], now = new Date(), timeZone = "UTC") {
  const today = localDateKey(now, timeZone);
  const todayWeekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(now);
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(todayWeekday);
  const openTasks = tasks.filter(task => task.isCompleted !== true && task.isSkipped !== true);
  const todayInstances = new Set(tasks.filter(task => scheduledDateKey(task.scheduledDate) === today && typeof task.templateId === "string")
    .map(task => task.templateId));
  const deadlineDay = (task: BriefingTask) => task.deadlineTime !== undefined && task.deadlineTime !== null && task.deadlineTime !== ""
    ? deadlineDateKey(task.deadlineTime, timeZone) : deadlineDateKey(task.deadline, timeZone, true);
  const scheduledToday = openTasks.filter(task => task.type !== "WEEKLY" &&
    (scheduledDateKey(task.scheduledDate) === today || deadlineDay(task) === today));
  const activeHabits = openTasks.filter(task => task.type === "WEEKLY" && String(task.repeatDays ?? "").split(",").includes(String(weekdayIndex)) &&
    !(typeof task.id === "string" && todayInstances.has(task.id)));
  const dueToday = openTasks.filter(task => task.type !== "WEEKLY" && deadlineDay(task) === today);
  const overdue = openTasks.filter(task => {
    if (task.type === "WEEKLY") return false;
    const explicitDeadline = task.deadlineTime !== undefined && task.deadlineTime !== null && task.deadlineTime !== ""
      ? task.deadlineTime : task.deadline;
    if (explicitDeadline !== undefined && explicitDeadline !== null && explicitDeadline !== "") {
      if (task.deadlineTime === undefined || task.deadlineTime === null || task.deadlineTime === "") {
        const dueDay = deadlineDateKey(task.deadline, timeZone, true);
        const date = new Date(String(task.deadline));
        const dateOnly = typeof task.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(task.deadline) ||
          Number.isFinite(date.getTime()) && date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
        if (dateOnly) return !!dueDay && dueDay < today;
      }
      return validTimestamp(explicitDeadline) < now.getTime();
    }
    const scheduled = task.type === "DAILY" ? scheduledDateKey(task.scheduledDate) : null;
    return scheduled !== null && scheduled < today;
  });
  const priority = (task: BriefingTask) => ({ S: 0, A: 1, B: 2, C: 3 } as Record<string, number>)[String(task.tier)] ?? 4;
  const first = [...scheduledToday, ...activeHabits].sort((a, b) =>
    validTimestamp(a.plannedStartTime ?? a.deadlineTime ?? a.deadline) - validTimestamp(b.plannedStartTime ?? b.deadlineTime ?? b.deadline) ||
    priority(a) - priority(b) ||
    String(a.title ?? "").localeCompare(String(b.title ?? "")))[0];
  const nextCommitment = [...scheduledToday, ...activeHabits]
    .filter(task => {
      const startsAt = validTimestamp(task.plannedStartTime);
      return Number.isFinite(startsAt) && startsAt > now.getTime() && localDateKey(new Date(startsAt), timeZone) === today;
    })
    .sort((a, b) => validTimestamp(a.plannedStartTime) - validTimestamp(b.plannedStartTime))[0];
  const taskCount = scheduledToday.length;
  const habitCount = activeHabits.length;
  if (!taskCount && !habitCount && !overdue.length) return "Nothing is scheduled yet.";
  const plan = [taskCount ? `${taskCount} ${taskCount === 1 ? "task" : "tasks"}` : "", habitCount ? `${habitCount} ${habitCount === 1 ? "habit" : "habits"}` : ""]
    .filter(Boolean).join(" and ");
  const parts = [plan ? `${plan} planned today` : "No tasks are scheduled today",
    overdue.length ? `${overdue.length} overdue${shortTaskNames(overdue) ? `: ${shortTaskNames(overdue)}` : ""}` : "",
    dueToday.length ? `Due today: ${shortTaskNames(dueToday)}` : ""]
    .filter(Boolean);
  if (typeof nextCommitment?.title === "string" && nextCommitment.title.trim()) {
    const time = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(String(nextCommitment.plannedStartTime)));
    parts.push(`Next: ${nextCommitment.title.trim().slice(0, 34)} at ${time}`);
  }
  if (typeof first?.title === "string" && first.title.trim()) {
    const title = first.title.trim().slice(0, 80);
    if (!nextCommitment) parts.push(`First up: ${title}`);
    const estimate = Number(first.allocatedDuration);
    if (Number.isFinite(estimate) && estimate > 0) parts.push(`Optional Focus: ${Math.min(180, Math.max(1, Math.round(estimate)))} min for ${title}`);
  }
  return `${parts.join(". ")}.`.slice(0, 220);
}

export function renderAssistantRuleBody(body: string, triggerType: string, tasks: readonly BriefingTask[], now = new Date(), timeZone = "UTC") {
  if (triggerType !== "DAY_START" || !body.includes(TODAY_BRIEFING_TOKEN)) return body;
  return body.split(TODAY_BRIEFING_TOKEN).join(createTodayBriefing(tasks, now, timeZone)).slice(0, 240);
}
