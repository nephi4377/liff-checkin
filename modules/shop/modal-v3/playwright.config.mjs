import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test-harness/tests",
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:9323",
    viewport: { width: 1280, height: 800 }
  },
  webServer: {
    command: "npx --yes serve@14 -l 9323 test-harness",
    cwd: import.meta.dirname,
    url: "http://127.0.0.1:9323/",
    reuseExistingServer: true
  }
});