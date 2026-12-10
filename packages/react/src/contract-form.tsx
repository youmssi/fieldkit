import type { Answers, Form, Locale } from '@donka/fieldkit-core';

import { useContractModel } from './model.ts';
import type { Layout } from './model.ts';
import { Pages } from './pages.tsx';
import { Questions } from './questions.tsx';

export interface ContractFormProps {
  /** The form read from the contract (`readContract`, or `selfService` for applicants). */
  form: Form;
  locale: Locale;
  /** Called with the request the Runtime evaluates, once every answer passes the contract's checks. */
  onSubmit: (request: Record<string, unknown>, answers: Answers) => void | Promise<void>;
  /** Answers to start from, for example those kept across a reload; the form resumes after them. */
  initialAnswers?: Answers;
  /** Called after each change, so the caller can keep the answers. */
  onAnswersChange?: (answers: Answers) => void;
  /** Whether a decision answers the form; the last button then says so. Defaults to `true`. */
  decides?: boolean;
  /**
   * One question per screen (`questions`, the default, for the public) or pages of questions
   * (`pages`, for an agent typing quickly). Both read the same contract and run the same checks.
   */
  layout?: Layout;
  /** The question to open first, for example one chosen from a summary to change it. */
  startAt?: string;
  /** Whether a summary to review follows the questions; the last button then says so. */
  review?: boolean;
}

/** The form a contract describes, one question per screen or in pages. */
export function ContractForm({
  form,
  locale,
  onSubmit,
  initialAnswers = {},
  onAnswersChange,
  decides = true,
  layout = 'questions',
  startAt,
  review = false,
}: ContractFormProps) {
  const model = useContractModel({ form, initialAnswers, onSubmit, onAnswersChange });
  const props = { model, locale, decides, startAt, review };
  return layout === 'pages' ? <Pages {...props} /> : <Questions {...props} />;
}
