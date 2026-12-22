/**
 * 解析 URL 角色（對齊 docs/employee-todo-rebuild.md / 舊 bundle re()）
 * @returns {'hub'|'assistant'|string} assistant = 派工；ops-ende / ops-ayong / ops-*
 *
 * 偏好：?role= 可用中文名字（例 家穎 → ops-家穎），與同步名單 id 對齊。
 */
export function resolveRoleFromLocation(loc = window.location) {
  const params = new URLSearchParams(loc.search);
  let role = (params.get('role') || '').trim();
  const path = (loc.pathname || '').toLowerCase();
  if (!role) {
    if (path.includes('paigong') || path.includes('dispatch')) role = 'paigong';
    else if (path.includes('/ende')) role = 'ende';
    else if (path.includes('/ayong')) role = 'ayong';
  }
  if (!role) return 'hub';
  // 必須在 pathname fallback 之後再算 lower，否則 /paigong 會變成 ops-paigong
  const roleLower = role.toLowerCase();
  if (roleLower === 'paigong' || roleLower === 'dispatch' || roleLower === 'assistant') {
    return 'assistant';
  }
  if (roleLower === 'ende' || role === '恩德') return 'ops-ende';
  if (roleLower === 'ayong' || role === '阿勇') return 'ops-ayong';
  if (roleLower === 'ops-w-mv7pnmxdvhx4') return 'ops-w-yifang';
  if (role.startsWith('ops-') && role.length <= 40) return role;
  // 名字：家穎 → ops-家穎（去掉空白；長度上限與 bundle 一致）
  const name = role.replace(/\s+/g, '');
  if (name && name.length <= 36) return (`ops-${name}`).slice(0, 40);
  return 'hub';
}

export function roleLabel(role) {
  if (role === 'assistant') return '派工';
  if (role === 'ops-ende') return '恩德';
  if (role === 'ops-ayong') return '阿勇';
  if (role === 'hub') return '入口';
  if (typeof role === 'string' && role.startsWith('ops-')) {
    return role.replace(/^ops-w-/, '').replace(/^ops-/, '') || role;
  }
  return role;
}

/** 工務專屬網址用的 ?role= 值（名字優先） */
export function roleQueryForWorkerId(id) {
  if (id === 'ops-ende') return 'ende';
  if (id === 'ops-ayong') return 'ayong';
  if (typeof id === 'string' && id.startsWith('ops-w-')) return id;
  if (typeof id === 'string' && id.startsWith('ops-')) return id.slice(4);
  return id;
}
