import type { NewTask, Snapshot, Status, TaskPatch } from "../../shared.ts";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call(method: string, path: string, body?: unknown): Promise<Snapshot> {
  let res: Response;
  try {
    res = await fetch(`/api/boards${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new ApiError(data?.error ?? "The server didn't respond. Try again.", res.status);
  return data;
}

export const api = {
  createBoard: () => call("POST", ""),
  getBoard: (board: string) => call("GET", `/${board}`),
  addTask: (board: string, task: NewTask) => call("POST", `/${board}/tasks`, task),
  updateTask: (board: string, id: string, patch: TaskPatch) => call("PATCH", `/${board}/tasks/${id}`, patch),
  moveTask: (board: string, id: string, status: Status, index: number) =>
    call("POST", `/${board}/tasks/${id}/move`, { status, index }),
  deleteTask: (board: string, id: string) => call("DELETE", `/${board}/tasks/${id}`),
};
