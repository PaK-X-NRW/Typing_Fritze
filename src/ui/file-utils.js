/**
 * Dateien lesen und schreiben -- ausschliesslich ueber `<input type="file">`
 * und einen Download-Link.
 *
 * Die File System Access API wird bewusst nicht verwendet: sie fehlt in Safari
 * vollstaendig und waere damit ein Chromium-only-Kern. Der klassische Weg
 * funktioniert in beiden Browsern gleich.
 */

/** Grenze fuer Importe -- schuetzt vor versehentlich gewaehlten Riesendateien. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;

export class FileReadError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FileReadError';
  }
}

/**
 * Liest eine Datei als UTF-8-Text.
 * @param {File} file
 * @returns {Promise<string>}
 */
export function readFileAsText(file) {
  if (!file) return Promise.reject(new FileReadError('Es wurde keine Datei ausgewaehlt.'));
  if (file.size > MAX_FILE_BYTES) {
    return Promise.reject(new FileReadError(
      `Die Datei ist mit ${Math.round(file.size / 1024)} kB zu gross (Grenze: ${MAX_FILE_BYTES / 1024 / 1024} MB).`,
    ));
  }

  // `File.text()` fehlt in aelteren Safari-Versionen -- FileReader ist der
  // gemeinsame Nenner.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new FileReadError('Die Datei konnte nicht gelesen werden.'));
    reader.readAsText(file, 'utf-8');
  });
}

/** Erkennt das Importformat an Dateiendung und MIME-Typ. */
export function detectFormat(file) {
  const name = (file && file.name ? file.name : '').toLowerCase();
  if (name.endsWith('.md') || name.endsWith('.markdown') || name.endsWith('.mdown')) return 'markdown';
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.txt') || name.endsWith('.text')) return 'text';
  const type = (file && file.type) || '';
  if (type.includes('json')) return 'json';
  if (type.includes('markdown')) return 'markdown';
  if (type.startsWith('text/')) return 'text';
  return 'unknown';
}

/**
 * Loest einen Download aus.
 * @param {string} fileName
 * @param {string} content
 * @param {string} [mimeType]
 */
export function downloadText(fileName, content, mimeType = 'application/json') {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Safari braucht einen Moment, bevor die URL freigegeben werden darf.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** @param {string} fileName @param {unknown} data */
export function downloadJson(fileName, data) {
  downloadText(fileName, JSON.stringify(data, null, 2), 'application/json');
}

/**
 * Verkabelt eine Flaeche als Ablageziel fuer Dateien.
 * @param {HTMLElement} element
 * @param {(files:File[])=>void} onFiles
 * @returns {()=>void} Abmeldefunktion
 */
export function enableDropZone(element, onFiles) {
  const stop = (event) => { event.preventDefault(); event.stopPropagation(); };
  const enter = (event) => { stop(event); element.classList.add('is-dragover'); };
  const leave = (event) => { stop(event); element.classList.remove('is-dragover'); };
  const drop = (event) => {
    leave(event);
    const files = event.dataTransfer ? [...event.dataTransfer.files] : [];
    if (files.length) onFiles(files);
  };

  element.addEventListener('dragenter', enter);
  element.addEventListener('dragover', enter);
  element.addEventListener('dragleave', leave);
  element.addEventListener('drop', drop);

  return () => {
    element.removeEventListener('dragenter', enter);
    element.removeEventListener('dragover', enter);
    element.removeEventListener('dragleave', leave);
    element.removeEventListener('drop', drop);
  };
}
