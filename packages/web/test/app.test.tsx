import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/app.tsx';

const contract = {
  type: 'object',
  required: ['income'],
  'x-donka': { form: { title: { en: 'Salary loan', fr: 'Prêt aux salariés' } } },
  properties: {
    phone: { type: 'string', 'x-donka': { label: { en: 'Phone', fr: 'Téléphone' }, identifier: true } },
    income: {
      type: 'number',
      minimum: 0,
      'x-donka': { label: { en: 'Net monthly salary', fr: 'Salaire net mensuel' } },
    },
  },
};

type Handler = (url: string, init?: RequestInit) => Response;

function serve(handler: Handler) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      calls.push({ url: input, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      return Promise.resolve(handler(input, init));
    }),
  );
  return calls;
}

const summary = {
  key: 'salary-loan',
  title: { en: 'Salary loan', fr: 'Prêt aux salariés' },
  catalogue: null,
  closed: false,
};

interface Options {
  brand?: Record<string, unknown>;
  list?: (typeof summary)[];
  closed?: { en: string; fr: string } | null;
  modes?: { selfService: boolean; assisted: boolean; agent: { name: string; email: string } | null };
}

function server(submission: () => Response, options: Options = {}): Handler {
  return (url) => {
    if (url === '/api/brand' || url.startsWith('/api/brand?form=')) {
      return options.brand ? Response.json(options.brand) : new Response('', { status: 404 });
    }
    if (url === '/api/forms') return Response.json({ forms: options.list ?? [summary] });
    if (url === '/api/modes')
      return Response.json(options.modes ?? { selfService: true, assisted: false, agent: null });
    if (url.endsWith('/contract') || url.endsWith('/contract?mode=assisted'))
      return Response.json({
        contract,
        selfService: !url.endsWith('?mode=assisted'),
        decides: !url.includes('contact'),
        layout: 'pages',
        closed: options.closed ?? null,
      });
    return submission();
  };
}

