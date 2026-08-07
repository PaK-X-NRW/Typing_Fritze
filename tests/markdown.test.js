import test from 'node:test';
import assert from 'node:assert/strict';

import { parseMarkdown, cleanInline, documentToText } from '../src/content/markdown.js';

test('erkennt Ueberschriften, Absaetze und Listen', () => {
  const { title, blocks } = parseMarkdown([
    '# Mein Titel',
    '',
    'Ein Absatz, der',
    'ueber zwei Zeilen geht.',
    '',
    '- Erster Punkt',
    '* Zweiter Punkt',
    '1. Dritter Punkt',
  ].join('\n'));

  assert.equal(title, 'Mein Titel');
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, text: 'Mein Titel', blankBefore: true },
    { type: 'paragraph', text: 'Ein Absatz, der ueber zwei Zeilen geht.', blankBefore: true },
    { type: 'listItem', text: 'Erster Punkt', blankBefore: true },
    { type: 'listItem', text: 'Zweiter Punkt', blankBefore: false },
    { type: 'listItem', text: 'Dritter Punkt', blankBefore: false },
  ]);
});

test('haelt fest, vor welchem Block eine Leerzeile stand', () => {
  const { blocks } = parseMarkdown([
    'Absatz eins.',
    '',
    'Absatz zwei.',
    '- Punkt direkt danach',
    '- Noch ein Punkt',
    '',
    '- Punkt nach Leerzeile',
  ].join('\n'));

  assert.deepEqual(
    blocks.map((block) => [block.type, block.blankBefore]),
    [
      ['paragraph', true],   // Textanfang zaehlt als Trennung
      ['paragraph', true],   // Leerzeile davor
      ['listItem', false],   // schliesst direkt an den Absatz an
      ['listItem', false],   // Listenpunkte derselben Liste
      ['listItem', true],    // durch eine Leerzeile abgesetzt
    ],
  );
});

test('entfernt Inline-Auszeichnungen', () => {
  assert.equal(cleanInline('**fett** und *kursiv* und `Code`'), 'fett und kursiv und Code');
  assert.equal(cleanInline('Siehe [die Doku](https://example.org).'), 'Siehe die Doku.');
  assert.equal(cleanInline('![Bild](a.png) danach'), 'danach');
  assert.equal(cleanInline('~~weg~~ da'), 'weg da');
  assert.equal(cleanInline('<em>HTML</em> raus'), 'HTML raus');
  assert.equal(cleanInline('Ein \\*Stern\\*'), 'Ein *Stern*');
});

test('laesst snake_case unangetastet', () => {
  assert.equal(cleanInline('die Variable user_name_id bleibt'), 'die Variable user_name_id bleibt');
  assert.equal(cleanInline('_betont_ am Wortanfang'), 'betont am Wortanfang');
});

test('ueberspringt Codebloecke standardmaessig', () => {
  const source = ['Text davor.', '', '```js', 'const x = **kein Markdown**;', '```', '', 'Text danach.'].join('\n');

  const without = parseMarkdown(source);
  assert.deepEqual(without.blocks.map((block) => block.type), ['paragraph', 'paragraph']);

  const withCode = parseMarkdown(source, { includeCode: true });
  assert.deepEqual(withCode.blocks.map((block) => block.type), ['paragraph', 'code', 'paragraph']);
  assert.equal(withCode.blocks[1].text, 'const x = **kein Markdown**;');
});

test('liest den Titel aus dem Frontmatter', () => {
  const { title, frontMatter, blocks } = parseMarkdown('---\ntitle: "Aus dem Kopf"\nautor: Jemand\n---\n\n# Andere Ueberschrift\n');

  assert.equal(title, 'Aus dem Kopf');
  assert.equal(frontMatter.autor, 'Jemand');
  assert.equal(blocks[0].text, 'Andere Ueberschrift');
});

test('faellt beim Titel auf den Dateinamen zurueck', () => {
  const { title } = parseMarkdown('Nur ein Absatz.', { fileName: 'notizen.md' });
  assert.equal(title, 'notizen');
});

test('verarbeitet Zitate, Trennlinien und Tabellen', () => {
  const { blocks } = parseMarkdown([
    '> Ein Zitat',
    '',
    '---',
    '',
    '| Spalte A | Spalte B |',
    '| --- | --- |',
    '| eins | zwei |',
  ].join('\n'));

  assert.deepEqual(blocks, [
    { type: 'quote', text: 'Ein Zitat', blankBefore: true },
    { type: 'paragraph', text: 'Spalte A Spalte B', blankBefore: true },
    { type: 'paragraph', text: 'eins zwei', blankBefore: false },
  ]);
});

test('kommt mit CRLF und leerem Inhalt zurecht', () => {
  const { blocks } = parseMarkdown('# Titel\r\n\r\nAbsatz.\r\n');
  assert.equal(blocks.length, 2);

  const empty = parseMarkdown('');
  assert.deepEqual(empty.blocks, []);
  assert.equal(empty.title, 'Ohne Titel');
});

test('documentToText fuegt die Bloecke zusammen', () => {
  const document = parseMarkdown('# Titel\n\nAbsatz eins.\n\n- Punkt');
  assert.equal(documentToText(document), 'Titel Absatz eins. Punkt');
  assert.equal(documentToText(document, { includeHeadings: false }), 'Absatz eins. Punkt');
});
