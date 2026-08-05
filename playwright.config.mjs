import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.mjs',
  outputDir: './test/.artifacts',
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4321',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node test/static-server.mjs',
    url: 'http://127.0.0.1:4321/funnel/join.html',
    reuseExistingServer: true,
    stdout: 'ignore',
  },
});
