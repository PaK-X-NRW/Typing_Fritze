/**
 * Tastatureingabe fuer die Typing-Ansicht.
 *
 * Warum ein verstecktes `<textarea>` und `beforeinput` statt `keydown`:
 *
 *  - Tote Tasten des deutschen Layouts (`´`, `` ` ``, `^`) liefern bei `keydown`
 *    nur `key === 'Dead'`. Erst die Komposition ergibt das fertige Zeichen.
 *  - Safari und Chromium melden Modifikatoren bei `keydown` unterschiedlich,
 *    `beforeinput` liefert in beiden Faellen direkt das eingefuegte Zeichen.
 *  - Ein Textfeld bringt Fokusverwaltung und Barrierefreiheit mit.
 *
 * `insertCompositionText` ist nicht abbrechbar; solche Eingaben werden deshalb
 * ueber `compositionend` verarbeitet und das Feld anschliessend geleert.
 */

/**
 * @param {HTMLTextAreaElement} element
 * @param {{onInsert:(text:string)=>void, onBackspace:()=>void,
 *          onPasteBlocked?:()=>void, onFocusChange?:(focused:boolean)=>void}} handlers
 * @returns {()=>void} Abmeldefunktion
 */
export function attachInputCapture(element, handlers) {
  const { onInsert, onBackspace, onPasteBlocked, onFocusChange } = handlers;

  const supportsBeforeInput = typeof window !== 'undefined' && 'onbeforeinput' in element;
  let composing = false;
  let handled = false;

  const reset = () => { element.value = ''; };

  const onBeforeInput = (event) => {
    handled = false;
    const type = event.inputType || '';

    if (type.startsWith('delete')) {
      if (event.cancelable) event.preventDefault();
      handled = true;
      onBackspace();
      reset();
      return;
    }
    if (type === 'insertFromPaste' || type === 'insertFromDrop' || type === 'insertFromYank') {
      if (event.cancelable) event.preventDefault();
      handled = true;
      reset();
      if (onPasteBlocked) onPasteBlocked();
      return;
    }
    if (type === 'insertLineBreak' || type === 'insertParagraph') {
      if (event.cancelable) event.preventDefault();
      handled = true;
      return;
    }
    if (type === 'insertText' || type === 'insertReplacementText') {
      if (event.data && event.cancelable) {
        event.preventDefault();
        handled = true;
        onInsert(event.data);
      }
    }
    // insertCompositionText: nicht abbrechbar, siehe compositionend.
  };

  const onCompositionStart = () => { composing = true; handled = false; };

  const onCompositionEnd = (event) => {
    composing = false;
    handled = true;
    if (event.data) onInsert(event.data);
    reset();
  };

  const onInput = () => {
    if (composing) return;
    if (!handled && element.value) onInsert(element.value);
    handled = false;
    reset();
  };

  /** Rueckfall fuer Umgebungen ohne `beforeinput` und fuer Backspace-Sonderfaelle. */
  const onKeyDown = (event) => {
    if (event.key === 'Backspace') {
      if (!supportsBeforeInput) {
        event.preventDefault();
        onBackspace();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (supportsBeforeInput) return;
    if (event.key && event.key.length === 1) {
      event.preventDefault();
      onInsert(event.key);
    }
  };

  const onPaste = (event) => {
    event.preventDefault();
    if (onPasteBlocked) onPasteBlocked();
  };

  const onFocus = () => { if (onFocusChange) onFocusChange(true); };
  const onBlur = () => { if (onFocusChange) onFocusChange(false); };

  element.addEventListener('beforeinput', onBeforeInput);
  element.addEventListener('compositionstart', onCompositionStart);
  element.addEventListener('compositionend', onCompositionEnd);
  element.addEventListener('input', onInput);
  element.addEventListener('keydown', onKeyDown);
  element.addEventListener('paste', onPaste);
  element.addEventListener('copy', (event) => event.preventDefault());
  element.addEventListener('cut', (event) => event.preventDefault());
  element.addEventListener('focus', onFocus);
  element.addEventListener('blur', onBlur);

  return () => {
    element.removeEventListener('beforeinput', onBeforeInput);
    element.removeEventListener('compositionstart', onCompositionStart);
    element.removeEventListener('compositionend', onCompositionEnd);
    element.removeEventListener('input', onInput);
    element.removeEventListener('keydown', onKeyDown);
    element.removeEventListener('paste', onPaste);
    element.removeEventListener('focus', onFocus);
    element.removeEventListener('blur', onBlur);
  };
}

/**
 * Erzeugt das versteckte Eingabefeld. Autokorrektur und Rechtschreibpruefung
 * sind aus -- sonst korrigiert Safari die Eingabe hinter dem Ruecken der App.
 */
export function createCaptureField() {
  const field = document.createElement('textarea');
  field.className = 'typing__capture';
  field.setAttribute('autocomplete', 'off');
  field.setAttribute('autocorrect', 'off');
  field.setAttribute('autocapitalize', 'off');
  field.setAttribute('spellcheck', 'false');
  field.setAttribute('aria-label', 'Eingabefeld fuer die Tippuebung');
  field.rows = 1;
  return field;
}
