/**
 * The full check fieldkit-server runs before it asks the Runtime: the whole contract through a
 * draft-07 validator, as the Runtime will. The browser's check covers the fields a form draws;
 * this one also applies every other keyword the contract holds, and it decides.
 */
import type { Answers, Form, Problem } from '@donka/fieldkit-core';
import { toRequest } from '@donka/fieldkit-core';
import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats.default(ajv, ['date', 'email']);
const compiled = new WeakMap<object, ValidateFunction>();

function pathOf(error: ErrorObject): string {
  const base = error.instancePath.split('/').filter(Boolean).join('.');
  if (error.keyword === 'required') {
    const missing = (error.params as { missingProperty: string }).missingProperty;
    return base ? `${base}.${missing}` : missing;
  }
  return base;
}

/** Problems with the request the answers make; with `form`, the answers it does not ask for are left out first. */
export function checkContract(contract: Record<string, unknown>, answers: Answers, form?: Form): Problem[] {
  let validate = compiled.get(contract);
  if (!validate) {
    validate = ajv.compile(contract);
    compiled.set(contract, validate);
  }
  if (validate(toRequest(answers, form))) {
    return [];
  }
  const seen = new Set<string>();
  const problems: Problem[] = [];
  for (const error of validate.errors ?? []) {
    // `if` only sums up a failed `then`, whose own error names the field.
    if (error.keyword === 'if') {
      continue;
    }
    const problem = { path: pathOf(error), keyword: error.keyword };
    const key = `${problem.path}\u0000${problem.keyword}`;
    if (!seen.has(key)) {
      seen.add(key);
      problems.push(problem);
    }
  }
  return problems;
}
