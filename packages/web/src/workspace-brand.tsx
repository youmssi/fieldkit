/**
 * The workspace's own brand (DNK-100): its name, logo, main colour, font, corner radius and
 * appearance. A preview shows the change, light and dark, before an owner saves it; the
 * workspace's forms then carry it. fieldkit-server checks the brand, so the preview and the
 * saved theme come from the same rules.
 */
import { type Locale } from '@donka/fieldkit-core';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldGroup, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
import { useEffect, useState, type ChangeEvent } from 'react';

import { Notice } from './editor.tsx';

const FONTS = ['system', 'inter', 'ibm-plex-sans', 'source-serif'] as const;
type Font = (typeof FONTS)[number];
const APPEARANCES = ['device', 'light', 'dark'] as const;
type Appearance = (typeof APPEARANCES)[number];
const RADII = ['fieldkit', '0', '0.25', '0.5', '0.75', '1'] as const;
const LOGO_MAX_BYTES = 512 * 1024;

const WORDS = {
  en: {
    title: 'Brand',
    hint: 'Your forms show this name, logo and colour. Nothing changes until you save.',
    ownersOnly: 'Only the workspace’s owners change its brand.',
    name: 'Name shown on your forms',
    logo: 'Logo',
    logoHint: 'SVG, PNG, WebP or JPEG, up to 512 KB.',
    removeLogo: 'Remove the logo',
    colour: 'Main colour',
    colourHint: 'Written #rrggbb; leave empty for Fieldkit’s colour.',
    font: 'Font',
    fonts: { system: 'The device’s', inter: 'Inter', 'ibm-plex-sans': 'IBM Plex Sans', 'source-serif': 'Source Serif' },
    radius: 'Corners',
    radii: {
      fieldkit: 'Fieldkit’s',
      '0': 'Square',
      '0.25': 'Slightly rounded',
      '0.5': 'Rounded',
      '0.75': 'More rounded',
      '1': 'Very rounded',
    },
    appearance: 'Appearance',
    appearances: { device: 'As the device', light: 'Light', dark: 'Dark' },
    preview: 'Preview',
    light: 'Light',
    dark: 'Dark',
    sampleQuestion: 'Your full name',
    sampleButton: 'Continue',
    save: 'Save the brand',
    saved: 'Brand saved. Your forms now carry it.',
    reset: 'Use Fieldkit’s brand',
    wasReset: 'Your forms carry Fieldkit’s brand again.',
    tooLarge: 'This logo is over 512 KB.',
    failed: 'That did not work. Try again.',
    refused: (reason: string) => {
      if (reason.startsWith('primary:') && reason.includes('too light')) {
        return 'This colour is too light to stand out on a white page (under 3:1). Choose a darker one.';
      }
      if (reason.startsWith('primary: no text')) {
        return 'No text is readable on this colour (4.5:1). Choose a darker or a lighter one.';
      }
      if (reason.startsWith('primary:')) {
        return 'Write the colour #rrggbb.';
      }
      if (reason.startsWith('name:')) {
        return 'Give the name shown on your forms.';
      }
      if (reason.startsWith('logo:')) {
        return 'The logo must be an SVG, PNG, WebP or JPEG image of up to 512 KB.';
      }
      return `This brand is refused: ${reason}`;
    },
  },
  fr: {
    title: 'Marque',
    hint: 'Vos formulaires affichent ce nom, ce logo et cette couleur. Rien ne change avant l’enregistrement.',
    ownersOnly: 'Seuls les propriétaires de l’espace modifient sa marque.',
    name: 'Nom affiché sur vos formulaires',
    logo: 'Logo',
    logoHint: 'SVG, PNG, WebP ou JPEG, jusqu’à 512 Ko.',
    removeLogo: 'Retirer le logo',
    colour: 'Couleur principale',
    colourHint: 'Au format #rrvvbb ; laissez vide pour la couleur de Fieldkit.',
    font: 'Police',
    fonts: {
      system: 'Celle de l’appareil',
      inter: 'Inter',
      'ibm-plex-sans': 'IBM Plex Sans',
      'source-serif': 'Source Serif',
    },
    radius: 'Coins',
    radii: {
      fieldkit: 'Ceux de Fieldkit',
      '0': 'Carrés',
      '0.25': 'Légèrement arrondis',
      '0.5': 'Arrondis',
      '0.75': 'Plus arrondis',
      '1': 'Très arrondis',
    },
    appearance: 'Apparence',
    appearances: { device: 'Comme l’appareil', light: 'Claire', dark: 'Sombre' },
    preview: 'Aperçu',
    light: 'Clair',
    dark: 'Sombre',
    sampleQuestion: 'Votre nom complet',
    sampleButton: 'Continuer',
    save: 'Enregistrer la marque',
    saved: 'Marque enregistrée. Vos formulaires la portent désormais.',
    reset: 'Reprendre la marque de Fieldkit',
    wasReset: 'Vos formulaires portent de nouveau la marque de Fieldkit.',
    tooLarge: 'Ce logo dépasse 512 Ko.',
    failed: 'Cela n’a pas fonctionné. Réessayez.',
    refused: (reason: string) => {
      if (reason.startsWith('primary:') && reason.includes('too light')) {
        return 'Cette couleur est trop claire pour ressortir sur une page blanche (moins de 3:1). Choisissez-en une plus foncée.';
      }
      if (reason.startsWith('primary: no text')) {
        return 'Aucun texte n’est lisible sur cette couleur (4,5:1). Choisissez-en une plus foncée ou plus claire.';
      }
      if (reason.startsWith('primary:')) {
        return 'Écrivez la couleur au format #rrvvbb.';
      }
      if (reason.startsWith('name:')) {
        return 'Indiquez le nom affiché sur vos formulaires.';
      }
      if (reason.startsWith('logo:')) {
        return 'Le logo doit être une image SVG, PNG, WebP ou JPEG de 512 Ko au plus.';
      }
      return `Cette marque est refusée : ${reason}`;
    },
  },
};

