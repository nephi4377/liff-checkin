import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:8766',
    headless: true,
  },
  webServer: {
    command: 'npx --yes serve@14 -l 8766 .',
    cwd: repoRoot,
    port: 8766,
    reuseExistingServer: true,
    timeout: 120000,
  },
});
