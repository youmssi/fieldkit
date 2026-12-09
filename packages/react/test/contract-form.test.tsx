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

describe('ContractForm', () => {
  it('walks an applicant through the steps and sends the request the Runtime evaluates', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ContractForm form={selfService(readContract(contract))} locale="fr" onSubmit={onSubmit} />);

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
    render(<ContractForm form={selfService(readContract(contract))} locale="en" onSubmit={vi.fn()} />);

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
