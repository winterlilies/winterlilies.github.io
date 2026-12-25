/* ============================================================
   Letter cloud background (ported from web-experiments/letter-cloud.html).

   Letters drift independently at different depths behind the page.
   Depth z runs from 0 (far) to 1 (near): nearer letters are bigger,
   brighter and drift faster; blur grows away from the focus depth.
   Every character is rendered once per depth layer, blur included,
   into one texture atlas; each frame draws every letter as a textured
   quad in a single WebGL draw call (2D canvas as a fallback).

   Scrolling the page shifts the field (nearer letters further), eased
   by a short glide; the mouse shifts it a little too. The wheel scrolls
   the page in instant steps, whatever the browser's smooth-scrolling
   setting. The colors follow the site's light / dark toggle; with
   prefers-reduced-motion the cloud stays still.

   index.html?debug adds the demo's settings panel (P), a theme swap (T)
   and a way to hide the page and see only the cloud (G).

   API: window.LetterCloud.syncScroll() — call after a scroll jump that
   should not move the cloud (the router's reset to the top).
   ============================================================ */
(function () {
'use strict';
const PANEL_CSS = `
  #panel { position: fixed; left: 16px; top: 12px; display: none; flex-direction: column; gap: 7px; padding: 12px 14px;
           background: rgba(8, 9, 12, 0.84); border-radius: 8px; font: 12px system-ui, sans-serif; color: #8b90a5;
           user-select: none; max-width: calc(100vw - 32px); max-height: calc(100vh - 24px); overflow: auto; box-sizing: border-box;
           scrollbar-width: thin; scrollbar-color: #2c2f3a transparent; }
  #panel.open { display: flex; }
  #panel > * { flex-shrink: 0; }   /* on a short screen the panel scrolls, rather than squashing its parts */
  #rows { display: flex; flex-direction: column; gap: 7px; }
  #panel .row { display: grid; grid-template-columns: 7.5em 1.7em minmax(80px, 160px) 4.2em; align-items: center; gap: 8px; }
  #panel .section { color: #737890; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; margin-top: 4px; }
  #panel input[type=range] { width: 100%; accent-color: #8b90a5; margin: 0; }
  #panel input[type=checkbox] { accent-color: #8b90a5; margin: 0; justify-self: start; }
  #panel .row.textrow { grid-template-columns: 1fr; }
  #panel .row.swatchrow { display: flex; gap: 6px; }
  #panel .swatch { flex: 1; padding: 6px 4px; font: 13px Georgia, "Times New Roman", serif; border: 1px solid #2c2f3a; border-radius: 5px;
                   white-space: nowrap; outline-offset: 1px; }
  #panel .swatch.on { outline: 2px solid #8b90a5; }
  #panel .section { display: flex; justify-content: space-between; align-items: center; min-height: 1.6em; }
  #panel .section .title { cursor: pointer; flex: 1; }   /* click to collapse / expand the section */
  #panel .section .title:hover { color: #a9aec0; }
  /* (a CSS triangle, not a ▾ character: it turns about its own center, and lines up the same in any font) */
  #panel .section .caret { display: inline-block; width: 0; height: 0; margin: 0 7px 0 1px; vertical-align: middle; position: relative; top: -1px;
                           border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid currentColor;
                           transition: transform 0.15s; }
  #panel .section.collapsed .caret { transform: rotate(-90deg); }
  #panel .section .tools { display: flex; gap: 8px; align-items: center; }
  #panel .seg { display: flex; }
  #panel .seg button { padding: 0 8px; line-height: 1.4; border-radius: 0; text-transform: none; letter-spacing: 0; font-size: 12px; color: #8b90a5; }
  #panel .seg button:first-child { border-radius: 4px 0 0 4px; }
  #panel .seg button:last-child { border-radius: 0 4px 4px 0; border-left: 0; }
  #panel .seg button.on { background: #3a3e4a; color: #e6e8ef; }
  #panel .section .reset { width: 1.7em; font-size: 12px; letter-spacing: 0; text-transform: none; }
  #panel .text { grid-column: 1; font: inherit; background: #1a1c24; color: #c9ccd6; border: 1px solid #2c2f3a;
                 border-radius: 4px; padding: 3px 6px; min-width: 0; resize: vertical; overflow-y: auto; word-break: break-all;
                 line-height: 1.35; scrollbar-width: thin; scrollbar-color: #2c2f3a transparent; }
  #panel select { font: inherit; background: #1a1c24; color: #c9ccd6; border: 1px solid #2c2f3a; border-radius: 4px; }
  #panel output { font-variant-numeric: tabular-nums; color: #c9ccd6; }
  #panel button { font: inherit; background: #1a1c24; color: #c9ccd6; border: 1px solid #2c2f3a; border-radius: 4px;
                  padding: 3px 10px; cursor: pointer; justify-self: start; }
  #rows > button { align-self: flex-start; margin-top: 4px; }   /* reset all */
  #panel button.reset { padding: 0 4px; line-height: 1.4; justify-self: stretch; }
  #panel button.reset:disabled { opacity: 0.25; cursor: default; }
  #perfBox { position: relative; height: 150px; margin-bottom: 4px; }
  #perf { position: absolute; inset: 0; width: 100%; height: 100%; }
  /* (contain: the changing numbers never set the panel's width; it's set by the settings rows) */
  #stats { font: 11px ui-monospace, Menlo, Consolas, monospace; color: #c9ccd6; white-space: pre; margin-bottom: 2px;
           contain: inline-size; overflow: hidden; text-overflow: ellipsis; }
  #panel .pnote { color: #737890; contain: inline-size; }   /* (wraps: the settings rows set the panel's width, as in the demo) */
  /* the light theme: a near-opaque panel, so a light page behind it doesn't wash out its text (contrast as in the dark themes) */
  :root[data-theme=brownLight] #panel { background: rgba(8, 9, 12, 0.95); }
  #panel { z-index: 100; overscroll-behavior: contain; background: rgba(8, 9, 12, 0.95); line-height: normal; }   /* (above the page demo; scrolling it never scrolls the page) */
  #panel, #panel * { box-sizing: border-box; }
  #panel .swatch[data-value=light] { background: #f9f5d7; color: #765232; }
  #panel .swatch[data-value=dark] { background: #1c1510; color: #d0aa7c; }
  #cloud-hint { position: fixed; left: 16px; bottom: 12px; z-index: 100; font: 12px system-ui, sans-serif; color: var(--muted);
                transition: opacity 1.2s; pointer-events: none; user-select: none; }
  body.cloud-only .shell { display: none; }
`;

// Letter cloud: letters drifting independently at different depths, for use as an animated background.
//
// Depth z runs from 0 (far) to 1 (near). Nearer letters are bigger, brighter and drift faster (parallax);
// blur grows with distance from the focus depth, like a camera's depth of field.
//
// Performance: blurring text every frame is what makes clouds like this slow. Here every character is rendered
// once per depth layer (LAYERS of them), blur included, into one texture atlas; each frame then draws every letter
// as a textured quad (rotated, scaled to its exact depth, at its alpha) in a single WebGL draw call, so the GPU
// does all the per-pixel work. The atlas is rebuilt only when size, depth range, blur, focus or resolution change.
// Without WebGL (or where it would only run in software), the same atlas is drawn with canvas 2D instead.
// (Canvas 2D was the original renderer; in Firefox its GPU acceleration could switch itself off, after which
// rotated / scaled drawing was ~10× slower. WebGL draws on the GPU directly, so that can't happen.)

const FONT_FAMILY = 'Georgia, "Times New Roman", serif';
// The site's light / dark theme (its toggle decides; the cloud follows): the background is the page's own --bg-0, the
// letters the brown light / brown dark cloud colors.
const root = document.documentElement, mqDark = matchMedia('(prefers-color-scheme: dark)');
const INK = { dark: 'rgb(208,170,124)', light: 'rgb(118,82,50)' };
let siteTheme = { key: '', bg: [0, 0, 0], ink: INK.dark };
function readTheme() {
  const key = root.getAttribute('data-theme') || (mqDark.matches ? 'dark' : 'light');
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(getComputedStyle(root).getPropertyValue('--bg-0').trim());
  siteTheme = { key, ink: INK[key] || INK.dark,
                bg: m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : key === 'dark' ? [28, 21, 16] : [249, 245, 215] };
}
readTheme();
const theme = () => siteTheme;
const DEFAULT_CHARS_B = '∂∆∈∏∑√∞∬∮⊆⊠א';   // pool B's default: a few math symbols
const DEFAULT_CHARS = 'eeeeeeeeeeeetttttttttaaaaaaaaoooooooiiiiiiinnnnnnnsssssshhhhhhrrrrrrdddddllllcccuuummmwwffggyyppbbvkjxqz' +
                      'TAOSWIHBMC';   // letter-frequency weighted, a few capitals
// The character pool (the "characters" setting): letters are picked from it at random, so a character repeated
// more often is more common. Whitespace is ignored; at most MAX_POOL characters and MAX_KINDS different ones
// (each kind adds LAYERS glyphs to the atlas). Characters are code points, so emoji etc. work too; everything is
// tinted to the cloud's color (see drawGlyph), so emoji appear as silhouettes, like the letters.
const MAX_POOL = 1000, MAX_KINDS = 150;
function cleanChars(str) {
  const kinds = new Set(), out = [];
  for (const c of Array.from(String(str).replace(/\s+/g, ''))) {
    if (out.length >= MAX_POOL) break;
    if (!kinds.has(c)) { if (kinds.size >= MAX_KINDS) continue; kinds.add(c); }
    out.push(c);
  }
  return out.join('');
}
let POOL = [], UNIQUE = [];
function setPool(str) { POOL = Array.from(str); UNIQUE = [...new Set(POOL)]; }
const pickChar = () => POOL[Math.random() * POOL.length | 0];
const LAYERS = 10;             // sprite depth levels; letters between levels are drawn scaled from the nearest one

// ---------- settings ----------
// The defaults below are what every visitor gets. With ?debug in the URL there's a settings panel (P), T swaps the
// theme and G hides the page to show just the cloud; settings changed there are saved in this browser (and used only
// with ?debug, so the plain URL always shows what visitors see).
const DEBUG = new URLSearchParams(location.search).has('debug');
let hidden = false, hiddenAt = 0;   // (the page hidden with G, debug only; see setHidden)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFS = [
  { section: 'theme' },
  { key: 'theme', label: '', swatches: true, options: [['light', 'light'], ['dark', 'dark']], value: 'light', title: 'the site\'s light / dark theme, as its toggle sets it (T swaps them)' },
  { section: 'general' },
  { key: 'count',   label: 'letters',     min: 20,   max: 2000, step: 10,   value: 350,  fmt: v => v },
  { key: 'speed',   label: 'speed',       min: 0,    max: 3,    step: 0.05, value: 0.05, fmt: v => v.toFixed(2) + '×' },
  { key: 'size',    label: 'size',        min: 0.4,  max: 2.5,  step: 0.05, value: 1.5,    fmt: v => Math.round(v * 100) + '%' },
  { key: 'depth',   label: 'depth range', min: 1,    max: 10,   step: 0.5,  value: 5,    fmt: v => v + '×', title: 'how much bigger the nearest letters are than the farthest' },
  { key: 'minDepth', label: 'min depth',  min: 0,    max: 0.95, step: 0.01, value: 0.1,    fmt: v => v <= 0 ? 'none' : Math.round(v * 100) + '%', title: 'hide letters nearer than this (together with max depth: show only a band of the cloud); 0 = none hidden' },
  { key: 'maxDepth', label: 'max depth',  min: 0.05, max: 1,    step: 0.01, value: 1,    fmt: v => v >= 1 ? 'all' : Math.round(v * 100) + '%', title: 'how far back the cloud is shown: low = only the letters nearest the screen, all = the whole cloud (the letters setting is the whole cloud; farther ones are hidden, not moved)' },
  { key: 'blur',    label: 'blur',        min: 0,    max: 16,   step: 0.5,  value: 10,    fmt: v => v + 'px', title: 'blur at the depth farthest from focus' },
  { key: 'baseBlur', label: 'base blur', min: 0,    max: 10,   step: 0.5,  value: 1,    fmt: v => v + 'px', title: 'blur added at every depth, on top of the depth-of-field blur, so even letters at the focus depth can be soft' },
  { key: 'focus',   label: 'focus depth', min: 0,    max: 1,    step: 0.01, value: 1,    fmt: v => v === 0 ? 'far' : v === 1 ? 'near' : Math.round(v * 100) + '%', title: 'the depth that stays sharp' },
  { key: 'opacity', label: 'opacity',     min: 0.05, max: 1,    step: 0.01, value: 0.6, fmt: v => Math.round(v * 100) + '%' },
  { key: 'res',     label: 'resolution',  min: 0.25, max: 1,    step: 0.05, value: 1,    fmt: v => Math.round(v * 100) + '%', title: 'canvas resolution; lower is cheaper (and softer)' },
  { key: 'fps',     label: 'frame cap',   options: [[0, 'display'], [60, '60'], [30, '30'], [20, '20']], value: 60 },
  { section: 'parallax' },
  { key: 'parallax', label: 'mouse parallax', min: 0,    max: 10,    step: 0.05, value: 2,    fmt: v => v === 0 ? 'off' : v.toFixed(2) + '×', title: 'how far the cloud shifts as the mouse moves, nearer letters more (1× = up to 4% of the window for the nearest letters); off = none' },
  { key: 'driftPar', label: 'drift parallax', min: 0, max: 6,  step: 0.05, value: 4,    fmt: v => v.toFixed(2) + '×', title: 'how much faster near letters drift than far ones: 0 = every depth at the same speed, 1× = far 5 px/s to near 28 px/s, higher = a wider gap (far ones slower, near ones faster)' },
  { key: 'scrollPar', hidden: true, min: 0, max: 6, step: 0.05, value: 1 },   // (the same slider edits this while the page is hidden: see sliderKey)
  { key: 'pageScroll', label: 'scroll parallax', min: 0, max: 6, step: 0.05, value: 0.6, fmt: v => v === 0 ? 'off' : v.toFixed(2) + '×', title: 'how far the field moves as the page scrolls (by any means: wheel, scrollbar, keys): at 1× the nearest letters move with the text; below, the whole cloud lags behind the page, as a background should. While the page is hidden (G), the wheel moves the field directly, with a value of its own (default 1×), which this slider then shows and edits' },
  { key: 'scrollGlide', label: 'scroll glide', min: 0.05, max: 2, step: 0.05, value: 0.2, fmt: v => v.toFixed(2) + 's', title: 'how long the field takes to catch up with a scroll (low = snappy, high = floaty)' },
  { key: 'parDepth', label: 'parallax depth', min: 0, max: 1,  step: 0.01, value: 1, fmt: v => Math.round(v * 100) + '%', title: 'for mouse and scroll parallax: how much less far letters move than near ones (0% = every depth moves together, 100% = the farthest don\'t move at all)' },
  { section: 'motion', toggle: 'motion' },   // (the heading's weave | current switch shows that mode's settings)
  { key: 'motion',  hidden: true, options: [['weave', 'weave'], ['current', 'current']], value: 'weave' },
  { only: 'weave', key: 'swing',   label: 'weave width', min: 0,    max: 180,  step: 1,    value: 86,   fmt: v => '±' + v + '°', title: 'how far each letter\'s direction swings to either side of its course; 0 = straight lines' },
  { only: 'weave', key: 'weave',   label: 'weave speed', min: 0.25, max: 4,    step: 0.05, value: 1,    fmt: v => v.toFixed(2) + '×', title: 'how quickly the direction swings back and forth (at 1×, one cycle takes ~30–125s)' },
  { only: 'current', key: 'flowScale', label: 'current scale', min: 0.25, max: 4, step: 0.05, value: 1,  fmt: v => v.toFixed(2) + '×', title: 'how big the swirls of the current are' },
  { only: 'current', key: 'flowChange', label: 'current change', min: 0,  max: 4,  step: 0.05, value: 1,  fmt: v => v.toFixed(2) + '×', title: 'how quickly the current\'s pattern evolves (0 = a fixed pattern)' },
  { only: 'current', key: 'turb',    label: 'turbulence',  min: 0,    max: 3,    step: 0.05, value: 1,    fmt: v => v.toFixed(2) + '×', title: 'how strongly the current turns: 0 = it flows straight, in the drift direction' },
  { only: 'current', key: 'steer',   label: 'steering',    min: 0.1,  max: 4,    step: 0.05, value: 1,    fmt: v => v.toFixed(2) + '×', title: 'how quickly letters follow the current (low = they carry their momentum through turns)' },
  { only: 'current', key: 'drift',   label: 'drift',       min: 0,    max: 4,    step: 0.05, value: 1,    fmt: v => v.toFixed(2) + '×', title: 'a steady wind on top of the current' },
  { only: 'current', key: 'driftDir', label: 'drift direction', min: 0, max: 359, step: 1,  value: 0,    fmt: v => v + '°', title: 'which way the wind blows: 0° = right, 90° = down, 180° = left, 270° = up' },
  { section: 'rotation' },
  { key: 'spin',    label: 'spin',        min: 0,    max: 4,    step: 0.05, value: 1,    fmt: v => v.toFixed(2) + '×', title: 'steady tumbling, each letter at its own rate (at 1×, up to ±7° a second)' },
  { key: 'lean',    label: 'lean into turns', min: 0, max: 1,   step: 0.01, value: 0,    fmt: v => Math.round(v * 100) + '%', title: 'tilt each letter toward the way it\'s turning' },
  { key: 'face',    label: 'face motion', bool: true, value: false, title: 'turn each letter so its baseline follows its path (replaces spin)' },
  { section: 'characters' },
  { key: 'chars',   label: '',  text: true, value: DEFAULT_CHARS, title: 'the pool letters are drawn from, at random: repeat a character to make it more common (spaces and line breaks are ignored; applies when you pause typing, or press Enter). There are two pools, A and B, each saved: the field edits the one selected in the heading' },
  { key: 'charsB',  hidden: true, text: true, value: DEFAULT_CHARS_B },   // (edited through the same field, see activeKey)
  { key: 'pool',    hidden: true, options: [['A', 'A'], ['B', 'B']], value: 'B' },
  { key: 'poolFade', label: 'transition', options: [['cross', 'crossfade'], ['fade', 'fade back in']], value: 'cross', title: 'when the pool changes, each letter that gets a new character either crossfades from the old one to the new one in place, or vanishes and fades back in as the new one' },
  { key: 'xfTime',  label: 'crossfade time', min: 0.1, max: 5, step: 0.1,  value: 1.5,  fmt: v => v.toFixed(1) + 's', title: 'how long a letter takes to crossfade to its new character (only with transition: crossfade)' },
  { section: 'page' },
  { key: 'instantWheel', label: 'instant wheel', bool: true, value: true, title: 'the mouse wheel scrolls the page in instant steps, as with the browser\'s smooth scrolling turned off, whatever that setting is (the cloud still glides); ctrl+wheel, sideways scrolling, the open drawer or lightbox and scrolling boxes are left alone' },
  { key: 'frost',   label: 'frosted glass', min: 0, max: 30, step: 1,   value: 12,  fmt: v => v === 0 ? 'off' : v + 'px', title: 'how much the glass panels (card, header bar, drawer, lightbox) blur what\'s behind them (CSS backdrop-filter); off = clear glass. Can be heavy on a weak GPU' },
  { key: 'frostOp', label: 'frost opacity', min: 0, max: 1,  step: 0.01, value: 1,   fmt: v => Math.round(v * 100) + '%', title: 'how strongly the frosted (blurred) layer shows: 0% = no blur visible, 100% = fully frosted' },
  { key: 'tint',    label: 'tint',          min: 0, max: 1,  step: 0.01, value: 0.4, fmt: v => Math.round(v * 100) + '%', title: 'how opaque the content card\'s tint is, on top of the frost (the header bar and drawer stay more opaque by the same margins as now): 0% = see-through, 100% = solid' },
];
const SETTINGS = DEFS.filter(d => d.key);
const S = Object.fromEntries(SETTINGS.map(d => [d.key, d.value]));
const STORE = 'folio-cloud-settings';
let loaded = {};
if (DEBUG) try { loaded = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}
for (const d of SETTINGS) {      // stored values are checked, so a stale entry can't break the page
  const v = loaded[d.key];
  if (d.bool) { if (typeof v === 'boolean') S[d.key] = v; }
  else if (d.options) { if (d.options.some(o => o[0] === v)) S[d.key] = v; }
  else if (d.text) { if (typeof v === 'string' && cleanChars(v)) S[d.key] = cleanChars(v); }
  else if (Number.isFinite(v)) S[d.key] = Math.min(d.max, Math.max(d.min, v));
}
// Two saved pools, A (chars) and B (charsB); pool says which is in use. The one field edits the pool in use.
const activeKey = () => S.pool === 'B' ? 'charsB' : 'chars';
const defaultOf = key => SETTINGS.find(d => d.key === key).value;
if (loaded.parallax === true) S.parallax = 1;   // (it used to be an on/off checkbox)
setPool(S[activeKey()]);
if (S.minDepth > S.maxDepth - 0.05) S.minDepth = Math.max(0, +(S.maxDepth - 0.05).toFixed(2));   // (a stale pair)
const save = () => { if (DEBUG) try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} };
S.theme = siteTheme.key;   // (the site's, not a saved setting)
if (reduced && !DEBUG) { S.speed = 0; S.parallax = 0; S.pageScroll = 0; }   // reduced motion: the cloud stays still

