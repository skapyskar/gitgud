import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { deleteTaskForUser } from "@/lib/services/taskService";

export async function DELETE(request: Request) {
  try {
    const { user, error } = await requireUser();
    if (error) return error;

    const body = await request.json();
    const { taskId } = body;
    if (!taskId) {
      return NextResponse.json({ error: "Task ID required" }, { status: 400 });
    }

    const res = await deleteTaskForUser(user.id, taskId);
    if (!res.deleted) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Delete task error:", err);
    return NextResponse.json({ error: "Failed to delete task" }, { status: 500 });
  }
}
