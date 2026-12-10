/**
 * A form's responses (DNK-98): a table whose columns are the form's questions, filtered by the day
 * they came and searched by reference, one response opened in full and deleted if need be, and a
 * CSV export of what the filter shows. The server audits each reading, export and deletion.
 */
import { readContract, text, type Answer, type FormField, type Locale } from '@donka/fieldkit-core';
import { answerText } from '@donka/fieldkit-react';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@donka/fieldkit-ui/components/table';
import { useEffect, useMemo, useRef, useState } from 'react';

import { call, editorPath, formsPath, Notice } from './editor.tsx';

const WORDS = {
  en: {
    title: 'Responses',
    back: 'Back to the form',
    loading: 'Loading…',
    failed: 'That did not work. Try again.',
    notFound: 'This form does not exist, or you cannot read its responses.',
    none: 'No response yet.',
    noMatch: 'No response matches.',
    from: 'Received from',
    to: 'Received until',
    reference: 'Reference',
    search: 'Search',
    clear: 'Clear',
    export: 'Export as CSV',
    received: 'Received',
    consented: 'Consent given',
    version: 'Version',
    open: (reference: string) => `Open ${reference}`,
    close: 'Close',
    remove: 'Delete this response',
    confirmRemove: (reference: string) => `Delete the response ${reference}? This cannot be undone.`,
    removed: (reference: string) => `The response ${reference} was deleted.`,
    count: (shown: number, total: number) => `${String(shown)} of ${String(total)} responses`,
    previous: 'Previous',
    next: 'Next',
    unanswered: '—',
    yes: 'Yes',
    no: 'No',
  },
  fr: {
    title: 'Réponses',
    back: 'Retour au formulaire',
    loading: 'Chargement…',
    failed: 'Cela n’a pas fonctionné. Réessayez.',
    notFound: 'Ce formulaire n’existe pas, ou vous ne pouvez pas lire ses réponses.',
    none: 'Aucune réponse pour l’instant.',
    noMatch: 'Aucune réponse ne correspond.',
    from: 'Reçues à partir du',
    to: 'Reçues jusqu’au',
    reference: 'Référence',
    search: 'Rechercher',
    clear: 'Effacer',
    export: 'Exporter en CSV',
    received: 'Reçue le',
    consented: 'Consentement donné le',
    version: 'Version',
    open: (reference: string) => `Ouvrir ${reference}`,
    close: 'Fermer',
    remove: 'Supprimer cette réponse',
    confirmRemove: (reference: string) => `Supprimer la réponse ${reference} ? Cette action est définitive.`,
    removed: (reference: string) => `La réponse ${reference} a été supprimée.`,
    count: (shown: number, total: number) => `${String(shown)} sur ${String(total)} réponses`,
    previous: 'Précédentes',
    next: 'Suivantes',
    unanswered: '—',
    yes: 'Oui',
    no: 'Non',
  },
};

type Words = (typeof WORDS)['en'];

interface StoredResponse {
  id: string;
  reference: string;
  version: number;
  receivedAt: string;
  answers: Record<string, unknown>;
  consent?: { at: string; text: { en: string; fr: string } } | null;
}

interface Listed {
  total: number;
  responses: StoredResponse[];
  contract: Record<string, unknown> | null;
}

interface Filter {
  from: string;
  to: string;
  reference: string;
}

const PAGE = 50;

function queryOf(filter: Filter, offset?: number): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filter) as [keyof Filter, string][]) {
    if (value.trim() !== '') {
      query.set(name, value.trim());
    }
  }
  if (offset !== undefined) {
    query.set('limit', String(PAGE));
    query.set('offset', String(offset));
  }
  const built = query.toString();
  return built === '' ? '' : `?${built}`;
}

function when(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function isAnswer(value: unknown): value is Answer {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    (Array.isArray(value) && value.every((one) => typeof one === 'string' || typeof one === 'number'))
  );
}