if (DEBUG) {   // the panel's markup and styles (nothing of it exists without ?debug)
  const style = document.createElement('style');
  style.textContent = PANEL_CSS;
  document.head.append(style);
  const p = document.createElement('div');
  p.id = 'panel';
  p.innerHTML = '<div id="stats"> </div>' +
    '<div id="perfBox"><canvas id="perf" title="one bar per frame, newest on the right: grey = time since the previous frame; colors = this page\'s own work in it"></canvas></div>' +
    '<div id="rows"></div><div class="pnote">↺ or double-click resets a setting · P to close · T theme · G hide the page</div>';
  document.body.append(p);
  const h = document.createElement('div');
  h.id = 'cloud-hint';
  h.textContent = 'debug: P for settings · T theme · G hide the page';
  document.body.append(h);
}
const rows = document.getElementById('rows'), inputs = {};
let heading = null;   // the latest section heading
// Collapsible sections: click a heading's name to fold its rows away (its switches stay usable). Which sections are
// folded is remembered separately from the settings (so reset all leaves it alone).
const FOLD_STORE = 'folio-cloud-folded';
let folded = {};
const DEFAULT_FOLDED = {"rotation": true, "motion": true, "parallax": true};   // (folded until opened, when nothing is saved)
try { folded = JSON.parse(localStorage.getItem(FOLD_STORE)) || { ...DEFAULT_FOLDED }; } catch { folded = { ...DEFAULT_FOLDED }; }
if (typeof folded !== 'object' || Array.isArray(folded)) folded = {};
const headings = {};
function updateRows() {   // a row shows unless its section is folded, or it belongs to the other motion mode
  for (const k in inputs) {
    const { d, row, section } = inputs[k];
    row.style.display = folded[section] || (d.only && d.only !== S.motion) ? 'none' : '';
  }
  for (const name in headings) headings[name].classList.toggle('collapsed', !!folded[name]);
}
if (DEBUG) for (const d of DEFS) {
  if (d.section) {
    heading = document.createElement('div');
    heading.className = 'section';
    const title = document.createElement('span'), name = d.section;
    title.className = 'title'; title.title = 'click to show / hide this section';
    title.innerHTML = '<span class="caret"></span>';
    title.append(name);
    title.addEventListener('click', () => {
      folded[name] = !folded[name];
      if (!folded[name]) delete folded[name];
      try { localStorage.setItem(FOLD_STORE, JSON.stringify(folded)); } catch {}
      updateRows();
    });
    heading.append(title);
    headings[name] = heading; heading.dataset.name = name;
    if (d.toggle) {   // a switch between the options of a (hidden) setting, at the right end of the heading
      const tools = document.createElement('span'), seg = document.createElement('span');
      tools.className = 'tools'; seg.className = 'seg';
      for (const [v, t] of DEFS.find(x => x.key === d.toggle).options) {
        const b = document.createElement('button');
        b.textContent = t; b.dataset.toggle = d.toggle; b.dataset.value = v;
        b.addEventListener('click', e => { e.preventDefault(); set(d.toggle, v); b.blur(); });
        seg.append(b);
      }
      tools.append(seg);
      heading.append(tools);
    }
    rows.append(heading);
    continue;
  }
  if (d.hidden) continue;   // (no row of its own)
  if (d.swatches) {   // the theme: one button per theme, in its own colors
    const row = document.createElement('div');
    row.className = 'row swatchrow';
    if (d.title) row.title = d.title;
    const reset = document.createElement('button'), btns = [];
    for (const [v, t] of d.options) {
      const b = document.createElement('button');
      b.className = 'swatch'; b.textContent = t; b.dataset.value = v;   // (colors: see PANEL_CSS)
      b.addEventListener('click', e => { e.preventDefault(); set(d.key, v); b.blur(); });
      row.append(b); btns.push(b);
    }
    rows.append(row);
    inputs[d.key] = { input: null, out: null, reset, d, row, btns, section: heading.dataset.name };
    continue;
  }
  const row = document.createElement('label');
  row.className = 'row';
  if (d.title) row.title = d.title;
  row.append(d.label);
  let input, out = document.createElement('output');
  if (d.options) {
    input = document.createElement('select');
    for (const [v, t] of d.options) input.add(new Option(t, v));
  } else if (d.text) {   // several lines, wrapping, scrollable when it overflows
    input = document.createElement('textarea');
    Object.assign(input, { rows: 4, autocomplete: 'off', spellcheck: false });
    input.className = 'text';
  } else {
    input = document.createElement('input');
    input.type = d.bool ? 'checkbox' : 'range';
    input.autocomplete = 'off';
    if (!d.bool) Object.assign(input, { min: d.min, max: d.max, step: d.step });
  }
  const reset = document.createElement('button');
  reset.className = 'reset'; reset.textContent = '↺'; reset.title = 'reset to default';
  const target = () => d.text ? activeKey() : sliderKey(d.key);   // (the text field stands for whichever pool is in use)
  reset.addEventListener('click', e => { e.preventDefault(); set(target(), defaultOf(target())); reset.blur(); });
  // the label belongs to its control explicitly: otherwise a click on the name goes to the first control in the
  // row, which is the ↺ button (so clicking a setting's name used to reset it)
  input.id = 'set-' + d.key;
  row.htmlFor = input.id;
  // a text field gets the full width; its section names it, and its ↺ sits at the right end of the heading
  if (d.text) {
    row.classList.add('textrow'); row.append(input);
    const tools = document.createElement('span'), seg = document.createElement('span');
    tools.className = 'tools'; seg.className = 'seg';
    for (const name of ['A', 'B']) {   // pool A | B switch
      const b = document.createElement('button');
      b.textContent = name; b.title = `use pool ${name}`; b.dataset.pool = name;   // (see show: .seg button[data-pool])
      b.addEventListener('click', e => { e.preventDefault(); set('pool', name); b.blur(); });
      seg.append(b);
    }
    tools.append(seg, reset);
    heading.append(tools);
  }
  else row.append(reset, input, out);
  rows.append(row);
  inputs[d.key] = { input, out, reset, d, row, section: heading.dataset.name };
  if (d.text) {   // applied once typing pauses (and on Enter / leaving the field); empty = no change
    let timer = 0;
    const apply = () => { clearTimeout(timer); const v = cleanChars(input.value); if (v && v !== S[target()]) set(target(), v); };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(apply, 500); });
    input.addEventListener('change', apply);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });   // (line breaks are ignored anyway)
    input.addEventListener('blur', () => show(d.key));   // tidy the field (whitespace removed, or restored if left empty)
    continue;
  }
  const read = () => d.bool ? input.checked : typeof d.value === 'number' ? +input.value : input.value;
  input.addEventListener(d.bool || d.options ? 'change' : 'input', () => set(target(), read()));
  if (!d.bool && !d.options) row.addEventListener('dblclick', () => set(target(), defaultOf(target())));
}
if (DEBUG) {
  const resetBtn = document.createElement('button');
  resetBtn.textContent = 'reset all';
  resetBtn.addEventListener('click', () => { for (const d of SETTINGS) if (d.key !== 'theme') set(d.key, d.value); resetBtn.blur(); });
  rows.append(resetBtn);
}

