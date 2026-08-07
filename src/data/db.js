/**
 * Duenne Promise-Huelle um IndexedDB.
 *
 * Absichtlich ohne Bibliothek: die Anwendung braucht nur `get`, `getAll`,
 * `put`, `delete` und Index-Abfragen. Der Rest waere totes Gewicht in einem
 * Projekt ohne Build-Schritt.
 *
 * Migrationen laufen schrittweise: jede Version bekommt eine eigene Funktion,
 * die nur ihren Uebergang kennt. Beim Sprung von 1 auf 4 laufen 2, 3 und 4
 * nacheinander.
 */

import { STORES } from './schema.js';

export const DB_NAME = 'typing-fritze';

/** Strukturversion der IndexedDB. Bei Schemaaenderungen erhoehen und eine Migration ergaenzen. */
export const DB_VERSION = 1;

/** Fehler, der ausdruecklich auf fehlende Speicherfaehigkeit hinweist. */
export class StorageUnavailableError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'StorageUnavailableError';
    this.cause = cause;
  }
}

/**
 * Migrationen je Zielversion.
 * Signatur: (db: IDBDatabase, transaction: IDBTransaction) => void
 * Wichtig: hier ist nur synchroner Code erlaubt, die Upgrade-Transaktion
 * schliesst sich sonst vorzeitig.
 */
const MIGRATIONS = {
  1(db) {
    const profiles = db.createObjectStore(STORES.profiles, { keyPath: 'id' });
    profiles.createIndex('name', 'name', { unique: false });

    const sources = db.createObjectStore(STORES.sources, { keyPath: 'id' });
    sources.createIndex('profileId', 'profileId', { unique: false });
    sources.createIndex('importedAt', 'importedAt', { unique: false });

    const lessons = db.createObjectStore(STORES.lessons, { keyPath: 'id' });
    lessons.createIndex('profileId', 'profileId', { unique: false });
    lessons.createIndex('sourceId', 'sourceId', { unique: false });

    const exercises = db.createObjectStore(STORES.exercises, { keyPath: 'id' });
    exercises.createIndex('profileId', 'profileId', { unique: false });
    exercises.createIndex('lessonId', 'lessonId', { unique: false });
    exercises.createIndex('sourceId', 'sourceId', { unique: false });

    const sessions = db.createObjectStore(STORES.sessions, { keyPath: 'id' });
    sessions.createIndex('profileId', 'profileId', { unique: false });
    sessions.createIndex('exerciseId', 'exerciseId', { unique: false });
    sessions.createIndex('endedAt', 'endedAt', { unique: false });

    const progress = db.createObjectStore(STORES.progress, { keyPath: 'id' });
    progress.createIndex('profileId', 'profileId', { unique: false });
    progress.createIndex('exerciseId', 'exerciseId', { unique: false });

    db.createObjectStore(STORES.weakness, { keyPath: 'id' });
    db.createObjectStore(STORES.settings, { keyPath: 'id' });
  },
};

/** @type {Promise<IDBDatabase>|null} */
let connection = null;

/** Ist IndexedDB in dieser Umgebung ueberhaupt nutzbar? */
export function isStorageAvailable() {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch (error) {
    return false;
  }
}

/**
 * Oeffnet die Datenbank (einmalig) und fuehrt faellige Migrationen aus.
 * @returns {Promise<IDBDatabase>}
 */
export function openDatabase() {
  if (connection) return connection;
  if (!isStorageAvailable()) {
    return Promise.reject(new StorageUnavailableError(
      'IndexedDB steht nicht zur Verfuegung. Im privaten Modus mancher Browser '
      + 'ist die lokale Speicherung deaktiviert.',
    ));
  }

  connection = new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(new StorageUnavailableError('Die lokale Datenbank konnte nicht geoeffnet werden.', error));
      return;
    }

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const transaction = request.transaction;
      const from = event.oldVersion || 0;
      for (let version = from + 1; version <= DB_VERSION; version += 1) {
        const migration = MIGRATIONS[version];
        if (migration) migration(db, transaction, from);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // Ein zweiter Tab mit neuerer Version darf uns nicht blockieren.
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      connection = null;
      reject(new StorageUnavailableError(
        'Die lokale Datenbank konnte nicht geoeffnet werden.',
        request.error,
      ));
    };

    request.onblocked = () => {
      reject(new StorageUnavailableError(
        'Die Datenbank wird von einem anderen Tab blockiert. Bitte andere Tabs dieser App schliessen.',
      ));
    };
  });

  return connection;
}

