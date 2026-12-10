import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/app.tsx';

const contract = {
  type: 'object',
  required: ['income'],
  'x-donka': { form: { title: { en: 'Salary loan', fr: 'Prêt aux salariés' } } },
  properties: {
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

const summary = { key: 'salary-loan', title: { en: 'Salary loan', fr: 'Prêt aux salariés' }, catalogue: null };

function server(submission: () => Response): Handler {
  return (url) => {
    if (url === '/api/brand') return new Response('', { status: 404 });
    if (url === '/api/forms') return Response.json({ forms: [summary] });
    if (url.endsWith('/contract'))
      return Response.json({ contract, selfService: true, decides: !url.includes('contact'), layout: 'pages' });
    return submission();
  };
}

beforeEach(() => {
  localStorage.clear();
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

    await user.type(await screen.findByLabelText('Salaire net mensuel'), '450000');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByText('Vous semblez éligible.')).toBeVisible();
    expect(screen.getByText('FK-7K2Q-9MXA')).toBeVisible();
    expect(screen.getByText('Bulletins de paie')).toBeVisible();
    expect(screen.getByText('Éligible a priori')).toBeVisible();
    expect(calls.at(-1)).toEqual({
      url: '/api/forms/salary-loan/submissions',
      body: { answers: { income: 450000 }, website: '' },
    });
    expect(localStorage.getItem('fieldkit:answers:salary-loan')).toBeNull();
  });

  it('thanks the respondent with a reference when the form has no decision', async () => {
    const user = userEvent.setup();
    serve(server(() => Response.json({ reference: 'FK-7K2Q-9MXA' })));
    render(<App />);

    await user.type(await screen.findByLabelText('Salaire net mensuel'), '450000');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByRole('heading', { name: 'Merci, vos réponses ont été envoyées.' })).toBeVisible();
    expect(screen.getByText('FK-7K2Q-9MXA')).toBeVisible();
    expect(localStorage.getItem('fieldkit:answers:salary-loan')).toBeNull();
  });

  it('keeps the answers and says so when the service is unavailable', async () => {
    const user = userEvent.setup();
    serve(server(() => new Response('', { status: 503 })));
    render(<App />);

    await user.type(await screen.findByLabelText('Salaire net mensuel'), '300000');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    expect(await screen.findByRole('status')).toHaveTextContent('momentanément indisponible');
    expect(JSON.parse(localStorage.getItem('fieldkit:answers:salary-loan') ?? '{}')).toEqual({ income: 300000 });
  });

  it('switches language and tells the applicant when to retry after too many attempts', async () => {
    const user = userEvent.setup();
    serve(server(() => new Response('{}', { status: 429, headers: { 'retry-after': '42' } })));
    render(<App />);

    await screen.findByLabelText('Salaire net mensuel');
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.lang).toBe('en');
    await user.type(screen.getByLabelText('Net monthly salary'), '1');
    await user.click(screen.getByRole('button', { name: 'See my result' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Try again in 42 seconds.');
    });
  });
});
