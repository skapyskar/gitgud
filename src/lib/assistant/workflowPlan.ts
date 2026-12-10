import { createHash } from "node:crypto";
import { validateCapabilityInput, type AssistantCapability } from "./capabilityRegistry";

export type WorkflowResultReference = { $result: { stepId: string; path: string } };
export interface WorkflowPlanStep {
  id: string;
  capabilityId: string;
  input: Record<string, unknown>;
  dependsOn: string[];
}
export interface WorkflowPlan {
  version: 1;
  /** Provider plans state the user's objective and constraints explicitly. */
  objective?: string;
  userConstraints?: string[];
  constraints: { maxSteps: number; validateAllBeforeExecution: true };
  steps: WorkflowPlanStep[];
}
export type ValidatedWorkflowPlan = WorkflowPlan & { steps: Array<WorkflowPlanStep & { capability: AssistantCapability }> };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Record<string, unknown>)[key])]));
}

/** Stable approval identity for the whole immutable plan, including version, constraints, dependencies, and arguments. */
export function workflowPlanFingerprint(plan: WorkflowPlan): string {
  // Validated plans carry an internal capability descriptor on each step; it is
  // intentionally not part of the persisted/public plan identity.
  const identity = { version: plan.version, objective: plan.objective, userConstraints: plan.userConstraints,
    constraints: plan.constraints, steps: plan.steps.map(({ id, capabilityId, input, dependsOn }) => ({ id, capabilityId, input, dependsOn })) };
  return createHash("sha256").update(JSON.stringify(canonical(identity))).digest("hex");
}

function reference(value: unknown): WorkflowResultReference | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || !record.$result || typeof record.$result !== "object" || Array.isArray(record.$result)) return null;
  const ref = record.$result as Record<string, unknown>;
  return typeof ref.stepId === "string" && typeof ref.path === "string" && /^[a-zA-Z0-9_.-]{1,120}$/.test(ref.path)
    ? { $result: { stepId: ref.stepId, path: ref.path } } : null;
}

function schemaFor(capability: AssistantCapability, key: string): Record<string, unknown> | null {
  const properties = capability.tool.parameters.properties as Record<string, Record<string, unknown>>;
  const schema = properties[key];
  if (schema && Array.isArray(schema.anyOf)) {
    const options = schema.anyOf.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
    return options.find(option => option.type === "string") ?? options[0] ?? schema;
  }
  return schema ?? null;
}

function outputSchemaFor(capability: AssistantCapability, path: string): Record<string, unknown> | null {
  let schema = capability.outputSchema;
  if (!schema) return null;
  for (const part of path.split(".")) {
    if (schema.type === "array" && /^\d+$/.test(part)) {
      schema = schema.items && typeof schema.items === "object" ? schema.items as Record<string, unknown> : undefined;
    } else {
      const properties = schema.properties && typeof schema.properties === "object"
        ? schema.properties as Record<string, Record<string, unknown>> : {};
      schema = properties[part];
    }
    if (!schema) return null;
  }
  return schema;
}

function placeholder(schema: Record<string, unknown> | null): unknown {
  if (schema?.type === "number" || schema?.type === "integer") return 1;
  if (schema?.type === "boolean") return true;
  if (schema?.type === "array") return [];
  if (schema?.type === "object") return {};
  if (Array.isArray(schema?.enum) && schema.enum.length) return schema.enum[0];
  return "validated-result-reference";
}

