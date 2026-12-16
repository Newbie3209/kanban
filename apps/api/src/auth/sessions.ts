import { createHash, randomBytes } from "node:crypto";
import { pool } from "../db/pool.js";

const SESSION_DAYS = 7;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export type AuthUser = { id: string; email: string; name: string };

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await pool.query(
    "INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)",
    [sha256(token), userId, expiresAt]
  );
  return { token, expiresAt };
}

export async function getSessionUser(token: string): Promise<AuthUser | null> {
  const { rows } = await pool.query<AuthUser>(
    `SELECT u.id, u.email, u.name
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [sha256(token)]
  );
  return rows[0] ?? null;
}

export async function deleteSession(token: string) {
  await pool.query("DELETE FROM sessions WHERE id = $1", [sha256(token)]);
}


/** Stable, non-secret key for a session token (used to find its open sockets). */
export const sessionKey = (token: string) => sha256(token);