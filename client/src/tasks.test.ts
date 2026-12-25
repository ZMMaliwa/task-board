import { expect, test } from "vitest";
import type { Status, Task } from "../../shared.ts";
import { changedFields, dueLabel, matches, moveTask, nudge, placeOf, progress, today } from "./tasks.ts";

const task = (id: string, status: Status, extra: Partial<Task> = {}): Task => ({
  id, status, title: id, description: "", assignee: "", priority: "medium", due: null, ...extra,
});
const tasks = [task("a", "backlog"), task("b", "backlog"), task("c", "backlog"), task("d", "doing")];
const ids = (list: Task[], status: Status) => list.filter((t) => t.status === status).map((t) => t.id).join("");

test("moves within and between columns, and reports the same place back", () => {
  const down = moveTask(tasks, "a", "backlog", 2);
  expect(ids(down, "backlog")).toBe("bca");
  expect(placeOf(down, "a")).toEqual({ status: "backlog", index: 2 });
  const across = moveTask(tasks, "b", "doing", 0);
  expect([ids(across, "backlog"), ids(across, "doing")]).toEqual(["ac", "bd"]);
  expect(moveTask(tasks, "gone", "done", 0)).toBe(tasks);
});

test("search needs every word, in any field", () => {
  const t = task("x", "doing", { title: "Connect card payments", assignee: "Aisha" });
  expect(matches(t, "aisha CARD")).toBe(true);
  expect(matches(t, "aisha photo")).toBe(false);
  expect(matches(t, "  ")).toBe(true);
});

test("due dates read naturally", () => {
  const label = (due: string) => dueLabel(due, "2027-03-01");
  expect(label("2027-02-28")).toEqual({ text: "1 day late", late: true });
  expect(label("2027-02-20").text).toBe("9 days late");
  expect(label("2027-03-01").text).toBe("Due today");
  expect(label("2027-03-02").text).toBe("Due tomorrow");
  expect(label("2027-03-15")).toEqual({ text: "Due 15 Mar", late: false });
  expect(label("2027-03-05").text).toBe("Due 5 Mar");
  expect(today(new Date(2027, 0, 5, 23, 30))).toBe("2027-01-05");
});

test("progress ignores the due date of finished tasks", () => {
  const list = [task("a", "done", { due: "2027-01-01" }), task("b", "doing", { due: "2027-01-01" }), task("c", "review")];
  expect(progress(list, "2027-02-01")).toMatchObject({ total: 3, percentDone: 33, late: 1 });
  expect(progress([]).percentDone).toBe(0);
});

test("an edit sends only the changed fields", () => {
  const { id, ...before } = task("a", "doing", { due: "2027-01-01" });
  expect(changedFields({ id, ...before }, { ...before, due: null })).toEqual({ due: null });
  expect(changedFields({ id, ...before }, before)).toEqual({});
});

test("arrow keys move a task one step and stop at the edges", () => {
  expect(nudge(tasks, "a", "ArrowDown")).toEqual({ status: "backlog", index: 1 });
  expect(nudge(tasks, "c", "ArrowRight")).toEqual({ status: "doing", index: 1 });
  expect(nudge(tasks, "d", "ArrowRight")).toEqual({ status: "review", index: 0 });
  expect(nudge(tasks, "a", "ArrowUp")).toBeNull();
  expect(nudge(tasks, "a", "ArrowLeft")).toBeNull();
  expect(nudge(tasks, "c", "ArrowDown")).toBeNull();
});
