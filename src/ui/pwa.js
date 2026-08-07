/**
 * Service-Worker-Anbindung.
 *
 * Bewusst defensiv: die App muss auch dann vollstaendig funktionieren, wenn
 * kein Service Worker registriert werden kann -- etwa im privaten Modus, unter
 * `file://` oder wenn eine Browsereinstellung das verbietet. Offlinefaehigkeit
 * ist eine Zugabe, keine Voraussetzung.
 */

import { toast } from './toast.js';

let registration = null;
let supported = false;

export function isServiceWorkerPossible() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const { protocol, hostname } = window.location;
  // Service Worker brauchen einen sicheren Kontext; localhost gilt als sicher.
  return protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1';
}

/** Registriert den Service Worker relativ zur Seite -- wichtig fuer Unterpfade auf GitHub Pages. */
export async function registerServiceWorker() {
  supported = isServiceWorkerPossible();
  if (!supported) return null;

  try {
    registration = await navigator.serviceWorker.register('./service-worker.js', { scope: './' });
  } catch (error) {
    console.warn('Service Worker konnte nicht registriert werden', error);
    return null;
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      // `controller` gesetzt = es lief bereits eine Version, also ein Update.
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        announceUpdate();
      }
    });
  });

  return registration;
}

function announceUpdate() {
  const node = toast('Eine neue Version steht bereit.', { variant: 'info', timeout: 0 });
  const reloadButton = document.createElement('button');
  reloadButton.className = 'btn btn--primary btn--small';
  reloadButton.type = 'button';
  reloadButton.textContent = 'Jetzt neu laden';
  reloadButton.addEventListener('click', () => activateWaitingWorker());
  node.insertBefore(reloadButton, node.lastChild);
}

/**
 * Uebernimmt die wartende Version. Ohne diese Aufforderung bliebe die alte
 * Version aktiv, solange noch irgendein Tab der App geoeffnet ist.
 */
export function activateWaitingWorker() {
  const waiting = registration && registration.waiting;
  if (!waiting) {
    window.location.reload();
    return;
  }
  // Neu laden erst, wenn der neue Worker die Kontrolle uebernommen hat.
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  waiting.postMessage({ type: 'SKIP_WAITING' });
  // Rueckfall, falls das Ereignis ausbleibt.
  setTimeout(() => window.location.reload(), 2500);
}

/** @returns {Promise<boolean>} true, wenn ein Update gefunden wurde */
export async function checkForUpdate() {
  if (!registration) return false;
  try {
    const before = registration.waiting;
    await registration.update();
    return Boolean(registration.waiting && registration.waiting !== before);
  } catch (error) {
    console.warn('Aktualisierungspruefung fehlgeschlagen', error);
    return false;
  }
}

/** Zustand fuer die Anzeige in den Einstellungen. */
export async function getServiceWorkerStatus() {
  if (!isServiceWorkerPossible()) {
    return {
      supported: false,
      registered: false,
      label: 'nicht verfuegbar (kein sicherer Kontext oder Browser ohne Unterstuetzung)',
    };
  }
  if (!registration) {
    try {
      registration = (await navigator.serviceWorker.getRegistration('./')) || null;
    } catch (error) {
      registration = null;
    }
  }
  if (!registration) return { supported: true, registered: false, label: 'unterstuetzt, aber nicht registriert' };
  if (registration.active) return { supported: true, registered: true, label: 'aktiv -- die App startet auch offline' };
  return { supported: true, registered: true, label: 'wird eingerichtet' };
}

/**
 * Zeigt an, wenn die Verbindung wegfaellt. Die App selbst braucht sie nicht,
 * aber die Rueckmeldung erklaert, warum ein Neuladen gerade nichts Neues bringt.
 * @param {(offline:boolean)=>void} onChange
 */
export function watchConnection(onChange) {
  const update = () => onChange(!navigator.onLine);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
  return () => {
    window.removeEventListener('online', update);
    window.removeEventListener('offline', update);
  };
}
