/**
 * Checks a set of answers against the contract, in the browser.
 *
 * Answers are kept flat by field path while the form is filled (`{ "applicant.age": 34 }`);
 * `toRequest` nests them into the request the Runtime evaluates.
 *
 * `check` applies the contract's own rules for every field a form draws: required, type, allowed
 * values, bounds, lengths and the date and email formats. It generates no code, so it runs under
 * a strict content security policy. `fieldkit-server` checks the whole contract once more with a
 * full draft-07 validator before the Runtime is asked, and it decides.
 */
import type { Form, FormField } from './contract.ts';

export type Answer = string | number | boolean;
export type Answers = Record<string, Answer | undefined>;

export interface Problem {
  /** The field's path, or `''` for a problem with the request as a whole. */
  path: string;
  /** The JSON Schema keyword that failed (`required`, `minimum`, `enum`…). */
  keyword: string;
}

/** Nests flat answers into the request the Runtime evaluates; unanswered fields are left out. */
export function toRequest(answers: Answers): Record<string, unknown> {
  const request: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(answers)) {
    if (value === undefined || value === '') {
      continue;
    }
    const segments = path.split('.');
    let node = request;
    for (const segment of segments.slice(0, -1)) {
      const next = node[segment];
      if (typeof next === 'object' && next !== null) {
        node = next as Record<string, unknown>;
      } else {
        const created: Record<string, unknown> = {};
        node[segment] = created;
        node = created;
      }
    }
    node[segments.at(-1) ?? path] = value;
  }
  return request;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function fieldProblem(field: FormField, value: Answer | undefined): string | null {
  if (value === undefined || value === '') {
    return field.required ? 'required' : null;
  }
  switch (field.type) {
    case 'boolean':
      if (typeof value !== 'boolean') return 'type';
      break;
    case 'string':
      if (typeof value !== 'string') return 'type';
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'type';
      break;
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) return 'type';
      break;
  }
  if (field.options.length > 0 && !field.options.some((option) => option.value === value)) {
    return 'enum';
  }
  if (typeof value === 'number') {
    if (field.minimum !== undefined && value < field.minimum) return 'minimum';
    if (field.maximum !== undefined && value > field.maximum) return 'maximum';
  }
  if (typeof value === 'string') {
    // JSON Schema counts code points, not UTF-16 units.
    const length = Array.from(value).length;
    if (field.minLength !== undefined && length < field.minLength) return 'minLength';
    if (field.maxLength !== undefined && length > field.maxLength) return 'maxLength';
    if (field.format === 'date' && !validDate(value)) return 'format';
    if (field.format === 'email' && !EMAIL.test(value)) return 'format';
  }
  return null;
}

/** The problem with one field's answer, if there is one. */
export function checkField(field: FormField, value: Answer | undefined): Problem | undefined {
  const keyword = fieldProblem(field, value);
  return keyword === null ? undefined : { path: field.path, keyword };
}

/** Problems with the answers, one per field; none means the form may be sent. */
export function check(form: Form, answers: Answers): Problem[] {
  const problems: Problem[] = [];
  for (const field of form.fields) {
    const keyword = fieldProblem(field, answers[field.path]);
    if (keyword !== null) {
      problems.push({ path: field.path, keyword });
    }
  }
  return problems;
}

/** Problems with the fields of one step only, so a step can be checked before moving on. */
export function checkStep(form: Form, answers: Answers, step: number): Problem[] {
  const fields = new Set(form.steps[step]?.fields ?? []);
  return check(form, answers).filter((problem) => fields.has(problem.path));
}
