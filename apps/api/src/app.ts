import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { pool } from "./db/pool.js";
import { authRoutes } from "./routes/auth.js";

export function buildApp() {
  const app = Fastify({ logger: true });

  app.register(cookie);
  app.decorateRequest("user", null);

  app.get("/health", async (_req, reply) => {
    try {
      await pool.query("SELECT 1");
      return { status: "ok" };
    } catch {
      return reply.code(503).send({ status: "unavailable" });
    }
  });

  app.register(authRoutes, { prefix: "/auth" });
  return app;
}