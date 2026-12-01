import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import {
  completeTaskForUser,
  createTaskForUser,
  deleteTaskForUser,
  TaskDomainError,
  TaskNotFoundError,
  uncompleteTaskForUser,
  updateTaskForUser,
  VersionConflictError,
  type CreateTaskInput,
  type UpdateTaskInput,
} from "@/lib/services/taskService";

export interface PushMutation {
  clientMutationId: string;
  operation: "CREATE_TASK" | "UPDATE_TASK" | "DELETE_TASK" | "COMPLETE_TASK" | "UNCOMPLETE_TASK";
  entityType: "TASK";
  entityId?: string;
  payload: Record<string, unknown>;
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.error) return auth.error;
  const userId = auth.user.id;

  const body = (await req.json().catch(() => null)) as { mutations?: PushMutation[] } | null;
  if (!body || !Array.isArray(body.mutations)) {
    return NextResponse.json({ error: "Invalid mutations payload" }, { status: 400 });
  }

  const results: Array<{
    clientMutationId: string;
    status: "APPLIED" | "DUPLICATE" | "CONFLICT" | "REJECTED";
    data?: unknown;
    error?: string;
  }> = [];

  for (const mut of body.mutations) {
    if (!mut.clientMutationId || !mut.operation) {
      results.push({
        clientMutationId: mut.clientMutationId ?? "unknown",
        status: "REJECTED",
        error: "Missing clientMutationId or operation",
      });
      continue;
    }

    // Atomically claim the mutation ID before executing domain logic so simultaneous
    // identical requests cannot both execute the mutation.
    let claimedId: string | null = null;
    try {
      const claim = await prisma.syncMutation.create({
        data: {
          userId,
          clientMutationId: mut.clientMutationId,
          operation: mut.operation,
          entityType: mut.entityType ?? "TASK",
          entityId: mut.entityId ?? null,
          status: "IN_PROGRESS",
        },
      });
      claimedId = claim.id;
    } catch (e: unknown) {
      const code = typeof e === "object" && e !== null && "code" in e ? (e as { code?: string }).code : undefined;
      if (code === "P2002") {
        const existingReceipt = await prisma.syncMutation.findUnique({
          where: { userId_clientMutationId: { userId, clientMutationId: mut.clientMutationId } },
        });
        results.push({
          clientMutationId: mut.clientMutationId,
          status: "DUPLICATE",
          data: existingReceipt?.responseJson ?? null,
        });
        continue;
      }
      throw e;
    }

    try {
      let data: unknown = null;
      switch (mut.operation) {
        case "CREATE_TASK": {
          data = await createTaskForUser(userId, mut.payload as unknown as CreateTaskInput);
          break;
        }
        case "UPDATE_TASK": {
          data = await updateTaskForUser(userId, mut.payload as unknown as UpdateTaskInput);
          break;
        }
        case "DELETE_TASK": {
          const taskId = (mut.entityId ?? mut.payload.taskId) as string;
          data = await deleteTaskForUser(userId, taskId);
          break;
        }
        case "COMPLETE_TASK": {
          const taskId = (mut.entityId ?? mut.payload.taskId) as string;
          data = await completeTaskForUser(userId, taskId, {
            durationMet: mut.payload.durationMet as boolean | undefined,
            count: mut.payload.count as number | undefined,
          });
          break;
        }
        case "UNCOMPLETE_TASK": {
          const taskId = (mut.entityId ?? mut.payload.taskId) as string;
          data = await uncompleteTaskForUser(
            userId,
            taskId,
            (mut.payload.count as number | undefined) ?? 1
          );
          break;
        }
        default:
          throw new TaskDomainError(`Unsupported operation: ${mut.operation}`, 400);
      }

      await prisma.syncMutation.update({
        where: { id: claimedId },
        data: {
          status: "APPLIED",
          responseJson: JSON.parse(JSON.stringify(data ?? {})),
        },
      });

      results.push({
        clientMutationId: mut.clientMutationId,
        status: "APPLIED",
        data,
      });
    } catch (err) {
      if (err instanceof VersionConflictError) {
        const conflictData = JSON.parse(JSON.stringify({ serverTask: err.serverTask }));
        await prisma.syncMutation.update({
          where: { id: claimedId },
          data: {
            status: "CONFLICT",
            responseJson: conflictData,
          },
        });
        results.push({
          clientMutationId: mut.clientMutationId,
          status: "CONFLICT",
          data: { serverTask: err.serverTask },
          error: err.message,
        });
      } else {
        // Release claim on transient/validation rejection so a corrected retry can proceed,
        // or if ALREADY_COMPLETED / TaskNotFoundError, record as REJECTED.
        const isDomainRejection = err instanceof TaskDomainError || err instanceof TaskNotFoundError;
        if (isDomainRejection) {
          await prisma.syncMutation.update({
            where: { id: claimedId },
            data: { status: "REJECTED", responseJson: { error: err.message } },
          });
        } else {
          await prisma.syncMutation.delete({ where: { id: claimedId } }).catch(() => {});
        }
        const message = err instanceof Error ? err.message : "Unknown sync error";
        results.push({
          clientMutationId: mut.clientMutationId,
          status: "REJECTED",
          error: message,
        });
      }
    }
  }

  return NextResponse.json({
    success: true,
    serverTime: new Date().toISOString(),
    results,
  });
}
