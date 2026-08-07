import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeKeystrokes, mergeWeakness, normalizeWeakness,
  topWeaknesses, topConfusion, createEmptyWeakness,
} from '../src/core/weakness.js';
import { TypingEngine } from '../src/core/typing-engine.js';

/** Baut ein Anschlagsprotokoll aus kompakten Angaben. */
function strokes(...entries) {
  return entries.map(([expected, typed], index) => ({
    type: 'char',
    index,
    expected,
    typed,
    correct: expected === typed,
    prevExpected: index > 0 ? entries[index - 1][0] : null,
  }));
}

test('zaehlt Fehler je Taste inklusive Verwechslung', () => {
  const result = analyzeKeystrokes(strokes(['a', 'a'], ['s', 'a'], ['s', 'a'], ['s', 's']));

  assert.equal(result.keys.a.attempts, 1);
  assert.equal(result.keys.a.errors, 0);
  assert.equal(result.keys.s.attempts, 3);
  assert.equal(result.keys.s.errors, 2);
  assert.deepEqual(topConfusion(result.keys.s), { typed: 'a', count: 2 });
  assert.equal(result.totals.attempts, 4);
  assert.equal(result.totals.errors, 2);
});

test('ordnet Fehler Hand, Finger und Reihe zu', () => {
  const result = analyzeKeystrokes(strokes(['f', 'd'], ['j', 'j']));

  assert.equal(result.hands.left.errors, 1);
  assert.equal(result.hands.right.errors, 0);
  assert.equal(result.fingers.l2.errors, 1);
  assert.equal(result.rows.home.attempts, 2);
});

test('bildet Bigramme, aber nicht ueber Leerzeichen hinweg', () => {
  const result = analyzeKeystrokes(strokes(['c', 'c'], ['h', 'h'], [' ', ' '], ['d', 'd']));

  assert.ok(result.bigrams.ch);
  assert.equal(Object.keys(result.bigrams).length, 1, 'Leerzeichen erzeugen kein Bigramm');
});

test('erfasst Sonderzeichen getrennt, Umlaute nicht', () => {
  const result = analyzeKeystrokes(strokes(['@', 'a'], ['ä', 'a'], [',', ',']));

  assert.ok(result.specials['@']);
  assert.ok(result.specials[',']);
  assert.equal(result.specials['ä'], undefined);
});

test('Backspace-Eintraege fliessen nicht in die Auswertung', () => {
  const result = analyzeKeystrokes([
    { type: 'char', expected: 'a', typed: 'x', correct: false, prevExpected: null },
    { type: 'backspace', expected: 'a', typed: 'x', correct: null, prevExpected: null },
  ]);

  assert.equal(result.totals.attempts, 1);
});

test('mergeWeakness addiert und laesst die Eingaben unveraendert', () => {
  const a = analyzeKeystrokes(strokes(['a', 'x']));
  const b = analyzeKeystrokes(strokes(['a', 'x'], ['b', 'b']));
  const merged = mergeWeakness(a, b);

  assert.equal(merged.keys.a.attempts, 2);
  assert.equal(merged.keys.a.errors, 2);
  assert.equal(merged.keys.a.confusions.x, 2);
  assert.equal(merged.totals.attempts, 3);
  assert.equal(a.keys.a.attempts, 1, 'die Eingabe bleibt unberuehrt');
});

test('normalizeWeakness repariert unvollstaendige Datensaetze', () => {
  const repaired = normalizeWeakness({ keys: { a: { attempts: '5', errors: 2 } }, unsinn: 1 });

  assert.equal(repaired.keys.a.attempts, 5);
  assert.deepEqual(repaired.bigrams, {});
  assert.deepEqual(repaired.totals, { attempts: 0, errors: 0 });
  assert.deepEqual(normalizeWeakness(null), createEmptyWeakness());
  assert.deepEqual(normalizeWeakness('kaputt'), createEmptyWeakness());
});

test('topWeaknesses sortiert nach Fehlerquote und achtet auf die Mindestmenge', () => {
  const weakness = {
    keys: {
      a: { attempts: 100, errors: 5 },   // 5 %
      b: { attempts: 20, errors: 8 },    // 40 %
      c: { attempts: 2, errors: 2 },     // zu wenige Versuche
      d: { attempts: 50, errors: 0 },    // fehlerfrei
    },
  };
  const top = topWeaknesses(weakness, 'keys', { minAttempts: 10, limit: 5 });

  assert.deepEqual(top.map((entry) => entry.key), ['b', 'a']);
  assert.equal(top[0].errorRate, 0.4);
});

test('arbeitet mit dem Protokoll einer echten Sitzung zusammen', () => {
  const engine = new TypingEngine('Hallo Welt', { now: () => 0 });
  engine.insert('Hallo Wxlt', 0);
  const analysis = analyzeKeystrokes(engine.getResult().keystrokes);

  assert.equal(analysis.totals.attempts, 10);
  assert.equal(analysis.totals.errors, 1);
  assert.equal(analysis.keys.e.errors, 1);
  assert.deepEqual(topConfusion(analysis.keys.e), { typed: 'x', count: 1 });
});
