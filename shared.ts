import { z } from "zod";

export const STATUSES = ["backlog", "doing", "review", "done"] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;
export const MAX_TASKS = 200;

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

const fields = {
  title: z.string().trim().min(1, "Give the task a title.").max(120),
  description: z.string().trim().max(2000),
  assignee: z.string().trim().max(40),
  priority: z.enum(PRIORITIES),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate, "That date doesn't exist.").nullable(),
  status: z.enum(STATUSES),
};

export const createSchema = z.strictObject({
  title: fields.title,
  description: fields.description.default(""),
  assignee: fields.assignee.default(""),
  priority: fields.priority.default("medium"),
  due: fields.due.default(null),
  status: fields.status.default("backlog"),
});

export const updateSchema = z
  .strictObject({
    title: fields.title,
    description: fields.description,
    assignee: fields.assignee,
    priority: fields.priority,
    due: fields.due,
    status: fields.status,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change.");

export const moveSchema = z.strictObject({
  status: fields.status,
  index: z.int().min(0).max(MAX_TASKS),
});

export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type NewTask = z.input<typeof createSchema>;
export type TaskPatch = z.infer<typeof updateSchema>;

export interface Task {
  id: string;
  title: string;
  description: string;
  assignee: string;
  priority: Priority;
  due: string | null;
  status: Status;
}

/** The whole board. `version` goes up on every change, so a client can drop late messages. */
export interface Snapshot {
  id: string;
  version: number;
  tasks: Task[];
}

export type ServerMessage =
  | { type: "snapshot"; board: Snapshot }
  | { type: "presence"; online: number };