// scroll parallax: the page's scroll normally, the wheel's own value while the page is hidden (G), on the one slider
const sliderKey = key => key === 'pageScroll' && hidden ? 'scrollPar' : key;
function show(key) {
  if (!DEBUG) return;
  if (key === 'pageScroll' || key === 'scrollPar') {
    const k = sliderKey('pageScroll'), { input, out, reset, row, d } = inputs.pageScroll;
    input.value = S[k]; out.textContent = d.fmt(S[k]);
    reset.disabled = S[k] === defaultOf(k);
    row.firstChild.textContent = hidden ? 'scroll (no page)' : 'scroll parallax';
    return;
  }
  if (inputs[key]?.d.swatches) { for (const b of inputs[key].btns) b.classList.toggle('on', b.dataset.value === S[key]); return; }
  if (key === 'motion') {   // the switch, and only that mode's settings
    for (const b of document.querySelectorAll('#rows .seg button[data-toggle="motion"]')) b.classList.toggle('on', b.dataset.value === S.motion);
    updateRows();
    return;
  }
  if (key === 'charsB' || key === 'pool') key = 'chars';   // (all shown by the one field)
  const { input, out, reset, d } = inputs[key];
  if (d.text) {
    const k = activeKey();
    if (document.activeElement !== input) input.value = S[k];   // (not while being typed in)
    reset.disabled = S[k] === defaultOf(k);
    reset.title = `reset pool ${S.pool} to its default`;
    for (const b of input.closest('#rows').querySelectorAll('.seg button[data-pool]')) b.classList.toggle('on', b.dataset.pool === S.pool);
    return;
  }
  if (d.bool) input.checked = S[key];
  else if (!d.text || document.activeElement !== input) input.value = S[key];   // (not while being typed in)
  out.textContent = d.fmt ? d.fmt(S[key]) : '';
  reset.disabled = S[key] === d.value;   // dimmed when already at the default
  if (key === 'poolFade' && inputs.xfTime) inputs.xfTime.input.closest('.row').style.opacity = S.poolFade === 'cross' ? '' : 0.4;   // (no effect then)
}
function set(key, v) {
  const old = S[key];
  S[key] = v;
  show(key);
  save();
  if (key === 'count') fitCount();
  // a different pool in use (edited, reset, or switched A/B): it becomes the pending pool, applied once its glyphs
  // are drawn (see "pool transitions"); the other saved pool's glyphs are prepared in the background
  if (key === 'chars' || key === 'charsB' || key === 'pool') {
    const text = S[activeKey()];
    if (text !== (pendingPool ?? POOL.join(''))) {
      pendingPool = text === POOL.join('') ? null : text;
      if (pendingPool) addChars(pendingPool, true);
    }
    addChars(S[otherKey()], false);
  }
  // the depth sliders keep at least 0.05 apart, pushing each other
  if (key === 'minDepth' && v > S.maxDepth - 0.05) set('maxDepth', Math.min(1, +(v + 0.05).toFixed(2)));
  if (key === 'maxDepth' && v < S.minDepth + 0.05) set('minDepth', Math.max(0, +(v - 0.05).toFixed(2)));
  if (key === 'motion' && v !== old) switchMotion();
  if (key === 'res' && v !== old) onResize();
  if (key === 'theme' && v !== siteTheme.key) document.querySelector('.theme-toggle')?.click();   // (the site's toggle: it saves and animates)
  if (key === 'frost' || key === 'frostOp' || key === 'tint') applyGlass();
}

