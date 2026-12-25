import { resolve } from "node:path";
import { createApp } from "./app.ts";
import { Store } from "./store.ts";

const store = new Store(process.env.DATABASE_PATH ?? "board.db");
const { server, wss } = createApp({
  store,
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  staticDir: resolve(import.meta.dirname, "../dist"),
});

const sweep = () => {
  const removed = store.deleteStale(14);
  if (removed) console.log(`Removed ${removed} unused boards`);
};
sweep();
setInterval(sweep, 6 * 60 * 60 * 1000).unref();

const port = Number(process.env.PORT ?? 4100);
server.listen(port, () => console.log(`Task board on http://localhost:${port}`));

process.on("SIGTERM", () => {
  for (const ws of wss.clients) ws.close(1001);
  server.close(() => {
    store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
});