interface Brand {
  name: { en: string; fr: string };
  primary: string | null;
  font: Font;
  radius: number | null;
  appearance: Appearance;
}

interface Kept {
  brand: Brand | null;
  logo: string | null;
  owner: boolean;
}

interface Choice {
  name: string;
  primary: string;
  font: Font;
  radius: (typeof RADII)[number];
  appearance: Appearance;
}

function choiceOf(brand: Brand | null, fallbackName: string): Choice {
  const radius = brand?.radius === null || brand?.radius === undefined ? 'fieldkit' : String(brand.radius);
  return {
    name: brand?.name.fr ?? fallbackName,
    primary: brand?.primary ?? '',
    font: brand?.font ?? 'system',
    radius: (RADII as readonly string[]).includes(radius) ? (radius as Choice['radius']) : 'fieldkit',
    appearance: brand?.appearance ?? 'device',
  };
}

function brandOf(choice: Choice): Record<string, unknown> {
  return {
    name: choice.name,
    primary: choice.primary.trim() === '' ? null : choice.primary.trim(),
    font: choice.font,
    radius: choice.radius === 'fieldkit' ? null : Number(choice.radius),
    appearance: choice.appearance,
  };
}

async function send(
  path: string,
  method: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> | null }> {
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: response.status, json };
  } catch {
    return { status: 0, json: null };
  }
}

const PREVIEW_STYLE = 'fieldkit-brand-preview';

