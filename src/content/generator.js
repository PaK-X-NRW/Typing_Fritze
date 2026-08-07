/**
 * Uebungsgenerator: aus einem normalisierten Dokument werden Uebungstexte.
 *
 * Fuenf Modi, alle rein deterministisch und ohne Zufall -- dieselbe Quelle mit
 * denselben Optionen ergibt dieselben Uebungen. Das macht die Generierung
 * testbar und fuer die Nutzerin nachvollziehbar.
 *
 * Die Funktionen hier erzeugen nur Entwuerfe (`{title, text, kind}`); IDs und
 * Persistenz sind Sache der Repository-Schicht.
 */

import {
  chunkText, chunkBlocks, splitSentences, splitWords, frequencies, toExerciseText, BOUNDARY,
} from '../core/text.js';
import { analyzeText, isSpecialChar } from '../core/keyboard-de.js';
import { documentToText, selectBlocks } from './markdown.js';
import { EXERCISE_KINDS, EXERCISE_KIND_LABELS } from '../data/schema.js';

export const GENERATOR_MODES = [
  {
    id: EXERCISE_KINDS.FULLTEXT,
    label: 'Volltext-Abschnitte',
    description: 'Der Originaltext in Abschnitten -- das naechstliegende Training am eigenen Material.',
  },
  {
    id: EXERCISE_KINDS.SNIPPET,
    label: 'Kurzabschnitte',
    description: 'Kurze Haeppchen fuer schnelle Wiederholungen zwischendurch.',
  },
  {
    id: EXERCISE_KINDS.WORDS,
    label: 'Wortdrill',
    description: 'Die haeufigsten Woerter des Texts, gruppenweise wiederholt.',
  },
  {
    id: EXERCISE_KINDS.CHARS,
    label: 'Zeichendrill',
    description: 'Woerter rund um die haeufigsten Zeichen des Texts.',
  },
  {
    id: EXERCISE_KINDS.SPECIAL,
    label: 'Sonderzeichen',
    description: 'Stellen mit Satz- und Sonderzeichen, gezielt herausgezogen.',
  },
];

export const DEFAULT_GENERATOR_OPTIONS = {
  maxChars: 320,        // Volltext-Abschnitt
  snippetMaxChars: 110, // Kurzabschnitt
  /** `word` = harte Obergrenze, `sentence` = Richtwert bis zum naechsten Satzende. */
  boundary: BOUNDARY.WORD,
  /** Jeder Absatz (jede Leerzeile) beginnt einen eigenen Abschnitt. */
  breakAtBlocks: false,
  maxExercises: 40,
  includeHeadings: true,
  includeCode: false,
  minWordLength: 4,
  wordsPerExercise: 12,
  wordRepetitions: 2,
  wordPoolSize: 60,
  charFocusCount: 9,
  charsPerExercise: 3,
  wordsPerCharExercise: 10,
};

/**
 * @param {{title?:string, blocks:{type:string,text:string}[]}} document
 * @param {string} mode
 * @param {Partial<typeof DEFAULT_GENERATOR_OPTIONS>} [userOptions]
 * @returns {{mode:string, options:object, exercises:{title:string,text:string,kind:string,stats:object}[], warnings:string[]}}
 */
export function generateExercises(document, mode, userOptions = {}) {
  const options = { ...DEFAULT_GENERATOR_OPTIONS, ...userOptions };
  const warnings = [];
  // Die Abschnittsmodi arbeiten auf der Blockstruktur (damit Ueberschriften als
  // Grenze wirken), die Drill-Modi auf dem Fliesstext.
  const blocks = selectBlocks(document, options);
  const text = toExerciseText(documentToText(document, options));

  if (!text) {
    return { mode, options, exercises: [], warnings: ['Die Quelle enthaelt keinen verwertbaren Text.'] };
  }

  let drafts;
  switch (mode) {
    case EXERCISE_KINDS.SNIPPET:
      drafts = buildChunks(blocks, EXERCISE_KINDS.SNIPPET, options);
      break;
    case EXERCISE_KINDS.WORDS:
      drafts = buildWordDrills(text, options, warnings);
      break;
    case EXERCISE_KINDS.CHARS:
      drafts = buildCharDrills(text, options, warnings);
      break;
    case EXERCISE_KINDS.SPECIAL:
      drafts = buildSpecialDrills(text, options, warnings);
      break;
    case EXERCISE_KINDS.FULLTEXT:
    default:
      drafts = buildChunks(blocks, EXERCISE_KINDS.FULLTEXT, options);
      break;
  }

  if (drafts.length > options.maxExercises) {
    warnings.push(`Es wurden ${drafts.length} Uebungen erzeugt, gespeichert werden die ersten ${options.maxExercises}.`);
    drafts = drafts.slice(0, options.maxExercises);
  }
  if (!drafts.length) {
    warnings.push(`Fuer den Modus "${EXERCISE_KIND_LABELS[mode] || mode}" liess sich aus dieser Quelle nichts erzeugen.`);
  }

  const exercises = drafts.map((draft, index) => withStats({
    ...draft,
    order: index,
  }));

  return { mode, options, exercises, warnings };
}

