type Day = "today" | "tomorrow";
type List = Day | "overdue" | "backlog" | "all";

export type LocalCommand =
  | { kind: "help" | "progress" | "next" }
  | { kind: "list"; list: List }
  | { kind: "create"; title: string; list: Day | "backlog" | "daily habit" }
  | { kind: "move"; target: string; day: Day }
  | { kind: "rename"; target: string; title: string }
  | { kind: "prioritize"; target: string; tier: "S" | "A" | "B" | "C" }
  | { kind: "complete" | "undo" | "delete"; target: string };

export const COMMAND_HELP = [
  "Show today's tasks, show overdue tasks, or ask “What should I work on next?”",
  "Add a task called Finish assignment for tomorrow, or create a daily habit called Read.",
  "Move Finish assignment to tomorrow, complete Finish assignment, or undo completion of Finish assignment.",
  "Set Finish assignment to high priority, rename it by its full title, or ask to delete it.",
  "On mobile, try open Focus, start a 25-minute focus session, or use dark mode.",
].join("\n");

function unquote(value: string) {
  return value.trim().replace(/^["“](.+)["”]$/, "$1").trim();
}

export function parseLocalCommand(input: string): LocalCommand | null {
  const command = input.trim().replace(/^(?:hey git\s*gud[,!]?\s+)?(?:please\s+)?/i, "")
    .replace(/[.!?]+$/, "");
  if (/^(?:help|commands|what can you do)$/i.test(command)) return { kind: "help" };
  if (/^(?:what should i (?:do|work on) next|what['’]s next|suggest my next task)$/i.test(command)) return { kind: "next" };
  if (/^(?:show (?:me )?(?:my |the )?(?:progress|xp|level|streak)|how close am i to (?:my |the )?next level)$/i.test(command)) {
    return { kind: "progress" };
  }
  if (/^(?:(?:what(?:['’]s| is| do i have) (?:left )?(?:for )?today)|(?:show|list) (?:me )?(?:my )?(?:today['’]s tasks|tasks (?:for )?today))$/i.test(command)) {
    return { kind: "list", list: "today" };
  }
  const list = command.match(/^(?:show|list) (?:me )?(?:my )?(tomorrow['’]s tasks|tasks (?:for )?tomorrow|overdue tasks|backlog|(?:all )?tasks)$/i);
  if (list) {
    const key = list[1].toLowerCase();
    return { kind: "list", list: key.includes("tomorrow") ? "tomorrow" : key.startsWith("overdue") ? "overdue" : key === "backlog" ? "backlog" : "all" };
  }
  const habit = command.match(/^(?:add|create|new) (?:a )?daily habit (?:called |named )?(.+)$/i);
  if (habit) {
    const title = unquote(habit[1]);
    return title && title.length <= 200 ? { kind: "create", title, list: "daily habit" } : null;
  }
  if (/^(?:add|create|new) (?:a )?(?:weekly |daily )?habit\b/i.test(command)) return null;
  const create = command.match(/^(?:add|create|new)\s+(?:(?:a\s+)?(?:task|quest)(?:\s+(?:called|named))?\s+)?(.+?)(?:\s+(?:for\s+(today|tomorrow)|to\s+(?:my\s+|the\s+)?(backlog)))?$/i);
  if (create) {
    const title = unquote(create[1]);
    if (/^(?:a )?(?:task|quest)$/i.test(title) || !title || title.length > 200) return null;
    return { kind: "create", title, list: create[3] ? "backlog" : create[2]?.toLowerCase() === "tomorrow" ? "tomorrow" : "today" };
  }
  const move = command.match(/^(?:move|reschedule) (.+) to (today|tomorrow)$/i);
  if (move) return { kind: "move", target: unquote(move[1]), day: move[2].toLowerCase() as Day };
  const rename = command.match(/^rename (.+?) to (.+)$/i);
  if (rename) return { kind: "rename", target: unquote(rename[1]), title: unquote(rename[2]) };
  const priority = command.match(/^set (.+) to (urgent|high|medium|low) priority$/i);
  if (priority) {
    const tiers = { urgent: "S", high: "A", medium: "B", low: "C" } as const;
    return { kind: "prioritize", target: unquote(priority[1]), tier: tiers[priority[2].toLowerCase() as keyof typeof tiers] };
  }
  const undo = command.match(/^undo completion (?:of|for) (.+)$/i);
  if (undo) return { kind: "undo", target: unquote(undo[1]) };
  const complete = command.match(/^(?:complete (.+)|mark (.+) (?:done|complete))$/i);
  if (complete) return { kind: "complete", target: unquote(complete[1] ?? complete[2]) };
  const deletion = command.match(/^delete (.+)$/i);
  return deletion ? { kind: "delete", target: unquote(deletion[1]) } : null;
}
