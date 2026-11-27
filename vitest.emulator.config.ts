import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    include: ["tests/rules/**/*.test.ts", "tests/sync/**/*.test.ts"],
    testTimeout: 20000,
    hookTimeout: 20000,
    // Files share one emulator; clearFirestore in one file must not race another.
    fileParallelism: false,
  },
});
