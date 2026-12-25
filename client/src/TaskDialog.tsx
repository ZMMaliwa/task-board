import { useEffect, useRef, useState } from "react";
import { PRIORITIES, STATUSES } from "../../shared.ts";
import type { Priority, Status, Task } from "../../shared.ts";
import { COLUMN_NAMES } from "./tasks.ts";

type Values = Omit<Task, "id">;

interface Props {
  task: Task | null;
  status: Status;
  onClose: () => void;
  onSave: (values: Values) => Promise<boolean>;
  onDelete: (id: string) => void;
}

export function TaskDialog({ task, status, onClose, onSave, onDelete }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    setSaving(true);
    setFailed(false);
    const ok = await onSave({
      title: text("title"),
      description: text("description"),
      assignee: text("assignee"),
      priority: text("priority") as Priority,
      due: text("due") || null,
      status: text("status") as Status,
    });
    setSaving(false);
    if (ok) onClose();
    else setFailed(true);
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="dialog-title">
      <form onSubmit={(e) => void submit(e)}>
        <h2 id="dialog-title">{task ? "Edit task" : "Add a task"}</h2>
        <label>Title<input name="title" required maxLength={120} pattern=".*\S.*" defaultValue={task?.title} autoFocus /></label>
        <label>Notes<textarea name="description" rows={4} maxLength={2000} defaultValue={task?.description} /></label>
        <div className="pair">
          <label>Who's doing it<input name="assignee" maxLength={40} defaultValue={task?.assignee} /></label>
          <label>Due<input name="due" type="date" defaultValue={task?.due ?? ""} /></label>
        </div>
        <div className="pair">
          <label>Column
            <select name="status" defaultValue={status}>
              {STATUSES.map((s) => <option key={s} value={s}>{COLUMN_NAMES[s]}</option>)}
            </select>
          </label>
          <label>Priority
            <select name="priority" defaultValue={task?.priority ?? "medium"}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p[0]!.toUpperCase() + p.slice(1)}</option>)}
            </select>
          </label>
        </div>
        {failed && <p className="late" role="alert">That didn't save. Check your connection and try again.</p>}
        <footer>
          {task && (
            <button
              type="button" className="button danger"
              onClick={() => {
                if (!confirming) return setConfirming(true);
                onDelete(task.id);
                onClose();
              }}
            >
              {confirming ? "Yes, delete it" : "Delete"}
            </button>
          )}
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="button primary" disabled={saving}>{saving ? "Saving…" : task ? "Save changes" : "Add task"}</button>
        </footer>
      </form>
    </dialog>
  );
}
