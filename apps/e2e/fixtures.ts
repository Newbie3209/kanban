import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { Client } from "pg";
import { API_PORT, API_URL, E2E_DATABASE_URL, WEB_URL } from "./env";

const API_DIR = path.resolve(__dirname, "../api");

/** The real API process, started and stopped by the tests. */
export class ApiServer {
  private child: ChildProcess | null = null;

  async start() {
    if (this.child) return;
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: API_DIR,
      env: {
        ...process.env,
        PORT: String(API_PORT),
        DATABASE_URL: E2E_DATABASE_URL,
        WEB_ORIGIN: WEB_URL,
        NODE_ENV: "test",
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    this.child = child;
    child.once("exit", () => {
      if (this.child === child) this.child = null;
    });
    await this.waitUntilHealthy();
  }

  async stop() {
    const child = this.child;
    if (!child) return;
    if (child.exitCode === null) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill();
      await exited;
    }
    this.child = null;
  }

  private async waitUntilHealthy() {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${API_URL}/health`);
        if (res.ok) return;
      } catch {
        // not up yet
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("The API did not become healthy within 30 seconds");
  }
}

// ---- Talking to the app the way a browser would ----

type BoardInfo = { id: string; columns: { id: string; title: string }[] };

let counter = 0;
const uniqueEmail = () => `e2e-${Date.now()}-${counter++}@example.com`;
const PASSWORD = "password123";

/** Registers a new user in this browser context; the session cookie stays in the context. */
export async function register(context: BrowserContext, name = "E2E User") {
  const email = uniqueEmail();
  const res = await context.request.post(`${WEB_URL}/api/auth/register`, {
    data: { email, name, password: PASSWORD },
  });
  expect(res.ok()).toBeTruthy();
  return { email, password: PASSWORD };
}

export async function login(context: BrowserContext, email: string, password: string) {
  const res = await context.request.post(`${WEB_URL}/api/auth/login`, {
    data: { email, password },
  });
  expect(res.ok()).toBeTruthy();
}

export async function createBoard(context: BrowserContext): Promise<BoardInfo> {
  const created = await context.request.post(`${WEB_URL}/api/boards`, {
    data: { name: "E2E board" },
  });
  expect(created.ok()).toBeTruthy();
  const { board } = await created.json();
  const full = await context.request.get(`${WEB_URL}/api/boards/${board.id}`);
  const { columns } = await full.json();
  return { id: board.id, columns };
}

export async function addCard(context: BrowserContext, columnId: string, title: string) {
  const res = await context.request.post(`${WEB_URL}/api/columns/${columnId}/cards`, {
    data: { title },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).card as { id: string; title: string; version: number };
}

/** A change nobody gets an event for: written straight to the database. */
export async function insertCardDirectly(columnId: string, title: string) {
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      "INSERT INTO cards (column_id, title, description, position) VALUES ($1, $2, '', 1000)",
      [columnId, title]
    );
  } finally {
    await db.end();
  }
}

// ---- Finding things on the board page ----

export const column = (page: Page, title: string) =>
  page
    .locator("section.column")
    .filter({ has: page.getByRole("heading", { name: new RegExp(`^${title}\\b`) }) });

export const cardIn = (page: Page, columnTitle: string, cardTitle: string) =>
  column(page, columnTitle).locator(".card", { hasText: cardTitle });

export const card = (page: Page, cardTitle: string) =>
  page.locator(".card", { hasText: cardTitle });

/** The green "Live" badge: the socket has joined the board. */
export const live = (page: Page) => page.locator(".conn-open");

/** Drags a card with real mouse events (dnd-kit needs a few pixels of movement to start). */
export async function dragCardToColumn(page: Page, cardTitle: string, columnTitle: string) {
  const source = (await card(page, cardTitle).first().boundingBox())!;
  const target = (await column(page, columnTitle).locator(".cards").boundingBox())!;
  const from = { x: source.x + 24, y: source.y + source.height / 2 };
  const to = { x: target.x + target.width / 2, y: target.y + Math.max(target.height / 2, 20) };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 25 });
  await page.mouse.up();
}

// ---- Fixtures: the API (once per run) and a pair of browsers on one board ----

export type Pair = {
  ctxA: BrowserContext;
  ctxB: BrowserContext;
  pageA: Page;
  pageB: Page;
  board: BoardInfo;
  columnId: (title: string) => string;
};

async function openPair(browser: Browser): Promise<Pair> {
  // Two contexts = two separate browsers with their own cookies (two sessions of one user).
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const creds = await register(ctxA);
  await login(ctxB, creds.email, creds.password);
  const board = await createBoard(ctxA);

  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  await pageA.goto(`${WEB_URL}/boards/${board.id}`);
  await pageB.goto(`${WEB_URL}/boards/${board.id}`);
  await expect(live(pageA)).toBeVisible();
  await expect(live(pageB)).toBeVisible();

  const columnId = (title: string) => {
    const found = board.columns.find((c) => c.title === title);
    if (!found) throw new Error(`No column called ${title}`);
    return found.id;
  };
  return { ctxA, ctxB, pageA, pageB, board, columnId };
}

export const test = base.extend<{ pair: Pair }, { api: ApiServer }>({
  api: [
    async ({}, use) => {
      const api = new ApiServer();
      await api.start();
      await use(api);
      await api.stop();
    },
    { scope: "worker" },
  ],
  pair: async ({ browser, api }, use) => {
    void api; // make sure the API is running before any browser opens
    const pair = await openPair(browser);
    await use(pair);
    await pair.ctxA.close();
    await pair.ctxB.close();
  },
});

export { expect };