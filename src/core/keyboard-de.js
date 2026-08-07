/**
 * Deutsches QWERTZ-Layout (ISO, T1) als Datenmodell.
 *
 * Wird fuer zwei Dinge gebraucht:
 *  1. Schwaechenanalyse nach Hand, Finger und Reihe.
 *  2. Erkennung von Zeichen, die Shift, AltGr oder eine tote Taste brauchen.
 *
 * Bewusst nur QWERTZ -- andere Layouts sind ausdruecklich kein MVP-Ziel.
 */

export const HAND = { LEFT: 'left', RIGHT: 'right' };
export const ROW = {
  NUMBER: 'number',
  TOP: 'top',
  HOME: 'home',
  BOTTOM: 'bottom',
  SPACE: 'space',
};

/**
 * Finger-Kennungen im Zehnfingersystem.
 * l5 = linker kleiner Finger ... r5 = rechter kleiner Finger, t = Daumen.
 */
export const FINGERS = ['l5', 'l4', 'l3', 'l2', 't', 'r2', 'r3', 'r4', 'r5'];

export const FINGER_LABELS = {
  l5: 'Links klein', l4: 'Links Ring', l3: 'Links Mittel', l2: 'Links Zeige',
  t: 'Daumen',
  r2: 'Rechts Zeige', r3: 'Rechts Mittel', r4: 'Rechts Ring', r5: 'Rechts klein',
};

export const HAND_LABELS = { left: 'Linke Hand', right: 'Rechte Hand' };

export const ROW_LABELS = {
  number: 'Zahlenreihe', top: 'Obere Reihe', home: 'Grundreihe',
  bottom: 'Untere Reihe', space: 'Leertaste',
};

/**
 * Physische Tasten: [keyId, finger, reihe, basis, shift, altgr]
 * `null` bedeutet: auf dieser Ebene erzeugt die Taste kein Zeichen.
 */
const KEYS = [
  ['Backquote', 'l5', ROW.NUMBER, '^', '°', null],
  ['Digit1', 'l5', ROW.NUMBER, '1', '!', null],
  ['Digit2', 'l4', ROW.NUMBER, '2', '"', '²'],
  ['Digit3', 'l3', ROW.NUMBER, '3', '§', '³'],
  ['Digit4', 'l2', ROW.NUMBER, '4', '$', null],
  ['Digit5', 'l2', ROW.NUMBER, '5', '%', null],
  ['Digit6', 'r2', ROW.NUMBER, '6', '&', null],
  ['Digit7', 'r2', ROW.NUMBER, '7', '/', '{'],
  ['Digit8', 'r3', ROW.NUMBER, '8', '(', '['],
  ['Digit9', 'r4', ROW.NUMBER, '9', ')', ']'],
  ['Digit0', 'r5', ROW.NUMBER, '0', '=', '}'],
  ['Minus', 'r5', ROW.NUMBER, 'ß', '?', '\\'],
  ['Equal', 'r5', ROW.NUMBER, '´', '`', null],

  ['KeyQ', 'l5', ROW.TOP, 'q', 'Q', '@'],
  ['KeyW', 'l4', ROW.TOP, 'w', 'W', null],
  ['KeyE', 'l3', ROW.TOP, 'e', 'E', '€'],
  ['KeyR', 'l2', ROW.TOP, 'r', 'R', null],
  ['KeyT', 'l2', ROW.TOP, 't', 'T', null],
  ['KeyY', 'r2', ROW.TOP, 'z', 'Z', null],
  ['KeyU', 'r2', ROW.TOP, 'u', 'U', null],
  ['KeyI', 'r3', ROW.TOP, 'i', 'I', null],
  ['KeyO', 'r4', ROW.TOP, 'o', 'O', null],
  ['KeyP', 'r5', ROW.TOP, 'p', 'P', null],
  ['BracketLeft', 'r5', ROW.TOP, 'ü', 'Ü', null],
  ['BracketRight', 'r5', ROW.TOP, '+', '*', '~'],

  ['KeyA', 'l5', ROW.HOME, 'a', 'A', null],
  ['KeyS', 'l4', ROW.HOME, 's', 'S', null],
  ['KeyD', 'l3', ROW.HOME, 'd', 'D', null],
  ['KeyF', 'l2', ROW.HOME, 'f', 'F', null],
  ['KeyG', 'l2', ROW.HOME, 'g', 'G', null],
  ['KeyH', 'r2', ROW.HOME, 'h', 'H', null],
  ['KeyJ', 'r2', ROW.HOME, 'j', 'J', null],
  ['KeyK', 'r3', ROW.HOME, 'k', 'K', null],
  ['KeyL', 'r4', ROW.HOME, 'l', 'L', null],
  ['Semicolon', 'r5', ROW.HOME, 'ö', 'Ö', null],
  ['Quote', 'r5', ROW.HOME, 'ä', 'Ä', null],
  ['Backslash', 'r5', ROW.HOME, '#', "'", null],

  ['IntlBackslash', 'l5', ROW.BOTTOM, '<', '>', '|'],
  ['KeyZ', 'l5', ROW.BOTTOM, 'y', 'Y', null],
  ['KeyX', 'l4', ROW.BOTTOM, 'x', 'X', null],
  ['KeyC', 'l3', ROW.BOTTOM, 'c', 'C', null],
  ['KeyV', 'l2', ROW.BOTTOM, 'v', 'V', null],
  ['KeyB', 'l2', ROW.BOTTOM, 'b', 'B', null],
  ['KeyN', 'r2', ROW.BOTTOM, 'n', 'N', null],
  ['KeyM', 'r2', ROW.BOTTOM, 'm', 'M', 'µ'],
  ['Comma', 'r3', ROW.BOTTOM, ',', ';', null],
  ['Period', 'r4', ROW.BOTTOM, '.', ':', null],
  ['Slash', 'r5', ROW.BOTTOM, '-', '_', null],

  ['Space', 't', ROW.SPACE, ' ', ' ', null],
];

