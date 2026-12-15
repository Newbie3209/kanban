import type { FastifyInstance } from "fastify";
import { createColumnSchema, updateColumnSchema } from "@kanban/shared";
import { pool } from "../db/pool.js";
import { checkBoardRole, invalidInput, notFound, parseId } from "../auth/access.js";

const COLUMN_RETURNING = `id, board_id AS "boardId", title, position`;

export async function columnRoutes(app: FastifyInstance) {
  app.post("/boards/:id/columns", async (req, reply) => {
    const boardId = parseId(req.params);
    if (!boardId) return notFound(reply);
    const parsed = createColumnSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(reply, parsed.error.issues);
    if (!(await checkBoardRole(req, reply, boardId, "editor"))) return;

    const { rows } = await pool.query(
      `INSERT INTO columns (board_id, title, position)
       VALUES ($1, $2, COALESCE((SELECT max(position) FROM columns WHERE board_id = $1), 0) + 1)
       RETURNING ${COLUMN_RETURNING}`,
      [boardId, parsed.data.title]
    );
    return reply.code(201).send({ column: rows[0] });
  });

  app.patch("/columns/:id", async (req, reply) => {
    const id = parseId(req.params);
    if (!id) return notFound(reply);
    const parsed = updateColumnSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(reply, parsed.error.issues);

    const found = await pool.query<{ board_id: string }>(
      "SELECT board_id FROM columns WHERE id = $1", [id]);
    if (!found.rows[0]) return notFound(reply);
    if (!(await checkBoardRole(req, reply, found.rows[0].board_id, "editor"))) return;

    const { rows } = await pool.query(
      `UPDATE columns SET title = COALESCE($2, title), position = COALESCE($3, position)
        WHERE id = $1 RETURNING ${COLUMN_RETURNING}`,
      [id, parsed.data.title ?? null, parsed.data.position ?? null]
    );
    return { column: rows[0] };
  });
}