import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/tests/test-db.ts";

export default defineConfig({
  test: {
    globalSetup: ["./src/tests/global-setup.ts"],
    // All test files share one database, so run them one after another.
    fileParallelism: false,
    testTimeout: 20000,
    env: { DATABASE_URL: TEST_DATABASE_URL },
  },
});