/** Tote Tasten des T1-Layouts: erzeugen erst zusammen mit der Folgetaste ein Zeichen. */
const DEAD_KEYS = new Set(['^', '´', '`']);

/**
 * Kombinierende Akzente -> Tastendruck fuer die tote Taste.
 * Deckt die Faelle ab, die in importierten Texten realistisch vorkommen
 * (Fremdwoerter, Zitate, Namen).
 */
const COMBINING_TO_DEAD = {
  '́': '´', // acute
  '̀': '`',      // grave
  '̂': '^',      // circumflex
};

function handOf(finger) {
  if (finger === 't') return HAND.LEFT; // Leertaste: linker Daumen als Konvention
  return finger.startsWith('l') ? HAND.LEFT : HAND.RIGHT;
}

/** @type {Map<string, {char:string,keyId:string,finger:string,hand:string,row:string,modifiers:string[],dead:boolean}>} */
const CHAR_MAP = new Map();

for (const [keyId, finger, row, base, shift, altgr] of KEYS) {
  const hand = handOf(finger);
  const add = (char, modifiers) => {
    if (char == null || CHAR_MAP.has(char)) return;
    CHAR_MAP.set(char, {
      char, keyId, finger, hand, row, modifiers,
      dead: DEAD_KEYS.has(char),
    });
  };
  add(base, []);
  add(shift, ['Shift']);
  add(altgr, ['AltGr']);
}

/** Alle vom Layout direkt erreichbaren Zeichen. */
export const SUPPORTED_CHARS = new Set(CHAR_MAP.keys());

/**
 * Beschreibt, wie ein Zeichen auf QWERTZ erzeugt wird.
 * @param {string} char einzelnes Zeichen
 * @returns {{char:string, keys:Array<object>, supported:boolean, needsShift:boolean,
 *            needsAltGr:boolean, needsDeadKey:boolean, hand:(string|null), finger:(string|null),
 *            row:(string|null)}}
 */
export function describeChar(char) {
  const direct = CHAR_MAP.get(char);
  if (direct) {
    return {
      char,
      keys: [direct],
      supported: true,
      needsShift: direct.modifiers.includes('Shift'),
      needsAltGr: direct.modifiers.includes('AltGr'),
      needsDeadKey: false,
      hand: direct.hand,
      finger: direct.finger,
      row: direct.row,
    };
  }

  // Akzentzeichen ueber tote Taste + Grundbuchstabe.
  const decomposed = typeof char === 'string' && char.normalize ? char.normalize('NFD') : char;
  if (decomposed && decomposed.length === 2 && COMBINING_TO_DEAD[decomposed[1]]) {
    const deadChar = COMBINING_TO_DEAD[decomposed[1]];
    const deadKey = CHAR_MAP.get(deadChar);
    const letter = CHAR_MAP.get(decomposed[0]) || CHAR_MAP.get(decomposed[0].toLowerCase());
    if (deadKey && letter) {
      const needsShift = /\p{Lu}/u.test(decomposed[0]) || deadKey.modifiers.includes('Shift');
      return {
        char,
        keys: [deadKey, letter],
        supported: true,
        needsShift,
        needsAltGr: false,
        needsDeadKey: true,
        hand: letter.hand,
        finger: letter.finger,
        row: letter.row,
      };
    }
  }

  return {
    char,
    keys: [],
    supported: false,
    needsShift: false,
    needsAltGr: false,
    needsDeadKey: false,
    hand: null,
    finger: null,
    row: null,
  };
}

/** Hand, die ein Zeichen tippt -- `null` wenn unbekannt. */
export function handOfChar(char) {
  return describeChar(char).hand;
}

/** Finger, der ein Zeichen tippt -- `null` wenn unbekannt. */
export function fingerOfChar(char) {
  return describeChar(char).finger;
}

/**
 * Sonderzeichen im Sinne der App: alles ausser Buchstaben, Ziffern und
 * Leerzeichen. Umlaute und Eszett zaehlen bewusst nicht dazu -- die sind
 * deutscher Alltag, keine Sonderfaelle.
 * @param {string} char
 */
export function isSpecialChar(char) {
  if (!char || char === ' ') return false;
  return !/[\p{L}\p{N}]/u.test(char);
}

/** Zeichen, die auf QWERTZ nur mit AltGr erreichbar sind. */
export function needsAltGr(char) {
  return describeChar(char).needsAltGr;
}

/**
 * Ueberblick ueber die Anforderungen eines Uebungstexts.
 * @param {string} text
 */
export function analyzeText(text) {
  const chars = Array.from(String(text || ''));
  const specials = new Set();
  const unsupported = new Set();
  let shiftCount = 0;
  let altGrCount = 0;
  let deadCount = 0;

  for (const ch of chars) {
    const info = describeChar(ch);
    if (!info.supported) unsupported.add(ch);
    if (info.needsShift) shiftCount += 1;
    if (info.needsAltGr) altGrCount += 1;
    if (info.needsDeadKey) deadCount += 1;
    if (isSpecialChar(ch)) specials.add(ch);
  }

  return {
    length: chars.length,
    specialChars: [...specials].sort(),
    unsupportedChars: [...unsupported].sort(),
    shiftCount,
    altGrCount,
    deadKeyCount: deadCount,
  };
}
