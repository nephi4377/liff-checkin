import { describe, expect, it } from 'vitest';
import {
  resolveRoleFromLocation,
  roleLabel,
  roleQueryForWorkerId,
} from './role.js';

describe('resolveRoleFromLocation', () => {
  it('maps paigong query to assistant', () => {
    expect(
      resolveRoleFromLocation({
        pathname: '/modules/projects/employee-todo/',
        search: '?role=paigong',
      }),
    ).toBe('assistant');
  });

  it('maps ende to ops-ende', () => {
    expect(resolveRoleFromLocation({ pathname: '/ende', search: '' })).toBe('ops-ende');
  });

  it('maps Chinese 恩德／阿勇 to stable worker ids', () => {
    expect(
      resolveRoleFromLocation({
        pathname: '/modules/projects/employee-todo/',
        search: '?role=恩德',
      }),
    ).toBe('ops-ende');
    expect(
      resolveRoleFromLocation({
        pathname: '/modules/projects/employee-todo/',
        search: '?role=阿勇',
      }),
    ).toBe('ops-ayong');
  });

  it('maps /paigong pathname without role query to assistant', () => {
    expect(
      resolveRoleFromLocation({
        pathname: '/modules/projects/employee-todo/paigong',
        search: '',
      }),
    ).toBe('assistant');
  });

  it('maps Chinese name role to ops-{name}', () => {
    expect(
      resolveRoleFromLocation({
        pathname: '/modules/projects/employee-todo/',
        search: '?role=家穎',
      }),
    ).toBe('ops-家穎');
  });

  it('defaults to hub', () => {
    expect(resolveRoleFromLocation({ pathname: '/', search: '' })).toBe('hub');
  });
});

describe('roleLabel', () => {
  it('labels assistant as 派工', () => {
    expect(roleLabel('assistant')).toBe('派工');
  });

  it('labels ops-家穎 as 家穎', () => {
    expect(roleLabel('ops-家穎')).toBe('家穎');
  });
});

describe('roleQueryForWorkerId', () => {
  it('uses bare name for Chinese worker ids', () => {
    expect(roleQueryForWorkerId('ops-家穎')).toBe('家穎');
  });
});