/* ------------------------------------------------------------------ */
/* Modi                                                                */
/* ------------------------------------------------------------------ */

/**
 * Beide Abschnittsmodi teilen sich denselben Zuschnitt -- die Optionen kommen
 * ueber `chunkOptionsFor`, damit Generator und Schnitt-Editor garantiert
 * dieselbe Aufteilung erzeugen.
 */
function buildChunks(blocks, kind, options) {
  const label = CHUNK_LABELS[kind] || 'Abschnitt';
  return chunkBlocks(blocks, chunkOptionsFor(kind, options)).map((chunk, index) => ({
    title: `${label} ${index + 1}`,
    text: chunk,
    kind,
  }));
}

/** Beschriftung der Abschnitte je Modus -- geteilt mit dem Schnitt-Editor. */
export const CHUNK_LABELS = {
  [EXERCISE_KINDS.FULLTEXT]: 'Teil',
  [EXERCISE_KINDS.SNIPPET]: 'Abschnitt',
};

/**
 * Baut Uebungsentwuerfe aus fertigen Texten -- der Weg, den der Schnitt-Editor
 * nimmt, wenn die Grenzen von Hand verschoben wurden.
 * @param {string[]} texts
 * @param {string} kind
 * @param {number} [maxExercises]
 */
export function exercisesFromTexts(texts, kind, maxExercises = DEFAULT_GENERATOR_OPTIONS.maxExercises) {
  const label = CHUNK_LABELS[kind] || 'Uebung';
  return texts
    .map((text) => toExerciseText(text))
    .filter(Boolean)
    .slice(0, maxExercises)
    .map((text, index) => withStats({
      title: `${label} ${index + 1}`,
      text,
      kind,
      order: index,
    }));
}

/** Modi, deren Abschnitte sich sinnvoll von Hand verschieben lassen. */
export const ADJUSTABLE_MODES = [EXERCISE_KINDS.FULLTEXT, EXERCISE_KINDS.SNIPPET];

/** Die fuer einen Modus massgeblichen Zuschnitt-Optionen. */
export function chunkOptionsFor(mode, options) {
  const merged = { ...DEFAULT_GENERATOR_OPTIONS, ...options };
  return {
    maxChars: mode === EXERCISE_KINDS.SNIPPET ? merged.snippetMaxChars : merged.maxChars,
    boundary: merged.boundary,
    breakAtBlocks: Boolean(merged.breakAtBlocks),
  };
}

function buildWordDrills(text, options, warnings) {
  const words = splitWords(text).filter((word) => word.length >= options.minWordLength);
  if (!words.length) {
    warnings.push('Keine Woerter mit ausreichender Laenge gefunden.');
    return [];
  }

  // Gross-/Kleinschreibung zusammenfassen, aber die haeufigste Schreibweise
  // behalten -- im Deutschen ist die Grossschreibung Teil der Uebung.
  const byLower = new Map();
  for (const word of words) {
    const key = word.toLocaleLowerCase('de');
    const entry = byLower.get(key) || { total: 0, forms: new Map() };
    entry.total += 1;
    entry.forms.set(word, (entry.forms.get(word) || 0) + 1);
    byLower.set(key, entry);
  }

  const ranked = [...byLower.entries()]
    .map(([key, entry]) => ({
      word: [...entry.forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))[0][0],
      count: entry.total,
      key,
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, 'de'))
    .slice(0, options.wordPoolSize);

  const groups = [];
  for (let i = 0; i < ranked.length; i += options.wordsPerExercise) {
    groups.push(ranked.slice(i, i + options.wordsPerExercise));
  }

  return groups
    .filter((group) => group.length >= 3)
    .map((group, index) => {
      const line = group.map((entry) => entry.word).join(' ');
      const repeated = Array.from({ length: Math.max(1, options.wordRepetitions) }, () => line).join(' ');
      return {
        title: `Wortdrill ${index + 1}`,
        text: toExerciseText(repeated),
        kind: EXERCISE_KINDS.WORDS,
      };
    });
}

