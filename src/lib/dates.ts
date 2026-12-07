/**
 * Date helpers — all "which day is it" logic lives here so the
 * client and API agree on day boundaries (local server time).
 */

/** Local-midnight Date for the day containing `d` (defaults to now). */
export function dayStart(d: Date = new Date()): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

/** YYYY-MM-DD key in local time. */
export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Serialize a client-local calendar date without turning it into a UTC instant. */
export function calendarDateInput(value: unknown): unknown {
  if (!(value instanceof Date)) return value;
  return Number.isFinite(value.getTime()) ? dayKey(value) : null;
}

export function isSameDay(a: Date | string, b: Date | string): boolean {
  return dayKey(new Date(a)) === dayKey(new Date(b));
}

/** Whole days from a → b (local midnights). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / 86_400_000);
}

/** Today's Date at a given "HH:MM" local time. */
export function todayAt(hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

/** Minutes from now until a Date (floored, min 0). */
export function minutesUntil(target: Date, from: Date = new Date()): number {
  return Math.max(0, Math.floor((target.getTime() - from.getTime()) / 60_000));
}

/** Day-of-week index (0 = Sunday) for repeatDays matching. */
export function todayDayIndex(): number {
  return new Date().getDay();
}

export function taskPeriodLabel(start?: Date | string | null, end?: Date | string | null) {
  if (!start || !end) return null;
  const format = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${format.format(new Date(start))}–${format.format(new Date(end))}`;
}

export const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];
const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function habitWeekdays(repeatDays: string | null | undefined) {
  const days = repeatDays?.split(",").map(Number) ?? [];
  return weekdayOrder.filter(day => days.includes(day));
}

export function habitWeekdayLabel(repeatDays: string | null | undefined) {
  const days = habitWeekdays(repeatDays);
  return days.length === 7 ? "Every day" : days.map(day => weekdayNames[day]).join(", ");
}

export function compareHabitSchedule(
  a: { repeatDays?: string | null; plannedStartTime?: Date | string | null },
  b: { repeatDays?: string | null; plannedStartTime?: Date | string | null },
) {
  const order = (value: typeof a) => {
    const days = habitWeekdays(value.repeatDays);
    return days.length === 1 ? weekdayOrder.indexOf(days[0]) : 7;
  };
  const time = (value: typeof a) => value.plannedStartTime ? new Date(value.plannedStartTime).toTimeString().slice(0, 5) : "24:00";
  return order(a) - order(b) || time(a).localeCompare(time(b));
}

/** Recover the business date for a PostgreSQL DATE stored from a server-local midnight. */
export function dayLogKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const local = new Date(year, month, day);
  if (local.toISOString().slice(0, 10) < date.toISOString().slice(0, 10)) {
    local.setDate(day + 1);
  }
  return dayKey(local);
}
