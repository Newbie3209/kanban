export const WEB_PORT = 3100;
export const API_PORT = 4100;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

// Locally the Docker Postgres is on 5433; CI sets E2E_DATABASE_URL (port 5432).
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgres://kanban:kanban@localhost:5433/kanban_e2e";