// @ts-check
const path = require('path');

/** 窗簾估價 GB-89 UI e2e（repo 根 serve @8080） */
module.exports = {
  testDir: __dirname,
  testMatch: '**/*.e2e.mjs',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:8080',
    viewport: { width: 1024, height: 720 },
  },
  webServer: {
    command: 'npx --yes serve@14 -l 8080 .',
    port: 8080,
    cwd: path.join(__dirname, '../../..'),
    reuseExistingServer: !process.env.CI,
  },
};