/**
 * Schwaechenanalyse: verdichtet Anschlagsprotokolle zu Fehlerquoten nach
 * Taste, Hand, Finger, Reihe, Bigramm und Sonderzeichen.
 *
 * Bewusst rein additiv und ohne Bewertungslogik -- adaptive Wiederholung ist
 * ausdruecklich kein MVP-Ziel. Die Auswertung sagt nur, wo es haekelt.
 */

import { describeChar, isSpecialChar } from './keyboard-de.js';

export const WEAKNESS_DIMENSIONS = ['keys', 'hands', 'fingers', 'rows', 'bigrams', 'specials'];

/** @returns {{keys:object, hands:object, fingers:object, rows:object, bigrams:object, specials:object, totals:{attempts:number, errors:number}}} */
export function createEmptyWeakness() {
  return {
    keys: {},
    hands: {},
    fingers: {},
    rows: {},
    bigrams: {},
    specials: {},
    totals: { attempts: 0, errors: 0 },
  };
}

function bucket(container, key) {
  if (!key && key !== '0') return null;
  if (!container[key]) container[key] = { attempts: 0, errors: 0 };
  return container[key];
}

function record(container, key, isError, typed) {
  const entry = bucket(container, key);
  if (!entry) return;
  entry.attempts += 1;
  if (isError) {
    entry.errors += 1;
    if (typed != null) {
      if (!entry.confusions) entry.confusions = {};
      entry.confusions[typed] = (entry.confusions[typed] || 0) + 1;
    }
  }
}

/**
 * Wertet das Anschlagsprotokoll einer Sitzung aus.
 * @param {Array<{type:string, expected:string, typed:(string|null), correct:(boolean|null), prevExpected:(string|null)}>} keystrokes
 */
export function analyzeKeystrokes(keystrokes) {
  const result = createEmptyWeakness();
  if (!Array.isArray(keystrokes)) return result;

  for (const stroke of keystrokes) {
    if (!stroke || stroke.type !== 'char') continue;
    const expected = stroke.expected;
    if (expected == null) continue;

    const isError = stroke.correct === false;
    const info = describeChar(expected);

    result.totals.attempts += 1;
    if (isError) result.totals.errors += 1;

    record(result.keys, expected, isError, isError ? stroke.typed : null);
    if (info.hand) record(result.hands, info.hand, isError, null);
    if (info.finger) record(result.fingers, info.finger, isError, null);
    if (info.row) record(result.rows, info.row, isError, null);
    if (isSpecialChar(expected)) record(result.specials, expected, isError, isError ? stroke.typed : null);

    const prev = stroke.prevExpected;
    if (prev && prev !== ' ' && expected !== ' ') {
      record(result.bigrams, `${prev}${expected}`, isError, null);
    }
  }
  return result;
}

/** Addiert zwei Auswertungen zu einer neuen -- die Eingaben bleiben unveraendert. */
export function mergeWeakness(base, delta) {
  const target = normalizeWeakness(base);
  const source = normalizeWeakness(delta);

  for (const dimension of WEAKNESS_DIMENSIONS) {
    for (const [key, entry] of Object.entries(source[dimension])) {
      const existing = bucket(target[dimension], key);
      existing.attempts += entry.attempts || 0;
      existing.errors += entry.errors || 0;
      if (entry.confusions) {
        existing.confusions = existing.confusions || {};
        for (const [typed, count] of Object.entries(entry.confusions)) {
          existing.confusions[typed] = (existing.confusions[typed] || 0) + count;
        }
      }
    }
  }
  target.totals.attempts += source.totals.attempts || 0;
  target.totals.errors += source.totals.errors || 0;
  return target;
}

/**
 * Repariert unvollstaendige oder aeltere Datensaetze, damit die Auswertung nie
 * an einem fehlenden Feld scheitert.
 * @param {object} [input]
 */
export function normalizeWeakness(input) {
  const result = createEmptyWeakness();
  if (!input || typeof input !== 'object') return result;
  for (const dimension of WEAKNESS_DIMENSIONS) {
    const source = input[dimension];
    if (!source || typeof source !== 'object') continue;
    for (const [key, entry] of Object.entries(source)) {
      if (!entry || typeof entry !== 'object') continue;
      result[dimension][key] = {
        attempts: Number(entry.attempts) || 0,
        errors: Number(entry.errors) || 0,
        ...(entry.confusions ? { confusions: { ...entry.confusions } } : {}),
      };
    }
  }
  if (input.totals && typeof input.totals === 'object') {
    result.totals.attempts = Number(input.totals.attempts) || 0;
    result.totals.errors = Number(input.totals.errors) || 0;
  }
  return result;
}

/**
 * Die auffaelligsten Eintraege einer Dimension.
 * @param {object} weakness
 * @param {'keys'|'hands'|'fingers'|'rows'|'bigrams'|'specials'} dimension
 * @param {{minAttempts?:number, limit?:number}} [options]
 * @returns {{key:string, attempts:number, errors:number, errorRate:number, confusions:object}[]}
 */
export function topWeaknesses(weakness, dimension, options = {}) {
  const minAttempts = options.minAttempts ?? 5;
  const limit = options.limit ?? 10;
  const source = (weakness && weakness[dimension]) || {};

  return Object.entries(source)
    .map(([key, entry]) => ({
      key,
      attempts: entry.attempts || 0,
      errors: entry.errors || 0,
      errorRate: entry.attempts ? entry.errors / entry.attempts : 0,
      confusions: entry.confusions || {},
    }))
    .filter((entry) => entry.attempts >= minAttempts && entry.errors > 0)
    .sort((a, b) => b.errorRate - a.errorRate || b.errors - a.errors || a.key.localeCompare(b.key, 'de'))
    .slice(0, limit);
}

/** Haeufigster Fehlgriff fuer eine Taste, z. B. "n statt m". */
export function topConfusion(entry) {
  if (!entry || !entry.confusions) return null;
  const sorted = Object.entries(entry.confusions).sort((a, b) => b[1] - a[1]);
  if (!sorted.length) return null;
  return { typed: sorted[0][0], count: sorted[0][1] };
}