function buildCharDrills(text, options, warnings) {
  const letters = Array.from(text).filter((ch) => /[\p{L}]/u.test(ch));
  const ranked = frequencies(letters.map((ch) => ch.toLocaleLowerCase('de')))
    .slice(0, options.charFocusCount);
  if (!ranked.length) {
    warnings.push('Keine Buchstaben fuer den Zeichendrill gefunden.');
    return [];
  }

  const wordPool = [...new Set(splitWords(text))]
    .filter((word) => word.length >= 3 && word.length <= 16);

  const groups = [];
  for (let i = 0; i < ranked.length; i += options.charsPerExercise) {
    groups.push(ranked.slice(i, i + options.charsPerExercise));
  }

  return groups.map((group, index) => {
    const targets = group.map((entry) => entry.value);
    const selected = [];
    for (const target of targets) {
      const matches = wordPool
        .filter((word) => word.toLocaleLowerCase('de').includes(target))
        .sort((a, b) => countOccurrences(b, target) - countOccurrences(a, target) || a.length - b.length)
        .slice(0, options.wordsPerCharExercise);
      selected.push(...matches);
    }
    const unique = [...new Set(selected)];
    const body = unique.length
      ? unique.join(' ')
      : targets.map((target) => target.repeat(4)).join(' ');
    return {
      title: `Zeichendrill ${index + 1}: ${targets.join(' ')}`,
      text: toExerciseText(`${targets.join(' ')} ${body}`),
      kind: EXERCISE_KINDS.CHARS,
    };
  }).filter((draft) => draft.text.length > 0);
}

function buildSpecialDrills(text, options, warnings) {
  const specials = [...new Set(Array.from(text).filter(isSpecialChar))];
  if (!specials.length) {
    warnings.push('Der Text enthaelt keine Sonderzeichen.');
    return [];
  }

  const sentences = splitSentences(text);
  const drafts = [];

  // 1. Ein Ueberblicksdrill mit allen vorkommenden Sonderzeichen.
  const overview = specials.join(' ');
  drafts.push({
    title: 'Sonderzeichen im Text',
    text: toExerciseText(`${overview} ${overview}`),
    kind: EXERCISE_KINDS.SPECIAL,
  });

  // 2. Echte Textstellen, in denen Sonderzeichen vorkommen -- gruppiert nach
  //    dem seltensten Sonderzeichen der Stelle, damit die Auswahl variiert.
  const counts = new Map(specials.map((ch) => [ch, countOccurrences(text, ch)]));
  const interesting = sentences.filter((sentence) => {
    const found = Array.from(new Set(Array.from(sentence).filter(isSpecialChar)));
    // Saetze, die nur mit einem Punkt enden, sind kein Sonderzeichentraining.
    return found.some((ch) => ch !== '.' || found.length > 1);
  });

  if (!interesting.length) {
    warnings.push('Es wurden keine Saetze mit auffaelligen Sonderzeichen gefunden.');
  }

  const sorted = interesting
    .map((sentence) => {
      const found = [...new Set(Array.from(sentence).filter(isSpecialChar))];
      const rarity = Math.min(...found.map((ch) => counts.get(ch) ?? Infinity));
      return { sentence, rarity, variety: found.length };
    })
    .sort((a, b) => a.rarity - b.rarity || b.variety - a.variety || a.sentence.length - b.sentence.length);

  const chunks = chunkText(sorted.map((entry) => entry.sentence).join(' '), {
    maxChars: options.snippetMaxChars * 2,
  });
  chunks.forEach((chunk, index) => {
    drafts.push({
      title: `Sonderzeichen-Stelle ${index + 1}`,
      text: chunk,
      kind: EXERCISE_KINDS.SPECIAL,
    });
  });

  return drafts;
}

/* ------------------------------------------------------------------ */
/* Hilfsfunktionen                                                     */
/* ------------------------------------------------------------------ */

function countOccurrences(haystack, needle) {
  const lower = haystack.toLocaleLowerCase('de');
  let count = 0;
  let index = lower.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = lower.indexOf(needle, index + 1);
  }
  return count;
}

/** Ergaenzt einen Entwurf um die Kennzahlen, die die Uebungsliste anzeigt. */
export function withStats(draft) {
  const analysis = analyzeText(draft.text);
  return {
    ...draft,
    stats: {
      chars: analysis.length,
      words: splitWords(draft.text).length,
      specialChars: analysis.specialChars,
      unsupportedChars: analysis.unsupportedChars,
      shiftCount: analysis.shiftCount,
      altGrCount: analysis.altGrCount,
      deadKeyCount: analysis.deadKeyCount,
    },
  };
}

/** Kennzahlen einer Quelle fuer die Anzeige im Importbereich. */
export function describeDocument(document) {
  const text = toExerciseText(documentToText(document, { includeHeadings: true }));
  const analysis = analyzeText(text);
  return {
    chars: analysis.length,
    words: splitWords(text).length,
    sentences: splitSentences(text).length,
    blocks: (document && document.blocks ? document.blocks.length : 0),
    specialChars: analysis.specialChars,
    unsupportedChars: analysis.unsupportedChars,
  };
}
