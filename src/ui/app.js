/**
 * Einstiegspunkt der Oberflaeche: Zustand laden, Routen anmelden, Huelle
 * verkabeln. Alles andere liegt in den Ansichten.
 */

import { el, clear, button, section, emptyState, note } from './dom.js';
import { getState, initStore, subscribe, applyTheme, setActiveProfile } from './store.js';
import { route, setNotFound, startRouter, currentRoute, navigate, reload } from './router.js';
import { notify } from './toast.js';
import { registerServiceWorker, watchConnection } from './pwa.js';

import renderDashboard from './views/dashboard.js';
import renderProfiles from './views/profiles.js';
import renderImport from './views/import.js';
import renderExercises from './views/exercises.js';
import renderTyping from './views/typing.js';
import renderProgress from './views/progress.js';
import renderData from './views/data.js';
import renderSettings from './views/settings.js';

const main = document.getElementById('main');
const profileSelect = document.getElementById('profile-switch');
const offlineBadge = document.getElementById('offline-badge');
const navElement = document.getElementById('nav');

/**
 * Verpackt eine Ansicht als Routen-Handler: rendern, einhaengen, Aufraeumen
 * zurueckgeben.
 * @param {(ctx:object)=>Promise<HTMLElement|{element:HTMLElement, destroy?:Function}>} view
 */
function page(view) {
  return async (ctx) => {
    const state = getState();
    if (state.storageError) {
      mount(storageErrorView(state.storageError));
      return null;
    }

    main.setAttribute('aria-busy', 'true');
    let result;
    try {
      result = await view(ctx);
    } catch (error) {
      console.error('Fehler beim Aufbau der Ansicht', error);
      mount(section('Etwas ist schiefgelaufen',
        note(String(error && error.message ? error.message : error), 'error'),
        el('div', { class: 'form__actions' },
          button('Startseite', { variant: 'primary', onClick: () => navigate('/') }))));
      return null;
    } finally {
      main.removeAttribute('aria-busy');
    }

    const element = result instanceof Node ? result : result.element;
    mount(element);
    highlightNav();
    return result instanceof Node ? null : result.destroy;
  };
}

function mount(element) {
  clear(main);
  main.appendChild(element);
  main.scrollTop = 0;
  // Fokus in den Inhaltsbereich setzen, damit Tastaturnutzung nicht am Menue haengen bleibt.
  main.focus({ preventScroll: true });
}

function storageErrorView(error) {
  return el('div', { class: 'view' }, section('Lokale Speicherung nicht moeglich',
    note(error.message, 'error'),
    emptyState(
      'Diese App legt alle Daten in IndexedDB ab. Ohne diesen Speicher lassen sich weder Profile noch '
      + 'Fortschritt sichern. Haeufige Ursachen: privater Modus, blockierte Website-Daten oder eine '
      + 'Browsererweiterung. Ein normales Fenster loest das in der Regel.',
      button('Erneut versuchen', { variant: 'primary', onClick: () => window.location.reload() }),
    )));
}

function highlightNav() {
  const { path } = currentRoute();
  for (const link of navElement.querySelectorAll('a')) {
    const target = link.getAttribute('href').replace(/^#/, '');
    const active = target === '/' ? path === '/' : path.startsWith(target);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function renderProfileSwitch() {
  const state = getState();
  clear(profileSelect);
  if (!state.profiles.length) {
    profileSelect.appendChild(el('option', { text: '--', value: '' }));
    profileSelect.disabled = true;
    return;
  }
  profileSelect.disabled = false;
  for (const profile of state.profiles) {
    profileSelect.appendChild(el('option', {
      value: profile.id,
      text: profile.name,
      selected: state.activeProfile && profile.id === state.activeProfile.id,
    }));
  }
}

profileSelect.addEventListener('change', async (event) => {
  const id = event.target.value;
  if (!id) return;
  await setActiveProfile(id);
  const state = getState();
  notify.success(`Profil "${state.activeProfile.name}" ist jetzt aktiv.`);
  reload();
});

/* ------------------------------------------------------------------ */
/* Routen                                                              */
/* ------------------------------------------------------------------ */

route('/', page(renderDashboard));
route('/import', page(renderImport));
route('/uebungen', page(renderExercises));
route('/tippen/:exerciseId', page(renderTyping));
route('/fortschritt', page(renderProgress));
route('/profil', page(renderProfiles));
route('/daten', page(renderData));
route('/einstellungen', page(renderSettings));

setNotFound(page(async () => el('div', { class: 'view' }, section('Seite nicht gefunden',
  emptyState('Diese Adresse gibt es nicht.',
    button('Zur Startseite', { variant: 'primary', onClick: () => navigate('/') }))))));

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

subscribe(renderProfileSwitch);

watchConnection((offline) => {
  offlineBadge.hidden = !offline;
});

(async function start() {
  const state = await initStore();
  applyTheme(state.settings);
  renderProfileSwitch();
  startRouter();

  if (state.storageError) {
    notify.error('Die lokale Datenbank ist nicht verfuegbar. Es kann nichts gespeichert werden.');
  }

  // Der Service Worker wird erst nach dem ersten Rendern registriert, damit er
  // den Start nicht verzoegert.
  registerServiceWorker().catch((error) => console.warn('PWA-Registrierung uebersprungen', error));
}());
