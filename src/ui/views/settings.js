/** Einstellungen: Darstellung, Tippverhalten und Voreinstellungen fuer den Import. */

import { el, section, button, field, note, table } from '../dom.js';
import { getState, updateSettings } from '../store.js';
import { notify } from '../toast.js';
import { reload } from '../router.js';
import { APP_VERSION } from '../../data/transfer.js';
import { MODEL_VERSION } from '../../data/schema.js';
import { DB_VERSION } from '../../data/db.js';
import { getServiceWorkerStatus, checkForUpdate } from '../pwa.js';
import { createChunkFields } from '../chunk-fields.js';

export default async function renderSettings() {
  const state = getState();
  const settings = state.settings || {};
  const view = el('div', { class: 'view' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: 'Einstellungen' }),
      el('p', { class: 'view__subtitle', text: 'Gelten fuer alle Profile auf diesem Geraet.' }))));

  /* Darstellung */
  const theme = select([
    ['system', 'Wie das Betriebssystem'],
    ['light', 'Hell'],
    ['dark', 'Dunkel'],
  ], settings.theme);

  const fontSize = select([
    ['s', 'Klein'],
    ['m', 'Normal'],
    ['l', 'Gross'],
    ['xl', 'Sehr gross'],
  ], settings.fontSize);

  view.appendChild(section('Darstellung',
    field('Farbschema', theme),
    field('Schriftgroesse im Uebungstext', fontSize, 'Groessere Schrift hilft bei laengeren Texten.'),
    el('div', { class: 'form__actions' },
      button('Darstellung speichern', {
        variant: 'primary',
        onClick: async () => {
          await updateSettings({ theme: theme.value, fontSize: fontSize.value });
          notify.success('Darstellung gespeichert.');
        },
      }))));

  /* Tippverhalten (Voreinstellung fuer neue Profile bzw. Rueckfall) */
  const blockOnError = checkbox('Bei Fehlern anhalten', settings.blockOnError);
  const allowBackspace = checkbox('Backspace erlauben', settings.allowBackspace !== false);
  const showWordHighlight = checkbox('Wortvergleich anzeigen', settings.showWordHighlight !== false);
  const showLiveMetrics = checkbox('Kennzahlen waehrend des Tippens anzeigen', settings.showLiveMetrics !== false);

  view.appendChild(section('Tippverhalten',
    note('Profile koennen die ersten drei Punkte ueberschreiben -- siehe Bereich "Profile".'),
    blockOnError.element,
    allowBackspace.element,
    showWordHighlight.element,
    showLiveMetrics.element,
    el('div', { class: 'form__actions' },
      button('Tippverhalten speichern', {
        variant: 'primary',
        onClick: async () => {
          await updateSettings({
            blockOnError: blockOnError.input.checked,
            allowBackspace: allowBackspace.input.checked,
            showWordHighlight: showWordHighlight.input.checked,
            showLiveMetrics: showLiveMetrics.input.checked,
          });
          notify.success('Tippverhalten gespeichert.');
        },
      }))));

  /* Import-Voreinstellungen */
  const chunkBoundary = select([
    ['word', 'Hart bei der Zeichengrenze'],
    ['sentence', 'Erst am naechsten Satzende'],
  ], settings.chunkBoundary);

  const chunkFields = createChunkFields({
    maxChars: settings.exerciseMaxChars,
    snippetMaxChars: settings.snippetMaxChars,
    chunkRatio: settings.chunkRatio,
    linked: settings.linkChunkSizes !== false,
  });

  const breakAtBlocks = checkbox('Bei Leerzeilen trennen',
    settings.chunkBreakAtBlocks,
    'Jeder Absatz wird ein eigener Abschnitt, auch ein kurzer. Listenpunkte ohne Leerzeile '
    + 'dazwischen bleiben beieinander, Ueberschriften bleiben beim folgenden Text.');
  breakAtBlocks.input.dataset.role = 'break-at-blocks';

  // Die Beschriftung haengt daran, ob die Zahl Obergrenze oder Richtwert ist.
  const syncBoundaryLabels = () => chunkFields.applyBoundaryLabels(chunkBoundary.value === 'sentence');
  chunkBoundary.addEventListener('change', syncBoundaryLabels);
  syncBoundaryLabels();

  view.appendChild(section('Voreinstellungen fuer den Import',
    note('Diese Werte sind nur die Ausgangslage im Importbereich -- dort lassen sie sich fuer jede '
      + 'Quelle einzeln aendern, und die Abschnittsgrenzen zusaetzlich von Hand verschieben.'),
    chunkFields.element,
    field('Abschnitte beenden', chunkBoundary,
      '"Hart" haelt die Zeichengrenze strikt ein und trennt notfalls mitten im Satz. '
      + '"Am Satzende" macht die Zahl zum Richtwert und laesst den Abschnitt bis zum naechsten '
      + 'Punkt, Ausrufe- oder Fragezeichen weiterlaufen.'),
    breakAtBlocks.element,
    el('div', { class: 'form__actions' },
      button('Voreinstellungen speichern', {
        variant: 'primary',
        onClick: async () => {
          const sizes = chunkFields.values();
          await updateSettings({
            exerciseMaxChars: sizes.maxChars,
            snippetMaxChars: sizes.snippetMaxChars,
            chunkRatio: sizes.chunkRatio,
            linkChunkSizes: sizes.linkChunkSizes,
            chunkBoundary: chunkBoundary.value,
            chunkBreakAtBlocks: breakAtBlocks.input.checked,
          });
          notify.success('Voreinstellungen gespeichert.');
        },
      }))));

  /* Technische Angaben */
  const sw = await getServiceWorkerStatus();
  view.appendChild(section('Ueber diese App',
    table(['Angabe', 'Wert'], [
      ['App-Version', APP_VERSION],
      ['Datenmodell', String(MODEL_VERSION)],
      ['Datenbankversion', String(DB_VERSION)],
      ['Tastaturlayout', 'Deutsch QWERTZ (T1)'],
      ['Offline-Bereitstellung', sw.label],
    ]),
    note('Diese App speichert alles lokal im Browser. Es gibt keinen Server, keine Anmeldung, '
      + 'keine Telemetrie und keine Weitergabe an Dritte.'),
    el('div', { class: 'form__actions' },
      button('Auf Aktualisierung pruefen', {
        onClick: async () => {
          const updated = await checkForUpdate();
          if (updated) notify.success('Eine neue Version wurde gefunden und wird beim naechsten Start verwendet.');
          else notify.info('Es liegt keine neue Version vor.');
          reload();
        },
      }))));

  return view;
}

function select(options, value) {
  return el('select', { class: 'input' },
    ...options.map(([optionValue, label]) => el('option', {
      value: optionValue,
      text: label,
      selected: optionValue === value,
    })));
}

function checkbox(labelText, checked, hint) {
  const input = el('input', { type: 'checkbox', checked: Boolean(checked) });
  const element = el('div', { class: 'field field--check' },
    el('label', { class: 'check' }, input, el('span', { text: labelText })),
    hint ? el('p', { class: 'field__hint', text: hint }) : null);
  return { element, input };
}
