// Locally the Docker Postgres is on port 5433; in CI the service container uses 5432.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://kanban:kanban@localhost:5433/kanban_test";