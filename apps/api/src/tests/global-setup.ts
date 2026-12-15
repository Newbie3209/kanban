import pg from "pg";
import { runMigrations } from "../db/migrations.js";
import { TEST_DATABASE_URL } from "./test-db.js";

async function ensureDatabase(url: string) {
  const dbName = new URL(url).pathname.slice(1);
  if (!/^[a-z0-9_]+$/i.test(dbName) || !dbName.includes("test")) {
    throw new Error(`Refusing to use "${dbName}": the test database name must contain "test"`);
  }

  // Connect to the maintenance database to create the test database if it is missing.
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (!rowCount) await client.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await client.end();
  }
}

export default async function setup() {
  await ensureDatabase(TEST_DATABASE_URL);
  await runMigrations(TEST_DATABASE_URL);
}