// ---------- renderer ----------
// WebGL, falling back to canvas 2D. URL options: ?renderer=2d forces 2D (for comparison); ?renderer=webgl allows
// WebGL even where the browser says it would run in software (normally that falls back to 2D).
const params = new URLSearchParams(location.search);
let cv = document.getElementById('cloud'), gl = null, ctx = null, RENDERER = '2d', glLost = false;
let W = 0, H = 0, SCALE = 1;    // SCALE = backing pixels per CSS pixel

const VS = `attribute vec2 a_pos; attribute vec2 a_uv; attribute float a_a;
uniform vec2 u_res; varying vec2 v_uv; varying float v_a;
void main() { vec2 c = a_pos / u_res * 2.0 - 1.0; gl_Position = vec4(c.x, -c.y, 0.0, 1.0); v_uv = a_uv; v_a = a_a; }`;
const FS = `precision mediump float; uniform sampler2D u_tex; varying vec2 v_uv; varying float v_a;
void main() { gl_FragColor = texture2D(u_tex, v_uv) * v_a; }`;
let glp = null;   // program, buffer, texture, uniform, vertex scratch
function initGL() {
  const shader = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null; };
  const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return false;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const attr = (name, n, off) => { const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 20, off); };
  attr('a_pos', 2, 0); attr('a_uv', 2, 8); attr('a_a', 1, 16);   // per vertex: x, y, u, v, alpha
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);   // premultiplied texture + this blend = normal "over"
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  glp = { buf, tex, uRes: gl.getUniformLocation(prog, 'u_res'), data: new Float32Array(30 * 1024),
          maxTex: Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), texVersion: -1 };
  return true;
}
function initRenderer() {
  if (params.get('renderer') !== '2d') {
    gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
                                  failIfMajorPerformanceCaveat: params.get('renderer') !== 'webgl' });
    if (gl && initGL()) {
      RENDERER = 'webgl';
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); glLost = true; });
      cv.addEventListener('webglcontextrestored', () => { glLost = false; initGL(); });   // (re-uploads the atlas)
      return;
    }
    gl = null;
    const fresh = document.createElement('canvas');   // a canvas keeps the first context type asked of it
    fresh.id = 'cloud'; fresh.className = 'cloud-bg'; fresh.setAttribute('aria-hidden', 'true'); cv.replaceWith(fresh); cv = fresh;
  }
  ctx = cv.getContext('2d');
  RENDERER = '2d';
}

// ---------- resizing ----------
// Each resize applies at once: the canvas follows the window and letters spread proportionally over the new area
// (so a bigger window has no empty margins). The atlas follows the new letter size, rebuilt at most every
// ATLAS_MIN_MS while the window is being dragged. With the 2D fallback, each resize is also a brand-new canvas
// (Firefox could switch a 2D canvas's GPU acceleration off for good).
function onResize() { applySize(false); }
function applySize(first) {
  const oW = W, oH = H;
  W = document.documentElement.clientWidth || innerWidth; H = document.documentElement.clientHeight || innerHeight;   // (without the page demo's scrollbar)
  SCALE = Math.min(2, devicePixelRatio || 1) * S.res;
  if (!first && RENDERER === '2d') {
    const fresh = document.createElement('canvas');
    fresh.id = 'cloud'; fresh.className = 'cloud-bg'; fresh.setAttribute('aria-hidden', 'true');
    cv.replaceWith(fresh);
    cv = fresh; ctx = cv.getContext('2d');
  }
  cv.width = Math.round(W * SCALE); cv.height = Math.round(H * SCALE);
  if (oW && (W !== oW || H !== oH)) for (const p of letters) { p.x *= W / oW; p.y *= H / oH; }
}

// ---------- depth ----------
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const baseSize = () => Math.min(48, Math.max(14, Math.min(W, H) / 32)) * S.size;   // a mid-depth letter, px
const sizeAt = z => baseSize() * Math.pow(S.depth, z - 0.5);                         // far ÷√depth … near ×√depth
const alphaAt = z => S.opacity * lerp(0.25, 1, z);
const blurAt = z => S.baseBlur + S.blur * Math.abs(z - S.focus) / Math.max(S.focus, 1 - S.focus, 1e-6);   // (base blur: at every depth)
// Drift speed by depth (px/s at speed 1×): 5 px/s farthest to 28 px/s nearest, with the drift parallax setting as an
// exponent on each depth's ratio to the middle speed: 1 = exactly that, 0 = all at the middle speed, 2 = far
// ~1.5 px/s and near ~47 px/s. (A ratio rather than a difference, so it never goes negative.)
const speedAt = z => { const mid = 16.5; return mid * Math.pow(lerp(5, 28, z) / mid, S.driftPar); };

