/** Profilverwaltung: anlegen, umbenennen, wechseln, loeschen. */

import { el, section, button, field, table, note } from '../dom.js';
import * as fmt from '../format.js';
import { getState, refresh, setActiveProfile } from '../store.js';
import { notify, confirmDialog } from '../toast.js';
import { navigate, reload } from '../router.js';
import { profileRepo, loadProfileOverview } from '../../data/repositories.js';

export default async function renderProfiles() {
  const state = getState();
  const view = el('div', { class: 'view' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: 'Profile' }),
      el('p', { class: 'view__subtitle', text:
        'Mehrere Personen koennen dieses Geraet nutzen. Jedes Profil hat eigene Texte, Uebungen und Fortschrittsdaten.' }))));

  view.appendChild(await renderProfileList(state));
  view.appendChild(renderCreateForm());
  view.appendChild(renderPreferences(state));

  return view;
}

async function renderProfileList(state) {
  const counts = await Promise.all(state.profiles.map(async (profile) => {
    const overview = await loadProfileOverview(profile.id);
    return { profile, summary: overview.summary };
  }));

  const rows = counts.map(({ profile, summary }) => {
    const isActive = state.activeProfile && profile.id === state.activeProfile.id;
    const actions = el('div', { class: 'row-actions' },
      isActive
        ? el('span', { class: 'badge badge--active', text: 'aktiv' })
        : button('Wechseln', {
          onClick: async () => {
            await setActiveProfile(profile.id);
            notify.success(`Profil "${profile.name}" ist jetzt aktiv.`);
            reload();
          },
        }),
      button('Umbenennen', { onClick: () => renameProfile(profile) }),
      button('Loeschen', {
        variant: 'danger',
        onClick: () => deleteProfile(profile, state.profiles.length),
      }));

    return [
      el('span', { class: isActive ? 'strong' : '', text: profile.name }),
      fmt.date(profile.createdAt),
      fmt.number(summary.exerciseCount),
      fmt.number(summary.sessionCount),
      fmt.duration(summary.totalTimeMs),
      actions,
    ];
  });

  return section('Vorhandene Profile',
    table(['Name', 'Angelegt', 'Uebungen', 'Sitzungen', 'Uebungszeit', 'Aktionen'], rows));
}

function renderCreateForm() {
  const nameInput = el('input', { class: 'input', type: 'text', maxLength: 80, placeholder: 'z. B. Anna' });
  const noteInput = el('input', { class: 'input', type: 'text', maxLength: 200, placeholder: 'optional' });

  const submit = async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      notify.warn('Bitte einen Namen eingeben.');
      nameInput.focus();
      return;
    }
    const profile = await profileRepo.create({ name, note: noteInput.value.trim() });
    await refresh();
    notify.success(`Profil "${profile.name}" wurde angelegt.`);
    reload();
  };

  const form = el('form', { class: 'form', on: { submit } },
    field('Name', nameInput),
    field('Notiz', noteInput, 'Nur zur eigenen Orientierung, z. B. "Schule" oder "Buero".'),
    el('div', { class: 'form__actions' }, button('Profil anlegen', { variant: 'primary', type: 'submit' })));

  return section('Neues Profil', form);
}

function renderPreferences(state) {
  const profile = state.activeProfile;
  if (!profile) return el('div');
  const preferences = profile.preferences || {};

  const blockOnError = checkbox('Bei Fehlern anhalten',
    preferences.blockOnError,
    'Der Cursor bleibt stehen, bis das richtige Zeichen getippt wurde. Gut zum Einschleifen, langsamer im Fluss.');
  const allowBackspace = checkbox('Backspace erlauben',
    preferences.allowBackspace !== false,
    'Korrigierte Fehler zaehlen weiterhin in die Genauigkeit, aber nicht mehr in die Netto-WPM.');
  const showWordHighlight = checkbox('Wortvergleich anzeigen',
    preferences.showWordHighlight !== false,
    'Hebt zusaetzlich das aktuelle Wort hervor und markiert fehlerhafte Woerter.');

  const save = async () => {
    await profileRepo.update(profile.id, {
      preferences: {
        blockOnError: blockOnError.input.checked,
        allowBackspace: allowBackspace.input.checked,
        showWordHighlight: showWordHighlight.input.checked,
      },
    });
    await refresh({ overview: false });
    notify.success('Einstellungen des Profils gespeichert.');
  };

  return section(`Tippverhalten fuer "${profile.name}"`,
    note('Diese Einstellungen gelten nur fuer dieses Profil und ueberschreiben die allgemeinen Voreinstellungen.'),
    blockOnError.element,
    allowBackspace.element,
    showWordHighlight.element,
    el('div', { class: 'form__actions' }, button('Speichern', { variant: 'primary', onClick: save })));
}

function checkbox(labelText, checked, hint) {
  const input = el('input', { type: 'checkbox', checked: Boolean(checked) });
  const element = el('div', { class: 'field field--check' },
    el('label', { class: 'check' }, input, el('span', { text: labelText })),
    hint ? el('p', { class: 'field__hint', text: hint }) : null);
  return { element, input };
}

async function renameProfile(profile) {
  const name = window.prompt('Neuer Name fuer das Profil:', profile.name);
  if (name === null) return;
  const trimmed = name.trim();
  if (!trimmed) {
    notify.warn('Der Name darf nicht leer sein.');
    return;
  }
  await profileRepo.update(profile.id, { name: trimmed });
  await refresh({ overview: false });
  notify.success('Profil umbenannt.');
  reload();
}

async function deleteProfile(profile, totalProfiles) {
  const confirmed = await confirmDialog({
    title: `Profil "${profile.name}" loeschen?`,
    message: 'Alle Texte, Uebungen, Sitzungen und Fortschrittsdaten dieses Profils werden endgueltig entfernt. '
      + 'Sichere den Fortschritt vorher ueber den Bereich "Daten", wenn du ihn behalten moechtest.',
    confirmLabel: 'Endgueltig loeschen',
    danger: true,
  });
  if (!confirmed) return;

  await profileRepo.remove(profile.id);
  await refresh();
  notify.success(`Profil "${profile.name}" wurde geloescht.`);
  if (totalProfiles <= 1) navigate('/');
  else reload();
}
