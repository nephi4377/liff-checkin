import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig({
  test: {
    include: ['test/consult.test.ts', 'test/dot-l2.test.ts', 'test/consult-form-ux.test.ts'],
    poolOptions: {
      workers: {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            AGENT_TEST_MODE: '0',
            TURNSTILE_BYPASS: '1',
            INTERNAL_API_TOKEN: 'test-internal-token',
            ALLOWED_ORIGIN: 'https://tanxin.space',
          },
        },
      },
    },
  },
});