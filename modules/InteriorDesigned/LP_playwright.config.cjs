const path = require('path');

/** @type {import('@playwright/test').PlaywrightTestConfig} */
module.exports = {
  testDir: 'e2e',
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: {
      animations: 'disabled',
      scale: 'css',
      caret: 'hide',
    },
  },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:8765',
    viewport: { width: 1280, height: 800 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: 'npx --yes serve@14 -l 8765 .',
      cwd: __dirname,
      url: 'http://127.0.0.1:8765',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npx --yes serve@14 -l 8777 .',
      cwd: path.join(__dirname, 'v17-studio-www'),
      url: 'http://127.0.0.1:8777',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
};
