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
  webServer: { // A separate folder, so that a build with the stand-in feedback server is never published.
    command: "npx vite build --outDir dist-test && npx vite preview --outDir dist-test --port 4173 --strictPort",
    env: { VITE_FEEDBACK_SERVER: "https://feedback.test" },
    url: "http://localhost:4173/", reuseExistingServer: !process.env.CI },
});