/** An answer as the form showed its choices, or as it was given. */
function shown(field: FormField | undefined, value: unknown, locale: Locale, words: Words): string {
  if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) {
    return words.unanswered;
  }
  if (typeof value === 'boolean' && (field === undefined || field.options.length === 0)) {
    return value ? words.yes : words.no;
  }
  if (field !== undefined && isAnswer(value)) {
    return answerText(field, value, locale);
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function Responses({ workspace, id, locale }: { workspace: string; id: string; locale: Locale }) {
  const words = WORDS[locale];
  const [filter, setFilter] = useState<Filter>({ from: '', to: '', reference: '' });
  const [applied, setApplied] = useState<Filter>(filter);
  const [offset, setOffset] = useState(0);
  const [listed, setListed] = useState<Listed | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<StoredResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  const path = `${formsPath(workspace)}/${encodeURIComponent(id)}/responses`;

  async function load(using: Filter, from: number) {
    const reply = await call<Listed>(`${path}${queryOf(using, from)}`);
    if (reply.status === 404 || reply.status === 403) {
      setListed(null);
      return;
    }
    setFailed(reply.data === null);
    if (reply.data !== null) {
      setListed(reply.data);
    }
  }

  useEffect(() => {
    void load(applied, offset);
    // Loaded again when the applied filter or the page changes.
  }, [applied, offset]);

  useEffect(() => {
    detail.current?.focus();
  }, [open]);

  const fields = useMemo(() => {
    if (!listed?.contract) {
      return [];
    }
    try {
      // In the order the form asks them, page by page.
      const form = readContract(listed.contract);
      const byPath = new Map(form.fields.map((field) => [field.path, field]));
      return form.steps.flatMap((step) => step.fields.flatMap((path) => byPath.get(path) ?? []));
    } catch {
      return [];
    }
  }, [listed?.contract]);

  if (listed === undefined) {
    return <p className="text-muted-foreground">{words.loading}</p>;
  }
  if (listed === null) {
    return (
      <section className="flex flex-col gap-4">
        <Notice tone="alert">{words.notFound}</Notice>
        <a className="underline" href="/account">
          {words.back}
        </a>
      </section>
    );
  }

  const byPath = new Map(fields.map((field) => [field.path, field]));
  const filtered = applied.from !== '' || applied.to !== '' || applied.reference !== '';

  async function openOne(response: StoredResponse) {
    setNotice(null);
    const reply = await call<StoredResponse>(`${path}/${encodeURIComponent(response.id)}`);
    if (reply.data === null) {
      setFailed(true);
      return;
    }
    setOpen(reply.data);
  }

  async function removeOne(response: StoredResponse) {
    if (!window.confirm(words.confirmRemove(response.reference))) {
      return;
    }
    const reply = await call<null>(`${path}/${encodeURIComponent(response.id)}`, 'DELETE');
    if (reply.status !== 204) {
      setFailed(true);
      return;
    }
    setOpen(null);
    setNotice(words.removed(response.reference));
    await load(applied, offset);
  }

  return (
    <section className="flex flex-col gap-6">
      <a className="text-sm underline" href={editorPath(workspace, id)}>
        {words.back}
      </a>
      <h1 className="text-2xl font-semibold">{words.title}</h1>
      {failed ? <Notice tone="alert">{words.failed}</Notice> : null}
      {notice ? <Notice>{notice}</Notice> : null}

      <form
        className="flex flex-wrap items-end gap-3"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setOffset(0);
          setApplied(filter);
        }}
      >
        <Field className="w-44">
          <FieldLabel htmlFor="responses-from">{words.from}</FieldLabel>
          <Input
            id="responses-from"
            type="date"
            value={filter.from}
            onChange={(event) => {
              setFilter({ ...filter, from: event.target.value });
            }}
          />
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor="responses-to">{words.to}</FieldLabel>
          <Input
            id="responses-to"
            type="date"
            value={filter.to}
            onChange={(event) => {
              setFilter({ ...filter, to: event.target.value });
            }}
          />
        </Field>
        <Field className="w-52">
          <FieldLabel htmlFor="responses-reference">{words.reference}</FieldLabel>
          <Input
            id="responses-reference"
            value={filter.reference}
            autoComplete="off"
            onChange={(event) => {
              setFilter({ ...filter, reference: event.target.value });
            }}
          />
        </Field>
        <Button type="submit">{words.search}</Button>
        {filtered ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              const empty = { from: '', to: '', reference: '' };
              setFilter(empty);
              setOffset(0);
              setApplied(empty);
            }}
          >
            {words.clear}
          </Button>
        ) : null}
        <Button asChild variant="outline" className="ms-auto">
          <a href={`${path}.csv${queryOf(applied)}`} download>
            {words.export}
          </a>
        </Button>
      </form>

      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        {listed.total === 0
          ? filtered
            ? words.noMatch
            : words.none
          : words.count(listed.responses.length, listed.total)}
      </p>

      {open ? (
        <Card ref={detail} tabIndex={-1} aria-labelledby="response-title" className="outline-none">
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="response-title" className="font-mono text-lg font-semibold">
                {open.reference}
              </h2>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setOpen(null);
                }}
              >
                {words.close}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {words.received} {when(open.receivedAt, locale)} · {words.version} {open.version}
            </p>
            {open.consent ? (
              <p className="text-sm text-muted-foreground">
                {words.consented} {when(open.consent.at, locale)}: « {text(open.consent.text, locale)} »
              </p>
            ) : null}
            <dl className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              {[...new Set([...fields.map((field) => field.path), ...Object.keys(open.answers)])].map((name) => {
                const field = byPath.get(name);
                return (
                  <div key={name} className="contents">
                    <dt className="font-medium">{field ? text(field.label, locale) : name}</dt>
                    <dd className="whitespace-pre-line text-muted-foreground">
                      {shown(field, open.answers[name], locale, words)}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <div>
              <Button type="button" variant="destructive" onClick={() => void removeOne(open)}>
                {words.remove}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {listed.responses.length > 0 ? (
        <Card>
          <CardContent className="overflow-x-auto px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{words.reference}</TableHead>
                  <TableHead>{words.received}</TableHead>
                  <TableHead>{words.version}</TableHead>
                  {fields.map((field) => (
                    <TableHead key={field.path}>{text(field.label, locale)}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {listed.responses.map((response) => (
                  <TableRow key={response.id}>
                    <TableCell>
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto p-0 font-mono"
                        aria-label={words.open(response.reference)}
                        onClick={() => void openOne(response)}
                      >
                        {response.reference}
                      </Button>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{when(response.receivedAt, locale)}</TableCell>
                    <TableCell>{response.version}</TableCell>
                    {fields.map((field) => (
                      <TableCell key={field.path} className="max-w-64 truncate">
                        {shown(field, response.answers[field.path], locale, words)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {listed.total > PAGE ? (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={offset === 0}
            onClick={() => {
              setOffset(Math.max(0, offset - PAGE));
            }}
          >
            {words.previous}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={offset + PAGE >= listed.total}
            onClick={() => {
              setOffset(offset + PAGE);
            }}
          >
            {words.next}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
