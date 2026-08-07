/**
 * Markdown -> internes Normalformat.
 *
 * Kein vollstaendiger CommonMark-Parser und keiner, der HTML erzeugt. Ziel ist
 * ausschliesslich: aus einer Markdown-Datei sauberen Fliesstext gewinnen, aus
 * dem sich Tippuebungen schneiden lassen. Formatierungszeichen verschwinden,
 * die Struktur (Ueberschrift / Absatz / Listenpunkt) bleibt erhalten.
 *
 * Ergebnis:
 *   { title: string, blocks: [{ type, text, level? }] }
 */

import { normalizeTypography, collapseWhitespace } from '../core/text.js';

export const BLOCK_TYPES = ['heading', 'paragraph', 'listItem', 'quote', 'code'];

/**
 * @param {string} markdown
 * @param {{fileName?:string, includeCode?:boolean}} [options]
 * @returns {{title:string, blocks:{type:string,text:string,level?:number}[], frontMatter:object}}
 */
export function parseMarkdown(markdown, options = {}) {
  const includeCode = Boolean(options.includeCode);
  const source = String(markdown == null ? '' : markdown).replace(/\r\n?/g, '\n');
  const { body, frontMatter } = extractFrontMatter(source);

  const lines = body.split('\n');
  const blocks = [];
  let paragraph = [];
  let inCodeFence = false;
  let codeFenceMarker = '';
  let codeLines = [];

  /**
   * Stand vor diesem Block eine Leerzeile?
   *
   * Markdown trennt Absaetze durch Leerzeilen, Listenpunkte derselben Liste
   * dagegen nicht. Diese Unterscheidung geht beim Zerlegen sonst verloren --
   * der Zuschnitt braucht sie fuer die Option "bei Leerzeilen trennen".
   * Der Textanfang zaehlt als Trennung.
   */
  let sawBlank = true;
  let paragraphBlank = true;

  const pushBlock = (block) => {
    blocks.push({ ...block, blankBefore: sawBlank });
    sawBlank = false;
  };

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = cleanInline(paragraph.join(' '));
    if (text) {
      blocks.push({ type: 'paragraph', text, blankBefore: paragraphBlank });
      sawBlank = false;
    }
    paragraph = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, '    ');

    // Codebloecke werden am Stueck durchgereicht, damit ihr Inhalt nicht als
    // Markdown missverstanden wird.
    const fence = line.match(/^\s{0,3}(```+|~~~+)(.*)$/);
    if (fence) {
      if (!inCodeFence) {
        flushParagraph();
        inCodeFence = true;
        codeFenceMarker = fence[1][0];
        codeLines = [];
      } else if (fence[1][0] === codeFenceMarker) {
        inCodeFence = false;
        if (includeCode) {
          const text = collapseWhitespace(codeLines.join(' '));
          if (text) pushBlock({ type: 'code', text });
        }
        codeLines = [];
      }
      continue;
    }
    if (inCodeFence) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();

    if (!trimmed) { flushParagraph(); sawBlank = true; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { flushParagraph(); continue; }
    if (/^<!--/.test(trimmed)) { flushParagraph(); continue; }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      const text = cleanInline(heading[2].replace(/\s*#+\s*$/, ''));
      if (text) pushBlock({ type: 'heading', level: heading[1].length, text });
      continue;
    }

    const quote = trimmed.match(/^>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      const text = cleanInline(quote[1]);
      if (text) pushBlock({ type: 'quote', text });
      continue;
    }

    const listItem = trimmed.match(/^(?:[-*+]|\d{1,3}[.)])\s+(.*)$/);
    if (listItem) {
      flushParagraph();
      const text = cleanInline(listItem[1].replace(/^\[[ xX]\]\s*/, ''));
      if (text) pushBlock({ type: 'listItem', text });
      continue;
    }

    // Tabellenzeilen: Trennzeile verwerfen, Zellen als Absatz zusammenfuehren.
    if (/^\|.*\|$/.test(trimmed)) {
      flushParagraph();
      if (/^\|[\s:|-]+\|$/.test(trimmed)) continue;
      const cells = trimmed.slice(1, -1).split('|').map((cell) => cleanInline(cell)).filter(Boolean);
      if (cells.length) pushBlock({ type: 'paragraph', text: cells.join(' ') });
      continue;
    }

    if (paragraph.length === 0) { paragraphBlank = sawBlank; sawBlank = false; }
    paragraph.push(trimmed);
  }

  if (inCodeFence && includeCode && codeLines.length) {
    const text = collapseWhitespace(codeLines.join(' '));
    if (text) pushBlock({ type: 'code', text });
  }
  flushParagraph();

  const title = pickTitle(frontMatter, blocks, options.fileName);
  return { title, blocks, frontMatter };
}

/** YAML-Frontmatter, aber nur `key: value` -- mehr braucht der Import nicht. */
function extractFrontMatter(source) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { body: source, frontMatter: {} };

  const frontMatter = {};
  for (const line of match[1].split('\n')) {
    const pair = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!pair) continue;
    frontMatter[pair[1]] = pair[2].trim().replace(/^["']|["']$/g, '');
  }
  return { body: source.slice(match[0].length), frontMatter };
}

function pickTitle(frontMatter, blocks, fileName) {
  if (frontMatter && typeof frontMatter.title === 'string' && frontMatter.title) {
    return frontMatter.title;
  }
  const firstHeading = blocks.find((block) => block.type === 'heading');
  if (firstHeading) return firstHeading.text;
  if (fileName) return String(fileName).replace(/\.[a-z0-9]+$/i, '');
  const firstParagraph = blocks.find((block) => block.type === 'paragraph');
  if (firstParagraph) return firstParagraph.text.slice(0, 60);
  return 'Ohne Titel';
}

/**
 * Entfernt Inline-Auszeichnungen und HTML.
 * @param {string} input
 */
export function cleanInline(input) {
  let text = String(input == null ? '' : input);

  // Maskierte Zeichen zuerst beiseitelegen: `\*Stern\*` darf nicht als
  // Kursivschrift verstanden werden. Die Platzhalter kommen ganz am Ende zurueck.
  const escaped = [];
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!])/g, (match, char) => {
    escaped.push(char);
    return `\u0000${escaped.length - 1}\u0000`;
  });

  text = text.replace(/<[^>\n]{0,200}>/g, ' ');       // HTML-Tags
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');  // Bilder ganz entfernen
  text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'); // Inline-Links
  text = text.replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1'); // Referenz-Links
  text = text.replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1'); // Autolinks
  text = text.replace(/`{1,3}([^`]*)`{1,3}/g, '$1');  // Inline-Code
  text = text.replace(/~~([^~]+)~~/g, '$1');          // Durchgestrichen
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '$1');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  // Unterstriche nur an Wortgrenzen aufloesen, damit snake_case heil bleibt.
  text = text.replace(/(^|[^\w])__([^_]+)__(?=$|[^\w])/g, '$1$2');
  text = text.replace(/(^|[^\w])_([^_\n]+)_(?=$|[^\w])/g, '$1$2');

  const cleaned = collapseWhitespace(normalizeTypography(text));
  // Maskierte Zeichen zurueckholen, jetzt ohne Markdown-Bedeutung.
  return cleaned.replace(/\u0000(\d+)\u0000/g, (match, index) => escaped[Number(index)] ?? '');
}

/**
 * Die Bloecke, die in eine Uebung eingehen sollen.
 *
 * Einzige Stelle, an der diese Auswahl getroffen wird -- Generator, Zuschnitt
 * und Schnitt-Editor muessen zwingend denselben Ausschnitt sehen, sonst passen
 * die Abschnittsgrenzen nicht zu den erzeugten Uebungen.
 *
 * @param {{blocks:{type:string,text:string}[]}} document
 * @param {{includeHeadings?:boolean, includeCode?:boolean}} [options]
 * @returns {{type:string, text:string}[]}
 */
export function selectBlocks(document, options = {}) {
  const includeHeadings = options.includeHeadings !== false;
  const includeCode = Boolean(options.includeCode);
  const blocks = (document && document.blocks) || [];
  return blocks.filter((block) => {
    if (!block || !block.text) return false;
    if (block.type === 'heading') return includeHeadings;
    if (block.type === 'code') return includeCode;
    return true;
  });
}

/**
 * Fuegt die Bloecke zu einem Fliesstext zusammen -- Grundlage fuer die
 * Zeichen- und Worthaeufigkeiten einer Quelle.
 * @param {{blocks:{type:string,text:string}[]}} document
 * @param {{includeHeadings?:boolean, includeCode?:boolean}} [options]
 */
export function documentToText(document, options = {}) {
  return selectBlocks(document, options).map((block) => block.text).join(' ');
}
