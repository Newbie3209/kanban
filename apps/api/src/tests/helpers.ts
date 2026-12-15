import type { FastifyInstance } from "fastify";
import { pool } from "../db/pool.js";

export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes("test")) {
    throw new Error("Refusing to reset a database that is not a test database");
  }
  // CASCADE also empties boards, columns, cards, board_members and sessions.
  await pool.query("TRUNCATE users CASCADE");
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

/** Returns a function that calls the API as the user with this session id (or anonymously). */
export function client(app: FastifyInstance, sid?: string) {
  return (method: Method, url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: sid ? { sid } : undefined });
}
export type Call = ReturnType<typeof client>;

export async function registerUser(app: FastifyInstance, email: string, name = "Test User") {
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { email, name, password: "password123" },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.body}`);
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const id = res.json().user.id as string;
  return { id, sid, call: client(app, sid) };
}

export async function createBoard(call: Call) {
  const created = await call("POST", "/boards", { name: "Test board" });
  const boardId = created.json().board.id as string;
  const full = (await call("GET", `/boards/${boardId}`)).json();
  return {
    boardId,
    columns: full.columns as { id: string; title: string; position: number }[],
  };
}

export async function addCard(call: Call, columnId: string, title: string) {
  const res = await call("POST", `/columns/${columnId}/cards`, { title });
  return res.json().card as {
    id: string; columnId: string; title: string; position: number; version: number;
  };
}