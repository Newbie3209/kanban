import { uuidSchema, type Role } from "@kanban/shared";
import { pool } from "../db/pool.js";

const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

export type BoardAccess = "ok" | "not_found" | "forbidden";

// Non-members get "not_found" so we don't reveal which boards exist.
export async function authorizeBoard(
  userId: string,
  boardId: string,
  min: Role
): Promise<BoardAccess> {
  if (!uuidSchema.safeParse(boardId).success) return "not_found";
  const { rows } = await pool.query<{ role: Role }>(
    "SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2",
    [boardId, userId]
  );
  const role = rows[0]?.role;
  if (!role) return "not_found";
  return RANK[role] >= RANK[min] ? "ok" : "forbidden";
}
