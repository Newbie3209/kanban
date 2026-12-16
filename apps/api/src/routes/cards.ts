import type { FastifyInstance } from "fastify";
import { createCardSchema, updateCardSchema, type CardData } from "@kanban/shared";
import { pool, withTransaction } from "../db/pool.js";
import { checkBoardRole, invalidInput, notFound, parseId } from "../auth/access.js";
import { rebalanceIfNeeded } from "../lib/rebalance.js";
import { broadcast } from "../ws/rooms.js";

const CARD_RETURNING =
  `id, column_id AS "columnId", title, description, position, version, updated_at AS "updatedAt"`;

export async function cardRoutes(app: FastifyInstance) {
  app.post("/columns/:id/cards", async (req, reply) => {
    const columnId = parseId(req.params);
    if (!columnId) return notFound(reply);
    const parsed = createCardSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(reply, parsed.error.issues);

    const col = await pool.query<{ board_id: string }>(
      "SELECT board_id FROM columns WHERE id = $1", [columnId]);
    if (!col.rows[0]) return notFound(reply);
    const boardId = col.rows[0].board_id;
    if (!(await checkBoardRole(req, reply, boardId, "editor"))) return;

    const { rows } = await pool.query(
      `INSERT INTO cards (column_id, title, description, position)
       VALUES ($1, $2, $3, COALESCE((SELECT max(position) FROM cards WHERE column_id = $1), 0) + 1)
       RETURNING ${CARD_RETURNING}`,
      [columnId, parsed.data.title, parsed.data.description ?? ""]
    );
    const card = rows[0] as CardData;
    broadcast(boardId, { type: "card.created", boardId, actorId: req.user!.id, card });
    return reply.code(201).send({ card });
  });

  app.patch("/cards/:id", async (req, reply) => {
    const id = parseId(req.params);
    if (!id) return notFound(reply);
    const parsed = updateCardSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(reply, parsed.error.issues);
    const data = parsed.data;

    const found = await pool.query<{ column_id: string; board_id: string }>(
      `SELECT c.column_id, col.board_id
         FROM cards c JOIN columns col ON col.id = c.column_id
        WHERE c.id = $1`, [id]);
    const card = found.rows[0];
    if (!card) return notFound(reply);
    if (!(await checkBoardRole(req, reply, card.board_id, "editor"))) return;

    const targetColumnId = data.columnId ?? card.column_id;
    if (targetColumnId !== card.column_id) {
      const target = await pool.query<{ board_id: string }>(
        "SELECT board_id FROM columns WHERE id = $1", [targetColumnId]);
      if (target.rows[0]?.board_id !== card.board_id) {
        return reply.code(400).send({ error: "invalid_column" });
      }
    }

    const result = await withTransaction(async (client) => {
      let position: number | null = data.position ?? null;
      if (position === null && targetColumnId !== card.column_id) {
        const end = await client.query<{ next: number }>(
          "SELECT COALESCE(max(position), 0) + 1 AS next FROM cards WHERE column_id = $1",
          [targetColumnId]);
        position = end.rows[0]!.next;
      }

      await client.query(
        `UPDATE cards
            SET title = COALESCE($2, title),
                description = COALESCE($3, description),
                column_id = $4,
                position = COALESCE($5, position),
                version = version + 1,
                updated_at = now()
          WHERE id = $1`,
        [id, data.title ?? null, data.description ?? null, targetColumnId, position]
      );

      const rebalanced = await rebalanceIfNeeded(client, targetColumnId);
      const updated = await client.query(
        `SELECT ${CARD_RETURNING} FROM cards WHERE id = $1`, [id]);
      return { card: updated.rows[0], rebalanced };
    });

    if (!result.card) return notFound(reply);

    // The transaction has committed; now tell everyone watching the board.
    const boardId = card.board_id;
    const actorId = req.user!.id;
    const updatedCard = result.card as CardData;
    const moved =
      (data.columnId !== undefined && data.columnId !== card.column_id) ||
      data.position !== undefined;
    // One UPDATE means one new version, so send one event carrying the full card.
    broadcast(
      boardId,
      moved
        ? { type: "card.moved", boardId, actorId, card: updatedCard, fromColumnId: card.column_id }
        : { type: "card.updated", boardId, actorId, card: updatedCard }
    );
    if (result.rebalanced) {
      broadcast(boardId, { type: "column.rebalanced", boardId, actorId, columnId: targetColumnId });
    }
    return result;
  });

  app.delete("/cards/:id", async (req, reply) => {
    const id = parseId(req.params);
    if (!id) return notFound(reply);

    const found = await pool.query<{ board_id: string; column_id: string }>(
      `SELECT col.board_id, c.column_id
         FROM cards c JOIN columns col ON col.id = c.column_id
        WHERE c.id = $1`, [id]);
    const row = found.rows[0];
    if (!row) return notFound(reply);
    if (!(await checkBoardRole(req, reply, row.board_id, "editor"))) return;

    await pool.query("DELETE FROM cards WHERE id = $1", [id]);
    broadcast(row.board_id, {
      type: "card.deleted",
      boardId: row.board_id,
      actorId: req.user!.id,
      cardId: id,
      columnId: row.column_id,
    });
    return reply.code(204).send();
  });
}