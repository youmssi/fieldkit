/** fieldkit-server's routes, as the page calls them. The page never talks to Donka itself. */
import type { Answers, Outcome, Problem, Texts } from '@donka/fieldkit-core';

export interface ProductSummary {
  key: string;
  title: Texts;
}

export interface Decided {
  kind: 'decided';
  reference: string;
  outcome: Outcome;
  text: Texts;
  documents: Texts[];
}

export type Submitted =
  | Decided
  | { kind: 'invalid'; problems: Problem[] }
  | { kind: 'limited'; retryAfter: number }
  | { kind: 'unavailable' };

export async function products(): Promise<ProductSummary[]> {
  const response = await fetch('/api/products');
  if (!response.ok) {
    throw new Error(`products: ${String(response.status)}`);
  }
  return ((await response.json()) as { products: ProductSummary[] }).products;
}

export async function contract(key: string): Promise<Record<string, unknown>> {
  const response = await fetch(`/api/products/${encodeURIComponent(key)}/contract`);
  if (!response.ok) {
    throw new Error(`contract: ${String(response.status)}`);
  }
  return ((await response.json()) as { contract: Record<string, unknown> }).contract;
}

/** `website` is the hidden field only automated clients fill in. */
export async function submit(key: string, answers: Answers, website: string): Promise<Submitted> {
  let response: Response;
  try {
    response = await fetch(`/api/products/${encodeURIComponent(key)}/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers, website }),
    });
  } catch {
    return { kind: 'unavailable' };
  }
  if (response.ok) {
    return { kind: 'decided', ...((await response.json()) as Omit<Decided, 'kind'>) };
  }
  if (response.status === 422) {
    const body = (await response.json()) as { problems?: Problem[] };
    return { kind: 'invalid', problems: body.problems ?? [] };
  }
  if (response.status === 429) {
    return { kind: 'limited', retryAfter: Number(response.headers.get('retry-after')) || 60 };
  }
  return { kind: 'unavailable' };
}
