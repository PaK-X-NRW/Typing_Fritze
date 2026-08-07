import test from 'node:test';
import assert from 'node:assert/strict';

import {
  prepareImport, inspectExportDocument, migrateExportDocument, COLLECTIONS, EXPORT_FORMAT,
} from '../src/data/transfer.js';
import { MODEL_VERSION, STORES } from '../src/data/schema.js';

/** Ein vollstaendiges, kleines Exportdokument. */
function sampleDocument() {
  return {
    format: EXPORT_FORMAT,
    modelVersion: MODEL_VERSION,
    exportedAt: '2026-01-01T10:00:00.000Z',
    profiles: [{ id: 'prf_1', name: 'Anna', createdAt: '2025-12-01T00:00:00.000Z' }],
    sources: [{ id: 'src_1', profileId: 'prf_1', title: 'Quelle', document: { blocks: [{ type: 'paragraph', text: 'Hallo' }] } }],
    lessons: [{ id: 'lsn_1', profileId: 'prf_1', sourceId: 'src_1', title: 'Lektion', exerciseIds: ['exc_1'] }],
    exercises: [{ id: 'exc_1', profileId: 'prf_1', lessonId: 'lsn_1', sourceId: 'src_1', title: 'Uebung', text: 'Hallo Welt' }],
    sessions: [{ id: 'ses_1', profileId: 'prf_1', exerciseId: 'exc_1', lessonId: 'lsn_1', metrics: { wpm: 40, netWpm: 38, accuracy: 0.97 } }],
    progress: [{ id: 'prf_1::exc_1', profileId: 'prf_1', exerciseId: 'exc_1', attempts: 3, bestNetWpm: 38 }],
    weakness: [{ id: 'prf_1', profileId: 'prf_1', keys: { a: { attempts: 10, errors: 1 } }, totals: { attempts: 10, errors: 1 } }],
  };
}

test('erkennt ein gueltiges Exportdokument', () => {
  const result = inspectExportDocument(sampleDocument());

  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.counts.profiles, 1);
  assert.equal(result.counts.exercises, 1);
});

test('lehnt ein Dokument ohne Profile ab', () => {
  const result = inspectExportDocument({ format: EXPORT_FORMAT, modelVersion: 1, profiles: [] });

  assert.equal(result.ok, false);
  assert.match(result.errors[0], /keine Profile/);
});

test('lehnt offensichtlichen Unsinn ab', () => {
  assert.equal(inspectExportDocument(null).ok, false);
  assert.equal(inspectExportDocument('text').ok, false);
  assert.equal(inspectExportDocument([1, 2]).ok, false);
});

test('warnt bei fremder Formatkennung, versucht es aber trotzdem', () => {
  const document = { ...sampleDocument(), format: 'irgendwas-anderes' };
  const result = inspectExportDocument(document);

  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((warning) => warning.includes('Formatkennung')));
});

test('warnt bei fehlender und bei zu neuer Modellversion', () => {
  const ohne = inspectExportDocument({ ...sampleDocument(), modelVersion: undefined });
  assert.ok(ohne.warnings.some((warning) => warning.includes('keine Modellversion')));

  const neuer = inspectExportDocument({ ...sampleDocument(), modelVersion: MODEL_VERSION + 5 });
  assert.equal(neuer.ok, true);
  assert.ok(neuer.warnings.some((warning) => warning.includes('neueren App-Version')));
});

test('meldet Felder, die keine Liste sind, statt abzustuerzen', () => {
  const result = inspectExportDocument({ ...sampleDocument(), sessions: 'kaputt' });

  assert.equal(result.ok, true);
  assert.equal(result.counts.sessions, 0);
  assert.ok(result.warnings.some((warning) => warning.includes('sessions')));
});

test('migrateExportDocument hebt auf die aktuelle Version', () => {
  const { document } = migrateExportDocument({ ...sampleDocument(), modelVersion: 1 });
  assert.equal(document.modelVersion, MODEL_VERSION);
});

test('Modus "new" vergibt neue IDs und haelt die Verweise zusammen', () => {
  const { document } = migrateExportDocument(sampleDocument());
  const { records } = prepareImport(document, { mode: 'new' });

  const profile = records[STORES.profiles][0];
  const exercise = records[STORES.exercises][0];
  const lesson = records[STORES.lessons][0];
  const session = records[STORES.sessions][0];
  const progress = records[STORES.progress][0];
  const weakness = records[STORES.weakness][0];

  assert.notEqual(profile.id, 'prf_1');
  assert.notEqual(exercise.id, 'exc_1');
  assert.equal(exercise.profileId, profile.id);
  assert.equal(exercise.lessonId, lesson.id);
  assert.equal(lesson.exerciseIds[0], exercise.id);
  assert.equal(session.exerciseId, exercise.id);
  assert.equal(progress.exerciseId, exercise.id);
  assert.equal(progress.id, `${profile.id}::${exercise.id}`);
  assert.equal(weakness.id, profile.id);
  assert.equal(weakness.keys.a.errors, 1);
});

test('Modus "merge" behaelt die urspruenglichen IDs', () => {
  const { document } = migrateExportDocument(sampleDocument());
  const { records } = prepareImport(document, { mode: 'merge' });

  assert.equal(records[STORES.profiles][0].id, 'prf_1');
  assert.equal(records[STORES.exercises][0].id, 'exc_1');
  assert.equal(records[STORES.progress][0].id, 'prf_1::exc_1');
});

test('Namenskonflikte werden im Modus "new" entschaerft', () => {
  const { document } = migrateExportDocument(sampleDocument());
  const { records, warnings } = prepareImport(document, { mode: 'new', existingProfileNames: ['Anna'] });

  assert.equal(records[STORES.profiles][0].name, 'Anna (2)');
  assert.ok(warnings.some((warning) => warning.includes('Anna')));
});

test('Datensaetze ohne gueltiges Profil werden uebersprungen und gemeldet', () => {
  const document = sampleDocument();
  document.exercises.push({ id: 'exc_x', profileId: 'unbekannt', text: 'Waise' });
  document.sessions.push({ id: 'ses_x', profileId: 'unbekannt', exerciseId: 'exc_x' });

  const { records, skipped, warnings } = prepareImport(document, { mode: 'new' });

  assert.equal(records[STORES.exercises].length, 1);
  assert.equal(skipped, 2);
  assert.ok(warnings.some((warning) => warning.includes('uebersprungen')));
});

test('Uebungen ohne Text werden aussortiert', () => {
  const document = sampleDocument();
  document.exercises.push({ id: 'exc_leer', profileId: 'prf_1', text: '   ' });

  const { records } = prepareImport(document, { mode: 'new' });
  assert.equal(records[STORES.exercises].length, 1);
});

test('fehlende Sammlungen fuehren zu leeren Listen, nicht zum Abbruch', () => {
  const document = { format: EXPORT_FORMAT, modelVersion: MODEL_VERSION, profiles: [{ id: 'p', name: 'Nur Profil' }] };
  const { records, skipped } = prepareImport(document, { mode: 'new' });

  assert.equal(skipped, 0);
  for (const collection of COLLECTIONS) {
    assert.ok(Array.isArray(records[collection]), `${collection} fehlt`);
  }
  assert.equal(records[STORES.profiles].length, 1);
  assert.equal(records[STORES.sessions].length, 0);
});
