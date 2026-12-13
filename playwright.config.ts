import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: process.env.OMNIDOCS_E2E_URL || 'http://127.0.0.1:4000',
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
});
