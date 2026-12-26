/**
 * The account's second sign-in step (DNK-93): a code from an authenticator app, asked at each
 * sign-in once turned on. Branch agents need it to fill a form with a client; anyone may turn it
 * on. The backup codes are shown once, when it is turned on.
 */
import { type Locale } from '@donka/fieldkit-core';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import QRCode from 'qrcode';
import { useState, type SyntheticEvent } from 'react';

import { auth } from './account/shared.tsx';
import { Notice } from './editor.tsx';

const WORDS = {
  en: {
    title: 'Second sign-in step',
    hint: 'A code from an authenticator app, asked each time you sign in. Branch agents need it.',
    on: 'On',
    off: 'Off',
    password: 'Your password',
    turnOn: 'Turn on',
    turnOff: 'Turn off',
    scan: 'Scan this code with your authenticator app, or enter the key:',
    backup: 'Backup codes, each usable once if you lose your phone. Keep them somewhere safe; they are shown only now.',
    code: 'Code from the app',
    confirm: 'Confirm',
    enabled: 'The second step is on. You will be asked for a code at each sign-in.',
    disabled: 'The second step is off.',
    wrongPassword: 'That password is not right.',
    wrongCode: 'That code is not right. Codes change every 30 seconds.',
    failed: 'That did not work. Try again.',
  },
  fr: {
    title: 'Seconde étape de connexion',
    hint: 'Un code d’une application d’authentification, demandé à chaque connexion. Les agents en agence en ont besoin.',
    on: 'Activée',
    off: 'Désactivée',
    password: 'Votre mot de passe',
    turnOn: 'Activer',
    turnOff: 'Désactiver',
    scan: 'Scannez ce code avec votre application d’authentification, ou saisissez la clé :',
    backup:
      'Codes de secours, utilisables une fois chacun si vous perdez votre téléphone. Gardez-les en lieu sûr ; ils ne sont affichés que maintenant.',
    code: 'Code de l’application',
    confirm: 'Confirmer',
    enabled: 'La seconde étape est activée. Un code vous sera demandé à chaque connexion.',
    disabled: 'La seconde étape est désactivée.',
    wrongPassword: 'Ce mot de passe n’est pas le bon.',
    wrongCode: 'Ce code n’est pas le bon. Les codes changent toutes les 30 secondes.',
    failed: 'Cela n’a pas fonctionné. Réessayez.',
  },
};

interface Setup {
  uri: string;
  key: string;
  qr: string;
  backupCodes: string[];
}

export function SecondStep({ enabled, locale }: { enabled: boolean; locale: Locale }) {
  const words = WORDS[locale];
  const [on, setOn] = useState(enabled);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'status' | 'alert' } | null>(null);
  const [busy, setBusy] = useState(false);

  async function start(event: SyntheticEvent) {
    event.preventDefault();
    setBusy(true);
    const { data, error } = await auth.twoFactor.enable({ password });
    setBusy(false);
    if (error) {
      setNotice({ text: error.status === 400 ? words.wrongPassword : words.failed, tone: 'alert' });
      return;
    }
    if (data.method !== 'totp') {
      setNotice({ text: words.failed, tone: 'alert' });
      return;
    }
    const key = new URL(data.totpURI).searchParams.get('secret') ?? '';
    setSetup({
      uri: data.totpURI,
      key,
      qr: await QRCode.toDataURL(data.totpURI, { margin: 1 }),
      backupCodes: data.backupCodes,
    });
    setNotice(null);
    setPassword('');
  }

  async function confirm(event: SyntheticEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await auth.twoFactor.verifyTotp({ code: code.trim() });
    setBusy(false);
    if (error) {
      setNotice({ text: words.wrongCode, tone: 'alert' });
      return;
    }
    setOn(true);
    setCode('');
    setNotice({ text: words.enabled, tone: 'status' });
  }

  async function stop(event: SyntheticEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await auth.twoFactor.disable({ password });
    setBusy(false);
    if (error) {
      setNotice({ text: error.status === 400 ? words.wrongPassword : words.failed, tone: 'alert' });
      return;
    }
    setOn(false);
    setSetup(null);
    setPassword('');
    setNotice({ text: words.disabled, tone: 'status' });
  }

  const passwordField = (
    <Field>
      <FieldLabel htmlFor="second-step-password">{words.password}</FieldLabel>
      <Input
        id="second-step-password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
    </Field>
  );

  return (
    <section className="flex flex-col gap-3" aria-labelledby="second-step-title">
      <div className="flex items-center gap-2">
        <h2 id="second-step-title" className="text-lg font-semibold">
          {words.title}
        </h2>
        <Badge variant={on ? 'default' : 'secondary'}>{on ? words.on : words.off}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{words.hint}</p>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <Card>
        <CardContent className="flex flex-col gap-4">
          {on ? (
            <form className="flex flex-col gap-4" onSubmit={(event) => void stop(event)}>
              {passwordField}
              <Button type="submit" variant="outline" className="self-start" disabled={busy || password === ''}>
                {words.turnOff}
              </Button>
            </form>
          ) : setup === null ? (
            <form className="flex flex-col gap-4" onSubmit={(event) => void start(event)}>
              {passwordField}
              <Button type="submit" className="self-start" disabled={busy || password === ''}>
                {words.turnOn}
              </Button>
            </form>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void confirm(event)}>
              <p className="text-sm">{words.scan}</p>
              <img src={setup.qr} alt="" className="size-44 self-start rounded-md bg-white p-1" />
              <code className="self-start rounded bg-muted px-2 py-1 font-mono text-sm break-all">{setup.key}</code>
              <p className="text-sm">{words.backup}</p>
              <ul className="grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-5" aria-label={words.backup}>
                {setup.backupCodes.map((backup) => (
                  <li key={backup}>{backup}</li>
                ))}
              </ul>
              <Field>
                <FieldLabel htmlFor="second-step-code">{words.code}</FieldLabel>
                <Input
                  id="second-step-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                  }}
                />
              </Field>
              <Button type="submit" className="self-start" disabled={busy || code.trim() === ''}>
                {words.confirm}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
