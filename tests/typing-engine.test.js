import test from 'node:test';
import assert from 'node:assert/strict';

import { TypingEngine } from '../src/core/typing-engine.js';

/** Engine mit steuerbarer Uhr: jeder Anschlag ist 100 ms nach dem vorigen. */
function makeEngine(text, options = {}) {
  let clock = 1000;
  const engine = new TypingEngine(text, { now: () => clock, ...options });
  return {
    engine,
    type(input) {
      for (const char of Array.from(input)) {
        engine.insertChar(char, clock);
        clock += 100;
      }
      return engine;
    },
    backspace() {
      engine.backspace(clock);
      clock += 100;
      return engine;
    },
    advance(ms) { clock += ms; },
  };
}

test('zaehlt korrekte Anschlaege und erreicht das Ende', () => {
  const { engine, type } = makeEngine('Hallo');
  type('Hallo');

  assert.equal(engine.cursor, 5);
  assert.equal(engine.isFinished, true);
  assert.equal(engine.getMetrics().accuracy, 1);
  assert.equal(engine.getMetrics().errors, 0);
  assert.deepEqual(engine.getCharStatuses(), ['correct', 'correct', 'correct', 'correct', 'correct']);
});

test('markiert falsche Zeichen und laesst den Cursor weiterlaufen', () => {
  const { engine, type } = makeEngine('Hallo');
  type('Hxllo');

  assert.equal(engine.cursor, 5);
  assert.equal(engine.getCharStatuses()[1], 'incorrect');
  assert.equal(engine.uncorrectedErrors, 1);
  assert.equal(engine.getMetrics().errors, 1);
  assert.equal(engine.getMetrics().accuracy, 0.8);
});

test('Backspace nimmt zurueck, der Fehler bleibt in der Genauigkeit', () => {
  const { engine, type, backspace } = makeEngine('Hallo');
  type('Hx');
  backspace();
  type('allo');

  assert.equal(engine.isFinished, true);
  assert.equal(engine.uncorrectedErrors, 0, 'nach der Korrektur steht kein Fehler mehr');
  assert.equal(engine.correctedErrors, 1);
  assert.equal(engine.getCharStatuses()[1], 'corrected');
  // 6 Anschlaege, davon 5 richtig -- der Backspace selbst zaehlt nicht mit.
  assert.equal(engine.getMetrics().totalKeystrokes, 6);
  assert.equal(engine.getMetrics().accuracy, round(5 / 6));
});

test('Netto-WPM zieht nur stehen gebliebene Fehler ab', () => {
  const clean = makeEngine('abcde');
  clean.type('abcde');
  const cleanMetrics = clean.engine.getMetrics();

  const dirty = makeEngine('abcde');
  dirty.type('abcdX');
  const dirtyMetrics = dirty.engine.getMetrics();

  assert.equal(cleanMetrics.wpm, dirtyMetrics.wpm, 'gleiche Zeichenzahl, gleiche Zeit, gleiche Brutto-WPM');
  assert.ok(dirtyMetrics.netWpm < cleanMetrics.netWpm, 'der offene Fehler senkt die Netto-WPM');
  assert.equal(cleanMetrics.netWpm, cleanMetrics.wpm);
});

test('blockOnError haelt den Cursor an, protokolliert den Fehler aber', () => {
  const { engine, type } = makeEngine('ab', { blockOnError: true });
  type('x');

  assert.equal(engine.cursor, 0, 'der Cursor bleibt stehen');
  assert.equal(engine.getMetrics().totalKeystrokes, 1);
  assert.equal(engine.getMetrics().errors, 1);

  type('ab');
  assert.equal(engine.isFinished, true);
  assert.equal(engine.uncorrectedErrors, 0);
});

test('Backspace laesst sich abschalten', () => {
  const { engine, type, backspace } = makeEngine('abc', { allowBackspace: false });
  type('ax');
  const handled = backspace();

  assert.equal(handled.cursor, 2);
  assert.equal(engine.backspaces, 0);
});

test('Eingaben nach dem Ende werden verworfen', () => {
  const { engine, type } = makeEngine('ab');
  type('abcd');

  assert.equal(engine.cursor, 2);
  assert.equal(engine.getMetrics().totalKeystrokes, 2);
});

test('Wortstatus kennzeichnet aktives und fehlerhaftes Wort', () => {
  const { engine, type } = makeEngine('der Hund bellt');
  type('der Hxnd ');

  const words = engine.getWordStatuses();
  assert.equal(words.length, 3);
  assert.equal(words[0].status, 'correct');
  assert.equal(words[1].status, 'incorrect');
  assert.equal(words[2].status, 'pending');
});

test('Umlaute und Eszett gelten als einzelne Zeichen', () => {
  const { engine, type } = makeEngine('Straße für Öl');
  type('Straße für Öl');

  assert.equal(engine.isFinished, true);
  assert.equal(engine.getMetrics().accuracy, 1);
  assert.equal(engine.length, 13);
});

test('insert() verarbeitet mehrere Zeichen am Stueck (tote Tasten)', () => {
  const engine = new TypingEngine('café', { now: () => 0 });
  engine.insert('caf', 0);
  engine.insert('é', 10); // Ergebnis von ´ + e

  assert.equal(engine.isFinished, true);
  assert.equal(engine.getMetrics().accuracy, 1);
});

test('reset() stellt den Ausgangszustand her', () => {
  const { engine, type } = makeEngine('abc');
  type('ab');
  engine.reset();

  assert.equal(engine.cursor, 0);
  assert.equal(engine.startedAt, null);
  assert.equal(engine.keystrokes.length, 0);
  assert.deepEqual(engine.getCharStatuses(), ['pending', 'pending', 'pending']);
});

test('getResult liefert Protokoll und Abschlussmerkmal', () => {
  const { engine, type } = makeEngine('ab');
  type('ab');
  const result = engine.getResult();

  assert.equal(result.completed, true);
  assert.equal(result.keystrokes.length, 2);
  assert.equal(result.keystrokes[1].prevExpected, 'a');
  assert.ok(result.startedAt !== null && result.endedAt !== null);
});

test('vorzeitiges Beenden friert die Kennzahlen ein', () => {
  const { engine, type, advance } = makeEngine('abcdef');
  type('abc');
  engine.finish(2000);
  const before = engine.getMetrics().elapsedMs;
  advance(60000);

  assert.equal(engine.getMetrics().elapsedMs, before);
  assert.equal(engine.getResult().completed, false);
  assert.equal(engine.getMetrics().progress, 0.5);
});

function round(value) {
  return Math.round(value * 10000) / 10000;
}
