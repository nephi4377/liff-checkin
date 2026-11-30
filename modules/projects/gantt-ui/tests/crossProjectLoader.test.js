import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  listCachedOtherProjectIds,
  loadOtherProjectSchedules,
  flattenProjectSchedules,
} from '../crossProjectLoader.js';

describe('crossProjectLoader', () => {
  beforeEach(() => {
    localStorage.clear();
    delete window.spaAllProjects;
    if (window.__tanxinRef) delete window.__tanxinRef.projects;
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('從 spaAllProjects 列他案號', () => {
    window.spaAllProjects = [{ 案號: '752' }, { id: '658' }, { 案號: '752' }];
    expect(listCachedOtherProjectIds('752')).toEqual(['658']);
  });

  it('讀取失敗靜默略過；成功者攤平', async () => {
    const projects = await loadOtherProjectSchedules(
      ['ok', 'fail', 'empty'],
      async (id) => {
        if (id === 'fail') throw new Error('boom');
        if (id === 'empty') return { schedule: [] };
        return {
          overview: { 案場名稱: '成功案' },
          schedule: [{ 工種: '木作', '負責人/工班': '甲', 預計開始日: '2026-01-01', 預計完成日: '2026-01-02' }],
        };
      }
    );
    expect(projects).toHaveLength(1);
    expect(projects[0].projectName).toBe('成功案');
    const flat = flattenProjectSchedules(projects);
    expect(flat[0].projectId).toBe('ok');
    expect(flat[0].案場名稱).toBe('成功案');
  });
});
