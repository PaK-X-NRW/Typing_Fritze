/**
 * Anwendungszustand der UI.
 *
 * Kein Framework, kein Reaktivitaetssystem: ein Objekt, ein Abonnentenkreis.
 * Views lesen den Zustand beim Rendern und melden sich fuer Neuaufbau an, wenn
 * sich Profil oder Einstellungen aendern.
 */

import { profileRepo, settingsRepo, loadProfileOverview } from '../data/repositories.js';
import { StorageUnavailableError } from '../data/db.js';

const listeners = new Set();

const state = {
  ready: false,
  /** @type {Error|null} */
  storageError: null,
  /** @type {object|null} */
  settings: null,
  /** @type {object[]} */
  profiles: [],
  /** @type {object|null} */
  activeProfile: null,
  /** @type {object|null} zwischengespeicherte Auswertung des aktiven Profils */
  overview: null,
};

export function getState() {
  return state;
}

/**
 * @param {(state:object)=>void} listener
 * @returns {()=>void} Abmeldefunktion
 */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of [...listeners]) listener(state);
}

/** Erststart: Einstellungen laden, Profil sicherstellen, Auswertung holen. */
export async function initStore() {
  try {
    const { profile, settings } = await profileRepo.ensureActive();
    state.settings = settings;
    state.activeProfile = profile;
    state.profiles = await profileRepo.list();
    state.overview = await loadProfileOverview(profile.id);
    state.storageError = null;
  } catch (error) {
    state.storageError = error instanceof StorageUnavailableError
      ? error
      : new StorageUnavailableError('Die lokalen Daten konnten nicht geladen werden.', error);
  } finally {
    state.ready = true;
    notify();
  }
  return state;
}

/** Laedt Profile und Auswertung neu -- nach jeder schreibenden Aktion. */
export async function refresh({ overview = true } = {}) {
  if (state.storageError) return state;
  state.profiles = await profileRepo.list();
  state.settings = await settingsRepo.get();
  const active = state.profiles.find((profile) => profile.id === state.settings.activeProfileId);
  state.activeProfile = active || state.profiles[0] || null;
  if (overview && state.activeProfile) {
    state.overview = await loadProfileOverview(state.activeProfile.id);
  }
  notify();
  return state;
}

export async function setActiveProfile(profileId) {
  await settingsRepo.update({ activeProfileId: profileId });
  return refresh();
}

export async function updateSettings(patch) {
  state.settings = await settingsRepo.update(patch);
  applyTheme(state.settings);
  notify();
  return state.settings;
}

/**
 * Setzt Thema und Schriftgroesse am Wurzelelement.
 * `system` entfernt das Attribut, damit `prefers-color-scheme` greift.
 */
export function applyTheme(settings) {
  if (!settings || typeof document === 'undefined') return;
  const root = document.documentElement;
  if (settings.theme === 'light' || settings.theme === 'dark') {
    root.setAttribute('data-theme', settings.theme);
  } else {
    root.removeAttribute('data-theme');
  }
  root.setAttribute('data-font-size', settings.fontSize || 'm');
}

/** Optionen fuer die Typing Engine aus Einstellungen und Profilvorlieben. */
export function engineOptionsFor(state_ = state) {
  const settings = state_.settings || {};
  const preferences = (state_.activeProfile && state_.activeProfile.preferences) || {};
  return {
    blockOnError: preferences.blockOnError ?? settings.blockOnError ?? false,
    allowBackspace: preferences.allowBackspace ?? settings.allowBackspace ?? true,
  };
}
