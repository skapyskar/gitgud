export type FocusCommand = { kind: "start"; minutes: number; taskQuery?: string } | { kind: "adjust"; seconds: number } | { kind: "pause" | "resume" | "stop" | "status" };

export function parseFocusCommand(command: string): FocusCommand | null {
  const value = command.trim().toLowerCase().replace(/[.!?]+$/, "");
  if (/^(?:how much time (?:is )?(?:left|remaining)|how long (?:is )?(?:left|remaining)|time (?:left|remaining))(?: on| in| for)? (?:my )?(?:focus|focus timer|focus session)$/.test(value)) {
    return { kind: "status" };
  }
  const taskStartWithDuration = value.match(/^(?:(?:let['’]s |please )?start |begin )(?:(\d{1,3})[- ]minutes?[- ])?focus(?: session| timer)? for (\d{1,3}) minutes? (?:on|for|with) (?:the )?(?:task )?(.+)$/);
  const durationFirstTaskStart = value.match(/^(?:(?:let['’]s |please )?start (?:a )?)?(\d{1,3})[- ]minutes?[- ]focus(?: session| timer)? (?:on|for|with) (?:the )?(?:task )?(.+)$/);
  const taskFirstStart = value.match(/^(?:start )?focus(?: session| timer)? (?:on|for|with) (?:the )?(?:task )?(.+?) for (\d{1,3}) minutes?$/);
  if (taskStartWithDuration || durationFirstTaskStart || taskFirstStart) {
    const minutes = Number(taskStartWithDuration?.[2] ?? durationFirstTaskStart?.[1] ?? taskFirstStart?.[2]);
    const taskQuery = taskStartWithDuration?.[3] ?? durationFirstTaskStart?.[2] ?? taskFirstStart?.[1] ?? "";
    return minutes >= 1 && minutes <= 180 && taskQuery.trim() ? { kind: "start", minutes, taskQuery: taskQuery.trim() } : null;
  }
  const start = value.match(/^(?:(?:let['’]s |please )?start(?: a)? |begin(?: a)? )(?:(\d{1,3})[- ]minutes?[- ])?focus(?: session| timer)?$/) ??
    value.match(/^(?:(?:let['’]s |please )?start (?:a )?|begin (?:a )?)?focus(?: session| timer)? for (\d{1,3}) minutes?$/) ??
    value.match(/^let['’]s focus for (\d{1,3}) minutes?$/);
  if (start) {
    const minutes = Number(start[1] ?? 25);
    return minutes >= 1 && minutes <= 180 ? { kind: "start", minutes } : null;
  }
  const extend = value.match(/^(?:extend|add)(?: my)? focus(?: session| timer)? by (\d{1,3}) minutes?$/) ??
    value.match(/^add (\d{1,3}) minutes? to (?:my )?focus(?: session| timer)?$/);
  const shorten = value.match(/^(?:shorten|reduce)(?: my)? focus(?: session| timer)? by (\d{1,3}) minutes?$/) ??
    value.match(/^remove (\d{1,3}) minutes? from (?:my )?focus(?: session| timer)?$/);
  const adjust = extend ?? shorten;
  if (adjust) {
    const minutes = Number(adjust[1]);
    if (minutes < 1 || minutes > 180) return null;
    return { kind: "adjust", seconds: shorten ? -minutes * 60 : minutes * 60 };
  }
  if (/^(?:pause|hold) (?:(?:my|the) )?(?:focus|focus session|focus timer|timer)$/.test(value)) return { kind: "pause" };
  if (/^(?:resume|continue) (?:(?:my|the) )?(?:focus|focus session|focus timer|timer)$/.test(value)) return { kind: "resume" };
  if (/^(?:stop|reset|cancel) (?:(?:my|the) )?(?:focus|focus session|focus timer|timer)$/.test(value)) return { kind: "stop" };
  return null;
}
