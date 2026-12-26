/** The form's pages and their questions, ordered by dragging or with buttons. */
import {
  newQuestion,
  QUESTION_KINDS,
  text,
  type Draft,
  type Locale,
  type Page,
  type Question,
  type QuestionKind,
} from '@donka/fieldkit-core';
import { Button } from '@donka/fieldkit-ui/components/button';
import { Card, CardContent } from '@donka/fieldkit-ui/components/card';
import { Field, FieldLabel } from '@donka/fieldkit-ui/components/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@donka/fieldkit-ui/components/select';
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
import { useState, type CSSProperties, type ReactNode } from 'react';
import { QuestionPanel } from './question.tsx';
import { Bilingual } from './settings.tsx';
import { KIND_WORDS, type Words } from './words.ts';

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

export function move<T>(list: T[], from: number, to: number): T[] {
  return to < 0 || to >= list.length ? list : arrayMove(list, from, to);
}

export function Pages({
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
