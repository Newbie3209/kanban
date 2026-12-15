import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { pool } from "../db/pool.js";
import { addCard, client, createBoard, registerUser, resetDb } from "./helpers.js";

let app: FastifyInstance;

beforeAll(async () => {
  app = buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(resetDb);

async function addMember(boardId: string, userId: string, role: string) {
  await pool.query(
    `INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)
     ON CONFLICT (board_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
    [boardId, userId, role]
  );
}

describe("boards and roles", () => {
  it("requires login", async () => {
    expect((await client(app)("GET", "/boards")).statusCode).toBe(401);
  });

  it("creates a board with three default columns and makes the creator owner", async () => {
    const alice = await registerUser(app, "alice@example.com", "Alice");
    const { boardId, columns } = await createBoard(alice.call);

    expect(columns.map((c) => c.title)).toEqual(["To Do", "Doing", "Done"]);
    expect(columns.map((c) => c.position)).toEqual([1, 2, 3]);

    const full = (await alice.call("GET", `/boards/${boardId}`)).json();
    expect(full.members).toHaveLength(1);
    expect(full.members[0].role).toBe("owner");
  });

  it("lists only the boards I belong to", async () => {
    const alice = await registerUser(app, "alice@example.com");
    const bob = await registerUser(app, "bob@example.com");
    await createBoard(alice.call);
    await createBoard(bob.call);

    const res = await alice.call("GET", "/boards");
    expect(res.json().boards).toHaveLength(1);
  });

  it("hides a board from non-members with 404", async () => {
    const alice = await registerUser(app, "alice@example.com");
    const bob = await registerUser(app, "bob@example.com");
    const { boardId, columns } = await createBoard(alice.call);
    const card = await addCard(alice.call, columns[0]!.id, "Secret");

    expect((await bob.call("GET", `/boards/${boardId}`)).statusCode).toBe(404);
    expect((await bob.call("PATCH", `/cards/${card.id}`, { title: "hacked" })).statusCode).toBe(404);
    expect((await bob.call("DELETE", `/cards/${card.id}`)).statusCode).toBe(404);
  });

  it("lets a viewer read but not write", async () => {
    const alice = await registerUser(app, "alice@example.com");
    const bob = await registerUser(app, "bob@example.com");
    const { boardId, columns } = await createBoard(alice.call);
    const card = await addCard(alice.call, columns[0]!.id, "Task");
    await addMember(boardId, bob.id, "viewer");

    expect((await bob.call("GET", `/boards/${boardId}`)).statusCode).toBe(200);
    expect((await bob.call("POST", `/boards/${boardId}/columns`, { title: "Nope" })).statusCode).toBe(403);
    expect((await bob.call("POST", `/columns/${columns[0]!.id}/cards`, { title: "Nope" })).statusCode).toBe(403);
    expect((await bob.call("PATCH", `/cards/${card.id}`, { title: "Nope" })).statusCode).toBe(403);
    expect((await bob.call("DELETE", `/cards/${card.id}`)).statusCode).toBe(403);
  });

  it("lets an editor write", async () => {
    const alice = await registerUser(app, "alice@example.com");
    const bob = await registerUser(app, "bob@example.com");
    const { boardId, columns } = await createBoard(alice.call);
    await addMember(boardId, bob.id, "editor");

    expect((await bob.call("POST", `/boards/${boardId}/columns`, { title: "Review" })).statusCode).toBe(201);
    expect((await bob.call("POST", `/columns/${columns[0]!.id}/cards`, { title: "Mine" })).statusCode).toBe(201);
  });

  it("returns 404 for a malformed id", async () => {
    const alice = await registerUser(app, "alice@example.com");
    expect((await alice.call("GET", "/boards/not-a-uuid")).statusCode).toBe(404);
  });
});