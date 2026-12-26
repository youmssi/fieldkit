/** A form's settings: its title and welcome in two languages, its key, colour and retention. */
import { type Draft, type Texts } from '@donka/fieldkit-core';
import { Checkbox } from '@donka/fieldkit-ui/components/checkbox';
import { Field, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Label } from '@donka/fieldkit-ui/components/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
import { Textarea } from '@donka/fieldkit-ui/components/textarea';
import { useId } from 'react';
import { type Words } from './words.ts';

/** Two fields for a wording, one per language. */
export function Bilingual({
  label,
  value,
  words,
  onChange,
  long = false,
}: {
  label: string;
  value: Texts;
  words: Words;
  onChange: (value: Texts) => void;
  long?: boolean;
}) {
  const id = useId();
  const Control = long ? Textarea : Input;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['en', 'fr'] as const).map((language) => (
          <Field key={language}>
            <FieldLabel htmlFor={`${id}-${language}`} className="text-muted-foreground">
              {language === 'en' ? words.english : words.french}
            </FieldLabel>
            <Control
              id={`${id}-${language}`}
              lang={language}
              value={value[language]}
              onChange={(event) => {
                onChange({ ...value, [language]: event.target.value });
              }}
            />
          </Field>
        ))}
      </div>
    </fieldset>
  );
}

export function Settings({
  words,
  draft,
  formKey,
  keyValid,
  onChange,
}: {
  words: Words;
  draft: Draft;
  formKey: string;
  keyValid: boolean;
  onChange: (draft: Draft, key?: string) => void;
}) {
  const id = useId();
  return (
    <section className="flex flex-col gap-4" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {words.settings}
      </h2>
      <Bilingual
        label={words.title}
        words={words}
        value={draft.title}
        onChange={(title) => {
          onChange({ ...draft, title });
        }}
      />
      <Field data-invalid={!keyValid}>
        <FieldLabel htmlFor={`${id}-key`}>{words.formKey}</FieldLabel>
        <div className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground">/f/</span>
          <Input
            id={`${id}-key`}
            value={formKey}
            aria-invalid={!keyValid}
            aria-describedby={`${id}-key-hint`}
            onChange={(event) => {
              onChange(draft, event.target.value.toLowerCase());
            }}
          />
        </div>
        <p id={`${id}-key-hint`} className="text-sm text-muted-foreground">
          {words.formKeyHint}
        </p>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-colour`}>{words.colour}</FieldLabel>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            id={`${id}-colour`}
            type="color"
            className="h-10 w-16 p-1"
            value={draft.colour ?? '#1f6feb'}
            aria-describedby={`${id}-colour-hint`}
            onChange={(event) => {
              onChange({ ...draft, colour: event.target.value.toLowerCase() });
            }}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-no-colour`}
              checked={draft.colour === null}
              onCheckedChange={(checked) => {
                onChange({ ...draft, colour: checked === true ? null : '#1f6feb' });
              }}
            />
            <Label htmlFor={`${id}-no-colour`}>{words.noColour}</Label>
          </div>
        </div>
        <p id={`${id}-colour-hint`} className="text-sm text-muted-foreground">
          {words.colourHint}
        </p>
      </Field>
      <Field className="max-w-xs">
        <FieldLabel htmlFor={`${id}-layout`}>{words.layout}</FieldLabel>
        <Select
          value={draft.layout ?? 'mode'}
          onValueChange={(value) => {
            onChange({ ...draft, layout: value === 'questions' || value === 'pages' ? value : null });
          }}
        >
          <SelectTrigger id={`${id}-layout`} aria-describedby={`${id}-layout-hint`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(['mode', 'questions', 'pages'] as const).map((each) => (
              <SelectItem key={each} value={each}>
                {words.layouts[each]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id={`${id}-layout-hint`} className="text-sm text-muted-foreground">
          {words.layoutHint}
        </p>
      </Field>
      <Bilingual
        label={words.endingTitle}
        words={words}
        value={draft.ending.title}
        onChange={(title) => {
          onChange({ ...draft, ending: { ...draft.ending, title } });
        }}
      />
      <Bilingual
        label={words.endingText}
        words={words}
        long
        value={draft.ending.text}
        onChange={(value) => {
          onChange({ ...draft, ending: { ...draft.ending, text: value } });
        }}
      />
    </section>
  );
}

const RETENTIONS = [30, 90, 180, 365, 730, 1825, 3650];

/** How long the form keeps its responses (DNK-98). */
export function Retention({ words, days, onChange }: { words: Words; days: number; onChange: (days: number) => void }) {
  const id = useId();
  const choices = RETENTIONS.includes(days) ? RETENTIONS : [...RETENTIONS, days].sort((a, b) => a - b);
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor={id}>{words.retention}</FieldLabel>
      <Select
        value={String(days)}
        onValueChange={(value) => {
          onChange(Number(value));
        }}
      >
        <SelectTrigger id={id} aria-describedby={`${id}-hint`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((each) => (
            <SelectItem key={each} value={String(each)}>
              {words.days[each] ?? String(each)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {words.retentionHint}
      </p>
    </Field>
  );
}
