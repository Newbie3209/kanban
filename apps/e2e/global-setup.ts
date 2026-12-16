import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { E2E_DATABASE_URL } from "./env";

const API_DIR = path.resolve(__dirname, "../api");

export default async function globalSetup() {
  const dbName = new URL(E2E_DATABASE_URL).pathname.slice(1);
  if (!/^[a-z0-9_]+$/i.test(dbName) || !dbName.includes("e2e")) {
    throw new Error(`Refusing to use "${dbName}": the e2e database name must contain "e2e"`);
  }

  // Create the database if it is missing (connect to the maintenance database first).
  const admin = new URL(E2E_DATABASE_URL);
  admin.pathname = "/postgres";
  const adminClient = new Client({ connectionString: admin.toString() });
  await adminClient.connect();
  try {
    const { rowCount } = await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (!rowCount) await adminClient.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await adminClient.end();
  }

  // The app's own migration runner.
  execFileSync(process.execPath, ["--import", "tsx", "src/db/migrate.ts"], {
    cwd: API_DIR,
    env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL },
    stdio: "inherit",
  });

  // Every run starts from an empty database.
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query("TRUNCATE users CASCADE");
  } finally {
    await db.end();
  }
}