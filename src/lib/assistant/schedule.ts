export interface TimeWindow { start: string; end: string }

interface Candidate {
  id: string;
  title: string;
  tier: string;
  deadline: Date | null;
  allocatedDuration: number | null;
}

export function planWithinWindow(tasks: Candidate[], occupied: TimeWindow[], window: TimeWindow, now = Date.now()) {
  const start = Date.parse(window.start);
  const end = Date.parse(window.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 24 * 3600_000) {
    throw new Error("Choose an availability window of up to one day");
  }
  const blocks = occupied.map(slot => [Date.parse(slot.start), Date.parse(slot.end)]).sort((a,b) => a[0]-b[0]);
  const proposedSchedule = [];
  const unscheduled = [];
  for (const task of tasks) {
    const duration = (task.allocatedDuration ?? 30) * 60000;
    const latest = Math.min(end, task.deadline?.getTime() ?? end);
    let time = Math.ceil(Math.max(now, start) / 60000) * 60000;
    for (const [busyStart, busyEnd] of blocks) {
      if (time + duration <= busyStart) break;
      if (time < busyEnd) time = busyEnd;
    }
    if (duration <= 0 || time + duration > latest) {
      unscheduled.push({ taskId: task.id, title: task.title, reason: "Insufficient free time before deadline or window end" });
      continue;
    }
    proposedSchedule.push({ taskId: task.id, title: task.title, start: new Date(time).toISOString(),
      end: new Date(time + duration).toISOString(), durationMinutes: duration / 60000 });
    blocks.push([time, time + duration + 10 * 60000]);
    blocks.sort((a,b) => a[0]-b[0]);
  }
  return { window, proposedSchedule, unscheduled, breakMinutes: 10 };
}
