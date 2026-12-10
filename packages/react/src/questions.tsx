import { text } from '@donka/fieldkit-core';
import type { Answer, FormField, Locale } from '@donka/fieldkit-core';
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from '@donka/fieldkit-ui/components/questionnaire';
import { useSelector } from '@tanstack/react-form';
import { useEffect, useState, type KeyboardEvent } from 'react';

import { MESSAGES, problemMessage } from './messages.ts';
import { choicesOf, firstProblem, inputOf, parseAnswer, toggled, validators } from './model.ts';
import type { ContractModel } from './model.ts';
import type { LayoutProps } from './pages.tsx';

/**
 * One question per screen, with shadcn's Questionnaire: choices answer with a letter, Enter moves
 * on, optional questions can be skipped. Moving forward runs the contract's check of the question
 * on screen; the form resumes at the first question still unanswered.
 */
export function Questions({ model, locale, decides, startAt, review = false }: LayoutProps) {
  const { tanstack, form } = model;
  const words = MESSAGES[locale];
  const fields = new Map(form.fields.map((field) => [field.path, field]));
  // Only the questions the answers so far call for (DNK-102); the list follows each answer.
  const values = useSelector(tanstack.store, (state) => state.values);
  const shown = model.askedIn(values);
  const order = model.order.filter((path) => shown.has(path));
  const [item, setItem] = useState(
    () =>
      (startAt !== undefined && order.includes(startAt) ? startAt : undefined) ??
      order.find((path) => tanstack.getFieldValue(model.nameOf(path)) === undefined) ??
      order.at(-1) ??
      '',
  );
  const [pending, setPending] = useState<string | null>(null);
  const index = order.indexOf(item);

  async function passes(path: string): Promise<boolean> {
    const errors = await tanstack.validateField(model.nameOf(path), 'submit');
    return errors.length === 0;
  }

  async function move(next: string) {
    if (order.indexOf(next) > index && !(await passes(item))) {
      return;
    }
    setItem(next);
  }

  // A question reopened because of a problem shows it once it is on screen.
  useEffect(() => {
    if (model.reopen !== null) {
      setItem(model.reopen.path);
      setPending(model.reopen.path);
    }
  }, [model.reopen]);
  useEffect(() => {
    if (pending !== null && pending === item) {
      void passes(pending);
      setPending(null);
    }
  }, [pending, item]);

  return (
    <Questionnaire
      noValidate
      className="mx-auto max-w-xl"
      item={item}
      items={order.map((path) => {
        const field = fields.get(path);
        return {
          name: path,
          required: field?.required ?? false,
          // Declared choices give each one its letter.
          choices: field ? choicesOf(field, locale).map((_, position) => ({ value: String(position) })) : [],
        };
      })}
      shortcuts="letters"
      onItemChange={(next) => {
        void move(next);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void (async () => {
          if (await passes(item)) {
            await tanstack.handleSubmit();
          }
        })();
      }}
    >
      <div className="flex flex-col gap-2">
        <QuestionnaireProgress aria-label={words.question(index + 1, order.length)} className="text-sm">
          {words.question(index + 1, order.length)}
        </QuestionnaireProgress>
        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
            style={{ width: `${String(((index + 1) / Math.max(order.length, 1)) * 100)}%` }}
          />
        </div>
      </div>

      {order.map((path) => {
        const field = fields.get(path);
        return field ? <Question key={path} model={model} field={field} locale={locale} /> : null;
      })}

      <QuestionnaireActions>
        <QuestionnairePrevious size="lg" className="h-12 text-base">
          {words.back}
        </QuestionnairePrevious>
        <QuestionnaireSkip size="lg" variant="ghost" className="h-12 text-base">
          {words.skip}
        </QuestionnaireSkip>
        <QuestionnaireNext size="lg" className="h-12 text-base">
          {words.next}
        </QuestionnaireNext>
        <QuestionnaireSubmit size="lg" className="h-12 text-base">
          {review ? words.review : decides ? words.submit : words.send}
        </QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

interface QuestionProps {
  model: ContractModel;
  field: FormField;
  locale: Locale;
}

function Question({ model, field, locale }: QuestionProps) {
  const words = MESSAGES[locale];
  const help = text(field.help, locale);
  const choices = choicesOf(field, locale);

  return (
    <model.tanstack.Field name={model.nameOf(field.path)} validators={validators(field, model.asks)}>
      {(api) => {
        const problem = firstProblem(api.state.meta.errors);
        const value = api.state.value as Answer | undefined;
        const change = (next: Answer | undefined) => {
          api.handleChange(next);
          // Once a problem shows, it follows each change until it is fixed.
          if (problem) {
            void api.validate('submit');
          }
        };
        return (
          <QuestionnaireItem
            name={field.path}
            required={field.required}
            multiple={field.multiple === true}
            invalid={problem !== undefined}
          >
            <QuestionnaireTitle className="flex flex-wrap items-baseline gap-x-2 text-2xl font-semibold tracking-tight">
              {text(field.label, locale)}
              {field.required ? null : (
                <span className="text-sm font-normal text-muted-foreground">{words.optional}</span>
              )}
            </QuestionnaireTitle>
            {help ? <QuestionnaireDescription>{help}</QuestionnaireDescription> : null}
            {choices.length > 0 ? (
              <QuestionnaireChoices>
                {choices.map((choice, position) => (
                  <QuestionnaireChoice
                    key={String(choice.value)}
                    value={String(position)}
                    className="min-h-12 text-base"
                    checked={
                      Array.isArray(value) ? value.includes(choice.value as string | number) : value === choice.value
                    }
                    onChange={(event) => {
                      change(
                        field.multiple === true
                          ? toggled(value, choice.value as string | number, event.target.checked)
                          : choice.value,
                      );
                    }}
                  >
                    {choice.label}
                  </QuestionnaireChoice>
                ))}
              </QuestionnaireChoices>
            ) : (
              <TypedAnswer field={field} label={text(field.label, locale)} value={value} onChange={change} />
            )}
            <QuestionnaireError>
              {problem
                ? problemMessage(problem, field, locale)
                : field.required
                  ? words.errors.required
                  : words.answerOrSkip}
            </QuestionnaireError>
          </QuestionnaireItem>
        );
      }}
    </model.tanstack.Field>
  );
}

/** In a long text, Enter starts a new line; Ctrl or Cmd with Enter still moves on. */
function newLine(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
    event.stopPropagation();
  }
}

/** A typed answer. A number keeps what was typed (`1,` on the way to `1,5`) while its value is parsed. */
function TypedAnswer({
  field,
  label,
  value,
  onChange,
}: {
  field: FormField;
  /** The question, so the answer's box is named after it, as its legend names the group. */
  label: string;
  value: Answer | undefined;
  onChange: (value: Answer | undefined) => void;
}) {
  const [raw, setRaw] = useState(value === undefined ? '' : String(value));
  return (
    <QuestionnaireInput
      className={
        field.widget === 'long'
          ? 'h-auto min-h-32 rounded-2xl py-3 text-base sm:min-h-32 md:text-base'
          : 'h-12 text-base md:text-base'
      }
      aria-label={label}
      {...(field.widget === 'long' ? { render: <textarea rows={5} onKeyDown={newLine} /> } : inputOf(field))}
      value={raw}
      onChange={(event) => {
        setRaw(event.target.value);
        onChange(parseAnswer(field, event.target.value));
      }}
    />
  );
}
