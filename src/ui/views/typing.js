/**
 * Typing-Ansicht.
 *
 * Die Ansicht enthaelt keine Tipplogik -- sie uebersetzt Browsereingaben in
 * Aufrufe der Engine und zeichnet deren Zustand. Beim Neuzeichnen werden nur
 * die Zeichen angefasst, deren Status sich geaendert hat.
 */

import { el, section, button, stat, emptyState, note } from '../dom.js';
import * as fmt from '../format.js';
import { getState, refresh, engineOptionsFor } from '../store.js';
import { navigate } from '../router.js';
import { notify } from '../toast.js';
import { TypingEngine } from '../../core/typing-engine.js';
import { attachInputCapture, createCaptureField } from '../input-capture.js';
import { exerciseRepo, lessonRepo, recordSession, progressRepo } from '../../data/repositories.js';
import { EXERCISE_KIND_LABELS } from '../../data/schema.js';
import { describeChar } from '../../core/keyboard-de.js';

export default async function renderTyping(ctx) {
  const exerciseId = ctx.params.exerciseId;
  const exercise = await exerciseRepo.get(exerciseId);

  if (!exercise) {
    return el('div', { class: 'view' }, section('Uebung nicht gefunden',
      emptyState('Diese Uebung existiert nicht mehr.',
        button('Zur Uebersicht', { variant: 'primary', onClick: () => navigate('/uebungen') }))));
  }

  const state = getState();
  const profile = state.activeProfile;
  const lesson = exercise.lessonId ? await lessonRepo.get(exercise.lessonId) : null;
  const siblings = lesson ? await exerciseRepo.listByLesson(lesson.id) : [exercise];
  const position = siblings.findIndex((item) => item.id === exercise.id);
  const nextExercise = position >= 0 && position < siblings.length - 1 ? siblings[position + 1] : null;
  const previousProgress = profile ? await progressRepo.get(profile.id, exercise.id) : null;

  const engineOptions = engineOptionsFor(state);
  const showWordHighlight = (profile && profile.preferences && profile.preferences.showWordHighlight !== false)
    || (state.settings && state.settings.showWordHighlight);
  const showLiveMetrics = !state.settings || state.settings.showLiveMetrics !== false;

  const engine = new TypingEngine(exercise.text, engineOptions);
  const capture = createCaptureField();

  /* ---------------- Aufbau ---------------- */

  const view = el('div', { class: 'view view--typing' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: exercise.title }),
      el('p', { class: 'view__subtitle', text: [
        lesson ? lesson.title : null,
        EXERCISE_KIND_LABELS[exercise.kind] || exercise.kind,
        position >= 0 ? `Uebung ${position + 1} von ${siblings.length}` : null,
      ].filter(Boolean).join(' · ') })),
    el('div', { class: 'view__actions' },
      button('Uebersicht', { onClick: () => navigate(`/uebungen?lektion=${lesson ? lesson.id : ''}`) }))));

  const metricNodes = {
    wpm: metricValue('0'),
    netWpm: metricValue('0'),
    accuracy: metricValue('100 %'),
    errors: metricValue('0'),
    time: metricValue('0 s'),
  };

  const metricBar = el('div', { class: ['metric-bar', showLiveMetrics ? null : 'metric-bar--quiet'] },
    metric('WPM', metricNodes.wpm),
    metric('Netto', metricNodes.netWpm),
    metric('Genauigkeit', metricNodes.accuracy),
    metric('Fehler', metricNodes.errors),
    metric('Zeit', metricNodes.time));

  const progressBar = el('div', { class: 'progress' }, el('div', { class: 'progress__fill' }));
  const progressFill = progressBar.firstChild;

  const textHost = el('div', { class: 'typing__text', attrs: { 'aria-hidden': 'false' } });
  const { charSpans, wordSpans, wordOfChar, wordRanges } = buildText(textHost, exercise.text);

  const focusHint = el('div', { class: 'typing__overlay' },
    el('p', { text: 'Zum Tippen hier klicken' }));

  const stage = el('div', { class: 'typing__stage', on: { click: () => capture.focus() } },
    textHost, capture, focusHint);

  const hintLine = el('p', { class: 'typing__hint' });
  const resultHost = el('div');

  view.appendChild(el('div', { class: 'typing' },
    metricBar,
    progressBar,
    stage,
    hintLine,
    el('div', { class: 'typing__footer' },
      button('Neu starten', { onClick: restart }),
      engineOptions.blockOnError ? note('Modus: bei Fehlern anhalten', 'info') : null,
      engineOptions.allowBackspace ? null : note('Backspace ist in diesem Profil deaktiviert.', 'info'),
      el('span', { class: 'muted', text: 'Esc startet neu' })),
    previousProgress && previousProgress.attempts
      ? note(`Bisher ${fmt.number(previousProgress.attempts)} Versuche, bester Netto-WPM `
        + `${fmt.wpm(previousProgress.bestNetWpm)} bei ${fmt.percent(previousProgress.bestAccuracy, 0)} Genauigkeit.`)
      : null,
    resultHost));

  /* ---------------- Zeichnen ---------------- */

  const renderedClasses = new Array(charSpans.length).fill('');
  let renderedCursor = -1;
  let renderedWord = -1;
  let saving = false;
  let saved = false;

  function paint() {
    const statuses = engine.getCharStatuses();
    const cursor = engine.cursor;

    // Nur geaenderte Zeichen anfassen: ein Anschlag betrifft in der Regel genau
    // zwei Positionen, ein voller Neuaufbau waere Verschwendung.
    for (let i = 0; i < statuses.length; i += 1) {
      const className = classFor(statuses[i], i === cursor);
      if (renderedClasses[i] === className) continue;
      charSpans[i].className = className;
      renderedClasses[i] = className;
    }
    renderedCursor = cursor;

    if (showWordHighlight) paintWords(cursor);
    keepCursorVisible(cursor);

    const metrics = engine.getMetrics();
    progressFill.style.width = `${Math.round(metrics.progress * 100)}%`;
    if (showLiveMetrics || engine.isFinished) {
      metricNodes.wpm.textContent = fmt.wpm(metrics.wpm);
      metricNodes.netWpm.textContent = fmt.wpm(metrics.netWpm);
      metricNodes.accuracy.textContent = fmt.percent(metrics.accuracy, 0);
      metricNodes.errors.textContent = fmt.number(metrics.errors);
    }
    metricNodes.time.textContent = fmt.duration(metrics.elapsedMs);

    hintLine.textContent = describeExpected(engine.expectedChar);
  }

  /**
   * Wortvergleich: das aktuelle Wort wird hervorgehoben, ein Wort mit einem
   * falsch belegten Zeichen bleibt als fehlerhaft markiert.
   */
  function paintWords(cursor) {
    const index = wordOfChar[Math.min(cursor, wordOfChar.length - 1)] ?? -1;
    if (renderedWord !== index && renderedWord >= 0 && wordSpans[renderedWord]) {
      wordSpans[renderedWord].classList.remove('word--active');
      markWordErrors(renderedWord);
    }
    if (index >= 0 && wordSpans[index]) {
      wordSpans[index].classList.add('word--active');
      markWordErrors(index);
    }
    renderedWord = index;
  }

  function markWordErrors(index) {
    const range = wordRanges[index];
    if (!range) return;
    let hasError = false;
    const limit = Math.min(range.end, engine.cursor);
    for (let i = range.start; i < limit; i += 1) {
      if (!engine.slots[i].correct) { hasError = true; break; }
    }
    wordSpans[index].classList.toggle('word--error', hasError);
  }

  function keepCursorVisible(cursor) {
    const span = charSpans[Math.min(cursor, charSpans.length - 1)];
    if (!span) return;
    const hostTop = textHost.scrollTop;
    const spanTop = span.offsetTop;
    const spanBottom = spanTop + span.offsetHeight;
    if (spanTop < hostTop) textHost.scrollTop = spanTop - 8;
    else if (spanBottom > hostTop + textHost.clientHeight) {
      textHost.scrollTop = spanBottom - textHost.clientHeight + 8;
    }
  }

  /* ---------------- Eingabe ---------------- */

  const detachCapture = attachInputCapture(capture, {
    onInsert: (text) => {
      if (engine.isFinished) return;
      engine.insert(text);
      paint();
      if (engine.isFinished) finish();
    },
    onBackspace: () => {
      if (!engineOptions.allowBackspace) {
        notify.info('Backspace ist in diesem Profil deaktiviert.');
        return;
      }
      engine.backspace();
      paint();
    },
    onPasteBlocked: () => notify.warn('Einfuegen ist in der Tippuebung deaktiviert.'),
    onFocusChange: (focused) => stage.classList.toggle('is-focused', focused),
  });

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      restart();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  const timer = setInterval(() => {
    if (engine.startedAt !== null && !engine.isFinished) paint();
  }, 250);

  function restart() {
    engine.reset();
    renderedClasses.fill('');
    renderedCursor = -1;
    renderedWord = -1;
    saved = false;
    resultHost.replaceChildren();
    for (const span of wordSpans) span.classList.remove('word--active', 'word--error');
    paint();
    capture.focus();
  }

  async function finish() {
    if (saving || saved) return;
    saving = true;
    const result = engine.getResult();
    paint();

    try {
      if (profile) {
        await recordSession({
          profileId: profile.id,
          exerciseId: exercise.id,
          lessonId: exercise.lessonId,
          result,
          engineOptions,
        });
        await refresh();
        saved = true;
      }
    } catch (error) {
      console.error(error);
      notify.error('Das Ergebnis konnte nicht gespeichert werden. Der Fortschritt dieser Sitzung fehlt.');
    } finally {
      saving = false;
    }

    showResult(result);
  }

  function showResult(result) {
    const m = result.metrics;
    resultHost.replaceChildren(section('Ergebnis',
      el('div', { class: 'stat-grid' },
        stat('WPM', fmt.wpm(m.wpm)),
        stat('Netto-WPM', fmt.wpm(m.netWpm), 'abzueglich stehen gebliebener Fehler'),
        stat('Genauigkeit', fmt.percent(m.accuracy)),
        stat('Fehler', fmt.number(m.errors), `${fmt.number(m.correctedErrors)} korrigiert`),
        stat('Dauer', fmt.duration(m.elapsedMs))),
      previousProgress && previousProgress.bestNetWpm && m.netWpm > previousProgress.bestNetWpm
        ? note('Neuer Bestwert fuer diese Uebung.', 'success')
        : null,
      el('div', { class: 'row-actions' },
        button('Nochmal', { variant: 'primary', onClick: restart }),
        nextExercise
          ? button('Naechste Uebung', { onClick: () => navigate(`/tippen/${nextExercise.id}`) })
          : null,
        button('Zur Uebersicht', { onClick: () => navigate('/uebungen') }))));
    resultHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  paint();
  // Der Fokus muss nach dem Einhaengen gesetzt werden, sonst ignoriert ihn Safari.
  setTimeout(() => capture.focus(), 0);

  return {
    element: view,
    destroy: () => {
      clearInterval(timer);
      detachCapture();
      document.removeEventListener('keydown', onKeyDown);
      // Ein unfertiger Durchlauf mit nennenswerter Eingabe wird trotzdem
      // festgehalten -- sonst geht Uebungszeit stillschweigend verloren.
      if (!saved && !engine.isFinished && engine.cursor >= 10 && profile) {
        engine.finish();
        const result = engine.getResult();
        recordSession({
          profileId: profile.id,
          exerciseId: exercise.id,
          lessonId: exercise.lessonId,
          result,
          engineOptions,
        }).catch((error) => console.error('Abgebrochene Sitzung nicht gespeichert', error));
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Hilfen                                                              */
/* ------------------------------------------------------------------ */

/**
 * Baut die Zeichenspans auf. Woerter bekommen einen eigenen Container mit
 * `white-space: nowrap`, damit der Zeilenumbruch nie mitten im Wort landet.
 */
function buildText(host, text) {
  const chars = Array.from(text);
  const charSpans = new Array(chars.length);
  const wordSpans = [];
  const wordRanges = [];
  const wordOfChar = new Array(chars.length + 1).fill(-1);

  let current = null;
  let wordIndex = -1;

  chars.forEach((char, index) => {
    const span = document.createElement('span');
    span.className = 'char char--pending';
    span.textContent = char;
    charSpans[index] = span;

    if (char === ' ') {
      current = null;
      host.appendChild(span);
      wordOfChar[index] = wordIndex;
    } else {
      if (!current) {
        current = document.createElement('span');
        current.className = 'word';
        host.appendChild(current);
        wordSpans.push(current);
        wordRanges.push({ start: index, end: index + 1 });
        wordIndex = wordSpans.length - 1;
      } else {
        wordRanges[wordIndex].end = index + 1;
      }
      current.appendChild(span);
      wordOfChar[index] = wordIndex;
    }
  });
  wordOfChar[chars.length] = wordIndex;

  return { charSpans, wordSpans, wordOfChar, wordRanges };
}

function classFor(status, isCursor) {
  return `char char--${status}${isCursor ? ' char--cursor' : ''}`;
}

function metric(label, valueNode) {
  return el('div', { class: 'metric' },
    valueNode,
    el('span', { class: 'metric__label', text: label }));
}

function metricValue(initial) {
  return el('span', { class: 'metric__value', text: initial });
}

/** Hinweis auf Shift, AltGr oder tote Taste fuer das naechste Zeichen. */
function describeExpected(char) {
  if (!char) return 'Uebung abgeschlossen.';
  const info = describeChar(char);
  const parts = [];
  if (char === ' ') parts.push('Leertaste');
  if (info.needsShift) parts.push('mit Umschalt');
  if (info.needsAltGr) parts.push('mit AltGr');
  if (info.needsDeadKey) parts.push('ueber tote Taste (Akzent, dann Buchstabe)');
  if (!info.supported) parts.push('auf QWERTZ nicht direkt tippbar');
  return parts.length ? `Naechstes Zeichen: ${parts.join(', ')}` : '';
}
