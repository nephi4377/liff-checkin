import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig({
  test: {
    include: ['test/agent-test-expired.test.ts'],
    poolOptions: {
      workers: {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            AGENT_TEST_MODE: '1',
            TEST_CHANNEL_EXPIRES_AT: '2000-01-01T00:00:00.000Z',
            TURNSTILE_BYPASS: '1',
            INTERNAL_API_TOKEN: 'test-internal-token',
            ALLOWED_ORIGIN: 'https://tanxin.space',
          },
        },
      },
    },
  },
});