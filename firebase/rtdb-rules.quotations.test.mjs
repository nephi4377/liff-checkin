/**
 * RTDB 規則單元測試（Firebase Emulator）
 * 執行：npm run test:rtdb-rules
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, get, set } from 'firebase/database';

const PROJECT_ID = 'tanxin-rtdb-rules-test';
const rules = readFileSync(new URL('./database.rules.emulator.json', import.meta.url), 'utf8');

let testEnv;

async function beforeAll() {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: { rules },
  });
}

async function afterAll() {
  await testEnv.cleanup();
}

function dbFor(auth) {
  const ctx = auth ? testEnv.authenticatedContext(auth.uid, auth.token || {}) : testEnv.unauthenticatedContext();
  return ctx.database();
}

async function run() {
  await beforeAll();
  let passed = 0;
  const assert = async (name, fn) => {
    try {
      await fn();
      passed += 1;
      console.log('ok', name);
    } catch (e) {
      console.error('FAIL', name, e);
      await afterAll();
      process.exit(1);
    }
  };

  await assert('unauthenticated read quotations denied', async () => {
    const db = dbFor(null);
    await assertFails(get(ref(db, 'quotations/752')));
  });

  await assert('unauthenticated write quotations denied', async () => {
    const db = dbFor(null);
    await assertFails(set(ref(db, 'quotations/752'), { context: { items: [] } }));
  });

  await assert('anonymous read quotations allowed', async () => {
    const db = dbFor({ uid: 'anon-1' });
    await assertSucceeds(set(ref(db, 'quotations/752'), { context: { items: [] } }));
    await assertSucceeds(get(ref(db, 'quotations/752')));
  });

  await assert('unauthenticated list/shallow read quotations denied', async () => {
    const db = dbFor(null);
    await assertFails(get(ref(db, 'quotations')));
  });

  await assert('authenticated list/shallow read quotations allowed', async () => {
    const db = dbFor({ uid: 'anon-list' });
    await assertSucceeds(set(ref(db, 'quotations/776'), { context: { items: [] } }));
    await assertSucceeds(get(ref(db, 'quotations')));
  });

  await assert('unauthenticated read notifications denied', async () => {
    const db = dbFor(null);
    await assertFails(get(ref(db, 'notifications/Uprobe')));
  });

  await assert('unauthenticated write notifications allowed (GAS compat)', async () => {
    const db = dbFor(null);
    await assertSucceeds(
      set(ref(db, 'notifications/Uprobe/msg1'), { message: 'probe', timestamp: 1 }),
    );
  });

  await assert('authenticated read notifications allowed', async () => {
    const db = dbFor({ uid: 'anon-notif' });
    await assertSucceeds(get(ref(db, 'notifications/Uprobe/msg1')));
  });

  await assert('unauthenticated read quickRenovationQuote settings denied', async () => {
    const db = dbFor(null);
    await assertFails(get(ref(db, 'quickRenovationQuote/settingsV2')));
  });

  await assert('unauthenticated write quickRenovationQuote denied', async () => {
    const db = dbFor(null);
    await assertFails(set(ref(db, 'quickRenovationQuote/settingsV2'), { adminPin: 'x' }));
  });

  await assert('authenticated read/write quickRenovationQuote allowed', async () => {
    const db = dbFor({ uid: 'anon-qr' });
    await assertSucceeds(set(ref(db, 'quickRenovationQuote/settingsV2'), { adminPin: 'x', schema: 1 }));
    await assertSucceeds(get(ref(db, 'quickRenovationQuote/settingsV2')));
  });

  await assert('unauthenticated read settings/icloud_config denied', async () => {
    const db = dbFor(null);
    await assertFails(get(ref(db, 'settings/icloud_config')));
  });

  await assert('unauthenticated write settings/icloud_config denied', async () => {
    const db = dbFor(null);
    await assertFails(set(ref(db, 'settings/icloud_config'), { url: 'https://example.com', updatedAt: 1 }));
  });

  await assert('authenticated read/write settings/icloud_config allowed', async () => {
    const db = dbFor({ uid: 'anon-icloud' });
    await assertSucceeds(set(ref(db, 'settings/icloud_config'), { url: 'https://example.com', updatedAt: 1 }));
    await assertSucceeds(get(ref(db, 'settings/icloud_config')));
  });

  await assert('unauthenticated read/write userStatus denied', async () => {
    const db = dbFor(null);
    await assertFails(get(ref(db, 'userStatus/Uprobe')));
    await assertFails(set(ref(db, 'userStatus/Uprobe'), { status: 'work', lastHeartbeat: 1 }));
  });

  await assert('authenticated read/write userStatus allowed', async () => {
    const db = dbFor({ uid: 'anon-hb' });
    await assertSucceeds(set(ref(db, 'userStatus/Uprobe'), { status: 'work', lastHeartbeat: 1 }));
    await assertSucceeds(get(ref(db, 'userStatus/Uprobe')));
  });

  await assert('unrelated public node still readable without auth', async () => {
    const db = dbFor(null);
    await assertSucceeds(get(ref(db, '_emulator_unrelated_public/probe')));
  });

  await afterAll();
  console.log(`\n${passed} rules tests passed`);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
