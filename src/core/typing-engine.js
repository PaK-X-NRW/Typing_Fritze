/**
 * Typing Engine -- reine Zustandsmaschine ohne DOM-Bezug.
 *
 * Die Engine kennt weder Events noch Tastatur-APIs. Die UI uebersetzt
 * Browser-Eingaben in `insert()` / `backspace()` und liest anschliessend
 * `getState()`. Dadurch ist die gesamte Logik in Node testbar.
 */

import { toCharArray } from './text.js';
import { computeMetrics } from './metrics.js';

/** @typedef {'pending'|'correct'|'incorrect'|'corrected'} SlotStatus */

export const DEFAULT_OPTIONS = {
  /** true = falsche Anschlaege blockieren den Cursor (Lernmodus). */
  blockOnError: false,
  /** false = Backspace wird ignoriert (Pruefungsmodus). */
  allowBackspace: true,
  /** Zeitquelle, in Tests ersetzbar. */
  now: () => Date.now(),
};

export class TypingEngine {
  /**
   * @param {string} text Uebungstext, bereits normalisiert (einzeilig)
   * @param {Partial<typeof DEFAULT_OPTIONS>} [options]
   */
  constructor(text, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.chars = toCharArray(text);
    this.listeners = new Set();
    this.reset();
  }

  reset() {
    /** @type {{expected:string, typed:(string|null), correct:boolean, hadError:boolean, firstAt:(number|null)}[]} */
    this.slots = this.chars.map((expected) => ({
      expected,
      typed: null,
      correct: false,
      hadError: false,
      firstAt: null,
    }));
    this.cursor = 0;
    this.startedAt = null;
    this.finishedAt = null;
    /** @type {Array<object>} vollstaendiges Anschlagsprotokoll fuer die Schwaechenanalyse */
    this.keystrokes = [];
    this.totalKeystrokes = 0;
    this.correctKeystrokes = 0;
    this.backspaces = 0;
    this.emit();
    return this;
  }

  /** Registriert einen Beobachter; liefert die Abmeldefunktion zurueck. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    if (!this.listeners || this.listeners.size === 0) return;
    const state = this.getState();
    for (const listener of this.listeners) listener(state);
  }

  get isFinished() {
    return this.finishedAt !== null;
  }

  get length() {
    return this.chars.length;
  }

  /** Aktuell erwartetes Zeichen oder `null` am Ende. */
  get expectedChar() {
    return this.cursor < this.chars.length ? this.chars[this.cursor] : null;
  }

  /**
   * Fuegt eine oder mehrere Eingaben ein. Mehrere Zeichen entstehen z. B. durch
   * tote Tasten (`´` + `e`) oder wenn die UI eine Komposition am Stueck liefert.
   * @param {string} input
   * @param {number} [timestamp]
   * @returns {number} Anzahl verarbeiteter Zeichen
   */
  insert(input, timestamp) {
    const chars = toCharArray(input);
    let handled = 0;
    for (const ch of chars) {
      if (this.insertChar(ch, timestamp)) handled += 1;
    }
    return handled;
  }

  /**
   * @param {string} char genau ein Zeichen
   * @param {number} [timestamp]
   * @returns {boolean} false, wenn die Eingabe verworfen wurde
   */
  insertChar(char, timestamp) {
    if (this.isFinished) return false;
    if (this.cursor >= this.chars.length) return false;
    if (!char) return false;

    const at = timestamp ?? this.options.now();
    if (this.startedAt === null) this.startedAt = at;

    const index = this.cursor;
    const slot = this.slots[index];
    const correct = char === slot.expected;

    this.totalKeystrokes += 1;
    if (correct) this.correctKeystrokes += 1;

    this.keystrokes.push({
      type: 'char',
      index,
      expected: slot.expected,
      typed: char,
      correct,
      prevExpected: index > 0 ? this.chars[index - 1] : null,
      at,
    });

    if (!correct && this.options.blockOnError) {
      // Cursor bleibt stehen; der Fehler ist protokolliert, die Position offen.
      slot.hadError = true;
      this.emit();
      return true;
    }

    slot.typed = char;
    slot.correct = correct;
    if (!correct) slot.hadError = true;
    if (slot.firstAt === null) slot.firstAt = at;
    this.cursor += 1;

    if (this.cursor >= this.chars.length) {
      this.finishedAt = at;
    }
    this.emit();
    return true;
  }

  /**
   * Nimmt die letzte Eingabe zurueck.
   * @param {number} [timestamp]
   * @returns {boolean}
   */
  backspace(timestamp) {
    if (!this.options.allowBackspace) return false;
    if (this.isFinished) return false;
    if (this.cursor === 0) return false;

    const at = timestamp ?? this.options.now();
    this.cursor -= 1;
    const slot = this.slots[this.cursor];
    this.keystrokes.push({
      type: 'backspace',
      index: this.cursor,
      expected: slot.expected,
      typed: slot.typed,
      correct: null,
      prevExpected: this.cursor > 0 ? this.chars[this.cursor - 1] : null,
      at,
    });
    slot.typed = null;
    slot.correct = false;
    // `hadError` bleibt bestehen: ein korrigierter Fehler war trotzdem ein Fehler.
    this.backspaces += 1;
    this.emit();
    return true;
  }

