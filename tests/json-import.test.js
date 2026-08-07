import test from 'node:test';
import assert from 'node:assert/strict';

import {
  jsonToDocument, parseJsonText, looksLikeAppExport, ImportError,
} from '../src/content/json-import.js';

test('liest das eigene Normalformat', () => {
  const document = jsonToDocument({
    title: 'Meine Sammlung',
    blocks: [
      { type: 'heading', level: 2, text: 'Kapitel' },
      { type: 'paragraph', text: 'Ein Absatz.' },
    ],
  });

  assert.equal(document.title, 'Meine Sammlung');
  assert.deepEqual(document.blocks, [
    { type: 'heading', text: 'Kapitel', level: 2 },
    { type: 'paragraph', text: 'Ein Absatz.' },
  ]);
});

test('liest ein einfaches Objekt mit Titel und Text', () => {
  const document = jsonToDocument({ title: 'Titel', text: 'Der   Text\nmit Umbruch.' });

  assert.equal(document.title, 'Titel');
  assert.deepEqual(document.blocks, [{ type: 'paragraph', text: 'Der Text mit Umbruch.' }]);
});

test('liest eine Liste von Zeichenketten', () => {
  const document = jsonToDocument(['Erster Satz.', 'Zweiter Satz.'], { fileName: 'texte.json' });

  assert.equal(document.blocks.length, 2);
  assert.equal(document.title, 'texte');
});

test('liest eine Liste von Objekten mit Titel und Text', () => {
  const document = jsonToDocument([
    { title: 'Eins', text: 'Inhalt eins.' },
    { name: 'Zwei', body: 'Inhalt zwei.' },
  ]);

  assert.deepEqual(document.blocks.map((block) => block.type),
    ['heading', 'paragraph', 'heading', 'paragraph']);
  assert.equal(document.title, 'Eins');
});

test('liest verschachtelte Sammlungen', () => {
  const document = jsonToDocument({
    title: 'Buch',
    sections: [
      { title: 'Kapitel 1', paragraphs: ['Erster Absatz.', 'Zweiter Absatz.'] },
      { title: 'Kapitel 2', paragraphs: ['Dritter Absatz.'] },
    ],
  });

  assert.equal(document.title, 'Buch');
  assert.equal(document.blocks.filter((block) => block.type === 'paragraph').length, 3);
});

test('liest ein Markdown-Feld als Markdown', () => {
  const document = jsonToDocument({ markdown: '# Ueberschrift\n\n**fett** hier.' });

  assert.equal(document.title, 'Ueberschrift');
  assert.deepEqual(document.blocks, [
    { type: 'heading', level: 1, text: 'Ueberschrift', blankBefore: true },
    { type: 'paragraph', text: 'fett hier.', blankBefore: true },
  ]);
});

test('sammelt Textfelder unbekannter Objekte und warnt', () => {
  const document = jsonToDocument([{ irgendwas: 'Ein brauchbarer Satz hier.' }]);

  assert.equal(document.blocks.length, 1);
  assert.ok(document.warnings.length > 0);
});

test('meldet einen Fehler, wenn kein Text gefunden wird', () => {
  assert.throws(() => jsonToDocument({ zahlen: [1, 2, 3] }), ImportError);
  assert.throws(() => jsonToDocument(42), ImportError);
});

test('meldet ungueltiges JSON verstaendlich', () => {
  assert.throws(() => parseJsonText('{ kaputt'), (error) => {
    assert.ok(error instanceof ImportError);
    assert.match(error.message, /kein gueltiges JSON/);
    return true;
  });
});

test('erkennt eine Sicherungsdatei der App', () => {
  assert.equal(looksLikeAppExport({ format: 'typing-fritze-export', profiles: [] }), true);
  assert.equal(looksLikeAppExport({ modelVersion: 1, profiles: [{ id: 'a' }] }), true);
  assert.equal(looksLikeAppExport({ title: 'Text', text: 'abc' }), false);
  assert.equal(looksLikeAppExport(['a', 'b']), false);
});
