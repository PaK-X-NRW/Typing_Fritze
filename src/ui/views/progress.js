/**
 * Fortschrittsansicht: Verlauf der Kennzahlen und Schwaechen nach Taste, Hand,
 * Finger, Reihe, Bigramm und Sonderzeichen.
 *
 * Die Diagramme sind handgezeichnetes SVG -- eine Diagrammbibliothek waere fuer
 * zwei Liniendiagramme unverhaeltnismaessig und wuerde einen Build erzwingen.
 */

import { el, section, stat, table, emptyState, button, note } from '../dom.js';
import * as fmt from '../format.js';
import { getState, refresh } from '../store.js';
import { navigate, reload } from '../router.js';
import { notify, confirmDialog } from '../toast.js';
import { topWeaknesses, topConfusion } from '../../core/weakness.js';
import { FINGER_LABELS, HAND_LABELS, ROW_LABELS } from '../../core/keyboard-de.js';
import { weaknessRepo } from '../../data/repositories.js';
import { EXERCISE_KIND_LABELS } from '../../data/schema.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export default async function renderProgress() {
  const state = getState();
  const overview = state.overview;
  const view = el('div', { class: 'view' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: 'Fortschritt' }),
      el('p', { class: 'view__subtitle', text: state.activeProfile
        ? `Auswertung fuer "${state.activeProfile.name}". Alle Daten liegen nur auf diesem Geraet.`
        : 'Kein Profil geladen.' }))));

  if (!overview || !overview.sessions.length) {
    view.appendChild(section('Noch keine Daten',
      emptyState('Sobald die erste Uebung getippt wurde, erscheint hier der Verlauf.',
        button('Zu den Uebungen', { variant: 'primary', onClick: () => navigate('/uebungen') }))));
    return view;
  }

  const { summary, sessions, exercises, progress, weakness } = overview;

  view.appendChild(el('div', { class: 'stat-grid' },
    stat('Sitzungen', fmt.number(summary.sessionCount), `${fmt.number(summary.completedCount)} vollstaendig`),
    stat('Getippte Zeichen', fmt.number(summary.totalChars)),
    stat('Uebungszeit', fmt.duration(summary.totalTimeMs)),
    stat('Bestwert Netto-WPM', fmt.wpm(summary.bestNetWpm))));

  /* Verlauf: aelteste zuerst. */
  const ordered = [...sessions].reverse();
  view.appendChild(section('Verlauf',
    note('Ein Punkt je Sitzung, aelteste links. Netto-WPM zieht stehen gebliebene Fehler ab.'),
    lineChart([
      { label: 'WPM', values: ordered.map((session) => session.metrics.wpm || 0), color: 'var(--chart-1)' },
      { label: 'Netto-WPM', values: ordered.map((session) => session.metrics.netWpm || 0), color: 'var(--chart-2)' },
    ], { unit: '' }),
    lineChart([
      { label: 'Genauigkeit in %', values: ordered.map((session) => (session.metrics.accuracy || 0) * 100), color: 'var(--chart-3)' },
    ], { unit: ' %', max: 100 })));

  /* Fortschritt je Uebung. */
  const rows = [...progress]
    .sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)))
    .map((entry) => {
      const exercise = exercises.find((item) => item.id === entry.exerciseId);
      return [
        exercise ? exercise.title : 'Geloeschte Uebung',
        exercise ? (EXERCISE_KIND_LABELS[exercise.kind] || exercise.kind) : '--',
        fmt.number(entry.attempts),
        fmt.wpm(entry.bestNetWpm),
        entry.bestAccuracy ? fmt.percent(entry.bestAccuracy, 0) : '--',
        fmt.wpm(entry.lastNetWpm),
        fmt.relative(entry.lastAt),
        exercise
          ? button('Tippen', { onClick: () => navigate(`/tippen/${exercise.id}`) })
          : el('span', { class: 'muted', text: '--' }),
      ];
    });

  view.appendChild(section('Fortschritt je Uebung',
    table(['Uebung', 'Art', 'Versuche', 'Bester Netto', 'Beste Genauigkeit', 'Letzter Netto', 'Zuletzt', ''], rows)));

  /* Schwaechen. */
  view.appendChild(renderWeakness(weakness));

  return view;
}

