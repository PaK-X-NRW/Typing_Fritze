/**
 * Verschiebbare Abschnittsgrenzen.
 *
 * Der Uebungsgenerator schneidet automatisch -- gut genug fuer den Regelfall,
 * aber nicht immer da, wo man es haben will. Dieses Modul macht die Schnitte
 * nachtraeglich beweglich, ohne dass die Aufteilung neu berechnet werden muss.
 *
 * Modell: Der Text wird einmal in Token (Woerter samt anhaengender Satzzeichen)
 * zerlegt. Ein Schnitt ist dann nur noch ein Token-Index. Damit kann kein
 * Zeichen verloren gehen oder doppelt auftauchen -- die Abschnitte sind immer
 * eine lueckenlose Zerlegung derselben Tokenliste.
 *
 * Alle Operationen sind rein: sie geben einen neuen Zustand zurueck oder `null`,
 * wenn der Schritt nicht moeglich ist. Die UI kann daran unmittelbar ablesen,
 * ob eine Schaltflaeche aktiv sein darf.
 */

import { toExerciseText, chunkBlocks, splitSentences } from '../core/text.js';

/** @typedef {{text:string, endsSentence:boolean, endsBlock:boolean}} Token */
/** @typedef {{tokens:Token[], cuts:number[]}} Segmentation */

/** Nimmt sowohl eine Blockliste als auch einen einfachen Text entgegen. */
function asBlocks(input) {
  if (Array.isArray(input)) return input;
  return [{ text: String(input == null ? '' : input) }];
}

const blockText = (block) => (typeof block === 'string' ? block : (block && block.text));

/**
 * Zerlegt die Quelle in Token und markiert die Stellen, an denen ein Abschnitt
 * enden darf.
 *
 * Zwei Arten von Grenzen:
 *  - `endsSentence`: ein echtes Satzende. Die Marker stammen aus
 *    `splitSentences`, nicht aus einer Regex -- nur so bleiben "z.B." und
 *    "3. Januar" korrekt unmarkiert.
 *  - `endsBlock`: das Ende eines Absatzes, Listenpunkts oder einer
 *    Ueberschrift. Eine Ueberschrift hat keinen Punkt, beendet aber trotzdem
 *    einen Gedanken -- ohne diesen Marker liefe der Sprung "zum naechsten
 *    Satzende" ueber sie hinweg.
 *
 * @param {({text:string, type?:string}|string)[]|string} input
 * @returns {Token[]}
 */
