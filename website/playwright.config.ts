import { defineConfig } from '@playwright/test';
const base = (process.env.SITE_BASE || '/piezocatalysis-LCA-modeling-skill').replace(/\/$/, '');
const origin = 'http://127.0.0.1:4185';
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 2,
  timeout: 60000,
  use: {
    baseURL: origin + base + '/',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  },
  projects: (['chromium', 'firefox', 'webkit'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName, ...(browserName === 'chromium' ? { channel: 'chromium' } : {}) },
  })),
  webServer: {
    command: 'npm run preview -- --ignore-lock --host 127.0.0.1 --port 4185',
    url: origin + base + '/',
    reuseExistingServer: false,
  },
});
