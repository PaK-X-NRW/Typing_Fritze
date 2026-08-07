/**
 * Datenmodell der Anwendung.
 *
 * Alle Entitaeten sind einfache JSON-Objekte -- das ist zugleich das
 * Exportformat. Fabrikfunktionen setzen Pflichtfelder, `normalize*`-Funktionen
 * reparieren fremde oder aeltere Daten beim Import.
 *
 * Zwei Versionsnummern, bewusst getrennt:
 *  - DB_VERSION    (siehe db.js) beschreibt die Struktur der IndexedDB.
 *  - MODEL_VERSION beschreibt die Form der Dokumente und damit das Exportformat.
 */

import { prefixedId, progressKey } from '../core/ids.js';
import { createEmptyWeakness, normalizeWeakness } from '../core/weakness.js';
import { CHUNK_SIZE_LIMITS, DEFAULT_CHUNK_RATIO } from '../core/text.js';

/** Version des Dokumentmodells / Exportformats. */
export const MODEL_VERSION = 1;

/** Name der Object Stores. Wird von db.js und den Repositories geteilt. */
export const STORES = {
  profiles: 'profiles',
  sources: 'sources',
  lessons: 'lessons',
  exercises: 'exercises',
  sessions: 'sessions',
  progress: 'progress',
  weakness: 'weakness',
  settings: 'settings',
};

/** Schluessel des einen globalen Einstellungsdatensatzes. */
export const APP_SETTINGS_ID = 'app';

/** Uebungsarten, die der Generator erzeugt. */
export const EXERCISE_KINDS = {
  FULLTEXT: 'fulltext',
  SNIPPET: 'snippet',
  WORDS: 'words',
  CHARS: 'chars',
  SPECIAL: 'special',
};

export const EXERCISE_KIND_LABELS = {
  fulltext: 'Volltext',
  snippet: 'Kurzabschnitt',
  words: 'Wortdrill',
  chars: 'Zeichendrill',
  special: 'Sonderzeichen',
};

const now = () => new Date().toISOString();

/* ------------------------------------------------------------------ */
/* UserProfile                                                         */
/* ------------------------------------------------------------------ */

/**
 * @param {{name?:string, id?:string, note?:string, preferences?:object}} [input]
 */
export function createProfile(input = {}) {
  const timestamp = now();
  return {
    id: input.id || prefixedId('prf'),
    modelVersion: MODEL_VERSION,
    name: (input.name || 'Neues Profil').trim().slice(0, 80),
    note: input.note || '',
    createdAt: input.createdAt || timestamp,
    updatedAt: timestamp,
    preferences: {
      blockOnError: false,
      allowBackspace: true,
      showWordHighlight: true,
      ...(input.preferences || {}),
    },
  };
}

export function normalizeProfile(input) {
  if (!input || typeof input !== 'object') return null;
  const profile = createProfile({
    id: typeof input.id === 'string' ? input.id : undefined,
    name: typeof input.name === 'string' ? input.name : 'Importiertes Profil',
    note: typeof input.note === 'string' ? input.note : '',
    preferences: input.preferences,
    createdAt: input.createdAt,
  });
  profile.updatedAt = input.updatedAt || profile.updatedAt;
  return profile;
}

/* ------------------------------------------------------------------ */
/* ImportedSource                                                      */
/* ------------------------------------------------------------------ */

/**
 * Rohquelle eines Imports plus das normalisierte Dokument.
 * `document.blocks` ist das interne Normalformat, in das der Markdown-Parser
 * uebersetzt -- JSON-Importe landen in derselben Form.
 */
export function createSource(input = {}) {
  return {
    id: input.id || prefixedId('src'),
    modelVersion: MODEL_VERSION,
    profileId: input.profileId || null,
    title: (input.title || 'Ohne Titel').trim().slice(0, 160),
    format: input.format || 'text',
    originalFileName: input.originalFileName || '',
    importedAt: input.importedAt || now(),
    language: input.language || 'unknown',
    stats: {
      chars: 0, words: 0, sentences: 0, blocks: 0,
      ...(input.stats || {}),
    },
    document: input.document || { title: input.title || '', blocks: [] },
    rawText: typeof input.rawText === 'string' ? input.rawText : '',
  };
}

