/**
 * Fieldkit's form editor (DNK-97): a workspace's members build a form of pages and questions,
 * see it as respondents will, on a computer and on a phone, and publish it at its own address.
 * The draft is the contract itself (`contractOf` / `draftOf` in `@donka/fieldkit-core`), so the
 * preview, the public page and the server run the same checks.
 */
import {
  contractOf,
  draftOf,
  forDark,
  keyFor,
  newDraft,
  newQuestion,
  problemsOf,
  QUESTION_KINDS,
  readContract,
  text,
  textOn,
  type Choice,
  type Draft,
  type Locale,
  type Page,
  type Question,
  type QuestionKind,
  type Texts,
  type Unsupported,
} from '@donka/fieldkit-core';
import { ContractForm } from '@donka/fieldkit-react';
import { Alert, AlertDescription } from '@donka/fieldkit-ui/components/alert';
import { Badge } from '@donka/fieldkit-ui/components/badge';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Checkbox } from '@donka/fieldkit-ui/components/checkbox';
import { Field, FieldGroup, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Input } from '@donka/fieldkit-ui/components/input';
import { Label } from '@donka/fieldkit-ui/components/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@donka/fieldkit-ui/components/table';
import { Textarea } from '@donka/fieldkit-ui/components/textarea';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const KIND_WORDS: Record<Locale, Record<QuestionKind, string>> = {
  en: {
    short: 'Short text',
    long: 'Long text',
    number: 'Number',
    email: 'Email',
    date: 'Date',
    yesno: 'Yes or no',
    single: 'One choice',
    multiple: 'Several choices',
  },
  fr: {
    short: 'Texte court',
    long: 'Texte long',
    number: 'Nombre',
    email: 'E-mail',
    date: 'Date',
    yesno: 'Oui ou non',
    single: 'Un seul choix',
    multiple: 'Plusieurs choix',
  },
};

