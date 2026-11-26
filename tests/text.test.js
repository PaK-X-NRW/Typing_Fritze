import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeTypography, collapseWhitespace, toExerciseText,
  splitSentences, splitWords, frequencies, chunkText, chunkBlocks,
  BOUNDARY, sentenceHardLimit, syncChunkSizes, ratioOf, CHUNK_SIZE_LIMITS,
} from '../src/core/text.js';

test('ersetzt typografische Zeichen durch tippbare', () => {
  assert.equal(normalizeTypography('„Hallo“ – sagte er…'), '"Hallo" - sagte er...');
  assert.equal(normalizeTypography("Er sagt ‚ja‘"), "Er sagt 'ja'");
});

test('behaelt Umlaute und Eszett', () => {
  assert.equal(normalizeTypography('Straße für Öl'), 'Straße für Öl');
});

test('fasst Whitespace zusammen', () => {
  assert.equal(collapseWhitespace('  a\n\n b\t c '), 'a b c');
  assert.equal(toExerciseText('Zeile eins\nZeile zwei'), 'Zeile eins Zeile zwei');
});

test('trennt Saetze an Satzzeichen', () => {
  assert.deepEqual(
    splitSentences('Das ist eins. Das ist zwei! Und drei?'),
    ['Das ist eins.', 'Das ist zwei!', 'Und drei?'],
  );
});

test('trennt nicht nach gaengigen Abkuerzungen', () => {
  assert.deepEqual(
    splitSentences('Wir nehmen z.B. Wasser. Dann geht es weiter.'),
    ['Wir nehmen z.B. Wasser.', 'Dann geht es weiter.'],
  );
  assert.equal(splitSentences('Vgl. Dr. Meier und Prof. Schmidt heute.').length, 1);
});

test('trennt nicht nach Anreden wie Mr. und Mrs.', () => {
  assert.deepEqual(
    splitSentences('Mr. und Mrs. Dursley waren stolz darauf. Sie hatten ein Geheimnis.'),
    ['Mr. und Mrs. Dursley waren stolz darauf.', 'Sie hatten ein Geheimnis.'],
  );
});

test('trennt nicht nach Initialen hinter einer Abkuerzung', () => {
  assert.equal(splitSentences('Der Brief ging an Mr. H. Potter im Ligusterweg.').length, 1);
  // Ohne vorangehende Abkuerzung bleibt der Punkt ein Satzende.
  assert.deepEqual(
    splitSentences('Der andere mit einem G. "Der von Harry ist besser."'),
    ['Der andere mit einem G.', '"Der von Harry ist besser."'],
  );
});

test('trennt nicht nach Ordnungszahlen', () => {
  assert.deepEqual(
    splitSentences('Am 3. Januar kam Post. Sie war wichtig.'),
    ['Am 3. Januar kam Post.', 'Sie war wichtig.'],
  );
});

test('fasst mehrfache Satzzeichen zusammen', () => {
  assert.deepEqual(splitSentences('Wirklich?! Ja. Klar ...'), ['Wirklich?!', 'Ja.', 'Klar ...']);
});

test('erkennt Woerter mit Umlaut, Bindestrich und Ziffern', () => {
  assert.deepEqual(
    splitWords('Der E-Mail-Verkehr in 2024 über Größen.'),
    ['Der', 'E-Mail-Verkehr', 'in', '2024', 'über', 'Größen'],
  );
});

test('zaehlt Haeufigkeiten absteigend', () => {
  assert.deepEqual(
    frequencies(['a', 'b', 'a', 'c', 'a', 'b']),
    [{ value: 'a', count: 3 }, { value: 'b', count: 2 }, { value: 'c', count: 1 }],
  );
});

test('schneidet Abschnitte an Satzgrenzen und haelt die Obergrenze ein', () => {
  const text = 'Satz eins ist kurz. Satz zwei ist ebenfalls kurz. Satz drei schliesst ab. '
    + 'Satz vier kommt dazu. Satz fuenf beendet den Text.';
  const chunks = chunkText(text, { maxChars: 60 });

  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 60, `Abschnitt zu lang: "${chunk}" (${chunk.length})`);
  }
  // Kein Inhalt geht verloren.
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), text.replace(/\s+/g, ' ').trim());
});

