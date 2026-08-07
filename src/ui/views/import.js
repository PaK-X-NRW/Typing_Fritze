/**
 * Autorenmodus (MVP): eigene Texte importieren und daraus Uebungen erzeugen.
 *
 * Ablauf: Datei lesen -> in das interne Normalformat ueberfuehren -> Vorschau
 * zeigen -> Modi und Zuschnitt waehlen -> Quelle und Lektionen speichern.
 * Nichts davon verlaesst das Geraet.
 *
 * Der Zuschnitt laesst sich auf zwei Ebenen steuern:
 *  1. ueber die Zeichengrenze und die Frage, ob sie hart gilt oder nur bis zum
 *     naechsten Satzende,
 *  2. ueber den Schnitt-Editor, der jede einzelne Grenze beweglich macht.
 */

import { el, section, button, field, note, emptyState, clear } from '../dom.js';
import * as fmt from '../format.js';
import { getState, refresh } from '../store.js';
import { notify } from '../toast.js';
import { navigate } from '../router.js';
import { readFileAsText, detectFormat, enableDropZone } from '../file-utils.js';
import { parseMarkdown, selectBlocks } from '../../content/markdown.js';
import { jsonToDocument, parseJsonText, looksLikeAppExport, ImportError } from '../../content/json-import.js';
import {
  GENERATOR_MODES, generateExercises, describeDocument, DEFAULT_GENERATOR_OPTIONS,
  ADJUSTABLE_MODES, chunkOptionsFor, exercisesFromTexts, CHUNK_LABELS,
} from '../../content/generator.js';
import {
  createSegmentation, segments, segmentTexts, moveBoundary, splitSegment,
  mergeWithNext, isModified, describeSegmentation,
} from '../../content/segments.js';
import { BOUNDARY, sentenceHardLimit } from '../../core/text.js';
import { createChunkFields } from '../chunk-fields.js';
import { sourceRepo, lessonRepo } from '../../data/repositories.js';
import { EXERCISE_KINDS } from '../../data/schema.js';

