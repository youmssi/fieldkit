/**
 * The form owner's side of Fieldkit (DNK-96): sign up, sign in with a password or the
 * organisation's provider, reset a forgotten password, accept an invitation, manage the
 * workspace's members, and build its forms (DNK-97). People who answer a form never come here.
 */
import { text, type Locale } from '@donka/fieldkit-core';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { Button } from '@donka/fieldkit-ui/components/button';
import { useEffect, useState, type ReactNode } from 'react';
import { applyAppearance, brand, FIELDKIT, FREE_PLAN, type BrandSummary } from './brand.ts';
import { FormEditor } from './editor.tsx';
import { Responses } from './responses.tsx';
import { Home } from './account/home.tsx';
import { type Session, auth, go, initialLocale } from './account/shared.tsx';
import { Forgot, Invitation, Reset, SignIn, SignUp } from './account/sign-in.tsx';
import { WORDS } from './account/words.ts';

export type AccountRoute =
  | { kind: 'home' }
  | { kind: 'sign-in'; next: string }
  | { kind: 'sign-up'; next: string }
  | { kind: 'forgot' }
  | { kind: 'reset'; token: string; expired: boolean }
  | { kind: 'invitation'; id: string }
  | { kind: 'form'; workspace: string; id: string }
  | { kind: 'responses'; workspace: string; id: string };

/** Where to go after signing in: a page of the account, the portal, or a form's page (an agent's, DNK-93). */
function nextOf(search: URLSearchParams): string {
  const next = search.get('next') ?? '/account';
  return /^\/account(\/[A-Za-z0-9_/-]*)?$/.test(next) || /^\/(f\/[A-Za-z0-9_-]+)?$/.test(next) ? next : '/account';
}

export function accountRouteOf(path: string, query: string): AccountRoute {
  const search = new URLSearchParams(query);
  const invitation = /^\/account\/invitation\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (invitation?.[1] !== undefined) {
    return { kind: 'invitation', id: invitation[1] };
  }
  const form = /^\/account\/workspaces\/([A-Za-z0-9_-]+)\/forms\/([A-Za-z0-9_-]+)(\/responses)?\/?$/.exec(path);
  if (form?.[1] !== undefined && form[2] !== undefined) {
    return { kind: form[3] === undefined ? 'form' : 'responses', workspace: form[1], id: form[2] };
  }
  switch (path.replace(/\/+$/, '')) {
    case '/account/sign-in':
      return { kind: 'sign-in', next: nextOf(search) };
    case '/account/sign-up':
      return { kind: 'sign-up', next: nextOf(search) };
    case '/account/forgot':
      return { kind: 'forgot' };
    case '/account/reset':
      return { kind: 'reset', token: search.get('token') ?? '', expired: search.get('error') !== null };
    default:
      return { kind: 'home' };
  }
}

export function Account() {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [identity, setIdentity] = useState<BrandSummary>(FIELDKIT);
  const [offered, setOffered] = useState<{ enabled: boolean; oidc: string | null } | null>(null);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const route = accountRouteOf(window.location.pathname, window.location.search);
  const words = WORDS[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = `${text(identity.name, locale)} · Fieldkit`;
    try {
      localStorage.setItem('fieldkit:locale', locale);
    } catch {
      // Not kept.
    }
  }, [locale, identity]);

  useEffect(() => applyAppearance(identity.appearance), [identity.appearance]);

  useEffect(() => {
    void brand().then(setIdentity);
    void fetch('/api/accounts')
      .then((response) => response.json() as Promise<{ enabled: boolean; oidc: string | null }>)
      .catch(() => ({ enabled: false, oidc: null }))
      .then(async (status) => {
        setOffered(status);
        if (status.enabled) {
          const { data } = await auth.getSession();
          setSession(data);
        }
      });
  }, []);

  let body: ReactNode;
  if (offered === null || (offered.enabled && session === undefined)) {
    body = <p className="text-muted-foreground">{words.loading}</p>;
  } else if (!offered.enabled) {
    body = (
      <Alert role="status">
        <AlertDescription>{words.off}</AlertDescription>
      </Alert>
    );
  } else if (route.kind === 'sign-in') {
    body = <SignIn words={words} next={route.next} oidc={offered.oidc} />;
  } else if (route.kind === 'sign-up') {
    body = <SignUp words={words} next={route.next} />;
  } else if (route.kind === 'forgot') {
    body = <Forgot words={words} />;
  } else if (route.kind === 'reset') {
    body = <Reset words={words} token={route.token} expired={route.expired} />;
  } else if (session === null || session === undefined) {
    go(`/account/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
    body = null;
  } else if (route.kind === 'invitation') {
    body = <Invitation words={words} id={route.id} />;
  } else if (route.kind === 'form') {
    body = <FormEditor workspace={route.workspace} id={route.id} locale={locale} />;
  } else if (route.kind === 'responses') {
    body = <Responses workspace={route.workspace} id={route.id} locale={locale} />;
  } else {
    body = <Home words={words} session={session} locale={locale} />;
  }

  return (
    <main
      className={`mx-auto flex min-h-screen w-full flex-col gap-8 px-4 py-8 sm:py-12 ${route.kind === 'form' || route.kind === 'responses' ? 'max-w-6xl' : 'max-w-2xl'}`}
    >
      <header className="flex items-center justify-between gap-4">
        <a href="/account" className="flex min-w-0 items-center gap-3">
          {identity.logo ? <img src={identity.logo} alt="" className="h-9 w-auto max-w-40 object-contain" /> : null}
          <span className="truncate text-base font-semibold">{text(identity.name, locale)}</span>
        </a>
        <div className="flex items-center gap-1">
          {session ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                void auth.signOut().then(() => {
                  go('/account/sign-in');
                });
              }}
            >
              {words.signOut}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="link"
            lang={locale === 'en' ? 'fr' : 'en'}
            onClick={() => {
              setLocale(locale === 'en' ? 'fr' : 'en');
            }}
          >
            {words.language}
          </Button>
        </div>
      </header>
      {identity.freePlan ? (
        <Alert role="status">
          <AlertDescription>{FREE_PLAN[locale]}</AlertDescription>
        </Alert>
      ) : null}
      {body}
    </main>
  );
}
