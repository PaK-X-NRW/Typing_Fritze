import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateExercises, describeDocument, GENERATOR_MODES,
  chunkOptionsFor, exercisesFromTexts,
} from '../src/content/generator.js';
import { parseMarkdown } from '../src/content/markdown.js';
import { EXERCISE_KINDS } from '../src/data/schema.js';

const SAMPLE = parseMarkdown([
  '# Der Wald im Herbst',
  '',
  'Im Herbst faerben sich die Blaetter der Baeume. Der Wald wird bunt und still.',
  'Viele Tiere sammeln Vorraete fuer den Winter, zum Beispiel Eichhoernchen und Maeuse.',
  '',
  '- Buchen und Eichen verlieren ihr Laub.',
  '- Nadelbaeume bleiben gruen; sie werfen nur einzelne Nadeln ab.',
  '',
  'Wer frueh aufsteht, hoert die Voegel: Amseln, Meisen & Spechte. Adresse: wald@beispiel.de',
].join('\n'));

test('Volltextmodus haelt die Zeichengrenze ein und behaelt den Originaltext', () => {
  const { exercises } = generateExercises(SAMPLE, EXERCISE_KINDS.FULLTEXT, { maxChars: 120 });

  assert.ok(exercises.length > 1);
  for (const exercise of exercises) {
    assert.ok(exercise.text.length <= 120, `zu lang: ${exercise.text.length}`);
    assert.equal(exercise.text.includes('\n'), false, 'Uebungstexte sind immer einzeilig');
    assert.equal(exercise.kind, EXERCISE_KINDS.FULLTEXT);
    assert.ok(exercise.stats.chars > 0);
  }
});

test('Kurzabschnitte sind kuerzer als Volltext-Abschnitte', () => {
  const long = generateExercises(SAMPLE, EXERCISE_KINDS.FULLTEXT, { maxChars: 300 });
  const short = generateExercises(SAMPLE, EXERCISE_KINDS.SNIPPET, { snippetMaxChars: 80 });

  assert.ok(short.exercises.length > long.exercises.length);
  for (const exercise of short.exercises) assert.ok(exercise.text.length <= 80);
});

test('Wortdrill nutzt haeufige Woerter des Texts und wiederholt sie', () => {
  const { exercises } = generateExercises(SAMPLE, EXERCISE_KINDS.WORDS, {
    minWordLength: 4, wordsPerExercise: 6, wordRepetitions: 2,
  });

  assert.ok(exercises.length >= 1);
  const first = exercises[0];
  const words = first.text.split(' ');
  assert.equal(words.length, 12, '6 Woerter, zweimal wiederholt');
  assert.deepEqual(words.slice(0, 6), words.slice(6));
  // Alle Woerter stammen aus der Quelle.
  const sourceText = SAMPLE.blocks.map((block) => block.text).join(' ').toLowerCase();
  for (const word of new Set(words)) {
    assert.ok(sourceText.includes(word.toLowerCase()), `"${word}" kommt nicht in der Quelle vor`);
  }
});

test('Zeichendrill nennt die Zielzeichen im Titel', () => {
  const { exercises } = generateExercises(SAMPLE, EXERCISE_KINDS.CHARS, { charFocusCount: 6, charsPerExercise: 3 });

  assert.equal(exercises.length, 2);
  for (const exercise of exercises) {
    assert.match(exercise.title, /^Zeichendrill \d+: /);
    assert.ok(exercise.text.length > 0);
  }
});

test('Sonderzeichenmodus zieht Stellen mit Sonderzeichen heraus', () => {
  const { exercises } = generateExercises(SAMPLE, EXERCISE_KINDS.SPECIAL, {});

  assert.ok(exercises.length >= 2);
  assert.equal(exercises[0].title, 'Sonderzeichen im Text');
  const overview = exercises[0].text;
  assert.ok(overview.includes('@'), 'das @ aus der Adresse fehlt');
  assert.ok(overview.includes('&'));
});

test('warnt, wenn ein Modus nichts hergibt', () => {
  const plain = parseMarkdown('nur woerter ohne zeichen dahinter');
  const { exercises, warnings } = generateExercises(plain, EXERCISE_KINDS.SPECIAL, {});

  assert.equal(exercises.length, 0);
  assert.ok(warnings.some((warning) => warning.includes('Sonderzeichen')));
});

