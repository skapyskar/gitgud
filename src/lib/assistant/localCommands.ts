type Day = "today" | "tomorrow";
type List = Day | "overdue" | "backlog" | "habits" | "all";
type SearchList = "all" | "backlog" | "habits";

export type LocalCommand =
  | { kind: "compound"; actions: Array<Extract<LocalCommand, { kind: "create" | "rename" | "prioritize" }>> }
  | { kind: "help" | "progress" | "next" | "greet" | "thanks" | "syncStatus" | "retrySync" }
  | { kind: "list"; list: List }
  | { kind: "list"; list: "weekday"; weekday: number; nextWeek: boolean }
  | { kind: "search"; query: string; list: SearchList | "today" | "tomorrow" | "overdue";
      status?: "open" | "completed" | "all"; tier?: "S" | "A" | "B" | "C";
      category?: "DEV" | "ACADEMICS" | "HEALTH" | "LIFE"; sortBy?: "priority" | "deadline" | "schedule" | "title" | "newest" }
  | { kind: "create"; title: string; list: Day | "backlog" | "daily habit" | "weekly habit"; repeatDays?: string }
  | { kind: "move"; target: string; day: Day }
  | { kind: "repeat"; target: string; repeatDays: string }
  | { kind: "skipOccurrence" | "restoreOccurrence"; target: string; occurrenceDate?: string }
  | { kind: "details"; target: string }
  | { kind: "rename"; target: string; title: string }
  | { kind: "prioritize"; target: string; tier: "S" | "A" | "B" | "C" }
  | { kind: "complete" | "undo" | "delete"; target: string };

export type LocalInterpretation = {
  intent: "single" | "compound" | "unresolved";
  actions: LocalCommand[];
  unresolvedClauses: string[];
  entities: string[];
  constraints: string[];
  clauses: Array<{ text: string; action: LocalCommand | null; entities: string[]; constraints: string[]; executable: boolean }>;
};

export type LocalTaskMetadataChange = { taskId: string; expectedVersion: number; title?: string; tier?: "S" | "A" | "B" | "C" };

/** Resolve every metadata clause to a unique cached task before any local mutation is queued. */
export function resolveLocalTaskMetadataUpdates(
  actions: Array<Extract<LocalCommand, { kind: "rename" | "prioritize" }>>,
  tasks: Array<{ id: string; title: string; version: number }>,
): { updates: LocalTaskMetadataChange[] } | { error: "unsupported" | "missing_or_ambiguous" | "conflicting"; target?: string } {
  if (!actions.length || actions.length > 4) return { error: "unsupported" };
  const grouped = new Map<string, { task: { id: string; title: string; version: number }; title?: string; tier?: "S" | "A" | "B" | "C" }>();
  for (const action of actions) {
    const target = action.target.normalize("NFKC").toLocaleLowerCase().trim().replace(/\s+/g, " ");
    const matches = tasks.filter(task => task.title.normalize("NFKC").toLocaleLowerCase().trim().replace(/\s+/g, " ") === target);
    if (matches.length !== 1) return { error: "missing_or_ambiguous", target: action.target };
    const task = matches[0];
    if (!task.id || !Number.isSafeInteger(task.version)) return { error: "unsupported" };
    const entry = grouped.get(task.id) ?? { task };
    const key = action.kind === "rename" ? "title" : "tier";
    const value = action.kind === "rename" ? action.title.trim() : action.tier;
    if (key === "title" && (typeof value !== "string" || !value || value.length > 200) ||
        key === "tier" && value !== "S" && value !== "A" && value !== "B" && value !== "C") return { error: "unsupported" };
    if (key === "title" && entry.title !== undefined && entry.title !== value ||
        key === "tier" && entry.tier !== undefined && entry.tier !== value) return { error: "conflicting", target: task.title };
    if (key === "title") entry.title = value as string;
    else entry.tier = value as "S" | "A" | "B" | "C";
    grouped.set(task.id, entry);
  }
  return { updates: [...grouped.values()].map(({ task, title, tier }) => ({ taskId: task.id, expectedVersion: task.version,
    ...(title !== undefined && { title }), ...(tier !== undefined && { tier }) })) };
}

