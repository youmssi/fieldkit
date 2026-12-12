import { expect, test, type APIRequestContext } from '@playwright/test';

/** The messages the mail catcher received for one address, newest last. */
async function mailsTo(request: APIRequestContext, address: string) {
  const response = await request.get('http://127.0.0.1:8097/mails');
  const mails = (await response.json()) as { to: string[]; subject: string; text: string }[];
  return mails.filter((mail) => mail.to.includes(address));
}

async function linkIn(request: APIRequestContext, address: string, pattern: RegExp): Promise<string> {
  let link = '';
  await expect
    .poll(async () => {
      const mail = (await mailsTo(request, address)).at(-1);
      link = /https?:\/\/\S+/.exec(mail?.text ?? '')?.[0] ?? '';
      return pattern.test(link);
    })
    .toBe(true);
  return link;
}

test('a form owner signs up, invites an editor who joins, then changes and removes them', async ({
  page,
  browser,
  request,
}, info) => {
  const owner = `awa.${info.project.name}@bank.example`;
  const editor = `kofi.${info.project.name}@bank.example`;

  // Sign-up, from the sign-in page.
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Se connecter' })).toBeVisible();
  await page.getByRole('link', { name: 'Créer un compte' }).click();
  await page.getByLabel('Votre nom').fill('Awa Sylla');
  await page.getByLabel('E-mail').fill(owner);
  await page.getByLabel('Mot de passe').fill('court');
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await expect(page.getByText('Au moins 12 caractères.')).toBeVisible();
  await page.getByLabel('Mot de passe').fill('un mot de passe assez long');
  await page.getByRole('button', { name: 'Créer un compte' }).click();

  // A first workspace.
  await expect(page.getByRole('heading', { name: 'Nommez votre espace de travail' })).toBeVisible();
  await page.getByLabel('Nom de l’espace de travail').fill('Crédit aux particuliers');
  await page.getByRole('button', { name: 'Créer l’espace de travail' }).click();
  await expect(page.getByRole('heading', { name: 'Crédit aux particuliers' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /Awa Sylla/ })).toBeVisible();

  // The owner invites an editor; the invitation arrives by email.
  await page.getByLabel('E-mail').fill(editor);
  await page.getByRole('button', { name: 'Inviter' }).click();
  await expect(page.getByText(`Invitation envoyée à ${editor}.`)).toBeVisible();
  await expect(page.getByText(`${editor} · Éditeur`)).toBeVisible();
  const invitation = await linkIn(request, editor, /\/account\/invitation\//);

  // The editor opens it, creates their account on the way, and joins.
  const other = await browser.newContext({
    locale: 'fr-FR',
    extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${info.project.name === 'mobile-light' ? '11' : '12'}` },
  });
  const guest = await other.newPage();
  await guest.goto(invitation);
  await expect(guest.getByRole('heading', { name: 'Se connecter' })).toBeVisible();
  await guest.getByRole('link', { name: 'Créer un compte' }).click();
  await guest.getByLabel('Votre nom').fill('Kofi Mensah');
  await guest.getByLabel('E-mail').fill(editor);
  await guest.getByLabel('Mot de passe').fill('kofi a un long mot de passe');
  await guest.getByRole('button', { name: 'Créer un compte' }).click();
  await expect(guest.getByRole('heading', { name: 'Rejoindre Crédit aux particuliers' })).toBeVisible();
  await expect(guest.getByText('Vous êtes invité comme éditeur.')).toBeVisible();
  await guest.getByRole('button', { name: 'Accepter l’invitation' }).click();
  await expect(guest.getByRole('heading', { name: 'Crédit aux particuliers' })).toBeVisible();
  // An editor sees the members but cannot invite.
  await expect(guest.getByRole('heading', { name: 'Inviter un collègue' })).toHaveCount(0);

  // The owner makes the editor an owner, then removes them.
  await page.reload();
  await page.getByRole('combobox', { name: 'Rôle de Kofi Mensah' }).click();
  await page.getByRole('option', { name: 'Propriétaire' }).click();
  await expect(page.getByRole('combobox', { name: 'Rôle de Kofi Mensah' })).toHaveText('Propriétaire');
  await page.getByRole('button', { name: 'Retirer Kofi Mensah' }).click();
  await expect(page.getByRole('cell', { name: /Kofi Mensah/ })).toHaveCount(0);

  // The editor, no longer a member, signs out.
  await guest.reload();
  await guest.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(guest.getByRole('heading', { name: 'Se connecter' })).toBeVisible();
  await other.close();
});

test('a form owner who forgot their password resets it by email and signs in again', async ({
  page,
  request,
}, info) => {
  const owner = `mariama.${info.project.name}@bank.example`;
  await page.goto('/account/sign-up');
  await page.getByLabel('Votre nom').fill('Mariama Bah');
  await page.getByLabel('E-mail').fill(owner);
  await page.getByLabel('Mot de passe').fill('un premier mot de passe');
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await expect(page.getByRole('heading', { name: 'Nommez votre espace de travail' })).toBeVisible();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();

  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
  await page.getByLabel('E-mail').fill(owner);
  await page.getByRole('button', { name: 'Envoyer le lien' }).click();
  await expect(page.getByText(/un lien est en route/)).toBeVisible();
  const link = await linkIn(request, owner, /reset-password/);
  expect((await mailsTo(request, owner)).at(-1)?.subject).toBe('Réinitialisez votre mot de passe Fieldkit');

  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Choisissez un nouveau mot de passe' })).toBeVisible();
  await page.getByLabel('Nouveau mot de passe').fill('un second mot de passe');
  await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
  await expect(page.getByText(/Votre mot de passe est changé/)).toBeVisible();
  await page.getByRole('button', { name: 'Se connecter' }).click();

  await page.getByLabel('E-mail').fill(owner);
  await page.getByLabel('Mot de passe').fill('un premier mot de passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Cet e-mail et ce mot de passe ne correspondent à aucun compte.')).toBeVisible();
  await page.getByLabel('Mot de passe').fill('un second mot de passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Nommez votre espace de travail' })).toBeVisible();

  // The same link does not work twice.
  await page.goto(link);
  await expect(page.getByText('Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.')).toBeVisible();
});

test('a workspace owner adds the organisation’s domain and is told how to prove it', async ({ page }, info) => {
  const domain = `formulaires-${info.project.name}.coop.example`;
  await page.goto('/account/sign-up');
  await page.getByLabel('Votre nom').fill('Ibrahima Sow');
  await page.getByLabel('E-mail').fill(`ibrahima.${info.project.name}@coop.example`);
  await page.getByLabel('Mot de passe').fill('un mot de passe assez long');
  await page.getByRole('button', { name: 'Créer un compte' }).click();
  await page.getByLabel('Nom de l’espace de travail').fill('Coopérative du fleuve');
  await page.getByRole('button', { name: 'Créer l’espace de travail' }).click();

  const domains = page.getByRole('region', { name: 'Domaines' });
  await domains.getByLabel('Domaine').fill('pas un domaine');
  await domains.getByRole('button', { name: 'Ajouter le domaine' }).click();
  await expect(domains.getByText('Indiquez un nom de domaine, par exemple formulaires.exemple.org.')).toBeVisible();

  await domains.getByLabel('Domaine').fill(domain.toUpperCase());
  await domains.getByRole('button', { name: 'Ajouter le domaine' }).click();
  const entry = domains.getByRole('group', { name: domain });
  await expect(entry.getByText('À prouver')).toBeVisible();
  await expect(
    entry.getByText(`Ajoutez un enregistrement TXT nommé _fieldkit.${domain} avec la valeur :`),
  ).toBeVisible();
  await expect(entry.getByText(/^fieldkit-verify=[0-9a-f]{32}$/)).toBeVisible();
  await expect(
    entry.getByText(`Faites pointer ${domain} vers portals.fieldkit.test (enregistrement CNAME).`),
  ).toBeVisible();

  // The record does not exist: the domain stays to prove.
  await entry.getByRole('button', { name: 'Vérifier l’enregistrement' }).click();
  await expect(domains.getByText(/L’enregistrement TXT n’est pas encore visible/)).toBeVisible();
  await expect(entry.getByText('À prouver')).toBeVisible();

  await entry.getByRole('button', { name: `Retirer ${domain}` }).click();
  await expect(entry).toHaveCount(0);
});
