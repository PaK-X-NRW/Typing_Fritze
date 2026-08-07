import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MODEL_VERSION, createProfile, createSettings, createExercise, createSession,
  createProgress, applySessionToProgress, normalizeProfile, normalizeExercise,
  normalizeProgress, normalizeSettings, PROGRESS_HISTORY_LIMIT,
} from '../src/data/schema.js';
import {
  computeMetrics, grossWpm, netWpm, accuracy, formatDuration, MIN_ELAPSED_MS,
} from '../src/core/metrics.js';

/* --- Kennzahlen ------------------------------------------------------ */

test('Brutto-WPM rechnet mit fuenf Anschlaegen je Wort', () => {
  // 300 Zeichen in einer Minute = 60 Woerter.
  assert.equal(grossWpm(300, 60000), 60);
  assert.equal(grossWpm(0, 60000), 0);
  assert.equal(grossWpm(300, 0), 0);
});

test('sehr kurze Zeitspannen ergeben keine Geschwindigkeit', () => {
  // Ohne diese Sperre zeigt die Anzeige in den ersten Millisekunden
  // vierstellige Werte, die rechnerisch stimmen, aber nichts aussagen.
  assert.equal(grossWpm(30, 20), 0);
  assert.equal(netWpm(30, 0, 20), 0);
  assert.ok(grossWpm(30, MIN_ELAPSED_MS) > 0);
});

test('Netto-WPM zieht offene Fehler ab und wird nie negativ', () => {
  assert.equal(netWpm(300, 0, 60000), 60);
  assert.equal(netWpm(300, 10, 60000), 50);
  assert.equal(netWpm(50, 100, 60000), 0);
});

test('Accuracy bleibt zwischen 0 und 1', () => {
  assert.equal(accuracy(9, 10), 0.9);
  assert.equal(accuracy(0, 0), 1, 'ohne Anschlaege gibt es keinen Fehler');
});

test('computeMetrics rundet und berechnet den Fortschritt', () => {
  const metrics = computeMetrics({
    typedChars: 150, totalChars: 300, correctKeystrokes: 145, totalKeystrokes: 150,
    uncorrectedErrors: 2, correctedErrors: 3, elapsedMs: 30000,
  });

  assert.equal(metrics.wpm, 60);
  assert.equal(metrics.progress, 0.5);
  assert.equal(metrics.errors, 5);
  assert.equal(metrics.accuracy, 0.9667);
  assert.ok(metrics.netWpm < metrics.wpm);
});

test('formatDuration liefert m:ss', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65000), '1:05');
  assert.equal(formatDuration(600000), '10:00');
});

/* --- Fabriken -------------------------------------------------------- */

test('createProfile setzt Pflichtfelder und Voreinstellungen', () => {
  const profile = createProfile({ name: '  Anna  ' });

  assert.equal(profile.name, 'Anna');
  assert.equal(profile.modelVersion, MODEL_VERSION);
  assert.ok(profile.id.startsWith('prf_'));
  assert.equal(profile.preferences.allowBackspace, true);
  assert.equal(profile.preferences.blockOnError, false);
});

test('createSettings begrenzt Zahlenwerte und faellt auf Vorgaben zurueck', () => {
  const settings = createSettings({ theme: 'lila', fontSize: 'riesig', exerciseMaxChars: 99999 });

  assert.equal(settings.theme, 'system');
  assert.equal(settings.fontSize, 'm');
  assert.equal(settings.exerciseMaxChars, 1200);
  assert.equal(createSettings({ exerciseMaxChars: 'abc' }).exerciseMaxChars, 320);
  assert.equal(createSettings({ allowBackspace: false }).allowBackspace, false);
});

test('normalizeSettings vertraegt jede Eingabe', () => {
  assert.equal(normalizeSettings(null).theme, 'system');
  assert.equal(normalizeSettings('kaputt').fontSize, 'm');
});

test('normalizeExercise verwirft Uebungen ohne Text', () => {
  assert.equal(normalizeExercise({ text: '' }, 'p'), null);
  assert.equal(normalizeExercise({ text: '   ' }, 'p'), null);
  assert.equal(normalizeExercise(null, 'p'), null);
  assert.ok(normalizeExercise({ text: 'Hallo' }, 'p').profileId === 'p');
});

test('normalizeProfile ergaenzt fehlende Angaben', () => {
  const profile = normalizeProfile({ id: 'prf_alt' });

  assert.equal(profile.id, 'prf_alt');
  assert.equal(profile.name, 'Importiertes Profil');
  assert.ok(profile.createdAt);
});

test('normalizeProgress braucht Profil und Uebung', () => {
  assert.equal(normalizeProgress({ profileId: 'p' }, 'p'), null);
  const entry = normalizeProgress({ profileId: 'p', exerciseId: 'e', attempts: 4 }, 'p');
  assert.equal(entry.id, 'p::e');
  assert.equal(entry.attempts, 4);
});

/* --- Fortschritt ----------------------------------------------------- */

test('applySessionToProgress fuehrt Bestwerte nur bei vollstaendigen Laeufen', () => {
  const session = (wpm, completed) => createSession({
    profileId: 'p', exerciseId: 'e',
    completed,
    metrics: { wpm, netWpm: wpm - 2, accuracy: 0.95 },
    durationMs: 30000,
  });

  let progress = applySessionToProgress(null, session(40, true));
  assert.equal(progress.attempts, 1);
  assert.equal(progress.completedAttempts, 1);
  assert.equal(progress.bestNetWpm, 38);

  progress = applySessionToProgress(progress, session(90, false));
  assert.equal(progress.attempts, 2);
  assert.equal(progress.completedAttempts, 1);
  assert.equal(progress.bestNetWpm, 38, 'ein Abbruch setzt keinen Rekord');
  assert.equal(progress.lastNetWpm, 88);

  progress = applySessionToProgress(progress, session(50, true));
  assert.equal(progress.bestNetWpm, 48);
  assert.equal(progress.totalTimeMs, 90000);
  assert.equal(progress.history.length, 3);
});

test('die Verlaufsliste bleibt gedeckelt', () => {
  let progress = createProgress({ profileId: 'p', exerciseId: 'e' });
  for (let i = 0; i < PROGRESS_HISTORY_LIMIT + 20; i += 1) {
    progress = applySessionToProgress(progress, createSession({
      profileId: 'p', exerciseId: 'e', completed: true,
      metrics: { wpm: i, netWpm: i, accuracy: 1 },
    }));
  }

  assert.equal(progress.history.length, PROGRESS_HISTORY_LIMIT);
  assert.equal(progress.attempts, PROGRESS_HISTORY_LIMIT + 20);
});

test('createSession haelt die Fehlerbeispiele klein', () => {
  const samples = Array.from({ length: 200 }, (_, i) => ({ index: i, expected: 'a', typed: 'b' }));
  const session = createSession({ profileId: 'p', exerciseId: 'e', errorSamples: samples });

  assert.equal(session.errorSamples.length, 50);
});

test('createExercise fuellt fehlende Kennzahlen auf', () => {
  const exercise = createExercise({ text: 'Hallo' });

  assert.deepEqual(exercise.stats.specialChars, []);
  assert.equal(exercise.stats.chars, 0, 'Kennzahlen liefert der Generator, nicht die Fabrik');
  assert.equal(exercise.order, 0);
});
