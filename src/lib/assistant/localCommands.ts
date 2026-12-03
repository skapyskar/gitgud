type Day = "today" | "tomorrow";
type List = Day | "overdue" | "backlog" | "all";

export type LocalCommand =
  | { kind: "help" | "progress" | "next" | "greet" | "thanks" }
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

export function normalizeUtterance(input: string) {
  return input.trim().replace(/^(?:hey git\s*(?:gud|good)[,!]?\s+)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/i, "")
    .replace(/[.!?]+$/, "").replace(/,?\s+please$/i, "").trim();
}

export function parseLocalCommand(input: string): LocalCommand | null {
  const command = normalizeUtterance(input);
  if (/^(?:hi|hello|hey|good (?:morning|afternoon|evening))(?: git\s*gud)?$/i.test(command)) return { kind: "greet" };
  if (/^(?:thanks|thank you|cheers|great thanks|nice)$/i.test(command)) return { kind: "thanks" };
  if (/^(?:help|commands|what can you do)$/i.test(command)) return { kind: "help" };
  if (/^(?:what should i (?:do|work on|tackle) (?:next|first)|what['’]s next|where should i start|suggest (?:my next|a) task|give me something to work on)$/i.test(command)) return { kind: "next" };
  if (/^(?:show (?:me )?(?:my |the )?(?:progress|xp|level|streak)|how close am i to (?:my |the )?next level|how (?:am i doing|much xp do i have)|what['’]s my (?:level|streak))$/i.test(command)) {
    return { kind: "progress" };
  }
  const agenda = command.match(/^(?:what(?:['’]s| is) (?:on (?:my|the) (?:list|agenda)|due|coming up)|what (?:are my tasks|do i (?:need|have) to do)|do i have anything (?:due|planned)) (today|tomorrow)$/i);
  if (agenda) return { kind: "list", list: agenda[1].toLowerCase() as Day };
  if (/^(?:what(?:['’]s| is) overdue|am i behind on anything|which tasks are late)$/i.test(command)) return { kind: "list", list: "overdue" };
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
  const reminder = command.match(/^(?:remind me to|i need to remember to) (.+?)(?: (today|tomorrow))?$/i);
  if (reminder && !/\b(?:at \d|next (?:week|month)|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.test(reminder[1])) {
    const title = unquote(reminder[1]);
    return title && title.length <= 200 ? { kind: "create", title, list: reminder[2]?.toLowerCase() === "tomorrow" ? "tomorrow" : "today" } : null;
  }
  const move = command.match(/^put (.+?) off(?: (?:to|until|for))? (today|tomorrow)$/i) ??
    command.match(/^push (.+?) back(?: (?:to|until|for))? (today|tomorrow)$/i) ??
    command.match(/^(?:move|reschedule|push|put off|bump|save) (.+?)(?: (?:to|until|for))? (today|tomorrow)$/i) ??
    command.match(/^let['’]s do (.+) (today|tomorrow) instead$/i);
  if (move) return { kind: "move", target: unquote(move[1]), day: move[2].toLowerCase() as Day };
  const rename = command.match(/^rename (.+?) to (.+)$/i);
  if (rename) return { kind: "rename", target: unquote(rename[1]), title: unquote(rename[2]) };
  const priority = command.match(/^set (.+) to (urgent|high|medium|low) priority$/i) ??
    command.match(/^make (.+) (urgent|high|medium|low)(?: priority)?$/i);
  if (priority) {
    const tiers = { urgent: "S", high: "A", medium: "B", low: "C" } as const;
    return { kind: "prioritize", target: unquote(priority[1]), tier: tiers[priority[2].toLowerCase() as keyof typeof tiers] };
  }
  const undo = command.match(/^undo completion (?:of|for) (.+)$/i);
  if (undo) return { kind: "undo", target: unquote(undo[1]) };
  const complete = command.match(/^(?:complete (.+)|mark (.+) (?:as )?(?:done|complete)|(?:check|tick) (.+) off|(?:i finished|i['’]m done with) (.+))$/i);
  if (complete) return { kind: "complete", target: unquote(complete[1] ?? complete[2] ?? complete[3] ?? complete[4]) };
  const deletion = command.match(/^(?:delete|remove) (.+)$/i);
  return deletion ? { kind: "delete", target: unquote(deletion[1]) } : null;
}

export type TaskCommand = Extract<LocalCommand, { target: string }>;

export function taskReference(text: string) {
  const value = normalizeUtterance(text).toLowerCase();
  if (/^(?:it|this|that)(?: (?:task|quest|one))?$/.test(value)) return "current";
  if (/^(?:(?:the )?first(?: one)?|(?:option|number) (?:1|one))$/.test(value)) return 0;
  if (/^(?:(?:the )?second(?: one)?|(?:option|number) (?:2|two))$/.test(value)) return 1;
  if (/^(?:(?:the )?third(?: one)?|(?:option|number) (?:3|three))$/.test(value)) return 2;
  return null;
}