test('leere Quelle liefert Uebungen ohne Absturz', () => {
  for (const mode of GENERATOR_MODES) {
    const { exercises, warnings } = generateExercises({ blocks: [] }, mode.id, {});
    assert.equal(exercises.length, 0);
    assert.ok(warnings.length > 0);
  }
});

test('die Erzeugung ist deterministisch', () => {
  const first = generateExercises(SAMPLE, EXERCISE_KINDS.WORDS, {});
  const second = generateExercises(SAMPLE, EXERCISE_KINDS.WORDS, {});
  assert.deepEqual(first.exercises, second.exercises);
});

test('die Obergrenze fuer die Anzahl greift', () => {
  const many = parseMarkdown(Array.from({ length: 60 }, (_, i) => `Das ist Satz Nummer ${i}.`).join(' '));
  const { exercises, warnings } = generateExercises(many, EXERCISE_KINDS.SNIPPET, {
    snippetMaxChars: 30, maxExercises: 10,
  });

  assert.equal(exercises.length, 10);
  assert.ok(warnings.some((warning) => warning.includes('gespeichert werden die ersten 10')));
});

test('reicht den Satzende-Modus an den Zuschnitt durch', () => {
  const hart = generateExercises(SAMPLE, EXERCISE_KINDS.SNIPPET, { snippetMaxChars: 70 });
  const weich = generateExercises(SAMPLE, EXERCISE_KINDS.SNIPPET, {
    snippetMaxChars: 70, boundary: 'sentence',
  });

  for (const exercise of hart.exercises) assert.ok(exercise.text.length <= 70);
  // Nur der letzte Abschnitt darf anders enden -- die Quelle endet ohne Punkt.
  for (const exercise of weich.exercises.slice(0, -1)) {
    assert.match(exercise.text, /[.!?]$/, `endet nicht am Satz: "${exercise.text}"`);
  }
  assert.ok(weich.exercises.length < hart.exercises.length);
});

test('chunkOptionsFor waehlt die Grenze passend zum Modus', () => {
  const options = { maxChars: 300, snippetMaxChars: 90, boundary: 'sentence' };

  assert.deepEqual(chunkOptionsFor(EXERCISE_KINDS.FULLTEXT, options),
    { maxChars: 300, boundary: 'sentence', breakAtBlocks: false });
  assert.deepEqual(chunkOptionsFor(EXERCISE_KINDS.SNIPPET, options),
    { maxChars: 90, boundary: 'sentence', breakAtBlocks: false });
  // Fehlende Angaben werden aus den Vorgaben ergaenzt.
  assert.equal(chunkOptionsFor(EXERCISE_KINDS.FULLTEXT, {}).maxChars, 320);
  assert.equal(chunkOptionsFor(EXERCISE_KINDS.FULLTEXT, {}).boundary, 'word');
});

test('exercisesFromTexts baut Uebungen aus von Hand gesetzten Abschnitten', () => {
  const drafts = exercisesFromTexts(
    ['Der Wald ist still.', '  Im Herbst faerben sich die Blaetter.  ', '   '],
    EXERCISE_KINDS.FULLTEXT,
  );

  assert.equal(drafts.length, 2, 'leere Abschnitte fallen weg');
  assert.deepEqual(drafts.map((draft) => draft.title), ['Teil 1', 'Teil 2']);
  assert.equal(drafts[1].text, 'Im Herbst faerben sich die Blaetter.', 'Text wird normalisiert');
  assert.equal(drafts[0].kind, EXERCISE_KINDS.FULLTEXT);
  assert.ok(drafts[0].stats.chars > 0, 'Kennzahlen werden mitgeliefert');
  assert.deepEqual(drafts.map((draft) => draft.order), [0, 1]);
});

test('exercisesFromTexts achtet auf die Obergrenze', () => {
  const many = Array.from({ length: 50 }, (_, i) => `Abschnitt Nummer ${i}.`);
  assert.equal(exercisesFromTexts(many, EXERCISE_KINDS.SNIPPET, 10).length, 10);
});

test('describeDocument liefert Kennzahlen der Quelle', () => {
  const stats = describeDocument(SAMPLE);

  assert.ok(stats.chars > 100);
  assert.ok(stats.words > 20);
  assert.ok(stats.sentences >= 4);
  assert.ok(stats.specialChars.includes('@'));
  assert.deepEqual(stats.unsupportedChars, []);
});
