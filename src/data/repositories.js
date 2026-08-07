/**
 * Repositories: die einzige Stelle, an der die UI Daten liest und schreibt.
 *
 * Trennung nach Vorgabe: Schema (schema.js) kennt die Form, db.js kennt
 * IndexedDB, hier liegt die fachliche Logik dazwischen. Die UI importiert nie
 * db.js direkt.
 */

import * as db from './db.js';
import {
  STORES, APP_SETTINGS_ID,
  createProfile, createSource, createLesson, createExercise, createSession,
  createSettings, createWeaknessProfile, applySessionToProgress,
} from './schema.js';
import { progressKey } from '../core/ids.js';
import { analyzeKeystrokes, mergeWeakness } from '../core/weakness.js';
import { describeDocument } from '../content/generator.js';

/* ------------------------------------------------------------------ */
/* Einstellungen                                                       */
/* ------------------------------------------------------------------ */

export const settingsRepo = {
  async get() {
    const stored = await db.get(STORES.settings, APP_SETTINGS_ID);
    return createSettings(stored || {});
  },
  async update(patch) {
    const current = await settingsRepo.get();
    const next = createSettings({ ...current, ...patch });
    await db.put(STORES.settings, next);
    return next;
  },
};

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

export const profileRepo = {
  async list() {
    const all = await db.getAll(STORES.profiles);
    // Der Name als zweites Kriterium: ein importiertes Profil traegt denselben
    // `createdAt` wie das Original, sonst waere die Reihenfolge zufaellig.
    return all.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))
      || String(a.name).localeCompare(String(b.name), 'de'));
  },

  get(id) {
    return id ? db.get(STORES.profiles, id) : Promise.resolve(undefined);
  },

  async create(input) {
    const profile = createProfile(input);
    await db.put(STORES.profiles, profile);
    await db.put(STORES.weakness, createWeaknessProfile({ profileId: profile.id }));
    return profile;
  },

  async update(id, patch) {
    const existing = await profileRepo.get(id);
    if (!existing) throw new Error('Profil nicht gefunden.');
    const next = createProfile({ ...existing, ...patch, id: existing.id, createdAt: existing.createdAt });
    await db.put(STORES.profiles, next);
    return next;
  },

  /** Loescht ein Profil samt aller daran haengenden Daten. */
  async remove(id) {
    const [sources, lessons, exercises, sessions, progress] = await Promise.all([
      db.getAllByIndex(STORES.sources, 'profileId', id),
      db.getAllByIndex(STORES.lessons, 'profileId', id),
      db.getAllByIndex(STORES.exercises, 'profileId', id),
      db.getAllByIndex(STORES.sessions, 'profileId', id),
      db.getAllByIndex(STORES.progress, 'profileId', id),
    ]);

    await Promise.all([
      db.removeMany(STORES.sources, sources.map((item) => item.id)),
      db.removeMany(STORES.lessons, lessons.map((item) => item.id)),
      db.removeMany(STORES.exercises, exercises.map((item) => item.id)),
      db.removeMany(STORES.sessions, sessions.map((item) => item.id)),
      db.removeMany(STORES.progress, progress.map((item) => item.id)),
      db.remove(STORES.weakness, id),
      db.remove(STORES.profiles, id),
    ]);

    const settings = await settingsRepo.get();
    if (settings.activeProfileId === id) {
      const remaining = await profileRepo.list();
      await settingsRepo.update({ activeProfileId: remaining.length ? remaining[0].id : null });
    }
  },

  /**
   * Stellt sicher, dass ein aktives Profil existiert. Beim ersten Start legt
   * das ein Standardprofil an -- ohne Dialog, damit man sofort tippen kann.
   * @returns {Promise<{profile:object, settings:object, created:boolean}>}
   */
  async ensureActive() {
    let settings = await settingsRepo.get();
    let profiles = await profileRepo.list();
    let created = false;

    if (!profiles.length) {
      const profile = await profileRepo.create({ name: 'Standardprofil' });
      profiles = [profile];
      created = true;
    }

    let active = profiles.find((profile) => profile.id === settings.activeProfileId);
    if (!active) {
      active = profiles[0];
      settings = await settingsRepo.update({ activeProfileId: active.id });
    }
    return { profile: active, settings, created };
  },
};

/* ------------------------------------------------------------------ */
/* Quellen                                                             */
/* ------------------------------------------------------------------ */

