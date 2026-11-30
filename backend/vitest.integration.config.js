
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/integration-tests/**/*.integration.test.js"],
    environment: "node",
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    clearMocks: true,
    restoreMocks: true
  }
});