test('zerlegt auch einen ueberlangen Satz ohne Satzzeichen', () => {
  const text = Array.from({ length: 40 }, (_, i) => `wort${i}`).join(' ');
  const chunks = chunkText(text, { maxChars: 50 });

  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(chunk.length <= 50);
});

test('haengt einen kurzen Rest an den Vorgaenger, wenn er passt', () => {
  const chunks = chunkText('Ein erster Satz. Kurz.', { maxChars: 60 });
  assert.deepEqual(chunks, ['Ein erster Satz. Kurz.']);
});

test('gleicht einen kurzen Rest aus, wenn er nicht mehr hineinpasst', () => {
  // Der Text endet auf ein winziges Reststueck; ohne Ausgleich waere die
  // letzte Uebung nur "ist." lang.
  const text = `${'wort '.repeat(24)}und der Wald ist.`;
  const chunks = chunkText(text, { maxChars: 120 });

  assert.ok(chunks.length >= 2);
  const last = chunks[chunks.length - 1];
  assert.ok(last.length >= 40, `Rest zu kurz: "${last}"`);
  for (const chunk of chunks) assert.ok(chunk.length <= 120);
  assert.equal(chunks.join(' '), text.replace(/\s+/g, ' ').trim());
});

test('haelt Grenze und Inhalt ueber verschiedene Breiten hinweg ein', () => {
  const text = 'Im Herbst faerben sich die Blaetter der Baeume. Der Wald wird bunt und still. '
    + 'Viele Tiere sammeln Vorraete fuer den Winter, zum Beispiel Eichhoernchen und Maeuse. '
    + 'Wer frueh aufsteht, hoert die Voegel. Das ist.';

  for (const maxChars of [40, 60, 80, 110, 160, 320]) {
    const chunks = chunkText(text, { maxChars });
    const minChars = Math.floor(maxChars / 3);

    assert.ok(chunks.length > 0, `keine Abschnitte bei ${maxChars}`);
    for (const chunk of chunks) {
      assert.ok(chunk.length <= maxChars, `bei ${maxChars} zu lang: "${chunk}"`);
      assert.ok(chunk.trim() === chunk, 'Abschnitte sind getrimmt');
    }
    assert.equal(chunks.join(' '), text.replace(/\s+/g, ' ').trim(), `Inhalt verloren bei ${maxChars}`);

    if (chunks.length > 1) {
      for (const chunk of chunks) {
        assert.ok(chunk.length >= minChars, `Abschnitt zu kurz bei ${maxChars}: "${chunk}"`);
      }
    }
  }
});

test('gleicht auch kurze Stuecke in der Mitte aus', () => {
  // Eine Ueberschrift ohne Punkt verschmilzt mit dem Folgesatz zu einem
  // ueberlangen Stueck; beim Zerlegen bleibt sonst ein Fragment uebrig.
  const text = 'Kurzer Satz vorweg. Zahlen und Zeichen Eine grosse Buche kann ueber 200 Jahre '
    + 'alt werden und pro Tag bis zu 400 Liter Wasser aufnehmen. Danach folgt noch ein '
    + 'weiterer Satz, damit das Stueck nicht am Ende steht.';
  const chunks = chunkText(text, { maxChars: 110 });

  assert.ok(chunks.length > 2);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 110, `zu lang: "${chunk}"`);
    assert.ok(chunk.length >= 36, `zu kurz: "${chunk}"`);
  }
  assert.equal(chunks.join(' '), text.replace(/\s+/g, ' ').trim());
});

test('die Untergrenze von 20 Zeichen je Abschnitt gilt immer', () => {
  // Kleinere Werte waeren als Uebung sinnlos und werden angehoben.
  const chunks = chunkText('Alpha Beta. Gamma Delta. Epsilon Zeta.', { maxChars: 5 });
  for (const chunk of chunks) assert.ok(chunk.length <= 20 || chunk.split(' ').length === 1);
});

/* --- Satzende statt harter Grenze --------------------------------- */

const SENTENCES = 'Der Wald ist still. Im Herbst faerben sich die Blaetter der Baeume und alles '
  + 'wird bunt. Viele Tiere sammeln Vorraete fuer den Winter. Kurz.';

