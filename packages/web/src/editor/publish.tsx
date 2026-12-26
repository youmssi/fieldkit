/** The form as respondents see it, and its publication at its own address. */
import { forDark, readContract, textOn, type Locale } from '@donka/fieldkit-core';
import { ContractForm } from '@donka/fieldkit-react';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Field, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Textarea } from '@donka/fieldkit-ui/components/textarea';
import { useMemo, useState, type CSSProperties } from 'react';
import { Notice, type Stored } from './shared.tsx';
import { type Words } from './words.ts';

/** The form as respondents see it, on a computer or a phone's width, in the form's colour. */
export function Preview({
  words,
  locale,
  contract,
  colour,
}: {
  words: Words;
  locale: Locale;
  contract: Record<string, unknown>;
  colour: string | null;
}) {
  const [device, setDevice] = useState<'computer' | 'phone'>('computer');
  const [language, setLanguage] = useState<Locale>(locale);
  const form = useMemo(() => {
    try {
      return readContract(contract);
    } catch {
      return null;
    }
  }, [contract]);
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const shown = colour === null ? null : dark ? forDark(colour) : colour;
  const theme = (
    shown === null ? {} : { '--primary': shown, '--ring': shown, '--primary-foreground': textOn(shown) ?? undefined }
  ) as CSSProperties;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="editor-preview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="editor-preview" className="text-lg font-semibold">
          {words.preview}
        </h2>
        <div className="flex gap-1" role="group" aria-label={words.preview}>
          {(['computer', 'phone'] as const).map((each) => (
            <Button
              key={each}
              type="button"
              size="sm"
              variant={device === each ? 'default' : 'outline'}
              aria-pressed={device === each}
              onClick={() => {
                setDevice(each);
              }}
            >
              {words[each]}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={words.previewLanguage}
            onClick={() => {
              setLanguage(language === 'en' ? 'fr' : 'en');
            }}
          >
            {language.toUpperCase()}
          </Button>
        </div>
      </div>
      <div
        data-testid="editor-preview"
        className={`mx-auto w-full overflow-auto rounded-xl border bg-background p-4 ${device === 'phone' ? 'max-w-[390px]' : ''}`}
        style={theme}
        lang={language}
      >
        {form === null ? (
          <p className="text-muted-foreground">{words.previewEmpty}</p>
        ) : (
          <ContractForm
            key={JSON.stringify(contract)}
            form={form}
            locale={language}
            decides={false}
            onSubmit={() => undefined}
          />
        )}
      </div>
    </section>
  );
}

export function Publish({
  words,
  problems,
  disabled,
  stored,
  published,
  onPublish,
}: {
  words: Words;
  problems: { key: string; problem: string }[];
  disabled: boolean;
  stored: Stored;
  published: boolean;
  onPublish: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const link = `${window.location.origin}/f/${stored.key}`;
  const embed = `<iframe data-fieldkit src="${link}?embed" title="${stored.key}" style="width:100%;border:0"></iframe>\n<script src="${window.location.origin}/embed.js" async></script>`;
  const reasons = [...new Set(problems.map((problem) => words.problem[problem.problem] ?? problem.problem))];

  function copy(value: string, what: string) {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(what);
    });
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="editor-publish">
      <h2 id="editor-publish" className="sr-only">
        {words.publish}
      </h2>
      {reasons.length > 0 ? (
        <Alert role="status">
          <AlertDescription>
            <p className="font-medium">{words.problems}</p>
            <ul className="list-disc pl-5">
              {reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="lg" disabled={disabled || reasons.length > 0} onClick={onPublish}>
          {words.publish}
        </Button>
        {stored.version === null ? null : <Badge variant="secondary">{words.publishedVersion(stored.version)}</Badge>}
      </div>
      {published ? <Notice>{words.published}</Notice> : null}
      {stored.version === null ? null : (
        <div className="flex flex-col gap-3">
          <Field>
            <FieldLabel htmlFor="editor-link">{words.link}</FieldLabel>
            <div className="flex gap-2">
              <Input id="editor-link" readOnly value={link} />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  copy(link, 'link');
                }}
              >
                {words.copy}
              </Button>
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="editor-embed">{words.embed}</FieldLabel>
            <Textarea id="editor-embed" readOnly rows={4} value={embed} className="font-mono text-xs" />
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  copy(embed, 'embed');
                }}
              >
                {words.copy}
              </Button>
            </div>
          </Field>
          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {copied === null ? '' : words.copied}
          </p>
        </div>
      )}
    </section>
  );
}
