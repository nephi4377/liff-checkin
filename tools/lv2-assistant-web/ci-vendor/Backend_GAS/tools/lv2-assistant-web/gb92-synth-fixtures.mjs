/**
 * GB-92 合成測試身分／案號（前後端對齊，勿用真客戶資料）
 * 對齊 liff-checkin tools/lv2-assistant-web/test/gb92-gas-vm-sandbox.mjs
 */
export const GB92_SYNTH_USER_A = 'Utest00000000000000000000000001';
export const GB92_SYNTH_USER_B = 'Utest00000000000000000000000002';
export const GB92_SYNTH_PROJECT_A = 'PRJ-SYNTH-GB92';
export const GB92_SYNTH_PROJECT_B = 'PRJ-OTHER-GB92';
export const GB92_SYNTH_BRIDGE_KEY = 'test-lv2-assistant-bridge-key';

/** @deprecated 與前端 sandbox 別名相容 */
export const TEST_USER = GB92_SYNTH_USER_A;
export const TEST_USER_B = GB92_SYNTH_USER_B;
export const TEST_PROJECT = GB92_SYNTH_PROJECT_A;
export const BRIDGE_KEY = GB92_SYNTH_BRIDGE_KEY;