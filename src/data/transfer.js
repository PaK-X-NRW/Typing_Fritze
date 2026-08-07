/**
 * Export und Import von Nutzerdaten als JSON.
 *
 * Das Exportformat ist in `docs/EXPORT-FORMAT.md` beschrieben und ist zugleich
 * das interne Datenmodell -- es gibt keine zweite Serialisierung, die
 * auseinanderlaufen koennte.
 *
 * Der Import ist bewusst nachsichtig: fehlende Felder werden ergaenzt, kaputte
 * Datensaetze uebersprungen und gemeldet, aeltere Modellversionen ueber eine
 * Migrationskette gehoben. Ein unvollstaendiger Export soll nie den ganzen
 * Vorgang scheitern lassen.
 *
 * Diese Datei kennt kein DOM und keine IndexedDB-Details -- sie arbeitet auf
 * Repositories und einfachen Objekten und ist damit testbar.
 */

import { MODEL_VERSION, STORES, NORMALIZERS, normalizeSettings } from './schema.js';
import { prefixedId } from '../core/ids.js';
import * as db from './db.js';
import { profileRepo, settingsRepo } from './repositories.js';

export const EXPORT_FORMAT = 'typing-fritze-export';
export const APP_VERSION = '1.0.0';

/** Reihenfolge der Sammlungen im Exportdokument. */
export const COLLECTIONS = [
  STORES.profiles, STORES.sources, STORES.lessons,
  STORES.exercises, STORES.sessions, STORES.progress, STORES.weakness,
];

export class TransferError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'TransferError';
    this.details = details;
  }
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

/**
 * @param {{profileIds?:string[], includeSessions?:boolean, includeSources?:boolean,
 *          includeSettings?:boolean}} [options]
 * @returns {Promise<object>} Exportdokument
 */
export async function buildExport(options = {}) {
  const includeSessions = options.includeSessions !== false;
  const includeSources = options.includeSources !== false;
  const includeSettings = options.includeSettings !== false;

  const allProfiles = await profileRepo.list();
  const profiles = options.profileIds && options.profileIds.length
    ? allProfiles.filter((profile) => options.profileIds.includes(profile.id))
    : allProfiles;
  const profileIds = new Set(profiles.map((profile) => profile.id));

  const belongs = (record) => record && profileIds.has(record.profileId);

  const [sources, lessons, exercises, sessions, progress, weakness] = await Promise.all([
    db.getAll(STORES.sources),
    db.getAll(STORES.lessons),
    db.getAll(STORES.exercises),
    includeSessions ? db.getAll(STORES.sessions) : Promise.resolve([]),
    db.getAll(STORES.progress),
    db.getAll(STORES.weakness),
  ]);

  const document = {
    format: EXPORT_FORMAT,
    modelVersion: MODEL_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    profiles,
    sources: includeSources ? sources.filter(belongs) : [],
    lessons: lessons.filter(belongs),
    exercises: exercises.filter(belongs),
    sessions: sessions.filter(belongs),
    progress: progress.filter(belongs),
    weakness: weakness.filter((record) => profileIds.has(record.profileId || record.id)),
  };

  if (includeSettings) {
    const settings = await settingsRepo.get();
    // Der aktive Profilverweis waere auf dem Zielgeraet sinnlos.
    document.settings = { ...settings, activeProfileId: null };
  }

  return document;
}

/** Dateiname mit Datum, damit mehrere Exporte nebeneinander liegen koennen. */
export function suggestFileName(prefix = 'typing-fritze') {
  const date = new Date().toISOString().slice(0, 10);
  return `${prefix}-export-${date}.json`;
}

/* ------------------------------------------------------------------ */
/* Migration aelterer Exportdokumente                                  */
/* ------------------------------------------------------------------ */

/**
 * Migrationen des Dokumentmodells. Schluessel = Zielversion.
 * Beim Wechsel auf MODEL_VERSION 2 kommt hier `2(doc) {...}` dazu.
 * @type {Record<number, (doc:object)=>object>}
 */
const DOCUMENT_MIGRATIONS = {};

/**
 * Hebt ein Exportdokument auf die aktuelle Modellversion.
 * @param {object} document
 * @returns {{document:object, warnings:string[]}}
 */
