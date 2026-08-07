/**
 * Export- und Importbereich fuer Nutzerdaten.
 *
 * Alles passiert nur auf ausdrueckliche Aktion: keine automatische Sicherung,
 * kein Abgleich, kein Hintergrundversand.
 */

import { el, section, button, field, note, table, emptyState, clear } from '../dom.js';
import * as fmt from '../format.js';
import { getState, refresh } from '../store.js';
import { notify, confirmDialog } from '../toast.js';
import { reload } from '../router.js';
import { downloadJson, readFileAsText, detectFormat } from '../file-utils.js';
import { buildExport, inspectExportDocument, importExport, suggestFileName, EXPORT_FORMAT } from '../../data/transfer.js';
import { parseJsonText } from '../../content/json-import.js';
import { MODEL_VERSION } from '../../data/schema.js';
import { estimateStorage, requestPersistentStorage, clearAll } from '../../data/db.js';

export default async function renderData() {
  const state = getState();
  const view = el('div', { class: 'view' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: 'Daten' }),
      el('p', { class: 'view__subtitle', text:
        'Profile und Fortschritt als JSON sichern und auf einem anderen Geraet wieder einlesen. '
        + 'Die Datei verlaesst den Rechner nur, wenn du sie selbst weitergibst.' }))));

  view.appendChild(renderExport(state));
  view.appendChild(renderImport());
  view.appendChild(await renderStorage());
  view.appendChild(renderDangerZone());

  return view;
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

function renderExport(state) {
  const profileChecks = state.profiles.map((profile) => ({
    profile,
    input: el('input', { type: 'checkbox', checked: true }),
  }));
  const includeSessions = el('input', { type: 'checkbox', checked: true });
  const includeSources = el('input', { type: 'checkbox', checked: true });
  const includeSettings = el('input', { type: 'checkbox', checked: true });

  const run = async () => {
    const profileIds = profileChecks.filter((entry) => entry.input.checked).map((entry) => entry.profile.id);
    if (!profileIds.length) {
      notify.warn('Bitte mindestens ein Profil auswaehlen.');
      return;
    }
    try {
      const document = await buildExport({
        profileIds,
        includeSessions: includeSessions.checked,
        includeSources: includeSources.checked,
        includeSettings: includeSettings.checked,
      });
      downloadJson(suggestFileName(), document);
      notify.success('Export erstellt. Die Datei liegt im Download-Ordner.');
    } catch (error) {
      console.error(error);
      notify.error('Der Export konnte nicht erstellt werden.');
    }
  };

  return section('Exportieren',
    el('fieldset', { class: 'fieldset' },
      el('legend', { text: 'Profile' }),
      ...profileChecks.map(({ profile, input }) => el('label', { class: 'check' },
        input, el('span', { text: profile.name })))),
    el('fieldset', { class: 'fieldset' },
      el('legend', { text: 'Umfang' }),
      el('label', { class: 'check' }, includeSources, el('span', { text: 'Importierte Texte mitsichern' })),
      el('label', { class: 'check' }, includeSessions, el('span', { text: 'Sitzungsverlauf mitsichern' })),
      el('label', { class: 'check' }, includeSettings, el('span', { text: 'App-Einstellungen mitsichern' }))),
    note(`Format "${EXPORT_FORMAT}", Modellversion ${MODEL_VERSION}. Aufbau siehe docs/EXPORT-FORMAT.md.`),
    el('div', { class: 'form__actions' },
      button('Als JSON exportieren', { variant: 'primary', onClick: run })));
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

function renderImport() {
  const resultHost = el('div');
  let pending = null;

  const fileInput = el('input', {
    class: 'input',
    type: 'file',
    accept: '.json,application/json',
    on: { change: async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (file) await inspect(file);
    } },
  });

  const modeNew = el('input', { type: 'radio', name: 'import-mode', value: 'new', checked: true });
  const modeMerge = el('input', { type: 'radio', name: 'import-mode', value: 'merge' });

  async function inspect(file) {
    clear(resultHost);
    if (detectFormat(file) !== 'json') {
      notify.error('Fuer den Datenimport wird eine JSON-Datei erwartet.');
      return;
    }

    let parsed;
    try {
      parsed = parseJsonText(await readFileAsText(file));
    } catch (error) {
      notify.error(error.message);
      return;
    }

    const inspection = inspectExportDocument(parsed);
    pending = inspection.ok ? { document: parsed, fileName: file.name } : null;

    const rows = Object.entries(inspection.counts)
      .map(([collection, count]) => [LABELS[collection] || collection, fmt.number(count)]);

    resultHost.appendChild(el('div', { class: 'subsection' },
      el('h3', { class: 'subsection__title', text: `Inhalt von "${file.name}"` }),
      ...inspection.errors.map((message) => note(message, 'error')),
      ...inspection.warnings.map((message) => note(message, 'warn')),
      rows.length ? table(['Bereich', 'Anzahl'], rows) : null,
      inspection.ok
        ? el('div', { class: 'form__actions' },
          button('Jetzt importieren', { variant: 'primary', onClick: runImport }))
        : null));
  }

  async function runImport() {
    if (!pending) return;
    const mode = modeMerge.checked ? 'merge' : 'new';

    if (mode === 'merge') {
      const confirmed = await confirmDialog({
        title: 'Vorhandene Daten ersetzen?',
        message: 'Im Modus "Wiederherstellen" werden Datensaetze mit gleicher Kennung ueberschrieben. '
          + 'Sichere vorher den aktuellen Stand, falls du ihn noch brauchst.',
        confirmLabel: 'Wiederherstellen',
        danger: true,
      });
      if (!confirmed) return;
    }

    try {
      const result = await importExport(pending.document, { mode, importSettings: false });
      await refresh();
      const total = Object.values(result.counts).reduce((sum, value) => sum + value, 0);
      for (const warning of result.warnings) notify.warn(warning);
      notify.success(`${fmt.number(total)} Datensaetze importiert (${result.profiles.length} Profile).`);
      reload();
    } catch (error) {
      console.error(error);
      notify.error(error.message || 'Der Import ist fehlgeschlagen.');
    }
  }

  return section('Importieren',
    field('Exportdatei', fileInput, 'Es wird nichts geschrieben, bevor der Inhalt angezeigt und bestaetigt wurde.'),
    el('fieldset', { class: 'fieldset' },
      el('legend', { text: 'Modus' }),
      el('label', { class: 'check' }, modeNew,
        el('span', { text: 'Als zusaetzliche Profile anlegen (empfohlen)' })),
      el('p', { class: 'field__hint', text:
        'Alle Kennungen werden neu vergeben. Vorhandene Daten bleiben unangetastet.' }),
      el('label', { class: 'check' }, modeMerge,
        el('span', { text: 'Wiederherstellen und vorhandene Datensaetze ersetzen' })),
      el('p', { class: 'field__hint', text:
        'Behaelt die urspruenglichen Kennungen. Gedacht fuer die Wiederherstellung desselben Bestands.' })),
    resultHost);
}

