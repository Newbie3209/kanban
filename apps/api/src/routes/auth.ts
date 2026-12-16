import type { FastifyInstance, FastifyReply } from "fastify";
import { hash, verify } from "@node-rs/argon2";
import { loginSchema, registerSchema } from "@kanban/shared";
import { pool } from "../db/pool.js";
import { createSession, deleteSession } from "../auth/sessions.js";
import { requireAuth, SESSION_COOKIE } from "../auth/guard.js";
import { closeSessionConnections } from "../ws/connections.js";

function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function authRoutes(app: FastifyInstance) {
  app.post("/register", async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
    }
    const { email, name, password } = parsed.data;
    const passwordHash = await hash(password);

    try {
      const { rows } = await pool.query<{ id: string }>(
        "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id",
        [email, name, passwordHash]
      );
      const user = { id: rows[0]!.id, email, name };
      const { token, expiresAt } = await createSession(user.id);
      setSessionCookie(reply, token, expiresAt);
      return reply.code(201).send({ user });
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        return reply.code(409).send({ error: "email_taken" });
      }
      throw err;
    }
  });

  app.post("/login", async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
    }
    const { email, password } = parsed.data;

    const { rows } = await pool.query<{
      id: string; email: string; name: string; password_hash: string;
    }>("SELECT id, email, name, password_hash FROM users WHERE email = $1", [email]);
    const row = rows[0];

    // Same error for "no such user" and "wrong password".
    const ok = row ? await verify(row.password_hash, password) : false;
    if (!row || !ok) return reply.code(401).send({ error: "invalid_credentials" });

    const { token, expiresAt } = await createSession(row.id);
    setSessionCookie(reply, token, expiresAt);
    return { user: { id: row.id, email: row.email, name: row.name } };
  });

  app.post("/logout", async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) {
      await deleteSession(token);
      closeSessionConnections(token); // open sockets of this session close right away
    }
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.code(204).send();
  });

  app.get("/me", { preHandler: requireAuth }, async (req) => ({ user: req.user }));
}