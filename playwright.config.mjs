import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  timeout: 30_000,
  use: {
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'site-root', use: { baseURL: 'http://127.0.0.1:4317/' } },
    { name: 'pages-prefix', use: { baseURL: 'http://127.0.0.1:4318/Mirror-Sokoban/' } },
  ],
  webServer: [
    {
      command: 'node tests/serve-static.mjs 4317 /',
      url: 'http://127.0.0.1:4317/',
    },
    {
      command: 'node tests/serve-static.mjs 4318 /Mirror-Sokoban/',
      url: 'http://127.0.0.1:4318/Mirror-Sokoban/',
    },
  ],
});
