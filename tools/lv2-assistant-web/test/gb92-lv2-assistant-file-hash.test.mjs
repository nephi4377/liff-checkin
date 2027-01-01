import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  DROPBOX_CONTENT_HASH_BLOCK,
  dropboxContentHashFromBytes,
  fileContentHash,
  fileContentSha256,
  sha256BytesHex,
  sha256Hex,
} from '../lv2-assistant-file-hash.mjs';
import { attachManifestPayload, buildAttachManifest } from '../lv2-assistant-attach-manifest.mjs';

function nodeDropboxHash(bytes) {
  const raw = Buffer.from(bytes);
  if (!raw.length) return createHash('sha256').update(Buffer.alloc(0)).digest('hex');
  const parts = [];
  for (let i = 0; i < raw.length; i += DROPBOX_CONTENT_HASH_BLOCK) {
    parts.push(createHash('sha256').update(raw.subarray(i, i + DROPBOX_CONTENT_HASH_BLOCK)).digest());
  }
  return createHash('sha256').update(Buffer.concat(parts)).digest('hex');
}

test('檔案內容雜湊與標準 SHA-256 相同', () => {
  const sample = 'dGVzdA==';
  assert.equal(sha256Hex(sample), createHash('sha256').update(sample).digest('hex'));
  assert.equal(sha256Hex(''), createHash('sha256').update('').digest('hex'));
  assert.notEqual(
    fileContentSha256({ content_base64: 'YWFhYQ==' }),
    fileContentSha256({ content_base64: 'YmJiYg==' }),
  );
});

test('Dropbox 官方 content_hash：空檔、小檔、跨 4MB 都與標準算法相同', async () => {
  const empty = new Uint8Array(0);
  assert.equal(await dropboxContentHashFromBytes(empty), nodeDropboxHash(empty));
  assert.equal(
    await dropboxContentHashFromBytes(empty),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );

  const small = new TextEncoder().encode('hello-note');
  assert.equal(await dropboxContentHashFromBytes(small), nodeDropboxHash(small));
  assert.notEqual(await dropboxContentHashFromBytes(small), sha256BytesHex(small));

  const over = new Uint8Array(DROPBOX_CONTENT_HASH_BLOCK + 8);
  over[0] = 1;
  over[over.length - 1] = 2;
  assert.equal(await dropboxContentHashFromBytes(over), nodeDropboxHash(over));
});

test('附件清單只帶摘要與內容指紋，不含檔案內容', async () => {
  const bytes = new TextEncoder().encode('hello-note');
  const content_hash = await dropboxContentHashFromBytes(bytes);
  const manifest = buildAttachManifest({
    url: 'https://www.dropbox.com/scl/fi/synth/a.pdf',
    files: [{
      filename: 'note.txt',
      size_bytes: bytes.length,
      mime: 'text/plain',
      content_hash,
      content_sha256: sha256BytesHex(bytes),
      content_base64: 'should-not-send',
      file: { name: 'note.txt' },
    }],
  });
  assert.equal(manifest.files[0].content_hash, content_hash);
  assert.equal(manifest.files[0].content_base64, undefined);
  assert.equal(manifest.files[0].file, undefined);
  const payload = attachManifestPayload({ files: manifest.files, url: manifest.url });
  assert.equal(payload.files[0].content_hash, content_hash);
  assert.equal(fileContentHash({ content_hash }), content_hash);
  assert.equal(fileContentHash({ content_hash: 'nope' }), '');
});
