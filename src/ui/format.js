/**
 * Deutschsprachige Formatierung. Nutzt `Intl` mit Rueckfall, damit die App auch
 * dann laeuft, wenn eine Umgebung die Locale nicht kennt.
 */

const LOCALE = 'de-DE';

function safeFormat(factory, fallback) {
  try {
    return factory();
  } catch (error) {
    return fallback;
  }
}

export function number(value, digits = 0) {
  const num = Number(value) || 0;
  return safeFormat(
    () => new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(num),
    num.toFixed(digits),
  );
}

export function percent(ratio, digits = 1) {
  const value = (Number(ratio) || 0) * 100;
  return `${number(value, digits)} %`;
}

export function wpm(value) {
  return number(value, 1);
}

/** Dauer als "1 min 23 s" bzw. "45 s". */
export function duration(ms) {
  const totalSeconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes} min ${String(seconds).padStart(2, '0')} s`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
}

export function dateTime(isoString) {
  if (!isoString) return '--';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--';
  return safeFormat(
    () => new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(date),
    date.toISOString().slice(0, 16).replace('T', ' '),
  );
}

export function date(isoString) {
  if (!isoString) return '--';
  const value = new Date(isoString);
  if (Number.isNaN(value.getTime())) return '--';
  return safeFormat(
    () => new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' }).format(value),
    value.toISOString().slice(0, 10),
  );
}

/** Relative Angabe wie "vor 3 Tagen" -- faellt auf das Datum zurueck. */
export function relative(isoString) {
  if (!isoString) return '--';
  const value = new Date(isoString);
  if (Number.isNaN(value.getTime())) return '--';
  const diffMs = Date.now() - value.getTime();
  const units = [
    ['day', 86400000],
    ['hour', 3600000],
    ['minute', 60000],
  ];
  return safeFormat(() => {
    const formatter = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
    for (const [unit, ms] of units) {
      const amount = Math.round(diffMs / ms);
      if (Math.abs(amount) >= 1) return formatter.format(-amount, unit);
    }
    return 'gerade eben';
  }, date(isoString));
}

export function bytes(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '--';
  const units = ['B', 'kB', 'MB', 'GB'];
  let index = 0;
  let size = num;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index += 1; }
  return `${number(size, index === 0 ? 0 : 1)} ${units[index]}`;
}

/** Macht Leer- und Sonderzeichen in Auswertungen sichtbar. */
export function charLabel(char) {
  if (char === ' ') return '␣ (Leerzeichen)';
  if (char === '\n') return '⏎';
  if (char === '\t') return '⇥';
  return char;
}

/** Kurzform fuer Tabellen: nur das Zeichen, Leerzeichen als Symbol. */
export function charGlyph(char) {
  if (char === ' ') return '␣';
  return char;
}