function renderWeakness(weakness) {
  const total = weakness.totals || { attempts: 0, errors: 0 };
  const keys = topWeaknesses(weakness, 'keys', { minAttempts: 10, limit: 15 });
  const bigrams = topWeaknesses(weakness, 'bigrams', { minAttempts: 8, limit: 12 });
  const specials = topWeaknesses(weakness, 'specials', { minAttempts: 3, limit: 12 });
  const fingers = topWeaknesses(weakness, 'fingers', { minAttempts: 20, limit: 9 });
  const hands = topWeaknesses(weakness, 'hands', { minAttempts: 20, limit: 2 });
  const rows = topWeaknesses(weakness, 'rows', { minAttempts: 20, limit: 5 });

  const reset = async () => {
    const state = getState();
    const confirmed = await confirmDialog({
      title: 'Schwaechenprofil zuruecksetzen?',
      message: 'Die gesammelten Fehlerquoten nach Taste, Hand und Bigramm werden geleert. '
        + 'Sitzungen und Fortschritt je Uebung bleiben erhalten.',
      confirmLabel: 'Zuruecksetzen',
      danger: true,
    });
    if (!confirmed) return;
    await weaknessRepo.reset(state.activeProfile.id);
    await refresh();
    notify.success('Schwaechenprofil zurueckgesetzt.');
    reload();
  };

  const blocks = [];

  if (!total.attempts) {
    blocks.push(emptyState('Noch keine Anschlagsdaten gesammelt.'));
  } else {
    blocks.push(note(
      `Grundlage: ${fmt.number(total.attempts)} Anschlaege, davon ${fmt.number(total.errors)} fehlerhaft `
      + `(${fmt.percent(total.errors / total.attempts, 1)}). Angezeigt werden nur Eintraege mit genug Datenpunkten.`,
    ));
  }

  if (keys.length) {
    blocks.push(subSection('Tasten', table(
      ['Zeichen', 'Fehlerquote', 'Fehler', 'Anschlaege', 'Haeufigster Fehlgriff'],
      keys.map((entry) => {
        const confusion = topConfusion(entry);
        return [
          fmt.charLabel(entry.key),
          fmt.percent(entry.errorRate, 1),
          fmt.number(entry.errors),
          fmt.number(entry.attempts),
          confusion ? `${fmt.charGlyph(confusion.typed)} (${fmt.number(confusion.count)}×)` : '--',
        ];
      }))));
  }

  if (bigrams.length) {
    blocks.push(subSection('Bigramme', table(
      ['Buchstabenpaar', 'Fehlerquote', 'Fehler', 'Anschlaege'],
      bigrams.map((entry) => [entry.key, fmt.percent(entry.errorRate, 1), fmt.number(entry.errors), fmt.number(entry.attempts)]))));
  }

  if (specials.length) {
    blocks.push(subSection('Sonderzeichen', table(
      ['Zeichen', 'Fehlerquote', 'Fehler', 'Anschlaege'],
      specials.map((entry) => [fmt.charLabel(entry.key), fmt.percent(entry.errorRate, 1), fmt.number(entry.errors), fmt.number(entry.attempts)]))));
  }

  if (fingers.length || hands.length || rows.length) {
    blocks.push(subSection('Hand, Finger und Reihe', table(
      ['Bereich', 'Fehlerquote', 'Fehler', 'Anschlaege'],
      [
        ...hands.map((entry) => [HAND_LABELS[entry.key] || entry.key, fmt.percent(entry.errorRate, 1), fmt.number(entry.errors), fmt.number(entry.attempts)]),
        ...fingers.map((entry) => [FINGER_LABELS[entry.key] || entry.key, fmt.percent(entry.errorRate, 1), fmt.number(entry.errors), fmt.number(entry.attempts)]),
        ...rows.map((entry) => [ROW_LABELS[entry.key] || entry.key, fmt.percent(entry.errorRate, 1), fmt.number(entry.errors), fmt.number(entry.attempts)]),
      ])));
  }

  if (total.attempts && !keys.length && !bigrams.length && !specials.length) {
    blocks.push(emptyState('Bisher keine auffaelligen Fehlerhaeufungen -- weiter so.'));
  }

  blocks.push(el('div', { class: 'row-actions row-actions--end' },
    button('Schwaechenprofil zuruecksetzen', { variant: 'danger', onClick: reset })));

  return section('Schwaechen', ...blocks);
}