const WORDS = {
  en: {
    forms: 'Forms',
    noForms: 'No form yet. Create one, add questions and publish it.',
    newForm: 'New form',
    importForm: 'Import an XLSForm',
    importing: 'Importing…',
    importRefused: 'This file could not be read as an XLSForm (.xlsx with a survey sheet, 2 MB at most).',
    importedPartly: (count: number) =>
      count === 1
        ? 'The form was imported as a draft. One thing could not be carried over:'
        : `The form was imported as a draft. ${String(count)} things could not be carried over:`,
    openImported: 'Open the draft',
    sheetRow: (sheet: string, row: number) => (row === 0 ? sheet : `${sheet}, row ${String(row)}`),
    exportXlsForm: 'Export as XLSForm',
    untitled: { en: 'Untitled form', fr: 'Formulaire sans titre' },
    form: 'Form',
    address: 'Address',
    state: 'State',
    draft: 'Draft',
    publishedVersion: (version: number) => `Published, version ${String(version)}`,
    edit: 'Edit',
    editLabel: (title: string) => `Edit ${title}`,
    back: 'All forms',
    loading: 'Loading…',
    failed: 'That did not work. Try again.',
    notFound: 'This form does not exist, or you cannot edit it.',
    readOnly: 'This form comes from Donka Studio or another tool. It opens read-only: change it where it was made.',
    restored: 'Changes you had not saved were restored.',
    saving: 'Saving…',
    saved: 'All changes saved.',
    unsaved: 'Changes not saved yet.',
    notSaved: 'Could not save. Your changes are kept on this device; try again.',
    keyTaken: 'Another form already uses this address.',
    settings: 'Form',
    title: 'Title',
    english: 'English',
    french: 'French',
    formKey: 'Address',
    formKeyHint: 'Lower-case letters, digits and dashes.',
    colour: 'Colour',
    colourHint: 'Buttons and focus rings use it. Leave it unset to use the organisation’s.',
    noColour: 'Use the organisation’s colour',
    layout: 'Questions shown',
    layoutHint: 'By default, the public answers one question per screen and a branch agent fills pages.',
    layouts: { mode: 'As the mode suits', questions: 'One question per screen', pages: 'Pages of questions' },
    ending: 'Ending',
    endingTitle: 'Title of the last screen',
    endingText: 'Text of the last screen',
    pages: 'Pages',
    page: (index: number) => `Page ${String(index + 1)}`,
    pageTitle: 'Page title',
    addPage: 'Add a page',
    removePage: (index: number) => `Remove page ${String(index + 1)}`,
    movePage: (index: number) => `Move page ${String(index + 1)}`,
    pageUp: (index: number) => `Move page ${String(index + 1)} up`,
    pageDown: (index: number) => `Move page ${String(index + 1)} down`,
    addQuestion: 'Add a question',
    kind: 'Kind',
    question: (label: string) => label || 'New question',
    moveQuestion: (label: string) => `Move ${label}`,
    questionUp: (label: string) => `Move ${label} up`,
    questionDown: (label: string) => `Move ${label} down`,
    removeQuestion: (label: string) => `Remove ${label}`,
    editQuestion: (label: string) => `Edit ${label}`,
    close: 'Close',
    label: 'Question',
    help: 'Help text',
    required: 'Required',
    answerKey: 'Answer name',
    answerKeyHint: 'The name of the answer in exports and webhooks.',
    onPage: 'Page',
    minimum: 'Smallest',
    maximum: 'Largest',
    integer: 'Whole numbers only',
    minLength: 'Fewest characters',
    maxLength: 'Most characters',
    choices: 'Choices',
    choice: (index: number) => `Choice ${String(index + 1)}`,
    addChoice: 'Add a choice',
    removeChoice: (index: number) => `Remove choice ${String(index + 1)}`,
    choiceUp: (index: number) => `Move choice ${String(index + 1)} up`,
    choiceDown: (index: number) => `Move choice ${String(index + 1)} down`,
    responsesLink: (count: number) => (count === 1 ? '1 response' : `${String(count)} responses`),
    retention: 'Keep responses for',
    retentionHint: 'Older responses are deleted automatically.',
    days: {
      30: '30 days',
      90: '3 months',
      180: '6 months',
      365: '12 months',
      730: '2 years',
      1825: '5 years',
      3650: '10 years',
    } as Record<number, string>,
    preview: 'Preview',
    computer: 'Computer',
    phone: 'Phone',
    previewEmpty: 'Add a question to see the form.',
    previewLanguage: 'Language of the preview',
    problems: 'Before publishing',
    publish: 'Publish',
    published: 'Published. People can answer it now.',
    link: 'Link',
    embed: 'Embed on a site',
    copy: 'Copy',
    copied: 'Copied.',
    remove: 'Delete the form',
    confirmRemove: 'Delete this form and its versions? People will no longer be able to answer it.',
    problem: {
      title: 'Give the form a title.',
      'no-questions': 'Add at least one question.',
      key: 'An answer name uses lower-case letters, digits and _, and starts with a letter.',
      'duplicate-key': 'Two questions use the same answer name.',
      label: 'A question has no wording.',
      choices: 'A choice question needs two choices or more, each with a label.',
      'choice-values': 'Two choices of a question are the same.',
      bounds: 'A number’s smallest value is above its largest.',
      lengths: 'A text’s fewest characters are above its most.',
    } as Record<string, string>,
    announcements: {
      pickUp: (what: string) => `Picked up ${what}.`,
      over: (what: string, where: string) => `${what} is over ${where}.`,
      drop: (what: string, where: string) => `${what} was dropped over ${where}.`,
      dropNowhere: (what: string) => `${what} was dropped.`,
      cancel: (what: string) => `Moving ${what} was cancelled.`,
      instructions:
        'To pick up an item, press space or enter. Move it with the arrow keys. Press space or enter again to drop it, or escape to cancel.',
    },
  },
  fr: {
    forms: 'Formulaires',
    noForms: 'Aucun formulaire. Créez-en un, ajoutez des questions et publiez-le.',
    newForm: 'Nouveau formulaire',
    importForm: 'Importer un XLSForm',
    importing: 'Import en cours…',
    importRefused: 'Ce fichier n’a pas pu être lu comme un XLSForm (.xlsx avec une feuille survey, 2 Mo au plus).',
    importedPartly: (count: number) =>
      count === 1
        ? 'Le formulaire a été importé en brouillon. Un élément n’a pas pu être repris :'
        : `Le formulaire a été importé en brouillon. ${String(count)} éléments n’ont pas pu être repris :`,
    openImported: 'Ouvrir le brouillon',
    sheetRow: (sheet: string, row: number) => (row === 0 ? sheet : `${sheet}, ligne ${String(row)}`),
    exportXlsForm: 'Exporter en XLSForm',
    untitled: { en: 'Untitled form', fr: 'Formulaire sans titre' },
    form: 'Formulaire',
    address: 'Adresse',
    state: 'État',
    draft: 'Brouillon',
    publishedVersion: (version: number) => `Publié, version ${String(version)}`,
    edit: 'Modifier',
    editLabel: (title: string) => `Modifier ${title}`,
    back: 'Tous les formulaires',
    loading: 'Chargement…',
    failed: 'Cela n’a pas fonctionné. Réessayez.',
    notFound: 'Ce formulaire n’existe pas, ou vous ne pouvez pas le modifier.',
    readOnly:
      'Ce formulaire vient de Donka Studio ou d’un autre outil. Il s’ouvre en lecture seule : modifiez-le là où il a été créé.',
    restored: 'Les modifications non enregistrées ont été restaurées.',
    saving: 'Enregistrement…',
    saved: 'Toutes les modifications sont enregistrées.',
    unsaved: 'Modifications pas encore enregistrées.',
    notSaved: 'Enregistrement impossible. Vos modifications restent sur cet appareil ; réessayez.',
    keyTaken: 'Un autre formulaire utilise déjà cette adresse.',
    settings: 'Formulaire',
    title: 'Titre',
    english: 'Anglais',
    french: 'Français',
    formKey: 'Adresse',
    formKeyHint: 'Lettres minuscules, chiffres et tirets.',
    colour: 'Couleur',
    colourHint: 'Les boutons et le contour de sélection l’utilisent. Sans couleur, celle de l’organisation s’applique.',
    noColour: 'Utiliser la couleur de l’organisation',
    layout: 'Questions affichées',
    layoutHint: 'Par défaut, le public répond à une question par écran et un agent en agence remplit des pages.',
    layouts: { mode: 'Selon le mode', questions: 'Une question par écran', pages: 'Pages de questions' },
    ending: 'Fin',
    endingTitle: 'Titre du dernier écran',
    endingText: 'Texte du dernier écran',
    pages: 'Pages',
    page: (index: number) => `Page ${String(index + 1)}`,
    pageTitle: 'Titre de la page',
    addPage: 'Ajouter une page',
    removePage: (index: number) => `Supprimer la page ${String(index + 1)}`,
    movePage: (index: number) => `Déplacer la page ${String(index + 1)}`,
    pageUp: (index: number) => `Monter la page ${String(index + 1)}`,
    pageDown: (index: number) => `Descendre la page ${String(index + 1)}`,
    addQuestion: 'Ajouter une question',
    kind: 'Type',
    question: (label: string) => label || 'Nouvelle question',
    moveQuestion: (label: string) => `Déplacer ${label}`,
    questionUp: (label: string) => `Monter ${label}`,
    questionDown: (label: string) => `Descendre ${label}`,
    removeQuestion: (label: string) => `Supprimer ${label}`,
    editQuestion: (label: string) => `Modifier ${label}`,
    close: 'Fermer',
    label: 'Question',
    help: 'Texte d’aide',
    required: 'Obligatoire',
    answerKey: 'Nom de la réponse',
    answerKeyHint: 'Le nom de la réponse dans les exports et les webhooks.',
    onPage: 'Page',
    minimum: 'Plus petite valeur',
    maximum: 'Plus grande valeur',
    integer: 'Nombres entiers uniquement',
    minLength: 'Caractères au minimum',
    maxLength: 'Caractères au maximum',
    choices: 'Choix',
    choice: (index: number) => `Choix ${String(index + 1)}`,
    addChoice: 'Ajouter un choix',
    removeChoice: (index: number) => `Supprimer le choix ${String(index + 1)}`,
    choiceUp: (index: number) => `Monter le choix ${String(index + 1)}`,
    choiceDown: (index: number) => `Descendre le choix ${String(index + 1)}`,
    responsesLink: (count: number) => (count <= 1 ? `${String(count)} réponse` : `${String(count)} réponses`),
    retention: 'Conserver les réponses',
    retentionHint: 'Les réponses plus anciennes sont supprimées automatiquement.',
    days: {
      30: '30 jours',
      90: '3 mois',
      180: '6 mois',
      365: '12 mois',
      730: '2 ans',
      1825: '5 ans',
      3650: '10 ans',
    } as Record<number, string>,
    preview: 'Aperçu',
    computer: 'Ordinateur',
    phone: 'Téléphone',
    previewEmpty: 'Ajoutez une question pour voir le formulaire.',
    previewLanguage: 'Langue de l’aperçu',
    problems: 'Avant de publier',
    publish: 'Publier',
    published: 'Publié. Il peut recevoir des réponses dès maintenant.',
    link: 'Lien',
    embed: 'Intégrer sur un site',
    copy: 'Copier',
    copied: 'Copié.',
    remove: 'Supprimer le formulaire',
    confirmRemove: 'Supprimer ce formulaire et ses versions ? Plus personne ne pourra y répondre.',
    problem: {
      title: 'Donnez un titre au formulaire.',
      'no-questions': 'Ajoutez au moins une question.',
      key: 'Un nom de réponse utilise des minuscules, des chiffres et _, et commence par une lettre.',
      'duplicate-key': 'Deux questions ont le même nom de réponse.',
      label: 'Une question n’a pas de libellé.',
      choices: 'Une question à choix demande au moins deux choix, chacun avec un libellé.',
      'choice-values': 'Deux choix d’une question sont identiques.',
      bounds: 'La plus petite valeur d’un nombre dépasse la plus grande.',
      lengths: 'Le minimum de caractères d’un texte dépasse son maximum.',
    } as Record<string, string>,
    announcements: {
      pickUp: (what: string) => `${what} est saisi.`,
      over: (what: string, where: string) => `${what} est au-dessus de ${where}.`,
      drop: (what: string, where: string) => `${what} a été déposé sur ${where}.`,
      dropNowhere: (what: string) => `${what} a été déposé.`,
      cancel: (what: string) => `Le déplacement de ${what} est annulé.`,
      instructions:
        'Pour saisir un élément, appuyez sur espace ou entrée. Déplacez-le avec les flèches. Appuyez de nouveau sur espace ou entrée pour le déposer, ou sur échap pour annuler.',
    },
  },
};

