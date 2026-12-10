import { check, checkField, text, toRequest } from '@donka/fieldkit-core';
import type { Answer, Answers, Form, FormField, Locale, Problem } from '@donka/fieldkit-core';
import { Button } from '@donka/fieldkit-ui/components/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Progress } from '@donka/fieldkit-ui/components/progress';
import { RadioGroup, RadioGroupItem } from '@donka/fieldkit-ui/components/radio-group';
import { useForm } from '@tanstack/react-form';
import { useEffect, useId, useRef, useState } from 'react';

import { MESSAGES, problemMessage } from './messages.ts';

export interface ContractFormProps {
  /** The form read from the release's contract (`readContract`, or `selfService` for applicants). */
  form: Form;
  locale: Locale;
  /** Called with the request the Runtime evaluates, once every step passes the contract's checks. */
  onSubmit: (request: Record<string, unknown>, answers: Answers) => void | Promise<void>;
  /** Answers to start from, for example those kept across a lost connection. */
  initialAnswers?: Answers;
  /** Called after each change, so the caller can keep the answers. */
  onAnswersChange?: (answers: Answers) => void;
  /** Whether a decision answers the form; the last button then says so. Defaults to `true`. */
  decides?: boolean;
}

/** Reads the value at a dotted path in the form's nested values. */
function valueAt(values: unknown, path: string): Answer | undefined {
  let node: unknown = values;
  for (const segment of path.split('.')) {
    if (typeof node !== 'object' || node === null) {
      return undefined;
    }
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean' ? node : undefined;
}

/**
 * One step at a time, with progress. TanStack Form holds the answers, nested the way the Runtime
 * reads them; each field validates against the contract when its step is submitted, and the whole
 * request is checked once more before it is sent.
 */
export function ContractForm({
  form,
  locale,
  onSubmit,
  initialAnswers = {},
  onAnswersChange,
  decides = true,
}: ContractFormProps) {
  const words = MESSAGES[locale];
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const revalidate = useRef(false);

  const answersOf = (values: unknown): Answers =>
    Object.fromEntries(form.fields.map((field) => [field.path, valueAt(values, field.path)]));

  const tanstack = useForm({
    defaultValues: toRequest(initialAnswers),
    onSubmit: async ({ value }) => {
      const answers = answersOf(value);
      await onSubmit(toRequest(answers), answers);
    },
    listeners: {
      onChange: ({ formApi }) => {
        onAnswersChange?.(answersOf(formApi.state.values));
      },
    },
  });

  const fields = new Map(form.fields.map((item) => [item.path, item]));
  const current = form.steps[step];
  const last = step === form.steps.length - 1;

  // Validates the fields of the step on screen; their errors live in TanStack's field state.
  async function validateStep(): Promise<boolean> {
    const results = await Promise.all(
      (current?.fields ?? []).map(async (path) => tanstack.validateField(path, 'submit')),
    );
    return results.every((errors) => errors.length === 0);
  }

  // Focus the new step's heading as soon as it is shown, before anything can be typed into it:
  // deferring it would send keystrokes already on their way to the heading instead of a field.
  // A step reopened because of a problem shows that problem at once.
  useEffect(() => {
    if (moved.current) {
      heading.current?.focus();
    }
    if (revalidate.current) {
      revalidate.current = false;
      void validateStep();
    }
  }, [step]);

  function show(next: number, withProblems = false) {
    moved.current = true;
    revalidate.current = withProblems;
    setStep(next);
  }

  async function advance() {
    if (!(await validateStep())) {
      return;
    }
    if (!last) {
      show(step + 1);
      return;
    }
    const remaining: Problem[] = check(form, answersOf(tanstack.state.values));
    if (remaining.length > 0) {
      const first = form.steps.findIndex((item) => remaining.some((problem) => item.fields.includes(problem.path)));
      if (first !== -1 && first !== step) {
        show(first, true);
      }
      return;
    }
    await tanstack.handleSubmit();
  }

  if (current === undefined) {
    return null;
  }

  return (
    <form
      noValidate
      className="mx-auto flex w-full max-w-xl flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        void advance();
      }}
    >
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{words.step(step + 1, form.steps.length)}</p>
        <Progress
          value={((step + 1) / form.steps.length) * 100}
          aria-label={words.step(step + 1, form.steps.length)}
          getValueLabel={() => words.step(step + 1, form.steps.length)}
          className="h-1.5"
        />
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          {text(current.title, locale)}
        </h2>
      </div>

      {current.fields.map((path) => {
        const field = fields.get(path);
        if (field === undefined) {
          return null;
        }
        return (
          <tanstack.Field
            key={path}
            name={path}
            validators={{ onSubmit: ({ value }) => checkField(field, value as Answer | undefined) }}
          >
            {(api) => {
              const problem = api.state.meta.errors.find((error): error is Problem => error !== undefined);
              return (
                <Question
                  field={field}
                  locale={locale}
                  value={api.state.value as Answer | undefined}
                  error={problem ? problemMessage(problem, field, locale) : undefined}
                  onChange={(value) => {
                    api.handleChange(value);
                  }}
                />
              );
            }}
          </tanstack.Field>
        );
      })}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        {step > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 text-base"
            onClick={() => {
              show(step - 1);
            }}
          >
            {words.back}
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" size="lg" className="h-12 text-base">
          {last ? (decides ? words.submit : words.send) : words.next}
        </Button>
      </div>
    </form>
  );
}

