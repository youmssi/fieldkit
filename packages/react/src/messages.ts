import type { FormField, Locale, Problem } from '@donka/fieldkit-core';

/** The form's own words, in each locale it speaks. Field labels come from the contract. */
export const MESSAGES = {
  en: {
    step: (current: number, total: number) => `Step ${current} of ${total}`,
    question: (current: number, total: number) => `Question ${current} of ${total}`,
    back: 'Back',
    next: 'Next',
    skip: 'Skip',
    answerOrSkip: 'Answer this question, or skip it.',
    submit: 'See my result',
    send: 'Send',
    review: 'Review my answers',
    yes: 'Yes',
    no: 'No',
    optional: 'Optional',
    errors: {
      required: 'Answer this question.',
      type: 'Enter a number.',
      integer: 'Enter a whole number.',
      enum: 'Choose one of the answers.',
      format: 'Check the format.',
      minimum: (min: number) => `Enter ${min.toLocaleString('en')} or more.`,
      maximum: (max: number) => `Enter ${max.toLocaleString('en')} or less.`,
      minLength: (min: number) => `Enter at least ${min} characters.`,
      maxLength: (max: number) => `Enter at most ${max} characters.`,
      other: 'Check this answer.',
    },
  },
  fr: {
    step: (current: number, total: number) => `Étape ${current} sur ${total}`,
    question: (current: number, total: number) => `Question ${current} sur ${total}`,
    back: 'Retour',
    next: 'Suivant',
    skip: 'Passer',
    answerOrSkip: 'Répondez à cette question, ou passez-la.',
    submit: 'Voir mon résultat',
    send: 'Envoyer',
    review: 'Vérifier mes réponses',
    yes: 'Oui',
    no: 'Non',
    optional: 'Facultatif',
    errors: {
      required: 'Répondez à cette question.',
      type: 'Saisissez un nombre.',
      integer: 'Saisissez un nombre entier.',
      enum: 'Choisissez une des réponses.',
      format: 'Vérifiez le format.',
      minimum: (min: number) => `Saisissez ${min.toLocaleString('fr')} ou plus.`,
      maximum: (max: number) => `Saisissez ${max.toLocaleString('fr')} ou moins.`,
      minLength: (min: number) => `Saisissez au moins ${min} caractères.`,
      maxLength: (max: number) => `Saisissez au plus ${max} caractères.`,
      other: 'Vérifiez cette réponse.',
    },
  },
} as const;

/** The message for a problem the contract found with a field's answer. */
export function problemMessage(problem: Problem, field: FormField, locale: Locale): string {
  const errors = MESSAGES[locale].errors;
  switch (problem.keyword) {
    case 'required':
      return errors.required;
    case 'type':
      return field.type === 'integer' ? errors.integer : errors.type;
    case 'enum':
      return errors.enum;
    case 'format':
      return errors.format;
    case 'minimum':
    case 'exclusiveMinimum':
      return field.minimum === undefined ? errors.other : errors.minimum(field.minimum);
    case 'maximum':
    case 'exclusiveMaximum':
      return field.maximum === undefined ? errors.other : errors.maximum(field.maximum);
    case 'minLength':
      return field.minLength === undefined ? errors.other : errors.minLength(field.minLength);
    case 'maxLength':
      return field.maxLength === undefined ? errors.other : errors.maxLength(field.maxLength);
    default:
      return errors.other;
  }
}
