import test from 'node:test';
import assert from 'node:assert/strict';

import {
  tokenize, createSegmentation, segments, segmentTexts,
  moveBoundary, splitSegment, mergeWithNext, isModified, describeSegmentation,
} from '../src/content/segments.js';
import { BOUNDARY } from '../src/core/text.js';

const TEXT = 'Der Wald ist still. Im Herbst faerben sich die Blaetter der Baeume. '
  + 'Viele Tiere sammeln Vorraete fuer den Winter. Wer frueh aufsteht, hoert die Voegel.';

/** Alle Abschnitte zusammen muessen immer den Ausgangstext ergeben. */
function assertLossless(state, expected = TEXT) {
  assert.equal(segmentTexts(state).join(' '), expected, 'Text hat sich veraendert');
}

/* --- Tokenisierung --------------------------------------------------- */

test('markiert echte Satzenden, nicht jeden Punkt', () => {
  const tokens = tokenize('Wir nehmen z.B. Wasser. Am 3. Januar kam Post. Ende.');
  const marked = tokens.filter((token) => token.endsSentence).map((token) => token.text);

  assert.deepEqual(marked, ['Wasser.', 'Post.', 'Ende.']);
  assert.equal(tokens.find((token) => token.text === 'z.B.').endsSentence, false);
  assert.equal(tokens.find((token) => token.text === '3.').endsSentence, false);
});

test('Ausrufe- und Fragezeichen gelten als Satzende', () => {
  const tokens = tokenize('Wirklich? Ja! Gut.');
  assert.deepEqual(tokens.map((token) => token.endsSentence), [true, true, true]);
});

test('leerer Text ergibt keine Token', () => {
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize('   '), []);
  assert.deepEqual(createSegmentation('').cuts, []);
});

/* --- Ausgangsaufteilung ---------------------------------------------- */

test('uebernimmt die Aufteilung des automatischen Zuschnitts', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  const list = segments(state);

  assert.ok(list.length > 1);
  assert.equal(state.cuts[0], 0);
  assertLossless(state);
  for (const segment of list) assert.ok(segment.chars > 0);
});

test('die Abschnitte sind lueckenlos und ueberschneidungsfrei', () => {
  const state = createSegmentation(TEXT, { maxChars: 60 });
  const list = segments(state);

  assert.equal(list[0].start, 0);
  assert.equal(list[list.length - 1].end, state.tokens.length);
  for (let i = 1; i < list.length; i += 1) {
    assert.equal(list[i].start, list[i - 1].end, 'Luecke oder Ueberschneidung');
  }
});

/* --- Grenzen verschieben --------------------------------------------- */

test('verschiebt eine Grenze wortweise nach hinten', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  const before = segments(state);
  const moved = moveBoundary(state, 0, 1, 'word');

  assert.ok(moved, 'der Schritt sollte moeglich sein');
  const after = segments(moved);
  assert.equal(after[0].words, before[0].words + 1);
  assert.equal(after[1].words, before[1].words - 1);
  assertLossless(moved);
});

test('verschiebt eine Grenze wortweise nach vorne', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  const before = segments(state);
  const moved = moveBoundary(state, 0, -1, 'word');

  const after = segments(moved);
  assert.equal(after[0].words, before[0].words - 1);
  assertLossless(moved);
});

/**
 * Zwei weit auseinanderliegende Grenzen, damit die Satzsprünge Luft haben:
 * ein Schnitt in der Mitte, der Rest ist ein grosser zweiter Abschnitt.
 */
function twoSegments() {
  return splitSegment(createSegmentation(TEXT, { maxChars: 400 }), 0);
}

test('springt vom Satzinneren zum naechsten Satzende', () => {
  // Eine Wortverschiebung setzt das Ende bewusst mitten in einen Satz.
  const state = moveBoundary(twoSegments(), 0, -1, 'word');
  assert.equal(segments(state)[0].endsAtSentence, false, 'Ausgangslage der Probe');

  const moved = moveBoundary(state, 0, 1, 'sentence');
  assert.ok(moved, 'der Sprung sollte moeglich sein');
  assert.equal(segments(moved)[0].endsAtSentence, true);
  assert.match(segments(moved)[0].text, /[.!?]$/);
  assertLossless(moved);
});

