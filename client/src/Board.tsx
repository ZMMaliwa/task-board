import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, closestCenter, closestCorners,
  pointerWithin, useDroppable, useSensor, useSensors,
} from "@dnd-kit/core";
import type { Announcements, CollisionDetection, DragEndEvent, DragOverEvent, UniqueIdentifier } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState } from "react";
import { STATUSES } from "../../shared.ts";
import type { Status, Task } from "../../shared.ts";
import { Message } from "./App.tsx";
import { api } from "./api.ts";
import { TaskDialog } from "./TaskDialog.tsx";
import { COLUMN_NAMES, changedFields, dueLabel, matches, moveTask, nudge, placeOf, progress } from "./tasks.ts";
import { useBoard } from "./useBoard.ts";

type Editing = { task: Task } | { status: Status } | null;

export function Board({ boardId, onStartOver }: { boardId: string; onStartOver: () => void }) {
  const { tasks: saved, online, connected, missing, error, clearError, change } = useBoard(boardId);
  const [dragged, setDragged] = useState<{ id: string; tasks: Task[] } | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);
  const [moved, setMoved] = useState("");
  const refocus = useRef<string | null>(null);

  // A card that changes column is drawn again, so its handle needs the focus back.
  useEffect(() => {
    if (!refocus.current) return;
    document.getElementById(`grip-${refocus.current}`)?.focus();
    refocus.current = null;
  }, [saved]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  if (missing) {
    return (
      <Message title="This board is gone" text="Boards are deleted after two weeks without changes, or when the demo server restarts.">
        <button className="button primary" onClick={onStartOver}>Start a new board</button>
      </Message>
    );
  }
  if (!saved) return <Message title="Opening your board…" text="The demo server sleeps when nobody's using it, so this can take a minute." />;

  const tasks = dragged?.tasks ?? saved;
  const stats = progress(tasks);
  const active = dragged && tasks.find((t) => t.id === dragged.id);

  const target = (over: UniqueIdentifier): { status: Status; index: number } | null =>
    STATUSES.includes(over as Status)
      ? { status: over as Status, index: tasks.filter((t) => t.status === over && t.id !== dragged?.id).length }
      : placeOf(tasks, String(over));

  /** Drops go to the column under the pointer, next to its nearest card. */
  const underPointer: CollisionDetection = (args) => {
    const column = pointerWithin(args).find((hit) => STATUSES.includes(hit.id as Status));
    if (!column) return closestCorners(args);
    const cards = args.droppableContainers.filter(({ id }) => tasks.some((t) => t.id === id && t.status === column.id));
    return cards.length ? closestCenter({ ...args, droppableContainers: cards }) : [column];
  };

  function onDragOver({ over }: DragOverEvent) {
    const to = over && target(over.id);
    if (!to || !dragged || !active || to.status === active.status) return;
    setDragged({ ...dragged, tasks: moveTask(tasks, dragged.id, to.status, to.index) });
  }

  function onDragEnd({ over }: DragEndEvent) {
    const to = over && target(over.id);
    setDragged(null);
    if (!to || !dragged) return;
    const from = placeOf(saved!, dragged.id);
    if (from && from.status === to.status && from.index === to.index) return;
    void change(
      () => api.moveTask(boardId, dragged.id, to.status, to.index),
      (now) => moveTask(now, dragged.id, to.status, to.index),
    );
  }

  function onArrow(task: Task, key: string) {
    const to = nudge(tasks, task.id, key);
    if (!to) return;
    refocus.current = task.id;
    setMoved(`${task.title}: ${COLUMN_NAMES[to.status]}, position ${to.index + 1}`);
    void change(
      () => api.moveTask(boardId, task.id, to.status, to.index),
      (now) => moveTask(now, task.id, to.status, to.index),
    );
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      prompt("Copy this link to share the board:", location.href);
    }
  }

  const title = (id: UniqueIdentifier) => tasks.find((t) => t.id === id)?.title ?? "task";
  const where = (id: UniqueIdentifier) => {
    const to = target(id);
    return to ? `${COLUMN_NAMES[to.status]}, position ${to.index + 1}` : "no column";
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${title(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${title(active.id)} is over ${where(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `Dropped ${title(active.id)} in ${where(over.id)}.` : `Put ${title(active.id)} back.`),
    onDragCancel: ({ active }) => `Put ${title(active.id)} back.`,
  };

  return (
    <div className="page">
      <header className="top">
        <h1>Task Board</h1>
        <p className={connected ? "live" : "live off"} role="status">
          {connected ? (online === 1 ? "Only you here" : `${online} people here`) : "Reconnecting…"}
        </p>
        <input
          type="search" className="search" placeholder="Find by word, person or priority" aria-label="Find tasks"
          value={search} onChange={(e) => setSearch(e.target.value)}
        />
        <button className="button" onClick={() => void share()}>{copied ? "Link copied" : "Share board"}</button>
        <button className="button primary" onClick={() => setEditing({ status: "backlog" })}>Add task</button>
      </header>

      <section className="progress" aria-label="Progress">
        <p><strong>{stats.percentDone}%</strong> done</p>
        <div className="bar" aria-hidden="true">
          {STATUSES.toReversed().map((s) => <span key={s} className={s} style={{ flexGrow: stats.counts[s] }} />)}
        </div>
        <p className={stats.late ? "late" : ""}>{stats.late ? `${stats.late} late` : "Nothing late"}</p>
      </section>

      {error && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button className="button" onClick={clearError}>Dismiss</button>
        </div>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={underPointer}
        accessibility={{ announcements }}
        onDragStart={({ active }) => setDragged({ id: String(active.id), tasks: saved })}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragged(null)}
      >
        <main className="columns">
          {STATUSES.map((status) => (
            <Column
              key={status} status={status} search={search}
              tasks={tasks.filter((t) => t.status === status)}
              onOpen={(task) => setEditing({ task })}
              onAdd={() => setEditing({ status })}
              onArrow={onArrow}
            />
          ))}
        </main>
        <DragOverlay>{active && <article className="card lifted"><CardBody task={active} /></article>}</DragOverlay>
      </DndContext>

      <p className="hidden" role="status">{moved}</p>

      {editing && (
        <TaskDialog
          task={"task" in editing ? editing.task : null}
          status={"task" in editing ? editing.task.status : editing.status}
          onClose={() => setEditing(null)}
          onSave={(values) => {
            if (!("task" in editing)) return change(() => api.addTask(boardId, values));
            const patch = changedFields(editing.task, values);
            if (Object.keys(patch).length === 0) return Promise.resolve(true);
            return change(() => api.updateTask(boardId, editing.task.id, patch));
          }}
          onDelete={(id) =>
            void change(() => api.deleteTask(boardId, id), (now) => now.filter((t) => t.id !== id))
          }
        />
      )}
    </div>
  );
}

function Column({ status, tasks, search, onOpen, onAdd, onArrow }: {
  status: Status; tasks: Task[]; search: string;
  onOpen: (task: Task) => void; onAdd: () => void; onArrow: (task: Task, key: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section className={`column ${status}`} aria-labelledby={`${status}-name`}>
      <header>
        <h2 id={`${status}-name`}>{COLUMN_NAMES[status]}</h2>
        <span className="count">{tasks.length}</span>
        <button className="add" aria-label={`Add a task to ${COLUMN_NAMES[status]}`} onClick={onAdd}>+</button>
      </header>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className={isOver ? "over" : ""}>
          {tasks.map((task) => (
            <Card
              key={task.id} task={task} dim={!matches(task, search)}
              onOpen={() => onOpen(task)} onArrow={(key) => onArrow(task, key)}
            />
          ))}
          {tasks.length === 0 && <li className="empty">Drop a task here</li>}
        </ul>
      </SortableContext>
    </section>
  );
}

function Card({ task, dim, onOpen, onArrow }: {
  task: Task; dim: boolean; onOpen: () => void; onArrow: (key: string) => void;
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <li
      ref={setNodeRef}
      className={`card${dim ? " dim" : ""}${isDragging ? " gap" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      onMouseDown={listeners?.onMouseDown as React.MouseEventHandler}
      onTouchStart={listeners?.onTouchStart as React.TouchEventHandler}
    >
      <button className="open" onClick={onOpen}><CardBody task={task} /></button>
      <button
        id={`grip-${task.id}`} className="grip" title="Drag, or use the arrow keys"
        aria-label={`Move ${task.title} with the arrow keys`}
        onKeyDown={(e) => {
          if (!e.key.startsWith("Arrow")) return;
          e.preventDefault();
          onArrow(e.key);
        }}
      >
        <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true">
          {[3, 8, 13].flatMap((y) => [2, 8].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" fill="currentColor" />))}
        </svg>
      </button>
    </li>
  );
}

function CardBody({ task }: { task: Task }) {
  const due = task.due && task.status !== "done" ? dueLabel(task.due) : null;
  return (
    <>
      <span className="title">{task.title}</span>
      <span className="meta">
        {task.priority === "high" && <span className="high">High priority</span>}
        {due && <span className={due.late ? "late" : ""}>{due.text}</span>}
        {task.assignee && <span>{task.assignee}</span>}
      </span>
    </>
  );
}
