/** Uebungsuebersicht: Quellen, daraus erzeugte Lektionen und deren Uebungen. */

import { el, section, button, table, emptyState, note } from '../dom.js';
import * as fmt from '../format.js';
import { getState, refresh } from '../store.js';
import { navigate, reload } from '../router.js';
import { notify, confirmDialog } from '../toast.js';
import { sourceRepo, lessonRepo } from '../../data/repositories.js';
import { EXERCISE_KIND_LABELS } from '../../data/schema.js';
import { generateExercises, GENERATOR_MODES } from '../../content/generator.js';

export default async function renderExercises(ctx) {
  const state = getState();
  const overview = state.overview;
  const view = el('div', { class: 'view' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: 'Uebungen' }),
      el('p', { class: 'view__subtitle', text: 'Alles, was aus deinen importierten Texten entstanden ist.' })),
    el('div', { class: 'view__actions' },
      button('Text importieren', { variant: 'primary', onClick: () => navigate('/import') }))));

  if (!overview || !overview.lessons.length) {
    view.appendChild(section('Noch nichts vorhanden',
      emptyState('Es wurden noch keine Uebungen erzeugt.',
        button('Zum Import', { variant: 'primary', onClick: () => navigate('/import') }))));
    return view;
  }

  const progressByExercise = new Map(overview.progress.map((entry) => [entry.exerciseId, entry]));
  const lessonsBySource = new Map();
  for (const lesson of overview.lessons) {
    const key = lesson.sourceId || '__ohne__';
    if (!lessonsBySource.has(key)) lessonsBySource.set(key, []);
    lessonsBySource.get(key).push(lesson);
  }

  const openLessonId = ctx.query.get('lektion');

  for (const source of overview.sources) {
    const lessons = lessonsBySource.get(source.id) || [];
    view.appendChild(renderSourceCard(source, lessons, overview, progressByExercise, openLessonId));
    lessonsBySource.delete(source.id);
  }

  // Lektionen ohne (noch vorhandene) Quelle -- sollte nicht vorkommen, wird aber
  // angezeigt statt verschwiegen.
  for (const [, lessons] of lessonsBySource) {
    view.appendChild(section('Lektionen ohne Quelle',
      note('Die zugehoerige Quelle wurde geloescht. Die Uebungen bleiben nutzbar.', 'warn'),
      ...lessons.map((lesson) => renderLesson(lesson, overview, progressByExercise, openLessonId))));
  }

  return view;
}

function renderSourceCard(source, lessons, overview, progressByExercise, openLessonId) {
  const exerciseCount = overview.exercises.filter((exercise) => exercise.sourceId === source.id).length;

  const header = el('div', { class: 'card__header' },
    el('div', null,
      el('h2', { class: 'card__title', text: source.title }),
      el('p', { class: 'card__meta', text:
        `${source.format.toUpperCase()} · importiert ${fmt.relative(source.importedAt)} · `
        + `${fmt.number(source.stats.words)} Woerter · ${fmt.number(exerciseCount)} Uebungen` })),
    el('div', { class: 'row-actions' },
      button('Weitere Uebungen erzeugen', { onClick: () => addLessonDialog(source) }),
      button('Quelle loeschen', { variant: 'danger', onClick: () => removeSource(source) })));

  return el('section', { class: 'card' },
    header,
    lessons.length
      ? el('div', null, ...lessons.map((lesson) => renderLesson(lesson, overview, progressByExercise, openLessonId)))
      : emptyState('Zu dieser Quelle gibt es keine Lektionen mehr.'));
}

