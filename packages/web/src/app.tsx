import { readContract, selfService, text, type Answers, type Form, type Locale } from '@donka/fieldkit-core';
import { ContractForm } from '@donka/fieldkit-react';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { useEffect, useRef, useState } from 'react';

import { contract, products, submit, type Decided, type ProductSummary } from './api.ts';

const WORDS = {
  en: {
    choose: 'What would you like to apply for?',
    loading: 'Loading…',
    unavailable: 'This service is unavailable for the moment. Your answers are kept; try again shortly.',
    retry: 'Try again',
    limited: (seconds: number) => `Too many attempts. Try again in ${String(seconds)} seconds.`,
    invalid: 'Some answers changed meaning since the form opened. Check them and send again.',
    reference: 'Your reference',
    keep: 'Keep it: the branch will ask for it.',
    documents: 'Documents to bring to the branch',
    again: 'Start again',
    outcome: { favourable: 'Likely eligible', review: 'To be reviewed', unfavourable: 'Not eligible on these answers' },
    language: 'Français',
    website: 'Website',
  },
  fr: {
    choose: 'Quelle demande souhaitez-vous faire ?',
    loading: 'Chargement…',
    unavailable: 'Ce service est momentanément indisponible. Vos réponses sont conservées ; réessayez dans un instant.',
    retry: 'Réessayer',
    limited: (seconds: number) => `Trop de tentatives. Réessayez dans ${String(seconds)} secondes.`,
    invalid: 'Certaines réponses ne sont plus valables depuis l’ouverture du formulaire. Vérifiez-les et renvoyez.',
    reference: 'Votre référence',
    keep: 'Conservez-la : l’agence vous la demandera.',
    documents: 'Pièces à apporter en agence',
    again: 'Recommencer',
    outcome: { favourable: 'Éligible a priori', review: 'À étudier', unfavourable: 'Non éligible sur ces réponses' },
    language: 'English',
    website: 'Site web',
  },
} as const;

function initialLocale(): Locale {
  const saved = read('fieldkit:locale');
  if (saved === 'en' || saved === 'fr') {
    return saved;
  }
  return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'fr';
}

// Storage can be missing or refused (private browsing): answers then simply are not kept.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Not kept; the form still works.
  }
}

function savedAnswers(key: string): Answers {
  try {
    const parsed: unknown = JSON.parse(read(`fieldkit:answers:${key}`) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? (parsed as Answers) : {};
  } catch {
    return {};
  }
}

type Screen =
  | { kind: 'loading' }
  | { kind: 'choose'; list: ProductSummary[] }
  | { kind: 'form'; product: ProductSummary; form: Form }
  | { kind: 'result'; product: ProductSummary; result: Decided }
  | { kind: 'unavailable' };

export function App() {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [notice, setNotice] = useState<string | null>(null);
  const honeypot = useRef<HTMLInputElement>(null);
  const words = WORDS[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    write('fieldkit:locale', locale);
  }, [locale]);

  async function open(product: ProductSummary) {
    setScreen({ kind: 'loading' });
    try {
      setScreen({ kind: 'form', product, form: selfService(readContract(await contract(product.key))) });
    } catch {
      setScreen({ kind: 'unavailable' });
    }
  }

  async function start() {
    setNotice(null);
    setScreen({ kind: 'loading' });
    try {
      const list = await products();
      const only = list.length === 1 ? list[0] : undefined;
      if (only) {
        await open(only);
      } else {
        setScreen({ kind: 'choose', list });
      }
    } catch {
      setScreen({ kind: 'unavailable' });
    }
  }

  useEffect(() => {
    // Once, when the page opens.
    void start();
  }, []);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-8 px-4 py-8 sm:py-12">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="link"
          lang={locale === 'en' ? 'fr' : 'en'}
          onClick={() => {
            setLocale(locale === 'en' ? 'fr' : 'en');
          }}
        >
          {words.language}
        </Button>
      </div>

      {/* Hidden from people and assistive technology; only automated clients fill it in. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          {words.website}
          <input ref={honeypot} name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      {notice ? (
        <Alert role="status" className="border-warning">
          <AlertDescription className="text-foreground">{notice}</AlertDescription>
        </Alert>
      ) : null}

      {screen.kind === 'loading' ? <p className="text-muted-foreground">{words.loading}</p> : null}

      {screen.kind === 'unavailable' ? (
        <div className="flex flex-col items-start gap-4">
          <p>{words.unavailable}</p>
          <Button type="button" variant="outline" size="lg" className="h-12 text-base" onClick={() => void start()}>
            {words.retry}
          </Button>
        </div>
      ) : null}

      {screen.kind === 'choose' ? (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">{words.choose}</h1>
          <ul className="grid gap-3">
            {screen.list.map((product) => (
              <li key={product.key}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-14 w-full justify-start px-4 text-left text-base whitespace-normal"
                  onClick={() => void open(product)}
                >
                  {text(product.title, locale)}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {screen.kind === 'form' ? (
        <section className="flex flex-col gap-6">
          <h1 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            {text(screen.product.title, locale)}
          </h1>
          <ContractForm
            key={screen.product.key}
            form={screen.form}
            locale={locale}
            initialAnswers={savedAnswers(screen.product.key)}
            onAnswersChange={(answers) => {
              write(`fieldkit:answers:${screen.product.key}`, JSON.stringify(answers));
            }}
            onSubmit={async (_request, answers) => {
              setNotice(null);
              const sent = await submit(screen.product.key, answers, honeypot.current?.value ?? '');
              if (sent.kind === 'decided') {
                write(`fieldkit:answers:${screen.product.key}`, null);
                setScreen({ kind: 'result', product: screen.product, result: sent });
              } else if (sent.kind === 'limited') {
                setNotice(words.limited(sent.retryAfter));
              } else if (sent.kind === 'invalid') {
                setNotice(words.invalid);
              } else {
                setNotice(words.unavailable);
              }
            }}
          />
        </section>
      ) : null}

      {screen.kind === 'result' ? <Result result={screen.result} locale={locale} onAgain={() => void start()} /> : null}
    </main>
  );
}

const BADGE = {
  favourable: 'border-transparent bg-success text-white',
  review: 'border-transparent bg-warning text-black',
  unfavourable: 'border-transparent bg-muted text-foreground',
} as const;

function Result({ result, locale, onAgain }: { result: Decided; locale: Locale; onAgain: () => void }) {
  const words = WORDS[locale];
  return (
    <section className="flex flex-col gap-6" aria-live="polite">
      <Badge className={`self-start rounded-full px-3 py-1 text-sm ${BADGE[result.outcome]}`}>
        {words.outcome[result.outcome]}
      </Badge>
      <p className="text-lg">{text(result.text, locale)}</p>
      <Card className="py-4">
        <CardContent className="px-4">
          <p className="text-sm text-muted-foreground">{words.reference}</p>
          <p className="font-mono text-2xl font-semibold tracking-wider">{result.reference}</p>
          <p className="text-sm text-muted-foreground">{words.keep}</p>
        </CardContent>
      </Card>
      {result.documents.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">{words.documents}</h2>
          <ul className="list-disc pl-6">
            {result.documents.map((document) => (
              <li key={document.en}>{text(document, locale)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Button type="button" variant="outline" size="lg" className="h-12 self-start text-base" onClick={onAgain}>
        {words.again}
      </Button>
    </section>
  );
}