/** From the form's page to the summary: start, answer, then review. */
async function answer(user: ReturnType<typeof userEvent.setup>, salary: string) {
  await user.click(await screen.findByRole('button', { name: 'Commencer' }));
  await user.type(await screen.findByLabelText('Salaire net mensuel'), salary);
  await user.click(screen.getByRole('button', { name: 'Vérifier mes réponses' }));
  await screen.findByRole('heading', { name: 'Vérifiez vos réponses' });
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-GN');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('App', () => {
  it('opens the only form, sends the answers and shows the result with its reference', async () => {
    const user = userEvent.setup();
    const calls = serve(
      server(() =>
        Response.json({
          reference: 'FK-7K2Q-9MXA',
          outcome: 'favourable',
          text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
          documents: [{ en: 'Payslips', fr: 'Bulletins de paie' }],
        }),
      ),
    );
    render(<App />);

    // A portal with one form opens it at its own address.
    expect(await screen.findByRole('heading', { name: 'Prêt aux salariés' })).toBeVisible();
    expect(window.location.pathname).toBe('/f/salary-loan');
    await answer(user, '450000');
    expect(screen.getByText('450 000')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByText('Vous semblez éligible.')).toBeVisible();
    expect(screen.getByText('FK-7K2Q-9MXA')).toBeVisible();
    expect(screen.getByText('Bulletins de paie')).toBeVisible();
    expect(screen.getByText('Éligible a priori')).toBeVisible();
    expect(calls.at(-1)).toEqual({
      url: '/api/forms/salary-loan/submissions',
      body: { answers: { income: 450000 }, website: '', consent: false },
    });
    expect(localStorage.getItem('fieldkit:answers:salary-loan')).toBeNull();
  });

  it('labels the result non-binding, shows the indicative cost and takes a call-back number with its consent (DNK-80)', async () => {
    const user = userEvent.setup();
    let callback = 0;
    const calls = serve((url, init) => {
      if (url.endsWith('/callback')) {
        callback += 1;
        return callback === 1
          ? Response.json({ error: 'invalid_phone' }, { status: 400 })
          : Response.json({ kept: true });
      }
      return server(() =>
        Response.json({
          reference: 'FK-7K2Q-9MXA',
          outcome: 'favourable',
          text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
          documents: [],
          cost: {
            label: { en: 'Indicative monthly payment', fr: 'Mensualité indicative' },
            value: 412500,
            unit: { en: 'GNF', fr: 'GNF' },
          },
          callback: { en: 'Call me back on this number.', fr: 'J’accepte d’être rappelé à ce numéro.' },
        }),
      )(url, init);
    });
    render(<App />);

    await answer(user, '450000');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));
    expect(await screen.findByText(/Résultat indicatif, sans engagement/)).toBeVisible();
    expect(screen.getByText(/Mensualité indicative/)).toHaveTextContent(/412\s500 GNF/);

    // Nothing is sent before the consent is ticked.
    const ask = screen.getByRole('button', { name: 'Demander un rappel' });
    await user.type(screen.getByLabelText('Votre numéro de téléphone'), '62');
    expect(ask).toBeDisabled();
    await user.click(screen.getByLabelText('J’accepte d’être rappelé à ce numéro.'));
    await user.click(ask);
    expect(await screen.findByRole('alert')).toHaveTextContent('ne semble pas valable');

    await user.type(screen.getByLabelText('Votre numéro de téléphone'), '0 12 34 56');
    await user.click(ask);
    expect(await screen.findByText('Merci : un conseiller vous rappellera à ce numéro.')).toBeVisible();
    expect(calls.at(-1)).toEqual({
      url: '/api/forms/salary-loan/submissions/FK-7K2Q-9MXA/callback',
      body: { phone: '620 12 34 56', consent: true },
    });
  });

  it('shows no call-back offer nor cost when the result carries none', async () => {
    const user = userEvent.setup();
    serve(
      server(() =>
        Response.json({
          reference: 'FK-1',
          outcome: 'unfavourable',
          text: { en: 'Not on these answers.', fr: 'Pas sur ces réponses.' },
          documents: [],
          cost: null,
        }),
      ),
    );
    render(<App />);
    await answer(user, '1');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));
    expect(await screen.findByText('Pas sur ces réponses.')).toBeVisible();
    expect(screen.getByText(/sans engagement/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Demander un rappel' })).toBeNull();
  });

  it('sends an agent to sign in when the forms here are filled in branches only (DNK-93)', async () => {
    serve(
      server(() => new Response('', { status: 500 }), { modes: { selfService: false, assisted: true, agent: null } }),
    );
    render(<App />);

    expect(
      await screen.findByText(
        'Ici, les formulaires sont remplis par les agents en agence, connectés avec leur seconde étape.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Se connecter comme agent' })).toHaveAttribute(
      'href',
      '/account/sign-in?next=%2F',
    );
    expect(screen.queryByRole('button', { name: 'Commencer' })).toBeNull();
  });

  it('lets a signed-in agent fill the form with a client and open the request in Studio (DNK-93)', async () => {
    const user = userEvent.setup();
    const calls = serve(
      server(
        () =>
          Response.json({
            reference: 'FK-7K2Q-9MXA',
            outcome: 'favourable',
            text: { en: 'You look eligible.', fr: 'Vous semblez éligible.' },
            documents: [],
            studio: { link: 'https://studio.bank.example/fr/projects/request/?p=p1&r=r1' },
          }),
        { modes: { selfService: false, assisted: true, agent: { name: 'Awa Diallo', email: 'awa@bank.example' } } },
      ),
    );
    render(<App />);

    expect(await screen.findByText(/Awa Diallo/)).toBeVisible();
    // The agent sees the whole form, the questions that identify the client included.
    await user.click(await screen.findByRole('button', { name: 'Commencer' }));
    await user.type(await screen.findByLabelText(/^Téléphone/), '620000000');
    await user.click(screen.getByRole('button', { name: 'Suivant' }));
    await user.type(await screen.findByLabelText('Salaire net mensuel'), '450000');
    await user.click(screen.getByRole('button', { name: 'Vérifier mes réponses' }));
    await screen.findByRole('heading', { name: 'Vérifiez vos réponses' });
    expect(localStorage.getItem('fieldkit:answers:salary-loan')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByText('Vous semblez éligible.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ouvrir la demande dans Studio' })).toHaveAttribute(
      'href',
      'https://studio.bank.example/fr/projects/request/?p=p1&r=r1',
    );
    expect(calls.at(-1)).toEqual({
      url: '/api/forms/salary-loan/submissions',
      body: {
        answers: { phone: '620000000', income: 450000 },
        website: '',
        consent: false,
        mode: 'assisted',
        locale: 'fr',
      },
    });
  });

  it('thanks the respondent with a reference when the form has no decision', async () => {
    const user = userEvent.setup();
    serve(server(() => Response.json({ reference: 'FK-7K2Q-9MXA' })));
    render(<App />);

    await answer(user, '450000');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByRole('heading', { name: 'Merci, vos réponses ont été envoyées.' })).toBeVisible();
    expect(screen.getByText('FK-7K2Q-9MXA')).toBeVisible();
    expect(localStorage.getItem('fieldkit:answers:salary-loan')).toBeNull();
  });

  it('keeps the answers and says so when the service is unavailable', async () => {
    const user = userEvent.setup();
    serve(server(() => new Response('', { status: 503 })));
    render(<App />);

    await answer(user, '300000');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByRole('status')).toHaveTextContent('momentanément indisponible');
    expect(JSON.parse(localStorage.getItem('fieldkit:answers:salary-loan') ?? '{}')).toEqual({ income: 300000 });
  });

  it('switches language and tells the applicant when to retry after too many attempts', async () => {
    const user = userEvent.setup();
    serve(server(() => new Response('{}', { status: 429, headers: { 'retry-after': '42' } })));
    render(<App />);

    await screen.findByRole('button', { name: 'Commencer' });
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.lang).toBe('en');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.type(await screen.findByLabelText('Net monthly salary'), '1');
    await user.click(screen.getByRole('button', { name: 'Review my answers' }));
    await user.click(await screen.findByRole('button', { name: 'See my result' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Try again in 42 seconds.');
    });
  });

  it("lists the forms under the portal's headline, and opens a card at the form's own address", async () => {
    const user = userEvent.setup();
    const other = { ...summary, key: 'contact', title: { en: 'Contact us', fr: 'Contactez-nous' } };
    serve(
      server(() => Response.json({ reference: 'FK-1' }), {
        brand: { name: 'Banque Démo', logo: null, appearance: 'light', headline: { en: 'Loans', fr: 'Vos prêts' } },
        list: [summary, other],
      }),
    );
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Vos prêts' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Contactez-nous/ }));
    expect(await screen.findByRole('heading', { name: 'Contactez-nous' })).toBeVisible();
    expect(window.location.pathname).toBe('/f/contact');
    expect(screen.getByRole('link', { name: /\/f\/contact$/ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'QR code de Contactez-nous' })).toHaveAttribute(
      'src',
      '/api/forms/contact/qr.svg',
    );
  });

  it('says the first answer may be slow when the service runs on a free plan', async () => {
    serve(server(() => Response.json({ reference: 'FK-1' }), { brand: { name: 'Démo', freePlan: true } }));
    render(<App />);

    expect(await screen.findByText(/offre gratuite qui se met en veille/)).toBeVisible();
  });

  it('says what is asked, asks for consent before the questions, and lets an answer be changed', async () => {
    const user = userEvent.setup();
    serve(
      server(() => Response.json({ reference: 'FK-1' }), {
        brand: { name: 'Banque', consent: { en: 'I agree to…', fr: 'J’accepte que mes réponses…' } },
      }),
    );
    render(<App />);

    expect(await screen.findByText('Ce que nous vous demanderons')).toBeVisible();
    expect(screen.getByText('Ce que nous ne demandons pas ici')).toBeVisible();
    expect(screen.getByText('Téléphone')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Commencer' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'J’accepte' }));
    await answer(user, '1000');

    await user.click(screen.getByRole('button', { name: 'Modifier : Salaire net mensuel' }));
    const salary = await screen.findByLabelText('Salaire net mensuel');
    await user.clear(salary);
    await user.type(salary, '2000');
    await user.click(screen.getByRole('button', { name: 'Vérifier mes réponses' }));
    expect(await screen.findByText('2 000')).toBeVisible();
  });

  it('shows the closing message of a closed form, and "not found" for an unknown address', async () => {
    const closed = { en: 'Closed for the season.', fr: 'Fermé pour la saison.' };
    serve(server(() => new Response('', { status: 410 }), { closed }));
    window.history.replaceState(null, '', '/f/salary-loan');
    const first = render(<App />);
    expect(await screen.findByText('Fermé pour la saison.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Commencer' })).toBeNull();
    first.unmount();

    window.history.replaceState(null, '', '/f/unknown');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Il n’y a pas de formulaire à cette adresse.' })).toBeVisible();
  });
});
