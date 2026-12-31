import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex, fileContentSha256 } from '../lv2-assistant-file-hash.mjs';

test('檔案內容雜湊與標準 SHA-256 相同', () => {
  const sample = 'dGVzdA==';
  assert.equal(sha256Hex(sample), createHash('sha256').update(sample).digest('hex'));
  assert.equal(sha256Hex(''), createHash('sha256').update('').digest('hex'));
  assert.notEqual(
    fileContentSha256({ content_base64: 'YWFhYQ==' }),
    fileContentSha256({ content_base64: 'YmJiYg==' }),
  );
});
