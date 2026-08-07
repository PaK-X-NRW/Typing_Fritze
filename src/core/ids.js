/**
 * Stabile, exportierbare IDs.
 *
 * Bewusst ohne Abhaengigkeiten: `crypto.randomUUID` ist erst ab Safari 15.4
 * verfuegbar, `crypto.getRandomValues` deutlich laenger. Der letzte Fallback
 * ist nur fuer sehr alte Umgebungen gedacht und wird nie zur Erzeugung von
 * Sicherheitsmerkmalen verwendet -- IDs sind hier reine Datenbankschluessel.
 */

const HEX = [];
for (let i = 0; i < 256; i += 1) HEX.push((i + 0x100).toString(16).slice(1));

function randomBytes(length) {
  const buffer = new Uint8Array(length);
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(buffer);
    return buffer;
  }
  for (let i = 0; i < length; i += 1) {
    buffer[i] = Math.floor(Math.random() * 256);
  }
  return buffer;
}

/** @returns {string} UUID v4 */
export function uuid() {
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return (
    HEX[b[0]] + HEX[b[1]] + HEX[b[2]] + HEX[b[3]] + '-' +
    HEX[b[4]] + HEX[b[5]] + '-' +
    HEX[b[6]] + HEX[b[7]] + '-' +
    HEX[b[8]] + HEX[b[9]] + '-' +
    HEX[b[10]] + HEX[b[11]] + HEX[b[12]] + HEX[b[13]] + HEX[b[14]] + HEX[b[15]]
  );
}

/**
 * ID mit sprechendem Praefix, z. B. `ex_1a2b...`. Erleichtert das Lesen von
 * Exportdateien, ohne die Eindeutigkeit zu schwaechen.
 * @param {string} prefix
 */
export function prefixedId(prefix) {
  return `${prefix}_${uuid().replace(/-/g, '').slice(0, 20)}`;
}

/** Deterministischer Schluessel fuer Fortschrittsdatensaetze. */
export function progressKey(profileId, exerciseId) {
  return `${profileId}::${exerciseId}`;
}
