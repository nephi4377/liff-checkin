/**
 * GB-39：Hub 專案清單不得把 liff_id_token 放進 GET query；改 POST body（或先不帶）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const spa = fs.readFileSync(path.join(ROOT, 'spa/app.js'), 'utf8');

const fetchFn = spa.match(/const fetchHubProjectsData = async \(\) => \{[\s\S]*?\n        \};/);
assert.ok(fetchFn, '找不到 fetchHubProjectsData');
const body = fetchFn[0];

assert.doesNotMatch(
  body,
  /searchParams\.append\(\s*['"]liff_id_token['"]/,
  '不得把 liff_id_token 放進 URL query'
);
assert.match(body, /method:\s*['"]POST['"]/, 'Hub 專案清單應改 POST');
assert.match(body, /liff_id_token/, 'token 應在 POST body（有則附、無則略）');
assert.match(body, /action:\s*['"]get_hub_projects_data['"]/);

console.log('OK: test_gb39_hub_token_post');
