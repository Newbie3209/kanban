import type { FastifyInstance } from "fastify";
import { createBoardSchema } from "@kanban/shared";
import { pool, withTransaction } from "../db/pool.js";
import { checkBoardRole, invalidInput, notFound, parseId } from "../auth/access.js";

export async function boardRoutes(app: FastifyInstance) {
  app.post("/boards", async (req, reply) => {
    const parsed = createBoardSchema.safeParse(req.body);
    if (!parsed.success) return invalidInput(reply, parsed.error.issues);

    const board = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO boards (name, owner_id) VALUES ($1, $2)
         RETURNING id, name, created_at AS "createdAt"`,
        [parsed.data.name, req.user!.id]
      );
      const created = rows[0];
      await client.query(
        "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'owner')",
        [created.id, req.user!.id]
      );
      await client.query(
        `INSERT INTO columns (board_id, title, position)
         VALUES ($1, 'To Do', 1), ($1, 'Doing', 2), ($1, 'Done', 3)`,
        [created.id]
      );
      return created;
    });
    return reply.code(201).send({ board });
  });

  app.get("/boards", async (req) => {
    const { rows } = await pool.query(
      `SELECT b.id, b.name, b.created_at AS "createdAt", bm.role
         FROM boards b JOIN board_members bm ON bm.board_id = b.id
        WHERE bm.user_id = $1
        ORDER BY b.created_at DESC`,
      [req.user!.id]
    );
    return { boards: rows };
  });

  app.get("/boards/:id", async (req, reply) => {
    const id = parseId(req.params);
    if (!id) return notFound(reply);
    if (!(await checkBoardRole(req, reply, id, "viewer"))) return;

    const [board, members, columns, cards] = await Promise.all([
      pool.query(
        `SELECT id, name, owner_id AS "ownerId", created_at AS "createdAt"
           FROM boards WHERE id = $1`, [id]),
      pool.query(
        `SELECT u.id, u.name, u.email, bm.role
           FROM board_members bm JOIN users u ON u.id = bm.user_id
          WHERE bm.board_id = $1`, [id]),
      pool.query(
        `SELECT id, board_id AS "boardId", title, position
           FROM columns WHERE board_id = $1 ORDER BY position`, [id]),
      pool.query(
        `SELECT c.id, c.column_id AS "columnId", c.title, c.description,
                c.position, c.version, c.updated_at AS "updatedAt"
           FROM cards c JOIN columns col ON col.id = c.column_id
          WHERE col.board_id = $1
          ORDER BY c.position`, [id]),
    ]);

    return {
      board: board.rows[0],
      members: members.rows,
      columns: columns.rows,
      cards: cards.rows,
    };
  });
}