test('springt zum vorigen Satzende', () => {
  const state = twoSegments();
  const before = segments(state)[0];
  const moved = moveBoundary(state, 0, -1, 'sentence');

  assert.ok(moved);
  const after = segments(moved)[0];
  assert.equal(after.endsAtSentence, true);
  assert.ok(after.words < before.words, 'der Abschnitt wird kuerzer');
  assertLossless(moved);
});

test('kein Satzsprung, wenn er den Nachbarn verschlucken wuerde', () => {
  // Hier faellt das naechste Satzende mit der folgenden Grenze zusammen --
  // ein Sprung wuerde den Nachbarabschnitt leeren. Dafuer gibt es "Vereinen".
  const state = createSegmentation(TEXT, { maxChars: 50 });
  assert.equal(segments(state)[0].endsAtSentence, true);
  assert.equal(moveBoundary(state, 0, 1, 'sentence'), null);
});

test('die letzte Grenze ist unbeweglich -- sie ist das Textende', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  const last = segments(state).length - 1;

  assert.equal(moveBoundary(state, last, 1, 'word'), null);
  assert.equal(moveBoundary(state, last, -1, 'word'), null);
});

test('kein Abschnitt kann leer werden', () => {
  const state = createSegmentation('Eins zwei drei vier.', { maxChars: 20 });
  let current = state;

  // So weit nach vorne schieben, wie es geht.
  for (let i = 0; i < 20; i += 1) {
    const next = moveBoundary(current, 0, -1, 'word');
    if (!next) break;
    current = next;
  }
  for (const segment of segments(current)) {
    assert.ok(segment.words >= 1, 'ein Abschnitt wurde leer');
    assert.ok(segment.text.length > 0);
  }
  assertLossless(current, 'Eins zwei drei vier.');
});

test('eine Grenze laeuft nicht ueber ihre Nachbarn hinaus', () => {
  const state = createSegmentation(TEXT, { maxChars: 40 });
  let current = state;
  for (let i = 0; i < 50; i += 1) {
    const next = moveBoundary(current, 0, 1, 'word');
    if (!next) break;
    current = next;
  }
  const list = segments(current);
  assert.ok(list[1].words >= 1);
  assert.equal(list.length, segments(state).length, 'die Anzahl darf sich nicht aendern');
  assertLossless(current);
});

test('unmoegliche Schritte liefern null statt eines kaputten Zustands', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  assert.equal(moveBoundary(state, 99, 1, 'word'), null);
  assert.equal(moveBoundary(state, -1, 1, 'word'), null);
  assert.equal(moveBoundary(state, 0, 0, 'word'), null);
});

/* --- Teilen und Vereinen --------------------------------------------- */

test('teilt einen Abschnitt bevorzugt an einer Satzgrenze', () => {
  const state = createSegmentation(TEXT, { maxChars: 400 });
  assert.equal(segments(state).length, 1, 'Ausgangslage: ein einziger Abschnitt');

  const split = splitSegment(state, 0);
  const list = segments(split);

  assert.equal(list.length, 2);
  assert.equal(list[0].endsAtSentence, true);
  assertLossless(split);
});

test('teilt notfalls in der Wortmitte', () => {
  const state = createSegmentation('eins zwei drei vier fuenf sechs', { maxChars: 400 });
  const split = splitSegment(state, 0);
  const list = segments(split);

  assert.equal(list.length, 2);
  assert.equal(list[0].words, 3);
  assertLossless(split, 'eins zwei drei vier fuenf sechs');
});

test('ein Abschnitt aus einem Wort laesst sich nicht teilen', () => {
  const state = createSegmentation('einzelwort', { maxChars: 400 });
  assert.equal(splitSegment(state, 0), null);
});

test('vereint zwei Abschnitte', () => {
  const state = createSegmentation(TEXT, { maxChars: 60 });
  const before = segments(state);
  const merged = mergeWithNext(state, 0);
  const after = segments(merged);

  assert.equal(after.length, before.length - 1);
  assert.equal(after[0].words, before[0].words + before[1].words);
  assertLossless(merged);
});

test('der letzte Abschnitt hat keinen Nachfolger zum Vereinen', () => {
  const state = createSegmentation(TEXT, { maxChars: 60 });
  assert.equal(mergeWithNext(state, segments(state).length - 1), null);
});

test('Teilen und Vereinen heben sich auf', () => {
  const state = createSegmentation(TEXT, { maxChars: 400 });
  const roundTrip = mergeWithNext(splitSegment(state, 0), 0);
  assert.deepEqual(roundTrip.cuts, state.cuts);
});

