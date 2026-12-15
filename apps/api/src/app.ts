import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { pool } from "./db/pool.js";
import { requireAuth } from "./auth/guard.js";
import { authRoutes } from "./routes/auth.js";
import { boardRoutes } from "./routes/boards.js";
import { columnRoutes } from "./routes/columns.js";
import { cardRoutes } from "./routes/cards.js";

export function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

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

  // Everything registered in here requires a logged-in user.
  app.register(async (protectedScope) => {
    protectedScope.addHook("preHandler", requireAuth);
    protectedScope.register(boardRoutes);
    protectedScope.register(columnRoutes);
    protectedScope.register(cardRoutes);
  });

  return app;
}