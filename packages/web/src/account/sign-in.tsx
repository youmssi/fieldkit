/** Signing in, the second step, signing up, a forgotten password and an invitation (DNK-96). */
import { Button } from '@donka/fieldkit-ui/components/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { useForm } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
import { EMAIL, MIN_PASSWORD, Notice, auth, go, problem } from './shared.tsx';
import { type Words } from './words.ts';

/** A text field of a TanStack form, with its label and its first error. */
export function TextField({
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

export const required =
  (words: Words) =>
  ({ value }: { value: string }) =>
    value.trim() === '' ? words.required : undefined;
export const email =
  (words: Words) =>
  ({ value }: { value: string }) =>
    EMAIL.test(value.trim()) ? undefined : words.badEmail;
export const password =
  (words: Words) =>
  ({ value }: { value: string }) =>
    value.length >= MIN_PASSWORD ? undefined : words.shortPassword;

export function SignIn({ words, next, oidc }: { words: Words; next: string; oidc: string | null }) {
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

export function SignUp({ words, next }: { words: Words; next: string }) {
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

export function Forgot({ words }: { words: Words }) {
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

export function Reset({ words, token, expired }: { words: Words; token: string; expired: boolean }) {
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

export function Invitation({ words, id }: { words: Words; id: string }) {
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
