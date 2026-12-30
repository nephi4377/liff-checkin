import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const API = 'https://example.com';

describe('agent test channel expiry', () => {
  it('preview and test-submissions return 403 when channel expired', async () => {
    const preview = await SELF.fetch(`${API}/preview`);
    expect(preview.status).toBe(403);

    const detail = await SELF.fetch(`${API}/internal/test-submissions/TXC-20260101-001`, {
      headers: { Authorization: 'Bearer test-internal-token' },
    });
    expect(detail.status).toBe(403);
  });
});