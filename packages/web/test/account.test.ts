import { describe, expect, it } from 'vitest';

import { accountRouteOf } from '../src/account.tsx';

describe('the account area’s addresses (DNK-96)', () => {
  it('reads each page and its parameters', () => {
    expect(accountRouteOf('/account', '')).toEqual({ kind: 'home' });
    expect(accountRouteOf('/account/sign-in', '?next=/account/invitation/abc')).toEqual({
      kind: 'sign-in',
      next: '/account/invitation/abc',
    });
    expect(accountRouteOf('/account/sign-up/', '')).toEqual({ kind: 'sign-up', next: '/account' });
    expect(accountRouteOf('/account/forgot', '')).toEqual({ kind: 'forgot' });
    expect(accountRouteOf('/account/reset', '?token=t1')).toEqual({ kind: 'reset', token: 't1', expired: false });
    expect(accountRouteOf('/account/reset', '?error=INVALID_TOKEN')).toEqual({
      kind: 'reset',
      token: '',
      expired: true,
    });
    expect(accountRouteOf('/account/invitation/Ab_9-x', '')).toEqual({ kind: 'invitation', id: 'Ab_9-x' });
    expect(accountRouteOf('/account/workspaces/w1/forms/f-2', '')).toEqual({
      kind: 'form',
      workspace: 'w1',
      id: 'f-2',
    });
    expect(accountRouteOf('/account/workspaces/w1/forms/../x', '')).toEqual({ kind: 'home' });
    expect(accountRouteOf('/account/workspaces/w1/forms/f-2/responses', '')).toEqual({
      kind: 'responses',
      workspace: 'w1',
      id: 'f-2',
    });
  });

  it('brings an agent who signs in back to the portal or the form they opened (DNK-93)', () => {
    for (const next of ['/', '/f/pret-salarie']) {
      expect(accountRouteOf('/account/sign-in', `?next=${encodeURIComponent(next)}`)).toEqual({
        kind: 'sign-in',
        next,
      });
    }
  });

  it('never sends someone who signs in to another site', () => {
    for (const next of [
      'https://evil.example/account',
      '//evil.example',
      '/account/../f',
      '/f/../account',
      '/f//evil.example',
      'javascript:x',
    ]) {
      expect(accountRouteOf('/account/sign-in', `?next=${encodeURIComponent(next)}`)).toEqual({
        kind: 'sign-in',
        next: '/account',
      });
    }
  });
});
