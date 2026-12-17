/**
 * The form owner's side of Fieldkit (DNK-96): sign up, sign in with a password or the
 * organisation's provider, reset a forgotten password, accept an invitation, manage the
 * workspace's members, and build its forms (DNK-97). People who answer a form never come here.
 */
import { text, type Locale } from '@donka/fieldkit-core';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@donka/fieldkit-ui/components/table';
import { useForm } from '@tanstack/react-form';
import { createAuthClient } from 'better-auth/client';
import { organizationClient, twoFactorClient } from 'better-auth/client/plugins';
import { useEffect, useState, type ReactNode } from 'react';

import { applyAppearance, brand, FIELDKIT, FREE_PLAN, type BrandSummary } from './brand.ts';
import { FormEditor, FormsList } from './editor.tsx';
import { Responses } from './responses.tsx';
import { SecondStep } from './second-step.tsx';
import { WorkspaceBrand } from './workspace-brand.tsx';
import { WorkspaceDomains } from './workspace-domains.tsx';

export const auth = createAuthClient({ basePath: '/api/auth', plugins: [organizationClient(), twoFactorClient()] });

/** The roles fieldkit-server defines: owners manage the workspace, editors work on its forms. */
export const ROLE_NAMES = ['owner', 'editor'] as const;
export type RoleName = (typeof ROLE_NAMES)[number];
// The client only names the server's roles; it types them as Better Auth's defaults.
const asRole = (role: RoleName) => role as 'owner';

export const MIN_PASSWORD = 12;

