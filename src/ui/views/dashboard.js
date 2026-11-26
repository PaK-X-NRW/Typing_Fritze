/** Startseite: Ueberblick ueber das aktive Profil und schnelle Einstiege. */

import { el, section, stat, button, emptyState, table } from '../dom.js';
import * as fmt from '../format.js';
import { getState } from '../store.js';
import { navigate } from '../router.js';
import { EXERCISE_KIND_LABELS } from '../../data/schema.js';
import { topWeaknesses, topConfusion } from '../../core/weakness.js';
import { FINGER_LABELS, HAND_LABELS } from '../../core/keyboard-de.js';

export default async function renderDashboard() {
  const state = getState();
  const overview = state.overview;
  const profile = state.activeProfile;

  if (!overview || !profile) {
    return emptyState('Es ist kein Profil geladen.');
  }

  const { summary, sessions, exercises, progress, weakness } = overview;
  const view = el('div', { class: 'view' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: `Hallo, ${profile.name}` }),
      el('p', { class: 'view__subtitle', text: summary.lastSessionAt
        ? `Letzte Uebung ${fmt.relative(summary.lastSessionAt)}.`
        : 'Noch keine Uebung absolviert. Importiere einen Text, um loszulegen.' })),
    el('div', { class: 'view__actions' },
      button('Text importieren', { variant: 'primary', onClick: () => navigate('/import') }),
      button('Zu den Uebungen', { onClick: () => navigate('/uebungen') }))));

  view.appendChild(el('div', { class: 'stat-grid' },
    stat('Ø WPM', fmt.wpm(summary.averageWpm), 'letzte 10 Durchlaeufe'),
    stat('Ø Netto-WPM', fmt.wpm(summary.averageNetWpm), 'letzte 10 Durchlaeufe'),
    stat('Ø Genauigkeit', fmt.percent(summary.averageAccuracy), 'letzte 10 Durchlaeufe'),
    stat('Bestwert Netto-WPM', fmt.wpm(summary.bestNetWpm), 'vollstaendige Durchlaeufe'),
    stat('Uebungszeit', fmt.duration(summary.totalTimeMs), `${fmt.number(summary.sessionCount)} Sitzungen`)));

  /* Weitermachen: die zuletzt geuebten Uebungen. */
  const recentExercises = [...progress]
    .filter((entry) => entry.lastAt)
    .sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)))
    .slice(0, 5)
    .map((entry) => ({ entry, exercise: exercises.find((item) => item.id === entry.exerciseId) }))
    .filter((item) => item.exercise);

  if (recentExercises.length) {
    view.appendChild(section('Weitermachen',
      table(
        ['Uebung', 'Art', 'Zuletzt', 'Bester Netto-WPM', ''],
        recentExercises.map(({ entry, exercise }) => [
          exercise.title,
          EXERCISE_KIND_LABELS[exercise.kind] || exercise.kind,
          fmt.relative(entry.lastAt),
          fmt.wpm(entry.bestNetWpm),
          button('Tippen', { variant: 'primary', onClick: () => navigate(`/tippen/${exercise.id}`) }),
        ]),
      )));
  } else if (exercises.length) {
    const first = exercises[0];
    view.appendChild(section('Loslegen',
      emptyState('Es sind Uebungen vorhanden, aber noch keine wurde getippt.',
        button(`"${first.title}" starten`, { variant: 'primary', onClick: () => navigate(`/tippen/${first.id}`) }))));
  } else {
    view.appendChild(section('Erster Schritt',
      emptyState(
        'Noch keine Uebungen vorhanden. Importiere eine Markdown- oder JSON-Datei mit eigenem Text -- '
        + 'die App erzeugt daraus Tippuebungen.',
        button('Zum Import', { variant: 'primary', onClick: () => navigate('/import') }))));
  }

  /* Schwaechen in Kurzform. */
  const weakKeys = topWeaknesses(weakness, 'keys', { minAttempts: 12, limit: 6 });
  const weakFingers = topWeaknesses(weakness, 'fingers', { minAttempts: 40, limit: 3 });

  if (weakKeys.length || weakFingers.length) {
    const cards = el('div', { class: 'split' });
    if (weakKeys.length) {
      cards.appendChild(section('Auffaellige Tasten',
        el('ul', { class: 'chip-list' },
          ...weakKeys.map((entry) => {
            const confusion = topConfusion(entry);
            return el('li', { class: 'chip' },
              el('span', { class: 'chip__key', text: fmt.charGlyph(entry.key) }),
              el('span', { class: 'chip__value', text: fmt.percent(entry.errorRate, 0) }),
              confusion ? el('span', { class: 'chip__hint', text: `oft "${fmt.charGlyph(confusion.typed)}"` }) : null);
          }))));
    }
    if (weakFingers.length) {
      cards.appendChild(section('Auffaellige Finger',
        el('ul', { class: 'chip-list' },
          ...weakFingers.map((entry) => el('li', { class: 'chip' },
            el('span', { class: 'chip__key', text: FINGER_LABELS[entry.key] || entry.key }),
            el('span', { class: 'chip__value', text: fmt.percent(entry.errorRate, 0) }))))));
    }
    view.appendChild(cards);
  }

  /* Letzte Sitzungen. */
  if (sessions.length) {
    const rows = sessions.slice(0, 8).map((session) => {
      const exercise = exercises.find((item) => item.id === session.exerciseId);
      return [
        fmt.dateTime(session.endedAt),
        exercise ? exercise.title : 'Geloeschte Uebung',
        fmt.wpm(session.metrics.wpm),
        fmt.wpm(session.metrics.netWpm),
        fmt.percent(session.metrics.accuracy),
        session.completed ? 'vollstaendig' : 'abgebrochen',
      ];
    });
    view.appendChild(section('Letzte Sitzungen',
      table(['Zeitpunkt', 'Uebung', 'WPM', 'Netto', 'Genauigkeit', 'Status'], rows)));
  }

  const handSummary = summarizeHands(weakness);
  if (handSummary) view.appendChild(handSummary);

  return view;
}

function summarizeHands(weakness) {
  const hands = topWeaknesses(weakness, 'hands', { minAttempts: 50, limit: 2 });
  if (!hands.length) return null;
  return section('Verteilung nach Hand',
    el('div', { class: 'stat-grid stat-grid--small' },
      ...hands.map((entry) => stat(
        HAND_LABELS[entry.key] || entry.key,
        fmt.percent(entry.errorRate, 1),
        `${fmt.number(entry.errors)} Fehler bei ${fmt.number(entry.attempts)} Anschlaegen`,
      ))));
}