export function migrateExportDocument(document) {
  const warnings = [];
  let result = { ...document };
  let version = Number(result.modelVersion);

  if (!Number.isFinite(version) || version < 1) {
    warnings.push('Die Datei nennt keine Modellversion. Sie wird als Version 1 gelesen.');
    version = 1;
  }

  if (version > MODEL_VERSION) {
    warnings.push(
      `Die Datei stammt aus einer neueren App-Version (Modell ${version}, hier ${MODEL_VERSION}). `
      + 'Der Import wird versucht, unbekannte Felder werden ignoriert.',
    );
    return { document: result, warnings };
  }

  while (version < MODEL_VERSION) {
    version += 1;
    const migration = DOCUMENT_MIGRATIONS[version];
    if (!migration) {
      warnings.push(`Fuer Modellversion ${version} gibt es keine Migration -- die Daten werden unveraendert uebernommen.`);
      continue;
    }
    result = migration(result);
  }
  result.modelVersion = MODEL_VERSION;
  return { document: result, warnings };
}

/* ------------------------------------------------------------------ */
/* Pruefung                                                            */
/* ------------------------------------------------------------------ */

/**
 * Prueft ein geparstes Exportdokument, ohne etwas zu schreiben.
 * @param {unknown} input
 * @returns {{ok:boolean, errors:string[], warnings:string[], counts:object, document:(object|null)}}
 */
export function inspectExportDocument(input) {
  const errors = [];
  const warnings = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['Die Datei enthaelt kein Objekt im erwarteten Format.'], warnings, counts: {}, document: null };
  }
  if (input.format && input.format !== EXPORT_FORMAT) {
    warnings.push(`Unerwartete Formatkennung "${input.format}". Der Import wird trotzdem versucht.`);
  }
  if (!Array.isArray(input.profiles) || input.profiles.length === 0) {
    errors.push('Die Datei enthaelt keine Profile. Ein Import ohne Profil ist nicht moeglich.');
  }

  const migrated = migrateExportDocument(input);
  warnings.push(...migrated.warnings);

  const counts = {};
  for (const collection of COLLECTIONS) {
    const value = migrated.document[collection];
    if (value === undefined) {
      counts[collection] = 0;
      continue;
    }
    if (!Array.isArray(value)) {
      warnings.push(`Feld "${collection}" ist keine Liste und wird ignoriert.`);
      counts[collection] = 0;
      continue;
    }
    counts[collection] = value.length;
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    counts,
    document: errors.length === 0 ? migrated.document : null,
  };
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

/**
 * Bereitet die Datensaetze eines Exportdokuments fuer das Schreiben vor.
 *
 * Modus `new` (Voreinstellung) vergibt durchgaengig neue IDs und legt die
 * Daten als zusaetzliche Profile an -- damit kann ein Import nie vorhandene
 * Daten ueberschreiben. Modus `merge` behaelt die IDs bei und ersetzt
 * gleichnamige Datensaetze; das ist der Weg, ein Geraet wiederherzustellen.
 *
 * @param {object} document bereits migriertes Dokument
 * @param {{mode?:'new'|'merge', existingProfileNames?:string[]}} [options]
 * @returns {{records:Record<string, object[]>, warnings:string[], skipped:number, idMap:Record<string,string>}}
 */
