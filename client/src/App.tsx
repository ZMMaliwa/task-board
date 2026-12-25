import { useEffect, useState } from "react";
import { ApiError, api } from "./api.ts";
import { Board } from "./Board.tsx";

const LAST_BOARD = "task-board:last";
const boardInUrl = () => /^\/b\/([\w-]+)$/.exec(location.pathname)?.[1] ?? null;

// Shared so React's double effect run in development can't create two boards.
let creating: Promise<string> | null = null;

export function App() {
  const [boardId, setBoardId] = useState(boardInUrl);
  const [error, setError] = useState<string | null>(null);

  function open(id: string) {
    history.replaceState(null, "", `/b/${id}`);
    setBoardId(id);
  }

  async function create() {
    setError(null);
    creating ??= api.createBoard().then((board) => board.id);
    try {
      open(await creating);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create a board.");
    } finally {
      creating = null;
    }
  }

  useEffect(() => {
    if (boardId) return localStorage.setItem(LAST_BOARD, boardId);
    const last = localStorage.getItem(LAST_BOARD);
    if (!last) return void create();
    // A remembered board may have expired. Any other problem is for the board page to handle.
    api.getBoard(last).then(
      () => open(last),
      (e) => (e instanceof ApiError && e.status === 404 ? startOver() : open(last)),
    );
  }, [boardId]);

  function startOver() {
    localStorage.removeItem(LAST_BOARD);
    void create();
  }

  if (error) {
    return (
      <Message title="Couldn't open a board" text={error}>
        <button className="button primary" onClick={() => void create()}>Try again</button>
      </Message>
    );
  }
  if (!boardId) return <Message title="Setting up your board…" />;
  return <Board key={boardId} boardId={boardId} onStartOver={startOver} />;
}

export function Message({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  return (
    <main className="message">
      <h1>{title}</h1>
      {text && <p>{text}</p>}
      {children}
    </main>
  );
}