export const sourceRepo = {
  async listByProfile(profileId) {
    const all = await db.getAllByIndex(STORES.sources, 'profileId', profileId);
    return all.sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt)));
  },

  get(id) {
    return db.get(STORES.sources, id);
  },

  /**
   * Legt eine importierte Quelle ab. Der Rohtext bleibt erhalten, damit sich
   * spaeter weitere Uebungen daraus erzeugen lassen, ohne die Datei erneut zu
   * brauchen.
   */
  async create(input) {
    const stats = describeDocument(input.document);
    const source = createSource({ ...input, stats });
    await db.put(STORES.sources, source);
    return source;
  },

  /** Loescht eine Quelle samt Lektionen, Uebungen und deren Nutzungsdaten. */
  async remove(id) {
    const lessons = await db.getAllByIndex(STORES.lessons, 'sourceId', id);
    for (const lesson of lessons) {
      await lessonRepo.remove(lesson.id);
    }
    await db.remove(STORES.sources, id);
  },
};

/* ------------------------------------------------------------------ */
/* Lektionen und Uebungen                                              */
/* ------------------------------------------------------------------ */

export const lessonRepo = {
  async listByProfile(profileId) {
    const all = await db.getAllByIndex(STORES.lessons, 'profileId', profileId);
    return all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  },

  listBySource(sourceId) {
    return db.getAllByIndex(STORES.lessons, 'sourceId', sourceId);
  },

  get(id) {
    return db.get(STORES.lessons, id);
  },

  /**
   * Speichert eine Lektion mitsamt der erzeugten Uebungen.
   * @param {object} lessonInput
   * @param {{title:string, text:string, kind:string, stats:object}[]} drafts
   */
  async createWithExercises(lessonInput, drafts) {
    const lesson = createLesson(lessonInput);
    const exercises = drafts.map((draft, index) => createExercise({
      ...draft,
      order: index,
      profileId: lesson.profileId,
      lessonId: lesson.id,
      sourceId: lesson.sourceId,
    }));
    lesson.exerciseIds = exercises.map((exercise) => exercise.id);

    await db.putMany(STORES.exercises, exercises);
    await db.put(STORES.lessons, lesson);
    return { lesson, exercises };
  },

  async update(id, patch) {
    const existing = await lessonRepo.get(id);
    if (!existing) throw new Error('Lektion nicht gefunden.');
    const next = createLesson({ ...existing, ...patch, id: existing.id, createdAt: existing.createdAt });
    await db.put(STORES.lessons, next);
    return next;
  },

  async remove(id) {
    const exercises = await db.getAllByIndex(STORES.exercises, 'lessonId', id);
    for (const exercise of exercises) {
      const sessions = await db.getAllByIndex(STORES.sessions, 'exerciseId', exercise.id);
      await db.removeMany(STORES.sessions, sessions.map((session) => session.id));
      const progress = await db.getAllByIndex(STORES.progress, 'exerciseId', exercise.id);
      await db.removeMany(STORES.progress, progress.map((entry) => entry.id));
    }
    await db.removeMany(STORES.exercises, exercises.map((exercise) => exercise.id));
    await db.remove(STORES.lessons, id);
  },
};

export const exerciseRepo = {
  async listByLesson(lessonId) {
    const all = await db.getAllByIndex(STORES.exercises, 'lessonId', lessonId);
    return all.sort((a, b) => (a.order || 0) - (b.order || 0));
  },

  listByProfile(profileId) {
    return db.getAllByIndex(STORES.exercises, 'profileId', profileId);
  },

  get(id) {
    return db.get(STORES.exercises, id);
  },
};

/* ------------------------------------------------------------------ */
/* Sitzungen, Fortschritt, Schwaechen                                  */
/* ------------------------------------------------------------------ */

export const sessionRepo = {
  /**
   * @param {string} profileId
   * @param {{limit?:number}} [options]
   */
  async listByProfile(profileId, options = {}) {
    const all = await db.getAllByIndex(STORES.sessions, 'profileId', profileId);
    all.sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)));
    return options.limit ? all.slice(0, options.limit) : all;
  },

  async listByExercise(exerciseId) {
    const all = await db.getAllByIndex(STORES.sessions, 'exerciseId', exerciseId);
    return all.sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)));
  },
};

export const progressRepo = {
  listByProfile(profileId) {
    return db.getAllByIndex(STORES.progress, 'profileId', profileId);
  },

  get(profileId, exerciseId) {
    return db.get(STORES.progress, progressKey(profileId, exerciseId));
  },
};

