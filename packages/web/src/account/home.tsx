/** The signed-in home: the person's workspaces, their members and their forms (DNK-96, DNK-97). */
import { type Locale } from '@donka/fieldkit-core';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldGroup, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@donka/fieldkit-ui/components/table';
import { useForm } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
import { FormsList } from '../editor.tsx';
import { SecondStep } from '../second-step.tsx';
import { WorkspaceBrand } from '../workspace-brand.tsx';
import { WorkspaceDomains } from '../workspace-domains.tsx';
import { Notice, ROLE_NAMES, type RoleName, type Session, asRole, auth, problem } from './shared.tsx';
import { TextField, email, required } from './sign-in.tsx';
import { type Words } from './words.ts';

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

export function Home({ words, session, locale }: { words: Words; session: Session; locale: Locale }) {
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
