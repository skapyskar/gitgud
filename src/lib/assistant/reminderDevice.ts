import { Capacitor } from "@capacitor/core";
import { LocalNotifications, Weekday } from "@capacitor/local-notifications";

export function supportsDeviceReminders() { return Capacitor.isNativePlatform(); }

export type ReminderDeviceResult = { ok: true; notificationId: number; notificationIds: number[]; deviceId: string } |
  { ok: false; error: string; notificationId: number; notificationIds: number[]; deviceId: string };

export function validateNotificationIds(ids: number[] | undefined, requiredCount: number) {
  return Array.isArray(ids) && ids.length === requiredCount && new Set(ids).size === ids.length &&
    ids.every(id => Number.isSafeInteger(id) && id >= 1 && id <= 2_147_483_647);
}

const REMINDER_ACTION_TYPE = "gitgud-reminder-actions";
let actionTypesRegistered: Promise<void> | null = null;

function registerReminderActions() {
  actionTypesRegistered ??= LocalNotifications.registerActionTypes({ types: [{ id: REMINDER_ACTION_TYPE, actions: [
    { id: "snooze-10m", title: "Snooze 10 min" }, { id: "dismiss", title: "Dismiss" },
  ] }] }).then(() => {}).catch(error => { actionTypesRegistered = null; throw error; });
  return actionTypesRegistered;
}

export function reminderDeviceId() {
  const key = "gitgud-reminder-device-id";
  let value = localStorage.getItem(key);
  if (!value) {
    value = crypto.randomUUID();
    localStorage.setItem(key, value);
  }
  return value;
}

function notificationId() {
  const bytes = crypto.getRandomValues(new Uint32Array(1))[0];
  return (bytes % 2_000_000_000) + 1;
}

export async function scheduleDeviceReminder(input: { reminderId: string; title: string; scheduledAt: string; repeatDays?: string; notificationIds?: number[] }): Promise<ReminderDeviceResult> {
  if (!Capacitor.isNativePlatform()) return { ok: false, error: "Timed reminders are currently supported in the Android app only.", notificationId: 1, notificationIds: [1], deviceId: reminderDeviceId() };
  const when = new Date(input.scheduledAt);
  const requiredIds = (input.repeatDays?.split(",") ?? [""]).length + 1;
  if (input.notificationIds && !validateNotificationIds(input.notificationIds, requiredIds)) {
    return { ok: false, error: "That reminder has invalid local notification identifiers.", notificationId: 1, notificationIds: [1], deviceId: reminderDeviceId() };
  }
  const notificationIds = input.notificationIds
    ? [...input.notificationIds] : (input.repeatDays?.split(",") ?? [""]).map(() => notificationId());
  let snoozeNotificationId = input.notificationIds ? notificationIds.pop()! : notificationId();
  while (notificationIds.includes(snoozeNotificationId)) snoozeNotificationId = notificationId();
  notificationIds.push(snoozeNotificationId);
  const id = notificationIds[0];
  const deviceId = reminderDeviceId();
  if (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now()) return { ok: false, error: "That reminder time has passed. Choose a future time.", notificationId: id, notificationIds, deviceId };
  try {
    await registerReminderActions();
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== "granted") permission = await LocalNotifications.requestPermissions();
    if (permission.display !== "granted") return { ok: false, error: "Allow GitGud notifications in Android settings before scheduling reminders.", notificationId: id, notificationIds, deviceId };
    const repeatDays = input.repeatDays === undefined ? undefined : input.repeatDays.split(",").map(Number);
    if (repeatDays?.some(day => !Number.isInteger(day) || day < 0 || day > 6) || new Set(repeatDays ?? []).size !== (repeatDays?.length ?? 0)) {
      return { ok: false, error: "That weekly reminder day is invalid.", notificationId: id, notificationIds, deviceId };
    }
    await LocalNotifications.schedule({ notifications: notificationIds.slice(0, repeatDays?.length ?? 1).map((notificationId, index) => ({
      id: notificationId,
      title: "GitGud reminder",
      body: input.title,
      schedule: repeatDays === undefined ? { at: when } : {
        on: { weekday: ((repeatDays[index] ?? 0) + 1) as Weekday, hour: when.getHours(), minute: when.getMinutes() },
      },
      actionTypeId: REMINDER_ACTION_TYPE,
      extra: { reminderId: input.reminderId, snoozeNotificationId },
      autoCancel: true,
    })) });
    return { ok: true, notificationId: id, notificationIds, deviceId };
  } catch {
    try { await LocalNotifications.cancel({ notifications: notificationIds.map(id => ({ id })) }); } catch { /* best-effort cleanup after partial plugin failure */ }
    return { ok: false, error: "Android could not schedule this notification. Check notification access and try again.", notificationId: id, notificationIds, deviceId };
  }
}

export async function snoozeDeviceReminder(input: { reminderId: string; title: string; notificationId: number; snoozedUntil: string }): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !input.reminderId || !Number.isSafeInteger(input.notificationId) || input.notificationId < 1) return false;
  const when = new Date(input.snoozedUntil);
  if (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now()) return false;
  try {
    await registerReminderActions();
    await LocalNotifications.schedule({ notifications: [{ id: input.notificationId, title: "GitGud reminder",
      body: input.title, schedule: { at: when }, actionTypeId: REMINDER_ACTION_TYPE,
      extra: { reminderId: input.reminderId, snoozeNotificationId: input.notificationId }, autoCancel: true }] });
    return true;
  } catch { return false; }
}

export async function cancelDeviceReminder(notificationId: number): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !Number.isSafeInteger(notificationId) || notificationId < 1) return false;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: notificationId }] });
    return true;
  } catch { return false; }
}
