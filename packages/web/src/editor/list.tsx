/** The workspace's forms, with a button that starts a new one (DNK-97). */
import { contractOf, newDraft, type Locale, type Unsupported } from '@donka/fieldkit-core';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@donka/fieldkit-ui/components/table';
import { useEffect, useRef, useState } from 'react';
import { Notice, type Stored, type Summary, call, editorPath, formsPath, titleText } from './shared.tsx';
import { WORDS } from './words.ts';

/** The workspace's forms, with a button that starts a new one. */
export function FormsList({ workspace, locale }: { workspace: string; locale: Locale }) {
  const words = WORDS[locale];
  const [forms, setForms] = useState<Summary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void call<{ forms: Summary[] }>(formsPath(workspace)).then((reply) => {
      setForms(reply.data?.forms ?? []);
      setFailed(reply.data === null);
    });
  }, [workspace]);

  const upload = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<{ id: string; unsupported: Unsupported[] } | null>(null);
  const [importRefused, setImportRefused] = useState(false);

  async function importFile(file: File) {
    setImporting(true);
    setImportRefused(false);
    setImported(null);
    try {
      const response = await fetch(`${formsPath(workspace)}/import`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
      });
      const value = (await response.json().catch(() => null)) as {
        form?: Stored;
        unsupported?: Unsupported[];
      } | null;
      if (!response.ok || value?.form === undefined) {
        setImportRefused(true);
        return;
      }
      const unsupported = value.unsupported ?? [];
      if (unsupported.length === 0) {
        window.location.assign(editorPath(workspace, value.form.id));
        return;
      }
      setImported({ id: value.form.id, unsupported });
      const reply = await call<{ forms: Summary[] }>(formsPath(workspace));
      setForms(reply.data?.forms ?? forms);
    } catch {
      setImportRefused(true);
    } finally {
      setImporting(false);
    }
  }

  async function create() {
    const key = `form-${Math.random().toString(36).slice(2, 8)}`;
    const reply = await call<Stored>(formsPath(workspace), 'POST', {
      key,
      contract: contractOf(newDraft(words.untitled)),
    });
    if (reply.data === null) {
      setFailed(true);
      return;
    }
    window.location.assign(editorPath(workspace, reply.data.id));
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{words.forms}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={upload}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            tabIndex={-1}
            aria-label={words.importForm}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file !== undefined) {
                void importFile(file);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={importing}
            onClick={() => {
              upload.current?.click();
            }}
          >
            {importing ? words.importing : words.importForm}
          </Button>
          <Button type="button" onClick={() => void create()}>
            {words.newForm}
          </Button>
        </div>
      </div>
      {failed ? <Notice tone="alert">{words.failed}</Notice> : null}
      {importRefused ? <Notice tone="alert">{words.importRefused}</Notice> : null}
      {imported === null ? null : (
        <Notice>
          <span>{words.importedPartly(imported.unsupported.length)}</span>
          <ul className="my-2 list-disc pl-5">
            {imported.unsupported.map((entry, index) => (
              <li key={index}>
                <span className="font-medium">{entry.name}</span> ({words.sheetRow(entry.sheet, entry.row)}):{' '}
                {entry.what}
              </li>
            ))}
          </ul>
          <a className="underline" href={editorPath(workspace, imported.id)}>
            {words.openImported}
          </a>
        </Notice>
      )}
      {forms === null ? <p className="text-muted-foreground">{words.loading}</p> : null}
      {forms?.length === 0 ? <p className="text-muted-foreground">{words.noForms}</p> : null}
      {forms !== null && forms.length > 0 ? (
        <Card>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{words.form}</TableHead>
                  <TableHead>{words.state}</TableHead>
                  <TableHead className="sr-only">{words.edit}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {forms.map((form) => {
                  const title = titleText(form.title, locale, form.key);
                  return (
                    <TableRow key={form.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{title}</span>
                          <span className="text-sm text-muted-foreground">/f/{form.key}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          {form.version === null ? (
                            <Badge variant="secondary">{words.draft}</Badge>
                          ) : (
                            <Badge>{words.publishedVersion(form.version)}</Badge>
                          )}
                          {form.version === null ? null : (
                            <a
                              className="text-sm underline"
                              href={`${editorPath(workspace, form.id)}/responses`}
                              aria-label={`${words.responsesLink(form.responses)} · ${title}`}
                            >
                              {words.responsesLink(form.responses)}
                            </a>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost">
                          <a href={editorPath(workspace, form.id)} aria-label={words.editLabel(title)}>
                            {words.edit}
                          </a>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
