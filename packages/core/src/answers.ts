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

/** One answer: a list of the chosen values for a multiple choice (DNK-97). */
export type Answer = string | number | boolean | (string | number)[];
export type Answers = Record<string, Answer | undefined>;

export interface Problem {
  /** The field's path, or `''` for a problem with the request as a whole. */
  path: string;
  /** The JSON Schema keyword that failed (`required`, `minimum`, `enum`…). */
  keyword: string;
}

/**
 * The fields the form asks given the answers so far. A field with a condition (DNK-102) is asked
 * while the answer it depends on is one of its values, and only if that field is asked itself: a
 * field the form does not ask (left out in self-service, or hidden by its own condition) answers
 * nothing.
 */
export function asked(form: Form, answers: Answers): Set<string> {
  const fields = new Map(form.fields.map((item) => [item.path, item]));
  const memo = new Map<string, boolean>();
  const visit = (path: string, seen: Set<string>): boolean => {
    const known = memo.get(path);
    if (known !== undefined) {
      return known;
    }
    const item = fields.get(path);
    let shown = item !== undefined;
    if (item?.when) {
      const { field: on, values } = item.when;
      const answer = answers[on];
      // A loop of conditions can never hold.
      const holds = Array.isArray(answer)
        ? answer.some((value) => values.includes(value))
        : answer !== undefined && values.includes(answer);
      shown = !seen.has(on) && visit(on, new Set([...seen, path])) && holds;
    }
    memo.set(path, shown);
    return shown;
  };
  return new Set(form.fields.map((item) => item.path).filter((path) => visit(path, new Set([path]))));
}

/**
 * Nests flat answers into the request the Runtime evaluates; unanswered fields are left out, and
 * so are the answers of fields the form no longer asks when `form` is given.
 */
export function toRequest(answers: Answers, form?: Form): Record<string, unknown> {
  const request: Record<string, unknown> = {};
  const shown = form ? asked(form, answers) : null;
  for (const [path, value] of Object.entries(answers)) {
    const empty = value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
    if (empty || (shown !== null && !shown.has(path))) {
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
  if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) {
    return field.required ? 'required' : null;
  }
  if (field.multiple === true || Array.isArray(value)) {
    if (field.multiple !== true || !Array.isArray(value)) return 'type';
    if (new Set(value).size !== value.length) return 'uniqueItems';
    for (const one of value) {
      const problem = fieldProblem({ ...field, multiple: false, required: true }, one);
      if (problem !== null) return problem;
    }
    return null;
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

/** Problems with the answers to the fields the form asks, one per field; none means the form may be sent. */
export function check(form: Form, answers: Answers): Problem[] {
  const problems: Problem[] = [];
  const shown = asked(form, answers);
  for (const field of form.fields.filter((item) => shown.has(item.path))) {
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
