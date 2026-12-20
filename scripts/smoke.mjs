/**
 * Runtime smoke test: executes the production bundle inside jsdom and checks
 * that the React tree mounts and renders the arph0nx shell without throwing.
 * Firestore/network calls are expected to fail offline — errors must be caught.
 *
 * Usage: node scripts/smoke.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const distHtml = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8');
const jsMatch = distHtml.match(/assets\/index-[\w-]+\.js/);
if (!jsMatch) {
  console.error('SMOKE FAIL: bundle not found in dist/index.html');
  process.exit(1);
}
const bundlePath = path.join(root, 'dist', jsMatch[0]);

const dom = new JSDOM(distHtml, {
  url: 'https://example.test/',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});

const { window } = dom;

// Offline stubs — the app must degrade gracefully.
window.scrollTo = () => {};
window.fetch = () => Promise.reject(new Error('offline-smoke-test'));
window.matchMedia =
  window.matchMedia ||
  (() => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false;
    },
  }));

const errors = [];
const origError = console.error;
console.error = (...args) => {
  errors.push(args.map(String).join(' '));
  origError(...args);
};
window.addEventListener('error', (e) => errors.push(`window.error: ${e.message}`));
window.addEventListener('unhandledrejection', (e) =>
  errors.push(`unhandledrejection: ${String(e.reason)}`)
);

// Install globals expected by the bundle.
const globals = [
  'window',
  'document',
  'navigator',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLIFrameElement',
  'HTMLImageElement',
  'HTMLAudioElement',
  'SVGElement',
  'Element',
  'Node',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'KeyboardEvent',
  'getComputedStyle',
  'MutationObserver',
  'IntersectionObserver',
  'ResizeObserver',
  'DOMParser',
  'FormData',
  'Blob',
  'FileReader',
  'URLSearchParams',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'crypto',
  'CSS',
];
for (const key of globals) {
  if (window[key] === undefined) continue;
  try {
    Object.defineProperty(globalThis, key, {
      value: window[key],
      writable: true,
      configurable: true,
    });
  } catch {
    // Some globals (e.g. navigator) are getter-only — skip them.
  }
}
globalThis.self = window;

let failed = false;
try {
  await import(pathToFileURL(bundlePath).href);
  // Allow effects/promises to settle.
  await new Promise((r) => setTimeout(r, 2500));

  const html = window.document.body.innerHTML;
  const checks = [
    ['brand', html.includes('arph0nx')],
    ['hero headline', html.includes('A universe of music')],
    ['navigation', html.includes('Discover')],
    ['player region', html.includes('Global player ready') || html.includes('music player')],
    ['main mounted', window.document.getElementById('root')?.children.length > 0],
  ];

  const clickByText = (text) => {
    const btn = [...window.document.querySelectorAll('button')].find(
      (el) => el.textContent.trim() === text
    );
    if (!btn) return false;
    btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    return true;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const bodyHas = (text) => window.document.body.innerHTML.includes(text);

  // Walk every view and confirm it renders.
  const viewChecks = [
    ['Phonk', 'Phonk Universe'],
    ['Genres', 'Genre Explorer'],
    ['Search', 'Search query'],
    ['Edits', 'Music Edits'],
    ['Library', 'Library'],
    ['Settings', 'Application information'],
    ['Admin', 'Administrator access required'],
    ['Discovery', 'Music discovery engine'],
    // Keep Discover last: the offline demo-fallback banner lives in that view.
    ['Discover', 'A universe of music'],
  ];
  for (const [navLabel, expectText] of viewChecks) {
    const clicked = clickByText(navLabel);
    await wait(350);
    const ok = clicked && bodyHas(expectText);
    checks.push([`view ${navLabel}`, ok]);
  }

  // ---------------------------------------------------------------------------
  // Milestone 4: universal player interaction (single shared <audio> instance).
  // jsdom has no media engine — stub play/pause/load like a browser would.
  // ---------------------------------------------------------------------------
  const mediaProto = window.HTMLMediaElement.prototype;
  for (const [name, fn] of [
    ['play', () => Promise.resolve()],
    ['pause', () => {}],
    ['load', () => {}],
  ]) {
    Object.defineProperty(mediaProto, name, {
      configurable: true,
      writable: true,
      value: fn,
    });
  }

  const firstPlay = [...window.document.querySelectorAll('button[aria-label^="Play "]')].find(
    (b) => !b.disabled
  );
  // Capture the title BEFORE clicking — the label flips to "Pause …" once
  // the track starts playing.
  const playedTitle = firstPlay
    ? (firstPlay.getAttribute('aria-label') || '').replace(/^Play /, '')
    : '';
  if (firstPlay) {
    firstPlay.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  }
  await wait(700);
  const playerRegion = window.document.querySelector(
    '[role="region"][aria-label="Music player"]'
  );
  checks.push([
    'player: selected track appears in bar',
    Boolean(firstPlay && playerRegion && (playerRegion.textContent || '').includes(playedTitle)),
  ]);

  const expandBtn = window.document.querySelector('button[aria-label="Expand player"]');
  if (expandBtn) {
    expandBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  }
  await wait(450);
  const fullDialog = () =>
    window.document.querySelector('[role="dialog"][aria-label="Full player"]');
  checks.push([
    'player: expanded full player opens',
    Boolean(fullDialog() && (fullDialog().textContent || '').includes('Now playing')),
  ]);

  window.dispatchEvent(new window.KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  await wait(450);
  checks.push(['player: escape minimizes full player', !fullDialog()]);

  // Let the catalogue request timeout fire (offline) and confirm the honest
  // demo-content fallback appears with its label.
  await wait(9500);
  checks.push(['demo fallback banner (offline)', bodyHas('Local demo catalogue active')]);
  checks.push(['demo entry rendered', bodyHas('Midnight Overpass')]);

  for (const [name, ok] of checks) {
    console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
    if (!ok) failed = true;
  }

  const fatal = errors.filter(
    (e) =>
      !e.includes('offline-smoke-test') &&
      !e.includes('Failed to fetch') &&
      !e.includes('NetworkError') &&
      !e.includes('firestore') &&
      !e.includes('Firebase') &&
      !e.includes('net::') &&
      !e.includes('CORS') &&
      !e.includes('resource') &&
      !e.includes('audio')
  );
  if (fatal.length > 0) {
    console.log('FATAL CONSOLE ERRORS:');
    for (const e of fatal.slice(0, 10)) console.log('  -', e.slice(0, 300));
    failed = true;
  } else {
    console.log('PASS: no fatal console errors (offline/network errors tolerated)');
  }
} catch (err) {
  console.log('FAIL: bundle threw during evaluation');
  console.log(String(err && err.stack ? err.stack : err).slice(0, 2000));
  failed = true;
}

console.log(failed ? 'SMOKE FAIL' : 'SMOKE OK');
process.exit(failed ? 1 : 0);
