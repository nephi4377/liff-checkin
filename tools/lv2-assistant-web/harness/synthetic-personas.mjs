/**
 * GB-92 隔離合成身分（對齊 Backend gb92-synth-fixtures.mjs）
 */
import {
  GB92_SYNTH_USER_A,
  GB92_SYNTH_USER_B,
  GB92_SYNTH_PROJECT_A,
  GB92_SYNTH_PROJECT_B,
} from './synthetic-fixtures.mjs';

export {
  GB92_SYNTH_USER_A,
  GB92_SYNTH_USER_B,
  GB92_SYNTH_PROJECT_A,
  GB92_SYNTH_PROJECT_B,
};

export const GB92_SYNTH_CONTROLLED_LINK =
  'https://www.dropbox.com/scl/fi/gb92synth/controlled-doc.pdf?rlkey=gb92sim';

export function teamLinkMeta(fileId) {
  return {
    id: fileId,
    resolved: true,
    link_permissions: { requested_visibility: { '.tag': 'team_only' } },
  };
}

export const PERSONA_A = {
  user_id: GB92_SYNTH_USER_A,
  display_name: '合成員工甲',
  permission: 2,
  authorized_project_ids: [GB92_SYNTH_PROJECT_A],
  input_file_id: 'id:GB92-SYNTH-A-IN',
  output_file_id: 'id:GB92-SYNTH-A-OUT',
  input_size_bytes: 128,
};

export const PERSONA_B = {
  user_id: GB92_SYNTH_USER_B,
  display_name: '合成員工乙',
  permission: 2,
  authorized_project_ids: [GB92_SYNTH_PROJECT_B],
  input_file_id: 'id:GB92-SYNTH-B-IN',
  output_file_id: 'id:GB92-SYNTH-B-OUT',
  input_size_bytes: 96,
};