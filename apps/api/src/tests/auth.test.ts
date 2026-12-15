import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { pool } from "../db/pool.js";
import { client, registerUser, resetDb } from "./helpers.js";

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

const register = (payload: object) =>
  app.inject({ method: "POST", url: "/auth/register", payload });
const login = (payload: object) =>
  app.inject({ method: "POST", url: "/auth/login", payload });

describe("auth", () => {
  it("registers a user, sets a session cookie and stores only a hash", async () => {
    const res = await register({ email: "alice@example.com", name: "Alice", password: "password123" });
    expect(res.statusCode).toBe(201);
    expect(res.cookies.some((c) => c.name === "sid")).toBe(true);

    const { rows } = await pool.query("SELECT password_hash FROM users WHERE email = $1", ["alice@example.com"]);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain("password123");
  });

  it("rejects a duplicate email with 409", async () => {
    await registerUser(app, "alice@example.com");
    const res = await register({ email: "alice@example.com", name: "Again", password: "password123" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("email_taken");
  });

  it("rejects a short password with 400", async () => {
    const res = await register({ email: "bob@example.com", name: "Bob", password: "short" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_input");
  });

  it("treats email as case-insensitive", async () => {
    await register({ email: "Alice@Example.com", name: "Alice", password: "password123" });
    const res = await login({ email: "alice@example.com", password: "password123" });
    expect(res.statusCode).toBe(200);
  });

  it("logs in with the right password", async () => {
    await registerUser(app, "alice@example.com");
    const res = await login({ email: "alice@example.com", password: "password123" });
    expect(res.statusCode).toBe(200);
    expect(res.cookies.some((c) => c.name === "sid")).toBe(true);
  });

  it("gives the same 401 for a wrong password and an unknown user", async () => {
    await registerUser(app, "alice@example.com");
    const wrong = await login({ email: "alice@example.com", password: "wrongpass1" });
    const unknown = await login({ email: "nobody@example.com", password: "password123" });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it("needs a session for /auth/me", async () => {
    expect((await client(app)("GET", "/auth/me")).statusCode).toBe(401);

    const alice = await registerUser(app, "alice@example.com", "Alice");
    const res = await alice.call("GET", "/auth/me");
    expect(res.statusCode).toBe(200);
    expect(res.json().user.email).toBe("alice@example.com");
  });

  it("destroys the session on logout", async () => {
    const alice = await registerUser(app, "alice@example.com");
    expect((await alice.call("POST", "/auth/logout")).statusCode).toBe(204);
    expect((await alice.call("GET", "/auth/me")).statusCode).toBe(401);
  });

  it("rejects an expired session", async () => {
    const alice = await registerUser(app, "alice@example.com");
    await pool.query("UPDATE sessions SET expires_at = now() - interval '1 minute'");
    expect((await alice.call("GET", "/auth/me")).statusCode).toBe(401);
  });
});