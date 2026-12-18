import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm start",
    port: 4173,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: "4173",
      DATA_DIR: "test-results/e2e-data",
      HOST: "127.0.0.1",
    },
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
});