// ---------- atlas ----------
// Every (character, depth layer) glyph at that layer's size and blur, centered on its ink in its own slot, on one
// canvas (shelf packing) at backing resolution, which is also the WebGL texture. Blur uses the shadow trick (text
// drawn far off to the side, only its blurred shadow lands in the slot), which works in every browser, unlike
// ctx.filter. Letters between layers are drawn scaled from their layer's glyph.
//
// Built in full only when the look changes (spec: size, depth range, blur, focus, resolution); while a slider is
// dragged, at most every ATLAS_MIN_MS (in between, the previous atlas is drawn scaled). A full build lays out room
// for both saved pools and the characters letters are showing, plus spare room (HEADROOM), draws what's needed now
// at once and queues the rest. After that glyphs are only ever added: new characters get slots in the spare room and
// are drawn a few per frame (PUMP_MS of work), each uploaded to the GPU on its own; glyphs no longer used stay until
// the next full build, so switching back to a pool, or ending a crossfade, costs nothing. If the spare room runs out,
// or everything won't fit in one texture (huge sizes on a high-density screen: the resolution is then lowered), it's
// a full build.
const ATLAS_MIN_MS = 150, PUMP_MS = 3, GAP = 2, HEADROOM = 1.35;   // GAP: empty pixels between slots (no bleeding)
const atlas = { c: document.createElement('canvas'), map: new Map(), spec: '', builtAt: -1e9, version: 0, k: 1,
                AW: 1, AH: 1, x: 0, y: 0, rowH: 0,        // size, and the shelf packer's cursor
                queue: [], left: new Map() };             // glyphs waiting to be drawn; char -> how many of its glyphs
const meas = document.createElement('canvas').getContext('2d');
const scratch = document.createElement('canvas'), sg = scratch.getContext('2d');
const atlasSpec = () => [baseSize().toFixed(2), S.depth, S.blur, S.baseBlur, S.focus, SCALE, theme().key].join('|');
const otherKey = () => activeKey() === 'chars' ? 'charsB' : 'chars';
const kinds = str => [...new Set(Array.from(str))];
const charsReady = chars => chars.every(c => atlas.map.has(c + '0') && !atlas.left.has(c));
function inUse() { const u = new Set(); for (const p of letters) { u.add(p.ch); if (p.oldCh) u.add(p.oldCh); } return u; }

function ensureAtlas(now) {
  const spec = atlasSpec();
  if (spec !== atlas.spec && (!atlas.spec || now - atlas.builtAt >= ATLAS_MIN_MS)) { fullBuild(spec); atlas.builtAt = now; }
  pumpAtlas(performance.now() + PUMP_MS);
}
function measure(chars) {   // the glyphs for these characters at every layer, sorted tallest first
  const items = [];
  for (let layer = 0; layer < LAYERS; layer++) {
    const z = layer / (LAYERS - 1), size = sizeAt(z), blur = blurAt(z), pad = Math.ceil(blur * 2 + 2);
    meas.font = `${size}px ${FONT_FAMILY}`;
    for (const ch of chars) {
      const m = meas.measureText(ch);
      const l = m.actualBoundingBoxLeft, r = m.actualBoundingBoxRight, a = m.actualBoundingBoxAscent, d = m.actualBoundingBoxDescent;
      items.push({ key: ch + layer, ch, size, blur, pad, l, a, w: r + l + pad * 2, h: a + d + pad * 2 });
    }
  }
  return items.sort((p, q) => q.h - p.h);
}
function place(it) {   // the next free slot on the shelves (and its map entry), or false if the atlas is full
  const A = atlas, k = A.k;
  it.sw = Math.ceil(it.w * k) + GAP; it.sh = Math.ceil(it.h * k) + GAP;
  if (A.x + it.sw > A.AW) { A.x = 0; A.y += A.rowH; A.rowH = 0; }
  if (it.sw > A.AW || A.y + it.sh > A.AH) return false;
  it.px = A.x + 1; it.py = A.y + 1;
  A.x += it.sw; A.rowH = Math.max(A.rowH, it.sh);
  const sw = it.w * k, sh = it.h * k;
  A.map.set(it.key, { w: it.w, h: it.h, size: it.size,                // slot size (CSS px) and font size
                      sx: it.px, sy: it.py, sw, sh,                    // source rect in the atlas (2D)
                      u0: it.px / A.AW, v0: it.py / A.AH, u1: (it.px + sw) / A.AW, v1: (it.py + sh) / A.AH });
  return true;
}
function fullBuild(spec, extra = []) {
  const t0 = performance.now();
  const need = new Set([...UNIQUE, ...inUse(), ...(pendingPool ? kinds(pendingPool) : []), ...extra]);   // drawn now
  const wanted = new Set([...need, ...kinds(S[otherKey()])]);                                            // the rest: queued
  const items = measure([...wanted]);
  const maxTex = glp ? glp.maxTex : 4096;
  let k = SCALE, AW = 1, AH = 1;
  for (let tries = 0; tries < 12; tries++, k *= 0.8) {   // size it (with spare room); too big for a texture: lower k
    let area = 0, widest = 0, tallest = 0;
    for (const it of items) { const w = Math.ceil(it.w * k) + GAP, h = Math.ceil(it.h * k) + GAP; area += w * h; widest = Math.max(widest, w); tallest = Math.max(tallest, h); }
    AW = Math.min(maxTex, Math.max(widest, Math.ceil(Math.sqrt(area) * 1.1)));
    let x = 0, y = 0, rowH = 0;   // dry run of the shelf packing
    for (const it of items) { const w = Math.ceil(it.w * k) + GAP, h = Math.ceil(it.h * k) + GAP; if (x + w > AW) { x = 0; y += rowH; rowH = 0; } x += w; rowH = Math.max(rowH, h); }
    const used = y + rowH;
    if (widest <= AW && used <= maxTex) { AH = Math.min(maxTex, Math.ceil(used * HEADROOM + tallest)); break; }
  }
  Object.assign(atlas, { spec, k, AW, AH, x: 0, y: 0, rowH: 0, queue: [] });
  atlas.map.clear(); atlas.left.clear();
  atlas.c.width = AW; atlas.c.height = AH;   // (also clears it)
  atlas.version++;                           // (a new texture: uploaded whole, see drawGL)
  const g = atlas.c.getContext('2d');
  for (const it of items) {
    if (!place(it)) continue;                // (can't happen: sized for them)
    if (need.has(it.ch)) drawGlyph(it, g);   // (straight into the atlas: much faster than one by one via scratch)
    else { atlas.queue.push(it); atlas.left.set(it.ch, (atlas.left.get(it.ch) || 0) + 1); }
  }
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.shadowBlur = 0; g.shadowOffsetX = 0;
  perf.spriteMs += performance.now() - t0;
}
function addChars(chars, urgent) {   // make sure these characters get glyphs; urgent ones are drawn first
  const missing = kinds(chars.join ? chars.join('') : chars).filter(c => !atlas.map.has(c + '0'));
  if (!missing.length || !atlas.spec) return;
  const items = measure(missing);
  for (const it of items) if (!place(it)) { fullBuild(atlas.spec, urgent ? missing : []); return; }   // out of room
  for (const it of items) atlas.left.set(it.ch, (atlas.left.get(it.ch) || 0) + 1);
  if (urgent) atlas.queue.unshift(...items); else atlas.queue.push(...items);
}
function pumpAtlas(until) {
  const t0 = performance.now();
  while (atlas.queue.length && performance.now() < until) {
    const it = atlas.queue.shift();
    drawGlyph(it);
    const n = atlas.left.get(it.ch) - 1;
    if (n > 0) atlas.left.set(it.ch, n); else atlas.left.delete(it.ch);
  }
  perf.spriteMs += performance.now() - t0;
}
// Render one glyph: during a full build straight into its slot in the atlas (direct: the atlas's context); otherwise
// on the scratch canvas, then copied into its slot, so that it can also be uploaded to the texture on its own.
function drawGlyph(it, direct) {
  const k = atlas.k, cw = Math.ceil(it.w * k), ch = Math.ceil(it.h * k);
  const g = direct || sg, ox = direct ? it.px : 0, oy = direct ? it.py : 0;
  if (!direct) { scratch.width = cw; scratch.height = ch; }   // (also clears it and resets its state)
  g.setTransform(k, 0, 0, k, ox, oy);
  g.globalCompositeOperation = 'source-over';
  g.font = `${it.size}px ${FONT_FAMILY}`;
  g.fillStyle = g.shadowColor = theme().ink;
  const x = it.pad + it.l, y = it.pad + it.a;   // pen position that puts the ink box in the middle of the slot
  if (it.blur > 0.3) {
    const OFF = 10000;
    g.shadowBlur = it.blur * k;
    g.shadowOffsetX = OFF * k;   // shadow offsets are in canvas pixels, unaffected by the transform
    g.fillText(it.ch, x - OFF, y);
  } else { g.shadowBlur = 0; g.shadowOffsetX = 0; g.fillText(it.ch, x, y); }
  // tint to the cloud's color, keeping the alpha (color glyphs such as emoji ignore fillStyle)
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.shadowBlur = 0; g.shadowOffsetX = 0;
  g.globalCompositeOperation = 'source-atop';
  g.fillRect(ox, oy, cw, ch);
  if (direct) return;   // (the whole atlas is uploaded as a new texture)
  atlas.c.getContext('2d').drawImage(scratch, it.px, it.py);
  // the texture: just this slot, unless a whole new texture is due anyway (then it's uploaded with the rest)
  if (glp && !glLost && glp.texVersion === atlas.version) gl.texSubImage2D(gl.TEXTURE_2D, 0, it.px, it.py, gl.RGBA, gl.UNSIGNED_BYTE, scratch);
}