test('im Satzende-Modus endet jeder Abschnitt an einem Satzzeichen', () => {
  const chunks = chunkText(SENTENCES, { maxChars: 60, boundary: BOUNDARY.SENTENCE });

  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.match(chunk, /[.!?]$/, `endet nicht am Satz: "${chunk}"`);
  }
  assert.equal(chunks.join(' '), SENTENCES.replace(/\s+/g, ' ').trim());
});

test('die Zeichenzahl ist dabei nur ein Richtwert', () => {
  const hart = chunkText(SENTENCES, { maxChars: 60 });
  const weich = chunkText(SENTENCES, { maxChars: 60, boundary: BOUNDARY.SENTENCE });

  assert.ok(hart.every((chunk) => chunk.length <= 60), 'harte Grenze wird eingehalten');
  assert.ok(weich.some((chunk) => chunk.length > 60), 'weiche Grenze darf ueberschritten werden');
  assert.ok(weich.length < hart.length, 'weniger, dafuer laengere Abschnitte');
});

test('der Richtwert beendet den Abschnitt beim ersten Satzende danach', () => {
  // "Der Wald ist still." hat 19 Zeichen und liegt unter dem Richtwert 30,
  // deshalb kommt der naechste Satz noch dazu -- danach ist Schluss.
  const chunks = chunkText(SENTENCES, { maxChars: 30, boundary: BOUNDARY.SENTENCE });

  assert.ok(chunks[0].startsWith('Der Wald ist still.'));
  assert.ok(chunks[0].length >= 30, 'der Abschnitt laeuft ueber den Richtwert hinaus');
  assert.match(chunks[0], /[.!?]$/);
});

test('ein einzelner langer Satz bleibt ganz', () => {
  // 200 Zeichen in einem Satz, Richtwert 40: der Satz wird nicht zerschnitten.
  const langerSatz = `${'wort '.repeat(40).trim()}.`;
  const chunks = chunkText(langerSatz, { maxChars: 40, boundary: BOUNDARY.SENTENCE });

  assert.equal(chunks.length, 1);
  assert.ok(chunks[0].length > 40);
  assert.match(chunks[0], /\.$/);
});

test('die Notbremse verhindert eine Riesenuebung ohne Satzzeichen', () => {
  const ohneSatzzeichen = Array.from({ length: 200 }, (_, i) => `wort${i}`).join(' ');
  const chunks = chunkText(ohneSatzzeichen, { maxChars: 100, boundary: BOUNDARY.SENTENCE });

  assert.ok(chunks.length > 1, 'es wird trotzdem geteilt');
  for (const chunk of chunks) {
    assert.ok(chunk.length <= sentenceHardLimit(100), `Notgrenze verletzt: ${chunk.length}`);
  }
  assert.equal(chunks.join(' '), ohneSatzzeichen);
});

test('die Notgrenze laesst sich eigens setzen', () => {
  const chunks = chunkText(SENTENCES, { maxChars: 40, boundary: BOUNDARY.SENTENCE, hardMaxChars: 45 });
  for (const chunk of chunks) assert.ok(chunk.length <= 45, `zu lang: ${chunk.length}`);
});

test('im Satzende-Modus wandern beim Ausgleich keine einzelnen Woerter', () => {
  // Der Ausgleich darf hier nichts tun, was mitten in einem Satz schneidet.
  const chunks = chunkText(SENTENCES, { maxChars: 55, boundary: BOUNDARY.SENTENCE });
  for (const chunk of chunks) assert.match(chunk, /[.!?]$/);
});

/* --- Blockstruktur als Grenze ------------------------------------- */

const DOKUMENT = [
  { type: 'heading', level: 1, text: 'Der Wald im Herbst' },
  { type: 'paragraph', text: 'Im Herbst faerben sich die Blaetter. Der Wald wird bunt und still.' },
  { type: 'paragraph', text: 'Wer frueh aufsteht, hoert die Voegel.' },
  { type: 'heading', level: 2, text: 'Was sich veraendert' },
  { type: 'listItem', text: 'Buchen verlieren ihr Laub.' },
  { type: 'listItem', text: 'Nadelbaeume bleiben gruen.' },
];
const DOKUMENT_TEXT = DOKUMENT.map((block) => block.text).join(' ');

