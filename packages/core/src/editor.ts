/**
 * A form as Fieldkit's editor holds it (DNK-97): pages of questions of a few kinds, a title, an
 * ending and a colour. `contractOf` writes it as the draft-07 JSON Schema with `x-donka` hints
 * every form is (youmssi/donka, docs/artifact-format.md#input-contracts), so the same form
 * renders it and the same checks apply; `draftOf` reads such a contract back.
 */
import {
  readContract,
  titleOf,
  endingOf,
  colourOf,
  layoutOf,
  type FormField,
  type Layout,
  type Texts,
} from './contract.ts';

export const QUESTION_KINDS = ['short', 'long', 'number', 'email', 'date', 'yesno', 'single', 'multiple'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export interface Choice {
  value: string;
  label: Texts;
}

export interface Question {
  /** The answer's name in the request, webhooks and exports: `[a-z][a-z0-9_]*`, unique. */
  key: string;
  kind: QuestionKind;
  label: Texts;
  help: Texts;
  required: boolean;
  /** Whole numbers only (`type: integer`), for a number. */
  integer?: boolean;
  /** Bounds of a number. */
  minimum?: number;
  maximum?: number;
  /** Lengths of a short or long text. */
  minLength?: number;
  maxLength?: number;
  /** The choices of a single or multiple choice. */
  choices: Choice[];
}

export interface Page {
  title: Texts;
  questions: Question[];
}

export interface Draft {
  title: Texts;
  pages: Page[];
  ending: { title: Texts; text: Texts };
  /** The form's own colour (`#rrggbb`), or `null` for the organisation's. */
  colour: string | null;
  /** How the form is shown, or `null` (or left out) to follow the mode (DNK-101). */
  layout?: Layout | null;
}

export const KEY = /^[a-z][a-z0-9_]{0,62}$/;

const EMPTY: Texts = { en: '', fr: '' };

/** A new, empty draft with one page. */
export function newDraft(title: Texts): Draft {
  return {
    title,
    pages: [{ title: { en: 'Page 1', fr: 'Page 1' }, questions: [] }],
    ending: {
      title: { en: 'Thank you', fr: 'Merci' },
      text: { en: 'Your answers were sent.', fr: 'Vos réponses ont été envoyées.' },
    },
    colour: null,
    layout: null,
  };
}

/** A question's key from its label: lower case, words joined by `_`, unique among `taken`. */
export function keyFor(label: string, taken: Set<string>): string {
  const base =
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[^a-z]+|_+$/g, '')
      .slice(0, 40) || 'question';
  let key = base;
  for (let index = 2; taken.has(key); index += 1) {
    key = `${base}_${String(index)}`;
  }
  return key;
}

/** A new question of a kind, with a key not in `taken`. */
export function newQuestion(kind: QuestionKind, taken: Set<string>): Question {
  const choices =
    kind === 'single' || kind === 'multiple'
      ? [
          { value: 'option_1', label: { en: 'Option 1', fr: 'Option 1' } },
          { value: 'option_2', label: { en: 'Option 2', fr: 'Option 2' } },
        ]
      : [];
  return { key: keyFor(kind, taken), kind, label: { en: '', fr: '' }, help: EMPTY, required: false, choices };
}

function filled(value: Texts): boolean {
  return value.en.trim() !== '' || value.fr.trim() !== '';
}

/** What is wrong with a draft before it can be published; empty when nothing is. */
export function problemsOf(draft: Draft): { key: string; problem: string }[] {
  const problems: { key: string; problem: string }[] = [];
  const seen = new Set<string>();
  const questions = draft.pages.flatMap((page) => page.questions);
  if (!filled(draft.title)) problems.push({ key: '', problem: 'title' });
  if (questions.length === 0) problems.push({ key: '', problem: 'no-questions' });
  for (const question of questions) {
    if (!KEY.test(question.key)) problems.push({ key: question.key, problem: 'key' });
    if (seen.has(question.key)) problems.push({ key: question.key, problem: 'duplicate-key' });
    seen.add(question.key);
    if (!filled(question.label)) problems.push({ key: question.key, problem: 'label' });
    if ((question.kind === 'single' || question.kind === 'multiple') && question.choices.length === 0) {
      problems.push({ key: question.key, problem: 'choices' });
    }
    const values = question.choices.map((choice) => choice.value);
    if (new Set(values).size !== values.length || values.some((value) => !KEY.test(value))) {
      problems.push({ key: question.key, problem: 'choice-values' });
    }
    if (question.minimum !== undefined && question.maximum !== undefined && question.minimum > question.maximum) {
      problems.push({ key: question.key, problem: 'bounds' });
    }
    if (
      question.minLength !== undefined &&
      question.maxLength !== undefined &&
      question.minLength > question.maxLength
    ) {
      problems.push({ key: question.key, problem: 'lengths' });
    }
  }
  return problems;
}

type Json = Record<string, unknown>;

function hintsOf(question: Question, extra: Json = {}): Json {
  const hints: Json = { label: question.label, ...extra };
  if (filled(question.help)) hints.help = question.help;
  return hints;
}

function labels(question: Question): Json {
  return Object.fromEntries(question.choices.map((choice) => [choice.value, choice.label]));
}

