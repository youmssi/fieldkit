import { text } from '@donka/fieldkit-core';
import type { Answer, FormField, Locale } from '@donka/fieldkit-core';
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
import { Textarea } from '@donka/fieldkit-ui/components/textarea';
import { Checkbox } from '@donka/fieldkit-ui/components/checkbox';
import { useSelector } from '@tanstack/react-form';
import { useEffect, useId, useRef, useState } from 'react';

import { MESSAGES, problemMessage } from './messages.ts';
import { choicesOf, firstProblem, groupOf, inputOf, parseAnswer, toggled, validators } from './model.ts';
import type { Choice, ContractModel } from './model.ts';

export interface LayoutProps {
  model: ContractModel;
  locale: Locale;
  decides: boolean;
  startAt?: string | undefined;
  review?: boolean;
}

/**
 * Pages of questions, one step of the contract each. Each page is a TanStack form group: it
 * validates its own questions against the contract before the next page opens.
 */
export function Pages({ model, locale, decides, startAt, review = false }: LayoutProps) {
  const { tanstack, form } = model;
  const words = MESSAGES[locale];
  // A page shows only the questions the answers so far call for (DNK-102); a page with none is passed over.
  const values = useSelector(tanstack.store, (state) => state.values);
  const shown = model.askedIn(values);
  const pages = form.steps.flatMap((item, index) => (item.fields.some((path) => shown.has(path)) ? [index] : []));
  const [step, setStep] = useState(() => {
    const wanted = startAt === undefined ? undefined : model.stepOf.get(startAt);
    return wanted !== undefined && pages.includes(wanted) ? wanted : (pages[0] ?? 0);
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const pending = useRef<string | null>(null);

  // Focus the new page's heading as soon as it is shown, before anything can be typed into it:
  // deferring it would send keystrokes already on their way to the heading instead of a field.
  // A page reopened because of a problem shows that problem at once.
  useEffect(() => {
    if (moved.current) {
      heading.current?.focus();
    }
    if (pending.current !== null) {
      void tanstack.validateField(model.nameOf(pending.current), 'submit');
      pending.current = null;
    }
  }, [step]);

  useEffect(() => {
    if (model.reopen === null) {
      return;
    }
    const target = model.stepOf.get(model.reopen.path) ?? 0;
    if (target === step) {
      void tanstack.validateField(model.nameOf(model.reopen.path), 'submit');
      return;
    }
    pending.current = model.reopen.path;
    moved.current = true;
    setStep(target);
  }, [model.reopen]);

  const current = form.steps[step];
  if (current === undefined) {
    return null;
  }
  const position = Math.max(pages.indexOf(step), 0);
  const previous = pages.filter((index) => index < step).at(-1);
  const next = pages.find((index) => index > step);
  const last = next === undefined;
  const fields = new Map(form.fields.map((item) => [item.path, item]));

  return (
    <tanstack.FormGroup
      key={step}
      name={groupOf(step)}
      onGroupSubmit={() => {
        if (last) {
          void tanstack.handleSubmit();
          return;
        }
        moved.current = true;
        setStep(next);
      }}
    >
      {(page) => (
        <form
          noValidate
          className="mx-auto flex w-full max-w-xl flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void page.handleSubmit();
          }}
        >
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{words.step(position + 1, pages.length)}</p>
            <Progress
              value={((position + 1) / Math.max(pages.length, 1)) * 100}
              aria-label={words.step(position + 1, pages.length)}
              getValueLabel={() => words.step(position + 1, pages.length)}
              className="h-1.5"
            />
            <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
              {text(current.title, locale)}
            </h2>
          </div>

          {current.fields.map((path) => {
            const field = fields.get(path);
            if (field === undefined || !shown.has(path)) {
              return null;
            }
            return (
              <tanstack.Field key={path} name={model.nameOf(path)} validators={validators(field, model.asks)}>
                {(api) => {
                  const problem = firstProblem(api.state.meta.errors);
                  return (
                    <Question
                      field={field}
                      locale={locale}
                      value={api.state.value as Answer | undefined}
                      error={problem ? problemMessage(problem, field, locale) : undefined}
                      onChange={(value) => {
                        api.handleChange(value);
                        // Once a problem shows, it follows each change until it is fixed.
                        if (problem) {
                          void api.validate('submit');
                        }
                      }}
                    />
                  );
                }}
              </tanstack.Field>
            );
          })}

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            {previous !== undefined ? (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-12 text-base"
                onClick={() => {
                  moved.current = true;
                  setStep(previous);
                }}
              >
                {words.back}
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" size="lg" className="h-12 text-base">
              {last ? (review ? words.review : decides ? words.submit : words.send) : words.next}
            </Button>
          </div>
        </form>
      )}
    </tanstack.FormGroup>
  );
}

interface QuestionProps {
  field: FormField;
  locale: Locale;
  value: Answer | undefined;
  error: string | undefined;
  onChange: (value: Answer | undefined) => void;
}

function Question(props: QuestionProps) {
  const choices = choicesOf(props.field, props.locale);
  if (props.field.multiple === true) {
    return <ManyQuestion {...props} choices={choices} />;
  }
  return choices.length > 0 ? <ChoiceQuestion {...props} choices={choices} /> : <TypedQuestion {...props} />;
}

/** Several answers among the allowed values (DNK-97), as checkbox cards. */
function ManyQuestion({ field, locale, value, error, onChange, choices }: QuestionProps & { choices: Choice[] }) {
  const id = useId();
  const help = text(field.help, locale);
  const describedBy = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const chosen = Array.isArray(value) ? value : [];

  return (
    <FieldSet aria-describedby={describedBy} data-invalid={error ? true : undefined}>
      <FieldLegend className="mb-1 flex items-center gap-2">
        <Title field={field} locale={locale} />
      </FieldLegend>
      {help ? <FieldDescription id={`${id}-help`}>{help}</FieldDescription> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {choices.map((choice, index) => {
          const one = choice.value as string | number;
          return (
            <FieldLabel
              key={String(one)}
              htmlFor={`${id}-${String(index)}`}
              className="has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5 dark:has-data-[state=checked]:bg-primary/15"
            >
              <Field orientation="horizontal" className="min-h-12 px-4 py-3">
                <Checkbox
                  id={`${id}-${String(index)}`}
                  checked={chosen.includes(one)}
                  aria-invalid={error ? true : undefined}
                  onCheckedChange={(on) => {
                    onChange(toggled(value, one, on === true));
                  }}
                />
                <FieldTitle className="text-base font-normal">{choice.label}</FieldTitle>
              </Field>
            </FieldLabel>
          );
        })}
      </div>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </FieldSet>
  );
}

export function Title({ field, locale }: { field: FormField; locale: Locale }) {
  return (
    <>
      {text(field.label, locale)}
      {field.required ? null : (
        <span className="text-sm font-normal text-muted-foreground">{MESSAGES[locale].optional}</span>
      )}
    </>
  );
}

/** One answer among the contract's allowed values, as shadcn choice cards. */
function ChoiceQuestion({ field, locale, value, error, onChange, choices }: QuestionProps & { choices: Choice[] }) {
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
  const [raw, setRaw] = useState(value === undefined ? '' : String(value));
  const describedBy = [help ? `${id}-help` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className="text-base">
        <Title field={field} locale={locale} />
      </FieldLabel>
      {field.widget === 'long' ? (
        <Textarea
          id={id}
          className="min-h-32 text-base md:text-base"
          value={raw}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setRaw(event.target.value);
            onChange(parseAnswer(field, event.target.value));
          }}
        />
      ) : (
        <Input
          id={id}
          className="h-12 text-base md:text-base"
          {...inputOf(field)}
          value={raw}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setRaw(event.target.value);
            onChange(parseAnswer(field, event.target.value));
          }}
        />
      )}
      {help ? <FieldDescription id={`${id}-help`}>{help}</FieldDescription> : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}