test('eine Ueberschrift klebt nicht am vorigen Absatz', () => {
  for (const boundary of [BOUNDARY.WORD, BOUNDARY.SENTENCE]) {
    const chunks = chunkBlocks(DOKUMENT, { maxChars: 110, boundary });
    assert.ok(
      !chunks.some((chunk) => /Voegel\. Was sich veraendert/.test(chunk)),
      `bei ${boundary} klebt die Ueberschrift: ${JSON.stringify(chunks)}`,
    );
    assert.ok(
      chunks.some((chunk) => chunk.startsWith('Was sich veraendert')),
      `bei ${boundary} beginnt kein Abschnitt mit der Ueberschrift`,
    );
    assert.equal(chunks.join(' '), DOKUMENT_TEXT, `Inhalt verloren bei ${boundary}`);
  }
});

test('eine Ueberschrift bleibt mit dem folgenden Text zusammen', () => {
  const chunks = chunkBlocks(DOKUMENT, { maxChars: 200 });
  assert.match(chunks[0], /^Der Wald im Herbst Im Herbst faerben/);
});

test('aufeinanderfolgende Ueberschriften ergeben keine Winzuebung', () => {
  const chunks = chunkBlocks([
    { type: 'heading', level: 1, text: 'Titel' },
    { type: 'heading', level: 2, text: 'Untertitel' },
    { type: 'paragraph', text: 'Der eigentliche Text beginnt hier und laeuft eine Weile weiter.' },
  ], { maxChars: 110 });

  assert.equal(chunks.length, 1);
  assert.match(chunks[0], /^Titel Untertitel Der eigentliche/);
});

test('im Satzende-Modus darf ein Abschnitt an einer Ueberschrift enden', () => {
  const chunks = chunkBlocks(DOKUMENT, { maxChars: 60, boundary: BOUNDARY.SENTENCE });

  // Jeder Abschnitt endet an einem Satzzeichen oder am Ende eines Blocks.
  const blockEnden = DOKUMENT.map((block) => block.text.trim());
  for (const chunk of chunks) {
    const endetAmSatz = /[.!?]$/.test(chunk);
    const endetAmBlock = blockEnden.some((ende) => chunk.endsWith(ende));
    assert.ok(endetAmSatz || endetAmBlock, `endet weder am Satz noch am Block: "${chunk}"`);
  }
  assert.equal(chunks.join(' '), DOKUMENT_TEXT);
});

/* --- Bei Leerzeilen trennen ---------------------------------------- */

/** Wie der Markdown-Importer es liefert: `blankBefore` je Block. */
const MIT_LEERZEILEN = [
  { type: 'heading', level: 1, text: 'Der Wald im Herbst', blankBefore: true },
  { type: 'paragraph', text: 'Im Herbst faerben sich die Blaetter.', blankBefore: true },
  { type: 'paragraph', text: 'Wer frueh aufsteht, hoert die Voegel.', blankBefore: true },
  { type: 'listItem', text: 'Buchen verlieren ihr Laub.', blankBefore: true },
  { type: 'listItem', text: 'Nadelbaeume bleiben gruen.', blankBefore: false },
  { type: 'paragraph', text: 'Ende.', blankBefore: true },
];
const MIT_LEERZEILEN_TEXT = MIT_LEERZEILEN.map((block) => block.text).join(' ');

test('ohne die Option werden Absaetze weiter zusammengefasst', () => {
  const chunks = chunkBlocks(MIT_LEERZEILEN, { maxChars: 320 });
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0], MIT_LEERZEILEN_TEXT);
});

test('mit der Option beginnt jeder Absatz einen eigenen Abschnitt', () => {
  const chunks = chunkBlocks(MIT_LEERZEILEN, { maxChars: 320, breakAtBlocks: true });

  assert.deepEqual(chunks, [
    'Der Wald im Herbst Im Herbst faerben sich die Blaetter.',
    'Wer frueh aufsteht, hoert die Voegel.',
    // Die beiden Listenpunkte stehen ohne Leerzeile beieinander.
    'Buchen verlieren ihr Laub. Nadelbaeume bleiben gruen.',
    'Ende.',
  ]);
  assert.equal(chunks.join(' '), MIT_LEERZEILEN_TEXT);
});