/** Parse a bounded compound request only when every clause independently maps to a supported command. */
export function interpretLocalRequest(input: string): LocalInterpretation {
  const normalized = normalizeUtterance(input);
  const pieces = splitLocalClauses(normalized).flatMap(text => {
    const multiple = parseCoordinatedTaskCreation(text);
    return multiple ? multiple.map(action => ({ text: action.title, action })) : [{ text, action: parseLocalCommand(text) }];
  });
  const resolved = pieces.flatMap(item => item.action ? [item.action] : []);
  const allCreates = resolved.length > 0 && resolved.every(item => item.kind === "create");
  const allMetadataUpdates = resolved.length > 0 && resolved.every(item => item.kind === "rename" || item.kind === "prioritize");
  const taskCreateAndMetadataUpdates = resolved.length > 0 &&
    resolved.every(item => item.kind === "create" || item.kind === "rename" || item.kind === "prioritize") &&
    resolved.some(item => item.kind === "create") && resolved.some(item => item.kind === "rename" || item.kind === "prioritize");
  const supported = resolved.length === pieces.length && resolved.length > 0 && pieces.length <= 4 &&
    (allCreates || allMetadataUpdates || taskCreateAndMetadataUpdates) && !hasNegationOrException(normalized);
  const clauseEntities = (action: LocalCommand | null) => action ? action.kind === "create" ? [action.title] : "target" in action ? [action.target] : [] : [];
  const clauseConstraints = (text: string) => text.match(/\b(?:today|tomorrow|backlog|daily|weekly|every\s+[a-z, ]+)\b/gi) ?? [];
  const clauses = pieces.map(item => ({ text: item.text, action: item.action, entities: clauseEntities(item.action),
    constraints: clauseConstraints(item.text), executable: supported }));
  const unresolvedClauses = pieces.filter((_, index) => !pieces[index].action).map(item => item.text);
  const constraints = clauses.flatMap(item => item.constraints);
  const entities = resolved.flatMap(item => item.kind === "create" ? [item.title] : "target" in item ? [item.target] : []);
  if (supported) return { intent: resolved.length > 1 ? "compound" : "single", actions: resolved, unresolvedClauses: [], entities, constraints, clauses };
  const unresolved = resolved.length === 0 || pieces.length > 1 || unresolvedClauses.length > 0 || hasNegationOrException(normalized);
  if (unresolved) return { intent: "unresolved", actions: [], unresolvedClauses: pieces.map(item => item.text), entities, constraints, clauses };
  return { intent: "single", actions: resolved, unresolvedClauses: [], entities, constraints, clauses };
}

function splitLocalClauses(value: string) {
  return value.split(/\s*(?:;|\bthen\b|\band also\b|\balso\b|\bplus\b|\band\s+(?=(?:add|create|make|new|put|drop|save|move|complete|finish|rename|delete|remove|set|change|skip|restore)\b))\s*/i)
    .map(part => part.trim()).filter(Boolean);
}