function schemaOf(question: Question): Json {
  const lengths = {
    ...(question.minLength === undefined ? {} : { minLength: question.minLength }),
    ...(question.maxLength === undefined ? {} : { maxLength: question.maxLength }),
  };
  const values = question.choices.map((choice) => choice.value);
  switch (question.kind) {
    case 'short':
      return { type: 'string', ...lengths, 'x-donka': hintsOf(question) };
    case 'long':
      return { type: 'string', ...lengths, 'x-donka': hintsOf(question, { widget: 'long' }) };
    case 'number':
      return {
        type: question.integer === true ? 'integer' : 'number',
        ...(question.minimum === undefined ? {} : { minimum: question.minimum }),
        ...(question.maximum === undefined ? {} : { maximum: question.maximum }),
        'x-donka': hintsOf(question),
      };
    case 'email':
      return { type: 'string', format: 'email', 'x-donka': hintsOf(question) };
    case 'date':
      return { type: 'string', format: 'date', 'x-donka': hintsOf(question) };
    case 'yesno':
      return { type: 'boolean', 'x-donka': hintsOf(question) };
    case 'single':
      return { type: 'string', enum: values, 'x-donka': hintsOf(question, { options: labels(question) }) };
    case 'multiple':
      return {
        type: 'array',
        items: { type: 'string', enum: values },
        uniqueItems: true,
        ...(question.required ? { minItems: 1 } : {}),
        'x-donka': hintsOf(question, { options: labels(question) }),
      };
  }
}

/** The contract a draft publishes. */
export function contractOf(draft: Draft): Json {
  const questions = draft.pages.flatMap((page) => page.questions);
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    properties: Object.fromEntries(questions.map((question) => [question.key, schemaOf(question)])),
    required: questions.filter((question) => question.required).map((question) => question.key),
    'x-donka': {
      form: {
        title: draft.title,
        steps: draft.pages.map((page) => ({
          title: page.title,
          fields: page.questions.map((question) => question.key),
        })),
        ending: draft.ending,
        ...(draft.colour === null ? {} : { theme: { primary: draft.colour } }),
        ...(draft.layout ? { layout: draft.layout } : {}),
      },
    },
  };
}

function kindOf(field: FormField): QuestionKind | null {
  if (field.multiple === true) return field.type === 'string' ? 'multiple' : null;
  if (field.options.length > 0) return field.type === 'string' ? 'single' : null;
  switch (field.type) {
    case 'boolean':
      return 'yesno';
    case 'number':
    case 'integer':
      return 'number';
    case 'string':
      if (field.format === 'email') return 'email';
      if (field.format === 'date') return 'date';
      if (field.widget === 'long') return 'long';
      return field.widget === undefined ? 'short' : null;
  }
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The pages of a contract with no question at all, or `null` for any other contract. */
function emptyPages(contract: unknown): Page[] | null {
  if (!isObject(contract) || contract.type !== 'object' || !isObject(contract.properties)) return null;
  if (Object.keys(contract.properties).length > 0) return null;
  const hints = isObject(contract['x-donka']) ? contract['x-donka'] : {};
  const form = isObject(hints.form) ? hints.form : {};
  const steps = Array.isArray(form.steps) ? form.steps : [];
  const pages = steps.map((step) => {
    const title = isObject(step) && isObject(step.title) ? step.title : {};
    return {
      title: { en: typeof title.en === 'string' ? title.en : '', fr: typeof title.fr === 'string' ? title.fr : '' },
      questions: [],
    };
  });
  return pages.length > 0 ? pages : newDraft(EMPTY).pages;
}

/**
 * The draft of a contract the editor can edit, or `null` for one it cannot, such as a Donka
 * release's contract with nested objects, conditions or identifiers: that one opens read-only.
 */
export function draftOf(contract: unknown): Draft | null {
  const fallback = newDraft(EMPTY);
  const empty = emptyPages(contract);
  if (empty !== null) {
    // A draft being started has no question yet: the form cannot be drawn, the editor opens it.
    return {
      title: titleOf(contract) ?? EMPTY,
      pages: empty,
      ending: endingOf(contract) ?? fallback.ending,
      colour: colourOf(contract),
      layout: layoutOf(contract),
    };
  }
  let form;
  try {
    form = readContract(contract);
  } catch {
    return null;
  }
  if (form.unsupported.length > 0) return null;
  const questions = new Map<string, Question>();
  for (const field of form.fields) {
    const kind = kindOf(field);
    if (kind === null || field.path.includes('.') || field.when !== undefined || field.pii) return null;
    questions.set(field.path, {
      key: field.path,
      kind,
      label: field.label,
      help: field.help,
      required: field.required,
      ...(field.minimum === undefined ? {} : { minimum: field.minimum }),
      ...(field.maximum === undefined ? {} : { maximum: field.maximum }),
      ...(field.minLength === undefined ? {} : { minLength: field.minLength }),
      ...(field.maxLength === undefined ? {} : { maxLength: field.maxLength }),
      ...(field.type === 'integer' ? { integer: true } : {}),
      choices: field.options.map((option) => ({ value: String(option.value), label: option.label })),
    });
  }
  const pages = form.steps.map((step) => ({
    title: step.title,
    questions: step.fields.flatMap((path) => {
      const question = questions.get(path);
      return question === undefined ? [] : [question];
    }),
  }));
  return {
    title: titleOf(contract) ?? EMPTY,
    pages,
    ending: endingOf(contract) ?? fallback.ending,
    colour: colourOf(contract),
    layout: layoutOf(contract),
  };
}