// Pool transitions. A new pool waits (pendingPool) until its glyphs are drawn, usually a few frames, then every
// letter re-picks. "fade back in": a letter whose character changed restarts its fade-in as the new one.
// "crossfade": it draws both glyphs, same place, size and angle, the old one fading out while the new one fades in
// over the crossfade time setting (real time).
let pendingPool = null;
function applyPool(text) {
  const cross = S.poolFade === 'cross';
  setPool(text);
  for (const p of letters) {
    const ch = pickChar();
    if (ch === p.ch) continue;
    if (cross) {   // (already mid-crossfade: keep whichever glyph is showing more as the one fading out)
      p.oldCh = p.oldCh && p.xf < 0.5 ? p.oldCh : p.ch;
      p.xf = 0;
      p.ch = ch;
    } else { p.ch = ch; p.oldCh = null; p.fade = 0; }
  }
}

// ---------- letters ----------
let letters = [];   // kept sorted far to near, so nearer letters draw on top
function newLetter(fadeIn) {
  const z = Math.pow(Math.random(), 1.4);   // more far letters than near ones
  const p = {
    ch: pickChar(), z,
    layer: Math.round(z * (LAYERS - 1)),
    x: Math.random() * W, y: Math.random() * H,
    heading: Math.random() * Math.PI * 2,             // each letter wanders on its own
    turnF: 0.05 + Math.random() * 0.15,               // swing rate (rad/s of phase at 1×)
    wph: Math.random() * Math.PI * 2,                 // where it is in its swing; advanced by turnF × weave speed
    rot: (Math.random() - 0.5) * 1.2, vr: (Math.random() - 0.5) * 0.25,   // tumble: start tilt, spin rate (rad/s at 1×)
    dr: null,                                         // drawn angle, eased toward the target (see frame)
    spr: 0.6 + Math.random() * 0.8,                   // its own speed factor (speed = speedAt(z) × this)
    vx: 0, vy: 0, hPrev: 0, turn: 0,                  // (current mode) velocity px/s, last direction, turn rate
    fade: fadeIn ? 0 : 1,
  };
  const sp = speedAt(z) * p.spr;   // (current mode) already moving along its heading
  p.vx = Math.cos(p.heading) * sp; p.vy = Math.sin(p.heading) * sp; p.hPrev = p.heading;
  return p;
}
function fitCount() {
  const n = S.count | 0;
  if (letters.length > n) {
    // remove at random rather than from one end, so the depth mix stays the same
    for (let i = letters.length - n; i > 0; i--) letters.splice(Math.random() * letters.length | 0, 1);
  } else if (letters.length < n) {
    for (let i = letters.length; i < n; i++) letters.push(newLetter(true));
    letters.sort((a, b) => a.z - b.z);
  }
}

// ---------- current (motion mode) ----------
// letterfall.html's cloud: every letter steers toward one shared flow direction, a sum of three slow sine waves over
// the screen that drift in time (so neighbors move together, in swirls), at its own speed (by depth), plus a steady
// drift; the flow turns around the drift direction (letterfall's is 0°, rightward). current scale stretches the waves, current change sets how fast they move, turbulence how far they turn,
// steering how quickly letters follow (STEER_RATE per second at 1×: letterfall's 4% a frame at 60fps).
const STEER_RATE = 2.45, DRIFT_PX = 5;   // (DRIFT_PX: px/s at 1×, about letterfall's drift relative to its speeds)
let flowT = 0;                           // the current's own clock (s)
function flowAngle(x, y) {
  const f = 1 / S.flowScale, t = flowT;
  // (around the drift direction: the flow turns with the wind)
  return S.driftDir * Math.PI / 180 + 1.3 * S.turb * (Math.sin(x * 0.0021 * f + t * 0.11) + Math.cos(y * 0.0027 * f - t * 0.13) + Math.sin((x + y) * 0.0013 * f + t * 0.07));
}
function switchMotion() {   // carry each letter's direction and speed over, so nothing jumps
  const swing = S.swing * Math.PI / 180;
  for (const p of letters) {
    if (S.motion === 'current') {
      const h = p.heading + Math.sin(p.wph) * swing, sp = speedAt(p.z) * p.spr;
      p.vx = Math.cos(h) * sp; p.vy = Math.sin(h) * sp; p.hPrev = h; p.turn = 0;
    } else p.heading = Math.atan2(p.vy, p.vx) - Math.sin(p.wph) * swing;
  }
}

// ---------- min / max depth ----------
// Letters farther back than max depth, or nearer than min depth, aren't drawn (they keep drifting, so nothing jumps
// when they come back). Depth here runs 0 = nearest to 1 = farthest; just outside either limit letters fade out over
// DEPTH_EDGE, so dragging the sliders reveals and hides them gradually.
const DEPTH_EDGE = 0.06;
const depthVis = z => {
  const d = 1 - z;
  const far = S.maxDepth >= 1 ? 1 : (S.maxDepth + DEPTH_EDGE - d) / DEPTH_EDGE;    // fading out past max depth
  const near = S.minDepth <= 0 ? 1 : (d - S.minDepth + DEPTH_EDGE) / DEPTH_EDGE;   // fading out nearer than min depth
  return Math.min(1, Math.max(0, Math.min(far, near)));
};

// ---------- drawing ----------
// WebGL: each letter is a quad, its corners rotated around its center on the CPU, all letters in one buffer and
// one draw call; the GPU does the texturing, blending and sub-pixel placement.
function drawGL(par, intro) {
  if (glLost) return;
  if (glp.texVersion !== atlas.version) {   // a rebuilt atlas: upload it
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.c);
    glp.texVersion = atlas.version;
  }
  gl.viewport(0, 0, cv.width, cv.height);
  const [br, bg, bb] = theme().bg;
  gl.clearColor(br / 255, bg / 255, bb / 255, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (!letters.length) return;
  if (glp.data.length < letters.length * 60) glp.data = new Float32Array(letters.length * 60 * 2);   // (2 quads each, at most)
  const d = glp.data, k = SCALE;
  let o = 0;
  // one glyph as a quad: centered at cx, cy, rotated (c, s = cos, sin), at alpha a
  const quad = (e, z, cx, cy, c, s, a) => {
    const sc = sizeAt(z) / e.size * k;                         // CSS px of the glyph's slot -> device px
    const hw = e.w * sc / 2, hh = e.h * sc / 2;
    const ax = hw * c, ay = hw * s, bx = -hh * s, by = hh * c;   // half-width and half-height vectors, rotated
    const x0 = cx - ax - bx, y0 = cy - ay - by;   // top left
    const x1 = cx + ax - bx, y1 = cy + ay - by;   // top right
    const x2 = cx + ax + bx, y2 = cy + ay + by;   // bottom right
    const x3 = cx - ax + bx, y3 = cy - ay + by;   // bottom left
    d[o++] = x0; d[o++] = y0; d[o++] = e.u0; d[o++] = e.v0; d[o++] = a;
    d[o++] = x1; d[o++] = y1; d[o++] = e.u1; d[o++] = e.v0; d[o++] = a;
    d[o++] = x2; d[o++] = y2; d[o++] = e.u1; d[o++] = e.v1; d[o++] = a;
    d[o++] = x0; d[o++] = y0; d[o++] = e.u0; d[o++] = e.v0; d[o++] = a;
    d[o++] = x2; d[o++] = y2; d[o++] = e.u1; d[o++] = e.v1; d[o++] = a;
    d[o++] = x3; d[o++] = y3; d[o++] = e.u0; d[o++] = e.v1; d[o++] = a;
  };
  for (const p of letters) {
    const dv = depthVis(p.z);
    if (dv <= 0) continue;
    const e = atlas.map.get(p.ch + p.layer);
    if (!e) continue;
    const pf = parFactor(p.z), cx = (p.x - px * par * pf) * k, cy = (p.y - py * par * pf) * k;
    const c = Math.cos(p.dr), s = Math.sin(p.dr);
    const a = alphaAt(p.z) * p.fade * intro * dv;
    const old = p.oldCh && atlas.map.get(p.oldCh + p.layer);
    if (old) { quad(old, p.z, cx, cy, c, s, a * (1 - p.xf)); quad(e, p.z, cx, cy, c, s, a * p.xf); }
    else quad(e, p.z, cx, cy, c, s, a);
  }
  gl.uniform2f(glp.uRes, cv.width, cv.height);
  gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, o), gl.DYNAMIC_DRAW);
  gl.drawArrays(gl.TRIANGLES, 0, o / 5);
}
// 2D fallback: the same atlas, one drawImage per letter.
function draw2D(par, intro) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = `rgb(${theme().bg})`;
  ctx.fillRect(0, 0, cv.width, cv.height);
  const k = SCALE;
  for (const p of letters) {
    const dv = depthVis(p.z);
    if (dv <= 0) continue;
    const e = atlas.map.get(p.ch + p.layer);
    if (!e) continue;
    const pf = parFactor(p.z), x = p.x - px * par * pf, y = p.y - py * par * pf;
    const cos = Math.cos(p.dr), sin = Math.sin(p.dr);
    ctx.setTransform(cos, sin, -sin, cos, x * k, y * k);
    const a = alphaAt(p.z) * p.fade * intro * dv;
    const glyph = (g, alpha) => {
      const sc = sizeAt(p.z) / g.size, hw = g.w * sc / 2 * k, hh = g.h * sc / 2 * k;
      ctx.globalAlpha = alpha;
      ctx.drawImage(atlas.c, g.sx, g.sy, g.sw, g.sh, -hw, -hh, hw * 2, hh * 2);
    };
    const old = p.oldCh && atlas.map.get(p.oldCh + p.layer);
    if (old) { glyph(old, a * (1 - p.xf)); glyph(e, a * p.xf); }
    else glyph(e, a);
  }
}