/**
 * Fuehrt eine Transaktion aus und wartet auf ihren Abschluss.
 * @template T
 * @param {string|string[]} storeNames
 * @param {IDBTransactionMode} mode
 * @param {(stores: Record<string, IDBObjectStore>, tx: IDBTransaction) => T|Promise<T>} work
 * @returns {Promise<T>}
 */
export async function transaction(storeNames, mode, work) {
  const db = await openDatabase();
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(names, mode);
    } catch (error) {
      reject(error);
      return;
    }
    const stores = {};
    for (const name of names) stores[name] = tx.objectStore(name);

    let result;
    let failed = false;
    tx.oncomplete = () => { if (!failed) resolve(result); };
    tx.onerror = () => { failed = true; reject(tx.error); };
    tx.onabort = () => { failed = true; reject(tx.error || new Error('Transaktion abgebrochen')); };

    try {
      const value = work(stores, tx);
      if (value && typeof value.then === 'function') {
        // Promises innerhalb einer Transaktion sind heikel: sobald der
        // Microtask-Zyklus verlassen wird, schliesst der Browser die
        // Transaktion. Deshalb nur Werte aus request-Promises dieser Datei.
        value.then((resolved) => { result = resolved; }, (error) => {
          failed = true;
          reject(error);
          try { tx.abort(); } catch (_) { /* bereits beendet */ }
        });
      } else {
        result = value;
      }
    } catch (error) {
      failed = true;
      reject(error);
      try { tx.abort(); } catch (_) { /* bereits beendet */ }
    }
  });
}

/** Wandelt einen IDBRequest in ein Promise. */
export function request(idbRequest) {
  return new Promise((resolve, reject) => {
    idbRequest.onsuccess = () => resolve(idbRequest.result);
    idbRequest.onerror = () => reject(idbRequest.error);
  });
}

/* ------------------------------------------------------------------ */
/* Bequeme Einzeloperationen                                           */
/* ------------------------------------------------------------------ */

export async function get(storeName, key) {
  return transaction(storeName, 'readonly', (stores) => request(stores[storeName].get(key)));
}

export async function getAll(storeName) {
  return transaction(storeName, 'readonly', (stores) => request(stores[storeName].getAll()));
}

export async function getAllByIndex(storeName, indexName, value) {
  return transaction(storeName, 'readonly', (stores) => {
    const index = stores[storeName].index(indexName);
    return request(index.getAll(IDBKeyRange.only(value)));
  });
}

export async function count(storeName) {
  return transaction(storeName, 'readonly', (stores) => request(stores[storeName].count()));
}

export async function put(storeName, value) {
  await transaction(storeName, 'readwrite', (stores) => request(stores[storeName].put(value)));
  return value;
}

export async function putMany(storeName, values) {
  if (!values || values.length === 0) return 0;
  await transaction(storeName, 'readwrite', (stores) => {
    for (const value of values) stores[storeName].put(value);
    return values.length;
  });
  return values.length;
}

export async function remove(storeName, key) {
  await transaction(storeName, 'readwrite', (stores) => request(stores[storeName].delete(key)));
}

export async function removeMany(storeName, keys) {
  if (!keys || keys.length === 0) return;
  await transaction(storeName, 'readwrite', (stores) => {
    for (const key of keys) stores[storeName].delete(key);
  });
}

/** Loescht alle Daten. Wird nur ueber eine ausdrueckliche Bestaetigung erreicht. */
export async function clearAll() {
  const names = Object.values(STORES);
  await transaction(names, 'readwrite', (stores) => {
    for (const name of names) stores[name].clear();
  });
}

/**
 * Fragt den Browser nach dem Speicherkontingent. Rein informativ -- Safari
 * liefert hier oft nichts Brauchbares, deshalb defensiv behandelt.
 * @returns {Promise<{usage:number|null, quota:number|null, persisted:boolean|null}>}
 */
export async function estimateStorage() {
  const result = { usage: null, quota: null, persisted: null };
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const estimate = await navigator.storage.estimate();
      result.usage = estimate.usage ?? null;
      result.quota = estimate.quota ?? null;
    }
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      result.persisted = await navigator.storage.persisted();
    }
  } catch (error) {
    // Kein Grund, die App scheitern zu lassen.
  }
  return result;
}

/**
 * Bittet um dauerhaften Speicher. Chromium entscheidet heuristisch, Safari
 * ignoriert die Anfrage in der Regel -- der Rueckgabewert ist deshalb nur ein
 * Hinweis, keine Zusicherung.
 */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch (error) {
    // ignorieren
  }
  return false;
}