function subSection(title, ...children) {
  return el('div', { class: 'subsection' },
    el('h3', { class: 'subsection__title', text: title }),
    ...children);
}

/**
 * Einfaches Liniendiagramm.
 * @param {{label:string, values:number[], color:string}[]} series
 * @param {{unit?:string, max?:number, height?:number}} [options]
 */
function lineChart(series, options = {}) {
  const height = options.height || 160;
  const width = 640;
  const padding = { top: 12, right: 12, bottom: 22, left: 40 };
  const allValues = series.flatMap((entry) => entry.values);

  if (allValues.length < 2) {
    return el('p', { class: 'muted', text: 'Fuer ein Diagramm werden mindestens zwei Sitzungen gebraucht.' });
  }

  const max = options.max ?? Math.max(10, Math.ceil(Math.max(...allValues) / 10) * 10);
  const count = Math.max(...series.map((entry) => entry.values.length));
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const x = (index) => padding.left + (count === 1 ? plotWidth / 2 : (index / (count - 1)) * plotWidth);
  const y = (value) => padding.top + plotHeight - (Math.min(value, max) / max) * plotHeight;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Verlauf: ${series.map((entry) => entry.label).join(', ')}`);

  // Achsenlinien und Beschriftung.
  for (let step = 0; step <= 4; step += 1) {
    const value = (max / 4) * step;
    const lineY = y(value);
    const gridLine = document.createElementNS(SVG_NS, 'line');
    gridLine.setAttribute('x1', padding.left);
    gridLine.setAttribute('x2', width - padding.right);
    gridLine.setAttribute('y1', lineY);
    gridLine.setAttribute('y2', lineY);
    gridLine.setAttribute('class', 'chart__grid');
    svg.appendChild(gridLine);

    const label = document.createElementNS(SVG_NS, 'text');
    label.setAttribute('x', padding.left - 6);
    label.setAttribute('y', lineY + 4);
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('class', 'chart__axis');
    label.textContent = `${Math.round(value)}${options.unit || ''}`;
    svg.appendChild(label);
  }

  for (const entry of series) {
    const points = entry.values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
    const path = document.createElementNS(SVG_NS, 'polyline');
    path.setAttribute('points', points);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', entry.color);
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);

    // Bei wenigen Punkten helfen Markierungen beim Ablesen.
    if (entry.values.length <= 40) {
      entry.values.forEach((value, index) => {
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', x(index).toFixed(1));
        dot.setAttribute('cy', y(value).toFixed(1));
        dot.setAttribute('r', '2.5');
        dot.setAttribute('fill', entry.color);
        svg.appendChild(dot);
      });
    }
  }

  return el('figure', { class: 'chart-wrap' },
    svg,
    el('figcaption', { class: 'chart-legend' },
      ...series.map((entry) => el('span', { class: 'chart-legend__item' },
        el('span', { class: 'chart-legend__swatch', attrs: { style: `background:${entry.color}` } }),
        el('span', { text: entry.label })))));
}