const LABELS = {
  profiles: 'Profile',
  sources: 'Importierte Texte',
  lessons: 'Lektionen',
  exercises: 'Uebungen',
  sessions: 'Sitzungen',
  progress: 'Fortschritt je Uebung',
  weakness: 'Schwaechenprofile',
};

/* ------------------------------------------------------------------ */
/* Speicher                                                            */
/* ------------------------------------------------------------------ */

async function renderStorage() {
  const info = await estimateStorage();
  const rows = [];

  if (info.usage !== null) rows.push(['Belegt', fmt.bytes(info.usage)]);
  if (info.quota !== null) rows.push(['Kontingent', fmt.bytes(info.quota)]);
  rows.push(['Dauerhaft gespeichert', info.persisted === null ? 'unbekannt' : (info.persisted ? 'ja' : 'nein')]);

  const askPersist = async () => {
    const granted = await requestPersistentStorage();
    if (granted) notify.success('Der Browser hat dauerhaften Speicher zugesagt.');
    else notify.warn('Der Browser hat die Anfrage abgelehnt oder kennt sie nicht. Sichere den Fortschritt regelmaessig als JSON.');
    reload();
  };

  return section('Speicher',
    rows.length ? table(['Angabe', 'Wert'], rows) : emptyState('Der Browser macht keine Angaben zum Speicher.'),
    note('Browser koennen lokale Daten bei Platzmangel oder laengerer Nichtnutzung entfernen. '
      + 'Safari loescht Daten von Websites, die sieben Tage nicht besucht wurden, sofern die App nicht zum Home-Bildschirm hinzugefuegt wurde. '
      + 'Ein regelmaessiger JSON-Export ist deshalb die einzige verlaessliche Sicherung.', 'warn'),
    el('div', { class: 'form__actions' },
      button('Dauerhaften Speicher anfragen', { onClick: askPersist })));
}

/* ------------------------------------------------------------------ */
/* Alles loeschen                                                      */
/* ------------------------------------------------------------------ */

function renderDangerZone() {
  const wipe = async () => {
    const confirmed = await confirmDialog({
      title: 'Wirklich alle lokalen Daten loeschen?',
      message: 'Profile, importierte Texte, Uebungen, Sitzungen und Fortschritt werden entfernt. '
        + 'Das laesst sich nur ueber eine zuvor erstellte Exportdatei rueckgaengig machen.',
      confirmLabel: 'Alles loeschen',
      danger: true,
    });
    if (!confirmed) return;
    await clearAll();
    notify.success('Alle lokalen Daten wurden geloescht.');
    window.location.hash = '#/';
    window.location.reload();
  };

  return section('Alles zuruecksetzen',
    note('Entfernt saemtliche Daten dieser App aus dem Browser.', 'warn'),
    el('div', { class: 'form__actions' },
      button('Alle lokalen Daten loeschen', { variant: 'danger', onClick: wipe })));
}
