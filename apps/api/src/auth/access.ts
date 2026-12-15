import type { FastifyReply, FastifyRequest } from "fastify";
import { uuidSchema, type Role } from "@kanban/shared";
import { authorizeBoard } from "./roles.js";

/** Returns the :id route param if it is a valid uuid, otherwise null. */
export function parseId(params: unknown): string | null {
  const parsed = uuidSchema.safeParse((params as { id?: unknown })?.id);
  return parsed.success ? parsed.data : null;
}

export const notFound = (reply: FastifyReply) =>
  reply.code(404).send({ error: "not_found" });

export const invalidInput = (reply: FastifyReply, issues: unknown) =>
  reply.code(400).send({ error: "invalid_input", issues });

/** Sends 404/403 and returns false if the user may not do this on the board. */
export async function checkBoardRole(
  req: FastifyRequest,
  reply: FastifyReply,
  boardId: string,
  min: Role
): Promise<boolean> {
  const access = await authorizeBoard(req.user!.id, boardId, min);
  if (access === "ok") return true;
  reply.code(access === "forbidden" ? 403 : 404).send({ error: access });
  return false;
}