type Words = (typeof WORDS)['en'];

export function editorWords(locale: Locale): Words {
  return WORDS[locale];
}

/** A form of the workspace as the server lists it. */
interface Summary {
  id: string;
  key: string;
  title: unknown;
  updatedAt: string;
  version: number | null;
  publishedAt: string | null;
  retentionDays: number;
  responses: number;
}

interface Stored extends Summary {
  contract: Record<string, unknown>;
}

interface Reply<T> {
  status: number;
  data: T | null;
  error: string | null;
}

export async function call<T>(path: string, method = 'GET', body?: unknown): Promise<Reply<T>> {
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    const error =
      !response.ok && typeof value === 'object' && value !== null && 'error' in value ? String(value.error) : null;
    return { status: response.status, data: response.ok ? (value as T) : null, error };
  } catch {
    return { status: 0, data: null, error: 'unavailable' };
  }
}

export const formsPath = (workspace: string) => `/api/workspaces/${encodeURIComponent(workspace)}/forms`;
export const editorPath = (workspace: string, id: string) =>
  `/account/workspaces/${encodeURIComponent(workspace)}/forms/${encodeURIComponent(id)}`;

export function titleText(title: unknown, locale: Locale, fallback: string): string {
  if (typeof title === 'object' && title !== null && 'en' in title && 'fr' in title) {
    const value = text(title as Texts, locale);
    return value === '' ? fallback : value;
  }
  return fallback;
}

