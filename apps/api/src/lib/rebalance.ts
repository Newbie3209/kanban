import type { PoolClient } from "pg";
import { needsRebalance } from "@kanban/shared";

/**
 * If any two neighbouring cards in the column are closer than the threshold,
 * renumber the whole column 1, 2, 3, ... Returns true when it rebalanced.
 * Call this inside the same transaction as the move.
 */
export async function rebalanceIfNeeded(client: PoolClient, columnId: string): Promise<boolean> {
  const { rows } = await client.query<{ min_gap: number | null }>(
    `SELECT min(gap) AS min_gap FROM (
       SELECT position - lag(position) OVER (ORDER BY position) AS gap
         FROM cards WHERE column_id = $1
     ) t`,
    [columnId]
  );
  const gap = rows[0]?.min_gap;
  if (gap === null || gap === undefined || !needsRebalance(gap)) return false;

  await client.query(
    `UPDATE cards c SET position = o.rn
       FROM (SELECT id, (row_number() OVER (ORDER BY position, id))::double precision AS rn
               FROM cards WHERE column_id = $1) o
      WHERE c.id = o.id`,
    [columnId]
  );
  return true;
}