import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import { WebSocket } from "ws";
import { MAX_TASKS } from "../shared.ts";
import type { ServerMessage, Snapshot } from "../shared.ts";
import { createApp } from "./app.ts";
import { Store } from "./store.ts";

let store: Store;
let app: ReturnType<typeof createApp>;
let base: string;

async function start(options = {}) {
  store = new Store(":memory:");
  app = createApp({ store, ...options });
  await new Promise<void>((done) => app.server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
}

beforeEach(() => start());
afterEach(async () => {
  for (const ws of app.wss.clients) ws.terminate();
  await new Promise((done) => app.server.close(done));
  store.close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const newBoard = async () => (await call("POST", "/api/boards")).body as Snapshot;
const column = (b: Snapshot, status: string) => b.tasks.filter((t) => t.status === status).map((t) => t.title);

/** Collects messages and lets a test wait for the first one that matches. */
function listen(boardId: string, headers = {}) {
  const ws = new WebSocket(`${base.replace("http", "ws")}/api/boards/${boardId}/live`, { headers });
  const seen: ServerMessage[] = [];
  ws.on("message", (data) => seen.push(JSON.parse(String(data))));
  const until = (match: (m: ServerMessage) => boolean) =>
    expect.poll(() => seen.some(match), { timeout: 2000 }).toBe(true);
  return { ws, until };
}

test("a new board starts with sample tasks and an unguessable id", async () => {
  const [a, b] = [await newBoard(), await newBoard()];
  expect(a.tasks.length).toBeGreaterThan(5);
  expect(a.id).toMatch(/^[\w-]{16}$/);
  expect(a.id).not.toBe(b.id);
});

test("adds, edits and deletes a task", async () => {
  const board = await newBoard();
  const added = await call("POST", `/api/boards/${board.id}/tasks`, { title: "  Order boxes  " });
  expect(added.status).toBe(201);
  const task = added.body.tasks.find((t: { title: string }) => t.title === "Order boxes");
  expect(task).toMatchObject({ status: "backlog", priority: "medium", due: null });

  const edited = await call("PATCH", `/api/boards/${board.id}/tasks/${task.id}`, { due: "2027-02-28", status: "done" });
  expect(column(edited.body, "done").at(-1)).toBe("Order boxes");
  expect(edited.body.version).toBe(board.version + 2);

  const deleted = await call("DELETE", `/api/boards/${board.id}/tasks/${task.id}`);
  expect(deleted.body.tasks).toHaveLength(board.tasks.length);
  expect((await call("DELETE", `/api/boards/${board.id}/tasks/${task.id}`)).status).toBe(404);
});

test("moves a task to an exact place, within and between columns", async () => {
  const board = await newBoard();
  const [first, second, third] = board.tasks.filter((t) => t.status === "backlog");
  const move = (id: string, status: string, index: number) =>
    call("POST", `/api/boards/${board.id}/tasks/${id}/move`, { status, index });

  const down = await move(first!.id, "backlog", 2);
  expect(column(down.body, "backlog")).toEqual([second!.title, third!.title, first!.title]);

  const doing = column(board, "doing");
  const across = await move(first!.id, "doing", 1);
  expect(column(across.body, "doing")).toEqual([doing[0], first!.title, doing[1]]);
  expect(column(across.body, "backlog")).toEqual([second!.title, third!.title]);

  const past = await move(first!.id, "done", MAX_TASKS);
  expect(column(past.body, "done").at(-1)).toBe(first!.title);
});

test("one board can't touch another's tasks", async () => {
  const [mine, theirs] = [await newBoard(), await newBoard()];
  const target = theirs.tasks[0]!.id;
  expect((await call("PATCH", `/api/boards/${mine.id}/tasks/${target}`, { title: "Mine now" })).status).toBe(404);
  expect((await call("DELETE", `/api/boards/${mine.id}/tasks/${target}`)).status).toBe(404);
  expect((await call("GET", `/api/boards/${theirs.id}`)).body).toEqual(theirs);
});

test.each([
  ["empty title", { title: "   " }],
  ["long title", { title: "x".repeat(121) }],
  ["unknown status", { title: "a", status: "someday" }],
  ["impossible date", { title: "a", due: "2027-02-30" }],
  ["unknown field", { title: "a", id: "chosen" }],
])("refuses a task with %s", async (_name, body) => {
  const board = await newBoard();
  expect((await call("POST", `/api/boards/${board.id}/tasks`, body)).status).toBe(400);
  expect((await call("GET", `/api/boards/${board.id}`)).body.version).toBe(board.version);
});

test("a full board refuses more tasks", async () => {
  const board = store.createBoard();
  const task = { title: "x", description: "", assignee: "", priority: "low", due: null, status: "backlog" } as const;
  for (let i = board.tasks.length; i < MAX_TASKS; i++) store.addTask(board.id, task);
  expect((await call("POST", `/api/boards/${board.id}/tasks`, { title: "One more" })).status).toBe(409);
});

test("everyone on a board sees changes and who is online; other boards don't", async () => {
  const [board, other] = [await newBoard(), await newBoard()];
  const [ana, ben, eve] = [listen(board.id), listen(board.id), listen(other.id)];
  await ana.until((m) => m.type === "presence" && m.online === 2);
  await eve.until((m) => m.type === "snapshot");

  await call("POST", `/api/boards/${board.id}/tasks`, { title: "Shared" });
  const hasIt = (m: ServerMessage) => m.type === "snapshot" && m.board.tasks.some((t) => t.title === "Shared");
  await Promise.all([ana.until(hasIt), ben.until(hasIt)]);
  const next = await call("POST", `/api/boards/${other.id}/tasks`, { title: "Private" });
  await eve.until((m) => m.type === "snapshot" && m.board.version === next.body.version);
  await expect(eve.until(hasIt)).rejects.toThrow();

  ben.ws.close();
  await ana.until((m) => m.type === "presence" && m.online === 1);
});

test("refuses sockets for missing boards and from other sites", async () => {
  const board = await newBoard();
  const refused = (id: string, headers = {}) =>
    new Promise((done) => listen(id, headers).ws.on("error", (e) => done(e.message)));
  expect(await refused("nope")).toContain("404");
  expect(await refused(board.id, { Origin: "https://evil.example" })).toContain("404");
});

test("deletes only boards nobody has used", async () => {
  const board = store.createBoard();
  expect(store.deleteStale(14)).toBe(0);
  expect(store.deleteStale(-1)).toBe(1);
  expect((await call("GET", `/api/boards/${board.id}`)).status).toBe(404);
});

test("limits how many boards one visitor can create", async () => {
  await new Promise((done) => app.server.close(done));
  store.close();
  await start({ boardsPerHour: 2 });
  await newBoard();
  await newBoard();
  expect((await call("POST", "/api/boards")).status).toBe(429);
});
