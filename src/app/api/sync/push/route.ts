import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import {
  completeTaskForUser,
  createTaskForUser,
  deleteTaskForUser,
  uncompleteTaskForUser,
  updateTaskForUser,
  VersionConflictError,
  type CreateTaskInput,
  type UpdateTaskInput,
} from "@/lib/services/taskService";

interface PushMutation {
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

    // Idempotency check
    const existingReceipt = await prisma.syncMutation.findUnique({
      where: { userId_clientMutationId: { userId, clientMutationId: mut.clientMutationId } },
    });
    if (existingReceipt) {
      results.push({
        clientMutationId: mut.clientMutationId,
        status: "DUPLICATE",
        data: existingReceipt.responseJson,
      });
      continue;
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
          throw new Error(`Unsupported operation: ${mut.operation}`);
      }

      await prisma.syncMutation.create({
        data: {
          userId,
          clientMutationId: mut.clientMutationId,
          operation: mut.operation,
          entityType: mut.entityType ?? "TASK",
          entityId: mut.entityId ?? null,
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
        await prisma.syncMutation.create({
          data: {
            userId,
            clientMutationId: mut.clientMutationId,
            operation: mut.operation,
            entityType: mut.entityType ?? "TASK",
            entityId: mut.entityId ?? null,
            status: "CONFLICT",
            responseJson: JSON.parse(JSON.stringify({ serverTask: err.serverTask })),
          },
        });
        results.push({
          clientMutationId: mut.clientMutationId,
          status: "CONFLICT",
          data: { serverTask: err.serverTask },
          error: err.message,
        });
      } else {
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
