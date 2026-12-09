/**
 * What an applicant is shown once the Runtime has decided.
 *
 * Studio publishes the wording with the release, on the contract's root, under
 * `x-donka.form.result`:
 *
 * ```json
 * { "field": "decision.outcome",
 *   "values": { "approve": { "outcome": "favourable", "text": { "en": …, "fr": … },
 *                            "documents": [{ "en": …, "fr": … }] } } }
 * ```
 *
 * Only the named output field is read, and only its configured wording is shown: nothing else
 * the decision returns, such as a reason marked confidential, ever reaches the applicant. An
 * unknown value is shown as "to review" with neutral wording.
 */
import { ContractError } from './contract.ts';
import type { Texts } from './contract.ts';

export const OUTCOMES = ['favourable', 'review', 'unfavourable'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface Result {
  outcome: Outcome;
  text: Texts;
  /** Documents to bring to the branch. */
  documents: Texts[];
}

export interface Presentation {
  field: string;
  values: Map<string, Result>;
}

/** Neutral wording when Studio gives none: it states the result, never a reason. */
export const NEUTRAL: Record<Outcome, Texts> = {
  favourable: {
    en: 'Your request looks eligible. This result is indicative and does not commit the bank.',
    fr: 'Votre demande semble éligible. Ce résultat est indicatif et n’engage pas la banque.',
  },
  review: {
    en: 'Your request needs a closer look by an adviser. This result is indicative and does not commit the bank.',
    fr: 'Votre demande doit être étudiée par un conseiller. Ce résultat est indicatif et n’engage pas la banque.',
  },
  unfavourable: {
    en: 'We cannot offer this product on the answers given. This result is indicative and does not commit the bank.',
    fr: 'Nous ne pouvons pas proposer ce produit sur la base des réponses données. Ce résultat est indicatif et n’engage pas la banque.',
  },
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function texts(value: unknown): Texts | null {
  if (!isObject(value)) {
    return null;
  }
  const en = typeof value.en === 'string' ? value.en : '';
  const fr = typeof value.fr === 'string' ? value.fr : '';
  return en || fr ? { en: en || fr, fr: fr || en } : null;
}

/** Reads the result wording a contract publishes; a contract without one cannot show a result. */
export function presentation(contract: Json): Presentation {
  const hints = isObject(contract['x-donka']) ? contract['x-donka'] : {};
  const form = isObject(hints.form) ? hints.form : {};
  const result = form.result;
  if (!isObject(result) || typeof result.field !== 'string' || result.field === '' || !isObject(result.values)) {
    throw new ContractError('the contract publishes no result wording (x-donka.form.result)');
  }
  const values = new Map<string, Result>();
  for (const [value, entry] of Object.entries(result.values)) {
    if (!isObject(entry) || !OUTCOMES.includes(entry.outcome as Outcome)) {
      throw new ContractError(`result ${JSON.stringify(value)} needs an outcome: ${OUTCOMES.join(', ')}`);
    }
    const outcome = entry.outcome as Outcome;
    const documents = Array.isArray(entry.documents)
      ? entry.documents.map(texts).filter((item): item is Texts => item !== null)
      : [];
    values.set(value, { outcome, text: texts(entry.text) ?? NEUTRAL[outcome], documents });
  }
  if (values.size === 0) {
    throw new ContractError('the result wording lists no value');
  }
  return { field: result.field, values };
}

function at(output: unknown, path: string): unknown {
  let node: unknown = output;
  for (const segment of path.split('.')) {
    node = isObject(node) ? node[segment] : undefined;
  }
  return node;
}

/** The result shown for a decision's output. */
export function present(wording: Presentation, output: unknown): Result {
  const value = at(output, wording.field);
  const known =
    typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
      ? wording.values.get(String(value))
      : undefined;
  return known ?? { outcome: 'review', text: NEUTRAL.review, documents: [] };
}