export function tokenize(input) {
  const tokens = [];

  for (const block of asBlocks(input)) {
    const text = toExerciseText(blockText(block));
    if (!text) continue;

    const start = tokens.length;
    for (const word of text.split(' ')) {
      tokens.push({ text: word, endsSentence: false, endsBlock: false });
    }

    let index = start;
    for (const sentence of splitSentences(text)) {
      index += sentence.split(' ').length;
      if (index > start && index <= tokens.length && /[.!?]["')\]]*$/.test(sentence)) {
        tokens[index - 1].endsSentence = true;
      }
    }
    tokens[tokens.length - 1].endsBlock = true;
  }

  // Das Textende ist immer eine Grenze.
  if (tokens.length) tokens[tokens.length - 1].endsBlock = true;
  return tokens;
}

/** Darf ein Abschnitt nach diesem Token enden? */
function isBoundary(token) {
  return Boolean(token && (token.endsSentence || token.endsBlock));
}

/**
 * Baut die Ausgangsaufteilung aus dem automatischen Zuschnitt.
 * @param {({text:string, type?:string}|string)[]|string} input Bloecke oder Text
 * @param {object} [options] wie bei `chunkBlocks`
 * @returns {Segmentation}
 */
export function createSegmentation(input, options = {}) {
  const blocks = asBlocks(input);
  const tokens = tokenize(blocks);
  if (!tokens.length) return { tokens: [], cuts: [] };

  const chunks = chunkBlocks(blocks, options);
  return { tokens, cuts: cutsFromChunks(chunks, tokens.length) };
}

/**
 * Uebersetzt die Wortanzahlen der Abschnitte in Token-Indizes.
 *
 * `chunkText` erhaelt den Inhalt unveraendert, deshalb genuegt das Zaehlen.
 * Sollte das wider Erwarten nicht aufgehen, werden nur die Schnitte
 * uebernommen, die im gueltigen Bereich liegen -- lieber eine gerade noch
 * brauchbare Aufteilung als ein Fehler.
 */
function cutsFromChunks(chunks, tokenCount) {
  const cuts = [0];
  let index = 0;
  for (let i = 0; i < chunks.length - 1; i += 1) {
    index += chunks[i].split(' ').length;
    if (index <= cuts[cuts.length - 1] || index >= tokenCount) break;
    cuts.push(index);
  }
  return cuts;
}

/**
 * Die Abschnitte als lesbare Objekte.
 * @param {Segmentation} state
 * @returns {{index:number, start:number, end:number, text:string, chars:number,
 *            words:number, endsAtSentence:boolean, endsAtBlock:boolean,
 *            endsAtBoundary:boolean}[]}
 */
export function segments(state) {
  const { tokens, cuts } = state;
  if (!tokens.length || !cuts.length) return [];

  return cuts.map((start, index) => {
    const end = index + 1 < cuts.length ? cuts[index + 1] : tokens.length;
    const text = tokens.slice(start, end).map((token) => token.text).join(' ');
    const last = tokens[end - 1];
    return {
      index,
      start,
      end,
      text,
      chars: text.length,
      words: end - start,
      endsAtSentence: Boolean(last && last.endsSentence),
      endsAtBlock: Boolean(last && last.endsBlock),
      endsAtBoundary: isBoundary(last),
    };
  });
}

/** Nur die Texte -- das, was am Ende zu Uebungen wird. */
export function segmentTexts(state) {
  return segments(state).map((segment) => segment.text);
}

/**
 * Verschiebt das Ende eines Abschnitts.
 *
 * Angesprochen wird der Schnitt ueber den Abschnitt, dessen Ende er ist:
 * `segmentIndex` 0 verschiebt die Grenze zwischen dem ersten und dem zweiten
 * Abschnitt. Das Ende des letzten Abschnitts ist das Textende und unbeweglich.
 *
 * @param {Segmentation} state
 * @param {number} segmentIndex
 * @param {-1|1} direction -1 = frueher beenden, 1 = spaeter beenden
 * @param {'word'|'sentence'} unit
 * @returns {Segmentation|null} `null`, wenn der Schritt nicht moeglich ist
 */
export function moveBoundary(state, segmentIndex, direction, unit = 'word') {
  const { tokens, cuts } = state;
  const cutIndex = segmentIndex + 1;
  if (cutIndex < 1 || cutIndex >= cuts.length) return null;
  if (direction !== 1 && direction !== -1) return null;

  // Beide Nachbarn muessen mindestens ein Token behalten.
  const lower = cuts[cutIndex - 1];
  const upper = cutIndex + 1 < cuts.length ? cuts[cutIndex + 1] : tokens.length;
  const current = cuts[cutIndex];

  let target;
  if (unit === 'sentence') {
    target = findBoundary(tokens, current, direction, lower, upper);
  } else {
    target = current + direction;
  }

  if (target === null || target <= lower || target >= upper) return null;

  const next = cuts.slice();
  next[cutIndex] = target;
  return { tokens, cuts: next };
}

/**
 * Naechster Token-Index in Laufrichtung, an dem ein Abschnitt enden darf --
 * ein Satzende oder das Ende eines Blocks.
 */
function findBoundary(tokens, from, direction, lower, upper) {
  for (let index = from + direction; index > lower && index < upper; index += direction) {
    if (isBoundary(tokens[index - 1])) return index;
  }
  return null;
}

/**
 * Teilt einen Abschnitt in zwei.
 *
 * Geteilt wird an der Satzgrenze, die der Mitte am naechsten liegt; gibt es im
 * Abschnitt keine, wird schlicht die Wortmitte genommen.
 *
 * @param {Segmentation} state
 * @param {number} segmentIndex
 * @returns {Segmentation|null}
 */
export function splitSegment(state, segmentIndex) {
  const list = segments(state);
  const segment = list[segmentIndex];
  if (!segment || segment.words < 2) return null;

  const middle = segment.start + Math.floor(segment.words / 2);
  let target = null;
  let bestDistance = Infinity;

  for (let index = segment.start + 1; index < segment.end; index += 1) {
    if (!isBoundary(state.tokens[index - 1])) continue;
    const distance = Math.abs(index - middle);
    if (distance < bestDistance) {
      bestDistance = distance;
      target = index;
    }
  }
  if (target === null) target = middle;
  if (target <= segment.start || target >= segment.end) return null;

  const cuts = state.cuts.slice();
  cuts.splice(segmentIndex + 1, 0, target);
  return { tokens: state.tokens, cuts };
}

/**
 * Legt einen Abschnitt mit dem folgenden zusammen.
 * @param {Segmentation} state
 * @param {number} segmentIndex
 * @returns {Segmentation|null}
 */
export function mergeWithNext(state, segmentIndex) {
  if (segmentIndex < 0 || segmentIndex + 1 >= state.cuts.length) return null;
  const cuts = state.cuts.slice();
  cuts.splice(segmentIndex + 1, 1);
  return { tokens: state.tokens, cuts };
}

/**
 * Prueft, ob die Aufteilung von der automatisch erzeugten abweicht -- die UI
 * blendet daran den Hinweis "von Hand angepasst" ein.
 * @param {Segmentation} state
 * @param {Segmentation} reference
 */
export function isModified(state, reference) {
  if (!reference) return false;
  if (state.cuts.length !== reference.cuts.length) return true;
  return state.cuts.some((cut, index) => cut !== reference.cuts[index]);
}

/**
 * Kennzahlen der aktuellen Aufteilung fuer die Anzeige.
 * @param {Segmentation} state
 */
export function describeSegmentation(state) {
  const list = segments(state);
  if (!list.length) {
    return { count: 0, shortest: 0, longest: 0, average: 0, endingAtBoundary: 0 };
  }

  const lengths = list.map((segment) => segment.chars);
  return {
    count: list.length,
    shortest: Math.min(...lengths),
    longest: Math.max(...lengths),
    average: Math.round(lengths.reduce((sum, value) => sum + value, 0) / lengths.length),
    endingAtBoundary: list.filter((segment) => segment.endsAtBoundary).length,
  };
}
