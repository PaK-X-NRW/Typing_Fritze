/**
 * Textnormalisierung und Segmentierung.
 *
 * Reine Funktionen, kein DOM. Alles was der Uebungsgenerator an Sprachwissen
 * braucht, steckt hier -- damit bleibt der Generator selbst schlank und
 * testbar.
 */

/** Zeichen, die typografisch huebsch, aber auf QWERTZ nicht tippbar sind. */
const TYPOGRAPHIC_REPLACEMENTS = [
  [/[‘’‚‹›´`]/g, "'"],
  [/[“”„«»]/g, '"'],
  [/[–—−]/g, '-'],
  [/[…]/g, '...'],
  [/[    ]/g, ' '],
  [/[­​‌‍﻿]/g, ''],
];

/**
 * Bringt Text auf eine Form, die mit einer deutschen QWERTZ-Tastatur ohne
 * Sondergriffe tippbar ist. Umlaute und ß bleiben erhalten -- die sind ja
 * gerade der Punkt.
 * @param {string} input
 */
export function normalizeTypography(input) {
  let out = String(input == null ? '' : input);
  out = out.normalize ? out.normalize('NFC') : out;
  for (const [pattern, replacement] of TYPOGRAPHIC_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Alle Whitespace-Folgen (inkl. Zeilenumbrueche) zu einem einfachen Leerzeichen.
 * Uebungstexte sind bewusst immer einzeilig: das erspart der Typing Engine die
 * Sonderbehandlung von Enter und macht den Umbruch zur reinen Layoutfrage.
 * @param {string} input
 */
export function collapseWhitespace(input) {
  return String(input == null ? '' : input).replace(/\s+/g, ' ').trim();
}

/**
 * Vollstaendige Aufbereitung eines Rohtexts fuer eine Uebung.
 * @param {string} input
 */
export function toExerciseText(input) {
  return collapseWhitespace(normalizeTypography(input));
}

/** Gaengige deutsche Abkuerzungen, nach denen kein Satzende folgt. */
const ABBREVIATIONS = [
  'z.b', 'd.h', 'u.a', 'i.d.r', 'bzw', 'ca', 'evtl', 'ggf', 'inkl', 'exkl',
  'max', 'min', 'nr', 'usw', 'vgl', 'z.t', 'u.u', 'o.a', 'sog', 'bspw',
  'dr', 'prof', 'hr', 'fr', 'st', 'bzgl', 'abb', 'tab', 'kap', 'ff', 'f',
  // Anreden aus uebersetzter Literatur: "Mr. Dursley" ist kein Satzende.
  'mr', 'mrs', 'ms',
  'jh', 'jhd', 'mio', 'mrd', 'tsd', 'engl', 'dt', 'etc', 'e.g', 'i.e',
];
const ABBREV_SET = new Set(ABBREVIATIONS);

/**
 * Satzsegmentierung mit einfacher Abkuerzungs- und Zahlenerkennung.
 * Kein vollwertiger Tokenizer -- fuer Uebungszuschnitte reicht das aus und
 * bleibt nachvollziehbar.
 * @param {string} input
 * @returns {string[]}
 */
export function splitSentences(input) {
  const text = collapseWhitespace(normalizeTypography(input));
  if (!text) return [];

  const sentences = [];
  let start = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    // Mehrfache Satzzeichen ("?!", "...") zusammenfassen.
    let end = i;
    while (end + 1 < text.length && '.!?'.includes(text[end + 1])) end += 1;

    const next = text[end + 1];
    if (next === undefined) {
      sentences.push(text.slice(start).trim());
      start = text.length;
      i = end;
      break;
    }
    if (next !== ' ') { i = end; continue; }

    const afterSpace = text[end + 2];
    // Kleinbuchstabe nach dem Punkt spricht gegen ein Satzende.
    if (afterSpace && afterSpace === afterSpace.toLowerCase() && /[a-zäöüß]/.test(afterSpace)) {
      i = end;
      continue;
    }

    if (ch === '.') {
      const before = text.slice(start, i);
      const lastToken = (before.match(/[\p{L}.]+$/u) || [''])[0].toLowerCase().replace(/\.$/, '');
      if (ABBREV_SET.has(lastToken)) { i = end; continue; }
      // Initialen in Namen: "Mr. H. Potter". Die Regel greift nur, wenn direkt
      // davor schon eine Abkuerzung endete -- "der andere mit einem G." ist
      // ein echtes Satzende und bleibt eines.
      if (/\.\s\p{Lu}$/u.test(before)) { i = end; continue; }
      // Ordnungszahlen und Datumsangaben: "am 3. Januar".
      if (/\d$/.test(before)) { i = end; continue; }
    }

    sentences.push(text.slice(start, end + 1).trim());
    start = end + 2;
    i = end;
  }

  if (start < text.length) {
    const rest = text.slice(start).trim();
    if (rest) sentences.push(rest);
  }
  return sentences.filter(Boolean);
}

/**
 * Woerter inklusive Umlauten, Bindestrich und Apostroph.
 * @param {string} input
 * @returns {string[]}
 */
export function splitWords(input) {
  const text = normalizeTypography(input);
  const matches = text.match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu);
  return matches ? matches : [];
}

/**
 * Haeufigkeiten als absteigend sortierte Liste.
 * @param {Iterable<string>} items
 * @returns {{value: string, count: number}[]}
 */
export function frequencies(items) {
  const map = new Map();
  for (const item of items) {
    map.set(item, (map.get(item) || 0) + 1);
  }
  return [...map.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'de'));
}

/** Wo darf ein Abschnitt enden? */
export const BOUNDARY = {
  /** Streng bei `maxChars`; geschnitten wird an der letzten passenden Wortgrenze. */
  WORD: 'word',
  /** `maxChars` ist Richtwert; der Abschnitt laeuft bis zum naechsten Satzende. */
  SENTENCE: 'sentence',
};

/**
 * Notbremse im Satzende-Modus.
 *
 * Sie ist bewusst grosszuegig: wer "erst am Satzende beenden" waehlt, will
 * gerade nicht, dass ein Satz zerschnitten wird. Erst wenn ein einzelner Satz
 * laenger als diese Grenze ist, wird doch an Wortgrenzen geteilt -- sonst
 * wuerde ein Text ohne Satzzeichen zu einer einzigen Riesenuebung.
 */
export const SENTENCE_HARD_LIMIT_FACTOR = 2;
export const SENTENCE_MIN_HARD_LIMIT = 400;

/** @param {number} maxChars */
export function sentenceHardLimit(maxChars) {
  return Math.max(maxChars * SENTENCE_HARD_LIMIT_FACTOR, SENTENCE_MIN_HARD_LIMIT);
}

/* ------------------------------------------------------------------ */
/* Abschnittslaengen im Verhaeltnis                                    */
/* ------------------------------------------------------------------ */

/** Zulaessige Spannen der beiden Abschnittslaengen und ihres Verhaeltnisses. */
export const CHUNK_SIZE_LIMITS = {
  fulltext: { min: 60, max: 1200 },
  snippet: { min: 20, max: 800 },
  // Weit genug, dass jedes aus den Laengen entstehende Verhaeltnis darin Platz
  // hat: sonst zeigte die Oberflaeche einen Wert an, der nicht zu den Zahlen
  // daneben passt. 1 bedeutet "beide gleich lang".
  ratio: { min: 1, max: 20 },
};

/** Entspricht den Vorgaben 320 zu 110. */
export const DEFAULT_CHUNK_RATIO = 2.9;

/**
 * Haelt Volltext- und Kurzabschnitt in einem festen Verhaeltnis.
 *
 * Beide Werte messen dasselbe -- wie lang eine Uebung sein soll -- nur in zwei
 * Groessen. Wer den einen aendert, meint fast immer auch den anderen. Die
 * Kopplung nimmt dieses Nachziehen ab; welcher Wert der Anker ist, sagt
 * `changed`.
 *
 * Nach dem Begrenzen kann das erreichte Verhaeltnis vom gewuenschten abweichen
 * (etwa weil ein Kurzabschnitt nicht unter 20 Zeichen faellt). Zurueckgegeben
 * wird deshalb immer das **tatsaechliche** Verhaeltnis -- so zeigt die
 * Oberflaeche nie einen Wert an, der nicht zu den Zahlen daneben passt.
 *
 * @param {{maxChars?:number, snippetMaxChars?:number, chunkRatio?:number}} values
 * @param {'maxChars'|'snippetMaxChars'|'chunkRatio'|'none'} [changed]
 *        welches Feld die Nutzerin angefasst hat; `none` begrenzt nur
 * @returns {{maxChars:number, snippetMaxChars:number, chunkRatio:number}}
 */
export function syncChunkSizes(values = {}, changed = 'none') {
  let maxChars = clampTo(values.maxChars, CHUNK_SIZE_LIMITS.fulltext, 320);
  let snippetMaxChars = clampTo(values.snippetMaxChars, CHUNK_SIZE_LIMITS.snippet, 110);
  const ratio = clampTo(values.chunkRatio, CHUNK_SIZE_LIMITS.ratio, DEFAULT_CHUNK_RATIO, 1);

  if (changed === 'snippetMaxChars') {
    maxChars = clampTo(snippetMaxChars * ratio, CHUNK_SIZE_LIMITS.fulltext, maxChars);
  } else if (changed === 'maxChars' || changed === 'chunkRatio') {
    snippetMaxChars = clampTo(maxChars / ratio, CHUNK_SIZE_LIMITS.snippet, snippetMaxChars);
  }

  return { maxChars, snippetMaxChars, chunkRatio: ratioOf(maxChars, snippetMaxChars) };
}

/** Das Verhaeltnis, das sich aus zwei Laengen tatsaechlich ergibt. */
export function ratioOf(maxChars, snippetMaxChars) {
  if (!snippetMaxChars) return DEFAULT_CHUNK_RATIO;
  const value = Math.round((maxChars / snippetMaxChars) * 10) / 10;
  return Math.min(CHUNK_SIZE_LIMITS.ratio.max, Math.max(CHUNK_SIZE_LIMITS.ratio.min, value));
}

function clampTo(value, range, fallback, digits = 0) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  const factor = 10 ** digits;
  return Math.min(range.max, Math.max(range.min, Math.round(number * factor) / factor));
}

/**
 * Zerlegt einen Text in Abschnitte.
 *
 * Zwei Verhalten, ueber `boundary` waehlbar:
 *
 *  - `word` (Vorgabe): Kein Abschnitt ist laenger als `maxChars`. Geschnitten
 *    wird bevorzugt an Satz-, ersatzweise an Wortgrenzen. Ein Satz kann dabei
 *    auseinandergerissen werden.
 *  - `sentence`: Ein Abschnitt endet immer an einem Satzende (`.`, `!`, `?`).
 *    `maxChars` ist dann nur noch ein Richtwert -- der Abschnitt wird beim
 *    ersten Satzende beendet, das den Richtwert erreicht. Ein einzelner Satz
 *    wird nie zerschnitten, solange er unter `hardMaxChars` bleibt; nur ein
 *    Text ohne jedes Satzzeichen faellt auf die Wortgrenze zurueck.
 *
 * @param {string} input
 * @param {{maxChars?:number, minChars?:number, boundary?:string, hardMaxChars?:number}} [options]
 * @returns {string[]}
 */
export function chunkText(input, options = {}) {
  return chunkBlocks([{ text: String(input == null ? '' : input) }], options);
}

/**
 * Zuschnitt eines strukturierten Dokuments.
 *
 * Gegenueber `chunkText` kennt diese Fassung die Blockstruktur der Quelle und
 * behandelt sie als Teil der Zeichensetzung:
 *
 *  - **Ein Blockende ist ein gueltiges Abschnittsende.** Eine Ueberschrift hat
 *    keinen Punkt, beendet aber trotzdem einen Gedanken. Ohne diese Regel
 *    endete ein Abschnitt im Satzende-Modus niemals an einer Ueberschrift.
 *  - **Vor einer Ueberschrift bricht der Abschnitt um.** Sonst klebt eine
 *    Zwischenueberschrift am Ende des vorigen Absatzes ("... hoert die Voegel.
 *    Was sich veraendert Buchen und Eichen ...") -- lesbar ist das nicht.
 *  - **Aufeinanderfolgende Ueberschriften bleiben zusammen**, damit ein
 *    "Titel" nicht als fuenf Zeichen lange Uebung endet. Erst wenn Fliesstext
 *    dazugekommen ist, trennt die naechste Ueberschrift.
 *
 * Mit `breakAtBlocks` wird zusaetzlich **an jeder Leerzeile** getrennt: jeder
 * Absatz beginnt dann einen eigenen Abschnitt, auch wenn er kurz ist. Die
 * Zeichengrenze bestimmt in diesem Fall nur noch, ob ein *langer* Absatz weiter
 * unterteilt wird.
 *
 * @param {({text:string, type?:string, blankBefore?:boolean}|string)[]} blocks
 * @param {{maxChars?:number, minChars?:number, boundary?:string, hardMaxChars?:number,
 *          breakAtBlocks?:boolean}} [options]
 * @returns {string[]}
 */
export function chunkBlocks(blocks, options = {}) {
  const maxChars = Math.max(20, options.maxChars || 320);
  const minChars = Math.max(0, Math.min(options.minChars ?? Math.floor(maxChars / 3), maxChars));
  const bySentence = options.boundary === BOUNDARY.SENTENCE;
  const breakAtBlocks = Boolean(options.breakAtBlocks);
  const limit = bySentence
    ? Math.max(maxChars, options.hardMaxChars || sentenceHardLimit(maxChars))
    : maxChars;

  const pieces = toPieces(blocks, limit);
  /** @type {{text:string, startsWithHeading:boolean, protectedStart:boolean}[]} */
  const chunks = [];

  let current = '';
  /** Steht das Ende von `current` an einer Satz- oder Blockgrenze? */
  let currentClosed = false;
  /** Enthaelt `current` bereits etwas anderes als Ueberschriften? */
  let currentHasBody = false;
  let currentStartsWithHeading = false;
  /** Wurde dieser Abschnitt absichtlich begonnen? Dann bleibt seine Grenze. */
  let currentProtected = false;

  const push = () => {
    const trimmed = current.trim();
    if (trimmed) {
      chunks.push({
        text: trimmed,
        startsWithHeading: currentStartsWithHeading,
        protectedStart: currentProtected,
      });
    }
    current = '';
    currentClosed = false;
    currentHasBody = false;
    currentStartsWithHeading = false;
    currentProtected = false;
  };

  const start = (piece, forced = false) => {
    current = piece.text;
    currentClosed = piece.endsSentence || piece.endsBlock;
    currentHasBody = !piece.isHeading;
    currentStartsWithHeading = piece.isHeading;
    currentProtected = forced;
  };

  for (const piece of pieces) {
    // Ein neuer Abschnitt wird erzwungen von einer Ueberschrift und -- wenn
    // gewuenscht -- von jeder Leerzeile. Beides erst, wenn im laufenden
    // Abschnitt schon Fliesstext steht: sonst bliebe eine Ueberschrift allein.
    const forceBreak = current && currentHasBody && piece.startsBlock
      && (piece.isHeading || (breakAtBlocks && piece.blankBefore));

    if (forceBreak) {
      push();
      start(piece, true);
      continue;
    }

    if (!current) {
      start(piece);
      continue;
    }

    if (canAppend(piece)) {
      current += ` ${piece.text}`;
      currentClosed = piece.endsSentence || piece.endsBlock;
      if (!piece.isHeading) currentHasBody = true;
    } else {
      push();
      start(piece);
    }
  }
  push();

  // Im Satzende-Modus duerfen beim Ausgleich keine einzelnen Woerter wandern --
  // das wuerde mitten in einem Satz schneiden und den Zweck zunichtemachen.
  const balanced = balanceChunks(chunks, minChars, limit, {
    allowWordShift: !bySentence,
  });
  return balanced.map((chunk) => chunk.text);

  function canAppend(piece) {
    if (current.length + 1 + piece.text.length > limit) return false;
    if (!bySentence) return true;
    // Solange der Abschnitt nicht an einer Grenze steht, muss weitergepackt
    // werden -- sonst endete er mitten in einem geteilten Satz.
    if (!currentClosed) return true;
    return current.length < maxChars;
  }
}

/**
 * Zerlegt die Bloecke in die kleinsten Bausteine des Zuschnitts: einzelne
 * Saetze, bei Bedarf an Wortgrenzen weiter geteilt. Jeder Baustein weiss, wo er
 * im Gefuege steht.
 */
function toPieces(blocks, limit) {
  const pieces = [];
  let previous = null;

  for (const block of blocks) {
    const raw = typeof block === 'string' ? block : (block && block.text);
    const text = toExerciseText(raw);
    if (!text) continue;

    const isHeading = typeof block === 'object' && block !== null && block.type === 'heading';
    const blankBefore = hasBlankLineBefore(block, previous);
    previous = block;
    const sentences = splitSentences(text);
    const list = sentences.length ? sentences : [text];
    let firstOfBlock = true;

    list.forEach((sentence, sentenceIndex) => {
      const parts = splitLongSentence(sentence, limit);
      parts.forEach((part, partIndex) => {
        const lastPart = partIndex === parts.length - 1;
        pieces.push({
          text: part,
          isHeading,
          blankBefore,
          startsBlock: firstOfBlock,
          endsBlock: lastPart && sentenceIndex === list.length - 1,
          // Nur ein Stueck, das wirklich auf ein Satzzeichen endet, schliesst
          // einen Satz ab -- eine Ueberschrift ohne Punkt tut das nicht.
          endsSentence: lastPart && /[.!?]["')\]]*$/.test(part),
        });
        firstOfBlock = false;
      });
    });
  }
  return pieces;
}

/**
 * Stand vor diesem Block eine Leerzeile?
 *
 * Der Markdown-Importer haelt das als `blankBefore` fest. Fuer Quellen ohne
 * diese Angabe -- JSON-Importe und aeltere gespeicherte Dokumente -- wird es
 * aus dem Blocktyp abgeleitet: Listenpunkte derselben Liste stehen ohne
 * Leerzeile beieinander, alles andere gilt als getrennt.
 */
function hasBlankLineBefore(block, previous) {
  if (!previous) return true;
  if (block && typeof block === 'object' && block.blankBefore !== undefined) {
    return Boolean(block.blankBefore);
  }
  const type = block && typeof block === 'object' ? block.type : undefined;
  const previousType = previous && typeof previous === 'object' ? previous.type : undefined;
  return !(type === 'listItem' && previousType === 'listItem');
}

/**
 * Beim gierigen Packen entstehen Reststuecke von wenigen Zeichen -- ein
 * Uebungstext "aufnehmen." hilft niemandem. Solche Stuecke werden entweder an
 * den Vorgaenger gehaengt oder, wenn das die Obergrenze sprengt, durch
 * Nachruecken einzelner Woerter ausgeglichen.
 *
 * Der Durchlauf geht von hinten nach vorn, weil kurze Stuecke bevorzugt am Ende
 * eines gepackten Blocks entstehen und ein Ausgleich den Vorgaenger verkuerzt.
 */
function balanceChunks(chunks, minChars, maxChars, options = {}) {
  if (minChars <= 0) return chunks;
  const allowWordShift = options.allowWordShift !== false;
  const lengthOf = (words) => words.join(' ').length;
  const join = (a, b) => ({
    text: `${a.text} ${b.text}`,
    startsWithHeading: a.startsWithHeading,
    protectedStart: a.protectedStart,
  });

  for (let i = chunks.length - 1; i >= 1; i -= 1) {
    if (chunks[i].text.length >= minChars) continue;
    // Dieser Abschnitt wurde mit Absicht begonnen -- von einer Ueberschrift
    // oder einer Leerzeile. Die Grenze wird nicht wieder eingerissen, nur weil
    // der Abschnitt kurz ist.
    if (chunks[i].protectedStart) continue;

    const prev = chunks[i - 1];
    const short = chunks[i];

    if (prev.text.length + 1 + short.text.length <= maxChars) {
      chunks.splice(i - 1, 2, join(prev, short));
      continue;
    }
    if (!allowWordShift) continue;

    // Zusammenlegen wuerde die Obergrenze sprengen: Woerter nachruecken lassen,
    // solange der Vorgaenger dabei selbst tragfaehig bleibt.
    const prevWords = prev.text.split(' ');
    const shortWords = short.text.split(' ');
    while (
      prevWords.length > 1
      && lengthOf(shortWords) < minChars
      && lengthOf(prevWords.slice(0, -1)) >= minChars
      && lengthOf(shortWords) + 1 + prevWords[prevWords.length - 1].length <= maxChars
    ) {
      shortWords.unshift(prevWords.pop());
    }

    chunks[i - 1] = { ...prev, text: prevWords.join(' ') };
    chunks[i] = { ...short, text: shortWords.join(' ') };
  }

  /**
   * Ein zu kurzer Abschnitt, der nach vorn nicht wachsen darf, waechst nach
   * hinten: erst durch Zusammenlegen, sonst durch Nachruecken einzelner
   * Woerter aus dem Nachfolger.
   * @returns {boolean} true, wenn zusammengelegt wurde (der Index verschiebt sich)
   */
  const growBackwards = (i) => {
    const here = chunks[i];
    const next = chunks[i + 1];
    if (here.text.length + 1 + next.text.length <= maxChars) {
      chunks.splice(i, 2, join(here, next));
      return true;
    }
    if (!allowWordShift) return false;

    const firstWords = here.text.split(' ');
    const nextWords = next.text.split(' ');
    while (
      nextWords.length > 1
      && lengthOf(firstWords) < minChars
      && lengthOf(nextWords.slice(1)) >= minChars
      && lengthOf(firstWords) + 1 + nextWords[0].length <= maxChars
    ) {
      firstWords.push(nextWords.shift());
    }
    chunks[i] = { ...here, text: firstWords.join(' ') };
    chunks[i + 1] = { ...next, text: nextWords.join(' ') };
    return false;
  };

  // Ein Abschnitt, der mit einer Ueberschrift beginnt, behaelt seine Grenze --
  // damit er trotzdem keine Uebung aus achtzehn Zeichen wird, waechst er nach
  // hinten in den folgenden Text hinein. Fuer Abschnitte, die nur wegen einer
  // Leerzeile beginnen, gilt das ausdruecklich nicht: dort ist die Kuerze
  // gewollt.
  for (let i = 0; i < chunks.length - 1; i += 1) {
    if (!chunks[i].startsWithHeading) continue;
    if (chunks[i].text.length >= minChars) continue;
    if (chunks[i + 1].protectedStart && !chunks[i + 1].startsWithHeading) continue;
    if (chunks[i + 1].startsWithHeading) continue;
    if (growBackwards(i)) i -= 1;
  }

  // Der erste Abschnitt hat keinen Vorgaenger und gleicht sich deshalb ebenfalls
  // mit seinem Nachfolger aus -- es sei denn, dessen Grenze ist geschuetzt.
  if (chunks.length > 1 && chunks[0].text.length < minChars && !chunks[1].protectedStart) {
    growBackwards(0);
  }
  return chunks;
}

/** Zerlegt einen ueberlangen Satz an Wortgrenzen. */
function splitLongSentence(sentence, maxChars) {
  if (sentence.length <= maxChars) return [sentence];
  const words = sentence.split(' ');
  const parts = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      parts.push(current);
      current = word;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/** Zaehlt Zeichen als Codepoints -- relevant fuer Emoji in importierten Texten. */
export function toCharArray(input) {
  return Array.from(String(input == null ? '' : input));
}