test('kurze Absaetze bleiben kurz -- das ist der Zweck der Option', () => {
  const chunks = chunkBlocks(MIT_LEERZEILEN, { maxChars: 320, breakAtBlocks: true });
  assert.equal(chunks[chunks.length - 1], 'Ende.', 'der Ausgleich darf die Grenze nicht einreissen');
});

test('die Ueberschrift bleibt trotz Leerzeile beim folgenden Text', () => {
  const chunks = chunkBlocks(MIT_LEERZEILEN, { maxChars: 320, breakAtBlocks: true });
  assert.match(chunks[0], /^Der Wald im Herbst Im Herbst/);
});

test('lange Absaetze werden weiterhin nach der Zeichengrenze geteilt', () => {
  const langerAbsatz = [
    { type: 'paragraph', text: 'Kurz.', blankBefore: true },
    { type: 'paragraph', text: `${'wort '.repeat(60).trim()}.`, blankBefore: true },
  ];
  const chunks = chunkBlocks(langerAbsatz, { maxChars: 100, breakAtBlocks: true });

  assert.ok(chunks.length > 2, 'der lange Absatz wird weiter unterteilt');
  assert.equal(chunks[0], 'Kurz.');
  for (const chunk of chunks) assert.ok(chunk.length <= 100);
});

test('ohne blankBefore-Angabe entscheidet der Blocktyp', () => {
  // JSON-Importe und aeltere gespeicherte Dokumente kennen das Feld nicht.
  const ohneAngabe = [
    { type: 'paragraph', text: 'Erster Absatz.' },
    { type: 'listItem', text: 'Punkt eins.' },
    { type: 'listItem', text: 'Punkt zwei.' },
    { type: 'paragraph', text: 'Zweiter Absatz.' },
  ];
  const chunks = chunkBlocks(ohneAngabe, { maxChars: 320, breakAtBlocks: true });

  assert.deepEqual(chunks, [
    'Erster Absatz.',
    'Punkt eins. Punkt zwei.',
    'Zweiter Absatz.',
  ]);
});

test('die Option greift auch im Satzende-Modus', () => {
  const chunks = chunkBlocks(MIT_LEERZEILEN, {
    maxChars: 320, boundary: BOUNDARY.SENTENCE, breakAtBlocks: true,
  });

  assert.equal(chunks.length, 4);
  assert.equal(chunks.join(' '), MIT_LEERZEILEN_TEXT);
});

test('chunkText bleibt der einfache Weg fuer reinen Text', () => {
  const text = 'Erster Satz. Zweiter Satz. Dritter Satz.';
  assert.deepEqual(chunkText(text, { maxChars: 30 }), chunkBlocks([{ text }], { maxChars: 30 }));
});

/* --- Gekoppelte Abschnittslaengen ---------------------------------- */

test('das Verhaeltnis bleibt erhalten, egal welcher Wert geaendert wird', () => {
  const start = syncChunkSizes({ maxChars: 320, snippetMaxChars: 110 }, 'none');
  assert.equal(start.chunkRatio, 2.9);

  const langerVolltext = syncChunkSizes({ ...start, maxChars: 600 }, 'maxChars');
  assert.equal(langerVolltext.maxChars, 600);
  assert.equal(langerVolltext.snippetMaxChars, 207);
  assert.equal(langerVolltext.chunkRatio, 2.9);

  const kurzerSchnipsel = syncChunkSizes({ ...start, snippetMaxChars: 50 }, 'snippetMaxChars');
  assert.equal(kurzerSchnipsel.snippetMaxChars, 50);
  assert.equal(kurzerSchnipsel.maxChars, 145);
  assert.equal(kurzerSchnipsel.chunkRatio, 2.9);
});

test('das Verhaeltnis selbst zieht den Kurzabschnitt nach', () => {
  const start = { maxChars: 320, snippetMaxChars: 110, chunkRatio: 2.9 };

  const eng = syncChunkSizes({ ...start, chunkRatio: 2 }, 'chunkRatio');
  assert.equal(eng.maxChars, 320, 'der Volltext bleibt der Anker');
  assert.equal(eng.snippetMaxChars, 160);

  const weit = syncChunkSizes({ ...start, chunkRatio: 5 }, 'chunkRatio');
  assert.equal(weit.snippetMaxChars, 64);
});