/* --- Zustand und Anzeige --------------------------------------------- */

test('Operationen veraendern den Ausgangszustand nicht', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  const snapshot = state.cuts.slice();

  moveBoundary(state, 0, 1, 'word');
  splitSegment(state, 0);
  mergeWithNext(state, 0);

  assert.deepEqual(state.cuts, snapshot);
});

test('isModified erkennt Abweichungen von der Vorlage', () => {
  const reference = createSegmentation(TEXT, { maxChars: 70 });
  assert.equal(isModified(reference, reference), false);
  assert.equal(isModified(moveBoundary(reference, 0, 1, 'word'), reference), true);
  assert.equal(isModified(mergeWithNext(reference, 0), reference), true);
});

test('describeSegmentation fasst die Aufteilung zusammen', () => {
  const state = createSegmentation(TEXT, { maxChars: 70 });
  const summary = describeSegmentation(state);

  assert.equal(summary.count, segments(state).length);
  assert.ok(summary.shortest <= summary.average);
  assert.ok(summary.average <= summary.longest);
  assert.ok(summary.endingAtBoundary >= 1, 'mindestens der letzte Abschnitt endet an einer Grenze');
});

/* --- Blockstruktur ---------------------------------------------------- */

const BLOCKS = [
  { type: 'heading', level: 1, text: 'Der Wald im Herbst' },
  { type: 'paragraph', text: 'Im Herbst faerben sich die Blaetter. Der Wald wird bunt und still.' },
  { type: 'paragraph', text: 'Wer frueh aufsteht, hoert die Voegel.' },
  { type: 'heading', level: 2, text: 'Was sich veraendert' },
  { type: 'listItem', text: 'Buchen verlieren ihr Laub.' },
];
const BLOCK_TEXT = BLOCKS.map((block) => block.text).join(' ');

test('markiert Blockenden auch ohne Satzzeichen', () => {
  const tokens = tokenize(BLOCKS);

  // "Herbst" ist das letzte Wort der Ueberschrift -- Blockende, kein Satzende.
  const ueberschrift = tokens[3];
  assert.equal(ueberschrift.text, 'Herbst');
  assert.equal(ueberschrift.endsBlock, true);
  assert.equal(ueberschrift.endsSentence, false);

  // "still." beendet einen Satz und zugleich den Absatz.
  const absatzEnde = tokens.find((token) => token.text === 'still.');
  assert.equal(absatzEnde.endsSentence, true);
  assert.equal(absatzEnde.endsBlock, true);
});

test('eine Ueberschrift beginnt einen eigenen Abschnitt', () => {
  const state = createSegmentation(BLOCKS, { maxChars: 110 });
  const texte = segmentTexts(state);

  // Die zweite Ueberschrift darf nicht am vorigen Absatz kleben.
  assert.ok(
    !texte.some((text) => /Voegel\. Was sich veraendert/.test(text)),
    `Ueberschrift klebt am Vorgaenger: ${JSON.stringify(texte)}`,
  );
  assert.ok(texte.some((text) => text.startsWith('Was sich veraendert')));
  assert.equal(texte.join(' '), BLOCK_TEXT);
});

test('der Satzsprung erkennt auch Blockgrenzen', () => {
  // Ein Abschnitt, dessen Ende mitten im ersten Absatz liegt.
  let state = createSegmentation(BLOCKS, { maxChars: 400 });
  state = splitSegment(state, 0);
  // So weit zurueck, dass das Ende in der Ueberschrift liegt.
  const toHeading = moveBoundary(state, 0, -1, 'sentence');

  if (toHeading) {
    const first = segments(toHeading)[0];
    assert.ok(first.endsAtBoundary, 'der Sprung landet auf einer Grenze');
    assertLossless(toHeading, BLOCK_TEXT);
  }
});

test('Text und Blockliste ergeben dieselbe Tokenfolge', () => {
  const ausBloecken = tokenize(BLOCKS).map((token) => token.text);
  const ausText = tokenize(BLOCK_TEXT).map((token) => token.text);
  assert.deepEqual(ausBloecken, ausText);
});

test('arbeitet auch mit der Satzende-Aufteilung zusammen', () => {
  const state = createSegmentation(TEXT, { maxChars: 60, boundary: BOUNDARY.SENTENCE });
  for (const segment of segments(state)) {
    assert.equal(segment.endsAtSentence, true, `endet nicht am Satz: "${segment.text}"`);
  }
  assertLossless(state);
});
