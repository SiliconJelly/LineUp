import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = Number(process.env.WEB_PORT ?? 3000);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      command: 'node --import tsx ../../backend/src/server.ts',
      port: 8080,
      reuseExistingServer: true,
      cwd: '../../backend',
    },
    {
      command: `npm run dev -- -p ${WEB_PORT}`,
      port: WEB_PORT,
      reuseExistingServer: true,
    },
  ],
});
