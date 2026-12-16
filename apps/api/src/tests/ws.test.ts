import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { WS_CLOSE_UNAUTHENTICATED } from "@kanban/shared";
import { buildApp } from "../app.js";
import { pool } from "../db/pool.js";
import { attachWebSocket } from "../ws/server.js";
import { roomSize } from "../ws/rooms.js";
import { addCard, createBoard, registerUser, resetDb } from "./helpers.js";

let app: FastifyInstance;
let port: number;
let alice: Awaited<ReturnType<typeof registerUser>>;
let boardId: string;
let todo: string;
let doing: string;
const sockets: WebSocket[] = [];

beforeAll(async () => {
  app = buildApp({ logger: false });
  attachWebSocket(app.server, app.log, { heartbeatMs: 100 });
  await app.listen({ port: 0, host: "127.0.0.1" });
  port = (app.server.address() as AddressInfo).port;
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
afterEach(() => {
  for (const ws of sockets) ws.close();
  sockets.length = 0;
});

/** Opens an authenticated socket and returns next(), which resolves with the next message. */
async function open(sid: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: { cookie: `sid=${sid}` },
  });
  sockets.push(ws);
  const inbox: any[] = [];
  const waiters: ((m: any) => void)[] = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d.toString());
    const w = waiters.shift();
    if (w) w(m);
    else inbox.push(m);
  });
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  const next = () =>
    new Promise<any>((resolve, reject) => {
      const queued = inbox.shift();
      if (queued) return resolve(queued);
      const t = setTimeout(() => reject(new Error("timed out waiting for a message")), 3000);
      waiters.push((m) => {
        clearTimeout(t);
        resolve(m);
      });
    });
  return { ws, next };
}

async function joinBoard(sid: string) {
  const conn = await open(sid);
  conn.ws.send(JSON.stringify({ type: "join", boardId }));
  expect(await conn.next()).toMatchObject({ type: "joined", boardId });
  return conn;
}

describe("broadcast events", () => {
  it("sends card.created to a member who joined the board", async () => {
    const watcher = await joinBoard(alice.sid);
    await addCard(alice.call, todo, "A");
    expect(await watcher.next()).toMatchObject({
      type: "card.created",
      boardId,
      actorId: alice.id,
      card: { title: "A", columnId: todo, version: 1 },
    });
  });

  it("sends card.moved with the new version and the source column", async () => {
    const card = await addCard(alice.call, todo, "A");
    const watcher = await joinBoard(alice.sid);
    await alice.call("PATCH", `/cards/${card.id}`, { columnId: doing });
    expect(await watcher.next()).toMatchObject({
      type: "card.moved",
      fromColumnId: todo,
      card: { id: card.id, columnId: doing, version: 2 },
    });
  });

  it("sends card.updated when only the title changes", async () => {
    const card = await addCard(alice.call, todo, "A");
    const watcher = await joinBoard(alice.sid);
    await alice.call("PATCH", `/cards/${card.id}`, { title: "B" });
    expect(await watcher.next()).toMatchObject({
      type: "card.updated",
      card: { id: card.id, title: "B", version: 2 },
    });
  });

  it("sends card.deleted with the column it was in", async () => {
    const card = await addCard(alice.call, todo, "A");
    const watcher = await joinBoard(alice.sid);
    await alice.call("DELETE", `/cards/${card.id}`);
    expect(await watcher.next()).toMatchObject({
      type: "card.deleted",
      cardId: card.id,
      columnId: todo,
    });
  });

  it("sends column.created", async () => {
    const watcher = await joinBoard(alice.sid);
    await alice.call("POST", `/boards/${boardId}/columns`, { title: "Review" });
    expect(await watcher.next()).toMatchObject({
      type: "column.created",
      column: { title: "Review", boardId },
    });
  });

  it("does not put a non-member into the room", async () => {
    const bob = await registerUser(app, "bob@example.com", "Bob");
    const intruder = await open(bob.sid);
    intruder.ws.send(JSON.stringify({ type: "join", boardId }));
    expect(await intruder.next()).toMatchObject({ type: "error", code: "not_found" });
    expect(roomSize(boardId)).toBe(0);
  });

  it("removes a socket from the room when it closes", async () => {
    const watcher = await joinBoard(alice.sid);
    expect(roomSize(boardId)).toBe(1);
    const closed = new Promise((r) => watcher.ws.once("close", r));
    watcher.ws.close();
    await closed;
    await new Promise((r) => setTimeout(r, 50)); // let the server's close handler run
    expect(roomSize(boardId)).toBe(0);
  });
    it("answers an app-level ping with pong", async () => {
    const conn = await open(alice.sid);
    conn.ws.send(JSON.stringify({ type: "ping" }));
    expect(await conn.next()).toEqual({ type: "pong" });
  });

  
  describe("session re-check", () => {
    const closeCode = (ws: WebSocket) =>
      new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));

    it("closes with 4401 when its session logs out", async () => {
      const conn = await joinBoard(alice.sid);
      const closed = closeCode(conn.ws);
      await alice.call("POST", "/auth/logout");
      expect(await closed).toBe(WS_CLOSE_UNAUTHENTICATED);
    });

    it("leaves the user's other sessions connected", async () => {
      const login = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "alice@example.com", password: "password123" },
      });
      const otherSid = login.cookies.find((c) => c.name === "sid")!.value;
      const first = await joinBoard(alice.sid);
      const second = await joinBoard(otherSid);
      const closed = closeCode(first.ws);
      await alice.call("POST", "/auth/logout");
      expect(await closed).toBe(WS_CLOSE_UNAUTHENTICATED);
      await new Promise((r) => setTimeout(r, 400)); // several heartbeats later
      expect(second.ws.readyState).toBe(WebSocket.OPEN);
    });

    it("closes with 4401 when the session disappears between heartbeats", async () => {
      const conn = await joinBoard(alice.sid);
      const closed = closeCode(conn.ws);
      await pool.query("DELETE FROM sessions"); // what expiry looks like to the server
      expect(await closed).toBe(WS_CLOSE_UNAUTHENTICATED);
    });
  });
});