export function normalizeSource(input, profileId) {
  if (!input || typeof input !== 'object') return null;
  const document = input.document && Array.isArray(input.document.blocks)
    ? input.document
    : { title: input.title || '', blocks: [] };
  return createSource({
    ...input,
    profileId: input.profileId || profileId || null,
    document,
  });
}

/* ------------------------------------------------------------------ */
/* Lesson                                                              */
/* ------------------------------------------------------------------ */

export function createLesson(input = {}) {
  const timestamp = now();
  return {
    id: input.id || prefixedId('lsn'),
    modelVersion: MODEL_VERSION,
    profileId: input.profileId || null,
    sourceId: input.sourceId || null,
    title: (input.title || 'Lektion').trim().slice(0, 160),
    description: input.description || '',
    kind: input.kind || EXERCISE_KINDS.FULLTEXT,
    generator: input.generator || { mode: EXERCISE_KINDS.FULLTEXT, options: {} },
    exerciseIds: Array.isArray(input.exerciseIds) ? input.exerciseIds.slice() : [],
    createdAt: input.createdAt || timestamp,
    updatedAt: timestamp,
  };
}

export function normalizeLesson(input, profileId) {
  if (!input || typeof input !== 'object') return null;
  return createLesson({ ...input, profileId: input.profileId || profileId || null });
}

/* ------------------------------------------------------------------ */
/* Exercise                                                            */
/* ------------------------------------------------------------------ */

export function createExercise(input = {}) {
  return {
    id: input.id || prefixedId('exc'),
    modelVersion: MODEL_VERSION,
    profileId: input.profileId || null,
    lessonId: input.lessonId || null,
    sourceId: input.sourceId || null,
    order: Number.isFinite(input.order) ? input.order : 0,
    title: (input.title || 'Uebung').trim().slice(0, 160),
    kind: input.kind || EXERCISE_KINDS.FULLTEXT,
    text: typeof input.text === 'string' ? input.text : '',
    stats: {
      chars: 0, words: 0, specialChars: [], unsupportedChars: [],
      shiftCount: 0, altGrCount: 0, deadKeyCount: 0,
      ...(input.stats || {}),
    },
    createdAt: input.createdAt || now(),
  };
}

export function normalizeExercise(input, profileId) {
  if (!input || typeof input !== 'object') return null;
  if (typeof input.text !== 'string' || !input.text.trim()) return null;
  return createExercise({ ...input, profileId: input.profileId || profileId || null });
}

/* ------------------------------------------------------------------ */
/* TypingSession                                                       */
/* ------------------------------------------------------------------ */

/**
 * Eine abgeschlossene oder abgebrochene Tippsitzung.
 *
 * Das vollstaendige Anschlagsprotokoll wird bewusst NICHT gespeichert: es
 * waechst linear mit der Tippmenge und Safari raeumt grosszuegige Kontingente
 * gern wieder ab. Gespeichert wird die daraus abgeleitete Schwaechenauswertung
 * plus eine gedeckelte Fehlerliste.
 */
export function createSession(input = {}) {
  return {
    id: input.id || prefixedId('ses'),
    modelVersion: MODEL_VERSION,
    profileId: input.profileId || null,
    exerciseId: input.exerciseId || null,
    lessonId: input.lessonId || null,
    startedAt: input.startedAt || now(),
    endedAt: input.endedAt || now(),
    durationMs: Number(input.durationMs) || 0,
    completed: Boolean(input.completed),
    metrics: {
      wpm: 0, netWpm: 0, accuracy: 1, errors: 0, uncorrectedErrors: 0,
      correctedErrors: 0, typedChars: 0, totalChars: 0, totalKeystrokes: 0,
      correctKeystrokes: 0, errorRate: 0, progress: 0, elapsedMs: 0,
      ...(input.metrics || {}),
    },
    weakness: normalizeWeakness(input.weakness),
    errorSamples: Array.isArray(input.errorSamples) ? input.errorSamples.slice(0, 50) : [],
    engineOptions: input.engineOptions || {},
  };
}

