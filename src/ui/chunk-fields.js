/**
 * Die Eingabefelder fuer die beiden Abschnittslaengen -- geteilt zwischen dem
 * Importbereich und den Einstellungen.
 *
 * Beide Orte brauchen dieselben drei Felder samt Kopplung; getrennt gepflegt
 * liefen sie unweigerlich auseinander. Die Rechenarbeit steckt in
 * `syncChunkSizes` und ist dort ohne DOM testbar.
 */

import { el, field } from './dom.js';
import { syncChunkSizes, CHUNK_SIZE_LIMITS, DEFAULT_CHUNK_RATIO } from '../core/text.js';

/**
 * @param {{maxChars?:number, snippetMaxChars?:number, chunkRatio?:number,
 *          linked?:boolean, onChange?:(values:object)=>void}} [config]
 * @returns {{element:HTMLElement, values:()=>object, applyBoundaryLabels:(bySentence:boolean)=>void}}
 */
export function createChunkFields(config = {}) {
  const start = syncChunkSizes({
    maxChars: config.maxChars,
    snippetMaxChars: config.snippetMaxChars,
    chunkRatio: config.chunkRatio,
  }, 'none');

  const maxCharsInput = el('input', {
    class: 'input input--narrow',
    type: 'number',
    min: CHUNK_SIZE_LIMITS.fulltext.min,
    max: CHUNK_SIZE_LIMITS.fulltext.max,
    step: 10,
    value: start.maxChars,
    dataset: { role: 'max-chars' },
  });

  const snippetInput = el('input', {
    class: 'input input--narrow',
    type: 'number',
    min: CHUNK_SIZE_LIMITS.snippet.min,
    max: CHUNK_SIZE_LIMITS.snippet.max,
    step: 10,
    value: start.snippetMaxChars,
    dataset: { role: 'snippet-chars' },
  });

  const ratioInput = el('input', {
    class: 'input input--narrow',
    type: 'number',
    min: CHUNK_SIZE_LIMITS.ratio.min,
    max: CHUNK_SIZE_LIMITS.ratio.max,
    step: 0.1,
    value: start.chunkRatio,
    dataset: { role: 'chunk-ratio' },
  });

  const linkInput = el('input', {
    type: 'checkbox',
    checked: config.linked !== false,
    dataset: { role: 'link-sizes' },
  });

  const maxCharsField = field('Max. Zeichen je Volltext-Abschnitt', maxCharsInput);
  const snippetField = field('Max. Zeichen je Kurzabschnitt', snippetInput);
  const ratioField = field('Verhaeltnis', ratioInput);
  const ratioHint = el('p', { class: 'field__hint' });
  ratioField.appendChild(ratioHint);

  /** Sichtbare Werte -- immer die begrenzten, nie die roh eingetippten. */
  function current() {
    return {
      maxChars: Number(maxCharsInput.value),
      snippetMaxChars: Number(snippetInput.value),
      chunkRatio: Number(ratioInput.value),
    };
  }

  function write(values) {
    maxCharsInput.value = String(values.maxChars);
    snippetInput.value = String(values.snippetMaxChars);
    ratioInput.value = String(values.chunkRatio);
    updateHint(values);
  }

  function updateHint(values) {
    ratioField.hidden = !linkInput.checked;
    ratioHint.textContent = linkInput.checked
      ? `Ein Volltext-Abschnitt ist ${format(values.chunkRatio)}-mal so lang wie ein Kurzabschnitt. `
        + 'Wird einer der beiden Werte geaendert, zieht der andere nach.'
      : '';
  }

  /**
   * Ein Feld wurde angefasst. Bei aktiver Kopplung zieht der jeweils andere
   * Wert nach; ohne Kopplung wird nur begrenzt.
   * @param {'maxChars'|'snippetMaxChars'|'chunkRatio'} changed
   */
  function handle(changed) {
    const next = syncChunkSizes(current(), linkInput.checked ? changed : 'none');
    write(next);
    if (config.onChange) config.onChange(next);
  }

  maxCharsInput.addEventListener('change', () => handle('maxChars'));
  snippetInput.addEventListener('change', () => handle('snippetMaxChars'));
  ratioInput.addEventListener('change', () => handle('chunkRatio'));
  linkInput.addEventListener('change', () => {
    // Beim Einschalten gilt das Verhaeltnis, das gerade tatsaechlich besteht.
    // Die Werte werden einmalig darauf ausgerichtet -- sonst zeigte das Feld
    // ein Verhaeltnis an, das nicht zu den Zahlen daneben passt.
    const next = syncChunkSizes(current(), linkInput.checked ? 'chunkRatio' : 'none');
    write(next);
    if (config.onChange) config.onChange(next);
  });

  const element = el('div', { class: 'chunk-fields' },
    el('div', { class: 'grid-two' }, maxCharsField, snippetField),
    el('div', { class: 'field field--check' },
      el('label', { class: 'check' }, linkInput,
        el('span', { text: 'Beide Laengen gekoppelt halten' }))),
    ratioField);

  updateHint(start);

  return {
    element,

    values() {
      return {
        ...syncChunkSizes(current(), 'none'),
        linkChunkSizes: linkInput.checked,
      };
    },

    /**
     * Im Satzende-Modus sind die Zahlen Richtwerte statt Obergrenzen -- die
     * Beschriftung muss das sagen, sonst versteht niemand, warum ein Abschnitt
     * laenger ausfaellt als eingestellt.
     */
    applyBoundaryLabels(bySentence) {
      maxCharsField.querySelector('.field__label').textContent = bySentence
        ? 'Richtwert Zeichen je Volltext-Abschnitt'
        : 'Max. Zeichen je Volltext-Abschnitt';
      snippetField.querySelector('.field__label').textContent = bySentence
        ? 'Richtwert Zeichen je Kurzabschnitt'
        : 'Max. Zeichen je Kurzabschnitt';
    },
  };
}

function format(value) {
  return String(value).replace('.', ',');
}

export { DEFAULT_CHUNK_RATIO };
