/**
 * Reads a decision's input contract into a form.
 *
 * The contract is the draft-07 JSON Schema on the decision's input node, published with the
 * release (youmssi/donka, docs/artifact-format.md#input-contracts). Studio keeps presentation
 * hints beside the standard keywords under `x-donka`:
 *
 * - on a field: `label` and `help` as `{ "en": …, "fr": … }`, `options`, a label per allowed
 *   value (`{ "public": { "en": "Public sector", "fr": "Secteur public" } }`), and `widget`
 *   (`"phone"` asks for a telephone number on a phone's keypad);
 * - on the root: `form.steps`, the order of questions as steps
 *   (`[{ "title": { "en": …, "fr": … }, "fields": ["applicant.age", …] }]`).
 *
 * Nothing here is configured twice: every field, type, bound and allowed value is the
 * contract's own, so a form cannot accept what the Runtime would refuse.
 */

export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];

export interface Texts {
  en: string;
  fr: string;
}

export type FieldType = 'string' | 'number' | 'integer' | 'boolean';

export interface Option {
  value: string | number;
  label: Texts;
}

export interface FormField {
  /** Dotted path from the request's root (`applicant.age`). */
  path: string;
  type: FieldType;
  required: boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: 'date' | 'email';
  /**
   * The `widget` hint, when it names a control the form draws: `phone` for a telephone number,
   * `long` for several lines of text (DNK-97).
   */
  widget?: 'phone' | 'long';
  /** A multiple choice (DNK-97): the answer is a list of `options`' values, `type` is theirs. */
  multiple?: boolean;
  /** Allowed values with their labels; empty means any value of the type. */
  options: Option[];
  label: Texts;
  help: Texts;
  /** Personal data: the self-service mode never asks for a field marked `identifier`. */
  pii: boolean;
  identifier: boolean;
  /** Asked only when an earlier answer is one of these (`x-donka.when`, DNK-102), and then required. */
  when?: Condition;
}

/** The answer at `field` is one of `values`. */
export interface Condition {
  field: string;
  values: (string | number | boolean)[];
}

export interface FormStep {
  title: Texts;
  fields: string[];
}

export interface Form {
  fields: FormField[];
  steps: FormStep[];
  /** Optional fields the form cannot draw (arrays, nested choices); listed, never dropped silently. */
  unsupported: string[];
  /** The contract itself, which answers are validated against. */
  schema: Record<string, unknown>;
}

export class ContractError extends Error {
  override name = 'ContractError';
}

type Json = Record<string, unknown>;

const HINTS = 'x-donka';
const SCALARS = new Set<string>(['string', 'number', 'integer', 'boolean']);

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hints(schema: Json): Json {
  const value = schema[HINTS];
  return isObject(value) ? value : {};
}

function texts(value: unknown, fallback = ''): Texts {
  if (typeof value === 'string') {
    return { en: value, fr: value };
  }
  if (isObject(value)) {
    const en = typeof value.en === 'string' ? value.en : '';
    const fr = typeof value.fr === 'string' ? value.fr : '';
    return { en: en || fr || fallback, fr: fr || en || fallback };
  }
  return { en: fallback, fr: fallback };
}

