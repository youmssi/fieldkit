/**
 * Fieldkit's form editor (DNK-97): a workspace's members build a form of pages and questions,
 * see it as respondents will, on a computer and on a phone, and publish it at its own address.
 * The draft is the contract itself (`contractOf` / `draftOf` in `@donka/fieldkit-core`), so the
 * preview, the public page and the server run the same checks.
 */
import { contractOf, draftOf, problemsOf, text, type Draft, type Locale } from '@donka/fieldkit-core';
import { Button } from '@donka/fieldkit-ui/components/button';
import { useEffect, useRef, useState } from 'react';
import { Pages } from './editor/pages.tsx';
import { Preview, Publish } from './editor/publish.tsx';
import { Retention, Settings } from './editor/settings.tsx';
import { Notice, type Stored, call, editorPath, formsPath, titleText } from './editor/shared.tsx';
import { WORDS } from './editor/words.ts';
export { call, editorPath, formsPath, Notice, titleText } from './editor/shared.tsx';
export { FormsList } from './editor/list.tsx';
export { editorWords } from './editor/words.ts';

/** What this device keeps of a draft not yet saved, against the server's version it started from. */
interface Kept {
  base: string;
  key: string;
  draft: Draft;
  retention?: number;
}

function readKept(id: string): Kept | null {
  try {
    const raw = localStorage.getItem(`fieldkit:editor:${id}`);
    return raw === null ? null : (JSON.parse(raw) as Kept);
  } catch {
    return null;
  }
}

function writeKept(id: string, kept: Kept | null): void {
  try {
    if (kept === null) {
      localStorage.removeItem(`fieldkit:editor:${id}`);
    } else {
      localStorage.setItem(`fieldkit:editor:${id}`, JSON.stringify(kept));
    }
  } catch {
    // Not kept on this device; the server still has the last save.
  }
}

type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed' | 'key-taken';

/** One form, opened in the editor. */
export function FormEditor({ workspace, id, locale }: { workspace: string; id: string; locale: Locale }) {
  const words = WORDS[locale];
  const [stored, setStored] = useState<Stored | null | undefined>(undefined);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [key, setKey] = useState('');
  const [retention, setRetention] = useState(365);
  const [state, setState] = useState<SaveState>('saved');
  const [restored, setRestored] = useState(false);
  const [published, setPublished] = useState(false);
  const [failed, setFailed] = useState(false);
  const base = useRef('');
  const path = `${formsPath(workspace)}/${encodeURIComponent(id)}`;

  useEffect(() => {
    void call<Stored>(path).then((reply) => {
      const form = reply.data;
      setStored(form);
      if (form === null) {
        return;
      }
      base.current = form.updatedAt;
      const opened = draftOf(form.contract);
      const kept = readKept(id);
      if (opened !== null && kept !== null && kept.base === form.updatedAt) {
        setDraft(kept.draft);
        setKey(kept.key);
        setRetention(kept.retention ?? form.retentionDays);
        setState('unsaved');
        setRestored(true);
      } else {
        writeKept(id, null);
        setDraft(opened);
        setKey(form.key);
        setRetention(form.retentionDays);
      }
    });
  }, [path, id]);

  function change(next: Draft, nextKey = key, days = retention) {
    setDraft(next);
    setKey(nextKey);
    setRetention(days);
    setState('unsaved');
    setPublished(false);
    writeKept(id, { base: base.current, key: nextKey, draft: next, retention: days });
  }

  // Saved a moment after the last change.
  useEffect(() => {
    if (state !== 'unsaved' || draft === null) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setState('saving');
      void call<Stored>(path, 'PUT', { contract: contractOf(draft), key, retentionDays: retention }).then((reply) => {
        if (reply.data !== null) {
          base.current = reply.data.updatedAt;
          setStored(reply.data);
          writeKept(id, null);
          setState('saved');
        } else {
          setState(reply.error === 'key_taken' ? 'key-taken' : 'failed');
        }
      });
    }, 800);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state, draft, key, retention, path, id]);

  if (stored === undefined) {
    return <p className="text-muted-foreground">{words.loading}</p>;
  }
  if (stored === null) {
    return (
      <section className="flex flex-col gap-4">
        <Notice tone="alert">{words.notFound}</Notice>
        <a className="underline" href="/account">
          {words.back}
        </a>
      </section>
    );
  }

  const problems = draft === null ? [] : problemsOf(draft);
  const keyValid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(key);

  async function publish() {
    setFailed(false);
    const reply = await call<Stored>(`${path}/publish`, 'POST', {});
    if (reply.data === null) {
      setFailed(true);
      return;
    }
    setStored(reply.data);
    setPublished(true);
  }

  async function remove() {
    if (!window.confirm(words.confirmRemove)) {
      return;
    }
    const reply = await call<null>(path, 'DELETE');
    if (reply.status === 204) {
      writeKept(id, null);
      window.location.assign('/account');
    } else {
      setFailed(true);
    }
  }

  const status = {
    saved: words.saved,
    unsaved: words.unsaved,
    saving: words.saving,
    failed: words.notSaved,
    'key-taken': words.keyTaken,
  }[state];

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <a className="text-sm underline" href="/account">
            {words.back}
          </a>
          <a className="text-sm underline" href={`${editorPath(workspace, id)}/responses`}>
            {words.responsesLink(stored.responses)}
          </a>
          <a className="text-sm underline" href={`${path}/xlsform`} download>
            {words.exportXlsForm}
          </a>
        </div>
        <p
          className={`text-sm ${state === 'failed' || state === 'key-taken' ? 'text-destructive' : 'text-muted-foreground'}`}
          role="status"
          aria-live="polite"
        >
          {status}
        </p>
      </div>
      <h1 className="text-2xl font-semibold">
        {draft === null ? titleText(stored.title, locale, stored.key) : text(draft.title, locale) || stored.key}
      </h1>
      {restored ? <Notice>{words.restored}</Notice> : null}
      {failed ? <Notice tone="alert">{words.failed}</Notice> : null}

      {draft === null ? (
        <>
          <Notice>{words.readOnly}</Notice>
          <Preview words={words} locale={locale} contract={stored.contract} colour={null} />
        </>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-8">
            <Settings words={words} draft={draft} formKey={key} keyValid={keyValid} onChange={change} />
            <Pages words={words} locale={locale} draft={draft} onChange={change} />
            <Retention
              words={words}
              days={retention}
              onChange={(days) => {
                change(draft, key, days);
              }}
            />
            <Publish
              words={words}
              problems={problems}
              disabled={state !== 'saved' || !keyValid}
              stored={stored}
              published={published}
              onPublish={() => void publish()}
            />
            <div>
              <Button type="button" variant="destructive" onClick={() => void remove()}>
                {words.remove}
              </Button>
            </div>
          </div>
          <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <Preview words={words} locale={locale} contract={contractOf(draft)} colour={draft.colour} />
          </div>
        </div>
      )}
    </section>
  );
}