function hasNegationOrException(value: string) {
  return /\b(?:don't|do not|never|without|except|unless|but)\b/i.test(value) ||
    /\bnot\s+(?:add|create|make|move|complete|finish|delete|remove|rename|set|change|skip|restore|save|schedule|start|pause|resume|stop)\b/i.test(value);
}

function parseCoordinatedTaskCreation(value: string): Array<Extract<LocalCommand, { kind: "create" }>> | null {
  const match = value.match(/^(?:add|create|make|new)\s+(two|three|four|2|3|4)\s+(?:new\s+)?(?:tasks?|quests?)\s*(?:(?:called|named)\s+|[:,]\s*)?(.+?)(?:\s+(?:to|in|into|for)\s+(?:my\s+)?(backlog|brain dump|today|tomorrow))?$/i);
  if (!match) return null;
  const count = Number(({ two: 2, three: 3, four: 4 } as Record<string, number>)[match[1].toLowerCase()] ?? match[1]);
  const titles = match[2].split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map(unquote).filter(Boolean);
  if (titles.length !== count || titles.some(title => title.length > 200 || /^(?:and|or|then|not)$/i.test(title))) return null;
  if (titles.some(title => /\b(?:to|in|into|for)\s+(?:my\s+)?(?:backlog|brain dump|today|tomorrow)\b/i.test(title))) return null;
  const destination = match[3]?.toLowerCase();
  const list = destination === "backlog" || destination === "brain dump" ? "backlog" : destination === "tomorrow" ? "tomorrow" : "today";
  return titles.map(title => ({ kind: "create", title, list }));
}

export const COMMAND_HELP = [
  "Show today's tasks, show overdue tasks, or ask “What should I work on next?”",
  "Ask “What classes do I have Monday?” to check a cached timetable day, or say “next Monday” for the following week.",
  "Show my habits to list recurring habits.",
  "Ask “show details for Software Engineering” to inspect a task, including its notes, venue, schedule and progress.",
  "Find tasks about networks, or search the backlog for project notes (works offline on this device).",
  "Filter or sort cached tasks: “show completed tasks,” “show S-tier tasks,” or “sort my tasks by deadline.”",
  "Ask “what hasn't synced?” to review locally queued task changes.",
  "If the connection is back, ask “try syncing my changes again.” Conflicts still need review in the sync panel.",
  "Add a task called Finish assignment for tomorrow, create a daily habit called Read, or create a habit called Gym every Monday, Wednesday, Friday.",
  "Change habit Gym to Mondays and Wednesdays, weekdays, or weekends to update its repeat days.",
  "Move Finish assignment to tomorrow, complete Finish assignment, or undo completion of Finish assignment.",
  "Set Finish assignment to high priority, rename it by its full title, or ask to delete it.",
  "On mobile, open Focus, start or pause a focus timer, play or pause music, skip a track, or turn rain/fire/wind/ocean ambience on or off.",
  "Use dark mode or a named theme to change the appearance.",
].join("\n");

function unquote(value: string) {
  return value.trim().replace(/^["“](.+)["”]$/, "$1").trim();
}

/** Resolve a read-only backlog intent from domain and discourse cues, not a fixed full sentence. */
function inferBacklogRead(input: string): LocalCommand | null {
  const phrase = normalizeUtterance(input).toLowerCase().replace(/[?!.,]+$/g, "").trim();
  if (!/\b(?:backlog|brain dump|saved tasks|saved for later|put aside|for later)\b/.test(phrase)) return null;
  // Backlog reads may use a wider range of conversational verbs, but any
  // mutation or chained clause must be handled by entity-aware routing.
  if (/\b(?:add|create|make|new|put|drop|save|move|reschedule|complete|finish|delete|remove|rename|change|set|mark|archive|clear|empty|convert|turn)\b/.test(phrase) &&
    !/\bwhat (?:have|did) i put aside\b/.test(phrase)) return null;
  if (!/\b(?:show|list|find|search|what|which|anything|everything|tasks?|work|items?|have|got|need|left|in|from|on|any|pull|up|waiting|aside)\b/.test(phrase)) return null;
  if (/\b(?:how many|count|number of)\b/.test(phrase)) return { kind: "search", query: "", list: "backlog" };
  return { kind: "list", list: "backlog" };
}

/** Resolve a clear, read-only agenda question from date and question intent cues. */
function inferAgendaRead(input: string): LocalCommand | null {
  const phrase = normalizeUtterance(input).toLowerCase().replace(/[?!.,]+$/g, "").trim();
  if (/\b(?:add|create|make|new|put|drop|save|move|reschedule|complete|finish|delete|remove|rename|change|set|mark|start|schedule)\b/.test(phrase)) return null;
  const question = /\b(?:what|which|anything|any|show|list|check|how|do i|am i|what's|what is|tell me)\b/.test(phrase);
  if (!question) return null;
  if (/\b(?:overdue|late|past due)\b/.test(phrase)) return { kind: "list", list: "overdue" };
  const day = phrase.match(/\b(today|tomorrow)\b/);
  if (!day || !/\b(?:task|work|plan|agenda|list|due|left|coming up|plate|scheduled|planned|have|need|look|day)\b/.test(phrase)) return null;
  return { kind: "list", list: day[1] as Day };
}

function parseWeekdaySelection(input: string): string | null {
  const days: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const tokens = input.toLowerCase().replace(/\bevery\b/g, " ").replace(/\ball days\b/g, "weekdays weekend")
    .replace(/&/g, " and ").replace(/\band\b/g, ",").split(/[\s,]+/)
    .map(token => token.replace(/[^a-z]/g, "")).filter(Boolean);
  if (!tokens.length) return null;
  const selected = new Set<number>();
  for (const token of tokens) {
    if (token === "weekday" || token === "weekdays") { [1, 2, 3, 4, 5].forEach(day => selected.add(day)); continue; }
    if (token === "weekend" || token === "weekends") { [0, 6].forEach(day => selected.add(day)); continue; }
    const short = token.replace(/s$/, "").slice(0, 3);
    if (!(short in days)) return null;
    selected.add(days[short]);
  }
  return [...selected].sort((a, b) => a - b).join(",");
}

export function normalizeUtterance(input: string) {
  return input.trim().replace(/^(?:(?:hey git\s*(?:gud|good)|(?:hey\s+)?skar)[,!]?\s+)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?/i, "")
    .replace(/^(?:(?:actually|correction|what i meant was|i meant)\s*[:,]?\s*)/i, "")
    .replace(/[.!?]+$/, "").replace(/,?\s+please$/i, "").trim();
}

export function isRepeatResponseRequest(input: string) {
  return /^(?:repeat(?: that| yourself| your last (?:answer|response)| the last (?:answer|response))?|say that again|one more time|what was that|what did you say)$/i
    .test(normalizeUtterance(input));
}

/** Local speech-control phrases. Keep the matcher narrow so task commands are not swallowed. */
export function isStopSpeakingRequest(input: string) {
  return /^(?:stop (?:talking|speaking)|be quiet|quiet|that's enough|that is enough|pause (?:your )?(?:voice|speech|talking))$/i
    .test(normalizeUtterance(input));
}

export function isWaitRequest(input: string) {
  return /^(?:wait|hold on|one moment|give me a moment|pause there)$/i.test(normalizeUtterance(input));
}

export function isContinueSpeakingRequest(input: string) {
  return /^(?:continue|go on|carry on|resume speaking|keep going)$/i.test(normalizeUtterance(input));
}

/** Resolve a weekday to its next occurrence, or the occurrence after that when explicitly asked for next week. */
export function resolveWeekdayDate(now: Date, weekday: number, nextWeek = false) {
  const date = new Date(now);
  const delta = (weekday - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + delta + (nextWeek ? 7 : 0));
  return date;
}

export type NavigationDestination = "today" | "tasks" | "habits" | "backlog" | "focus" | "analysis" | "fam" | "assistant" | "settings";

export interface ThemeOption { id: string; name: string }
export type AppearanceCommand = { kind: "wallpaper" | "characterAnimations"; enabled: boolean };

/** Resolve only explicit theme-selection phrases whose full name is in the supplied catalog. */
export function parseThemeCommand(input: string, themes: readonly ThemeOption[]) {
  const command = normalizeUtterance(input).toLowerCase();
  if (/\b(?:do not|don't|never|without)\b/i.test(command) ||
    (/\b(?:backlog|brain dump)\b/i.test(command) && /\b(?:delete|remove|complete|finish|rename|change|set|move)\b/i.test(command)) ||
    /\b(?:and then|then|but|except|unless)\s+(?:use|switch|change|set)\b/i.test(command)) return null;
  const selection = command.match(/^(?:use|apply) (?:the )?(?:theme )?(.+)$/i) ??
    command.match(/^(?:switch|change|set) (?:the )?(?:theme|appearance) to (.+)$/i) ??
    command.match(/^(?:switch|change) to (?:the )?theme (.+)$/i) ??
    command.match(/^(?:switch|change) to (.+?)(?: theme)?$/i) ??
    command.match(/^set appearance to (.+)$/i);
  if (!selection) return null;
  const requested = unquote(selection[1].replace(/\s+theme$/i, "").trim()).toLocaleLowerCase();
  const match = themes.find(theme => theme.id.toLocaleLowerCase() === requested) ??
    themes.find(theme => theme.name.toLocaleLowerCase() === requested);
  return match ? { id: match.id, name: match.name } : null;
}

/** Accept only explicit on/off requests for settings already exposed by the app. */
export function parseAppearanceCommand(input: string): AppearanceCommand | null {
  const command = normalizeUtterance(input).toLowerCase();
  if (/\b(?:do not|don't|never|without)\b/i.test(command) ||
    /\b(?:and then|then|but|except|unless)\s+(?:show|hide|enable|disable|turn|start|stop|reduce|lower)\b/i.test(command)) return null;
  if (/^(?:show|enable|turn on) (?:the )?(?:theme )?wallpapers?$/i.test(command)) return { kind: "wallpaper", enabled: true };
  if (/^(?:hide|disable|turn off) (?:the )?(?:theme )?wallpapers?$/i.test(command)) return { kind: "wallpaper", enabled: false };
  if (/^(?:enable|turn on|start) (?:the )?(?:character )?animations?$/i.test(command) ||
    /^animate (?:the )?characters$/i.test(command)) return { kind: "characterAnimations", enabled: true };
  if (/^(?:disable|turn off|stop) (?:the )?(?:character )?animations?$/i.test(command) ||
    /^(?:reduce|lower) (?:the )?(?:character )?animations?(?: for (?:a )?low[- ]end device)?$/i.test(command)) {
    return { kind: "characterAnimations", enabled: false };
  }
  return null;
}

const navigationAliases: Record<NavigationDestination, string[]> = {
  today: ["today", "home", "overview", "dashboard"],
  tasks: ["tasks", "task", "quests", "quest"],
  habits: ["habits", "habit"],
  backlog: ["backlog", "dump", "brain dump"],
  focus: ["focus", "focus timer", "timer", "music", "audio"],
  analysis: ["analysis", "analytics", "stats", "statistics", "progress"],
  fam: ["fam", "family", "group", "community"],
  assistant: ["assistant", "skar", "chat"],
  settings: ["settings", "preferences", "appearance", "theme", "themes"],
};

/** Match only clear navigation requests so ordinary task language stays on its existing path. */
export function parseNavigationCommand(input: string): NavigationDestination | null {
  const phrase = normalizeUtterance(input).toLowerCase().replace(/[.!?]+$/, "").trim();
  const request = phrase.match(/^(?:open|show(?: me)?|go to|take me to|navigate to|switch to|bring up|let me see)\s+(.+)$/);
  if (!request) return null;
  const destination = request[1].replace(/\s+(?:tab|page|screen)$/, "").replace(/^(?:my|the)\s+/, "").trim();
  const matches = (Object.entries(navigationAliases) as Array<[NavigationDestination, string[]]>)
    .filter(([, aliases]) => aliases.includes(destination));
  return matches.length === 1 ? matches[0][0] : null;
}

export function isReminderRequest(input: string) {
  return /^(?:remind me\b|set (?:a )?reminder\b|i need to remember\b)/i.test(normalizeUtterance(input));
}

export function isReminderListRequest(input: string) {
  return /^(?:(?:show|list|view|check|what are|what is|what's)\s+)?(?:my\s+)?(?:scheduled\s+)?reminders\s*\??$/i.test(normalizeUtterance(input));
}

/** Resolve a reminder cancellation only when the user names the reminder or explicitly asks to choose one. */
export function parseReminderCancellation(input: string): { title: string | null } | null {
  const phrase = normalizeUtterance(input).replace(/[?!.]+$/, "").trim();
  const match = phrase.match(/^(?:cancel|remove|delete) (?:my )?(?:saved )?reminder(?: for| called| named)?(?:\s+(.+))?$/i);
  if (!match) return null;
  const title = match[1]?.trim().replace(/^['“]|['”]$/g, "") ?? null;
  return { title: title && !/^(?:please|it|that)$/i.test(title) ? title : null };
}

export function parseLocalCommand(input: string): LocalCommand | null {
  const command = normalizeUtterance(input);
  const coordinated = parseCoordinatedTaskCreation(command);
  if (coordinated) return { kind: "compound", actions: coordinated };
  if (/^(?:add|create|make|new)\s+(?:two|three|four|\d+)\s+(?:new\s+)?(?:tasks?|quests?)\b/i.test(command)) return null;
  const clauses = splitLocalClauses(command);
  if (clauses.length > 1) {
    if (hasNegationOrException(command)) return null;
    const actions = clauses.flatMap(part => {
      const action = parseLocalCommand(part);
      return action?.kind === "compound" ? action.actions : [action];
    });
    const allCreates = actions.every((item): item is Extract<LocalCommand, { kind: "create" }> => item?.kind === "create");
    const allMetadataUpdates = actions.every((item): item is Extract<LocalCommand, { kind: "rename" | "prioritize" }> =>
      item?.kind === "rename" || item?.kind === "prioritize");
    const taskCreateAndMetadataUpdates = actions.every((item): item is Extract<LocalCommand, { kind: "create" | "rename" | "prioritize" }> =>
      item?.kind === "create" || item?.kind === "rename" || item?.kind === "prioritize") &&
      actions.some(item => item.kind === "create") && actions.some(item => item.kind === "rename" || item.kind === "prioritize");
    if (clauses.length <= 4 && (allCreates || allMetadataUpdates || taskCreateAndMetadataUpdates)) {
      return { kind: "compound", actions };
    }
    return null;
  }
  // A backlog-scoped lifecycle request needs entity resolution; never treat the
  // whole phrase as a task title for a destructive local fast path.
  if (/\b(?:backlog|brain dump)\b/i.test(command) &&
    /^(?:delete|remove|complete|finish|rename|change|set|move|archive|clear|empty)\b/i.test(command)) return null;
  // Fast paths must understand the whole utterance. Leave negation, exceptions,
  // and chained actions to clarification/online intent handling.
  if (hasNegationOrException(command) ||
    /\b(?:and then|then|but|except|unless)\s+(?:add|create|move|reschedule|push|shift|complete|finish|delete|remove|rename|set|make|start|pause|resume|stop|save|drop|put|plan|search|find|assign|learn|study|revise)\b/i.test(command) ||
    /\b(?:to|in|on) (?:my|the) (?:list|tasks)\b/i.test(command) ||
    /\b(?:routine|workflow|saved?\s+preferences?|preferences?|assistant\s+memory|skar\s+memory)\b/i.test(command) ||
    /\b(?:two|three|four|several|multiple|\d+)\s+(?:new\s+)?(?:tasks?|quests?)\b/i.test(command)) {
    return null;
  }
  if (/^(?:hi|hello|hey|good (?:morning|afternoon|evening))(?: git\s*gud)?$/i.test(command)) return { kind: "greet" };
  if (/^(?:thanks|thank you|cheers|great thanks|nice)$/i.test(command)) return { kind: "thanks" };
  if (/^(?:help|commands|what can you do)$/i.test(command)) return { kind: "help" };
  if (/^(?:what should i (?:do|work on|tackle) (?:next|first)|what['’]s next|where should i start|suggest (?:my next|a) task|give me something to work on)$/i.test(command)) return { kind: "next" };
  if (/^(?:show (?:me )?(?:my |the )?(?:progress|xp|level|streak)|how close am i to (?:my |the )?next level|how (?:am i doing|much xp do i have)|what['’]s my (?:level|streak))$/i.test(command)) {
    return { kind: "progress" };
  }
  const agenda = command.match(/^(?:what(?:['’]s| is) (?:on (?:my|the) (?:list|agenda)|due|coming up)|what (?:are my tasks|do i (?:need|have) to do)|do i have anything (?:due|planned)) (today|tomorrow)$/i);
  if (agenda) return { kind: "list", list: agenda[1].toLowerCase() as Day };
  const weekdayNames: Record<string, number> = {
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
    sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6,
  };
  const weekdayToken = "(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)";
  const weekdayAgenda = command.match(new RegExp(`^(?:what(?:['’]s| is) (?:on (?:my |the )?(?:schedule|timetable|agenda)|planned|scheduled)|what (?:(?:classes|tasks) )?do i have|what (?:classes|tasks)|show(?: me)?|list)(?: (?:my|the))?(?: (?:classes|tasks|schedule|timetable|agenda))?(?: for| on)? (next )?${weekdayToken}(?:['’]s)?(?: tasks| classes)?\\??$`, "i")) ??
    command.match(new RegExp(`^(?:what|how) about (?:on )?(next )?${weekdayToken}\\??$`, "i")) ??
    command.match(new RegExp(`^(?:and )?(?:for|on) (next )?${weekdayToken}\\??$`, "i"));
  if (weekdayAgenda) {
    const weekday = weekdayAgenda[weekdayAgenda.length - 1].replace(/[?]+$/, "").replace(/['’]s$/, "").toLowerCase();
    const nextWeek = weekdayAgenda[weekdayAgenda.length - 2]?.toLowerCase() === "next ";
    return { kind: "list", list: "weekday", weekday: weekdayNames[weekday], nextWeek };
  }
  if (/^(?:what(?:['’]s| is) on (?:my )?plate today|show (?:me )?everything i need to do today|what(?:['’]s| is) due today|list what i have to do today)$/i.test(command)) {
    return { kind: "list", list: "today" };
  }
  if (/^(?:what(?:['’]s| is) overdue|am i behind on anything|which tasks are late)$/i.test(command)) return { kind: "list", list: "overdue" };
  if (/^(?:(?:what(?:['’]s| is| do i have) (?:left )?(?:for )?today)|(?:show|list) (?:me )?(?:my )?(?:today['’]s tasks|tasks (?:for )?today))$/i.test(command)) {
    return { kind: "list", list: "today" };
  }
  if (/^(?:(?:try|retry) (?:sync(?:ing)?|upload(?:ing)?) (?:my )?(?:changes|tasks)(?: again)?|sync (?:my )?(?:pending )?(?:changes|tasks) again|upload (?:my )?(?:pending )?(?:changes|tasks))$/i.test(command)) {
    return { kind: "retrySync" };
  }
  const inferredAgenda = inferAgendaRead(command);
  if (inferredAgenda) return inferredAgenda;
  if (/^(?:(?:show|list|view) (?:me )?(?:my )?habits|what habits do i have|show (?:me )?my recurring habits)$/i.test(command)) {
    return { kind: "list", list: "habits" };
  }
  if (/^(?:(?:what|which)(?: tasks| changes)? (?:hasn't|has not|haven't|have not) synced|what(?:'s| is) waiting to sync|show (?:my )?(?:pending sync|unsynced changes|unsynced tasks)|is everything synced)$/i.test(command)) {
    return { kind: "syncStatus" };
  }
  const sortList = command.match(/^sort(?: my| the)? (tasks|quests|habits|backlog) by (priority|deadline|schedule|title|newest)$/i);
  if (sortList) {
    const listText = sortList[1].toLowerCase();
    return { kind: "search", query: "", list: listText === "habits" ? "habits" : listText === "backlog" ? "backlog" : "all",
      sortBy: sortList[2].toLowerCase() as "priority" | "deadline" | "schedule" | "title" | "newest" };
  }
  const filteredList = command.match(/^(?:show|list)(?: me)?(?: my| the)? (?:(open|pending|completed|done|all) )?(?:(?:tier )?([sabc])(?:[- ]tier)? )?(?:(dev|development|academic|academics|health|life) )?(tasks|quests|habits|backlog)(?: sorted by (priority|deadline|schedule|title|newest))?$/i);
  if (filteredList) {
    const [, statusText, tierText, categoryText, listText, sortBy] = filteredList;
    if (statusText || tierText || categoryText || sortBy) {
      const list = listText.toLowerCase();
      const category = categoryText?.toLowerCase();
      return { kind: "search", query: "", list: list === "habits" ? "habits" : list === "backlog" ? "backlog" : "all",
        ...(statusText && { status: statusText.toLowerCase() === "completed" || statusText.toLowerCase() === "done" ? "completed" as const : statusText.toLowerCase() === "all" ? "all" as const : "open" as const }),
        ...(tierText && { tier: tierText.toUpperCase() as "S" | "A" | "B" | "C" }),
        ...(categoryText && { category: category === "dev" || category === "development" ? "DEV" as const : category === "academic" || category === "academics" ? "ACADEMICS" as const : category.toUpperCase() as "HEALTH" | "LIFE" }),
        ...(sortBy && { sortBy: sortBy.toLowerCase() as "priority" | "deadline" | "schedule" | "title" | "newest" }),
      };
    }
  }
  const searchIn = command.match(/^search (?:my |the )?(tasks|backlog|habits) (?:for|about|matching) (.+)$/i);
  const find = command.match(/^find (?:me )?(?:my )?(?:tasks? )?(?:about|for|matching) (.+)$/i);
  const look = command.match(/^look for (.+) in (?:my |the )?(tasks|backlog|habits)$/i);
  if (searchIn || find || look) {
    const listText = (searchIn?.[1] ?? look?.[2] ?? "tasks").toLowerCase();
    const query = unquote(searchIn?.[2] ?? find?.[1] ?? look?.[1] ?? "");
    if (!query || query.length > 100) return null;
    return { kind: "search", query, list: listText === "backlog" ? "backlog" : listText === "habits" ? "habits" : "all" };
  }
  const list = command.match(/^(?:show|list) (?:me )?(?:my )?(tomorrow['’]s tasks|tasks (?:for )?tomorrow|overdue tasks|backlog|(?:all )?tasks)$/i);
  if (list) {
    const key = list[1].toLowerCase();
    return { kind: "list", list: key.includes("tomorrow") ? "tomorrow" : key.startsWith("overdue") ? "overdue" : key === "backlog" ? "backlog" : "all" };
  }
  if (/^(?:what(?:['’]s| is) (?:in|on) (?:my|the) backlog|what do i have in (?:my|the) backlog|show me (?:what(?:['’]s| is) )?in (?:my|the) backlog)\??$/i.test(command)) {
    return { kind: "list", list: "backlog" };
  }
  const inferredBacklogRead = inferBacklogRead(command);
  if (inferredBacklogRead) return inferredBacklogRead;
  const habit = command.match(/^(?:add|create|new|make) (?:a )?(?:(daily|weekly) )?habit (?:called |named )?(.+?)(?: (every|on) (.+))?$/i);
  if (habit) {
    const cadence = habit[1]?.toLowerCase();
    const title = unquote(habit[2]);
    const repeatDays = habit[4] ? parseWeekdaySelection(habit[4]) : null;
    if (!title || title.length > 200) return null;
    if (habit[4]) return repeatDays && cadence !== "daily"
      ? { kind: "create", title, list: "weekly habit", repeatDays } : null;
    if (cadence === "daily") return { kind: "create", title, list: "daily habit" };
    return null;
  }
  if (/^(?:add|create|new|make) (?:a )?(?:weekly |daily )?habit\b/i.test(command)) return null;
  const repeatHabit = command.match(/^(?:change|update|set|reschedule) (?:the )?(?:days )?(?:for )?(?:my )?habit (.+?) (?:to|for|on) (.+)$/i) ??
    command.match(/^(?:change|update|set|reschedule) (?:my )?habit (.+?) (?:days )?(?:to|for|on) (.+)$/i);
  if (repeatHabit) {
    const target = unquote(repeatHabit[1]);
    const repeatDays = parseWeekdaySelection(repeatHabit[2]);
    if (target && target.length <= 200 && repeatDays) return { kind: "repeat", target, repeatDays };
    return null;
  }
  if (/^skip\b/i.test(command)) {
    const skipWeekday = command.match(/^skip (?:(?:my|the) )?(?:habit )?(?:(.+?) )?(?:on )?(?:(this|next) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i);
    if (skipWeekday) {
      const target = unquote(skipWeekday[1] ?? "it");
      const weekday = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(skipWeekday[3].toLowerCase());
      const occurrenceDate = resolveWeekdayDate(new Date(), weekday, skipWeekday[2]?.toLowerCase() === "next");
      return target && target.length <= 200 ? { kind: "skipOccurrence", target, occurrenceDate: occurrenceDate.toISOString() } : null;
    }
    const skipOccurrence = command.match(/^skip today['’]s (?:(?:my|the) )?(?:habit )?(.+)$/i) ??
      command.match(/^skip (?:(?:my|the) )?(?:habit )?(.+?)(?: for)? today$/i);
    if (skipOccurrence) {
      const target = unquote(skipOccurrence[1]);
      return target && target.length <= 200 ? { kind: "skipOccurrence", target } : null;
    }
  }
  if (/^(?:restore|undo skip)\b/i.test(command)) {
    const restoreWeekday = command.match(/^(?:restore|undo skip(?: for)?) (?:(?:my|the) )?(?:habit )?(?:(.+?) )?(?:on )?(?:(this|next) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i);
    if (restoreWeekday) {
      const target = unquote(restoreWeekday[1] ?? "it");
      const weekday = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(restoreWeekday[3].toLowerCase());
      const occurrenceDate = resolveWeekdayDate(new Date(), weekday, restoreWeekday[2]?.toLowerCase() === "next");
      return target && target.length <= 200 ? { kind: "restoreOccurrence", target, occurrenceDate: occurrenceDate.toISOString() } : null;
    }
    const restore = command.match(/^restore (?:(?:my|the) )?(?:habit )?(.+?)(?: for today| today)?$/i) ??
      command.match(/^undo skip(?: for)? (?:(?:my|the) )?(?:habit )?(.+?)(?: for today| today)?$/i);
    if (restore) {
      const target = unquote(restore[1]);
      return target && target.length <= 200 ? { kind: "restoreOccurrence", target } : null;
    }
    return null;
  }
  const backlog = command.match(/^(?:put|drop|save)\s+(.+?)\s+(?:in|into|on)\s+(?:my\s+)?backlog$/i);
  if (backlog) {
    const title = unquote(backlog[1]);
    return title && title.length <= 200 ? { kind: "create", title, list: "backlog" } : null;
  }
  const create = command.match(/^(?:add|create|new)\s+(?:(?:a\s+)?(?:task|quest)(?:\s+(?:called|named))?\s+)?(.+?)(?:\s+(?:for\s+(today|tomorrow)|to\s+(?:my\s+|the\s+)?(backlog)))?$/i);
  if (create) {
    const title = unquote(create[1]);
    if (/^(?:a )?(?:task|quest)$/i.test(title) || /^(?:for )?(?:today|tomorrow)$/i.test(title) || /^(?:in|into|to|on) (?:my |the )?(?:backlog|brain dump)$/i.test(title) || !title || title.length > 200) return null;
    return { kind: "create", title, list: create[3] ? "backlog" : create[2]?.toLowerCase() === "tomorrow" ? "tomorrow" : "today" };
  }
  const move = command.match(/^put (.+?) off(?: (?:to|until|for))? (today|tomorrow)$/i) ??
    command.match(/^push (.+?) back(?: (?:to|until|for))? (today|tomorrow)$/i) ??
    command.match(/^(?:move|reschedule|push|shift)\s+(.+?)\s+(?:to|until|for)\s+(today|tomorrow)$/i) ??
    command.match(/^(?:move|reschedule|push|put off|bump|save) (.+?)(?: (?:to|until|for))? (today|tomorrow)$/i) ??
    command.match(/^let['’]s do (.+) (today|tomorrow) instead$/i);
  if (move) return { kind: "move", target: unquote(move[1]), day: move[2].toLowerCase() as Day };
  const rename = command.match(/^rename (.+?) to (.+)$/i);
  if (rename) return { kind: "rename", target: unquote(rename[1]), title: unquote(rename[2]) };
  const priority = command.match(/^set (.+?) to (urgent|high|medium|low) priority$/i) ??
    command.match(/^make (.+?) (urgent|high|medium|low)(?: priority)?$/i);
  if (priority) {
    const tiers = { urgent: "S", high: "A", medium: "B", low: "C" } as const;
    return { kind: "prioritize", target: unquote(priority[1]), tier: tiers[priority[2].toLowerCase() as keyof typeof tiers] };
  }
  const undo = command.match(/^undo completion (?:of|for) (.+)$/i);
  if (undo) return { kind: "undo", target: unquote(undo[1]) };
  const details = command.match(/^(?:show|view|open) details(?: for| of)? (.+)$/i) ??
    command.match(/^tell me more about (.+)$/i) ?? command.match(/^what are the details (?:for|of) (.+)$/i) ??
    command.match(/^describe (.+)$/i);
  if (details) {
    const target = unquote(details[1]);
    return target && !/^(?:for|of)$/i.test(target) && target.length <= 200 ? { kind: "details", target } : null;
  }
  const complete = command.match(/^(?:complete (.+)|mark (.+) (?:as )?(?:done|complete)|(?:check|tick) (.+) off|(?:i finished|i wrapped up|i['’]m done with|i got) (.+?)(?: done)?|finish (.+))$/i);
  if (complete) return { kind: "complete", target: unquote(complete[1] ?? complete[2] ?? complete[3] ?? complete[4] ?? complete[5]) };
  const deletion = command.match(/^(?:delete|remove) (.+)$/i);
  return deletion ? { kind: "delete", target: unquote(deletion[1]) } : null;
}

export type TaskCommand = Extract<LocalCommand, { target: string }>;

export function taskReference(text: string) {
  const value = normalizeUtterance(text).toLowerCase();
  if (/^(?:it|this|that)(?: (?:task|quest|one))?$/.test(value)) return "current";
  if (/^(?:(?:the )?(?:one(?: (?:task|quest))?|task|quest)(?: (?:that|which))?(?: (?:you|i|we))?(?: just)? (?:found|created|mentioned|showed|selected)(?: me)?|that (?:one(?: (?:task|quest))?|task|quest)(?: (?:you|i|we))?(?: just)? (?:found|created|mentioned|showed|selected))$/.test(value)) return "current";
  if (/^(?:(?:the )?first(?: one)?|(?:option|number) (?:1|one))$/.test(value)) return 0;
  if (/^(?:(?:the )?second(?: one)?|(?:option|number) (?:2|two))$/.test(value)) return 1;
  if (/^(?:(?:the )?third(?: one)?|(?:option|number) (?:3|three))$/.test(value)) return 2;
  if (/^(?:(?:the )?fourth(?: one)?|(?:option|number) (?:4|four))$/.test(value)) return 3;
  if (/^(?:(?:the )?fifth(?: one)?|(?:option|number) (?:5|five))$/.test(value)) return 4;
  return null;
}