function renderLesson(lesson, overview, progressByExercise, openLessonId) {
  const exercises = overview.exercises
    .filter((exercise) => exercise.lessonId === lesson.id)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const done = exercises.filter((exercise) => {
    const entry = progressByExercise.get(exercise.id);
    return entry && entry.completedAttempts > 0;
  }).length;

  const details = el('details', { class: 'lesson', open: openLessonId === lesson.id });
  details.appendChild(el('summary', { class: 'lesson__summary' },
    el('span', { class: 'lesson__title', text: lesson.title }),
    el('span', { class: 'lesson__badge', text: EXERCISE_KIND_LABELS[lesson.kind] || lesson.kind }),
    el('span', { class: 'lesson__progress', text: `${done}/${exercises.length} geschafft` })));

  const rows = exercises.map((exercise) => {
    const entry = progressByExercise.get(exercise.id);
    return [
      el('span', { class: 'mono-preview', text: preview(exercise.text) }),
      fmt.number(exercise.stats.chars),
      entry ? fmt.number(entry.attempts) : '0',
      entry && entry.bestNetWpm ? fmt.wpm(entry.bestNetWpm) : '--',
      entry && entry.bestAccuracy ? fmt.percent(entry.bestAccuracy, 0) : '--',
      button('Tippen', { variant: 'primary', onClick: () => navigate(`/tippen/${exercise.id}`) }),
    ];
  });

  details.appendChild(el('div', { class: 'lesson__body' },
    table(['Uebung', 'Zeichen', 'Versuche', 'Bester Netto-WPM', 'Beste Genauigkeit', ''], rows),
    el('div', { class: 'row-actions row-actions--end' },
      button('Lektion loeschen', { variant: 'danger', onClick: () => removeLesson(lesson) }))));

  return details;
}

function preview(text) {
  return text.length > 70 ? `${text.slice(0, 70)}...` : text;
}

async function removeLesson(lesson) {
  const confirmed = await confirmDialog({
    title: `Lektion "${lesson.title}" loeschen?`,
    message: 'Die Uebungen dieser Lektion und der zugehoerige Fortschritt werden entfernt. '
      + 'Die importierte Quelle bleibt erhalten und kann neue Lektionen liefern.',
    confirmLabel: 'Loeschen',
    danger: true,
  });
  if (!confirmed) return;
  await lessonRepo.remove(lesson.id);
  await refresh();
  notify.success('Lektion geloescht.');
  reload();
}

async function removeSource(source) {
  const confirmed = await confirmDialog({
    title: `Quelle "${source.title}" loeschen?`,
    message: 'Der importierte Text, alle daraus erzeugten Lektionen, Uebungen und deren Fortschritt werden entfernt.',
    confirmLabel: 'Loeschen',
    danger: true,
  });
  if (!confirmed) return;
  await sourceRepo.remove(source.id);
  await refresh();
  notify.success('Quelle geloescht.');
  reload();
}

/**
 * Erzeugt aus einer bereits importierten Quelle zusaetzliche Lektionen -- ohne
 * dass die Datei erneut gebraucht wird.
 */
async function addLessonDialog(source) {
  const state = getState();
  const options = {
    maxChars: state.settings.exerciseMaxChars,
    snippetMaxChars: state.settings.snippetMaxChars,
  };

  const previews = GENERATOR_MODES.map((mode) => ({
    mode,
    count: generateExercises(source.document, mode.id, options).exercises.length,
  }));
  const available = previews.filter((entry) => entry.count > 0);

  if (!available.length) {
    notify.warn('Aus dieser Quelle lassen sich keine weiteren Uebungen erzeugen.');
    return;
  }

  const choice = window.prompt(
    `Welchen Modus fuer "${source.title}"?\n\n`
    + available.map((entry, index) => `${index + 1}) ${entry.mode.label} (${entry.count} Uebungen)`).join('\n')
    + '\n\nNummer eingeben:',
    '1',
  );
  if (choice === null) return;

  const index = Number(choice) - 1;
  const selected = available[index];
  if (!selected) { notify.warn('Ungueltige Auswahl.'); return; }

  const result = generateExercises(source.document, selected.mode.id, options);
  await lessonRepo.createWithExercises({
    profileId: source.profileId,
    sourceId: source.id,
    title: `${source.title} -- ${selected.mode.label}`,
    description: selected.mode.description,
    kind: selected.mode.id,
    generator: { mode: selected.mode.id, options },
  }, result.exercises);

  await refresh();
  notify.success(`${result.exercises.length} neue Uebungen erzeugt.`);
  reload();
}
