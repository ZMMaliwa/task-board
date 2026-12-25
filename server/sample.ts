import type { Task } from "../shared.ts";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A small bakery opening its online shop, so a new board has something to move around. */
export function sampleTasks(): Omit<Task, "id">[] {
  const t = (
    status: Task["status"],
    title: string,
    assignee: string,
    priority: Task["priority"],
    due: string | null,
    description = "",
  ) => ({ status, title, assignee, priority, due, description });

  return [
    t("backlog", "Write the delivery and returns page", "Lindiwe", "medium", inDays(9)),
    t("backlog", "Ask three regulars to try the checkout", "Themba", "low", null, "Watch where they hesitate. Don't help unless they're stuck."),
    t("backlog", "Set up order confirmation emails", "Aisha", "high", inDays(6)),
    t("doing", "Photograph the sourdough range", "Themba", "medium", inDays(2), "Morning light by the front window. Include one sliced loaf."),
    t("doing", "Connect card payments", "Aisha", "high", inDays(-1), "Sandbox first, then switch the keys over."),
    t("review", "Product page layout on phones", "Lindiwe", "medium", inDays(1)),
    t("done", "Choose a domain name", "Lindiwe", "low", null),
    t("done", "List every product with prices", "Themba", "high", null),
  ];
}