// ---------- mouse parallax ----------
let mx = 0, my = 0, px = 0, py = 0;   // pointer offset from center (-1..1), and its smoothed value
addEventListener('pointermove', e => { mx = e.clientX / W * 2 - 1; my = e.clientY / H * 2 - 1; });

// ---------- scroll parallax ----------
// Each wheel / trackpad scroll adds to a pending shift (px, for the nearest letters), which the field glides through
// (scroll glide: the time constant), with no cap: quick notches pile up and carry the field further. Scrolling down
// moves the field up, like a page. Depth scales it (see parFactor). Not over the settings
// panel (that scrolls the panel), nor with ctrl / cmd (browser zoom).
// mouse and scroll parallax by depth: nearest letters move fully, the farthest by 1 - parallax depth
const parFactor = z => 1 - S.parDepth * (1 - z);
let scrollPendX = 0, scrollPendY = 0;
// ---------- page scroll ----------
// Each frame reads the scroll position and feeds the distance moved since the last frame into the pending shift,
// which the field glides through (scroll glide), so any kind of scrolling moves it: wheel, scrollbar, keys, touch.
let lastScrollY = scrollY;
function syncScroll() { lastScrollY = scrollY; }   // after a jump that shouldn't move the cloud (the router's reset to the top)
function scrollShift() {   // (each frame)
  const y = scrollY;
  scrollPendY += (y - lastScrollY) * S.pageScroll;
  lastScrollY = y;
}

// While the page is hidden (G), the wheel moves the field directly, as the demo's does outside its page mode: each
// scroll adds to the pending shift, with no cap. Not over the settings panel (that scrolls the panel), nor with ctrl /
// cmd (browser zoom).
addEventListener('wheel', e => {
  if (!hidden || e.ctrlKey || e.metaKey || !S.scrollPar || e.target.closest?.('#panel')) return;
  const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? H : 1;   // (lines / pages -> px)
  scrollPendX += e.deltaX * unit * S.scrollPar;
  scrollPendY += e.deltaY * unit * S.scrollPar;
}, { passive: true });

