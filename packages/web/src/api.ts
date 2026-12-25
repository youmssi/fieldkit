/** fieldkit-server's routes, as the page calls them. The page never talks to Donka or a webhook itself. */
import type { Answers, Catalogue, Cost, Outcome, Problem, Texts } from '@donka/fieldkit-core';
import type { Layout } from '@donka/fieldkit-react';

export interface FormSummary {
  key: string;
  title: Texts;
  /** Its entry in the organisation's portal, as published; `null` when none places it. */
  catalogue: Catalogue | null;
  /** Whether the form is closed: its page shows the closing message instead of the questions. */
  closed: boolean;
}

export interface Decided {
  kind: 'decided';
  reference: string;
  outcome: Outcome;
  text: Texts;
  documents: Texts[];
  /** An indicative cost the decision computed (DNK-80); `null` when none is published. */
  cost?: Cost | null;
  /** For an agent (the assisted mode): where the request opens in Studio; `null` while Studio is out of reach. */
  studio?: { link: string | null };
  /** The consent to tick to leave a number for a call back (DNK-80); absent when none is offered. */
  callback?: Texts;
}

/** A form without a decision: the answers were received. */
export interface Received {
  kind: 'received';
  reference: string;
}

export type Submitted =
  | Decided
  | Received
  | { kind: 'invalid'; problems: Problem[] }
  | { kind: 'limited'; retryAfter: number }
  | { kind: 'closed' }
  | { kind: 'unavailable' };

/** Who may fill a form here (DNK-93), and the agent signed in with the second step, if any. */
export interface Modes {
  selfService: boolean;
  assisted: boolean;
  agent: { name: string; email: string } | null;
}

export async function modes(): Promise<Modes> {
  const response = await fetch('/api/modes');
  if (!response.ok) {
    throw new Error(`modes: ${String(response.status)}`);
  }
  return (await response.json()) as Modes;
}

/** What a submission says beyond the answers: the agent's mode and language (DNK-93). */
export interface Filling {
  assisted: boolean;
  locale: 'en' | 'fr';
}

export async function forms(): Promise<FormSummary[]> {
  const response = await fetch('/api/forms');
  if (!response.ok) {
    throw new Error(`forms: ${String(response.status)}`);
  }
  return ((await response.json()) as { forms: FormSummary[] }).forms;
}

export interface Served {
  contract: Record<string, unknown>;
  /** Whether the page leaves out identifying fields (a Donka release's self-service form). */
  selfService: boolean;
  /** Whether a decision answers the form (a Donka release), or the answers are only received. */
  decides: boolean;
  /** How the form asks: one question per screen, or pages of questions. Chosen by the form's owner. */
  layout: Layout;
  /** The closing message of a closed form; `null` while it takes answers. */
  closed: Texts | null;
}

export async function contract(key: string, assisted = false): Promise<Served> {
  const response = await fetch(`/api/forms/${encodeURIComponent(key)}/contract${assisted ? '?mode=assisted' : ''}`);
  if (!response.ok) {
    throw new Error(`contract: ${String(response.status)}`);
  }
  return (await response.json()) as Served;
}

/**
 * `website` is the hidden field only automated clients fill in; `consent` says the respondent
 * agreed to the portal's consent before starting, which the server requires and keeps.
 */
export async function submit(
  key: string,
  answers: Answers,
  website: string,
  consent: boolean,
  filling: Filling = { assisted: false, locale: 'en' },
): Promise<Submitted> {
  let response: Response;
  try {
    response = await fetch(`/api/forms/${encodeURIComponent(key)}/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        answers,
        website,
        consent,
        ...(filling.assisted ? { mode: 'assisted', locale: filling.locale } : {}),
      }),
    });
  } catch {
    return { kind: 'unavailable' };
  }
  if (response.ok) {
    const body = (await response.json()) as Omit<Decided, 'kind'> | Omit<Received, 'kind'>;
    return 'outcome' in body ? { kind: 'decided', ...body } : { kind: 'received', reference: body.reference };
  }
  if (response.status === 422) {
    const body = (await response.json()) as { problems?: Problem[] };
    return { kind: 'invalid', problems: body.problems ?? [] };
  }
  if (response.status === 410) {
    return { kind: 'closed' };
  }
  if (response.status === 429) {
    return { kind: 'limited', retryAfter: Number(response.headers.get('retry-after')) || 60 };
  }
  return { kind: 'unavailable' };
}

/** What became of a call-back number: kept, refused, a number already left, or not sent. */
export type CallbackSent = 'kept' | 'invalid' | 'taken' | 'limited' | 'unavailable';

/** Leaves a phone number for a call back on a decided request, with the consent ticked (DNK-80). */
export async function leaveCallback(key: string, reference: string, phone: string): Promise<CallbackSent> {
  let response: Response;
  try {
    response = await fetch(
      `/api/forms/${encodeURIComponent(key)}/submissions/${encodeURIComponent(reference)}/callback`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, consent: true }),
      },
    );
  } catch {
    return 'unavailable';
  }
  if (response.ok) {
    return 'kept';
  }
  if (response.status === 400) {
    return 'invalid';
  }
  if (response.status === 409) {
    return 'taken';
  }
  return response.status === 429 ? 'limited' : 'unavailable';
}
