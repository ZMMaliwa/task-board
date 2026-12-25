import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import type { ErrorRequestHandler, Request } from "express";
import { rateLimit } from "express-rate-limit";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import { createSchema, moveSchema, updateSchema } from "../shared.ts";
import type { ServerMessage, Snapshot } from "../shared.ts";
import { BoardFull, NotFound, Store } from "./store.ts";

interface Options {
  store: Store;
  /** How many proxies in front of the app to trust for the visitor's address. */
  trustProxy?: number;
  boardsPerHour?: number;
  changesPerMinute?: number;
  staticDir?: string;
}

const MAX_SOCKETS_PER_BOARD = 30;

export function createApp({ store, trustProxy = 0, boardsPerHour = 30, changesPerMinute = 240, staticDir }: Options) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxy);
  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
      "X-Content-Type-Options": "nosniff",
      // The board's address is what grants access, so it must not leak to other sites.
      "Referrer-Policy": "no-referrer",
    });
    next();
  });
  app.use(express.json({ limit: "16kb" }));

  const limit = (windowMs: number, max: number) =>
    rateLimit({
      windowMs,
      limit: max,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Too many requests. Wait a moment and try again." },
    });
  const changes = limit(60_000, changesPerMinute);

  const rooms = new Map<string, Set<WebSocket>>();
  const send = (boardId: string, message: ServerMessage) => {
    const data = JSON.stringify(message);
    for (const socket of rooms.get(boardId) ?? []) if (socket.readyState === WebSocket.OPEN) socket.send(data);
  };
  const publish = (board: Snapshot) => {
    send(board.id, { type: "snapshot", board });
    return board;
  };

  app.get("/healthz", (_req, res) => void res.json({ ok: true }));

  app.post("/api/boards", limit(3_600_000, boardsPerHour), (_req, res) => void res.status(201).json(store.createBoard()));
  app.get("/api/boards/:board", (req, res) => void res.json(store.snapshot(req.params.board)));

  app.post("/api/boards/:board/tasks", changes, (req: Request<{ board: string }>, res) => {
    res.status(201).json(publish(store.addTask(req.params.board, createSchema.parse(req.body))));
  });
  app.patch("/api/boards/:board/tasks/:task", changes, (req: Request<{ board: string; task: string }>, res) => {
    res.json(publish(store.updateTask(req.params.board, req.params.task, updateSchema.parse(req.body))));
  });
  app.post("/api/boards/:board/tasks/:task/move", changes, (req: Request<{ board: string; task: string }>, res) => {
    const { status, index } = moveSchema.parse(req.body);
    res.json(publish(store.moveTask(req.params.board, req.params.task, status, index)));
  });
  app.delete("/api/boards/:board/tasks/:task", changes, (req: Request<{ board: string; task: string }>, res) => {
    res.json(publish(store.deleteTask(req.params.board, req.params.task)));
  });
  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found." }));

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false }));
    app.get("/{*path}", (_req, res) => res.sendFile(resolve(staticDir, "index.html")));
  }

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof NotFound) return void res.status(404).json({ error: error.message });
    if (error instanceof BoardFull) return void res.status(409).json({ error: error.message });
    if (error instanceof z.ZodError) return void res.status(400).json({ error: error.issues[0]?.message ?? "Invalid request." });
    if (error?.status >= 400 && error.status < 500) return void res.status(error.status).json({ error: "Invalid request." });
    console.error(error);
    res.status(500).json({ error: "Something went wrong. Try again." });
  };
  app.use(onError);

  // Sockets only send updates out. Every change comes in over HTTP, so there is one place that validates and limits.
  const server = createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  server.on("upgrade", (req, socket, head) => {
    const boardId = /^\/api\/boards\/([\w-]+)\/live$/.exec(req.url ?? "")?.[1];
    const room = boardId ? rooms.get(boardId) : undefined;
    if (!boardId || !sameOrigin(req) || !exists(boardId) || (room?.size ?? 0) >= MAX_SOCKETS_PER_BOARD) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => join(boardId, ws));
  });

  function exists(boardId: string) {
    try {
      store.snapshot(boardId);
      return true;
    } catch {
      return false;
    }
  }

  const alive = new WeakSet<WebSocket>();

  function join(boardId: string, ws: WebSocket) {
    const room = rooms.get(boardId) ?? new Set();
    rooms.set(boardId, room.add(ws));
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      room.delete(ws);
      if (room.size === 0) rooms.delete(boardId);
      else send(boardId, { type: "presence", online: room.size });
    });
    ws.send(JSON.stringify({ type: "snapshot", board: store.snapshot(boardId) } satisfies ServerMessage));
    send(boardId, { type: "presence", online: room.size });
  }

  // Drops connections that vanished without closing, such as a laptop going to sleep.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) ws.terminate();
      alive.delete(ws);
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }
  }, 30_000);
  heartbeat.unref();
  server.on("close", () => clearInterval(heartbeat));

  return { server, wss };
}

/** Browsers always send Origin on a socket request; refuse pages on other sites. */
function sameOrigin(req: IncomingMessage) {
  const { origin, host } = req.headers;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