// Instant wheel: cancel the browser's own (possibly smooth-animated) wheel scroll and scroll by the same amount at
// once. deltaY is read before deltaMode: Firefox then reports pixels, already its own distance per notch. Left to
// the browser: zoom (ctrl), sideways scrolling, the open drawer or lightbox, the settings panel and any box that can
// scroll itself.
const LINE_PX = 40;
addEventListener('wheel', e => {
  if (hidden || !S.instantWheel || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
  const dy = e.deltaY, dx = e.deltaX;
  if (!dy || Math.abs(dx) > Math.abs(dy)) return;
  if (document.body.getAttribute('data-drawer') === 'open' || document.getElementById('lightbox')?.classList.contains('is-open')) return;
  for (let el = e.target; el && el !== document.body && el !== root; el = el.parentElement) {
    if (el.id === 'panel') return;
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight &&
        (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return;
  }
  const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? innerHeight * 0.9 : 1;
  e.preventDefault();
  scrollBy({ top: dy * unit, behavior: 'instant' });
}, { passive: false });

// ---------- glass (debug) ----------
// The frosted panels' look, from the settings: frost (blur), frost opacity, and the card's tint; the header bar and
// the drawer keep their extra opacity over the card's (bar +20, drawer +45; in dark mode bar +45, drawer +20). Only with ?debug:
// otherwise the stylesheet's own values (the same, at the defaults) apply untouched.
function applyGlass() {
  if (!DEBUG) return;
  const t = S.tint * 100, pct = v => Math.min(100, v).toFixed(0) + '%';
  root.style.setProperty('--frost', S.frost > 0 ? `blur(${S.frost}px)` : 'none');
  root.style.setProperty('--frost-op', S.frostOp);
  root.style.setProperty('--tint-card', pct(t));
  root.style.setProperty('--tint-bar', pct(t + 20));
  root.style.setProperty('--tint-drawer', pct(t + 45));
  root.style.setProperty('--tint-bar-dark', pct(t + 45));
  root.style.setProperty('--tint-drawer-dark', pct(t + 20));
}

// the site's theme changed (its toggle, the system, or T): new letter colors (the atlas follows), and the switch
new MutationObserver(() => { readTheme(); S.theme = siteTheme.key; show('theme'); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
mqDark.addEventListener?.('change', () => { readTheme(); S.theme = siteTheme.key; show('theme'); });

// ---------- loop ----------
let t = 0, last = performance.now(), lastDraw = 0, startAt = last;
const stats = { frames: 0, work: 0, since: last, worst: 0 };
const statsEl = document.getElementById('stats'), panel = document.getElementById('panel');

function frame(now) {
  requestAnimationFrame(frame);
  if (S.fps && now - lastDraw < 1000 / S.fps - 2) return;   // frame cap: skip this display frame
  const gap = now - lastDraw;
  lastDraw = now;
  const dt = Math.min(0.1, (now - last) / 1000) * S.speed;  // seconds of drift this frame
  last = now;
  t += dt;
  const w0 = performance.now();


  px += (mx - px) * 0.05; py += (my - py) * 0.05;
  const par = Math.min(W, H) * 0.04 * S.parallax;   // mouse parallax: the nearest letters' shift at the window's edge
  const intro = Math.min(1, (now - startAt) / 1500);

  // motion
  // weave: each letter's direction swings back and forth around its course, sin(phase) × weave width; the phase
  // advances at the letter's own rate × weave speed. current: see "current". Rotation is the letter's own steady tumble (spin), or with face motion
  // the direction of travel; lean adds a tilt toward the turn, which is cos(phase) (the swing's rate of change).
  // The drawn angle eases toward that target, so changing these settings doesn't make letters snap.
  perf.spriteMs = 0;
  ensureAtlas(now);
  if (pendingPool && charsReady(kinds(pendingPool))) { applyPool(pendingPool); pendingPool = null; }   // its glyphs are ready
  const swing = S.swing * Math.PI / 180, ease = 1 - Math.exp(-Math.min(gap, 100) / 200);
  const current = S.motion === 'current';
  // scroll parallax: this frame's share of the pending shift (real time, so it works when paused too)
  scrollShift();
  const glideK = 1 - Math.exp(-Math.min(gap, 100) / (S.scrollGlide * 1000));
  const scrollX = scrollPendX * glideK, scrollY = scrollPendY * glideK;
  scrollPendX -= scrollX; scrollPendY -= scrollY;
  if (Math.abs(scrollPendX) < 0.01) scrollPendX = 0;
  if (Math.abs(scrollPendY) < 0.01) scrollPendY = 0;
  let steerK = 0, dvx = 0, dvy = 0;
  if (current) {
    flowT += dt * S.flowChange;
    steerK = 1 - Math.exp(-STEER_RATE * S.steer * dt);
    const da = S.driftDir * Math.PI / 180;
    dvx = Math.cos(da) * DRIFT_PX * S.drift; dvy = Math.sin(da) * DRIFT_PX * S.drift;
  }
  for (const p of letters) {
    const sp = speedAt(p.z) * p.spr;
    let h, lean;
    if (current) {   // steer toward the current here (at this letter's speed), plus the drift
      const a = flowAngle(p.x, p.y);
      p.vx += (Math.cos(a) * sp + dvx - p.vx) * steerK;
      p.vy += (Math.sin(a) * sp + dvy - p.vy) * steerK;
      p.x += p.vx * dt; p.y += p.vy * dt;
      h = Math.atan2(p.vy, p.vx);
      if (dt > 0) {   // lean: the (smoothed) rate the direction of travel is turning
        const rate = Math.atan2(Math.sin(h - p.hPrev), Math.cos(h - p.hPrev)) / dt;
        p.turn += (rate - p.turn) * Math.min(1, dt * 4);
      }
      p.hPrev = h;
      lean = S.lean * clamp(p.turn * 1.5, -0.9, 0.9);
    } else {
      p.wph += p.turnF * S.weave * dt;
      h = p.heading + Math.sin(p.wph) * swing;
      p.x += Math.cos(h) * sp * dt;
      p.y += Math.sin(h) * sp * dt;
      lean = S.lean * 0.6 * swing * Math.cos(p.wph);
    }
    p.rot += p.vr * S.spin * dt;
    const target = (S.face ? h : p.rot) + lean;
    if (p.dr === null) p.dr = target;
    else p.dr += Math.atan2(Math.sin(target - p.dr), Math.cos(target - p.dr)) * ease;   // shortest way round
    if (p.fade < 1) p.fade = Math.min(1, p.fade + dt * 0.7 + 0.004);
    if (p.oldCh) { p.xf += gap / (S.xfTime * 1000); if (p.xf >= 1) p.oldCh = null; }
    const e = atlas.map.get(p.ch + p.layer);
    const m = e ? Math.max(e.w, e.h) * sizeAt(p.z) / e.size / 2 : 0;
    // wrap around the edges, just out of sight
    // (by where it's drawn, i.e. including the parallax shift, so a strong shift doesn't open empty strips)
    const pf = parFactor(p.z);
    if (scrollX || scrollY) { p.x -= scrollX * pf; p.y -= scrollY * pf; }
    // (wrapped as many times as needed: a fast scroll can carry a letter more than a screen in one frame)
    const sx = p.x - px * par * pf, sy = p.y - py * par * pf, spanX = W + 2 * m, spanY = H + 2 * m;
    if (sx < -m) p.x += spanX * Math.ceil((-m - sx) / spanX); else if (sx > W + m) p.x -= spanX * Math.ceil((sx - W - m) / spanX);
    if (sy < -m) p.y += spanY * Math.ceil((-m - sy) / spanY); else if (sy > H + m) p.y -= spanY * Math.ceil((sy - H - m) / spanY);
  }
  const w1 = performance.now();

  // draw
  if (RENDERER === 'webgl') drawGL(par, intro);
  else draw2D(par, intro);

  // stats (shown with the settings)
  const w2 = performance.now(), work = w2 - w0;
  recordPerf(now, gap, w1 - w0 - perf.spriteMs, perf.spriteMs, w2 - w1);
  stats.frames++; stats.work += work; stats.worst = Math.max(stats.worst, gap);
  if (now - stats.since > 500) {
    if (panel && panel.classList.contains('open')) {
      const fps = stats.frames * 1000 / (now - stats.since);
      statsEl.textContent = `${fps.toFixed(0)} fps · work ${(stats.work / stats.frames).toFixed(1)}ms · worst gap ${stats.worst.toFixed(0)}ms\n` +
                            `${S.maxDepth >= 1 && S.minDepth <= 0 ? letters.length : letters.filter(p => depthVis(p.z) > 0).length + ' of ' + letters.length} letters · ${RENDERER === 'webgl' ? 'WebGL' : '2D canvas (fallback)'}\n` +
                            `atlas ${atlas.c.width}×${atlas.c.height} · canvas ${cv.width}×${cv.height}`;
    }
    stats.frames = 0; stats.work = 0; stats.worst = 0; stats.since = now;
  }
}

// ---------- frame-time graph (in the settings panel) ----------
// As in letterfall: one bar per drawn frame, newest on the right. Grey = time since the previous drawn frame (what
// you see); colored = this page's own work inside it: motion (moving the letters), atlas (rebuilding the letter
// atlas, e.g. while dragging blur or after a resize) and draw (preparing the frame: with WebGL, filling the vertex
// buffer and issuing one draw call). Grey above the colors is the browser's own time, which with WebGL includes
// the GPU's work, plus idle time. Red bars took over 33ms (below
// 30fps); a red tick on top means off the chart. With a frame cap, gaps are naturally 1000/cap ms.
const PERF_N = 240, PERF_MAX = 50;
let PW = 320, PH = 150;   // CSS size of the graph, taken from its box (the panel's width) each draw
const PERF_PARTS = [['motion', '#6cb6ff'], ['atlas', '#e8a33d'], ['draw', '#57ab5a']];
const perf = { i: 0, n: 0, spike: null, spriteMs: 0, gap: new Float32Array(PERF_N) };
for (const [k] of PERF_PARTS) perf[k] = new Float32Array(PERF_N);
const perfCv = document.getElementById('perf'), pfx = perfCv && perfCv.getContext('2d');

function recordPerf(now, gap, motion, spritesMs, drawMs) {
  if (!(gap > 0 && gap < 1000)) return;   // first frame, or the tab was in the background
  const i = perf.i, v = { motion, atlas: spritesMs, draw: drawMs };
  perf.gap[i] = gap;
  for (const [k] of PERF_PARTS) perf[k][i] = v[k];
  perf.i = (i + 1) % PERF_N;
  perf.n = Math.min(perf.n + 1, PERF_N);
  if (gap > 33.4) perf.spike = { at: now, gap, ...v };
  if (panel && panel.classList.contains('open')) drawPerf(now);
}

function drawPerf(now) {
  const d = Math.min(2, devicePixelRatio || 1);
  PW = perfCv.clientWidth || PW; PH = perfCv.clientHeight || PH;
  if (perfCv.width !== Math.round(PW * d) || perfCv.height !== Math.round(PH * d)) {
    perfCv.width = Math.round(PW * d); perfCv.height = Math.round(PH * d);
  }
  const c = pfx;
  c.setTransform(d, 0, 0, d, 0, 0);
  c.clearRect(0, 0, PW, PH);
  c.fillStyle = 'rgba(0,0,0,0.35)';
  c.fillRect(0, 0, PW, PH);
  c.font = '11px ui-monospace, Menlo, Consolas, monospace';
  c.textBaseline = 'top';

  // averages over the last ~second, per part
  const last = Math.min(60, perf.n);
  const part = Object.fromEntries(PERF_PARTS.map(([k]) => [k, 0]));
  for (let j = 1; j <= last; j++) {
    const i = (perf.i - j + PERF_N) % PERF_N;
    for (const [k] of PERF_PARTS) part[k] += perf[k][i];
  }
  let x = 6;
  for (const [k, col] of PERF_PARTS) {
    const txt = `${k} ${(part[k] / Math.max(1, last)).toFixed(1)}  `;
    c.fillStyle = col; c.fillText(txt, x, 5); x += c.measureText(txt).width;
  }
  const sp = perf.spike;
  c.fillStyle = '#8b8f9c';
  c.fillText(sp ? `last spike ${sp.gap.toFixed(0)}ms, ${((now - sp.at) / 1000).toFixed(1)}s ago: ` +
                  PERF_PARTS.map(([k]) => k[0] + ' ' + sp[k].toFixed(0)).join(' ') : 'no spikes (>33ms) yet', 6, 19);

  // graph: newest frame on the right
  const gx = 6, gy = 36, gw = PW - 12, gh = PH - gy - 6, bw = gw / PERF_N;
  const y = ms => gy + gh - Math.min(ms, PERF_MAX) / PERF_MAX * gh;
  for (let j = 0; j < perf.n; j++) {
    const i = (perf.i - perf.n + j + PERF_N) % PERF_N, bx = gx + gw - (perf.n - j) * bw, g = perf.gap[i];
    c.fillStyle = g > 33.4 ? '#7a3b3b' : '#3a3e4a';
    c.fillRect(bx, y(g), Math.max(1, bw - 0.2), gy + gh - y(g));
    let acc = 0;
    for (const [k, col] of PERF_PARTS) {
      const v = perf[k][i];
      if (v <= 0) continue;
      c.fillStyle = col;
      c.fillRect(bx, y(acc + v), Math.max(1, bw - 0.2), y(acc) - y(acc + v));
      acc += v;
    }
    if (g > PERF_MAX) { c.fillStyle = '#ff6b6b'; c.fillRect(bx, gy - 2, Math.max(1, bw - 0.2), 2); }   // off the chart
  }
  c.strokeStyle = 'rgba(255,255,255,0.25)';
  c.lineWidth = 1;
  for (const [ms, label] of [[16.7, '60fps'], [33.3, '30fps']]) {
    c.beginPath(); c.moveTo(gx, Math.round(y(ms)) + 0.5); c.lineTo(gx + gw, Math.round(y(ms)) + 0.5); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.4)'; c.fillText(label, gx + 2, y(ms) - 12);
  }
}

// ---------- start ----------
// debug keys (with ?debug only): P settings, T theme, G hide / show the page (Esc shows it again)
function setHidden(on) {
  if (on === hidden) return;
  if (on && document.getElementById('lightbox')?.classList.contains('is-open')) return;
  hidden = on;
  if (on) hiddenAt = scrollY;
  document.body.classList.toggle('cloud-only', on);
  if (!on) scrollTo(0, hiddenAt);
  syncScroll();
  onResize();   // (the scrollbar comes and goes)
  show('pageScroll');   // (the scroll parallax slider switches between its two values)
  const h = document.getElementById('cloud-hint');
  if (h) { h.textContent = on ? 'G to show the page' : 'debug: P for settings · T theme · G hide the page'; h.style.opacity = on ? 1 : 0; }
}
if (DEBUG) addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('.text, input, select, textarea')) return;   // (not while typing)
  const k = e.key.toLowerCase();
  if (k === 'p') { panel.classList.toggle('open'); if (!hidden) document.getElementById('cloud-hint').style.opacity = 0; }
  if (k === 't') set('theme', siteTheme.key === 'dark' ? 'light' : 'dark');
  if (k === 'g') setHidden(!hidden);
  if (e.key === 'Escape' && hidden) setHidden(false);
});
addEventListener('resize', onResize);
initRenderer();
applySize(true);
for (const d of SETTINGS) show(d.key);
applyGlass();
window.LetterCloud = { syncScroll,
  state: () => ({ renderer: RENDERER, letters: letters.length, scrollPend: scrollPendY, theme: siteTheme.key, debug: DEBUG }) };
(document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
  atlas.spec = '';                 // rebuild, in case the atlas was made before the font loaded
  fitCount();
  letters.forEach(p => p.fade = 1);
  if (DEBUG) setTimeout(() => { if (!hidden) document.getElementById('cloud-hint').style.opacity = 0; }, 4000);
  requestAnimationFrame(frame);
});
})();