export function normalizeSession(input, profileId) {
  if (!input || typeof input !== 'object') return null;
  return createSession({ ...input, profileId: input.profileId || profileId || null });
}

/* ------------------------------------------------------------------ */
/* ProgressSnapshot                                                    */
/* ------------------------------------------------------------------ */

/** Maximale Laenge der Verlaufsliste je Uebung. */
export const PROGRESS_HISTORY_LIMIT = 60;

export function createProgress(input = {}) {
  const profileId = input.profileId || null;
  const exerciseId = input.exerciseId || null;
  return {
    id: input.id || (profileId && exerciseId ? progressKey(profileId, exerciseId) : prefixedId('prg')),
    modelVersion: MODEL_VERSION,
    profileId,
    exerciseId,
    lessonId: input.lessonId || null,
    attempts: Number(input.attempts) || 0,
    completedAttempts: Number(input.completedAttempts) || 0,
    firstAt: input.firstAt || null,
    lastAt: input.lastAt || null,
    totalTimeMs: Number(input.totalTimeMs) || 0,
    bestWpm: Number(input.bestWpm) || 0,
    bestNetWpm: Number(input.bestNetWpm) || 0,
    bestAccuracy: Number(input.bestAccuracy) || 0,
    lastWpm: Number(input.lastWpm) || 0,
    lastNetWpm: Number(input.lastNetWpm) || 0,
    lastAccuracy: Number(input.lastAccuracy) || 0,
    history: Array.isArray(input.history) ? input.history.slice(-PROGRESS_HISTORY_LIMIT) : [],
  };
}

export function normalizeProgress(input, profileId) {
  if (!input || typeof input !== 'object') return null;
  const record = createProgress({ ...input, profileId: input.profileId || profileId || null });
  if (!record.profileId || !record.exerciseId) return null;
  record.id = progressKey(record.profileId, record.exerciseId);
  return record;
}

/**
 * Verrechnet eine Sitzung in den Fortschrittsdatensatz einer Uebung.
 * @param {object|null} existing
 * @param {object} session
 */
export function applySessionToProgress(existing, session) {
  const record = createProgress(existing || {
    profileId: session.profileId,
    exerciseId: session.exerciseId,
    lessonId: session.lessonId,
  });
  const m = session.metrics || {};

  record.attempts += 1;
  if (session.completed) record.completedAttempts += 1;
  record.firstAt = record.firstAt || session.startedAt;
  record.lastAt = session.endedAt;
  record.totalTimeMs += Number(session.durationMs) || 0;
  record.lastWpm = Number(m.wpm) || 0;
  record.lastNetWpm = Number(m.netWpm) || 0;
  record.lastAccuracy = Number(m.accuracy) || 0;

  // Bestwerte nur aus vollstaendig getippten Durchlaeufen -- sonst waere ein
  // schneller Abbruch nach drei Zeichen der neue Rekord.
  if (session.completed) {
    record.bestWpm = Math.max(record.bestWpm, record.lastWpm);
    record.bestNetWpm = Math.max(record.bestNetWpm, record.lastNetWpm);
    record.bestAccuracy = Math.max(record.bestAccuracy, record.lastAccuracy);
  }

  record.history.push({
    at: session.endedAt,
    wpm: record.lastWpm,
    netWpm: record.lastNetWpm,
    accuracy: record.lastAccuracy,
    completed: Boolean(session.completed),
  });
  if (record.history.length > PROGRESS_HISTORY_LIMIT) {
    record.history = record.history.slice(-PROGRESS_HISTORY_LIMIT);
  }
  return record;
}

/* ------------------------------------------------------------------ */
/* WeaknessProfile                                                     */
/* ------------------------------------------------------------------ */

