import { readContract, selfService } from '@donka/fieldkit-core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ContractForm } from '../src/index.ts';

const contract = {
  type: 'object',
  required: ['sector', 'income', 'loan'],
  'x-donka': {
    form: {
      steps: [
        { title: { en: 'Your job', fr: 'Votre emploi' }, fields: ['sector', 'income', 'phone'] },
        { title: { en: 'Your loan', fr: 'Votre prêt' }, fields: ['loan.amount', 'loan.months'] },
      ],
    },
  },
  properties: {
    sector: {
      type: 'string',
      enum: ['public', 'private'],
      'x-donka': {
        label: { en: 'Sector', fr: "Secteur d'activité" },
        options: {
          public: { en: 'Public sector', fr: 'Secteur public' },
          private: { en: 'Private sector', fr: 'Secteur privé' },
        },
      },
    },
    income: {
      type: 'number',
      minimum: 0,
      'x-donka': { label: { en: 'Net monthly salary', fr: 'Salaire net mensuel' } },
    },
    phone: { type: 'string', 'x-donka': { label: { en: 'Phone', fr: 'Téléphone' }, identifier: true } },
    loan: {
      type: 'object',
      required: ['amount', 'months'],
      properties: {
        amount: { type: 'number', minimum: 1, 'x-donka': { label: { en: 'Amount', fr: 'Montant' } } },
        months: {
          type: 'integer',
          minimum: 1,
          maximum: 36,
          'x-donka': { label: { en: 'Term in months', fr: 'Durée en mois' } },
        },
      },
    },
  },
};

