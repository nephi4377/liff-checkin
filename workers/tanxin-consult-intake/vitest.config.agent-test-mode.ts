import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig({
  test: {
    include: ['test/agent-test-mode.test.ts'],
    poolOptions: {
      workers: {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            AGENT_TEST_MODE: '1',
            TURNSTILE_BYPASS: '0',
            INTERNAL_API_TOKEN: 'test-internal-token',
            ALLOWED_ORIGIN: 'https://tanxin.space',
          },
        },
      },
    },
  },
});