import { contractOf, newDraft, readContract, type Draft } from '@donka/fieldkit-core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ContractForm } from '../src/index.ts';

function draft(): Draft {
  const built = newDraft({ en: 'Feedback', fr: 'Avis' });
  built.pages = [
    {
      title: { en: 'Your visit', fr: 'Votre visite' },
      questions: [
        {
          key: 'channels',
          kind: 'multiple',
          label: { en: 'How did you reach us?', fr: 'Comment nous avez-vous contactés ?' },
          help: { en: '', fr: '' },
          required: true,
          choices: [
            { value: 'phone', label: { en: 'Phone', fr: 'Téléphone' } },
            { value: 'branch', label: { en: 'Branch', fr: 'Agence' } },
          ],
        },
        {
          key: 'comment',
          kind: 'long',
          label: { en: 'Comment', fr: 'Commentaire' },
          help: { en: '', fr: '' },
          required: false,
          choices: [],
        },
      ],
    },
  ];
  return built;
}

describe('questions built in the editor (DNK-97)', () => {
  for (const layout of ['pages', 'questions'] as const) {
    it(`asks a multiple choice and a long text in ${layout}`, async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn();
      render(
        <ContractForm
          layout={layout}
          form={readContract(contractOf(draft()))}
          locale="fr"
          decides={false}
          onSubmit={onSubmit}
        />,
      );

      await user.click(screen.getByRole('checkbox', { name: 'Téléphone' }));
      await user.click(screen.getByRole('checkbox', { name: 'Agence' }));
      await user.click(screen.getByRole('checkbox', { name: 'Téléphone' }));
      if (layout === 'questions') {
        await user.click(screen.getByRole('button', { name: 'Suivant' }));
      }
      const comment = await screen.findByRole('textbox', { name: /Commentaire/ });
      expect(comment.tagName).toBe('TEXTAREA');
      await user.type(comment, 'Accueil rapide.{Enter}Merci.');
      await user.click(screen.getByRole('button', { name: 'Envoyer' }));

      expect(onSubmit).toHaveBeenCalledWith(
        { channels: ['branch'], comment: 'Accueil rapide.\nMerci.' },
        expect.anything(),
      );
    });
  }
});
