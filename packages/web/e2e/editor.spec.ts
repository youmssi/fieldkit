import { readFile } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { readXlsForm, writeXlsForm } from '../../server/src/xlsx.ts';

test('a form owner builds a form, sees it on a phone, publishes it, and someone answers it', async ({ page }, info) => {
  const key = `inscription-${info.project.name}`;

  await page.goto('/account/sign-up');
  await page.getByLabel('Votre nom').fill('Mariam Traoré');
  await page.getByLabel('E-mail').fill(`mariam.${info.project.name}@club.example`);
  await page.getByLabel('Mot de passe').fill('un mot de passe assez long');
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await page.getByLabel('Nom de l’espace de travail').fill('Club de lecture');
  await page.getByRole('button', { name: 'Créer l’espace de travail' }).click();
  await expect(page.getByText('Aucun formulaire. Créez-en un, ajoutez des questions et publiez-le.')).toBeVisible();

  // A new form opens in the editor; it cannot be published without a question.
  await page.getByRole('button', { name: 'Nouveau formulaire' }).click();
  await expect(page.getByRole('heading', { name: 'Formulaire sans titre' })).toBeVisible();
  await expect(page.getByText('Ajoutez au moins une question.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publier' })).toBeDisabled();

  const title = page.getByRole('group', { name: 'Titre', exact: true });
  await title.getByLabel('Anglais').fill('Join the club');
  await title.getByLabel('Français').fill('Rejoindre le club');
  await page.getByLabel('Adresse', { exact: true }).fill(key);
  // The owner chooses pages of questions for everyone (DNK-101).
  await page.getByRole('combobox', { name: 'Questions affichées' }).click();
  await page.getByRole('option', { name: 'Pages de questions' }).click();

  // A multiple choice, then a long text moved above it.
  await page.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: 'Plusieurs choix' }).click();
  await page.getByRole('button', { name: 'Ajouter une question' }).click();
  const topics = page.getByRole('group', { name: 'Question', exact: true });
  await topics.getByLabel('Anglais').fill('Which genres?');
  await topics.getByLabel('Français').fill('Quels genres ?');
  await page.getByRole('group', { name: 'Choix 1' }).getByLabel('Français').fill('Romans');
  await page.getByRole('group', { name: 'Choix 2' }).getByLabel('Français').fill('Poésie');
  await page.getByRole('checkbox', { name: 'Obligatoire' }).check();
  await expect(page.getByLabel('Nom de la réponse')).toHaveValue('which_genres');
  await expect(page.getByRole('button', { name: 'Modifier Quels genres ?' })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Modifier Quels genres ?' }).click();

  await page.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: 'Texte long' }).click();
  await page.getByRole('button', { name: 'Ajouter une question' }).click();
  await page.getByRole('group', { name: 'Question', exact: true }).getByLabel('Français').fill('Présentez-vous');
  await page.getByRole('button', { name: 'Modifier Présentez-vous' }).click();
  await page.getByRole('button', { name: 'Monter Présentez-vous' }).click();

  await page.getByRole('group', { name: 'Titre du dernier écran' }).getByLabel('Français').fill('Bienvenue au club');
  await page
    .getByRole('group', { name: 'Texte du dernier écran' })
    .getByLabel('Français')
    .fill('Nous vous écrivons bientôt.');
  await page.getByRole('checkbox', { name: 'Utiliser la couleur de l’organisation' }).uncheck();
  await expect(page.getByRole('combobox', { name: 'Conserver les réponses' })).toHaveText('12 mois');
  await page.getByRole('combobox', { name: 'Conserver les réponses' }).click();
  await page.getByRole('option', { name: '6 mois' }).click();

  // The preview shows the questions in their order, at a phone's width.
  await page.getByRole('button', { name: 'Téléphone' }).click();
  const preview = page.getByTestId('editor-preview');
  await expect(preview.getByText('Présentez-vous')).toBeVisible();
  expect((await preview.boundingBox())?.width ?? 0).toBeLessThanOrEqual(390);

  // Kept across a reload, saved, then published.
  await expect(page.getByText('Toutes les modifications sont enregistrées.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Rejoindre le club' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Questions affichées' })).toHaveText('Pages de questions');
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByText('Publié. Il peut recevoir des réponses dès maintenant.')).toBeVisible();
  await expect(page.getByLabel('Lien')).toHaveValue(`http://127.0.0.1:8070/f/${key}`);
  await expect(page.getByLabel('Intégrer sur un site')).toHaveValue(new RegExp(`/f/${key}\\?embed`));

  // Someone answers it.
  await page.goto(`/f/${key}`);
  await expect(page.getByRole('heading', { name: 'Rejoindre le club' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'J’accepte' }).check();
  await page.getByRole('button', { name: 'Commencer' }).click();
  // Both questions on one page, as the owner chose.
  await expect(page.getByText('Étape 1 sur 1', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Présentez-vous' }).fill('Je lis beaucoup.\nSurtout le soir.');
  await page.getByRole('checkbox', { name: 'Romans' }).check();
  await page.getByRole('checkbox', { name: 'Poésie' }).check();
  await page.getByRole('button', { name: 'Vérifier mes réponses' }).click();
  await expect(page.getByText('Romans, Poésie')).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('heading', { name: 'Bienvenue au club' })).toBeVisible();
  await expect(page.getByText('Nous vous écrivons bientôt.')).toBeVisible();
  const reference = (await page.getByText(/^FK-[0-9A-Z]{4}-[0-9A-Z]{4}$/).textContent()) ?? '';

  // The owner reads it among the form's responses, opens it, exports them, then deletes it.
  await page.goto('/account');
  await page.getByRole('link', { name: '1 réponse · Rejoindre le club' }).click();
  await expect(page.getByRole('heading', { name: 'Réponses' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Quels genres ?' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Romans, Poésie' })).toBeVisible();
  await page.getByLabel('Référence').fill(reference.slice(-4));
  await page.getByRole('button', { name: 'Rechercher' }).click();
  await expect(page.getByText('1 sur 1 réponses')).toBeVisible();
  await page.getByRole('button', { name: `Ouvrir ${reference}` }).click();
  await expect(page.getByRole('heading', { name: reference })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: 'Je lis beaucoup.' })).toBeVisible();
  // The consent the respondent ticked is kept with the answers, in the words they read.
  await expect(page.getByText(/^Consentement donné le .*Banque Démo utilise vos réponses/)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Exporter en CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^${key}-\\d{4}-\\d{2}-\\d{2}\\.csv$`));
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain(`"${reference}"`);
  expect(csv).toContain('"option_1; option_2"');

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Supprimer cette réponse' }).click();
  await expect(page.getByText(`La réponse ${reference} a été supprimée.`)).toBeVisible();
  await expect(page.getByText('Aucune réponse ne correspond.')).toBeVisible();
});

test('a form owner imports an XLSForm, sees what was left out, and exports the form again', async ({ page }, info) => {
  await page.goto('/account/sign-up');
  await page.getByLabel('Votre nom').fill('Koffi Mensah');
  await page.getByLabel('E-mail').fill(`koffi.${info.project.name}@survey.example`);
  await page.getByLabel('Mot de passe').fill('un mot de passe assez long');
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await page.getByLabel('Nom de l’espace de travail').fill('Enquêtes');
  await page.getByRole('button', { name: 'Créer l’espace de travail' }).click();

  // A workbook made with KoboToolbox in mind: a location question Fieldkit has no place for.
  const workbook = await writeXlsForm(
    {
      settings: [{ form_title: 'Recensement', form_id: `recensement_${info.project.name}` }],
      choices: [
        { list_name: 'crops', name: 'maize', 'label::English (en)': 'Maize', 'label::French (fr)': 'Maïs' },
        { list_name: 'crops', name: 'rice', 'label::English (en)': 'Rice', 'label::French (fr)': 'Riz' },
      ],
      survey: [
        { type: 'integer', name: 'people', label: 'Personnes au foyer', required: 'yes', constraint: '. >= 1' },
        { type: 'select_multiple crops', name: 'crops', label: 'Cultures' },
        { type: 'geopoint', name: 'where', label: 'Position' },
      ],
    },
    [],
  );
  await page.getByLabel('Importer un XLSForm').setInputFiles({
    name: 'recensement.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(workbook),
  });
  await expect(page.getByText('Un élément n’a pas pu être repris')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'where (survey, ligne 4)' })).toBeVisible();
  await expect(page.getByText(`/f/recensement-${info.project.name}`)).toBeVisible();
  await page.getByRole('link', { name: 'Ouvrir le brouillon' }).click();

  await expect(page.getByRole('heading', { name: 'Recensement' })).toBeVisible();
  await page.getByRole('button', { name: 'Modifier Personnes au foyer' }).click();
  await expect(page.getByRole('checkbox', { name: 'Nombres entiers uniquement' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Obligatoire' })).toBeChecked();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Exporter en XLSForm' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`recensement-${info.project.name}.xlsx`);
  const read = await readXlsForm(new Uint8Array(await readFile(await download.path())));
  expect(read.survey.filter((row) => row.name !== '').map((row) => [row.type, row.name])).toEqual([
    ['begin_group', 'page_1'],
    ['integer', 'people'],
    ['select_multiple list_crops', 'crops'],
  ]);
});

test('a workspace owner previews a brand, saves it, and the workspace’s forms carry it', async ({ page }, info) => {
  const key = `adhesion-${info.project.name}`;
  await page.goto('/account/sign-up');
  await page.getByLabel('Votre nom').fill('Fatou Ndiaye');
  await page.getByLabel('E-mail').fill(`fatou.${info.project.name}@coop.example`);
  await page.getByLabel('Mot de passe').fill('un mot de passe assez long');
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await page.getByLabel('Nom de l’espace de travail').fill('Coopérative verte');
  await page.getByRole('button', { name: 'Créer l’espace de travail' }).click();

  // A published form, still in Fieldkit's colour.
  await page.getByRole('button', { name: 'Nouveau formulaire' }).click();
  const title = page.getByRole('group', { name: 'Titre', exact: true });
  await title.getByLabel('Anglais').fill('Membership');
  await title.getByLabel('Français').fill('Adhésion');
  await page.getByLabel('Adresse', { exact: true }).fill(key);
  await page.getByRole('button', { name: 'Ajouter une question' }).click();
  await page.getByRole('group', { name: 'Question', exact: true }).getByLabel('Français').fill('Votre nom');
  await expect(page.getByText('Toutes les modifications sont enregistrées.')).toBeVisible();
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByText('Publié. Il peut recevoir des réponses dès maintenant.')).toBeVisible();

  // The preview names a colour people could not read, then shows a readable one; nothing is saved yet.
  await page.goto('/account');
  const brand = page.getByRole('region', { name: 'Marque' });
  await expect(brand.getByLabel('Nom affiché sur vos formulaires')).toHaveValue('Coopérative verte');
  await brand.getByLabel('Nom affiché sur vos formulaires').fill('Coop Verte');
  await brand.getByLabel('Couleur principale', { exact: true }).last().fill('#ffff00');
  await expect(brand.getByText(/Cette couleur est trop claire/)).toBeVisible();
  await expect(brand.getByRole('button', { name: 'Enregistrer la marque' })).toBeDisabled();
  await brand.getByLabel('Couleur principale', { exact: true }).last().fill('#1b5e20');
  const light = brand.getByRole('group', { name: 'Aperçu · Clair' });
  const dark = brand.getByRole('group', { name: 'Aperçu · Sombre' });
  await expect(light.getByRole('button', { name: 'Continuer' })).toHaveCSS('background-color', 'rgb(27, 94, 32)');
  // In dark mode the colour is lightened until it stands out.
  await expect(dark.getByRole('button', { name: 'Continuer' })).not.toHaveCSS('background-color', 'rgb(27, 94, 32)');
  await brand.getByRole('combobox', { name: 'Apparence' }).click();
  await page.getByRole('option', { name: 'Claire' }).click();
  await expect(dark).toHaveCount(0);
  await brand.getByRole('button', { name: 'Enregistrer la marque' }).click();
  await expect(brand.getByText('Marque enregistrée. Vos formulaires la portent désormais.')).toBeVisible();

  // The form wears it: name, colour and light mode.
  await page.goto(`/f/${key}`);
  await expect(page.getByRole('heading', { name: 'Adhésion' })).toBeVisible();
  await expect(page).toHaveTitle('Coop Verte');
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page.getByRole('button', { name: 'Commencer' })).toHaveCSS('background-color', 'rgb(27, 94, 32)');
});