const WORDS = {
  en: {
    language: 'Français',
    loading: 'Loading…',
    off: 'Sign-in is not offered on this server.',
    signIn: 'Sign in',
    stepCode: 'Code from your authenticator app, or a backup code',
    stepHint: 'Your account asks for a second step.',
    verify: 'Continue',
    wrongCode: 'That code is not right. Codes change every 30 seconds.',
    signUp: 'Create an account',
    signOut: 'Sign out',
    name: 'Your name',
    email: 'Email',
    password: 'Password',
    newPassword: 'New password',
    passwordHint: `At least ${String(MIN_PASSWORD)} characters.`,
    forgot: 'Forgot your password?',
    noAccount: 'No account yet?',
    haveAccount: 'Already have an account?',
    with: (provider: string) => `Sign in with ${provider}`,
    or: 'or',
    wrong: 'This email and password do not match an account.',
    exists: 'An account already uses this email. Sign in instead.',
    tooMany: 'Too many attempts. Wait a minute and try again.',
    failed: 'That did not work. Try again.',
    required: 'Required.',
    shortPassword: `At least ${String(MIN_PASSWORD)} characters.`,
    badEmail: 'Enter an email address.',
    forgotTitle: 'Reset your password',
    forgotHint: 'We will email you a link to choose a new password.',
    send: 'Send the link',
    sent: 'If an account uses this address, a link is on its way. It works for one hour.',
    resetTitle: 'Choose a new password',
    save: 'Save the password',
    resetDone: 'Your password is changed. Sign in with it; other devices were signed out.',
    resetExpired: 'This link has expired or was already used. Ask for a new one.',
    invitation: 'Invitation',
    join: (workspace: string) => `Join ${workspace}`,
    joinAs: (role: string) => `You are invited as ${role}.`,
    accept: 'Accept the invitation',
    decline: 'Decline',
    signInFirst: 'Sign in or create an account with the email the invitation was sent to.',
    invitationGone: 'This invitation is no longer valid. Ask the workspace’s owner for a new one.',
    newWorkspace: 'Name your workspace',
    newWorkspaceHint: 'Forms belong to a workspace; you can invite colleagues to it.',
    workspaceName: 'Workspace name',
    create: 'Create the workspace',
    members: 'Members',
    member: 'Member',
    role: 'Role',
    roles: { owner: 'Owner', editor: 'Editor' } as Record<string, string>,
    you: 'you',
    remove: 'Remove',
    removeLabel: (who: string) => `Remove ${who}`,
    roleLabel: (who: string) => `Role of ${who}`,
    invite: 'Invite',
    inviteTitle: 'Invite a colleague',
    invited: (email: string) => `Invitation sent to ${email}.`,
    pending: 'Invitations waiting for an answer',
    cancel: 'Cancel',
    cancelLabel: (email: string) => `Cancel the invitation to ${email}`,
    lastOwner: 'A workspace keeps at least one owner.',
    signedInAs: (email: string) => `Signed in as ${email}`,
  },
  fr: {
    language: 'English',
    loading: 'Chargement…',
    off: 'La connexion n’est pas proposée sur ce serveur.',
    signIn: 'Se connecter',
    stepCode: 'Code de votre application d’authentification, ou un code de secours',
    stepHint: 'Votre compte demande une seconde étape.',
    verify: 'Continuer',
    wrongCode: 'Ce code n’est pas le bon. Les codes changent toutes les 30 secondes.',
    signUp: 'Créer un compte',
    signOut: 'Se déconnecter',
    name: 'Votre nom',
    email: 'E-mail',
    password: 'Mot de passe',
    newPassword: 'Nouveau mot de passe',
    passwordHint: `Au moins ${String(MIN_PASSWORD)} caractères.`,
    forgot: 'Mot de passe oublié ?',
    noAccount: 'Pas encore de compte ?',
    haveAccount: 'Déjà un compte ?',
    with: (provider: string) => `Se connecter avec ${provider}`,
    or: 'ou',
    wrong: 'Cet e-mail et ce mot de passe ne correspondent à aucun compte.',
    exists: 'Un compte utilise déjà cet e-mail. Connectez-vous plutôt.',
    tooMany: 'Trop de tentatives. Patientez une minute puis réessayez.',
    failed: 'Cela n’a pas fonctionné. Réessayez.',
    required: 'Obligatoire.',
    shortPassword: `Au moins ${String(MIN_PASSWORD)} caractères.`,
    badEmail: 'Saisissez une adresse e-mail.',
    forgotTitle: 'Réinitialiser votre mot de passe',
    forgotHint: 'Nous vous enverrons par e-mail un lien pour choisir un nouveau mot de passe.',
    send: 'Envoyer le lien',
    sent: 'Si un compte utilise cette adresse, un lien est en route. Il est valable une heure.',
    resetTitle: 'Choisissez un nouveau mot de passe',
    save: 'Enregistrer le mot de passe',
    resetDone: 'Votre mot de passe est changé. Connectez-vous avec ; vos autres appareils ont été déconnectés.',
    resetExpired: 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.',
    invitation: 'Invitation',
    join: (workspace: string) => `Rejoindre ${workspace}`,
    joinAs: (role: string) => `Vous êtes invité comme ${role.toLowerCase()}.`,
    accept: 'Accepter l’invitation',
    decline: 'Refuser',
    signInFirst: 'Connectez-vous ou créez un compte avec l’e-mail qui a reçu l’invitation.',
    invitationGone: 'Cette invitation n’est plus valable. Demandez-en une nouvelle au propriétaire de l’espace.',
    newWorkspace: 'Nommez votre espace de travail',
    newWorkspaceHint: 'Les formulaires appartiennent à un espace de travail ; vous pouvez y inviter vos collègues.',
    workspaceName: 'Nom de l’espace de travail',
    create: 'Créer l’espace de travail',
    members: 'Membres',
    member: 'Membre',
    role: 'Rôle',
    roles: { owner: 'Propriétaire', editor: 'Éditeur' } as Record<string, string>,
    you: 'vous',
    remove: 'Retirer',
    removeLabel: (who: string) => `Retirer ${who}`,
    roleLabel: (who: string) => `Rôle de ${who}`,
    invite: 'Inviter',
    inviteTitle: 'Inviter un collègue',
    invited: (email: string) => `Invitation envoyée à ${email}.`,
    pending: 'Invitations en attente de réponse',
    cancel: 'Annuler',
    cancelLabel: (email: string) => `Annuler l’invitation de ${email}`,
    lastOwner: 'Un espace de travail garde au moins un propriétaire.',
    signedInAs: (email: string) => `Connecté en tant que ${email}`,
  },
};

type Words = (typeof WORDS)['en'];

export type AccountRoute =
  | { kind: 'home' }
  | { kind: 'sign-in'; next: string }
  | { kind: 'sign-up'; next: string }
  | { kind: 'forgot' }
  | { kind: 'reset'; token: string; expired: boolean }
  | { kind: 'invitation'; id: string }
  | { kind: 'form'; workspace: string; id: string }
  | { kind: 'responses'; workspace: string; id: string };

