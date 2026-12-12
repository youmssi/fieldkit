/**
 * The workspace's own domains (DNK-99), when Fieldkit is hosted: an owner adds the
 * organisation's domain, proves it with a DNS TXT record and points it at Fieldkit, which then
 * serves the workspace's portal there, in its brand, with a certificate of its own. Shown only to
 * owners, and only when the server offers it.
 */
import { type Locale } from '@donka/fieldkit-core';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { useEffect, useState, type SyntheticEvent } from 'react';

import { call, Notice } from './editor.tsx';

const WORDS = {
  en: {
    title: 'Domains',
    hint: 'Serve your forms on your organisation’s own domain, in your brand.',
    domain: 'Domain',
    add: 'Add the domain',
    proven: 'Proven',
    toProve: 'To prove',
    steps: 'At your DNS provider:',
    txt: (name: string) => `Add a TXT record named ${name} with the value:`,
    cname: (domain: string, target: string) => `Point ${domain} at ${target} (CNAME record).`,
    live: (domain: string) =>
      `Your portal answers at https://${domain}; its certificate is obtained on the first visit.`,
    verify: 'Check the record',
    remove: (domain: string) => `Remove ${domain}`,
    notProven: 'The TXT record is not visible yet. DNS changes can take up to an hour to show.',
    invalid: 'Enter a domain name, such as forms.example.org.',
    taken: 'Another workspace already added this domain.',
    failed: 'That did not work. Try again.',
  },
  fr: {
    title: 'Domaines',
    hint: 'Servez vos formulaires sur le domaine de votre organisation, à votre marque.',
    domain: 'Domaine',
    add: 'Ajouter le domaine',
    proven: 'Prouvé',
    toProve: 'À prouver',
    steps: 'Chez votre fournisseur DNS :',
    txt: (name: string) => `Ajoutez un enregistrement TXT nommé ${name} avec la valeur :`,
    cname: (domain: string, target: string) => `Faites pointer ${domain} vers ${target} (enregistrement CNAME).`,
    live: (domain: string) =>
      `Votre portail répond sur https://${domain} ; son certificat est obtenu à la première visite.`,
    verify: 'Vérifier l’enregistrement',
    remove: (domain: string) => `Retirer ${domain}`,
    notProven: 'L’enregistrement TXT n’est pas encore visible. Une modification DNS peut prendre jusqu’à une heure.',
    invalid: 'Indiquez un nom de domaine, par exemple formulaires.exemple.org.',
    taken: 'Un autre espace de travail a déjà ajouté ce domaine.',
    failed: 'Cela n’a pas fonctionné. Réessayez.',
  },
};

interface Domain {
  domain: string;
  verified: boolean;
  proof: { name: string; value: string };
}

interface Listed {
  target: string;
  domains: Domain[];
}

export function WorkspaceDomains({ workspace, locale }: { workspace: string; locale: Locale }) {
  const words = WORDS[locale];
  const path = `/api/workspaces/${encodeURIComponent(workspace)}/domains`;
  const [listed, setListed] = useState<Listed | null>(null);
  const [domain, setDomain] = useState('');
  const [notice, setNotice] = useState<{ text: string; tone: 'status' | 'alert' } | null>(null);

  async function load() {
    // Not offered by this server, or not an owner: nothing to show.
    const { data } = await call<Listed>(path);
    setListed(data);
  }

  useEffect(() => {
    void load();
  }, [workspace]);

  if (listed === null) {
    return null;
  }

  async function add(event: SyntheticEvent) {
    event.preventDefault();
    const { status, error } = await call<Domain>(path, 'POST', { domain });
    if (status === 201) {
      setDomain('');
      setNotice(null);
      await load();
      return;
    }
    setNotice({
      text: error === 'invalid_domain' ? words.invalid : error === 'domain_taken' ? words.taken : words.failed,
      tone: 'alert',
    });
  }

  async function verify(name: string) {
    const { status, error } = await call<Domain>(`${path}/${encodeURIComponent(name)}/verify`, 'POST', {});
    setNotice(status === 200 ? null : { text: error === 'not_proven' ? words.notProven : words.failed, tone: 'alert' });
    await load();
  }

  async function remove(name: string) {
    const { status } = await call<null>(`${path}/${encodeURIComponent(name)}`, 'DELETE');
    setNotice(status === 204 ? null : { text: words.failed, tone: 'alert' });
    await load();
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="workspace-domains">
      <div className="flex flex-col gap-1">
        <h2 id="workspace-domains" className="text-lg font-semibold">
          {words.title}
        </h2>
        <p className="text-sm text-muted-foreground">{words.hint}</p>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Card>
        <CardContent className="flex flex-col gap-6">
          <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(event) => void add(event)}>
            <Field className="flex-1">
              <FieldLabel htmlFor="workspace-domain">{words.domain}</FieldLabel>
              <Input
                id="workspace-domain"
                value={domain}
                placeholder="formulaires.exemple.org"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setDomain(event.target.value);
                }}
              />
            </Field>
            <Button type="submit" disabled={domain.trim() === ''}>
              {words.add}
            </Button>
          </form>
          {listed.domains.map((entry) => (
            <div
              key={entry.domain}
              className="flex flex-col gap-3 border-t pt-4"
              role="group"
              aria-label={entry.domain}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium break-all">{entry.domain}</span>
                <Badge variant={entry.verified ? 'default' : 'secondary'}>
                  {entry.verified ? words.proven : words.toProve}
                </Badge>
              </div>
              {entry.verified ? (
                <p className="text-sm text-muted-foreground">{words.live(entry.domain)}</p>
              ) : (
                <div className="flex flex-col gap-2 text-sm">
                  <p>{words.steps}</p>
                  <ol className="flex list-decimal flex-col gap-2 pl-5">
                    <li>
                      {words.txt(entry.proof.name)}
                      <code className="mt-1 block rounded bg-muted px-2 py-1 break-all">{entry.proof.value}</code>
                    </li>
                    <li>{words.cname(entry.domain, listed.target)}</li>
                  </ol>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {entry.verified ? null : (
                  <Button type="button" onClick={() => void verify(entry.domain)}>
                    {words.verify}
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => void remove(entry.domain)}>
                  {words.remove(entry.domain)}
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
