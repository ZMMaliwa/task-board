import { useCallback, useEffect, useRef, useState } from "react";
import type { ServerMessage, Snapshot, Task } from "../../shared.ts";
import { ApiError, api } from "./api.ts";

export function useBoard(boardId: string) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [online, setOnline] = useState(1);
  const [connected, setConnected] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latest = useRef<Snapshot | null>(null);
  const waiting = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const receive = useCallback((board: Snapshot) => {
    if (latest.current && board.version < latest.current.version) return;
    latest.current = board;
    // While our own changes are on their way, keep showing them rather than flicking back.
    if (waiting.current === 0) setTasks(board.tasks);
  }, []);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;

    async function connect() {
      try {
        const board = await api.getBoard(boardId);
        if (stopped) return;
        receive(board);
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 404) return setMissing(true);
        return retry();
      }
      socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/boards/${boardId}/live`);
      socket.onopen = () => {
        attempts = 0;
        setConnected(true);
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data) as ServerMessage;
        if (message.type === "presence") setOnline(message.online);
        else receive(message.board);
      };
      socket.onclose = () => {
        if (!stopped) retry();
      };
    }
    function retry() {
      setConnected(false);
      timer = setTimeout(connect, Math.min(1000 * 2 ** attempts++, 15_000));
    }

    function stop() {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
    }
    // Browsers keep a left page alive for the Back button, connection included, so it would still count as a person here.
    function resume(event: PageTransitionEvent) {
      if (!event.persisted) return;
      stopped = false;
      void connect();
    }

    void connect();
    addEventListener("pagehide", stop);
    addEventListener("pageshow", resume);
    return () => {
      removeEventListener("pagehide", stop);
      removeEventListener("pageshow", resume);
      stop();
    };
  }, [boardId, receive]);

  /** Shows a change at once, sends changes in order, and goes back to the server's copy if one fails. */
  const change = useCallback(
    (send: () => Promise<Snapshot>, preview?: (tasks: Task[]) => Task[]): Promise<boolean> => {
      waiting.current++;
      if (preview) setTasks((now) => now && preview(now));
      const result = queue.current.then(async () => {
        try {
          receive(await send());
          setError(null);
          return true;
        } catch (e) {
          setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
          return false;
        } finally {
          waiting.current--;
          if (waiting.current === 0 && latest.current) setTasks(latest.current.tasks);
        }
      });
      queue.current = result;
      return result;
    },
    [receive],
  );

  return { tasks, online, connected, missing, error, clearError: () => setError(null), change };
}
