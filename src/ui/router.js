/**
 * Hash-Router.
 *
 * GitHub Pages kann keine Server-Rewrites -- ein History-API-Router wuerde bei
 * jedem Neuladen einer Unterseite einen 404 liefern. Der Hash umgeht das
 * vollstaendig und funktioniert zusaetzlich beim Oeffnen der Datei ueber
 * `file://`.
 */

/** @typedef {{path:string, params:Record<string,string>, query:URLSearchParams}} Route */

const routes = [];
let notFoundHandler = null;
let currentDispose = null;
let currentPath = null;

/**
 * @param {string} pattern z. B. '/tippen/:exerciseId'
 * @param {(route:Route)=>(void|(()=>void)|Promise<void|(()=>void)>)} handler
 */
export function route(pattern, handler) {
  const segments = pattern.split('/').filter(Boolean);
  routes.push({ pattern, segments, handler });
}

export function setNotFound(handler) {
  notFoundHandler = handler;
}

/** Aktueller Pfad ohne Rautezeichen, immer mit fuehrendem Schraegstrich. */
export function currentRoute() {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, queryString = ''] = raw.split('?');
  return {
    path: path.startsWith('/') ? path : `/${path}`,
    query: new URLSearchParams(queryString),
  };
}

export function navigate(path, { replace = false } = {}) {
  const target = `#${path.startsWith('/') ? path : `/${path}`}`;
  if (window.location.hash === target) {
    handleChange();
    return;
  }
  if (replace) window.location.replace(target);
  else window.location.hash = target;
}

function match(path) {
  const parts = path.split('/').filter(Boolean);
  for (const entry of routes) {
    if (entry.segments.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < entry.segments.length; i += 1) {
      const segment = entry.segments[i];
      if (segment.startsWith(':')) params[segment.slice(1)] = decodeURIComponent(parts[i]);
      else if (segment !== parts[i]) { ok = false; break; }
    }
    if (ok) return { entry, params };
  }
  return null;
}

async function handleChange() {
  const { path, query } = currentRoute();
  const matched = match(path);

  if (typeof currentDispose === 'function') {
    try { currentDispose(); } catch (error) { console.error('Aufraeumen der Ansicht fehlgeschlagen', error); }
  }
  currentDispose = null;
  currentPath = path;

  const context = { path, params: matched ? matched.params : {}, query };
  const handler = matched ? matched.entry.handler : notFoundHandler;
  if (!handler) return;

  try {
    const dispose = await handler(context);
    // Waehrend des Ladens kann bereits weiternavigiert worden sein.
    if (currentPath === path) currentDispose = typeof dispose === 'function' ? dispose : null;
    else if (typeof dispose === 'function') dispose();
  } catch (error) {
    console.error('Ansicht konnte nicht geladen werden', error);
    if (notFoundHandler && handler !== notFoundHandler) notFoundHandler({ ...context, error });
  }
}

export function startRouter() {
  window.addEventListener('hashchange', handleChange);
  if (!window.location.hash) window.location.replace('#/');
  else handleChange();
}

/** Erzwingt einen Neuaufbau der aktuellen Ansicht. */
export function reload() {
  handleChange();
}
