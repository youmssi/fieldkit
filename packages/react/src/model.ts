import { asked, check, checkField, text, toRequest } from '@donka/fieldkit-core';
import type { Answer, Answers, Form, FormField, Locale, Problem } from '@donka/fieldkit-core';
import { useForm } from '@tanstack/react-form';
import { useState } from 'react';

import { MESSAGES } from './messages.ts';

/** How a form asks: one question per screen, or pages of several questions. */
export type Layout = 'questions' | 'pages';

export interface ModelOptions {
  form: Form;
  initialAnswers: Answers;
  onSubmit: (request: Record<string, unknown>, answers: Answers) => void | Promise<void>;
  onAnswersChange: ((answers: Answers) => void) | undefined;
}

/** A field to show again with its problem, after the last check found one. */
export interface Reopen {
  path: string;
  /** Changes on each request, so the same field can be reopened twice. */
  at: number;
}

/** The key a step's answers sit under: a TanStack form group validates one such subtree. */
export function groupOf(step: number): string {
  return `s${String(step)}`;
}

/** Reads the value at a dotted path in nested values. */
function valueAt(values: unknown, path: string): Answer | undefined {
  let node: unknown = values;
  for (const segment of path.split('.')) {
    if (typeof node !== 'object' || node === null) {
      return undefined;
    }
    node = (node as Record<string, unknown>)[segment];
  }
  if (Array.isArray(node)) {
    return node.filter((item): item is string | number => typeof item === 'string' || typeof item === 'number');
  }
  return typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean' ? node : undefined;
}

/**
 * The answers held by TanStack Form: each step's answers nested the way the Runtime reads them,
 * under the step's group. Each field validates against the contract; the whole request is checked
 * once more before it is sent, and a field that still fails is reopened.
 */
export function useContractModel({ form, initialAnswers, onSubmit, onAnswersChange }: ModelOptions) {
  const [reopen, setReopen] = useState<Reopen | null>(null);
  const stepOf = new Map(form.steps.flatMap((step, index) => step.fields.map((path) => [path, index] as const)));
  const order = form.steps.flatMap((step) => step.fields);
  const nameOf = (path: string) => `${groupOf(stepOf.get(path) ?? 0)}.${path}`;
  const answersOf = (values: unknown): Answers =>
    Object.fromEntries(form.fields.map((field) => [field.path, valueAt(values, nameOf(field.path))]));
  const show = (path: string | undefined) => {
    if (path !== undefined) {
      setReopen({ path, at: Date.now() });
    }
  };

  // Leaves stay `unknown` to TanStack: a field's answer is checked against the contract, not typed here.
  const defaultValues: Record<string, unknown> = Object.fromEntries(
    form.steps.map((step, index) => [
      groupOf(index),
      toRequest(Object.fromEntries(step.fields.map((path) => [path, initialAnswers[path]]))),
    ]),
  );

  const tanstack = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      const answers = answersOf(value);
      const remaining: Problem[] = check(form, answers);
      if (remaining.length > 0) {
        show(order.find((path) => remaining.some((problem) => problem.path === path)));
        return;
      }
      // A field the answers no longer ask for keeps its answer in the form, never in the request.
      await onSubmit(toRequest(answers, form), answers);
    },
    onSubmitInvalid: ({ formApi }) => {
      show(order.find((path) => (formApi.getFieldMeta(nameOf(path))?.errors.length ?? 0) > 0));
    },
    listeners: {
      onChange: ({ formApi }) => {
        onAnswersChange?.(answersOf(formApi.state.values));
      },
    },
  });

  /** The fields asked given the answers in `values` (DNK-102). */
  const askedIn = (values: unknown) => asked(form, answersOf(values));
  /** Whether the form asks `path` now; read when a validator runs, so it follows the latest answers. */
  const asks = (path: string) => askedIn(tanstack.state.values).has(path);

  return { tanstack, form, order, stepOf, nameOf, reopen, askedIn, asks };
}

export type ContractModel = ReturnType<typeof useContractModel>;

/**
 * The contract's check of one field, as a TanStack validator run when its step or question is
 * submitted. A field the answers do not ask for has nothing to check.
 */
export function validators(field: FormField, asks: (path: string) => boolean) {
  return {
    onSubmit: ({ value }: { value: unknown }) =>
      asks(field.path) ? checkField(field, value as Answer | undefined) : undefined,
  };
}

export function firstProblem(errors: unknown[]): Problem | undefined {
  return errors.find((error): error is Problem => typeof error === 'object' && error !== null && 'keyword' in error);
}

export interface Choice {
  value: string | number | boolean;
  label: string;
}

/** A multiple choice's answer with `value` ticked or unticked; nothing once none is left. */
export function toggled(answer: Answer | undefined, value: string | number, on: boolean): Answer | undefined {
  const chosen = Array.isArray(answer) ? answer.filter((item) => item !== value) : [];
  const next = on ? [...chosen, value] : chosen;
  return next.length === 0 ? undefined : next;
}

/** The answers a field allows: yes or no, or the contract's allowed values; empty for a typed answer. */
export function choicesOf(field: FormField, locale: Locale): Choice[] {
  const words = MESSAGES[locale];
  return field.type === 'boolean'
    ? [
        { value: true, label: words.yes },
        { value: false, label: words.no },
      ]
    : field.options.map((option) => ({ value: option.value, label: text(option.label, locale) }));
}

/** An answer as the respondent reads it back: the choice's label, yes or no, or what was typed. */
export function answerText(field: FormField, value: Answer, locale: Locale): string {
  if (Array.isArray(value)) {
    return value.map((one) => answerText(field, one, locale)).join(', ');
  }
  const choice = choicesOf(field, locale).find((item) => item.value === value);
  if (choice) {
    return choice.label;
  }
  return typeof value === 'number' ? value.toLocaleString(locale === 'fr' ? 'fr-FR' : 'en-GB') : String(value);
}

/** The input a typed answer uses, so a phone shows the right keypad and a browser can fill it in. */
export function inputOf(field: FormField) {
  const numeric = field.type === 'number' || field.type === 'integer';
  if (field.widget === 'phone') {
    return { type: 'tel', inputMode: 'tel', autoComplete: 'tel' } as const;
  }
  if (field.format === 'date') {
    return { type: 'date' } as const;
  }
  if (field.format === 'email') {
    return { type: 'email', inputMode: 'email', autoComplete: 'email' } as const;
  }
  return { type: 'text', inputMode: numeric ? (field.type === 'integer' ? 'numeric' : 'decimal') : undefined } as const;
}

/** Turns what was typed into the answer: a number for a numeric field, nothing for an empty entry. */
export function parseAnswer(field: FormField, raw: string): Answer | undefined {
  if (field.type !== 'number' && field.type !== 'integer') {
    return raw === '' ? undefined : raw;
  }
  const trimmed = raw.replaceAll(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (trimmed === '') {
    return undefined;
  }
  const value = Number(trimmed);
  // An entry that is not a number stays text, so the contract's check names it.
  return Number.isFinite(value) && (field.type !== 'integer' || Number.isInteger(value)) ? value : raw;
}
