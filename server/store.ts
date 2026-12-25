import { randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { MAX_TASKS } from "../shared.ts";
import type { Snapshot, Status, Task, TaskPatch } from "../shared.ts";
import { sampleTasks } from "./sample.ts";

export class NotFound extends Error {}
export class BoardFull extends Error {}

const DAY = 24 * 60 * 60 * 1000;

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS boards (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL DEFAULT 1,
        touched INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        assignee TEXT NOT NULL,
        priority TEXT NOT NULL,
        due TEXT,
        status TEXT NOT NULL,
        position INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS tasks_by_board ON tasks(board_id, status, position);
    `);
  }

  close() {
    this.db.close();
  }

  /** The id is the only key to a board, so it has to be unguessable. */
  createBoard(): Snapshot {
    const id = randomBytes(12).toString("base64url");
    return this.transaction(() => {
      this.db.prepare("INSERT INTO boards (id, touched) VALUES (?, ?)").run(id, Date.now());
      for (const task of sampleTasks()) this.insert(id, { ...task, id: randomUUID() });
      return this.snapshot(id);
    });
  }

  snapshot(boardId: string): Snapshot {
    const board = this.db.prepare("SELECT version FROM boards WHERE id = ?").get(boardId);
    if (!board) throw new NotFound("This board doesn't exist or has expired.");
    const tasks = this.db
      .prepare(
        `SELECT id, title, description, assignee, priority, due, status
         FROM tasks WHERE board_id = ? ORDER BY status, position`,
      )
      .all(boardId) as unknown as Task[];
    return { id: boardId, version: board.version as number, tasks: tasks.map((t) => ({ ...t })) };
  }

  addTask(boardId: string, task: Omit<Task, "id">): Snapshot {
    return this.change(boardId, (tasks) => {
      if (tasks.length >= MAX_TASKS) throw new BoardFull(`A board holds up to ${MAX_TASKS} tasks.`);
      this.insert(boardId, { ...task, id: randomUUID() });
    });
  }

  updateTask(boardId: string, taskId: string, patch: TaskPatch): Snapshot {
    return this.change(boardId, (tasks) => {
      const before = find(tasks, taskId);
      const next = { ...before, ...patch };
      this.db
        .prepare("UPDATE tasks SET title = ?, description = ?, assignee = ?, priority = ?, due = ? WHERE id = ?")
        .run(next.title, next.description, next.assignee, next.priority, next.due, taskId);
      if (next.status !== before.status) this.place(tasks, before, next.status, Infinity);
    });
  }

  moveTask(boardId: string, taskId: string, status: Status, index: number): Snapshot {
    return this.change(boardId, (tasks) => this.place(tasks, find(tasks, taskId), status, index));
  }

  deleteTask(boardId: string, taskId: string): Snapshot {
    return this.change(boardId, (tasks) => {
      find(tasks, taskId);
      this.db.prepare("DELETE FROM tasks WHERE id = ?").run(taskId);
    });
  }

  /** Deletes boards nobody has changed for a while. */
  deleteStale(days: number): number {
    const cutoff = Date.now() - days * DAY;
    return Number(this.db.prepare("DELETE FROM boards WHERE touched < ?").run(cutoff).changes);
  }

  private change(boardId: string, apply: (tasks: Task[]) => void): Snapshot {
    return this.transaction(() => {
      apply(this.snapshot(boardId).tasks);
      this.db.prepare("UPDATE boards SET version = version + 1, touched = ? WHERE id = ?").run(Date.now(), boardId);
      return this.snapshot(boardId);
    });
  }

  private insert(boardId: string, t: Task) {
    this.db
      .prepare(
        `INSERT INTO tasks (id, board_id, title, description, assignee, priority, due, status, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?,
           (SELECT COALESCE(MAX(position), -1) + 1 FROM tasks WHERE board_id = ? AND status = ?))`,
      )
      .run(t.id, boardId, t.title, t.description, t.assignee, t.priority, t.due, t.status, boardId, t.status);
  }

  /** Puts a task at `index` in a column and renumbers that column. Gaps left behind are harmless. */
  private place(tasks: Task[], task: Task, status: Status, index: number) {
    const ids = tasks.filter((t) => t.status === status && t.id !== task.id).map((t) => t.id);
    ids.splice(Math.min(index, ids.length), 0, task.id);
    const update = this.db.prepare("UPDATE tasks SET status = ?, position = ? WHERE id = ?");
    ids.forEach((id, position) => update.run(status, position, id));
  }

  private transaction<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function find(tasks: Task[], id: string): Task {
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new NotFound("That task was already deleted.");
  return task;
}
