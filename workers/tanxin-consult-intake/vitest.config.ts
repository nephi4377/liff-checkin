import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TURNSTILE_BYPASS: '1',
            INTERNAL_API_TOKEN: 'test-internal-token',
            ALLOWED_ORIGIN: 'https://tanxin.space',
          },
        },
      },
    },
  },
});