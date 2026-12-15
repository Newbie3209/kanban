import type { FastifyReply, FastifyRequest } from "fastify";
import { getSessionUser, type AuthUser } from "./sessions.js";

export const SESSION_COOKIE = "sid";

declare module "fastify" {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[SESSION_COOKIE];
  const user = token ? await getSessionUser(token) : null;
  if (!user) return reply.code(401).send({ error: "unauthenticated" });
  req.user = user;
}