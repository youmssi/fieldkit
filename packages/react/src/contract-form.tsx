import { check, checkStep, text, toRequest } from '@donka/fieldkit-core';
import type { Answer, Answers, Form, FormField, Locale, Problem } from '@donka/fieldkit-core';
import { useForm } from '@tanstack/react-form';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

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
}

/**
 * One step at a time, with progress: each step is checked against the contract before the next
 * one opens, and the whole request once more before it is sent.
 */
export function ContractForm({ form, locale, onSubmit, initialAnswers = {}, onAnswersChange }: ContractFormProps) {
  const words = MESSAGES[locale];
  const [step, setStep] = useState(0);
  const [problems, setProblems] = useState<Problem[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const answers = useRef<Answers>({ ...initialAnswers });

  const tanstack = useForm({
    defaultValues: initialAnswers,
    onSubmit: async () => {
      await onSubmit(toRequest(answers.current), { ...answers.current });
    },
  });

  const fields = new Map(form.fields.map((item) => [item.path, item]));
  const current = form.steps[step];
  const last = step === form.steps.length - 1;

  const moved = useRef(false);
  // Focus the new step's heading as soon as it is shown, before anything can be typed into it:
  // deferring it would send keystrokes already on their way to the heading instead of a field.
  useEffect(() => {
    if (moved.current) {
      heading.current?.focus();
    }
  }, [step]);

  function show(next: number, found: Problem[]) {
    moved.current = true;
    setProblems(found);
    setStep(next);
  }

  async function advance() {
    const found = checkStep(form, answers.current, step);
    if (found.length > 0) {
      setProblems(found);
      return;
    }
    if (!last) {
      show(step + 1, []);
      return;
    }
    const remaining = check(form, answers.current);
    if (remaining.length > 0) {
      const first = form.steps.findIndex((item) => remaining.some((problem) => item.fields.includes(problem.path)));
      show(first === -1 ? step : first, remaining);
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
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={form.steps.length}
          aria-valuenow={step + 1}
          aria-label={words.step(step + 1, form.steps.length)}
        >
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${String(((step + 1) / form.steps.length) * 100)}%` }}
          />
        </div>
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          {text(current.title, locale)}
        </h2>
      </div>

      {current.fields.map((path) => {
        const field = fields.get(path);
        if (field === undefined) {
          return null;
        }
        const problem = problems.find((item) => item.path === path);
        return (
          <tanstack.Field key={path} name={path}>
            {(state) => (
              <Question
                field={field}
                locale={locale}
                value={state.state.value}
                error={problem ? problemMessage(problem, field, locale) : undefined}
                onChange={(value) => {
                  state.handleChange(value);
                  answers.current = { ...answers.current, [path]: value };
                  setProblems((previous) => previous.filter((item) => item.path !== path));
                  onAnswersChange?.({ ...answers.current });
                }}
              />
            )}
          </tanstack.Field>
        );
      })}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        {step > 0 ? (
          <button
            type="button"
            className="h-12 rounded-lg border px-6 text-base font-medium"
            onClick={() => {
              show(step - 1, []);
            }}
          >
            {words.back}
          </button>
        ) : (
          <span />
        )}
        <button type="submit" className="h-12 rounded-lg bg-primary px-6 text-base font-medium text-primary-foreground">
          {last ? words.submit : words.next}
        </button>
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

function Question({ field, locale, value, error, onChange }: QuestionProps) {
  const words = MESSAGES[locale];
  const id = useId();
  const label = text(field.label, locale);
  const help = text(field.help, locale);
  const describedBy = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;

  const legend = (
    <>
      {label}
      {field.required ? null : <span className="ml-2 text-sm font-normal text-muted-foreground">{words.optional}</span>}
    </>
  );
  const notes = (
    <>
      {help ? (
        <p id={`${id}-help`} className="text-sm text-muted-foreground">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );

  const choices =
    field.type === 'boolean'
      ? [
          { value: true as Answer, label: words.yes },
          { value: false as Answer, label: words.no },
        ]
      : field.options.map((option) => ({ value: option.value, label: text(option.label, locale) }));

  if (choices.length > 0) {
    return (
      <fieldset className="flex flex-col gap-3" aria-describedby={describedBy} aria-invalid={error ? true : undefined}>
        <legend className="mb-1 text-base font-medium">{legend}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((choice) => {
            const checked = value === choice.value;
            return (
              <label
                key={String(choice.value)}
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-base ${
                  checked ? 'border-primary bg-primary/5' : ''
                }`}
              >
                <input
                  type="radio"
                  name={field.path}
                  className="size-4 accent-current"
                  checked={checked}
                  onChange={() => {
                    onChange(choice.value);
                  }}
                />
                {choice.label}
              </label>
            );
          })}
        </div>
        {notes}
      </fieldset>
    );
  }

  return (
    <TypedQuestion
      {...{ field, locale, value, error, onChange }}
      legend={legend}
      notes={notes}
      id={id}
      describedBy={describedBy}
    />
  );
}

interface TypedQuestionProps extends QuestionProps {
  legend: ReactNode;
  notes: ReactNode;
  id: string;
  describedBy: string | undefined;
}

/** A typed answer. A number keeps what was typed (`1,` on the way to `1,5`) while its value is parsed. */
function TypedQuestion({ field, value, error, onChange, legend, notes, id, describedBy }: TypedQuestionProps) {
  const numeric = field.type === 'number' || field.type === 'integer';
  const [raw, setRaw] = useState(value === undefined ? '' : String(value));
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-base font-medium">
        {legend}
      </label>
      <input
        id={id}
        className="h-12 rounded-lg border bg-background px-4 text-base"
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
      {notes}
    </div>
  );
}