describe('ContractForm in pages', () => {
  it('walks an applicant through the steps and sends the request the Runtime evaluates', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ContractForm layout="pages" form={selfService(readContract(contract))} locale="fr" onSubmit={onSubmit} />);

    expect(screen.getByRole('heading', { name: 'Votre emploi' })).toBeVisible();
    expect(screen.getByText('Étape 1 sur 2')).toBeVisible();
    expect(screen.queryByLabelText('Téléphone')).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Secteur public' }));
    await user.type(screen.getByLabelText('Salaire net mensuel'), '450 000');
    await user.click(screen.getByRole('button', { name: 'Suivant' }));

    expect(screen.getByRole('heading', { name: 'Votre prêt' })).toHaveFocus();
    await user.type(screen.getByLabelText('Montant'), '2000000,5');
    await user.type(screen.getByLabelText('Durée en mois'), '24');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    // Submitting is asynchronous: the form's own submit handler runs after the click resolves.
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        { sector: 'public', income: 450000, loan: { amount: 2000000.5, months: 24 } },
        { sector: 'public', income: 450000, 'loan.amount': 2000000.5, 'loan.months': 24 },
      );
    });
  });

  it("keeps the applicant on a step until it passes the contract's checks, in their language", async () => {
    const user = userEvent.setup();
    render(<ContractForm layout="pages" form={selfService(readContract(contract))} locale="en" onSubmit={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Your job' })).toBeVisible();
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
      'Answer this question.',
      'Answer this question.',
    ]);

    await user.click(screen.getByRole('radio', { name: 'Private sector' }));
    await user.type(screen.getByLabelText('Net monthly salary'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.');

    await user.clear(screen.getByLabelText('Net monthly salary'));
    await user.type(screen.getByLabelText('Net monthly salary'), '300000');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText('Amount'), '1000');
    await user.type(screen.getByLabelText('Term in months'), '48');
    await user.click(screen.getByRole('button', { name: 'See my result' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter 36 or less.');
  });

  it('goes back without losing answers, and reports each change so they can be kept', async () => {
    const user = userEvent.setup();
    const onAnswersChange = vi.fn();
    render(
      <ContractForm
        layout="pages"
        form={readContract(contract)}
        locale="en"
        onSubmit={vi.fn()}
        initialAnswers={{ sector: 'private', income: 250000 }}
        onAnswersChange={onAnswersChange}
      />,
    );

    expect(screen.getByLabelText(/^Phone/)).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Private sector' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByLabelText('Amount'), '5');
    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.getByLabelText('Net monthly salary')).toHaveValue('250000');
    expect(onAnswersChange).toHaveBeenLastCalledWith({ sector: 'private', income: 250000, 'loan.amount': 5 });
  });
});

describe('ContractForm, one question per screen', () => {
  it('asks one question at a time and sends the request the Runtime evaluates', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ContractForm form={selfService(readContract(contract))} locale="fr" onSubmit={onSubmit} />);

    expect(screen.getByRole('progressbar')).toHaveTextContent('Question 1 sur 4');
    expect(screen.getByRole('group', { name: "Secteur d'activité" })).toBeVisible();
    await user.click(screen.getByRole('radio', { name: /Secteur public/ }));
    await user.click(screen.getByRole('button', { name: 'Suivant' }));

    expect(screen.getByRole('progressbar')).toHaveTextContent('Question 2 sur 4');
    await user.type(screen.getByRole('textbox'), '450 000{Enter}');
    await screen.findByRole('group', { name: 'Montant' });
    await user.type(screen.getByRole('textbox'), '2000000,5{Enter}');
    await screen.findByRole('group', { name: 'Durée en mois' });
    await user.type(screen.getByRole('textbox'), '24');
    await user.click(screen.getByRole('button', { name: 'Voir mon résultat' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        { sector: 'public', income: 450000, loan: { amount: 2000000.5, months: 24 } },
        { sector: 'public', income: 450000, 'loan.amount': 2000000.5, 'loan.months': 24 },
      );
    });
  });

  it("stays on a question until it passes the contract's checks, in the respondent's language", async () => {
    const user = userEvent.setup();
    render(<ContractForm form={selfService(readContract(contract))} locale="en" onSubmit={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('group', { name: 'Sector' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Answer this question.');

    await user.click(screen.getByRole('radio', { name: /Private sector/ }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(screen.getByRole('textbox'), '-5');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Enter 0 or more.');
    });
    expect(screen.getByRole('group', { name: 'Net monthly salary' })).toBeVisible();

    // The problem follows each change until it is fixed.
    await user.clear(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), '300000');
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('group', { name: 'Amount' })).toBeVisible();
  });

  it('resumes at the first unanswered question, and lets an optional one be skipped', async () => {
    const user = userEvent.setup();
    render(
      <ContractForm
        form={readContract(contract)}
        locale="en"
        onSubmit={vi.fn()}
        initialAnswers={{ sector: 'private', income: 250000 }}
      />,
    );

    expect(screen.getByRole('progressbar')).toHaveTextContent('Question 3 of 5');
    expect(screen.getByRole('group', { name: /^Phone/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Back' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('group', { name: 'Amount' })).toBeVisible();
  });
});

describe('ContractForm, a question asked only for some answers (DNK-102)', () => {
  // The employer is asked only of employed applicants, as Studio writes it.
  const conditional = {
    type: 'object',
    required: ['status', 'amount'],
    properties: {
      status: {
        type: 'string',
        enum: ['employed', 'retired'],
        'x-donka': {
          label: { en: 'Status', fr: 'Situation' },
          options: { employed: { en: 'Employed', fr: 'Salarié' }, retired: { en: 'Retired', fr: 'Retraité' } },
        },
      },
      employer: {
        type: 'string',
        'x-donka': { label: { en: 'Employer', fr: 'Employeur' }, when: { field: 'status', equals: 'employed' } },
      },
      amount: { type: 'number', 'x-donka': { label: { en: 'Amount', fr: 'Montant' } } },
    },
    allOf: [
      {
        if: { required: ['status'], properties: { status: { const: 'employed' } } },
        then: { required: ['employer'] },
      },
    ],
  };

  it('asks the question one screen at a time only when the answer calls for it, and requires it then', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ContractForm form={readContract(conditional)} locale="en" onSubmit={onSubmit} />);

    expect(screen.getByRole('progressbar')).toHaveTextContent('Question 1 of 2');
    await user.click(screen.getByRole('radio', { name: /Employed/ }));
    expect(screen.getByRole('progressbar')).toHaveTextContent('Question 1 of 3');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('group', { name: 'Employer' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Answer this question.');
    await user.type(screen.getByRole('textbox'), 'State{Enter}');
    await screen.findByRole('group', { name: 'Amount' });

    // Going back and changing the answer drops the question, and its answer is not sent.
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('radio', { name: /Retired/ }));
    expect(screen.getByRole('progressbar')).toHaveTextContent('Question 1 of 2');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.type(await screen.findByRole('textbox'), '1000');
    await user.click(screen.getByRole('button', { name: 'See my result' }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        { status: 'retired', amount: 1000 },
        { status: 'retired', employer: 'State', amount: 1000 },
      );
    });
  });

  it('shows the question on a page only while the answer calls for it', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const paged = {
      ...conditional,
      'x-donka': { form: { steps: [{ title: { en: 'You', fr: 'Vous' }, fields: ['status', 'employer', 'amount'] }] } },
    };
    render(<ContractForm layout="pages" form={readContract(paged)} locale="en" onSubmit={onSubmit} />);

    expect(screen.queryByLabelText('Employer')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Employed' }));
    expect(screen.getByLabelText('Employer')).toBeVisible();
    await user.type(screen.getByLabelText('Amount'), '500');
    await user.click(screen.getByRole('button', { name: 'See my result' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Answer this question.');

    await user.click(screen.getByRole('radio', { name: 'Retired' }));
    expect(screen.queryByLabelText('Employer')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'See my result' }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ status: 'retired', amount: 500 }, expect.anything());
    });
  });
});