export default async function renderImport() {
  const state = getState();
  const view = el('div', { class: 'view' });

  /** Aktueller Entwurf zwischen Dateiauswahl und Speichern. */
  let draft = null;
  /** Von Hand angepasste Aufteilungen je Modus: { state, reference }. */
  let segmentations = {};
  /** Welche Schnitt-Editoren gerade offen sind. */
  const openEditors = new Set();

  const previewHost = el('div', { class: 'import__preview' });

  view.appendChild(el('header', { class: 'view__header' },
    el('div', null,
      el('h1', { class: 'view__title', text: 'Text importieren' }),
      el('p', { class: 'view__subtitle', text:
        'Markdown, JSON oder einfacher Text. Die Datei wird ausschliesslich im Browser gelesen '
        + 'und in der lokalen Datenbank abgelegt -- es findet keine Uebertragung statt.' }))));

  const fileInput = el('input', {
    class: 'input',
    type: 'file',
    accept: '.md,.markdown,.mdown,.json,.txt,text/markdown,application/json,text/plain',
    on: { change: (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) handleFile(file);
      event.target.value = '';
    } },
  });

  const dropZone = el('div', { class: 'dropzone' },
    el('p', { class: 'dropzone__text', text: 'Datei hierher ziehen oder auswaehlen' }),
    fileInput);
  const detachDrop = enableDropZone(dropZone, (files) => handleFile(files[0]));

  const pasteArea = el('textarea', {
    class: 'input input--area',
    rows: 6,
    placeholder: 'Alternativ eigenen Text hier einfuegen (wird als Markdown gelesen) ...',
  });
  const pasteTitle = el('input', { class: 'input', type: 'text', placeholder: 'Titel fuer diesen Text' });

  view.appendChild(section('Quelle',
    dropZone,
    el('div', { class: 'divider', text: 'oder' }),
    field('Titel', pasteTitle),
    field('Text', pasteArea),
    el('div', { class: 'form__actions' },
      button('Eingefuegten Text uebernehmen', {
        onClick: () => {
          const text = pasteArea.value.trim();
          if (!text) { notify.warn('Es wurde kein Text eingegeben.'); return; }
          const parsed = parseMarkdown(text, { fileName: pasteTitle.value.trim() || 'Eigener Text' });
          setDraft({
            title: pasteTitle.value.trim() || parsed.title || 'Eigener Text',
            format: 'markdown',
            originalFileName: '',
            document: { title: parsed.title, blocks: parsed.blocks },
            rawText: text,
            warnings: [],
          });
        },
      }))));

  view.appendChild(previewHost);
  renderPreview();

  /* ------------------------------------------------------------------ */
  /* Quelle einlesen                                                     */
  /* ------------------------------------------------------------------ */

  async function handleFile(file) {
    if (!file) return;
    const format = detectFormat(file);
    if (format === 'unknown') {
      notify.error(`"${file.name}" hat ein unbekanntes Format. Unterstuetzt werden .md, .json und .txt.`);
      return;
    }

    let content;
    try {
      content = await readFileAsText(file);
    } catch (error) {
      notify.error(error.message);
      return;
    }

    try {
      if (format === 'json') {
        const parsed = parseJsonText(content);
        if (looksLikeAppExport(parsed)) {
          notify.warn('Das ist eine Sicherungsdatei der App, kein Uebungstext. Sie gehoert in den Bereich "Daten".');
          navigate('/daten');
          return;
        }
        const document = jsonToDocument(parsed, { fileName: file.name });
        setDraft({
          title: document.title,
          format: 'json',
          originalFileName: file.name,
          document: { title: document.title, blocks: document.blocks },
          rawText: content,
          warnings: document.warnings,
        });
      } else {
        const parsed = parseMarkdown(content, { fileName: file.name });
        setDraft({
          title: parsed.title,
          format: format === 'text' ? 'text' : 'markdown',
          originalFileName: file.name,
          document: { title: parsed.title, blocks: parsed.blocks },
          rawText: content,
          warnings: [],
        });
      }
    } catch (error) {
      if (error instanceof ImportError) notify.error(error.message);
      else {
        console.error(error);
        notify.error('Die Datei konnte nicht verarbeitet werden.');
      }
    }
  }

  function setDraft(next) {
    draft = next;
    segmentations = {};
    openEditors.clear();
    renderPreview();
    previewHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ------------------------------------------------------------------ */
  /* Vorschau                                                            */
  /* ------------------------------------------------------------------ */

  function renderPreview() {
    clear(previewHost);
    if (!draft) {
      previewHost.appendChild(section('Vorschau', emptyState('Es ist noch keine Quelle geladen.')));
      return;
    }

    const stats = describeDocument(draft.document);
    if (!stats.chars) {
      previewHost.appendChild(section('Vorschau',
        note('Aus dieser Datei liess sich kein Text gewinnen. Enthaelt sie nur Bilder, Tabellen oder Code?', 'warn')));
      return;
    }

    const settings = getState().settings || {};

    const titleInput = el('input', {
      class: 'input', type: 'text', value: draft.title, maxLength: 160,
      dataset: { role: 'source-title' },
    });
    const chunkFields = createChunkFields({
      maxChars: settings.exerciseMaxChars || DEFAULT_GENERATOR_OPTIONS.maxChars,
      snippetMaxChars: settings.snippetMaxChars || DEFAULT_GENERATOR_OPTIONS.snippetMaxChars,
      chunkRatio: settings.chunkRatio,
      linked: settings.linkChunkSizes !== false,
      onChange: () => onOptionChange(),
    });
    const sentenceBoundary = el('input', {
      type: 'checkbox',
      checked: settings.chunkBoundary === 'sentence',
      dataset: { role: 'sentence-boundary' },
    });
    const breakAtBlocks = el('input', {
      type: 'checkbox',
      checked: Boolean(settings.chunkBreakAtBlocks),
      dataset: { role: 'break-at-blocks' },
    });
    const includeHeadings = el('input', { type: 'checkbox', checked: true });
    const includeCode = el('input', { type: 'checkbox', checked: false });

    const modeChecks = GENERATOR_MODES.map((mode) => {
      const input = el('input', {
        type: 'checkbox',
        checked: mode.id === EXERCISE_KINDS.FULLTEXT || mode.id === EXERCISE_KINDS.SNIPPET,
        dataset: { mode: mode.id },
      });
      return { mode, input };
    });

    const boundaryHint = el('p', { class: 'field__hint' });
    const resultHost = el('div', { class: 'import__result' });

    const currentOptions = () => {
      const sizes = chunkFields.values();
      return {
        maxChars: sizes.maxChars,
        snippetMaxChars: sizes.snippetMaxChars,
        boundary: sentenceBoundary.checked ? BOUNDARY.SENTENCE : BOUNDARY.WORD,
        breakAtBlocks: breakAtBlocks.checked,
        includeHeadings: includeHeadings.checked,
        includeCode: includeCode.checked,
      };
    };

    /**
     * Die Bloecke, auf die sich Generator und Schnitt-Editor gleichermassen
     * beziehen. Der Editor muss dieselbe Struktur sehen wie der Generator,
     * sonst passen die Grenzen nicht zu den erzeugten Uebungen.
     */
    const currentBlocks = (options) => selectBlocks(draft.document, options);

    function updateLabels() {
      const bySentence = sentenceBoundary.checked;
      chunkFields.applyBoundaryLabels(bySentence);

      if (bySentence) {
        const sizes = chunkFields.values();
        const limit = Math.max(
          sentenceHardLimit(sizes.maxChars),
          sentenceHardLimit(sizes.snippetMaxChars),
        );
        boundaryHint.textContent =
          'Ein Abschnitt endet immer nach einem Punkt, Ausrufe- oder Fragezeichen. Die Zeichenzahl ist '
          + 'dann nur ein Richtwert: der Abschnitt laeuft bis zum naechsten Satzende weiter. Ein Satz '
          + `wird nie zerschnitten -- erst ab ${fmt.number(limit)} Zeichen ohne jedes Satzzeichen wird `
          + 'doch zwischen zwei Woertern getrennt.';
      } else {
        boundaryHint.textContent =
          'Kein Abschnitt wird laenger als angegeben. Geschnitten wird an Satzgrenzen, wenn moeglich, '
          + 'sonst zwischen zwei Woertern -- dabei kann ein Satz auseinandergerissen werden.';
      }
    }

    /** Optionsaenderung: von Hand verschobene Schnitte werden dabei hinfaellig. */
    function onOptionChange() {
      const adjusted = Object.keys(segmentations)
        .filter((mode) => isModified(segmentations[mode].state, segmentations[mode].reference));
      segmentations = {};
      if (adjusted.length) {
        notify.info('Die von Hand verschobenen Grenzen wurden zurueckgesetzt, weil sich der Zuschnitt geaendert hat.');
      }
      updateLabels();
      updateResult();
    }

    for (const entry of modeChecks) entry.input.addEventListener('change', updateResult);
    for (const input of [includeHeadings, includeCode, sentenceBoundary, breakAtBlocks]) {
      input.addEventListener('change', onOptionChange);
    }

    /* ---------------- Ergebnisvorschau je Modus ---------------- */

    function updateResult() {
      clear(resultHost);
      const options = currentOptions();
      const selected = modeChecks.filter((entry) => entry.input.checked);
      if (!selected.length) {
        resultHost.appendChild(note('Bitte mindestens einen Uebungsmodus auswaehlen.', 'warn'));
        return;
      }
      for (const { mode } of selected) {
        resultHost.appendChild(renderModeBlock(mode, options));
      }
    }

    function renderModeBlock(mode, options) {
      const adjustable = ADJUSTABLE_MODES.includes(mode.id);
      const block = el('div', { class: 'preview-block', dataset: { mode: mode.id } });

      if (!adjustable) {
        const result = generateExercises(draft.document, mode.id, options);
        block.appendChild(el('h3', { class: 'preview-block__title',
          text: `${mode.label} -- ${result.exercises.length} Uebungen` }));
        for (const warning of result.warnings) block.appendChild(note(warning, 'warn'));
        if (result.exercises.length) {
          block.appendChild(el('p', { class: 'preview-block__sample', text: truncate(result.exercises[0].text, 220) }));
        }
        return block;
      }

      const entry = ensureSegmentation(mode.id, options);
      const list = segments(entry.state);
      const summary = describeSegmentation(entry.state);
      const modified = isModified(entry.state, entry.reference);

      block.appendChild(el('h3', { class: 'preview-block__title',
        text: `${mode.label} -- ${list.length} Uebungen` }));

      if (!list.length) {
        block.appendChild(note('Aus dieser Quelle liess sich fuer diesen Modus nichts erzeugen.', 'warn'));
        return block;
      }

      block.appendChild(el('p', { class: 'preview-block__meta', text:
        `${fmt.number(summary.shortest)}--${fmt.number(summary.longest)} Zeichen, im Mittel `
        + `${fmt.number(summary.average)}. ${summary.endingAtBoundary} von ${summary.count} enden an einem `
        + 'Satz- oder Abschnittsende.' }));

      const isOpen = openEditors.has(mode.id);
      const editorHost = el('div', { class: 'segment-editor' });

      const toggle = button(isOpen ? 'Abschnitte ausblenden' : 'Abschnitte anpassen', {
        onClick: () => {
          if (openEditors.has(mode.id)) openEditors.delete(mode.id);
          else openEditors.add(mode.id);
          updateResult();
        },
      });

      const actions = el('div', { class: 'preview-block__actions' }, toggle);
      if (modified) {
        actions.appendChild(el('span', { class: 'badge badge--active', text: 'von Hand angepasst' }));
        actions.appendChild(button('Zuruecksetzen', {
          onClick: () => {
            segmentations[mode.id] = {
              state: entry.reference,
              reference: entry.reference,
            };
            updateResult();
          },
        }));
      }
      block.appendChild(actions);

      if (isOpen) {
        renderSegmentEditor(editorHost, mode, options);
        block.appendChild(editorHost);
      } else {
        block.appendChild(el('p', { class: 'preview-block__sample', text: truncate(list[0].text, 220) }));
      }
      return block;
    }

    /* ---------------- Schnitt-Editor ---------------- */

    function ensureSegmentation(modeId, options) {
      if (segmentations[modeId]) return segmentations[modeId];
      const reference = createSegmentation(currentBlocks(options), chunkOptionsFor(modeId, options));
      segmentations[modeId] = { state: reference, reference };
      return segmentations[modeId];
    }

    /**
     * Ein Klick baut die Liste neu auf. Ohne Merken von Bildlauf und Fokus
     * spraenge die Ansicht bei jedem Schritt nach oben -- mehrfaches
     * Nachjustieren waere damit unmoeglich.
     */
    function applySegmentation(modeId, next) {
      if (!next) return;
      const focus = describeFocus();
      const scrollY = window.scrollY;

      segmentations[modeId] = { ...segmentations[modeId], state: next };
      updateResult();

      window.scrollTo({ top: scrollY });
      restoreFocus(focus);
    }

    function describeFocus() {
      const active = document.activeElement;
      if (!active || !active.dataset || !active.dataset.action) return null;
      const { owner, segment, action } = active.dataset;
      return { owner, segment, action };
    }

    function restoreFocus(focus) {
      if (!focus) return;
      const node = previewHost.querySelector(
        `[data-owner="${focus.owner}"][data-segment="${focus.segment}"][data-action="${focus.action}"]`,
      );
      if (node && !node.disabled) node.focus({ preventScroll: true });
    }

    function renderSegmentEditor(host, mode, options) {
      clear(host);
      const entry = segmentations[mode.id];
      const list = segments(entry.state);
      const label = CHUNK_LABELS[mode.id] || 'Abschnitt';

      host.appendChild(note(
        'Verschiebe das Ende eines Abschnitts wortweise oder zum naechsten Satzende. '
        + 'Der Nachbar passt sich jeweils mit an, es geht kein Text verloren.',
      ));

      const listNode = el('ol', { class: 'segment-list' });
      for (const segment of list) {
        listNode.appendChild(renderSegment(segment, list.length, mode, label));
      }
      host.appendChild(listNode);
    }

    function renderSegment(segment, total, mode, label) {
      const entry = segmentations[mode.id];
      const isLast = segment.index === total - 1;

      const move = (direction, unit) => moveBoundary(entry.state, segment.index, direction, unit);
      const step = (labelText, direction, unit, title, action) => {
        const possible = !isLast && move(direction, unit) !== null;
        return button(labelText, {
          variant: 'small',
          disabled: !possible,
          attrs: { title },
          dataset: { owner: mode.id, segment: String(segment.index), action },
          onClick: () => applySegmentation(mode.id, move(direction, unit)),
        });
      };

      const canSplit = splitSegment(entry.state, segment.index) !== null;

      return el('li', { class: 'segment', dataset: { index: String(segment.index) } },
        el('div', { class: 'segment__head' },
          el('span', { class: 'segment__name', text: `${label} ${segment.index + 1}` }),
          el('span', { class: 'segment__meta', text:
            `${fmt.number(segment.chars)} Zeichen · ${fmt.number(segment.words)} Woerter · ${describeEnd(segment)}` })),
        el('p', { class: 'segment__text', text: segment.text }),
        el('div', { class: 'segment__controls' },
          isLast
            ? el('span', { class: 'muted', text: 'Endet am Textende.' })
            : el('div', { class: 'segment__group' },
              el('span', { class: 'segment__group-label', text: 'Ende:' }),
              step('◀ Satz', -1, 'sentence', 'Zum vorigen Satzende', 'sentence-back'),
              step('◀ Wort', -1, 'word', 'Ein Wort frueher beenden', 'word-back'),
              step('Wort ▶', 1, 'word', 'Ein Wort spaeter beenden', 'word-forward'),
              step('Satz ▶', 1, 'sentence', 'Zum naechsten Satzende', 'sentence-forward')),
          el('div', { class: 'segment__group' },
            button('Teilen', {
              variant: 'small',
              disabled: !canSplit,
              attrs: { title: 'Diesen Abschnitt in zwei teilen' },
              dataset: { owner: mode.id, segment: String(segment.index), action: 'split' },
              onClick: () => applySegmentation(mode.id, splitSegment(entry.state, segment.index)),
            }),
            isLast ? null : button('Vereinen', {
              variant: 'small',
              attrs: { title: 'Mit dem folgenden Abschnitt zusammenlegen' },
              dataset: { owner: mode.id, segment: String(segment.index), action: 'merge' },
              onClick: () => applySegmentation(mode.id, mergeWithNext(entry.state, segment.index)),
            }))));
    }

    /* ---------------- Speichern ---------------- */

    const save = async () => {
      const selected = modeChecks.filter((entry) => entry.input.checked);
      if (!selected.length) { notify.warn('Bitte mindestens einen Uebungsmodus auswaehlen.'); return; }
      const profile = getState().activeProfile;
      if (!profile) { notify.error('Kein aktives Profil.'); return; }

      const options = currentOptions();
      const title = titleInput.value.trim() || draft.title;

      try {
        const source = await sourceRepo.create({
          profileId: profile.id,
          title,
          format: draft.format,
          originalFileName: draft.originalFileName,
          document: { ...draft.document, title },
          rawText: draft.rawText,
          language: guessLanguage(draft.document),
        });

        let created = 0;
        for (const { mode } of selected) {
          const exercises = exercisesForMode(mode.id, options);
          if (!exercises.length) continue;
          const entry = segmentations[mode.id];
          const adjusted = entry && isModified(entry.state, entry.reference);
          await lessonRepo.createWithExercises({
            profileId: profile.id,
            sourceId: source.id,
            title: `${title} -- ${mode.label}`,
            description: adjusted
              ? `${mode.description} Abschnittsgrenzen von Hand angepasst.`
              : mode.description,
            kind: mode.id,
            generator: { mode: mode.id, options, adjusted: Boolean(adjusted) },
          }, exercises);
          created += exercises.length;
        }

        if (!created) {
          await sourceRepo.remove(source.id);
          notify.error('Aus dieser Quelle konnten keine Uebungen erzeugt werden.');
          return;
        }

        await refresh();
        notify.success(`"${title}" importiert -- ${created} Uebungen erzeugt.`);
        navigate('/uebungen');
      } catch (error) {
        console.error(error);
        notify.error('Der Import konnte nicht gespeichert werden.');
      }
    };

    /** Angepasste Aufteilung schlaegt den automatischen Zuschnitt. */
    function exercisesForMode(modeId, options) {
      const entry = segmentations[modeId];
      if (entry && isModified(entry.state, entry.reference)) {
        return exercisesFromTexts(segmentTexts(entry.state), modeId, options.maxExercises);
      }
      return generateExercises(draft.document, modeId, options).exercises;
    }

    previewHost.appendChild(section('Vorschau und Uebungen',
      ...draft.warnings.map((warning) => note(warning, 'warn')),
      el('dl', { class: 'facts' },
        fact('Format', draft.format),
        fact('Zeichen', fmt.number(stats.chars)),
        fact('Woerter', fmt.number(stats.words)),
        fact('Saetze', fmt.number(stats.sentences)),
        fact('Abschnitte', fmt.number(stats.blocks)),
        fact('Sonderzeichen', stats.specialChars.length ? stats.specialChars.join(' ') : 'keine')),
      stats.unsupportedChars.length
        ? note('Diese Zeichen sind auf einer deutschen QWERTZ-Tastatur nicht direkt tippbar und '
          + `bleiben trotzdem im Text: ${stats.unsupportedChars.join(' ')}`, 'warn')
        : null,
      field('Titel der Quelle', titleInput),
      el('fieldset', { class: 'fieldset' },
        el('legend', { text: 'Zuschnitt' }),
        chunkFields.element,
        el('div', { class: 'field field--check' },
          el('label', { class: 'check' }, sentenceBoundary,
            el('span', { text: 'Abschnitte erst am Satzende beenden' })),
          boundaryHint),
        el('div', { class: 'field field--check' },
          el('label', { class: 'check' }, breakAtBlocks,
            el('span', { text: 'Bei Leerzeilen trennen' })),
          el('p', { class: 'field__hint', text:
            'Jeder Absatz wird ein eigener Abschnitt, auch ein kurzer. Die Zeichengrenze '
            + 'teilt dann nur noch lange Absaetze weiter auf. Listenpunkte ohne Leerzeile '
            + 'dazwischen bleiben beieinander, Ueberschriften bleiben beim folgenden Text.' }))),
      el('div', { class: 'field field--check' },
        el('label', { class: 'check' }, includeHeadings, el('span', { text: 'Ueberschriften mitverwenden' })),
        el('label', { class: 'check' }, includeCode, el('span', { text: 'Codebloecke mitverwenden' }))),
      el('fieldset', { class: 'fieldset' },
        el('legend', { text: 'Uebungsmodi' }),
        ...modeChecks.map(({ mode, input }) => el('div', { class: 'field field--check' },
          el('label', { class: 'check' }, input, el('span', { text: mode.label })),
          el('p', { class: 'field__hint', text: mode.description })))),
      resultHost,
      el('div', { class: 'form__actions' },
        button('Importieren und Uebungen erzeugen', { variant: 'primary', onClick: save }),
        button('Verwerfen', { onClick: () => { draft = null; segmentations = {}; renderPreview(); } }))));

    updateLabels();
    updateResult();
  }

  return {
    element: view,
    destroy: () => detachDrop(),
  };
}

/** Woran endet dieser Abschnitt? */
function describeEnd(segment) {
  if (segment.endsAtSentence) return 'endet am Satzende';
  if (segment.endsAtBlock) return 'endet am Abschnittsende';
  return 'endet mitten im Satz';
}

function fact(label, value) {
  return el('div', { class: 'facts__item' },
    el('dt', { text: label }),
    el('dd', { text: String(value) }));
}

function truncate(text, limit) {
  return text.length > limit ? `${text.slice(0, limit)} ...` : text;
}

/** Grobe Spracherkennung -- reicht fuer die Anzeige, mehr ist nicht beabsichtigt. */
function guessLanguage(document) {
  const text = (document.blocks || []).map((block) => block.text).join(' ').toLowerCase();
  if (!text) return 'unknown';
  const german = (text.match(/\b(der|die|das|und|nicht|mit|sich|auch|eine|ist)\b/g) || []).length;
  const english = (text.match(/\b(the|and|not|with|this|also|is|are|of|to)\b/g) || []).length;
  if (german === 0 && english === 0) return 'unknown';
  return german >= english ? 'de' : 'en';
}