export function prepareImport(document, options = {}) {
  const mode = options.mode === 'merge' ? 'merge' : 'new';
  const existingNames = new Set(options.existingProfileNames || []);
  const warnings = [];
  let skipped = 0;

  /** @type {Record<string,string>} alte ID -> neue ID */
  const idMap = {};
  const remap = (oldId, prefix) => {
    if (!oldId) return null;
    if (mode === 'merge') return oldId;
    if (!idMap[oldId]) idMap[oldId] = prefixedId(prefix);
    return idMap[oldId];
  };

  const prefixes = {
    [STORES.profiles]: 'prf',
    [STORES.sources]: 'src',
    [STORES.lessons]: 'lsn',
    [STORES.exercises]: 'exc',
    [STORES.sessions]: 'ses',
  };

  // Erst alle IDs registrieren, damit Querverweise in beliebiger Reihenfolge
  // aufgeloest werden koennen.
  for (const collection of [STORES.profiles, STORES.sources, STORES.lessons, STORES.exercises, STORES.sessions]) {
    for (const record of asArray(document[collection])) {
      if (record && typeof record.id === 'string') remap(record.id, prefixes[collection]);
    }
  }

  const records = {};
  for (const collection of COLLECTIONS) records[collection] = [];

  // Profile
  for (const raw of asArray(document[STORES.profiles])) {
    const normalized = NORMALIZERS[STORES.profiles](raw);
    if (!normalized) { skipped += 1; continue; }
    normalized.id = remap(raw.id, 'prf') || normalized.id;
    if (mode === 'new') {
      let name = normalized.name;
      if (existingNames.has(name)) {
        let suffix = 2;
        while (existingNames.has(`${normalized.name} (${suffix})`)) suffix += 1;
        name = `${normalized.name} (${suffix})`;
        warnings.push(`Profilname "${normalized.name}" existiert bereits und wurde zu "${name}".`);
      }
      existingNames.add(name);
      normalized.name = name;
    }
    records[STORES.profiles].push(normalized);
  }

  const knownProfileIds = new Set(records[STORES.profiles].map((profile) => profile.id));
  const mapProfile = (oldId) => {
    const mapped = remap(oldId, 'prf');
    return mapped && knownProfileIds.has(mapped) ? mapped : null;
  };

  const linkedCollections = [STORES.sources, STORES.lessons, STORES.exercises, STORES.sessions, STORES.progress];

  for (const collection of linkedCollections) {
    for (const raw of asArray(document[collection])) {
      const profileId = mapProfile(raw && raw.profileId);
      if (!profileId) {
        skipped += 1;
        continue;
      }
      const remapped = { ...raw, profileId };
      if (raw.id && collection !== STORES.progress) remapped.id = remap(raw.id, prefixes[collection] || 'rec');
      if (raw.sourceId) remapped.sourceId = remap(raw.sourceId, 'src');
      if (raw.lessonId) remapped.lessonId = remap(raw.lessonId, 'lsn');
      if (raw.exerciseId) remapped.exerciseId = remap(raw.exerciseId, 'exc');
      if (Array.isArray(raw.exerciseIds)) {
        remapped.exerciseIds = raw.exerciseIds.map((id) => remap(id, 'exc')).filter(Boolean);
      }
      if (collection === STORES.progress) delete remapped.id; // wird aus Profil+Uebung neu gebildet

      const normalized = NORMALIZERS[collection](remapped, profileId);
      if (!normalized) { skipped += 1; continue; }
      records[collection].push(normalized);
    }
  }

  // Schwaechenprofile haengen direkt am Profil.
  for (const raw of asArray(document[STORES.weakness])) {
    const profileId = mapProfile((raw && raw.profileId) || (raw && raw.id));
    if (!profileId) { skipped += 1; continue; }
    const normalized = NORMALIZERS[STORES.weakness]({ ...raw, id: profileId, profileId }, profileId);
    if (!normalized) { skipped += 1; continue; }
    records[STORES.weakness].push(normalized);
  }

  if (skipped > 0) {
    warnings.push(`${skipped} Datensaetze wurden uebersprungen, weil sie unvollstaendig waren oder zu keinem Profil gehoeren.`);
  }

  return { records, warnings, skipped, idMap };
}

/**
 * Schreibt ein geprueftes Exportdokument in die lokale Datenbank.
 * @param {object} rawDocument geparstes JSON
 * @param {{mode?:'new'|'merge', importSettings?:boolean, activateFirstProfile?:boolean}} [options]
 * @returns {Promise<{counts:object, warnings:string[], profiles:object[]}>}
 */
export async function importExport(rawDocument, options = {}) {
  const inspection = inspectExportDocument(rawDocument);
  if (!inspection.ok || !inspection.document) {
    throw new TransferError(inspection.errors.join(' ') || 'Die Datei konnte nicht gelesen werden.', inspection);
  }

  const existingProfiles = await profileRepo.list();
  const prepared = prepareImport(inspection.document, {
    mode: options.mode,
    existingProfileNames: existingProfiles.map((profile) => profile.name),
  });

  const counts = {};
  for (const collection of COLLECTIONS) {
    const items = prepared.records[collection];
    counts[collection] = items.length;
    if (items.length) await db.putMany(collection, items);
  }

  const warnings = [...inspection.warnings, ...prepared.warnings];

  if (options.importSettings && inspection.document.settings) {
    // Der aktive Profilverweis und die Satz-ID bleiben lokal bestimmt.
    const { activeProfileId, id, updatedAt, ...incoming } = normalizeSettings(inspection.document.settings);
    await settingsRepo.update(incoming);
    warnings.push('Die App-Einstellungen aus der Datei wurden uebernommen.');
  }

  const importedProfiles = prepared.records[STORES.profiles];
  if (options.activateFirstProfile !== false && importedProfiles.length) {
    await settingsRepo.update({ activeProfileId: importedProfiles[0].id });
  }

  return { counts, warnings, profiles: importedProfiles };
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}
