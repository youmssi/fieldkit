import {
  asked,
  colourCss,
  colourOf,
  endingOf,
  NON_BINDING,
  readContract,
  selfService,
  text,
  type Answers,
  type Ending,
  type Form,
  type Locale,
  type Texts,
} from '@donka/fieldkit-core';
import { answerText, ContractForm, type Layout } from '@donka/fieldkit-react';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Checkbox } from '@donka/fieldkit-ui/components/checkbox';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Label } from '@donka/fieldkit-ui/components/label';
import { useEffect, useRef, useState } from 'react';

import {
  contract,
  forms,
  leaveCallback,
  modes,
  submit,
  type CallbackSent,
  type Decided,
  type FormSummary,
  type Modes,
} from './api.ts';
import { sections } from './catalogue.ts';
import { applyAppearance, brand, FIELDKIT, FREE_PLAN, pointBrandCss, type BrandSummary } from './brand.ts';
import { embedded, pathOf, reportHeight, routeOf, type Route } from './route.ts';

const WORDS = {
  en: {
    choose: 'Choose a form',
    minutes: (count: number) => `About ${String(count)} min`,
    others: 'Others',
    loading: 'Loading…',
    unavailable: 'This service is unavailable for the moment. Your answers are kept; try again shortly.',
    retry: 'Try again',
    assistedAs: (name: string) => `Assisted mode: you fill this form with the client, signed in as ${name}.`,
    agentsOnly: 'Forms here are filled by branch agents, signed in with their second step.',
    agentSignIn: 'Sign in as an agent',
    openInStudio: 'Open the request in Studio',
    studioPending: 'Studio will receive this request shortly; it appears there under the reference.',
    limited: (seconds: number) => `Too many attempts. Try again in ${String(seconds)} seconds.`,
    invalid: 'Some answers changed meaning since the form opened. Check them and send again.',
    closedNow: 'This form closed while you were answering. Your answers were not sent.',
    reference: 'Your reference',
    keep: 'Keep it to follow up on your request.',
    documents: 'Documents to prepare',
    thanks: 'Thank you, your answers were sent.',
    again: 'Back to the forms',
    outcome: { favourable: 'Likely eligible', review: 'To be reviewed', unfavourable: 'Not eligible on these answers' },
    language: 'Français',
    website: 'Website',
    asked: 'What we will ask',
    ifApplicable: 'if it applies to you',
    notAsked: 'What we do not ask here',
    start: 'Start',
    agree: 'I agree',
    share: 'Share this form',
    link: 'Direct link',
    qr: (title: string) => `QR code for ${title}`,
    notFound: 'There is no form at this address.',
    allForms: 'See all forms',
    check: 'Check your answers',
    checkHint: 'Change an answer if needed, then send.',
    change: 'Change',
    changeLabel: (label: string) => `Change: ${label}`,
    notAnswered: 'Not answered',
    submit: 'See my result',
    send: 'Send',
    callbackTitle: 'Would you like a call back?',
    callbackPhone: 'Your phone number',
    callbackSend: 'Ask for a call back',
    callbackKept: 'Thank you: an adviser will call you back on this number.',
    callbackInvalid: 'This does not look like a phone number. Check it and try again.',
    callbackTaken: 'A number was already left for this request.',
    callbackFailed: 'Your number could not be sent. Try again, or contact the bank with your reference.',
  },
  fr: {
    choose: 'Choisissez un formulaire',
    minutes: (count: number) => `Environ ${String(count)} min`,
    others: 'Autres',
    loading: 'Chargement…',
    unavailable: 'Ce service est momentanément indisponible. Vos réponses sont conservées ; réessayez dans un instant.',
    retry: 'Réessayer',
    assistedAs: (name: string) =>
      `Mode assisté : vous remplissez ce formulaire avec le client, connecté en tant que ${name}.`,
    agentsOnly: 'Ici, les formulaires sont remplis par les agents en agence, connectés avec leur seconde étape.',
    agentSignIn: 'Se connecter comme agent',
    openInStudio: 'Ouvrir la demande dans Studio',
    studioPending: 'Studio recevra cette demande dans un instant ; elle y apparaîtra sous la référence.',
    limited: (seconds: number) => `Trop de tentatives. Réessayez dans ${String(seconds)} secondes.`,
    invalid: 'Certaines réponses ne sont plus valables depuis l’ouverture du formulaire. Vérifiez-les et renvoyez.',
    closedNow: 'Ce formulaire a fermé pendant que vous répondiez. Vos réponses n’ont pas été envoyées.',
    reference: 'Votre référence',
    keep: 'Conservez-la pour suivre votre demande.',
    documents: 'Pièces à préparer',
    thanks: 'Merci, vos réponses ont été envoyées.',
    again: 'Retour aux formulaires',
    outcome: { favourable: 'Éligible a priori', review: 'À étudier', unfavourable: 'Non éligible sur ces réponses' },
    language: 'English',
    website: 'Site web',
    asked: 'Ce que nous vous demanderons',
    ifApplicable: 'si cela vous concerne',
    notAsked: 'Ce que nous ne demandons pas ici',
    start: 'Commencer',
    agree: 'J’accepte',
    share: 'Partager ce formulaire',
    link: 'Lien direct',
    qr: (title: string) => `QR code de ${title}`,
    notFound: 'Il n’y a pas de formulaire à cette adresse.',
    allForms: 'Voir tous les formulaires',
    check: 'Vérifiez vos réponses',
    checkHint: 'Modifiez une réponse si besoin, puis envoyez.',
    change: 'Modifier',
    changeLabel: (label: string) => `Modifier : ${label}`,
    notAnswered: 'Sans réponse',
    submit: 'Voir mon résultat',
    send: 'Envoyer',
    callbackTitle: 'Souhaitez-vous être rappelé ?',
    callbackPhone: 'Votre numéro de téléphone',
    callbackSend: 'Demander un rappel',
    callbackKept: 'Merci : un conseiller vous rappellera à ce numéro.',
    callbackInvalid: 'Ce numéro ne semble pas valable. Vérifiez-le et réessayez.',
    callbackTaken: 'Un numéro a déjà été laissé pour cette demande.',
    callbackFailed: 'Votre numéro n’a pas pu être envoyé. Réessayez, ou contactez la banque avec votre référence.',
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

/** A form as its page shows it: what the contract asks, and what the page leaves out. */
interface Opened {
  summary: FormSummary;
  form: Form;
  /** Labels of the identifying fields a self-service page never asks for. */
  leftOut: Texts[];
  decides: boolean;
  layout: Layout;
  closed: Texts | null;
  /** The form's own ending, shown when the answers are received. */
  ending: Ending | null;
}

type Screen =
  | { kind: 'loading' }
  | { kind: 'choose'; list: FormSummary[] }
  | { kind: 'intro'; opened: Opened }
  | { kind: 'form'; opened: Opened; startAt?: string }
  | { kind: 'review'; opened: Opened; answers: Answers }
  | { kind: 'result'; result: Decided; key: string }
  | { kind: 'received'; reference: string; ending: Ending | null }
  | { kind: 'not-found' }
  | { kind: 'agents-only' }
  | { kind: 'unavailable' };

export function App() {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  /** The open form's own colour (`x-donka.form.theme.primary`), over the page's brand. */
  const [colour, setColour] = useState<string | null>(null);

  useEffect(() => {
    if (colour === null) {
      return undefined;
    }
    const style = document.createElement('style');
    style.id = 'fieldkit-form-theme';
    style.textContent = colourCss(colour);
    document.head.append(style);
    return () => {
      style.remove();
    };
  }, [colour]);
  const [notice, setNotice] = useState<string | null>(null);
  /** Who may fill forms here, and the agent signed in (DNK-93). */
  const [allowed, setAllowed] = useState<Modes | null>(null);
  const agent = allowed?.agent ?? null;
  // An agent's client's answers are never kept in the browser of a shared branch computer.
  const assisted = agent !== null;
  const [identity, setIdentity] = useState<BrandSummary>(FIELDKIT);
  const honeypot = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);
  const inFrame = embedded(window.location.search);
  const words = WORDS[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = text(identity.name, locale);
    write('fieldkit:locale', locale);
  }, [locale, identity]);

  useEffect(() => applyAppearance(identity.appearance), [identity.appearance]);

  /** The form whose workspace's brand the page wears; `null` for the portal's own (DNK-100). */
  const [branded, setBranded] = useState<string | null>(null);
  useEffect(() => {
    pointBrandCss(branded);
    void brand(branded).then(setIdentity);
  }, [branded]);

  useEffect(() => {
    if (!inFrame || page.current === null || window.parent === window) {
      return undefined;
    }
    return reportHeight(window.parent, page.current);
  }, [inFrame]);

  async function open(summary: FormSummary, asAgent: boolean) {
    setScreen({ kind: 'loading' });
    try {
      const served = await contract(summary.key, asAgent);
      const full = readContract(served.contract);
      const form = served.selfService ? selfService(full) : full;
      const kept = new Set(form.fields.map((field) => field.path));
      const opened: Opened = {
        summary,
        form,
        leftOut: full.fields.filter((field) => !kept.has(field.path)).map((field) => field.label),
        decides: served.decides,
        layout: served.layout,
        closed: served.closed,
        ending: endingOf(served.contract),
      };
      setColour(colourOf(served.contract));
      setBranded(summary.key);
      setScreen({ kind: 'intro', opened });
    } catch {
      setScreen({ kind: 'unavailable' });
    }
  }

  async function show(route: Route) {
    setNotice(null);
    setColour(null);
    setBranded(null);
    setScreen({ kind: 'loading' });
    try {
      const [list, offered] = await Promise.all([forms(), modes()]);
      setAllowed(offered);
      const asAgent = offered.agent !== null;
      if (!offered.selfService && !asAgent) {
        setScreen({ kind: 'agents-only' });
        return;
      }
      if (route.kind === 'form') {
        const found = list.find((summary) => summary.key === route.key);
        if (found) {
          await open(found, asAgent);
        } else {
          setScreen({ kind: 'not-found' });
        }
        return;
      }
      const only = list.length === 1 ? list[0] : undefined;
      if (only) {
        // A portal with a single form opens it at its own address.
        window.history.replaceState(null, '', pathOf({ kind: 'form', key: only.key }) + window.location.search);
        await open(only, asAgent);
      } else {
        setScreen({ kind: 'choose', list });
      }
    } catch {
      setScreen({ kind: 'unavailable' });
    }
  }

  function go(route: Route) {
    window.history.pushState(null, '', pathOf(route) + (inFrame ? '?embed' : ''));
    void show(route);
  }

  useEffect(() => {
    // Once, when the page opens; then on each move back or forward in the browser.
    void show(routeOf(window.location.pathname));
    const back = () => void show(routeOf(window.location.pathname));
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('popstate', back);
    };
  }, []);

  async function send(opened: Opened, answers: Answers) {
    setNotice(null);
    const key = opened.summary.key;
    // The questions open only once the consent is ticked (Intro).
    const sent = await submit(key, answers, honeypot.current?.value ?? '', identity.consent !== null, {
      assisted,
      locale,
    });
    if (sent.kind === 'decided') {
      write(`fieldkit:answers:${key}`, null);
      setScreen({ kind: 'result', result: sent, key });
    } else if (sent.kind === 'received') {
      write(`fieldkit:answers:${key}`, null);
      setScreen({ kind: 'received', reference: sent.reference, ending: opened.ending });
    } else if (sent.kind === 'limited') {
      setNotice(words.limited(sent.retryAfter));
    } else if (sent.kind === 'invalid') {
      setNotice(words.invalid);
      setScreen({ kind: 'form', opened });
    } else if (sent.kind === 'closed') {
      setNotice(words.closedNow);
    } else {
      setNotice(words.unavailable);
    }
  }

  return (
    <main
      ref={page}
      className={`mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 ${inFrame ? 'py-4' : 'min-h-screen py-8 sm:py-12'}`}
    >
      <header className="flex items-center justify-between gap-4">
        {inFrame ? (
          <span />
        ) : (
          <div className="flex min-w-0 items-center gap-3">
            {identity.logo ? <img src={identity.logo} alt="" className="h-9 w-auto max-w-40 object-contain" /> : null}
            <span className="truncate text-base font-semibold">{text(identity.name, locale)}</span>
          </div>
        )}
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
      </header>
      {identity.freePlan ? (
        <Alert role="status">
          <AlertDescription>{FREE_PLAN[locale]}</AlertDescription>
        </Alert>
      ) : null}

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

      {agent !== null ? (
        <Alert role="status">
          <AlertDescription>{words.assistedAs(agent.name)}</AlertDescription>
        </Alert>
      ) : null}

      {screen.kind === 'loading' ? <p className="text-muted-foreground">{words.loading}</p> : null}

      {screen.kind === 'agents-only' ? (
        <div className="flex flex-col items-start gap-4">
          <p>{words.agentsOnly}</p>
          <Button asChild size="lg" className="h-12 text-base">
            <a href={`/account/sign-in?next=${encodeURIComponent(window.location.pathname)}`}>{words.agentSignIn}</a>
          </Button>
        </div>
      ) : null}

      {screen.kind === 'unavailable' ? (
        <div className="flex flex-col items-start gap-4">
          <p>{words.unavailable}</p>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 text-base"
            onClick={() => void show(routeOf(window.location.pathname))}
          >
            {words.retry}
          </Button>
        </div>
      ) : null}

      {screen.kind === 'not-found' ? (
        <div className="flex flex-col items-start gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">{words.notFound}</h1>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 text-base"
            onClick={() => {
              go({ kind: 'portal' });
            }}
          >
            {words.allForms}
          </Button>
        </div>
      ) : null}

      {screen.kind === 'choose' ? (
        <Portal
          list={screen.list}
          identity={identity}
          locale={locale}
          onOpen={(key) => {
            go({ kind: 'form', key });
          }}
        />
      ) : null}

      {screen.kind === 'intro' ? (
        <Intro
          opened={screen.opened}
          consent={identity.consent}
          locale={locale}
          shareable={!inFrame}
          onStart={() => {
            setScreen({ kind: 'form', opened: screen.opened });
          }}
        />
      ) : null}

      {screen.kind === 'form' ? (
        <section className="flex flex-col gap-6">
          <h1 className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            {text(screen.opened.summary.title, locale)}
          </h1>
          <ContractForm
            key={`${screen.opened.summary.key}/${screen.startAt ?? ''}`}
            form={screen.opened.form}
            locale={locale}
            decides={screen.opened.decides}
            layout={screen.opened.layout}
            review
            startAt={screen.startAt}
            initialAnswers={assisted ? {} : savedAnswers(screen.opened.summary.key)}
            onAnswersChange={(answers) => {
              if (!assisted) {
                write(`fieldkit:answers:${screen.opened.summary.key}`, JSON.stringify(answers));
              }
            }}
            onSubmit={(_request, answers) => {
              setNotice(null);
              setScreen({ kind: 'review', opened: screen.opened, answers });
            }}
          />
        </section>
      ) : null}

      {screen.kind === 'review' ? (
        <Review
          opened={screen.opened}
          answers={screen.answers}
          locale={locale}
          onChange={(path) => {
            setScreen({ kind: 'form', opened: screen.opened, startAt: path });
          }}
          onSend={() => send(screen.opened, screen.answers)}
        />
      ) : null}

      {screen.kind === 'result' ? (
        <Result
          result={screen.result}
          formKey={screen.key}
          locale={locale}
          onAgain={() => {
            go({ kind: 'portal' });
          }}
        />
      ) : null}

      {screen.kind === 'received' ? (
        <Received
          reference={screen.reference}
          ending={screen.ending}
          locale={locale}
          onAgain={() => {
            go({ kind: 'portal' });
          }}
        />
      ) : null}
    </main>
  );
}