export function validateWorkflowPlan(value: unknown, capabilities: AssistantCapability[], authorize: (capability: AssistantCapability, input: Record<string, unknown>) => boolean = () => true):
  | { valid: true; plan: ValidatedWorkflowPlan }
  | { valid: false; error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { valid: false, error: "Plan must be an object." };
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1 || !Array.isArray(raw.steps) || raw.steps.length < 1 || raw.steps.length > 8) {
    return { valid: false, error: "Plan version or bounded step count is invalid." };
  }
  if (raw.objective !== undefined && (typeof raw.objective !== "string" || !raw.objective.trim() || raw.objective.length > 500)) {
    return { valid: false, error: "Plan objective must be a concise, non-empty string." };
  }
  if (raw.userConstraints !== undefined && (!Array.isArray(raw.userConstraints) || raw.userConstraints.length > 20 ||
      raw.userConstraints.some(item => typeof item !== "string" || !item.trim() || item.length > 300))) {
    return { valid: false, error: "Plan constraints must be a bounded list of explicit user constraints." };
  }
  const ids = new Set<string>();
  for (const item of raw.steps) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return { valid: false, error: "Plan step must be an object." };
    const step = item as Record<string, unknown>;
    if (typeof step.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(step.id) || ids.has(step.id)) return { valid: false, error: "Plan step IDs must be unique and valid." };
    ids.add(step.id);
  }
  const steps = raw.steps as Record<string, unknown>[];
  const byId = new Map(steps.map(step => [step.id as string, step]));
  const ordered: Array<WorkflowPlanStep & { capability: AssistantCapability }> = [];
  const pending = new Set(ids);
  while (pending.size) {
    const ready = steps.filter(step => pending.has(step.id as string) && Array.isArray(step.dependsOn) &&
      step.dependsOn.every(dep => typeof dep === "string" && !pending.has(dep)));
    if (!ready.length) return { valid: false, error: "Plan dependencies are missing, invalid, or cyclic." };
    for (const rawStep of ready) {
      if (Object.keys(rawStep).some(key => !["id", "capabilityId", "input", "dependsOn"].includes(key)) ||
          typeof rawStep.capabilityId !== "string" || !rawStep.input || typeof rawStep.input !== "object" || Array.isArray(rawStep.input)) {
        return { valid: false, error: `Step ${String(rawStep.id)} has an invalid shape.` };
      }
      const capability = capabilities.find(candidate => candidate.id === rawStep.capabilityId);
      if (!capability) return { valid: false, error: `Step ${rawStep.id} requests an unavailable capability.` };
      const input = rawStep.input as Record<string, unknown>;
      const checkedInput = { ...input };
      for (const [key, value] of Object.entries(input)) {
        if (value && typeof value === "object") {
          if (!Object.hasOwn(value, "$result")) continue;
          const ref = reference(value);
          if (!ref) return { valid: false, error: `Step ${rawStep.id} contains an invalid result reference.` };
          if (!(rawStep.dependsOn as unknown[]).includes(ref.$result.stepId) || !byId.has(ref.$result.stepId)) {
            return { valid: false, error: `Step ${rawStep.id} must declare its referenced result dependency.` };
          }
          const sourceStep = byId.get(ref.$result.stepId)!;
          const sourceCapability = capabilities.find(candidate => candidate.id === sourceStep.capabilityId);
          const sourceSchema = sourceCapability && outputSchemaFor(sourceCapability, ref.$result.path);
          if (!sourceSchema) return { valid: false, error: `Step ${rawStep.id} references a result path not declared by ${ref.$result.stepId}.` };
          const targetSchema = schemaFor(capability, key);
          if (sourceSchema.type && targetSchema?.type && sourceSchema.type !== targetSchema.type) {
            return { valid: false, error: `Step ${rawStep.id} result reference has an incompatible type for ${key}.` };
          }
          checkedInput[key] = placeholder(schemaFor(capability, key));
        }
      }
      const hasDeferredMusicTrack = capability.id === "audio.music.control" && input.channel === "music" &&
        input.action === "select" && Boolean(reference(input.trackName));
      const validation = validateCapabilityInput(capability, checkedInput, { allowDeferredMusicTrack: hasDeferredMusicTrack });
      if (!validation.valid) return { valid: false, error: `Step ${rawStep.id}: ${validation.error}` };
      if (!authorize(capability, input)) return { valid: false, error: `Step ${rawStep.id} is not authorized in this context.` };
      ordered.push({ id: rawStep.id as string, capabilityId: rawStep.capabilityId, input, dependsOn: rawStep.dependsOn as string[], capability });
      pending.delete(rawStep.id as string);
    }
  }
  const constraints = raw.constraints as Record<string, unknown> | undefined;
  if (!constraints || constraints.validateAllBeforeExecution !== true || constraints.maxSteps !== 8) {
    return { valid: false, error: "Plan constraints must require whole-plan validation and the eight-step bound." };
  }
  return { valid: true, plan: { version: 1,
    ...(typeof raw.objective === "string" && { objective: raw.objective.trim() }),
    ...(Array.isArray(raw.userConstraints) && { userConstraints: raw.userConstraints as string[] }),
    constraints: { maxSteps: 8, validateAllBeforeExecution: true }, steps: ordered } };
}

