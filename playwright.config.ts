import { defineConfig, devices } from "@playwright/test";

const PORT = 1421;

// Runs the real frontend against a fake backend (tests/fakeBackend.ts), so no
// Tauri window or database is involved. WebKit is what Tauri uses on macOS and
// Linux.
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 500, height: 700 },
  },
  projects: [
    {
      name: "webkit",
      use: {
        ...devices["Desktop Safari"],
        viewport: { width: 500, height: 700 },
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
