/**
 * Minimale DOM-Hilfen.
 *
 * Bewusst ohne `innerHTML`: alle Texte in dieser App stammen aus importierten
 * Dateien. Wenn nur `textContent` verwendet wird, kann importierter Inhalt
 * konstruktionsbedingt kein Markup einschleusen.
 */

/**
 * @param {string} tag z. B. 'div' oder 'button'
 * @param {object|null} [props] class, text, attrs, dataset, on, sowie direkte Eigenschaften
 * @param {...(Node|string|null|undefined|Array)} children
 * @returns {HTMLElement}
 */
export function el(tag, props, ...children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'on') for (const [type, handler] of Object.entries(value)) node.addEventListener(type, handler);
      else if (key === 'attrs') for (const [name, val] of Object.entries(value)) {
        if (val !== null && val !== undefined && val !== false) node.setAttribute(name, val === true ? '' : String(val));
      }
      else if (key in node) node[key] = value;
      else node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}

/** Haengt Kinder an, flacht Arrays ab und ignoriert leere Werte. */
export function append(parent, children) {
  for (const child of children.flat(4)) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/* ------------------------------------------------------------------ */
/* Wiederkehrende Bausteine                                            */
/* ------------------------------------------------------------------ */

export function section(title, ...children) {
  return el('section', { class: 'card' },
    title ? el('h2', { class: 'card__title', text: title }) : null,
    ...children);
}

export function button(label, options = {}) {
  const { variant = 'default', onClick, type = 'button', ...rest } = options;
  return el('button', {
    class: ['btn', variant !== 'default' ? `btn--${variant}` : null],
    type,
    text: label,
    on: onClick ? { click: onClick } : undefined,
    ...rest,
  });
}

/** Beschriftetes Formularfeld. */
export function field(labelText, control, hint) {
  const id = control.id || `f_${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  return el('div', { class: 'field' },
    el('label', { class: 'field__label', htmlFor: id, text: labelText }),
    control,
    hint ? el('p', { class: 'field__hint', text: hint }) : null);
}

/** Kennzahl-Kachel fuer Dashboard und Ergebnisanzeige. */
export function stat(label, value, hint) {
  return el('div', { class: 'stat' },
    el('span', { class: 'stat__value', text: value }),
    el('span', { class: 'stat__label', text: label }),
    hint ? el('span', { class: 'stat__hint', text: hint }) : null);
}

/**
 * Tabelle aus Kopfzeilen und Zellinhalten.
 * @param {string[]} headers
 * @param {(string|Node)[][]} rows
 */
export function table(headers, rows, options = {}) {
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'table' },
      el('thead', null, el('tr', null, ...headers.map((header) => el('th', { text: header })))),
      el('tbody', null, ...rows.map((cells) => el('tr', null,
        ...cells.map((cell) => el('td', null, cell instanceof Node ? cell : String(cell))))))),
    rows.length === 0 && options.empty ? el('p', { class: 'muted', text: options.empty }) : null);
}

export function emptyState(text, action) {
  return el('div', { class: 'empty' },
    el('p', { class: 'muted', text }),
    action || null);
}

export function note(text, variant = 'info') {
  return el('p', { class: `note note--${variant}`, text });
}