export function createWeaknessProfile(input = {}) {
  const base = createEmptyWeakness();
  const merged = normalizeWeakness(input);
  return {
    id: input.id || input.profileId || prefixedId('wkn'),
    modelVersion: MODEL_VERSION,
    profileId: input.profileId || input.id || null,
    updatedAt: input.updatedAt || now(),
    keys: merged.keys || base.keys,
    hands: merged.hands || base.hands,
    fingers: merged.fingers || base.fingers,
    rows: merged.rows || base.rows,
    bigrams: merged.bigrams || base.bigrams,
    specials: merged.specials || base.specials,
    totals: merged.totals || base.totals,
  };
}

export function normalizeWeaknessProfile(input, profileId) {
  if (!input || typeof input !== 'object') return null;
  const record = createWeaknessProfile({ ...input, profileId: input.profileId || profileId || null });
  if (!record.profileId) return null;
  record.id = record.profileId;
  return record;
}

/* ------------------------------------------------------------------ */
/* AppSettings                                                         */
/* ------------------------------------------------------------------ */

export function createSettings(input = {}) {
  return {
    id: APP_SETTINGS_ID,
    modelVersion: MODEL_VERSION,
    activeProfileId: input.activeProfileId || null,
    theme: ['system', 'light', 'dark'].includes(input.theme) ? input.theme : 'system',
    fontSize: ['s', 'm', 'l', 'xl'].includes(input.fontSize) ? input.fontSize : 'm',
    blockOnError: Boolean(input.blockOnError),
    allowBackspace: input.allowBackspace === undefined ? true : Boolean(input.allowBackspace),
    showWordHighlight: input.showWordHighlight === undefined ? true : Boolean(input.showWordHighlight),
    showLiveMetrics: input.showLiveMetrics === undefined ? true : Boolean(input.showLiveMetrics),
    exerciseMaxChars: clampNumber(input.exerciseMaxChars, CHUNK_SIZE_LIMITS.fulltext.min, CHUNK_SIZE_LIMITS.fulltext.max, 320),
    snippetMaxChars: clampNumber(input.snippetMaxChars, CHUNK_SIZE_LIMITS.snippet.min, CHUNK_SIZE_LIMITS.snippet.max, 110),
    /** Sollen beide Laengen im festen Verhaeltnis zueinander bleiben? */
    linkChunkSizes: input.linkChunkSizes === undefined ? true : Boolean(input.linkChunkSizes),
    chunkRatio: clampRatio(input.chunkRatio),
    /**
     * `word`: die Zeichengrenze ist hart.
     * `sentence`: sie ist ein Richtwert, der Abschnitt endet am naechsten Satzende.
     */
    chunkBoundary: input.chunkBoundary === 'sentence' ? 'sentence' : 'word',
    /** Jeder Absatz (jede Leerzeile) wird ein eigener Abschnitt. */
    chunkBreakAtBlocks: Boolean(input.chunkBreakAtBlocks),
    updatedAt: now(),
  };
}

export function normalizeSettings(input) {
  return createSettings(input && typeof input === 'object' ? input : {});
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

/** Verhaeltnis mit einer Nachkommastelle. */
function clampRatio(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return DEFAULT_CHUNK_RATIO;
  const rounded = Math.round(number * 10) / 10;
  return Math.min(CHUNK_SIZE_LIMITS.ratio.max, Math.max(CHUNK_SIZE_LIMITS.ratio.min, rounded));
}

/** Alle Entitaetstypen mit ihrer Normalisierungsfunktion -- vom Import genutzt. */
export const NORMALIZERS = {
  [STORES.profiles]: normalizeProfile,
  [STORES.sources]: normalizeSource,
  [STORES.lessons]: normalizeLesson,
  [STORES.exercises]: normalizeExercise,
  [STORES.sessions]: normalizeSession,
  [STORES.progress]: normalizeProgress,
  [STORES.weakness]: normalizeWeaknessProfile,
};