export const weaknessRepo = {
  async get(profileId) {
    const stored = await db.get(STORES.weakness, profileId);
    return createWeaknessProfile(stored || { profileId });
  },

  async reset(profileId) {
    const fresh = createWeaknessProfile({ profileId });
    await db.put(STORES.weakness, fresh);
    return fresh;
  },
};

/**
 * Schreibt das Ergebnis einer Tippsitzung in einem Rutsch: Sitzung anlegen,
 * Fortschritt der Uebung fortschreiben, Schwaechenprofil ergaenzen.
 *
 * Das vollstaendige Anschlagsprotokoll wird hier ausgewertet und danach
 * verworfen -- gespeichert wird nur die Verdichtung (siehe schema.js).
 *
 * @param {{profileId:string, exerciseId:string, lessonId?:string,
 *          result:{metrics:object, keystrokes:Array<object>, completed:boolean,
 *                  startedAt:(number|null), endedAt:(number|null)},
 *          engineOptions?:object}} input
 */
export async function recordSession(input) {
  const { profileId, exerciseId, lessonId = null, result, engineOptions = {} } = input;
  if (!profileId || !exerciseId) throw new Error('Sitzung ohne Profil oder Uebung kann nicht gespeichert werden.');

  const sessionWeakness = analyzeKeystrokes(result.keystrokes);
  const errorSamples = (result.keystrokes || [])
    .filter((stroke) => stroke.type === 'char' && stroke.correct === false)
    .slice(0, 50)
    .map((stroke) => ({ index: stroke.index, expected: stroke.expected, typed: stroke.typed }));

  const session = createSession({
    profileId,
    exerciseId,
    lessonId,
    startedAt: result.startedAt ? new Date(result.startedAt).toISOString() : new Date().toISOString(),
    endedAt: result.endedAt ? new Date(result.endedAt).toISOString() : new Date().toISOString(),
    durationMs: result.metrics ? result.metrics.elapsedMs : 0,
    completed: Boolean(result.completed),
    metrics: result.metrics,
    weakness: sessionWeakness,
    errorSamples,
    engineOptions,
  });

  const storeNames = [STORES.sessions, STORES.progress, STORES.weakness];
  return db.transaction(storeNames, 'readwrite', async (stores) => {
    stores[STORES.sessions].put(session);

    const existingProgress = await db.request(stores[STORES.progress].get(progressKey(profileId, exerciseId)));
    const progress = applySessionToProgress(existingProgress, session);
    stores[STORES.progress].put(progress);

    const existingWeakness = await db.request(stores[STORES.weakness].get(profileId));
    const merged = createWeaknessProfile({
      ...mergeWeakness(existingWeakness || {}, sessionWeakness),
      profileId,
      id: profileId,
      updatedAt: new Date().toISOString(),
    });
    stores[STORES.weakness].put(merged);

    return { session, progress, weakness: merged };
  });
}

/* ------------------------------------------------------------------ */
/* Uebergreifende Abfragen                                             */
/* ------------------------------------------------------------------ */

/** Alles, was das Dashboard braucht -- in einem Aufruf. */
export async function loadProfileOverview(profileId) {
  const [sources, lessons, exercises, sessions, progress, weakness] = await Promise.all([
    sourceRepo.listByProfile(profileId),
    lessonRepo.listByProfile(profileId),
    exerciseRepo.listByProfile(profileId),
    sessionRepo.listByProfile(profileId),
    progressRepo.listByProfile(profileId),
    weaknessRepo.get(profileId),
  ]);

  const completed = sessions.filter((session) => session.completed);
  const totalTimeMs = sessions.reduce((sum, session) => sum + (session.durationMs || 0), 0);
  const totalChars = sessions.reduce((sum, session) => sum + ((session.metrics && session.metrics.typedChars) || 0), 0);

  const average = (values) => (values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0);
  const recent = completed.slice(0, 10);

  return {
    sources,
    lessons,
    exercises,
    sessions,
    progress,
    weakness,
    summary: {
      sessionCount: sessions.length,
      completedCount: completed.length,
      exerciseCount: exercises.length,
      sourceCount: sources.length,
      lessonCount: lessons.length,
      totalTimeMs,
      totalChars,
      averageWpm: average(recent.map((session) => session.metrics.wpm || 0)),
      averageNetWpm: average(recent.map((session) => session.metrics.netWpm || 0)),
      averageAccuracy: average(recent.map((session) => session.metrics.accuracy || 0)),
      bestNetWpm: completed.reduce((best, session) => Math.max(best, session.metrics.netWpm || 0), 0),
      lastSessionAt: sessions.length ? sessions[0].endedAt : null,
    },
  };
}
