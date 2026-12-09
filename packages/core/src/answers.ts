/**
 * Checks a set of answers against the contract, the way the Runtime will.
 *
 * Answers are kept flat by field path while the form is filled (`{ "applicant.age": 34 }`);
 * `toRequest` nests them into the request the Runtime evaluates. Validation runs the contract
 * itself through a draft-07 validator, so the form refuses exactly what the Runtime refuses.
 */
import { Ajv, type ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';

import type { Form } from './contract.ts';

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

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats.default(ajv, ['date', 'email']);

function pathOf(error: ErrorObject): string {
  const base = error.instancePath.split('/').filter(Boolean).join('.');
  if (error.keyword === 'required') {
    const missing = (error.params as { missingProperty: string }).missingProperty;
    return base ? `${base}.${missing}` : missing;
  }
  return base;
}

/** Problems with the answers, one per field and keyword; none means the Runtime accepts them. */
export function check(form: Form, answers: Answers): Problem[] {
  const validate = ajv.compile(form.schema);
  if (validate(toRequest(answers))) {
    return [];
  }
  const seen = new Set<string>();
  const problems: Problem[] = [];
  for (const error of validate.errors ?? []) {
    const problem = { path: pathOf(error), keyword: error.keyword };
    const key = `${problem.path}\u0000${problem.keyword}`;
    if (!seen.has(key)) {
      seen.add(key);
      problems.push(problem);
    }
  }
  return problems;
}

/** Problems with the fields of one step only, so a step can be checked before moving on. */
export function checkStep(form: Form, answers: Answers, step: number): Problem[] {
  const fields = new Set(form.steps[step]?.fields ?? []);
  return check(form, answers).filter((problem) => fields.has(problem.path));
}
