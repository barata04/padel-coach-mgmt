import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);

const server = serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(JSON.stringify({ level: "info", msg: "api listening", port: info.port }));
});

function shutdown(signal: string) {
  console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  server.close((err) => {
    if (err) {
      console.error(JSON.stringify({ level: "error", msg: "shutdown failed", err: String(err) }));
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