export function WorkspaceBrand({ workspace, name, locale }: { workspace: string; name: string; locale: Locale }) {
  const words = WORDS[locale];
  const path = `/api/workspaces/${encodeURIComponent(workspace)}/brand`;
  const [kept, setKept] = useState<Kept | null>(null);
  const [choice, setChoice] = useState<Choice>(() => choiceOf(null, name));
  const [logo, setLogo] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'status' | 'alert' } | null>(null);

  async function load() {
    const { status, json } = await send(path, 'GET');
    if (status !== 200 || json === null) {
      return;
    }
    const read = json as unknown as Kept;
    setKept(read);
    setChoice(choiceOf(read.brand, name));
    setLogo(read.logo);
  }

  useEffect(() => {
    void load();
    // The workspace's brand, once per workspace.
  }, [workspace]);

  // The preview follows each change, a moment after the owner stops typing.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void send(`${path}/preview`, 'POST', { brand: brandOf(choice) }).then(({ status, json }) => {
        if (status === 200 && typeof json?.css === 'string') {
          let style = document.getElementById(PREVIEW_STYLE);
          if (style === null) {
            style = document.createElement('style');
            style.id = PREVIEW_STYLE;
            document.head.append(style);
          }
          style.textContent = json.css;
          setProblem(null);
        } else if (status === 422 && typeof json?.reason === 'string') {
          setProblem(words.refused(json.reason));
        }
      });
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [path, choice, words]);

  useEffect(
    () => () => {
      document.getElementById(PREVIEW_STYLE)?.remove();
    },
    [],
  );

  if (kept === null) {
    return null;
  }
  const owner = kept.owner;
  const set = (change: Partial<Choice>) => {
    setNotice(null);
    setChoice((current) => ({ ...current, ...change }));
  };

  function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file === undefined) {
      return;
    }
    if (file.size > LOGO_MAX_BYTES) {
      setNotice({ text: words.tooLarge, tone: 'alert' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setNotice(null);
      setLogo(typeof reader.result === 'string' ? reader.result : null);
    };
    reader.readAsDataURL(file);
  }

  async function save() {
    const { status, json } = await send(path, 'PUT', { brand: brandOf(choice), logo });
    if (status === 200) {
      setNotice({ text: words.saved, tone: 'status' });
      await load();
    } else if (status === 422 && typeof json?.reason === 'string') {
      setNotice({ text: words.refused(json.reason), tone: 'alert' });
    } else {
      setNotice({ text: words.failed, tone: 'alert' });
    }
  }

  async function reset() {
    const { status } = await send(path, 'DELETE');
    if (status === 204) {
      await load();
      setNotice({ text: words.wasReset, tone: 'status' });
    } else {
      setNotice({ text: words.failed, tone: 'alert' });
    }
  }

  const panels = choice.appearance === 'device' ? (['light', 'dark'] as const) : ([choice.appearance] as const);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="workspace-brand">
      <div className="flex flex-col gap-1">
        <h2 id="workspace-brand" className="text-lg font-semibold">
          {words.title}
        </h2>
        <p className="text-sm text-muted-foreground">{owner ? words.hint : words.ownersOnly}</p>
      </div>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Card>
        <CardContent className="grid gap-6 md:grid-cols-2">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="brand-name">{words.name}</FieldLabel>
              <Input
                id="brand-name"
                value={choice.name}
                disabled={!owner}
                onChange={(event) => {
                  set({ name: event.target.value });
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="brand-logo">{words.logo}</FieldLabel>
              <Input
                id="brand-logo"
                type="file"
                accept="image/svg+xml,image/png,image/webp,image/jpeg"
                disabled={!owner}
                onChange={pickLogo}
              />
              <p className="text-sm text-muted-foreground">{words.logoHint}</p>
              {logo !== null && owner ? (
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  onClick={() => {
                    setLogo(null);
                  }}
                >
                  {words.removeLogo}
                </Button>
              ) : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="brand-colour">{words.colour}</FieldLabel>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={words.colour}
                  className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1 disabled:cursor-not-allowed"
                  value={/^#[0-9a-f]{6}$/i.test(choice.primary) ? choice.primary : '#000000'}
                  disabled={!owner}
                  onChange={(event) => {
                    set({ primary: event.target.value });
                  }}
                />
                <Input
                  id="brand-colour"
                  value={choice.primary}
                  placeholder="#1b5e20"
                  aria-invalid={problem !== null}
                  aria-describedby="brand-colour-hint"
                  disabled={!owner}
                  onChange={(event) => {
                    set({ primary: event.target.value });
                  }}
                />
              </div>
              <p id="brand-colour-hint" className="text-sm text-muted-foreground">
                {words.colourHint}
              </p>
            </Field>
            <Field>
              <FieldLabel htmlFor="brand-font">{words.font}</FieldLabel>
              <Select
                value={choice.font}
                disabled={!owner}
                onValueChange={(value) => {
                  set({ font: value as Font });
                }}
              >
                <SelectTrigger id="brand-font">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FONTS.map((font) => (
                    <SelectItem key={font} value={font}>
                      {words.fonts[font]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="brand-radius">{words.radius}</FieldLabel>
              <Select
                value={choice.radius}
                disabled={!owner}
                onValueChange={(value) => {
                  set({ radius: value as Choice['radius'] });
                }}
              >
                <SelectTrigger id="brand-radius">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RADII.map((radius) => (
                    <SelectItem key={radius} value={radius}>
                      {words.radii[radius]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="brand-appearance">{words.appearance}</FieldLabel>
              <Select
                value={choice.appearance}
                disabled={!owner}
                onValueChange={(value) => {
                  set({ appearance: value as Appearance });
                }}
              >
                <SelectTrigger id="brand-appearance">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APPEARANCES.map((appearance) => (
                    <SelectItem key={appearance} value={appearance}>
                      {words.appearances[appearance]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">{words.preview}</h3>
            {problem !== null ? <Notice tone="alert">{problem}</Notice> : null}
            {panels.map((panel) => (
              <div
                key={panel}
                data-brand-preview=""
                aria-label={`${words.preview} · ${words[panel]}`}
                role="group"
                className={`${panel} flex flex-col gap-3 rounded-lg border bg-background p-4 font-sans text-foreground`}
              >
                <div className="flex items-center gap-2">
                  {logo !== null ? <img src={logo} alt="" className="h-8 w-auto max-w-32 object-contain" /> : null}
                  <span className="font-semibold">{choice.name}</span>
                </div>
                <label className="flex flex-col gap-2 text-sm">
                  {words.sampleQuestion}
                  <Input readOnly tabIndex={-1} value="Awa Diallo" />
                </label>
                <Button type="button" tabIndex={-1} className="self-start">
                  {words.sampleButton}
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      {owner ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={problem !== null} onClick={() => void save()}>
            {words.save}
          </Button>
          {kept.brand !== null ? (
            <Button type="button" variant="outline" onClick={() => void reset()}>
              {words.reset}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