  /** Beendet die Sitzung vorzeitig (Abbruch durch die Nutzerin). */
  finish(timestamp) {
    if (this.isFinished) return this.getState();
    this.finishedAt = timestamp ?? this.options.now();
    this.emit();
    return this.getState();
  }

  /** Millisekunden zwischen erstem und letztem Anschlag. */
  elapsedMs(nowTs) {
    if (this.startedAt === null) return 0;
    const end = this.finishedAt ?? (nowTs ?? this.options.now());
    return Math.max(0, end - this.startedAt);
  }

  /** Positionen vor dem Cursor, die noch falsch belegt sind. */
  get uncorrectedErrors() {
    let count = 0;
    for (let i = 0; i < this.cursor; i += 1) {
      if (!this.slots[i].correct) count += 1;
    }
    return count;
  }

  /** Fehler, die per Backspace wieder ausgebessert wurden. */
  get correctedErrors() {
    let count = 0;
    for (let i = 0; i < this.cursor; i += 1) {
      const slot = this.slots[i];
      if (slot.hadError && slot.correct) count += 1;
    }
    return count;
  }

  /** @param {number} [nowTs] */
  getMetrics(nowTs) {
    return computeMetrics({
      typedChars: this.cursor,
      totalChars: this.chars.length,
      correctKeystrokes: this.correctKeystrokes,
      totalKeystrokes: this.totalKeystrokes,
      uncorrectedErrors: this.uncorrectedErrors,
      correctedErrors: this.correctedErrors,
      elapsedMs: this.elapsedMs(nowTs),
    });
  }

  /**
   * Status je Zeichen fuer die Darstellung.
   * @returns {SlotStatus[]}
   */
  getCharStatuses() {
    return this.slots.map((slot, index) => {
      if (index >= this.cursor) return 'pending';
      if (!slot.correct) return 'incorrect';
      return slot.hadError ? 'corrected' : 'correct';
    });
  }

  /**
   * Wortgrenzen des Uebungstexts (Trennung am Leerzeichen, das Leerzeichen
   * gehoert zum vorangehenden Wort).
   * @returns {{start:number, end:number, text:string}[]}
   */
  getWords() {
    if (this._words) return this._words;
    const words = [];
    let start = 0;
    for (let i = 0; i < this.chars.length; i += 1) {
      if (this.chars[i] === ' ') {
        words.push({ start, end: i, text: this.chars.slice(start, i).join('') });
        start = i + 1;
      }
    }
    if (start < this.chars.length) {
      words.push({ start, end: this.chars.length, text: this.chars.slice(start).join('') });
    }
    this._words = words;
    return words;
  }

  /**
   * Optionaler Wortvergleich: ein Wort gilt als falsch, sobald eine seiner
   * Positionen falsch belegt ist.
   * @returns {{start:number, end:number, text:string, status:'pending'|'active'|'correct'|'incorrect'}[]}
   */
  getWordStatuses() {
    return this.getWords().map((word) => {
      if (this.cursor <= word.start) return { ...word, status: 'pending' };
      let hasError = false;
      const limit = Math.min(word.end, this.cursor);
      for (let i = word.start; i < limit; i += 1) {
        if (!this.slots[i].correct) { hasError = true; break; }
      }
      if (this.cursor < word.end) {
        return { ...word, status: hasError ? 'incorrect' : 'active' };
      }
      return { ...word, status: hasError ? 'incorrect' : 'correct' };
    });
  }

  /** Vollstaendiger Zustand fuer die UI. */
  getState(nowTs) {
    return {
      text: this.chars.join(''),
      chars: this.chars,
      statuses: this.getCharStatuses(),
      cursor: this.cursor,
      total: this.chars.length,
      expectedChar: this.expectedChar,
      started: this.startedAt !== null,
      finished: this.isFinished,
      metrics: this.getMetrics(nowTs),
    };
  }

  /**
   * Ergebnis fuer Persistenz und Schwaechenanalyse.
   * @returns {{metrics:object, keystrokes:Array<object>, completed:boolean,
   *            startedAt:(number|null), endedAt:(number|null), backspaces:number}}
   */
  getResult() {
    return {
      metrics: this.getMetrics(),
      keystrokes: this.keystrokes.slice(),
      completed: this.cursor >= this.chars.length,
      startedAt: this.startedAt,
      endedAt: this.finishedAt,
      backspaces: this.backspaces,
    };
  }
}

export default TypingEngine;