/** The workspace's forms, with a button that starts a new one. */
export function FormsList({ workspace, locale }: { workspace: string; locale: Locale }) {
  const words = WORDS[locale];
  const [forms, setForms] = useState<Summary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void call<{ forms: Summary[] }>(formsPath(workspace)).then((reply) => {
      setForms(reply.data?.forms ?? []);
      setFailed(reply.data === null);
    });
  }, [workspace]);

  const upload = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<{ id: string; unsupported: Unsupported[] } | null>(null);
  const [importRefused, setImportRefused] = useState(false);

  async function importFile(file: File) {
    setImporting(true);
    setImportRefused(false);
    setImported(null);
    try {
      const response = await fetch(`${formsPath(workspace)}/import`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': file.type || 'application/octet-stream' },
        body: file,
      });
      const value = (await response.json().catch(() => null)) as {
        form?: Stored;
        unsupported?: Unsupported[];
      } | null;
      if (!response.ok || value?.form === undefined) {
        setImportRefused(true);
        return;
      }
      const unsupported = value.unsupported ?? [];
      if (unsupported.length === 0) {
        window.location.assign(editorPath(workspace, value.form.id));
        return;
      }
      setImported({ id: value.form.id, unsupported });
      const reply = await call<{ forms: Summary[] }>(formsPath(workspace));
      setForms(reply.data?.forms ?? forms);
    } catch {
      setImportRefused(true);
    } finally {
      setImporting(false);
    }
  }

  async function create() {
    const key = `form-${Math.random().toString(36).slice(2, 8)}`;
    const reply = await call<Stored>(formsPath(workspace), 'POST', {
      key,
      contract: contractOf(newDraft(words.untitled)),
    });
    if (reply.data === null) {
      setFailed(true);
      return;
    }
    window.location.assign(editorPath(workspace, reply.data.id));
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{words.forms}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={upload}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            tabIndex={-1}
            aria-label={words.importForm}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file !== undefined) {
                void importFile(file);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={importing}
            onClick={() => {
              upload.current?.click();
            }}
          >
            {importing ? words.importing : words.importForm}
          </Button>
          <Button type="button" onClick={() => void create()}>
            {words.newForm}
          </Button>
        </div>
      </div>
      {failed ? <Notice tone="alert">{words.failed}</Notice> : null}
      {importRefused ? <Notice tone="alert">{words.importRefused}</Notice> : null}
      {imported === null ? null : (
        <Notice>
          <span>{words.importedPartly(imported.unsupported.length)}</span>
          <ul className="my-2 list-disc pl-5">
            {imported.unsupported.map((entry, index) => (
              <li key={index}>
                <span className="font-medium">{entry.name}</span> ({words.sheetRow(entry.sheet, entry.row)}):{' '}
                {entry.what}
              </li>
            ))}
          </ul>
          <a className="underline" href={editorPath(workspace, imported.id)}>
            {words.openImported}
          </a>
        </Notice>
      )}
      {forms === null ? <p className="text-muted-foreground">{words.loading}</p> : null}
      {forms?.length === 0 ? <p className="text-muted-foreground">{words.noForms}</p> : null}
      {forms !== null && forms.length > 0 ? (
        <Card>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{words.form}</TableHead>
                  <TableHead>{words.state}</TableHead>
                  <TableHead className="sr-only">{words.edit}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {forms.map((form) => {
                  const title = titleText(form.title, locale, form.key);
                  return (
                    <TableRow key={form.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{title}</span>
                          <span className="text-sm text-muted-foreground">/f/{form.key}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          {form.version === null ? (
                            <Badge variant="secondary">{words.draft}</Badge>
                          ) : (
                            <Badge>{words.publishedVersion(form.version)}</Badge>
                          )}
                          {form.version === null ? null : (
                            <a
                              className="text-sm underline"
                              href={`${editorPath(workspace, form.id)}/responses`}
                              aria-label={`${words.responsesLink(form.responses)} · ${title}`}
                            >
                              {words.responsesLink(form.responses)}
                            </a>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost">
                          <a href={editorPath(workspace, form.id)} aria-label={words.editLabel(title)}>
                            {words.edit}
                          </a>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export function Notice({ children, tone = 'status' }: { children: ReactNode; tone?: 'status' | 'alert' }) {
  return (
    <Alert role={tone} variant={tone === 'alert' ? 'destructive' : 'default'}>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** What this device keeps of a draft not yet saved, against the server's version it started from. */
interface Kept {
  base: string;
  key: string;
  draft: Draft;
  retention?: number;
}

function readKept(id: string): Kept | null {
  try {
    const raw = localStorage.getItem(`fieldkit:editor:${id}`);
    return raw === null ? null : (JSON.parse(raw) as Kept);
  } catch {
    return null;
  }
}

function writeKept(id: string, kept: Kept | null): void {
  try {
    if (kept === null) {
      localStorage.removeItem(`fieldkit:editor:${id}`);
    } else {
      localStorage.setItem(`fieldkit:editor:${id}`, JSON.stringify(kept));
    }
  } catch {
    // Not kept on this device; the server still has the last save.
  }
}

type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed' | 'key-taken';

/** One form, opened in the editor. */
export function FormEditor({ workspace, id, locale }: { workspace: string; id: string; locale: Locale }) {
  const words = WORDS[locale];
  const [stored, setStored] = useState<Stored | null | undefined>(undefined);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [key, setKey] = useState('');
  const [retention, setRetention] = useState(365);
  const [state, setState] = useState<SaveState>('saved');
  const [restored, setRestored] = useState(false);
  const [published, setPublished] = useState(false);
  const [failed, setFailed] = useState(false);
  const base = useRef('');
  const path = `${formsPath(workspace)}/${encodeURIComponent(id)}`;

  useEffect(() => {
    void call<Stored>(path).then((reply) => {
      const form = reply.data;
      setStored(form);
      if (form === null) {
        return;
      }
      base.current = form.updatedAt;
      const opened = draftOf(form.contract);
      const kept = readKept(id);
      if (opened !== null && kept !== null && kept.base === form.updatedAt) {
        setDraft(kept.draft);
        setKey(kept.key);
        setRetention(kept.retention ?? form.retentionDays);
        setState('unsaved');
        setRestored(true);
      } else {
        writeKept(id, null);
        setDraft(opened);
        setKey(form.key);
        setRetention(form.retentionDays);
      }
    });
  }, [path, id]);

  function change(next: Draft, nextKey = key, days = retention) {
    setDraft(next);
    setKey(nextKey);
    setRetention(days);
    setState('unsaved');
    setPublished(false);
    writeKept(id, { base: base.current, key: nextKey, draft: next, retention: days });
  }

  // Saved a moment after the last change.
  useEffect(() => {
    if (state !== 'unsaved' || draft === null) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setState('saving');
      void call<Stored>(path, 'PUT', { contract: contractOf(draft), key, retentionDays: retention }).then((reply) => {
        if (reply.data !== null) {
          base.current = reply.data.updatedAt;
          setStored(reply.data);
          writeKept(id, null);
          setState('saved');
        } else {
          setState(reply.error === 'key_taken' ? 'key-taken' : 'failed');
        }
      });
    }, 800);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state, draft, key, retention, path, id]);

  if (stored === undefined) {
    return <p className="text-muted-foreground">{words.loading}</p>;
  }
  if (stored === null) {
    return (
      <section className="flex flex-col gap-4">
        <Notice tone="alert">{words.notFound}</Notice>
        <a className="underline" href="/account">
          {words.back}
        </a>
      </section>
    );
  }

  const problems = draft === null ? [] : problemsOf(draft);
  const keyValid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(key);

  async function publish() {
    setFailed(false);
    const reply = await call<Stored>(`${path}/publish`, 'POST', {});
    if (reply.data === null) {
      setFailed(true);
      return;
    }
    setStored(reply.data);
    setPublished(true);
  }

  async function remove() {
    if (!window.confirm(words.confirmRemove)) {
      return;
    }
    const reply = await call<null>(path, 'DELETE');
    if (reply.status === 204) {
      writeKept(id, null);
      window.location.assign('/account');
    } else {
      setFailed(true);
    }
  }

  const status = {
    saved: words.saved,
    unsaved: words.unsaved,
    saving: words.saving,
    failed: words.notSaved,
    'key-taken': words.keyTaken,
  }[state];

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <a className="text-sm underline" href="/account">
            {words.back}
          </a>
          <a className="text-sm underline" href={`${editorPath(workspace, id)}/responses`}>
            {words.responsesLink(stored.responses)}
          </a>
          <a className="text-sm underline" href={`${path}/xlsform`} download>
            {words.exportXlsForm}
          </a>
        </div>
        <p
          className={`text-sm ${state === 'failed' || state === 'key-taken' ? 'text-destructive' : 'text-muted-foreground'}`}
          role="status"
          aria-live="polite"
        >
          {status}
        </p>
      </div>
      <h1 className="text-2xl font-semibold">
        {draft === null ? titleText(stored.title, locale, stored.key) : text(draft.title, locale) || stored.key}
      </h1>
      {restored ? <Notice>{words.restored}</Notice> : null}
      {failed ? <Notice tone="alert">{words.failed}</Notice> : null}

      {draft === null ? (
        <>
          <Notice>{words.readOnly}</Notice>
          <Preview words={words} locale={locale} contract={stored.contract} colour={null} />
        </>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-8">
            <Settings words={words} draft={draft} formKey={key} keyValid={keyValid} onChange={change} />
            <Pages words={words} locale={locale} draft={draft} onChange={change} />
            <Retention
              words={words}
              days={retention}
              onChange={(days) => {
                change(draft, key, days);
              }}
            />
            <Publish
              words={words}
              problems={problems}
              disabled={state !== 'saved' || !keyValid}
              stored={stored}
              published={published}
              onPublish={() => void publish()}
            />
            <div>
              <Button type="button" variant="destructive" onClick={() => void remove()}>
                {words.remove}
              </Button>
            </div>
          </div>
          <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <Preview words={words} locale={locale} contract={contractOf(draft)} colour={draft.colour} />
          </div>
        </div>
      )}
    </section>
  );
}

/** Two fields for a wording, one per language. */
function Bilingual({
  label,
  value,
  words,
  onChange,
  long = false,
}: {
  label: string;
  value: Texts;
  words: Words;
  onChange: (value: Texts) => void;
  long?: boolean;
}) {
  const id = useId();
  const Control = long ? Textarea : Input;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['en', 'fr'] as const).map((language) => (
          <Field key={language}>
            <FieldLabel htmlFor={`${id}-${language}`} className="text-muted-foreground">
              {language === 'en' ? words.english : words.french}
            </FieldLabel>
            <Control
              id={`${id}-${language}`}
              lang={language}
              value={value[language]}
              onChange={(event) => {
                onChange({ ...value, [language]: event.target.value });
              }}
            />
          </Field>
        ))}
      </div>
    </fieldset>
  );
}

function Settings({
  words,
  draft,
  formKey,
  keyValid,
  onChange,
}: {
  words: Words;
  draft: Draft;
  formKey: string;
  keyValid: boolean;
  onChange: (draft: Draft, key?: string) => void;
}) {
  const id = useId();
  return (
    <section className="flex flex-col gap-4" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        {words.settings}
      </h2>
      <Bilingual
        label={words.title}
        words={words}
        value={draft.title}
        onChange={(title) => {
          onChange({ ...draft, title });
        }}
      />
      <Field data-invalid={!keyValid}>
        <FieldLabel htmlFor={`${id}-key`}>{words.formKey}</FieldLabel>
        <div className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground">/f/</span>
          <Input
            id={`${id}-key`}
            value={formKey}
            aria-invalid={!keyValid}
            aria-describedby={`${id}-key-hint`}
            onChange={(event) => {
              onChange(draft, event.target.value.toLowerCase());
            }}
          />
        </div>
        <p id={`${id}-key-hint`} className="text-sm text-muted-foreground">
          {words.formKeyHint}
        </p>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-colour`}>{words.colour}</FieldLabel>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            id={`${id}-colour`}
            type="color"
            className="h-10 w-16 p-1"
            value={draft.colour ?? '#1f6feb'}
            aria-describedby={`${id}-colour-hint`}
            onChange={(event) => {
              onChange({ ...draft, colour: event.target.value.toLowerCase() });
            }}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-no-colour`}
              checked={draft.colour === null}
              onCheckedChange={(checked) => {
                onChange({ ...draft, colour: checked === true ? null : '#1f6feb' });
              }}
            />
            <Label htmlFor={`${id}-no-colour`}>{words.noColour}</Label>
          </div>
        </div>
        <p id={`${id}-colour-hint`} className="text-sm text-muted-foreground">
          {words.colourHint}
        </p>
      </Field>
      <Field className="max-w-xs">
        <FieldLabel htmlFor={`${id}-layout`}>{words.layout}</FieldLabel>
        <Select
          value={draft.layout ?? 'mode'}
          onValueChange={(value) => {
            onChange({ ...draft, layout: value === 'questions' || value === 'pages' ? value : null });
          }}
        >
          <SelectTrigger id={`${id}-layout`} aria-describedby={`${id}-layout-hint`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(['mode', 'questions', 'pages'] as const).map((each) => (
              <SelectItem key={each} value={each}>
                {words.layouts[each]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id={`${id}-layout-hint`} className="text-sm text-muted-foreground">
          {words.layoutHint}
        </p>
      </Field>
      <Bilingual
        label={words.endingTitle}
        words={words}
        value={draft.ending.title}
        onChange={(title) => {
          onChange({ ...draft, ending: { ...draft.ending, title } });
        }}
      />
      <Bilingual
        label={words.endingText}
        words={words}
        long
        value={draft.ending.text}
        onChange={(value) => {
          onChange({ ...draft, ending: { ...draft.ending, text: value } });
        }}
      />
    </section>
  );
}

const RETENTIONS = [30, 90, 180, 365, 730, 1825, 3650];

/** How long the form keeps its responses (DNK-98). */
function Retention({ words, days, onChange }: { words: Words; days: number; onChange: (days: number) => void }) {
  const id = useId();
  const choices = RETENTIONS.includes(days) ? RETENTIONS : [...RETENTIONS, days].sort((a, b) => a - b);
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor={id}>{words.retention}</FieldLabel>
      <Select
        value={String(days)}
        onValueChange={(value) => {
          onChange(Number(value));
        }}
      >
        <SelectTrigger id={id} aria-describedby={`${id}-hint`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((each) => (
            <SelectItem key={each} value={String(each)}>
              {words.days[each] ?? String(each)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {words.retentionHint}
      </p>
    </Field>
  );
}

/** Dragged with a pointer or the keyboard, and moved with buttons too. */
function useSortableSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

function announcements(words: Words, name: (id: string) => string): Announcements {
  const said = words.announcements;
  return {
    onDragStart: ({ active }) => said.pickUp(name(String(active.id))),
    onDragOver: ({ active, over }) => (over ? said.over(name(String(active.id)), name(String(over.id))) : undefined),
    onDragEnd: ({ active, over }) =>
      over ? said.drop(name(String(active.id)), name(String(over.id))) : said.dropNowhere(name(String(active.id))),
    onDragCancel: ({ active }) => said.cancel(name(String(active.id))),
  };
}

function Sortable({ id, children }: { id: string; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  const style: CSSProperties = { transform: CSS.Transform.toString(transform), transition };
  return (
    <li ref={setNodeRef} style={style} className={isDragging ? 'relative z-10 opacity-80' : undefined}>
      {children(
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="cursor-grab touch-none rounded-md px-2 py-1 text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          {...attributes}
          {...listeners}
        >
          <span aria-hidden="true">⋮⋮</span>
        </button>,
      )}
    </li>
  );
}

function move<T>(list: T[], from: number, to: number): T[] {
  return to < 0 || to >= list.length ? list : arrayMove(list, from, to);
}

function Pages({
  words,
  locale,
  draft,
  onChange,
}: {
  words: Words;
  locale: Locale;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  const sensors = useSortableSensors();
  const ids = draft.pages.map((_, index) => `page-${String(index)}`);
  const indexOf = (id: string) => ids.indexOf(id);
  const name = (id: string) => words.page(indexOf(id));

  function setPages(pages: Page[]) {
    onChange({ ...draft, pages });
  }

  function dropped({ active, over }: DragEndEvent) {
    if (over !== null && active.id !== over.id) {
      setPages(arrayMove(draft.pages, indexOf(String(active.id)), indexOf(String(over.id))));
    }
  }

  const taken = new Set(draft.pages.flatMap((page) => page.questions.map((question) => question.key)));

  return (
    <section className="flex flex-col gap-4" aria-labelledby="editor-pages">
      <h2 id="editor-pages" className="text-lg font-semibold">
        {words.pages}
      </h2>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={dropped}
        accessibility={{
          announcements: announcements(words, name),
          screenReaderInstructions: { draggable: words.announcements.instructions },
        }}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-4">
            {draft.pages.map((page, index) => (
              <Sortable key={ids[index]} id={ids[index] ?? ''}>
                {(handle) => (
                  <Card>
                    <CardContent className="flex flex-col gap-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="sr-only">{words.movePage(index)}</span>
                        {handle}
                        <h3 className="flex-1 font-semibold">{words.page(index)}</h3>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={words.pageUp(index)}
                          disabled={index === 0}
                          onClick={() => {
                            setPages(move(draft.pages, index, index - 1));
                          }}
                        >
                          ↑
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={words.pageDown(index)}
                          disabled={index === draft.pages.length - 1}
                          onClick={() => {
                            setPages(move(draft.pages, index, index + 1));
                          }}
                        >
                          ↓
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={words.removePage(index)}
                          disabled={draft.pages.length === 1}
                          onClick={() => {
                            // Its questions go to the page before, or the next one.
                            const target = Math.max(0, index - 1);
                            setPages(
                              draft.pages
                                .filter((_, at) => at !== index)
                                .map((each, at) =>
                                  at === target ? { ...each, questions: [...each.questions, ...page.questions] } : each,
                                ),
                            );
                          }}
                        >
                          ✕
                        </Button>
                      </div>
                      <Bilingual
                        label={words.pageTitle}
                        words={words}
                        value={page.title}
                        onChange={(title) => {
                          setPages(draft.pages.map((each, at) => (at === index ? { ...each, title } : each)));
                        }}
                      />
                      <Questions
                        words={words}
                        locale={locale}
                        pageIndex={index}
                        pages={draft.pages}
                        taken={taken}
                        onChange={setPages}
                      />
                    </CardContent>
                  </Card>
                )}
              </Sortable>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setPages([
              ...draft.pages,
              {
                title: { en: `Page ${String(draft.pages.length + 1)}`, fr: `Page ${String(draft.pages.length + 1)}` },
                questions: [],
              },
            ]);
          }}
        >
          {words.addPage}
        </Button>
      </div>
    </section>
  );
}

function Questions({
  words,
  locale,
  pageIndex,
  pages,
  taken,
  onChange,
}: {
  words: Words;
  locale: Locale;
  pageIndex: number;
  pages: Page[];
  taken: Set<string>;
  onChange: (pages: Page[]) => void;
}) {
  const sensors = useSortableSensors();
  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<QuestionKind>('short');
  const page = pages[pageIndex] ?? { title: { en: '', fr: '' }, questions: [] };
  // By position: a question's answer name follows its wording while it is typed.
  const ids = page.questions.map((_, index) => `q-${String(pageIndex)}-${String(index)}`);
  const indexOf = (id: string) => ids.indexOf(id);
  const labelOf = (question: Question | undefined) => words.question(question ? text(question.label, locale) : '');
  const name = (id: string) => labelOf(page.questions[indexOf(id)]);

  function setQuestions(questions: Question[]) {
    onChange(pages.map((each, at) => (at === pageIndex ? { ...each, questions } : each)));
  }

  function reorder(questions: Question[]) {
    setOpen(null);
    setQuestions(questions);
  }

  function dropped({ active, over }: DragEndEvent) {
    if (over !== null && active.id !== over.id) {
      reorder(arrayMove(page.questions, indexOf(String(active.id)), indexOf(String(over.id))));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={dropped}
        accessibility={{
          announcements: announcements(words, name),
          screenReaderInstructions: { draggable: words.announcements.instructions },
        }}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-2">
            {page.questions.map((question, index) => {
              const label = labelOf(question);
              const id = ids[index] ?? '';
              return (
                <Sortable key={id} id={id}>
                  {(handle) => (
                    <div className="flex flex-col gap-3 rounded-lg border p-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="sr-only">{words.moveQuestion(label)}</span>
                        {handle}
                        <span className="min-w-0 flex-1 truncate">
                          {label}{' '}
                          <span className="text-sm text-muted-foreground">
                            · {KIND_WORDS[locale][question.kind]}
                            {question.required ? ` · ${words.required}` : ''}
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={words.questionUp(label)}
                          disabled={index === 0}
                          onClick={() => {
                            reorder(move(page.questions, index, index - 1));
                          }}
                        >
                          ↑
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={words.questionDown(label)}
                          disabled={index === page.questions.length - 1}
                          onClick={() => {
                            reorder(move(page.questions, index, index + 1));
                          }}
                        >
                          ↓
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-expanded={open === id}
                          aria-label={words.editQuestion(label)}
                          onClick={() => {
                            setOpen(open === id ? null : id);
                          }}
                        >
                          {open === id ? words.close : words.edit}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={words.removeQuestion(label)}
                          onClick={() => {
                            reorder(page.questions.filter((_, at) => at !== index));
                          }}
                        >
                          ✕
                        </Button>
                      </div>
                      {open === id ? (
                        <QuestionPanel
                          words={words}
                          locale={locale}
                          question={question}
                          pageIndex={pageIndex}
                          pageCount={pages.length}
                          taken={taken}
                          onChange={(changed) => {
                            setQuestions(page.questions.map((each, at) => (at === index ? changed : each)));
                          }}
                          onMove={(target) => {
                            setOpen(null);
                            onChange(
                              pages.map((each, at) => {
                                if (at === pageIndex) {
                                  return { ...each, questions: each.questions.filter((_, from) => from !== index) };
                                }
                                return at === target ? { ...each, questions: [...each.questions, question] } : each;
                              }),
                            );
                          }}
                        />
                      ) : null}
                    </div>
                  )}
                </Sortable>
              );
            })}
          </ol>
        </SortableContext>
      </DndContext>
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-48">
          <FieldLabel htmlFor={`kind-${String(pageIndex)}`}>{words.kind}</FieldLabel>
          <Select
            value={kind}
            onValueChange={(value) => {
              setKind(value as QuestionKind);
            }}
          >
            <SelectTrigger id={`kind-${String(pageIndex)}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_KINDS.map((each) => (
                <SelectItem key={each} value={each}>
                  {KIND_WORDS[locale][each]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            const question = newQuestion(kind, taken);
            setQuestions([...page.questions, question]);
            setOpen(`q-${String(pageIndex)}-${String(page.questions.length)}`);
          }}
        >
          {words.addQuestion}
        </Button>
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        value={value ?? ''}
        onChange={(event) => {
          const number = event.target.valueAsNumber;
          onChange(Number.isFinite(number) ? number : undefined);
        }}
      />
    </Field>
  );
}

function wordingOf(label: Texts): string {
  return label.en.trim() || label.fr.trim();
}

function bounded(
  question: Question,
  bounds: Partial<Record<'minimum' | 'maximum' | 'minLength' | 'maxLength', number | undefined>>,
): Question {
  const merged = { ...question, ...bounds };
  const { minimum, maximum, minLength, maxLength } = merged;
  return {
    key: question.key,
    kind: question.kind,
    label: question.label,
    help: question.help,
    required: question.required,
    choices: question.choices,
    ...(question.integer === true ? { integer: true } : {}),
    ...(minimum === undefined ? {} : { minimum }),
    ...(maximum === undefined ? {} : { maximum }),
    ...(minLength === undefined ? {} : { minLength }),
    ...(maxLength === undefined ? {} : { maxLength }),
  };
}

function QuestionPanel({
  words,
  locale,
  question,
  pageIndex,
  pageCount,
  taken,
  onChange,
  onMove,
}: {
  words: Words;
  locale: Locale;
  question: Question;
  taken: Set<string>;
  pageIndex: number;
  pageCount: number;
  onChange: (question: Question) => void;
  onMove: (page: number) => void;
}) {
  const id = useId();
  const choosing = question.kind === 'single' || question.kind === 'multiple';
  const texty = question.kind === 'short' || question.kind === 'long';

  function setKind(kind: QuestionKind) {
    const choices =
      (kind === 'single' || kind === 'multiple') && question.choices.length === 0
        ? newQuestion(kind, new Set()).choices
        : question.choices;
    onChange({
      key: question.key,
      kind,
      label: question.label,
      help: question.help,
      required: question.required,
      choices: kind === 'single' || kind === 'multiple' ? choices : [],
      ...(kind === 'number' && question.integer === true ? { integer: true } : {}),
    });
  }

  function setChoices(choices: Choice[]) {
    onChange({ ...question, choices });
  }

  return (
    <FieldGroup className="gap-4 px-2 pb-2">
      <Field className="w-56">
        <FieldLabel htmlFor={`${id}-kind`}>{words.kind}</FieldLabel>
        <Select
          value={question.kind}
          onValueChange={(value) => {
            setKind(value as QuestionKind);
          }}
        >
          <SelectTrigger id={`${id}-kind`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {QUESTION_KINDS.map((each) => (
              <SelectItem key={each} value={each}>
                {KIND_WORDS[locale][each]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Bilingual
        label={words.label}
        words={words}
        value={question.label}
        onChange={(label) => {
          // An answer name nobody chose follows the wording, until it is changed by hand.
          const others = new Set([...taken].filter((each) => each !== question.key));
          const chosen =
            question.key !== keyFor(question.kind, others) &&
            question.key !== keyFor(wordingOf(question.label), others);
          const key = chosen ? question.key : keyFor(wordingOf(label) || question.kind, others);
          onChange({ ...question, label, key });
        }}
      />
      <Bilingual
        label={words.help}
        words={words}
        value={question.help}
        onChange={(help) => {
          onChange({ ...question, help });
        }}
      />
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${id}-required`}
          checked={question.required}
          onCheckedChange={(checked) => {
            onChange({ ...question, required: checked === true });
          }}
        />
        <Label htmlFor={`${id}-required`}>{words.required}</Label>
      </div>
      {question.kind === 'number' ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-integer`}
            checked={question.integer === true}
            onCheckedChange={(checked) => {
              const next: Question = { ...question, integer: true };
              if (checked !== true) {
                delete next.integer;
              }
              onChange(next);
            }}
          />
          <Label htmlFor={`${id}-integer`}>{words.integer}</Label>
        </div>
      ) : null}
      {question.kind === 'number' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            label={words.minimum}
            value={question.minimum}
            onChange={(minimum) => {
              onChange(bounded(question, { minimum }));
            }}
          />
          <NumberField
            label={words.maximum}
            value={question.maximum}
            onChange={(maximum) => {
              onChange(bounded(question, { maximum }));
            }}
          />
        </div>
      ) : null}
      {texty ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField
            label={words.minLength}
            value={question.minLength}
            onChange={(minLength) => {
              onChange(bounded(question, { minLength }));
            }}
          />
          <NumberField
            label={words.maxLength}
            value={question.maxLength}
            onChange={(maxLength) => {
              onChange(bounded(question, { maxLength }));
            }}
          />
        </div>
      ) : null}
      {choosing ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">{words.choices}</legend>
          <ol className="flex flex-col gap-3">
            {question.choices.map((choice, index) => (
              <li key={`${choice.value}-${String(index)}`} className="flex flex-col gap-2 rounded-md border p-2">
                <Bilingual
                  label={words.choice(index)}
                  words={words}
                  value={choice.label}
                  onChange={(label) => {
                    setChoices(question.choices.map((each, at) => (at === index ? { ...each, label } : each)));
                  }}
                />
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={words.choiceUp(index)}
                    disabled={index === 0}
                    onClick={() => {
                      setChoices(move(question.choices, index, index - 1));
                    }}
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={words.choiceDown(index)}
                    disabled={index === question.choices.length - 1}
                    onClick={() => {
                      setChoices(move(question.choices, index, index + 1));
                    }}
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={words.removeChoice(index)}
                    onClick={() => {
                      setChoices(question.choices.filter((_, at) => at !== index));
                    }}
                  >
                    ✕
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const values = new Set(question.choices.map((choice) => choice.value));
                let number = question.choices.length + 1;
                while (values.has(`option_${String(number)}`)) {
                  number += 1;
                }
                setChoices([
                  ...question.choices,
                  {
                    value: `option_${String(number)}`,
                    label: { en: `Option ${String(number)}`, fr: `Option ${String(number)}` },
                  },
                ]);
              }}
            >
              {words.addChoice}
            </Button>
          </div>
        </fieldset>
      ) : null}
      <Field>
        <FieldLabel htmlFor={`${id}-key`}>{words.answerKey}</FieldLabel>
        <Input
          id={`${id}-key`}
          value={question.key}
          aria-describedby={`${id}-key-hint`}
          onChange={(event) => {
            onChange({ ...question, key: event.target.value });
          }}
        />
        <p id={`${id}-key-hint`} className="text-sm text-muted-foreground">
          {words.answerKeyHint}
        </p>
      </Field>
      {pageCount > 1 ? (
        <Field className="w-56">
          <FieldLabel htmlFor={`${id}-page`}>{words.onPage}</FieldLabel>
          <Select
            value={String(pageIndex)}
            onValueChange={(value) => {
              const target = Number(value);
              if (target !== pageIndex) {
                onMove(target);
              }
            }}
          >
            <SelectTrigger id={`${id}-page`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: pageCount }, (_, at) => (
                <SelectItem key={at} value={String(at)}>
                  {words.page(at)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
    </FieldGroup>
  );
}

/** The form as respondents see it, on a computer or a phone's width, in the form's colour. */
function Preview({
  words,
  locale,
  contract,
  colour,
}: {
  words: Words;
  locale: Locale;
  contract: Record<string, unknown>;
  colour: string | null;
}) {
  const [device, setDevice] = useState<'computer' | 'phone'>('computer');
  const [language, setLanguage] = useState<Locale>(locale);
  const form = useMemo(() => {
    try {
      return readContract(contract);
    } catch {
      return null;
    }
  }, [contract]);
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const shown = colour === null ? null : dark ? forDark(colour) : colour;
  const theme = (
    shown === null ? {} : { '--primary': shown, '--ring': shown, '--primary-foreground': textOn(shown) ?? undefined }
  ) as CSSProperties;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="editor-preview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="editor-preview" className="text-lg font-semibold">
          {words.preview}
        </h2>
        <div className="flex gap-1" role="group" aria-label={words.preview}>
          {(['computer', 'phone'] as const).map((each) => (
            <Button
              key={each}
              type="button"
              size="sm"
              variant={device === each ? 'default' : 'outline'}
              aria-pressed={device === each}
              onClick={() => {
                setDevice(each);
              }}
            >
              {words[each]}
            </Button>
          ))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={words.previewLanguage}
            onClick={() => {
              setLanguage(language === 'en' ? 'fr' : 'en');
            }}
          >
            {language.toUpperCase()}
          </Button>
        </div>
      </div>
      <div
        data-testid="editor-preview"
        className={`mx-auto w-full overflow-auto rounded-xl border bg-background p-4 ${device === 'phone' ? 'max-w-[390px]' : ''}`}
        style={theme}
        lang={language}
      >
        {form === null ? (
          <p className="text-muted-foreground">{words.previewEmpty}</p>
        ) : (
          <ContractForm
            key={JSON.stringify(contract)}
            form={form}
            locale={language}
            decides={false}
            onSubmit={() => undefined}
          />
        )}
      </div>
    </section>
  );
}

function Publish({
  words,
  problems,
  disabled,
  stored,
  published,
  onPublish,
}: {
  words: Words;
  problems: { key: string; problem: string }[];
  disabled: boolean;
  stored: Stored;
  published: boolean;
  onPublish: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const link = `${window.location.origin}/f/${stored.key}`;
  const embed = `<iframe data-fieldkit src="${link}?embed" title="${stored.key}" style="width:100%;border:0"></iframe>\n<script src="${window.location.origin}/embed.js" async></script>`;
  const reasons = [...new Set(problems.map((problem) => words.problem[problem.problem] ?? problem.problem))];

  function copy(value: string, what: string) {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(what);
    });
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="editor-publish">
      <h2 id="editor-publish" className="sr-only">
        {words.publish}
      </h2>
      {reasons.length > 0 ? (
        <Alert role="status">
          <AlertDescription>
            <p className="font-medium">{words.problems}</p>
            <ul className="list-disc pl-5">
              {reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="lg" disabled={disabled || reasons.length > 0} onClick={onPublish}>
          {words.publish}
        </Button>
        {stored.version === null ? null : <Badge variant="secondary">{words.publishedVersion(stored.version)}</Badge>}
      </div>
      {published ? <Notice>{words.published}</Notice> : null}
      {stored.version === null ? null : (
        <div className="flex flex-col gap-3">
          <Field>
            <FieldLabel htmlFor="editor-link">{words.link}</FieldLabel>
            <div className="flex gap-2">
              <Input id="editor-link" readOnly value={link} />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  copy(link, 'link');
                }}
              >
                {words.copy}
              </Button>
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="editor-embed">{words.embed}</FieldLabel>
            <Textarea id="editor-embed" readOnly rows={4} value={embed} className="font-mono text-xs" />
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  copy(embed, 'embed');
                }}
              >
                {words.copy}
              </Button>
            </div>
          </Field>
          <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
            {copied === null ? '' : words.copied}
          </p>
        </div>
      )}
    </section>
  );
}
