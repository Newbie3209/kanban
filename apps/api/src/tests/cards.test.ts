import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { pool } from "../db/pool.js";
import { addCard, createBoard, registerUser, resetDb, type Call } from "./helpers.js";

let app: FastifyInstance;
let alice: Awaited<ReturnType<typeof registerUser>>;
let boardId: string;
let todo: string;
let doing: string;

beforeAll(async () => {
  app = buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(async () => {
  await resetDb();
  alice = await registerUser(app, "alice@example.com", "Alice");
  const board = await createBoard(alice.call);
  boardId = board.boardId;
  todo = board.columns[0]!.id;
  doing = board.columns[1]!.id;
});

async function cardsIn(call: Call, columnId: string) {
  const full = (await call("GET", `/boards/${boardId}`)).json();
  return (full.cards as { id: string; title: string; columnId: string; position: number }[])
    .filter((c) => c.columnId === columnId)
    .sort((a, b) => a.position - b.position);
}

describe("cards", () => {
  it("appends new cards at the end with positions 1, 2, 3", async () => {
    await addCard(alice.call, todo, "A");
    await addCard(alice.call, todo, "B");
    await addCard(alice.call, todo, "C");
    const cards = await cardsIn(alice.call, todo);
    expect(cards.map((c) => c.title)).toEqual(["A", "B", "C"]);
    expect(cards.map((c) => c.position)).toEqual([1, 2, 3]);
  });

  it("starts at version 1 and bumps the version on every change", async () => {
    const card = await addCard(alice.call, todo, "A");
    expect(card.version).toBe(1);

    const res = await alice.call("PATCH", `/cards/${card.id}`, { title: "A2" });
    expect(res.statusCode).toBe(200);
    expect(res.json().card.title).toBe("A2");
    expect(res.json().card.version).toBe(2);
  });

  it("moves a card to the position it is given", async () => {
    await addCard(alice.call, todo, "A");
    await addCard(alice.call, todo, "B");
    const c = await addCard(alice.call, todo, "C");

    await alice.call("PATCH", `/cards/${c.id}`, { position: 1.5 });
    const cards = await cardsIn(alice.call, todo);
    expect(cards.map((x) => x.title)).toEqual(["A", "C", "B"]);
  });

  it("moves a card to the end of another column when no position is given", async () => {
    const a = await addCard(alice.call, todo, "A");
    const b = await addCard(alice.call, todo, "B");

    await alice.call("PATCH", `/cards/${a.id}`, { columnId: doing });
    await alice.call("PATCH", `/cards/${b.id}`, { columnId: doing });

    const cards = await cardsIn(alice.call, doing);
    expect(cards.map((x) => x.title)).toEqual(["A", "B"]);
    expect(cards.map((x) => x.position)).toEqual([1, 2]);
  });

  it("refuses to move a card to a column on another board", async () => {
    const bob = await registerUser(app, "bob@example.com");
    const bobBoard = await createBoard(bob.call);
    const card = await addCard(alice.call, todo, "A");

    const res = await alice.call("PATCH", `/cards/${card.id}`, { columnId: bobBoard.columns[0]!.id });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_column");
  });

  it("rebalances the column when two cards get too close", async () => {
    await addCard(alice.call, todo, "A");
    const b = await addCard(alice.call, todo, "B");

    const res = await alice.call("PATCH", `/cards/${b.id}`, { position: 1.0000001 });
    expect(res.json().rebalanced).toBe(true);

    const cards = await cardsIn(alice.call, todo);
    expect(cards.map((x) => x.title)).toEqual(["A", "B"]);
    expect(cards.map((x) => x.position)).toEqual([1, 2]);
  });

  it("does not rebalance when the gaps are healthy", async () => {
    await addCard(alice.call, todo, "A");
    const b = await addCard(alice.call, todo, "B");
    const res = await alice.call("PATCH", `/cards/${b.id}`, { position: 1.5 });
    expect(res.json().rebalanced).toBe(false);
  });

  it("rejects an empty update and an empty title with 400", async () => {
    const card = await addCard(alice.call, todo, "A");
    expect((await alice.call("PATCH", `/cards/${card.id}`, {})).statusCode).toBe(400);
    expect((await alice.call("POST", `/columns/${todo}/cards`, { title: "" })).statusCode).toBe(400);
  });

  it("deletes a card", async () => {
    const card = await addCard(alice.call, todo, "A");
    expect((await alice.call("DELETE", `/cards/${card.id}`)).statusCode).toBe(204);
    expect((await alice.call("PATCH", `/cards/${card.id}`, { title: "ghost" })).statusCode).toBe(404);
  });
});