/** The text in a locale, falling back to the other one. */
export function text(value: Texts, locale: Locale): string {
  return value[locale] || value[locale === 'en' ? 'fr' : 'en'];
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function condition(value: unknown): Condition | undefined {
  if (!isObject(value) || typeof value.field !== 'string') {
    return undefined;
  }
  const scalar = (v: unknown): v is string | number | boolean =>
    typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
  if (scalar(value.equals)) {
    return { field: value.field, values: [value.equals] };
  }
  if (Array.isArray(value.in) && value.in.length > 0 && value.in.every(scalar)) {
    return { field: value.field, values: value.in };
  }
  return undefined;
}

function field(path: string, schema: Json, required: boolean): FormField | null {
  // A multiple choice is a list of distinct allowed values; it is drawn like a single choice.
  if (schema.type === 'array') {
    const items = schema.items;
    if (!isObject(items) || !Array.isArray(items.enum) || items.enum.length === 0) {
      return null;
    }
    const one = field(path, { ...items, [HINTS]: schema[HINTS] }, required);
    return one === null ? null : { ...one, multiple: true };
  }
  const type = schema.type;
  if (typeof type !== 'string' || !SCALARS.has(type)) {
    return null;
  }
  const hint = hints(schema);
  const labels = isObject(hint.options) ? hint.options : {};
  const values = Array.isArray(schema.enum) ? schema.enum : [];
  if (values.some((value) => typeof value !== 'string' && typeof value !== 'number')) {
    return null;
  }
  const options = (values as (string | number)[]).map((value) => ({
    value,
    label: texts(labels[String(value)], String(value)),
  }));
  const format = schema.format === 'date' || schema.format === 'email' ? schema.format : undefined;
  const leaf = path.split('.').at(-1) ?? path;
  const when = condition(hint.when);
  return {
    path,
    type: type as FieldType,
    // The contract requires a conditional field through its `if`/`then` rule: whenever it is asked.
    required: required || when !== undefined,
    ...(number(schema.minimum) === undefined ? {} : { minimum: number(schema.minimum) }),
    ...(number(schema.maximum) === undefined ? {} : { maximum: number(schema.maximum) }),
    ...(number(schema.minLength) === undefined ? {} : { minLength: number(schema.minLength) }),
    ...(number(schema.maxLength) === undefined ? {} : { maxLength: number(schema.maxLength) }),
    ...(format ? { format } : {}),
    ...(type === 'string' && (hint.widget === 'phone' || hint.widget === 'long') ? { widget: hint.widget } : {}),
    options,
    label: texts(hint.label ?? schema.title, leaf),
    help: texts(hint.help ?? schema.description),
    pii: hint.pii === true || hint.identifier === true,
    identifier: hint.identifier === true,
    ...(when ? { when } : {}),
  };
}

interface Walk {
  fields: FormField[];
  groups: FormStep[];
  unsupported: string[];
}

function walk(schema: Json, prefix: string, required: boolean, out: Walk, group: FormStep | null): void {
  const properties = isObject(schema.properties) ? schema.properties : {};
  const requiredKeys = new Set(Array.isArray(schema.required) ? schema.required : []);
  for (const [key, child] of Object.entries(properties)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const childRequired = required && requiredKeys.has(key);
    if (!isObject(child)) {
      throw new ContractError(`${path}: the contract describes this field with something other than a schema`);
    }
    if (child.type === 'object') {
      const own: FormStep = { title: texts(hints(child).label ?? child.title, key), fields: [] };
      if (group === null) {
        out.groups.push(own);
      }
      walk(child, path, childRequired, out, group ?? own);
      continue;
    }
    const drawn = field(path, child, childRequired);
    if (drawn === null) {
      if (childRequired) {
        throw new ContractError(
          `${path}: a required field of a kind a form cannot draw (${JSON.stringify(child.type)})`,
        );
      }
      out.unsupported.push(path);
      continue;
    }
    out.fields.push(drawn);
    if (group === null) {
      const lone: FormStep = { title: drawn.label, fields: [] };
      out.groups.push(lone);
      lone.fields.push(path);
    } else {
      group.fields.push(path);
    }
  }
}

function declaredSteps(root: Json, known: Set<string>): FormStep[] | null {
  const form = hints(root).form;
  if (!isObject(form) || !Array.isArray(form.steps)) {
    return null;
  }
  const seen = new Set<string>();
  const steps = form.steps.map((step, index) => {
    if (!isObject(step) || !Array.isArray(step.fields)) {
      throw new ContractError(`form step ${index + 1} has no list of fields`);
    }
    const fields = step.fields.map((path) => {
      if (typeof path !== 'string' || !known.has(path)) {
        throw new ContractError(
          `form step ${index + 1} names ${JSON.stringify(path)}, which is not a field of the contract`,
        );
      }
      if (seen.has(path)) {
        throw new ContractError(`${path} appears in more than one form step`);
      }
      seen.add(path);
      return path;
    });
    return { title: texts(step.title, `${index + 1}`), fields };
  });
  const rest = [...known].filter((path) => !seen.has(path));
  if (rest.length > 0) {
    steps.push({ title: { en: 'Other questions', fr: 'Autres questions' }, fields: rest });
  }
  return steps;
}

/** Reads a contract (as published, a JSON string, or already parsed) into a form. */
export function readContract(contract: unknown): Form {
  let schema: unknown = contract;
  if (typeof contract === 'string') {
    try {
      schema = JSON.parse(contract);
    } catch {
      throw new ContractError('the contract is not valid JSON');
    }
  }
  if (!isObject(schema) || (schema.type !== undefined && schema.type !== 'object')) {
    throw new ContractError('the contract must describe an object');
  }
  const out: Walk = { fields: [], groups: [], unsupported: [] };
  walk(schema, '', true, out, null);
  if (out.fields.length === 0) {
    throw new ContractError('the contract has no field a form can draw');
  }
  const known = new Set(out.fields.map((item) => item.path));
  const steps = declaredSteps(schema, known) ?? out.groups.filter((step) => step.fields.length > 0);
  return { fields: out.fields, steps, unsupported: out.unsupported, schema };
}

/**
 * The form an anonymous applicant fills: fields that identify a person are left out (ADR-009).
 * A contract that requires one cannot be offered in self-service.
 */
export function selfService(form: Form): Form {
  const required = form.fields.filter((item) => item.identifier && item.required).map((item) => item.path);
  if (required.length > 0) {
    throw new ContractError(`self-service cannot ask for ${required.join(', ')}, which identify a person`);
  }
  const kept = new Set(form.fields.filter((item) => !item.identifier).map((item) => item.path));
  const steps = form.steps
    .map((step) => ({ ...step, fields: step.fields.filter((path) => kept.has(path)) }))
    .filter((step) => step.fields.length > 0);
  return { ...form, fields: form.fields.filter((item) => kept.has(item.path)), steps };
}

/**
 * A form's entry in the organisation's portal (Studio's DNK-103): its section, its order within
 * the section, a summary and how long answering takes. Published on the contract's root under
 * `x-donka.form.catalogue`; a form without one is not part of the catalogue.
 */
export interface Catalogue {
  section: Texts;
  order: number;
  summary: Texts;
  /** Minutes; absent when the owner did not say. */
  minutes?: number;
}

/** The portal entry a contract carries, or `null`. */
export function catalogueOf(contract: unknown): Catalogue | null {
  const form = isObject(contract) ? hints(contract).form : undefined;
  const entry = isObject(form) ? form.catalogue : undefined;
  if (!isObject(entry)) {
    return null;
  }
  const order = number(entry.order) ?? 0;
  const minutes = number(entry.minutes);
  return {
    section: texts(entry.section),
    order,
    summary: texts(entry.summary),
    ...(minutes !== undefined && minutes > 0 ? { minutes } : {}),
  };
}

/** The screen shown with the reference once a form without a decision is sent (DNK-97). */
export interface Ending {
  title: Texts;
  text: Texts;
}

function formHints(contract: unknown): Json {
  const form = isObject(contract) ? hints(contract).form : undefined;
  return isObject(form) ? form : {};
}

/** The form's title from `x-donka.form.title`, or `null`. */
export function titleOf(contract: unknown): Texts | null {
  const title = formHints(contract).title;
  return title === undefined ? null : texts(title);
}

/**
 * The question whose answer names the applicant's branch, from `x-donka.form.branch` (a field
 * path), or `null`. Studio files the request under that branch for its staff (DNK-81).
 */
export function branchOf(contract: unknown): string | null {
  const branch = formHints(contract).branch;
  return typeof branch === 'string' && branch.trim() !== '' ? branch.trim() : null;
}

/** The form's ending from `x-donka.form.ending`, or `null` for the page's own thanks. */
export function endingOf(contract: unknown): Ending | null {
  const ending = formHints(contract).ending;
  return isObject(ending) ? { title: texts(ending.title), text: texts(ending.text) } : null;
}

const COLOUR = /^#[0-9a-f]{6}$/i;

/** The form's own colour from `x-donka.form.theme.primary`, or `null` for the brand's. */
export function colourOf(contract: unknown): string | null {
  const theme = formHints(contract).theme;
  const primary = isObject(theme) ? theme.primary : undefined;
  return typeof primary === 'string' && COLOUR.test(primary) ? primary.toLowerCase() : null;
}

/** How a form is shown: one question per screen, or its steps as pages of questions (DNK-101). */
export const LAYOUTS = ['questions', 'pages'] as const;
export type Layout = (typeof LAYOUTS)[number];

/**
 * The owner's choice from `x-donka.form.layout`, or `null` when left to the mode: one question
 * per screen for the public, pages for a branch agent.
 */
export function layoutOf(contract: unknown): Layout | null {
  const layout = formHints(contract).layout;
  return LAYOUTS.find((known) => known === layout) ?? null;
}