/** Where to go after signing in: only a page of this area, never another site. */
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

/** The message for an error Better Auth answers with. */
function problem(error: { status: number; code?: string | undefined } | null, words: Words): string | null {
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

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function initialLocale(): Locale {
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

function go(path: string): void {
  window.location.assign(path);
}

interface Session {
  user: { id: string; name: string; email: string; twoFactorEnabled?: boolean | null };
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

function Notice({ children, tone = 'status' }: { children: ReactNode; tone?: 'status' | 'alert' }) {
  return (
    <Alert role={tone} variant={tone === 'alert' ? 'destructive' : 'default'}>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** A text field of a TanStack form, with its label and its first error. */
function TextField({
  field,
  label,
  type = 'text',
  autoComplete,
  hint,
}: {
  field: {
    name: string;
    state: { value: string; meta: { isTouched: boolean; errors: unknown[] } };
    handleChange: (value: string) => void;
    handleBlur: () => void;
  };
  label: string;
  type?: string;
  autoComplete?: string;
  hint?: string;
}) {
  const shown = field.state.meta.isTouched ? field.state.meta.errors.filter((error) => typeof error === 'string') : [];
  return (
    <Field data-invalid={shown.length > 0}>
      <FieldLabel htmlFor={field.name}>{label}</FieldLabel>
      <Input
        id={field.name}
        name={field.name}
        type={type}
        autoComplete={autoComplete}
        value={field.state.value}
        aria-invalid={shown.length > 0}
        aria-describedby={hint ? `${field.name}-hint` : undefined}
        onBlur={field.handleBlur}
        onChange={(event) => {
          field.handleChange(event.target.value);
        }}
      />
      {hint && shown.length === 0 ? (
        <p id={`${field.name}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {shown.length > 0 ? <FieldError>{shown[0] as string}</FieldError> : null}
    </Field>
  );
}

const required =
  (words: Words) =>
  ({ value }: { value: string }) =>
    value.trim() === '' ? words.required : undefined;
const email =
  (words: Words) =>
  ({ value }: { value: string }) =>
    EMAIL.test(value.trim()) ? undefined : words.badEmail;
const password =
  (words: Words) =>
  ({ value }: { value: string }) =>
    value.length >= MIN_PASSWORD ? undefined : words.shortPassword;

function SignIn({ words, next, oidc }: { words: Words; next: string; oidc: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(false);
  const form = useForm({
    defaultValues: { email: '', password: '' },
    onSubmit: async ({ value }) => {
      const { data, error: refused } = await auth.signIn.email({ email: value.email.trim(), password: value.password });
      if (refused) {
        setError(problem(refused, words));
      } else if ('twoFactorRedirect' in data) {
        setError(null);
        setStep(true);
      } else {
        go(next);
      }
    },
  });
  if (step) {
    return <SecondStepCode words={words} next={next} />;
  }
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{words.signIn}</h1>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      {oidc ? (
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void auth.signIn.social({ provider: 'oidc', callbackURL: next });
            }}
          >
            {words.with(oidc)}
          </Button>
          <p className="text-center text-sm text-muted-foreground">{words.or}</p>
        </>
      ) : null}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <FieldGroup>
          <form.Field name="email" validators={{ onBlur: email(words), onSubmit: email(words) }}>
            {(field) => <TextField field={field} label={words.email} type="email" autoComplete="email" />}
          </form.Field>
          <form.Field name="password" validators={{ onSubmit: required(words) }}>
            {(field) => (
              <TextField field={field} label={words.password} type="password" autoComplete="current-password" />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(submitting) => (
              <Button type="submit" disabled={submitting}>
                {words.signIn}
              </Button>
            )}
          </form.Subscribe>
        </FieldGroup>
      </form>
      <div className="flex flex-col gap-2 text-sm">
        <a className="text-primary underline-offset-4 hover:underline" href="/account/forgot">
          {words.forgot}
        </a>
        <p>
          {words.noAccount}{' '}
          <a
            className="text-primary underline-offset-4 hover:underline"
            href={`/account/sign-up?next=${encodeURIComponent(next)}`}
          >
            {words.signUp}
          </a>
        </p>
      </div>
    </section>
  );
}

/** The second sign-in step: a code from the authenticator app, or one of the backup codes. */
function SecondStepCode({ words, next }: { words: Words; next: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{words.signIn}</h1>
      <p className="text-sm text-muted-foreground">{words.stepHint}</p>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const value = code.trim();
          setBusy(true);
          // An app's code is six digits; a backup code is longer.
          void (
            /^\d{6}$/.test(value)
              ? auth.twoFactor.verifyTotp({ code: value })
              : auth.twoFactor.verifyBackupCode({ code: value })
          ).then(({ error: refused }) => {
            setBusy(false);
            if (refused) {
              setError(words.wrongCode);
            } else {
              go(next);
            }
          });
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="sign-in-code">{words.stepCode}</FieldLabel>
            <Input
              id="sign-in-code"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
          </Field>
          <Button type="submit" disabled={busy || code.trim() === ''}>
            {words.verify}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
}

function SignUp({ words, next }: { words: Words; next: string }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: '', email: '', password: '' },
    onSubmit: async ({ value }) => {
      const { error: refused } = await auth.signUp.email({
        name: value.name.trim(),
        email: value.email.trim(),
        password: value.password,
      });
      if (refused) {
        setError(problem(refused, words));
      } else {
        go(next);
      }
    },
  });
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{words.signUp}</h1>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <FieldGroup>
          <form.Field name="name" validators={{ onSubmit: required(words) }}>
            {(field) => <TextField field={field} label={words.name} autoComplete="name" />}
          </form.Field>
          <form.Field name="email" validators={{ onBlur: email(words), onSubmit: email(words) }}>
            {(field) => <TextField field={field} label={words.email} type="email" autoComplete="email" />}
          </form.Field>
          <form.Field name="password" validators={{ onBlur: password(words), onSubmit: password(words) }}>
            {(field) => (
              <TextField
                field={field}
                label={words.password}
                type="password"
                autoComplete="new-password"
                hint={words.passwordHint}
              />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(submitting) => (
              <Button type="submit" disabled={submitting}>
                {words.signUp}
              </Button>
            )}
          </form.Subscribe>
        </FieldGroup>
      </form>
      <p className="text-sm">
        {words.haveAccount}{' '}
        <a
          className="text-primary underline-offset-4 hover:underline"
          href={`/account/sign-in?next=${encodeURIComponent(next)}`}
        >
          {words.signIn}
        </a>
      </p>
    </section>
  );
}

function Forgot({ words }: { words: Words }) {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { email: '' },
    onSubmit: async ({ value }) => {
      const { error: refused } = await auth.requestPasswordReset({
        email: value.email.trim(),
        redirectTo: `${window.location.origin}/account/reset`,
      });
      setError(problem(refused, words));
      setSent(refused === null);
    },
  });
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{words.forgotTitle}</h1>
        <p className="text-muted-foreground">{words.forgotHint}</p>
      </div>
      {sent ? (
        <Notice>{words.sent}</Notice>
      ) : (
        <>
          {error ? <Notice tone="alert">{error}</Notice> : null}
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void form.handleSubmit();
            }}
          >
            <FieldGroup>
              <form.Field name="email" validators={{ onBlur: email(words), onSubmit: email(words) }}>
                {(field) => <TextField field={field} label={words.email} type="email" autoComplete="email" />}
              </form.Field>
              <Button type="submit">{words.send}</Button>
            </FieldGroup>
          </form>
        </>
      )}
      <a className="text-sm text-primary underline-offset-4 hover:underline" href="/account/sign-in">
        {words.signIn}
      </a>
    </section>
  );
}

function Reset({ words, token, expired }: { words: Words; token: string; expired: boolean }) {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(expired || token === '' ? words.resetExpired : null);
  const form = useForm({
    defaultValues: { password: '' },
    onSubmit: async ({ value }) => {
      const { error: refused } = await auth.resetPassword({ newPassword: value.password, token });
      setError(problem(refused, words));
      setDone(refused === null);
    },
  });
  if (done) {
    return (
      <section className="flex flex-col gap-6">
        <Notice>{words.resetDone}</Notice>
        <Button
          type="button"
          onClick={() => {
            go('/account/sign-in');
          }}
        >
          {words.signIn}
        </Button>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{words.resetTitle}</h1>
      {error ? (
        <>
          <Notice tone="alert">{error}</Notice>
          <a className="text-sm text-primary underline-offset-4 hover:underline" href="/account/forgot">
            {words.forgotTitle}
          </a>
        </>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FieldGroup>
            <form.Field name="password" validators={{ onBlur: password(words), onSubmit: password(words) }}>
              {(field) => (
                <TextField
                  field={field}
                  label={words.newPassword}
                  type="password"
                  autoComplete="new-password"
                  hint={words.passwordHint}
                />
              )}
            </form.Field>
            <Button type="submit">{words.save}</Button>
          </FieldGroup>
        </form>
      )}
    </section>
  );
}

function Invitation({ words, id }: { words: Words; id: string }) {
  const [invitation, setInvitation] = useState<{ organizationName: string; role: string } | null | undefined>(
    undefined,
  );
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void auth.organization.getInvitation({ query: { id } }).then(({ data }) => {
      setInvitation(data ?? null);
    });
  }, [id]);
  if (invitation === undefined) {
    return <p className="text-muted-foreground">{words.loading}</p>;
  }
  if (invitation === null) {
    return (
      <section className="flex flex-col gap-4">
        <Notice tone="alert">{words.invitationGone}</Notice>
        <p className="text-sm text-muted-foreground">{words.signInFirst}</p>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{words.invitation}</p>
        <h1 className="text-2xl font-semibold">{words.join(invitation.organizationName)}</h1>
        <p>{words.joinAs(words.roles[invitation.role] ?? invitation.role)}</p>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          onClick={() => {
            void auth.organization.acceptInvitation({ invitationId: id }).then(async ({ data, error: refused }) => {
              if (refused) {
                setError(problem(refused, words) ?? words.failed);
                return;
              }
              await auth.organization.setActive({ organizationId: data.member.organizationId });
              go('/account');
            });
          }}
        >
          {words.accept}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void auth.organization.rejectInvitation({ invitationId: id }).then(() => {
              go('/account');
            });
          }}
        >
          {words.decline}
        </Button>
      </div>
    </section>
  );
}

interface Workspace {
  id: string;
  name: string;
  members: { id: string; role: string; userId: string; user: { name: string; email: string } }[];
  invitations: { id: string; email: string; role: string; status: string }[];
}

function slugOf(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'workspace'}-${Math.random().toString(36).slice(2, 8)}`;
}

function Home({ words, session, locale }: { words: Words; session: Session; locale: Locale }) {
  const [workspace, setWorkspace] = useState<Workspace | null | undefined>(undefined);
  const [notice, setNotice] = useState<{ text: string; tone: 'status' | 'alert' } | null>(null);

  async function load() {
    const { data: list } = await auth.organization.list();
    const first = list?.[0];
    if (first === undefined) {
      setWorkspace(null);
      return;
    }
    const { data } = await auth.organization.getFullOrganization({ query: { organizationId: first.id } });
    setWorkspace(data ?? null);
  }

  useEffect(() => {
    void load();
  }, []);

  if (workspace === undefined) {
    return <p className="text-muted-foreground">{words.loading}</p>;
  }
  if (workspace === null) {
    return <NewWorkspace words={words} onCreated={load} />;
  }

  const me = workspace.members.find((member) => member.userId === session.user.id);
  const owner = me?.role === 'owner';
  const pending = workspace.invitations.filter((invitation) => invitation.status === 'pending');

  async function act(result: Promise<{ error: { status: number; code?: string | undefined } | null }>, done?: string) {
    const { error } = await result;
    setNotice(
      error
        ? { text: problem(error, words) ?? words.failed, tone: 'alert' }
        : done
          ? { text: done, tone: 'status' }
          : null,
    );
    await load();
  }

  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{workspace.name}</h1>
        <p className="text-sm text-muted-foreground">{words.signedInAs(session.user.email)}</p>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

      <FormsList workspace={workspace.id} locale={locale} />

      <WorkspaceBrand workspace={workspace.id} name={workspace.name} locale={locale} />

      <WorkspaceDomains workspace={workspace.id} locale={locale} />

      <SecondStep enabled={session.user.twoFactorEnabled === true} locale={locale} />

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{words.members}</h2>
        <Card>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{words.member}</TableHead>
                  <TableHead>{words.role}</TableHead>
                  {owner ? <TableHead className="sr-only">{words.remove}</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {workspace.members.map((member) => {
                  const who = member.user.name || member.user.email;
                  const self = member.userId === session.user.id;
                  return (
                    <TableRow key={member.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">
                            {who} {self ? <Badge variant="secondary">{words.you}</Badge> : null}
                          </span>
                          <span className="text-sm text-muted-foreground">{member.user.email}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {owner && !self ? (
                          <Select
                            value={member.role}
                            onValueChange={(role) => {
                              void act(
                                auth.organization.updateMemberRole({
                                  memberId: member.id,
                                  role: asRole(role as RoleName),
                                  organizationId: workspace.id,
                                }),
                              );
                            }}
                          >
                            <SelectTrigger aria-label={words.roleLabel(who)} className="w-36">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLE_NAMES.map((role) => (
                                <SelectItem key={role} value={role}>
                                  {words.roles[role]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          (words.roles[member.role] ?? member.role)
                        )}
                      </TableCell>
                      {owner ? (
                        <TableCell className="text-right">
                          {self ? null : (
                            <Button
                              type="button"
                              variant="ghost"
                              aria-label={words.removeLabel(who)}
                              onClick={() => {
                                void act(
                                  auth.organization.removeMember({
                                    memberIdOrEmail: member.id,
                                    organizationId: workspace.id,
                                  }),
                                );
                              }}
                            >
                              {words.remove}
                            </Button>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {owner ? (
        <Invite
          words={words}
          onInvite={(address, role) =>
            act(
              auth.organization.inviteMember({ email: address, role: asRole(role), organizationId: workspace.id }),
              words.invited(address),
            )
          }
        />
      ) : null}

      {owner && pending.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{words.pending}</h2>
          <ul className="flex flex-col gap-2">
            {pending.map((invitation) => (
              <li key={invitation.id} className="flex items-center justify-between gap-3">
                <span>
                  {invitation.email} · {words.roles[invitation.role] ?? invitation.role}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={words.cancelLabel(invitation.email)}
                  onClick={() => {
                    void act(auth.organization.cancelInvitation({ invitationId: invitation.id }));
                  }}
                >
                  {words.cancel}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function NewWorkspace({ words, onCreated }: { words: Words; onCreated: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name: '' },
    onSubmit: async ({ value }) => {
      const name = value.name.trim();
      const { data, error: refused } = await auth.organization.create({ name, slug: slugOf(name) });
      if (refused) {
        setError(problem(refused, words) ?? words.failed);
        return;
      }
      await auth.organization.setActive({ organizationId: data.id });
      await onCreated();
    },
  });
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{words.newWorkspace}</h1>
        <p className="text-muted-foreground">{words.newWorkspaceHint}</p>
      </div>
      {error ? <Notice tone="alert">{error}</Notice> : null}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <FieldGroup>
          <form.Field name="name" validators={{ onSubmit: required(words) }}>
            {(field) => <TextField field={field} label={words.workspaceName} autoComplete="organization" />}
          </form.Field>
          <Button type="submit">{words.create}</Button>
        </FieldGroup>
      </form>
    </section>
  );
}

function Invite({ words, onInvite }: { words: Words; onInvite: (email: string, role: RoleName) => Promise<void> }) {
  const form = useForm({
    defaultValues: { email: '', role: 'editor' as RoleName },
    onSubmit: async ({ value, formApi }) => {
      await onInvite(value.email.trim(), value.role);
      formApi.reset();
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{words.inviteTitle}</h2>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <FieldGroup>
          <form.Field name="email" validators={{ onSubmit: email(words) }}>
            {(field) => <TextField field={field} label={words.email} type="email" autoComplete="off" />}
          </form.Field>
          <form.Field name="role">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="invite-role">{words.role}</FieldLabel>
                <Select
                  value={field.state.value}
                  onValueChange={(role) => {
                    field.handleChange(role as RoleName);
                  }}
                >
                  <SelectTrigger id="invite-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_NAMES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {words.roles[role]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </form.Field>
          <Button type="submit">{words.invite}</Button>
        </FieldGroup>
      </form>
    </div>
  );
}