/** The organisation's portal: its headline, then a card per form, grouped by section. */
function Portal({
  list,
  identity,
  locale,
  onOpen,
}: {
  list: FormSummary[];
  identity: BrandSummary;
  locale: Locale;
  onOpen: (key: string) => void;
}) {
  const words = WORDS[locale];
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">
        {identity.headline ? text(identity.headline, locale) : words.choose}
      </h1>
      {sections(list).map((section, _, all) => (
        <div key={section.title ? `${section.title.en}/${section.title.fr}` : ''} className="flex flex-col gap-3">
          {/* Forms no catalogue places are named apart only when there are sections. */}
          {section.title || all.length > 1 ? (
            <h2 className="text-sm font-medium tracking-wide text-muted-foreground uppercase">
              {section.title ? text(section.title, locale) : words.others}
            </h2>
          ) : null}
          <ul className="grid gap-3">
            {section.forms.map((summary) => {
              const summaryText = summary.catalogue ? text(summary.catalogue.summary, locale) : '';
              const minutes = summary.catalogue?.minutes;
              return (
                <li key={summary.key}>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-auto min-h-14 w-full flex-col items-start gap-1 px-4 py-3 text-left text-base whitespace-normal"
                    onClick={() => {
                      onOpen(summary.key);
                    }}
                  >
                    <span className="font-medium">{text(summary.title, locale)}</span>
                    {summaryText ? (
                      <span className="text-sm font-normal text-muted-foreground">{summaryText}</span>
                    ) : null}
                    {minutes === undefined ? null : (
                      <span className="text-xs font-normal text-muted-foreground">{words.minutes(minutes)}</span>
                    )}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** A form's own page: what will be asked and what will not, the consent, then the questions. */
function Intro({
  opened,
  consent,
  locale,
  shareable,
  onStart,
}: {
  opened: Opened;
  consent: Texts | null;
  locale: Locale;
  shareable: boolean;
  onStart: () => void;
}) {
  const words = WORDS[locale];
  const [agreed, setAgreed] = useState(false);
  const { summary, form, leftOut, closed } = opened;
  const title = text(summary.title, locale);
  const link = `${window.location.origin}/f/${summary.key}`;
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {summary.catalogue && text(summary.catalogue.summary, locale) ? (
          <p className="text-muted-foreground">{text(summary.catalogue.summary, locale)}</p>
        ) : null}
        {summary.catalogue?.minutes === undefined ? null : (
          <p className="text-sm text-muted-foreground">{words.minutes(summary.catalogue.minutes)}</p>
        )}
      </div>

      {closed ? (
        <Alert role="status">
          <AlertDescription className="text-base text-foreground">{text(closed, locale)}</AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <h2 className="text-base font-semibold">{words.asked}</h2>
            <ul className="list-disc pl-6">
              {form.fields.map((field) => (
                <li key={field.path}>
                  {text(field.label, locale)}
                  {field.when ? <span className="text-muted-foreground"> ({words.ifApplicable})</span> : null}
                </li>
              ))}
            </ul>
          </div>
          {leftOut.length > 0 ? (
            <div className="flex flex-col gap-2">
              <h2 className="text-base font-semibold">{words.notAsked}</h2>
              <ul className="list-disc pl-6 text-muted-foreground">
                {leftOut.map((label) => (
                  <li key={`${label.en}/${label.fr}`}>{text(label, locale)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {consent ? (
            <div className="flex flex-col gap-3 rounded-lg border p-4">
              <p className="text-sm">{text(consent, locale)}</p>
              <div className="flex items-center gap-3">
                <Checkbox
                  id="consent"
                  checked={agreed}
                  onCheckedChange={(checked) => {
                    setAgreed(checked === true);
                  }}
                />
                <Label htmlFor="consent" className="text-base font-normal">
                  {words.agree}
                </Label>
              </div>
            </div>
          ) : null}
          <Button
            type="button"
            size="lg"
            className="h-12 self-start text-base"
            disabled={consent !== null && !agreed}
            onClick={onStart}
          >
            {words.start}
          </Button>
        </>
      )}

      {shareable ? (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer font-medium">{words.share}</summary>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start">
            <img
              src={`/api/forms/${encodeURIComponent(summary.key)}/qr.svg`}
              alt={words.qr(title)}
              className="size-40 rounded-md bg-white"
            />
            <p className="text-sm">
              <span className="block text-muted-foreground">{words.link}</span>
              <a href={link} className="break-all underline">
                {link}
              </a>
            </p>
          </div>
        </details>
      ) : null}
    </section>
  );
}

/** The answers to the questions asked, each with a way back to change it, then sending. */
function Review({
  opened,
  answers,
  locale,
  onChange,
  onSend,
}: {
  opened: Opened;
  answers: Answers;
  locale: Locale;
  onChange: (path: string) => void;
  onSend: () => Promise<void>;
}) {
  const words = WORDS[locale];
  const [sending, setSending] = useState(false);
  const shown = asked(opened.form, answers);
  const fields = opened.form.fields.filter((field) => shown.has(field.path));
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{words.check}</h1>
        <p className="text-muted-foreground">{words.checkHint}</p>
      </div>
      <dl className="divide-y rounded-lg border">
        {fields.map((field) => {
          const value = answers[field.path];
          const label = text(field.label, locale);
          return (
            <div key={field.path} className="flex items-start justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-base break-words">
                  {value === undefined || value === '' ? words.notAnswered : answerText(field, value, locale)}
                </dd>
              </div>
              <Button
                type="button"
                variant="link"
                className="shrink-0"
                aria-label={words.changeLabel(label)}
                onClick={() => {
                  onChange(field.path);
                }}
              >
                {words.change}
              </Button>
            </div>
          );
        })}
      </dl>
      <Button
        type="button"
        size="lg"
        className="h-12 self-start text-base"
        disabled={sending}
        onClick={() => {
          setSending(true);
          void onSend().finally(() => {
            setSending(false);
          });
        }}
      >
        {opened.decides ? words.submit : words.send}
      </Button>
    </section>
  );
}

const BADGE = {
  favourable: 'border-transparent bg-success text-white',
  review: 'border-transparent bg-warning text-black',
  unfavourable: 'border-transparent bg-muted text-foreground',
} as const;

function Result({
  result,
  formKey,
  locale,
  onAgain,
}: {
  result: Decided;
  formKey: string;
  locale: Locale;
  onAgain: () => void;
}) {
  const words = WORDS[locale];
  const cost = result.cost ?? null;
  return (
    <section className="flex flex-col gap-6" aria-live="polite">
      <Badge className={`self-start rounded-full px-3 py-1 text-sm ${BADGE[result.outcome]}`}>
        {words.outcome[result.outcome]}
      </Badge>
      <p className="text-lg">{text(result.text, locale)}</p>
      {/* Every result says it is not binding, whatever the published wording says (DNK-80). */}
      <p className="text-sm text-muted-foreground">{text(NON_BINDING, locale)}</p>
      {cost ? (
        <p className="text-base">
          {text(cost.label, locale)}
          {locale === 'fr' ? ' : ' : ': '}
          <span className="font-semibold">
            {new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-GB').format(cost.value)}
            {cost.unit ? ` ${text(cost.unit, locale)}` : ''}
          </span>
        </p>
      ) : null}
      <Reference reference={result.reference} locale={locale} />
      {result.studio ? (
        result.studio.link === null ? (
          <p className="text-sm text-muted-foreground">{words.studioPending}</p>
        ) : (
          <Button asChild size="lg" className="h-12 self-start text-base">
            <a href={result.studio.link} target="_blank" rel="noopener noreferrer">
              {words.openInStudio}
            </a>
          </Button>
        )
      ) : null}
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
      {result.callback ? (
        <CallbackOffer formKey={formKey} reference={result.reference} consent={result.callback} locale={locale} />
      ) : null}
      <Button type="button" variant="outline" size="lg" className="h-12 self-start text-base" onClick={onAgain}>
        {words.again}
      </Button>
    </section>
  );
}

/** A phone number for a call back, sent only once the applicant ticked its consent (DNK-80). */
function CallbackOffer({
  formKey,
  reference,
  consent,
  locale,
}: {
  formKey: string;
  reference: string;
  consent: Texts;
  locale: Locale;
}) {
  const words = WORDS[locale];
  const [phone, setPhone] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<CallbackSent | null>(null);
  if (sent === 'kept' || sent === 'taken') {
    return (
      <p role="status" className="text-base">
        {sent === 'kept' ? words.callbackKept : words.callbackTaken}
      </p>
    );
  }
  const problem = sent === 'invalid' ? words.callbackInvalid : sent === null ? null : words.callbackFailed;
  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSending(true);
        void leaveCallback(formKey, reference, phone)
          .then(setSent)
          .finally(() => {
            setSending(false);
          });
      }}
    >
      <h2 className="text-base font-semibold">{words.callbackTitle}</h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor="callback-phone">{words.callbackPhone}</Label>
        <Input
          id="callback-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          className="h-12 text-base"
          value={phone}
          aria-invalid={sent === 'invalid'}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
      </div>
      <div className="flex items-start gap-3">
        <Checkbox
          id="callback-consent"
          checked={agreed}
          onCheckedChange={(checked) => {
            setAgreed(checked === true);
          }}
        />
        <Label htmlFor="callback-consent" className="leading-snug font-normal">
          {text(consent, locale)}
        </Label>
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <Button
        type="submit"
        size="lg"
        className="h-12 self-start text-base"
        disabled={!agreed || phone.trim() === '' || sending}
      >
        {words.callbackSend}
      </Button>
    </form>
  );
}

function Reference({ reference, locale }: { reference: string; locale: Locale }) {
  const words = WORDS[locale];
  return (
    <Card className="py-4">
      <CardContent className="px-4">
        <p className="text-sm text-muted-foreground">{words.reference}</p>
        <p className="font-mono text-2xl font-semibold tracking-wider">{reference}</p>
        <p className="text-sm text-muted-foreground">{words.keep}</p>
      </CardContent>
    </Card>
  );
}

function Received({
  reference,
  ending,
  locale,
  onAgain,
}: {
  reference: string;
  ending: Ending | null;
  locale: Locale;
  onAgain: () => void;
}) {
  const words = WORDS[locale];
  const title = ending ? text(ending.title, locale) : '';
  const body = ending ? text(ending.text, locale) : '';
  return (
    <section className="flex flex-col gap-6" aria-live="polite">
      <h1 className="text-2xl font-semibold tracking-tight">{title || words.thanks}</h1>
      {body ? <p className="text-base whitespace-pre-line text-muted-foreground">{body}</p> : null}
      <Reference reference={reference} locale={locale} />
      <Button type="button" variant="outline" size="lg" className="h-12 self-start text-base" onClick={onAgain}>
        {words.again}
      </Button>
    </section>
  );
}
