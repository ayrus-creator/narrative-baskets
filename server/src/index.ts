import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { liveDeps } from "./context.js";

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: createApp(liveDeps()).fetch, port }, (info) => {
  console.log(`basket engine listening on http://localhost:${info.port}`);
});
