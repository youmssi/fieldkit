/** One question's panel: its wording, kind, bounds, choices and help. */
import {
  keyFor,
  newQuestion,
  QUESTION_KINDS,
  type Choice,
  type Locale,
  type Question,
  type QuestionKind,
  type Texts,
} from '@donka/fieldkit-core';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Checkbox } from '@donka/fieldkit-ui/components/checkbox';
import { Field, FieldGroup, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Label } from '@donka/fieldkit-ui/components/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
import { useId } from 'react';
import { move } from './pages.tsx';
import { Bilingual } from './settings.tsx';
import { KIND_WORDS, type Words } from './words.ts';

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        value={value ?? ''}
        onChange={(event) => {
          const number = event.target.valueAsNumber;
          onChange(Number.isFinite(number) ? number : undefined);
        }}
      />
    </Field>
  );
}

function wordingOf(label: Texts): string {
  return label.en.trim() || label.fr.trim();
}

function bounded(
  question: Question,
  bounds: Partial<Record<'minimum' | 'maximum' | 'minLength' | 'maxLength', number | undefined>>,
): Question {
  const merged = { ...question, ...bounds };
  const { minimum, maximum, minLength, maxLength } = merged;
  return {
    key: question.key,
    kind: question.kind,
    label: question.label,
    help: question.help,
    required: question.required,
    choices: question.choices,
    ...(question.integer === true ? { integer: true } : {}),
    ...(minimum === undefined ? {} : { minimum }),
    ...(maximum === undefined ? {} : { maximum }),
    ...(minLength === undefined ? {} : { minLength }),
    ...(maxLength === undefined ? {} : { maxLength }),
  };
}

export function QuestionPanel({
  words,
  locale,
  question,
  pageIndex,
  pageCount,
  taken,
  onChange,
  onMove,
}: {
  words: Words;
  locale: Locale;
  question: Question;
  taken: Set<string>;
  pageIndex: number;
  pageCount: number;
  onChange: (question: Question) => void;
  onMove: (page: number) => void;
}) {
  const id = useId();
  const choosing = question.kind === 'single' || question.kind === 'multiple';
  const texty = question.kind === 'short' || question.kind === 'long';

  function setKind(kind: QuestionKind) {
    const choices =
      (kind === 'single' || kind === 'multiple') && question.choices.length === 0
        ? newQuestion(kind, new Set()).choices
        : question.choices;
    onChange({
      key: question.key,
      kind,
      label: question.label,
      help: question.help,
      required: question.required,
      choices: kind === 'single' || kind === 'multiple' ? choices : [],
      ...(kind === 'number' && question.integer === true ? { integer: true } : {}),
    });
  }

  function setChoices(choices: Choice[]) {
    onChange({ ...question, choices });
  }

  return (
    <FieldGroup className="gap-4 px-2 pb-2">
      <Field className="w-56">
        <FieldLabel htmlFor={`${id}-kind`}>{words.kind}</FieldLabel>
        <Select
          value={question.kind}
          onValueChange={(value) => {
            setKind(value as QuestionKind);
          }}
        >
          <SelectTrigger id={`${id}-kind`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {QUESTION_KINDS.map((each) => (
              <SelectItem key={each} value={each}>
                {KIND_WORDS[locale][each]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Bilingual
        label={words.label}
        words={words}
        value={question.label}
        onChange={(label) => {
          // An answer name nobody chose follows the wording, until it is changed by hand.
          const others = new Set([...taken].filter((each) => each !== question.key));
          const chosen =
            question.key !== keyFor(question.kind, others) &&
            question.key !== keyFor(wordingOf(question.label), others);
          const key = chosen ? question.key : keyFor(wordingOf(label) || question.kind, others);
          onChange({ ...question, label, key });
        }}
      />
      <Bilingual
        label={words.help}
        words={words}
        value={question.help}
        onChange={(help) => {
          onChange({ ...question, help });
        }}
      />
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-required`}
          checked={question.required}
          onCheckedChange={(checked) => {
            onChange({ ...question, required: checked === true });
          }}
        />
        <Label htmlFor={`${id}-required`}>{words.required}</Label>
      </div>
      {question.kind === 'number' ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-integer`}
            checked={question.integer === true}
            onCheckedChange={(checked) => {
              const next: Question = { ...question, integer: true };
              if (checked !== true) {
                delete next.integer;
              }
              onChange(next);
            }}
          />
          <Label htmlFor={`${id}-integer`}>{words.integer}</Label>
        </div>
      ) : null}
      {question.kind === 'number' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            label={words.minimum}
            value={question.minimum}
            onChange={(minimum) => {
              onChange(bounded(question, { minimum }));
            }}
          />
          <NumberField
            label={words.maximum}
            value={question.maximum}
            onChange={(maximum) => {
              onChange(bounded(question, { maximum }));
            }}
          />
        </div>
      ) : null}
      {texty ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            label={words.minLength}
            value={question.minLength}
            onChange={(minLength) => {
              onChange(bounded(question, { minLength }));
            }}
          />
          <NumberField
            label={words.maxLength}
            value={question.maxLength}
            onChange={(maxLength) => {
              onChange(bounded(question, { maxLength }));
            }}
          />
        </div>
      ) : null}
      {choosing ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">{words.choices}</legend>
          <ol className="flex flex-col gap-3">
            {question.choices.map((choice, index) => (
              <li key={`${choice.value}-${String(index)}`} className="flex flex-col gap-2 rounded-md border p-2">
                <Bilingual
                  label={words.choice(index)}
                  words={words}
                  value={choice.label}
                  onChange={(label) => {
                    setChoices(question.choices.map((each, at) => (at === index ? { ...each, label } : each)));
                  }}
                />
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={words.choiceUp(index)}
                    disabled={index === 0}
                    onClick={() => {
                      setChoices(move(question.choices, index, index - 1));
                    }}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={words.choiceDown(index)}
                    disabled={index === question.choices.length - 1}
                    onClick={() => {
                      setChoices(move(question.choices, index, index + 1));
                    }}
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={words.removeChoice(index)}
                    onClick={() => {
                      setChoices(question.choices.filter((_, at) => at !== index));
                    }}
                  >
                    ✕
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const values = new Set(question.choices.map((choice) => choice.value));
                let number = question.choices.length + 1;
                while (values.has(`option_${String(number)}`)) {
                  number += 1;
                }
                setChoices([
                  ...question.choices,
                  {
                    value: `option_${String(number)}`,
                    label: { en: `Option ${String(number)}`, fr: `Option ${String(number)}` },
                  },
                ]);
              }}
            >
              {words.addChoice}
            </Button>
          </div>
        </fieldset>
      ) : null}
      <Field>
        <FieldLabel htmlFor={`${id}-key`}>{words.answerKey}</FieldLabel>
        <Input
          id={`${id}-key`}
          value={question.key}
          aria-describedby={`${id}-key-hint`}
          onChange={(event) => {
            onChange({ ...question, key: event.target.value });
          }}
        />
        <p id={`${id}-key-hint`} className="text-sm text-muted-foreground">
          {words.answerKeyHint}
        </p>
      </Field>
      {pageCount > 1 ? (
        <Field className="w-56">
          <FieldLabel htmlFor={`${id}-page`}>{words.onPage}</FieldLabel>
          <Select
            value={String(pageIndex)}
            onValueChange={(value) => {
              const target = Number(value);
              if (target !== pageIndex) {
                onMove(target);
              }
            }}
          >
            <SelectTrigger id={`${id}-page`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: pageCount }, (_, at) => (
                <SelectItem key={at} value={String(at)}>
                  {words.page(at)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
    </FieldGroup>
  );
}