function readPath(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined, value);
}

function resolveReferences(input: Record<string, unknown>, results: Map<string, unknown>) {
  const output = { ...input };
  for (const [key, value] of Object.entries(output)) {
    const ref = reference(value);
    if (!ref) continue;
    const result = results.get(ref.$result.stepId);
    const taskMatch = /^tasks\.(\d+)\.(?:id|title)$/.exec(ref.$result.path);
    if (taskMatch && result && typeof result === "object" && !Array.isArray(result)) {
      const record = result as Record<string, unknown>;
      if (Array.isArray(record.tasks) && (record.tasks.length !== 1 || record.hasMore === true)) {
        throw new Error("Ambiguous task search result; ask the user to choose which task before changing anything.");
      }
    }
    const resolved = readPath(result, ref.$result.path);
    if (resolved === undefined || resolved === null) throw new Error(`Result reference ${ref.$result.stepId}.${ref.$result.path} is unavailable.`);
    output[key] = resolved;
  }
  return output;
}

/** Execute only a fully validated plan. Unknown device outcomes stop the plan and are never replayed. */
export async function executeValidatedWorkflowPlan(input: {
  plan: ValidatedWorkflowPlan;
  execute: (step: WorkflowPlanStep & { capability: AssistantCapability }, args: Record<string, unknown>) => Promise<{
    ok: boolean; result: unknown; outcomeUnknown?: boolean; pause?: "WAITING_DEVICE" | "WAITING_APPROVAL";
  }>;
  signal?: AbortSignal;
  initialResults?: Record<string, unknown>;
  completedStepIds?: string[];
}) {
  const results = new Map<string, unknown>(Object.entries(input.initialResults ?? {}));
  const completedStepIds = new Set(input.completedStepIds ?? []);
  const outcomes: Array<{ stepId: string; capabilityId: string; status: "COMPLETED" | "FAILED" | "OUTCOME_UNKNOWN" | "CANCELLED" | "WAITING_DEVICE" | "WAITING_APPROVAL"; result?: unknown }> = [];
  for (const step of input.plan.steps) {
    if (completedStepIds.has(step.id)) {
      outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: "COMPLETED", result: results.get(step.id) });
      continue;
    }
    if (input.signal?.aborted) { outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: "CANCELLED" }); break; }
    try {
      const args = resolveReferences(step.input, results);
      const valid = validateCapabilityInput(step.capability, args);
      if (!valid.valid) throw new Error(valid.error);
      const outcome = await input.execute(step, args);
      if (outcome.outcomeUnknown) { outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: "OUTCOME_UNKNOWN", result: outcome.result }); break; }
      if (!outcome.ok) { outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: "FAILED", result: outcome.result }); break; }
      results.set(step.id, outcome.result);
      if (outcome.pause) { outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: outcome.pause, result: outcome.result }); break; }
      outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: "COMPLETED", result: outcome.result });
    } catch (error) {
      outcomes.push({ stepId: step.id, capabilityId: step.capabilityId, status: "FAILED", result: { error: error instanceof Error ? error.message : "Plan step failed." } }); break;
    }
  }
  return { status: outcomes.some(item => item.status === "OUTCOME_UNKNOWN") ? "OUTCOME_UNKNOWN" :
    outcomes.some(item => item.status === "FAILED") ? "FAILED" : outcomes.some(item => item.status === "CANCELLED") ? "CANCELLED" :
      outcomes.some(item => item.status === "WAITING_DEVICE") ? "WAITING_DEVICE" :
        outcomes.some(item => item.status === "WAITING_APPROVAL") ? "WAITING_APPROVAL" : "COMPLETED", outcomes } as const;
}
