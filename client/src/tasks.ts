import { STATUSES } from "../../shared.ts";
import type { Status, Task, TaskPatch } from "../../shared.ts";

export const COLUMN_NAMES: Record<Status, string> = {
  backlog: "Backlog",
  doing: "In progress",
  review: "Review",
  done: "Done",
};

/** Puts a task at `index` in a column, counting only the column's other tasks. */
export function moveTask(tasks: Task[], id: string, status: Status, index: number): Task[] {
  const task = tasks.find((t) => t.id === id);
  if (!task) return tasks;
  const rest = tasks.filter((t) => t.id !== id);
  const column = rest.filter((t) => t.status === status);
  column.splice(index, 0, { ...task, status });
  return [...rest.filter((t) => t.status !== status), ...column];
}

export function placeOf(tasks: Task[], id: string): { status: Status; index: number } | null {
  const task = tasks.find((t) => t.id === id);
  if (!task) return null;
  return { status: task.status, index: tasks.filter((t) => t.status === task.status).findIndex((t) => t.id === id) };
}

export function matches(task: Task, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${task.title} ${task.description} ${task.assignee} ${task.priority}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

/** Today in the visitor's own time zone, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function dueLabel(due: string, now = today()): { text: string; late: boolean } {
  const days = Math.round((Date.parse(due) - Date.parse(now)) / 86_400_000);
  if (days < -1) return { text: `${-days} days late`, late: true };
  if (days === -1) return { text: "1 day late", late: true };
  if (days === 0) return { text: "Due today", late: false };
  if (days === 1) return { text: "Due tomorrow", late: false };
  const date = new Date(`${due}T00:00:00Z`);
  return { text: `Due ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`, late: false };
}

export function progress(tasks: Task[], now = today()) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length])) as Record<Status, number>;
  return {
    counts,
    total: tasks.length,
    percentDone: tasks.length ? Math.round((counts.done / tasks.length) * 100) : 0,
    late: tasks.filter((t) => t.status !== "done" && t.due !== null && t.due < now).length,
  };
}

/** Only what was edited, so saving doesn't undo something another person changed meanwhile. */
export function changedFields(before: Task, after: Omit<Task, "id">): TaskPatch {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key as keyof Task] !== value));
}

/** Where an arrow key takes a task, or null if it's already at the edge. */
export function nudge(tasks: Task[], id: string, key: string): { status: Status; index: number } | null {
  const from = placeOf(tasks, id);
  if (!from) return null;
  const size = (status: Status) => tasks.filter((t) => t.status === status).length;
  if (key === "ArrowUp" || key === "ArrowDown") {
    const index = from.index + (key === "ArrowUp" ? -1 : 1);
    return index >= 0 && index < size(from.status) ? { status: from.status, index } : null;
  }
  const status = STATUSES[STATUSES.indexOf(from.status) + (key === "ArrowLeft" ? -1 : 1)];
  return status ? { status, index: Math.min(from.index, size(status)) } : null;
}
