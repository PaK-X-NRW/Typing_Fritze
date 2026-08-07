/**
 * Kennzahlen einer Tippsitzung.
 *
 * Definitionen (auch in der README dokumentiert):
 *  - Ein "Wort" sind konventionell 5 Anschlaege inklusive Leerzeichen.
 *  - Brutto-WPM  = (getippte Zeichen / 5) / Minuten
 *  - Netto-WPM   = Brutto-WPM - (unkorrigierte Fehler / Minuten)
 *  - Accuracy    = korrekte Anschlaege / alle Anschlaege
 *
 * Die Accuracy zaehlt einen Fehler auch dann, wenn er spaeter per Backspace
 * korrigiert wurde. Die Netto-WPM bestrafen nur, was stehen geblieben ist.
 */

export const CHARS_PER_WORD = 5;

/**
 * Unterhalb dieser Zeitspanne wird keine Geschwindigkeit ausgewiesen.
 * Die ersten Anschlaege liegen sonst so dicht beieinander, dass die Anzeige
 * kurz vierstellige Werte zeigt -- richtig gerechnet, aber ohne Aussage.
 */
export const MIN_ELAPSED_MS = 400;

/** @param {number} ms @returns {number} Minuten, nie 0 */
function toMinutes(ms) {
  return Math.max(ms, 1) / 60000;
}

/**
 * @param {number} typedChars korrekt oder falsch belegte Positionen
 * @param {number} elapsedMs
 */
export function grossWpm(typedChars, elapsedMs) {
  if (!elapsedMs || elapsedMs < MIN_ELAPSED_MS || typedChars <= 0) return 0;
  return typedChars / CHARS_PER_WORD / toMinutes(elapsedMs);
}

/**
 * @param {number} typedChars
 * @param {number} uncorrectedErrors am Ende noch falsche Positionen
 * @param {number} elapsedMs
 */
export function netWpm(typedChars, uncorrectedErrors, elapsedMs) {
  if (!elapsedMs || elapsedMs < MIN_ELAPSED_MS || typedChars <= 0) return 0;
  const penalty = uncorrectedErrors / toMinutes(elapsedMs);
  return Math.max(0, grossWpm(typedChars, elapsedMs) - penalty);
}

/**
 * @param {number} correctKeystrokes
 * @param {number} totalKeystrokes
 * @returns {number} 0..1
 */
export function accuracy(correctKeystrokes, totalKeystrokes) {
  if (!totalKeystrokes) return 1;
  return Math.max(0, Math.min(1, correctKeystrokes / totalKeystrokes));
}

/**
 * Bringt Rohzaehler in die Form, die UI und Persistenz erwarten.
 * @param {{typedChars:number, totalChars:number, correctKeystrokes:number,
 *          totalKeystrokes:number, uncorrectedErrors:number, correctedErrors:number,
 *          elapsedMs:number}} counters
 */
export function computeMetrics(counters) {
  const {
    typedChars = 0,
    totalChars = 0,
    correctKeystrokes = 0,
    totalKeystrokes = 0,
    uncorrectedErrors = 0,
    correctedErrors = 0,
    elapsedMs = 0,
  } = counters;

  const gross = grossWpm(typedChars, elapsedMs);
  return {
    elapsedMs,
    typedChars,
    totalChars,
    totalKeystrokes,
    correctKeystrokes,
    errors: totalKeystrokes - correctKeystrokes,
    uncorrectedErrors,
    correctedErrors,
    wpm: round(gross, 1),
    netWpm: round(netWpm(typedChars, uncorrectedErrors, elapsedMs), 1),
    accuracy: round(accuracy(correctKeystrokes, totalKeystrokes), 4),
    errorRate: round(totalKeystrokes ? (totalKeystrokes - correctKeystrokes) / totalKeystrokes : 0, 4),
    progress: round(totalChars ? typedChars / totalChars : 0, 4),
  };
}

/** @param {number} value @param {number} digits */
export function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
}

/** Formatiert Millisekunden als `m:ss`. */
export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
