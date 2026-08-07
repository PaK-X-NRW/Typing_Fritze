/**
 * Kurznachrichten und Bestaetigungsdialoge.
 *
 * `window.confirm` waere einfacher, blockiert aber den Hauptthread und sieht in
 * Safari und Chromium unterschiedlich aus. Der eigene Dialog nutzt `<dialog>`
 * mit Rueckfall auf eine einfache Overlay-Darstellung.
 */

import { el, button } from './dom.js';

let container = null;

function ensureContainer() {
  if (container && document.body.contains(container)) return container;
  container = el('div', { class: 'toasts', attrs: { role: 'status', 'aria-live': 'polite' } });
  document.body.appendChild(container);
  return container;
}

/**
 * @param {string} message
 * @param {{variant?:'info'|'success'|'error'|'warn', timeout?:number}} [options]
 */
export function toast(message, options = {}) {
  const variant = options.variant || 'info';
  const timeout = options.timeout ?? (variant === 'error' ? 8000 : 4000);
  const node = el('div', { class: `toast toast--${variant}` },
    el('span', { class: 'toast__text', text: message }),
    el('button', {
      class: 'toast__close',
      type: 'button',
      text: '×',
      attrs: { 'aria-label': 'Meldung schliessen' },
      on: { click: () => node.remove() },
    }));
  ensureContainer().appendChild(node);
  if (timeout > 0) setTimeout(() => node.remove(), timeout);
  return node;
}

export const notify = {
  info: (message) => toast(message, { variant: 'info' }),
  success: (message) => toast(message, { variant: 'success' }),
  warn: (message) => toast(message, { variant: 'warn' }),
  error: (message) => toast(message, { variant: 'error' }),
};

/**
 * Bestaetigungsdialog.
 * @param {{title:string, message:string, confirmLabel?:string, cancelLabel?:string, danger?:boolean}} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog(options) {
  const {
    title, message, confirmLabel = 'Bestaetigen',
    cancelLabel = 'Abbrechen', danger = false,
  } = options;

  return new Promise((resolve) => {
    const supportsDialog = typeof HTMLDialogElement !== 'undefined'
      && typeof HTMLDialogElement.prototype.showModal === 'function';

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      close();
      resolve(value);
    };

    const body = el('div', { class: 'dialog__body' },
      el('h2', { class: 'dialog__title', text: title }),
      el('p', { class: 'dialog__message', text: message }),
      el('div', { class: 'dialog__actions' },
        button(cancelLabel, { onClick: () => finish(false) }),
        button(confirmLabel, { variant: danger ? 'danger' : 'primary', onClick: () => finish(true) })));

    let root;
    let close;

    if (supportsDialog) {
      root = el('dialog', { class: 'dialog' }, body);
      root.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); });
      close = () => { try { root.close(); } catch (_) { /* bereits zu */ } root.remove(); };
      document.body.appendChild(root);
      root.showModal();
    } else {
      root = el('div', { class: 'dialog-fallback' }, el('div', { class: 'dialog' }, body));
      root.addEventListener('click', (event) => { if (event.target === root) finish(false); });
      close = () => root.remove();
      document.body.appendChild(root);
    }

    const onKey = (event) => { if (event.key === 'Escape') finish(false); };
    document.addEventListener('keydown', onKey);
    const originalClose = close;
    close = () => { document.removeEventListener('keydown', onKey); originalClose(); };

    const confirmButton = root.querySelector('.btn--primary, .btn--danger');
    if (confirmButton) confirmButton.focus();
  });
}
