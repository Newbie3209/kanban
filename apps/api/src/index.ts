import { buildApp } from "./app.js";
import { attachWebSocket } from "./ws/server.js";

const app = buildApp();
attachWebSocket(app.server, app.log);
const port = Number(process.env.PORT ?? 4000);

app.listen({ port, host: "0.0.0.0" }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});