interface QuestionProps {
  field: FormField;
  locale: Locale;
  value: Answer | undefined;
  error: string | undefined;
  onChange: (value: Answer | undefined) => void;
}

function parseNumber(raw: string, integer: boolean): Answer | undefined {
  const trimmed = raw.replaceAll(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (trimmed === '') {
    return undefined;
  }
  const value = Number(trimmed);
  // An entry that is not a number stays text, so the contract's check names it.
  return Number.isFinite(value) && (!integer || Number.isInteger(value)) ? value : raw;
}

function Question(props: QuestionProps) {
  const { field, locale } = props;
  const words = MESSAGES[locale];
  const choices =
    field.type === 'boolean'
      ? [
          { value: true as Answer, label: words.yes },
          { value: false as Answer, label: words.no },
        ]
      : field.options.map((option) => ({ value: option.value, label: text(option.label, locale) }));

  return choices.length > 0 ? <ChoiceQuestion {...props} choices={choices} /> : <TypedQuestion {...props} />;
}

function Title({ field, locale }: { field: FormField; locale: Locale }) {
  return (
    <>
      {text(field.label, locale)}
      {field.required ? null : (
        <span className="text-sm font-normal text-muted-foreground">{MESSAGES[locale].optional}</span>
      )}
    </>
  );
}

interface ChoiceQuestionProps extends QuestionProps {
  choices: { value: Answer; label: string }[];
}

/** One answer among the contract's allowed values, as shadcn choice cards. */
function ChoiceQuestion({ field, locale, value, error, onChange, choices }: ChoiceQuestionProps) {
  const id = useId();
  const help = text(field.help, locale);
  const selected = choices.findIndex((choice) => choice.value === value);
  const describedBy = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;

  return (
    <FieldSet aria-describedby={describedBy} data-invalid={error ? true : undefined}>
      <FieldLegend className="mb-1 flex items-center gap-2">
        <Title field={field} locale={locale} />
      </FieldLegend>
      {help ? <FieldDescription id={`${id}-help`}>{help}</FieldDescription> : null}
      <RadioGroup
        name={field.path}
        className="grid gap-2 sm:grid-cols-2"
        value={selected === -1 ? '' : String(selected)}
        aria-invalid={error ? true : undefined}
        onValueChange={(index) => {
          onChange(choices[Number(index)]?.value);
        }}
      >
        {choices.map((choice, index) => (
          <FieldLabel
            key={String(choice.value)}
            htmlFor={`${id}-${String(index)}`}
            // Radix marks a chosen item with data-state, not the data-checked the style reads.
            className="has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5 dark:has-data-[state=checked]:bg-primary/15"
          >
            <Field orientation="horizontal" className="min-h-12 px-4 py-3">
              <RadioGroupItem
                value={String(index)}
                id={`${id}-${String(index)}`}
                aria-invalid={error ? true : undefined}
              />
              <FieldTitle className="text-base font-normal">{choice.label}</FieldTitle>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </FieldSet>
  );
}

/** A typed answer. A number keeps what was typed (`1,` on the way to `1,5`) while its value is parsed. */
function TypedQuestion({ field, locale, value, error, onChange }: QuestionProps) {
  const id = useId();
  const help = text(field.help, locale);
  const numeric = field.type === 'number' || field.type === 'integer';
  const [raw, setRaw] = useState(value === undefined ? '' : String(value));
  const describedBy = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className="text-base">
        <Title field={field} locale={locale} />
      </FieldLabel>
      <Input
        id={id}
        className="h-12 text-base md:text-base"
        type={field.format === 'date' ? 'date' : field.format === 'email' ? 'email' : 'text'}
        inputMode={numeric ? (field.type === 'integer' ? 'numeric' : 'decimal') : undefined}
        value={raw}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        onChange={(event) => {
          const typed = event.target.value;
          setRaw(typed);
          onChange(numeric ? parseNumber(typed, field.type === 'integer') : typed === '' ? undefined : typed);
        }}
      />
      {help ? <FieldDescription id={`${id}-help`}>{help}</FieldDescription> : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}
