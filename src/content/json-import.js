/**
 * JSON -> internes Normalformat.
 *
 * Der Importer akzeptiert bewusst mehrere Gestalten, weil eigene Textsammlungen
 * selten genau so aussehen, wie eine App sie gern haette. Alles landet am Ende
 * in derselben Blockstruktur wie der Markdown-Import.
 */

import { collapseWhitespace, normalizeTypography } from '../core/text.js';
import { parseMarkdown, BLOCK_TYPES } from './markdown.js';

/** Kennung, an der eine Datendatei der App erkannt wird. */
export const APP_EXPORT_FORMAT = 'typing-fritze-export';

export class ImportError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'ImportError';
    this.details = details;
  }
}

/**
 * Handelt es sich um einen Profil-/Fortschrittsexport statt um Uebungstext?
 * @param {unknown} value
 */
export function looksLikeAppExport(value) {
  return Boolean(
    value && typeof value === 'object' && !Array.isArray(value)
    && (value.format === APP_EXPORT_FORMAT || (Array.isArray(value.profiles) && value.modelVersion)),
  );
}

/**
 * Liest JSON-Text und liefert das geparste Objekt mit verstaendlicher
 * Fehlermeldung im Fehlerfall.
 * @param {string} text
 */
export function parseJsonText(text) {
  try {
    return JSON.parse(String(text));
  } catch (error) {
    const position = String(error.message).match(/position (\d+)/);
    const hint = position ? ` (etwa bei Zeichen ${position[1]})` : '';
    throw new ImportError(`Die Datei enthaelt kein gueltiges JSON${hint}.`, error.message);
  }
}

const TEXT_ARRAY_KEYS = ['blocks', 'paragraphs', 'texts', 'items', 'sections', 'entries', 'content', 'exercises'];
const TEXT_KEYS = ['text', 'content', 'body', 'value', 'markdown'];
const TITLE_KEYS = ['title', 'name', 'heading', 'label'];

/**
 * @param {unknown} value bereits geparstes JSON
 * @param {{fileName?:string}} [options]
 * @returns {{title:string, blocks:{type:string,text:string,level?:number}[], warnings:string[]}}
 */
export function jsonToDocument(value, options = {}) {
  const warnings = [];
  const blocks = [];
  let title = '';

  const pushText = (text, type = 'paragraph', level) => {
    const clean = collapseWhitespace(normalizeTypography(text));
    if (!clean) return;
    blocks.push(level ? { type, text: clean, level } : { type, text: clean });
  };

  const handleEntry = (entry, depth) => {
    if (entry == null) return;
    if (typeof entry === 'string') { pushText(entry); return; }
    if (typeof entry === 'number' || typeof entry === 'boolean') { pushText(String(entry)); return; }
    if (Array.isArray(entry)) {
      if (depth > 4) { warnings.push('Sehr tief verschachtelte Struktur wurde abgeschnitten.'); return; }
      for (const item of entry) handleEntry(item, depth + 1);
      return;
    }
    if (typeof entry !== 'object') return;

    // Bereits im Normalformat?
    if (typeof entry.type === 'string' && typeof entry.text === 'string') {
      const type = BLOCK_TYPES.includes(entry.type) ? entry.type : 'paragraph';
      pushText(entry.text, type, type === 'heading' ? (Number(entry.level) || 2) : undefined);
      return;
    }

    const entryTitle = firstString(entry, TITLE_KEYS);
    if (entryTitle) pushText(entryTitle, 'heading', 2);

    const entryText = firstString(entry, TEXT_KEYS);
    if (entryText) {
      // Ein Markdown-Feld wird als Markdown gelesen, nicht als Rohtext.
      if (typeof entry.markdown === 'string' && entry.markdown === entryText) {
        const parsed = parseMarkdown(entryText);
        blocks.push(...parsed.blocks);
      } else {
        pushText(entryText);
      }
    }

    for (const key of TEXT_ARRAY_KEYS) {
      if (Array.isArray(entry[key])) {
        if (depth > 4) { warnings.push('Sehr tief verschachtelte Struktur wurde abgeschnitten.'); continue; }
        for (const item of entry[key]) handleEntry(item, depth + 1);
      }
    }

    if (!entryTitle && !entryText && !TEXT_ARRAY_KEYS.some((key) => Array.isArray(entry[key]))) {
      // Unbekannte Objektform: alle Zeichenkettenwerte einsammeln.
      const strings = Object.values(entry).filter((v) => typeof v === 'string' && v.trim().length > 2);
      if (strings.length) {
        warnings.push('Unbekannte Objektstruktur -- alle Textfelder wurden uebernommen.');
        for (const item of strings) pushText(item);
      }
    }
  };

  if (typeof value === 'string') {
    pushText(value);
  } else if (Array.isArray(value)) {
    handleEntry(value, 0);
  } else if (value && typeof value === 'object') {
    title = firstString(value, TITLE_KEYS) || '';
    const rootText = firstString(value, TEXT_KEYS);
    if (typeof value.markdown === 'string') {
      const parsed = parseMarkdown(value.markdown, { fileName: options.fileName });
      blocks.push(...parsed.blocks);
      if (!title) title = parsed.title;
    } else if (rootText) {
      pushText(rootText);
    }
    for (const key of TEXT_ARRAY_KEYS) {
      if (Array.isArray(value[key])) handleEntry(value[key], 1);
    }
    if (!blocks.length) handleEntry(value, 1);
  } else {
    throw new ImportError('Die Datei enthaelt keine verwertbaren Texte.');
  }

  if (!blocks.length) {
    throw new ImportError(
      'In der JSON-Datei wurde kein Text gefunden. Erwartet werden z. B. '
      + '{ "title": "...", "text": "..." } oder eine Liste von Texten.',
    );
  }

  if (!title) {
    const heading = blocks.find((block) => block.type === 'heading');
    title = heading ? heading.text
      : (options.fileName ? String(options.fileName).replace(/\.[a-z0-9]+$/i, '') : 'Ohne Titel');
  }

  return { title, blocks, warnings: [...new Set(warnings)] };
}

function firstString(object, keys) {
  for (const key of keys) {
    const value = object[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}
