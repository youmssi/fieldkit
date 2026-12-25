/** What the account pages share: the sign-in client, the roles, Better Auth's errors and notices. */
import { type Locale } from '@donka/fieldkit-core';

import { createAuthClient } from 'better-auth/client';
import { organizationClient, twoFactorClient } from 'better-auth/client/plugins';

import { type Words } from './words.ts';

export const auth = createAuthClient({ basePath: '/api/auth', plugins: [organizationClient(), twoFactorClient()] });

/** The roles fieldkit-server defines: owners manage the workspace, editors work on its forms. */
export const ROLE_NAMES = ['owner', 'editor'] as const;
export type RoleName = (typeof ROLE_NAMES)[number];
// The client only names the server's roles; it types them as Better Auth's defaults.
export const asRole = (role: RoleName) => role as 'owner';

export const MIN_PASSWORD = 12;
/** The message for an error Better Auth answers with. */
export function problem(error: { status: number; code?: string | undefined } | null, words: Words): string | null {
  if (error === null) {
    return null;
  }
  if (error.status === 429) {
    return words.tooMany;
  }
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return words.wrong;
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return words.exists;
    case 'PASSWORD_TOO_SHORT':
      return words.shortPassword;
    case 'INVALID_TOKEN':
      return words.resetExpired;
    case 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER':
    case 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER':
      return words.lastOwner;
    default:
      return words.failed;
  }
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem('fieldkit:locale');
    if (saved === 'en' || saved === 'fr') {
      return saved;
    }
  } catch {
    // Storage refused; follow the browser.
  }
  return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

export function go(path: string): void {
  window.location.assign(path);
}

export interface Session {
  user: { id: string; name: string; email: string; twoFactorEnabled?: boolean | null };
}

export { Notice } from '../editor/shared.tsx';