test('ohne Kopplung wird nur begrenzt, nichts nachgezogen', () => {
  const frei = syncChunkSizes({ maxChars: 600, snippetMaxChars: 110 }, 'none');

  assert.equal(frei.maxChars, 600);
  assert.equal(frei.snippetMaxChars, 110, 'der zweite Wert bleibt unangetastet');
  assert.equal(frei.chunkRatio, 5.5, 'gemeldet wird das tatsaechliche Verhaeltnis');
});

test('gemeldet wird immer das erreichte Verhaeltnis, nicht das gewuenschte', () => {
  // 60 / 10 waere 6 Zeichen -- der Kurzabschnitt faellt nicht unter 20.
  const eng = syncChunkSizes({ maxChars: 60, snippetMaxChars: 110, chunkRatio: 10 }, 'maxChars');

  assert.equal(eng.maxChars, 60);
  assert.equal(eng.snippetMaxChars, 20);
  assert.equal(eng.chunkRatio, 3, 'nicht 10 -- so viel gab die Begrenzung her');
  assert.equal(ratioOf(eng.maxChars, eng.snippetMaxChars), eng.chunkRatio);
});

test('das Ausrichten beim Koppeln macht Anzeige und Zahlen stimmig', () => {
  // Bei ausgeschalteter Kopplung koennen die Werte weit auseinanderlaufen. Wird
  // die Kopplung eingeschaltet, richtet die Oberflaeche einmal aus -- danach
  // muss sich das angezeigte Verhaeltnis mit den Zahlen daneben nachrechnen
  // lassen, sonst steht dort eine Zahl, der niemand trauen kann.
  const auseinander = [
    { maxChars: 800, snippetMaxChars: 73 },
    { maxChars: 1200, snippetMaxChars: 20 },
    { maxChars: 60, snippetMaxChars: 800 },
    { maxChars: 320, snippetMaxChars: 110 },
  ];

  for (const fall of auseinander) {
    const frei = syncChunkSizes(fall, 'none');
    const gekoppelt = syncChunkSizes(frei, 'chunkRatio');
    assert.equal(
      gekoppelt.chunkRatio,
      Math.round((gekoppelt.maxChars / gekoppelt.snippetMaxChars) * 10) / 10,
      `nach dem Ausrichten unstimmig: ${JSON.stringify(gekoppelt)}`,
    );
  }
});

test('die Werte bleiben in ihren Spannen', () => {
  const zuGross = syncChunkSizes({ maxChars: 99999, snippetMaxChars: 99999 }, 'none');
  assert.equal(zuGross.maxChars, CHUNK_SIZE_LIMITS.fulltext.max);
  assert.equal(zuGross.snippetMaxChars, CHUNK_SIZE_LIMITS.snippet.max);

  const zuKlein = syncChunkSizes({ maxChars: 1, snippetMaxChars: 1 }, 'none');
  assert.equal(zuKlein.maxChars, CHUNK_SIZE_LIMITS.fulltext.min);
  assert.equal(zuKlein.snippetMaxChars, CHUNK_SIZE_LIMITS.snippet.min);
});

test('unsinnige Eingaben fallen auf die Vorgaben zurueck', () => {
  const kaputt = syncChunkSizes({ maxChars: 'abc', snippetMaxChars: null, chunkRatio: -5 }, 'maxChars');

  assert.equal(kaputt.maxChars, 320);
  assert.equal(kaputt.snippetMaxChars, 110, '320 / 2,9 gerundet');
  assert.equal(kaputt.chunkRatio, 2.9);
});

test('mehrfaches Nachziehen bleibt stabil', () => {
  let values = syncChunkSizes({ maxChars: 320, snippetMaxChars: 110 }, 'none');
  for (let i = 0; i < 10; i += 1) {
    values = syncChunkSizes(values, 'maxChars');
  }
  assert.equal(values.maxChars, 320);
  assert.equal(values.snippetMaxChars, 110);
  assert.equal(values.chunkRatio, 2.9);
});

test('chunkText liefert bei leerem Text nichts', () => {
  assert.deepEqual(chunkText('   '), []);
  assert.deepEqual(chunkText(''), []);
});
