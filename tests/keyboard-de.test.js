import test from 'node:test';
import assert from 'node:assert/strict';

import {
  describeChar, handOfChar, fingerOfChar, isSpecialChar,
  needsAltGr, analyzeText, SUPPORTED_CHARS,
} from '../src/core/keyboard-de.js';

test('Grundreihe liegt auf den erwarteten Fingern', () => {
  assert.equal(fingerOfChar('a'), 'l5');
  assert.equal(fingerOfChar('f'), 'l2');
  assert.equal(fingerOfChar('j'), 'r2');
  assert.equal(fingerOfChar('ö'), 'r5');
  assert.equal(handOfChar('g'), 'left');
  assert.equal(handOfChar('h'), 'right');
});

test('QWERTZ vertauscht y und z gegenueber QWERTY', () => {
  // Physische Taste "KeyY" traegt im deutschen Layout das z.
  assert.equal(describeChar('z').keyId ?? describeChar('z').keys[0].keyId, 'KeyY');
  assert.equal(describeChar('y').keys[0].keyId, 'KeyZ');
  assert.equal(handOfChar('z'), 'right');
  assert.equal(handOfChar('y'), 'left');
});

test('Grossbuchstaben brauchen Umschalt', () => {
  const info = describeChar('A');
  assert.equal(info.needsShift, true);
  assert.equal(info.needsAltGr, false);
  assert.equal(info.finger, 'l5');
});

test('AltGr-Zeichen werden erkannt', () => {
  assert.equal(needsAltGr('@'), true);
  assert.equal(needsAltGr('€'), true);
  assert.equal(needsAltGr('\\'), true);
  assert.equal(needsAltGr('{'), true);
  assert.equal(needsAltGr('a'), false);
  assert.equal(describeChar('@').finger, 'l5', '@ liegt auf AltGr+Q');
});

test('Umlaute und Eszett sind direkt erreichbar', () => {
  for (const char of ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü']) {
    assert.equal(describeChar(char).supported, true, `${char} sollte tippbar sein`);
  }
  assert.equal(describeChar('ß').needsShift, false);
  assert.equal(describeChar('Ä').needsShift, true);
});

test('Akzentzeichen laufen ueber die tote Taste', () => {
  const info = describeChar('é');
  assert.equal(info.supported, true);
  assert.equal(info.needsDeadKey, true);
  assert.equal(info.keys.length, 2);
  assert.equal(info.keys[0].char, '´');
  assert.equal(info.keys[1].char, 'e');
});

test('unbekannte Zeichen werden als nicht tippbar gemeldet', () => {
  const info = describeChar('☃');
  assert.equal(info.supported, false);
  assert.equal(info.hand, null);
});

test('Sonderzeichen zaehlen Umlaute nicht mit', () => {
  assert.equal(isSpecialChar(','), true);
  assert.equal(isSpecialChar('@'), true);
  assert.equal(isSpecialChar('-'), true);
  assert.equal(isSpecialChar('ä'), false);
  assert.equal(isSpecialChar('ß'), false);
  assert.equal(isSpecialChar('7'), false);
  assert.equal(isSpecialChar(' '), false);
});

test('Leertaste liegt auf dem Daumen', () => {
  assert.equal(fingerOfChar(' '), 't');
  assert.equal(describeChar(' ').row, 'space');
});

test('analyzeText fasst die Anforderungen eines Textes zusammen', () => {
  const analysis = analyzeText('Hallo, Welt! E-Mail: a@b.de ☃');

  assert.equal(analysis.length, 29);
  assert.ok(analysis.shiftCount >= 4, 'H, W, E, M sind Grossbuchstaben');
  assert.equal(analysis.altGrCount, 1, 'das @ braucht AltGr');
  assert.deepEqual(analysis.unsupportedChars, ['☃']);
  assert.ok(analysis.specialChars.includes('@'));
  assert.ok(analysis.specialChars.includes(':'));
  assert.ok(!analysis.specialChars.includes('a'));
});

test('alle Buchstaben des deutschen Alphabets sind abgebildet', () => {
  for (const char of 'abcdefghijklmnopqrstuvwxyzäöü') {
    assert.ok(SUPPORTED_CHARS.has(char), `${char} fehlt im Layout`);
    assert.ok(SUPPORTED_CHARS.has(char.toUpperCase()), `${char.toUpperCase()} fehlt im Layout`);
  }
  // Das Eszett hat auf dem T1-Layout keine eigene Grossform (SS statt ẞ).
  assert.ok(SUPPORTED_CHARS.has('ß'));
});
