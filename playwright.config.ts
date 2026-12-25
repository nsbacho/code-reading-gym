import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  use: {
    baseURL: "http://localhost:4173/",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: "iPhone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: "iPad", use: { viewport: { width: 1180, height: 820 }, hasTouch: true } },
  ],
  webServer: { command: "npm run build && npm run preview -- --port 4173 --strictPort", url: "http://localhost:4173/", reuseExistingServer: !process.env.CI },
});
