import { defineConfig, devices } from '@playwright/test';

const ciEnv = process.env.CI?.trim().toLowerCase();
const isCI = Boolean(ciEnv) && ciEnv !== 'false' && ciEnv !== '0';
const previewCommand = 'pnpm preview --port 4173 --host 127.0.0.1 --strictPort';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 390, height: 844 },
      },
    },
    {
      name: 'webkit',
      use: {
        ...devices['iPhone SE'],
        viewport: { width: 375, height: 667 },
      },
    },
  ],
  webServer: {
    // In CI, ci.yml runs `pnpm build` before `pnpm test:e2e`, so reuse the pre-built dist/.
    command: isCI ? previewCommand : `pnpm build && ${previewCommand}`,
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
});
