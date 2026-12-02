// v1.7 — everything the user touches to set up the pen: the pen settings sheet (presets, sliders,
// what the device reports, practice area), the floating quick-access toolbar, and the extra
// Note-Pen controls (pen type, eraser kind, favourite pens). Preferences are kept on this device
// only (localStorage); nothing here ever calls the AI.

import { t } from './i18n.js';
import { PEN_PRESETS, PALM_LEVELS, PEN_TYPES, StrokeShaper, applyNoteStyle, drawPieces, tracePath, classifyTouch } from './ink.js';
import { classifyGroup, selectFromGesture } from './gestures.js';
import { buildDomTextModel } from './textmodel.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const DEFAULTS = {
  preset: 'balanced', ...PEN_PRESETS.balanced, tilt: false, prediction: true, lowLatency: false, eraser: 'stroke', barrelErase: true,
  hand: 'right', float: true, floatPos: null, floatCollapsed: false,
  width: 0.0035, color: '#14284b', penType: 'pen',
  favs: [{ color: '#14284b', width: 0.0035, pen: 'pen' }, { color: '#c62828', width: 0.0022, pen: 'ball' }, { color: '#1565c0', width: 0.006, pen: 'fountain' }],
};
const CONFIRM_BELOW = { fast: 0.45, balanced: 0.6, precision: 0.8, custom: 0.6 };
const COLORS = ['#14284b', '#111111', '#c62828', '#1565c0', '#2e7d32', '#6a1b9a', '#f9a825'];
const icon = (id) => `<svg><use href="#${id}"/></svg>`;

export class PenUI {
  /**
   * @param ctx {input, annotations, store:{get,set}, toast, setMode(mode), undo(), hasDoc():boolean,
   *             getFinger():string, setFinger(v), updatePalette()}
   */
  constructor(ctx) {
    Object.assign(this, ctx);
    const stored = this.store.get('pen1', null);
    this.s = { ...DEFAULTS, ...(stored || {}) };
    // phones have little room for the document: there the toolbar starts as one small button (tap to open)
    if (!stored && Math.min(window.innerWidth, window.innerHeight) < 600) this.s.floatCollapsed = true;
    if (!Array.isArray(this.s.favs) || this.s.favs.length !== 3) this.s.favs = DEFAULTS.favs;
    this.input.noteStyle = { ...this.input.noteStyle, color: this.s.color, width: this.s.width, pen: this.s.penType };
    this.apply();
    this._buildFloat();
    this._buildPaletteExtras();
    this._buildSheet();
    window.addEventListener('resize', () => this._placeFloat());
    // v1.9: the document area also changes size when the side panel is resized or «សួរ AI» widens it
    if (typeof ResizeObserver !== 'undefined') { const v = document.getElementById('viewer'); if (v) new ResizeObserver(() => this._placeFloat()).observe(v); }
    // while a stroke is being drawn the toolbar steps back: it cannot be hit by accident and what is under it shows through
    this.input.addEventListener('strokestart', () => this.floatEl.classList.add('ghost'));
    this.input.addEventListener('strokeend', () => this.floatEl.classList.remove('ghost'));
  }

  save() { this.store.set('pen1', this.s); }
  /** Selections less certain than this are shown for confirmation before anything is sent. */
  confirmBelow() { return CONFIRM_BELOW[this.s.preset] || 0.6; }

  /** Push the preferences into the drawing engine. */
  apply() {
    const s = this.s;
    Object.assign(this.input.pen, { smoothing: s.smoothing, pressure: s.pressure, tilt: s.tilt, palm: s.palm, delay: s.delay, prediction: s.prediction, lowLatency: s.lowLatency, eraser: s.eraser, barrelErase: s.barrelErase });
  }
  setPreset(name) {
    if (!PEN_PRESETS[name]) return;
    Object.assign(this.s, PEN_PRESETS[name], { preset: name, prediction: name !== 'precision' });
    this.apply(); this.save(); this._renderSheet();
  }
  /** Remember the pen the user is writing with (colour, thickness, type). */
  rememberStyle() {
    const st = this.input.noteStyle;
    if (st.eraser) return;
    if (!st.highlighter) { this.s.color = st.color; this.s.width = st.width; }
    this.s.penType = st.pen || 'pen';
    this.save();
  }

  // ------------------------------------------------------------ floating toolbar
  _buildFloat() {
    const host = $('workspace');
    const el = this.floatEl = document.createElement('div');
    el.className = 'pen-float'; el.id = 'pen-float'; el.hidden = true;
    el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', t('penFloat'));
    const b = (k, ic, label) => `<button type="button" class="pf-btn" data-k="${k}" aria-pressed="false">${icon(ic)}<span data-i18n="${label}">${esc(t(label))}</span></button>`;
    el.innerHTML = `<button type="button" class="pf-grip" data-k="grip" aria-label="${esc(t('pfMove'))}"><i></i><i></i><i></i></button>
      <div class="pf-items">${b('pen', 'i-pen', 'pfAi')}${b('compare', 'i-compare', 'pfCompare')}${b('note', 'i-note', 'pfNote')}${b('hl', 'i-highlighter', 'pfHighlighter')}${b('eraser', 'i-eraser', 'pfEraser')}${b('undo', 'i-undo', 'pfUndo')}${b('scroll', 'i-hand', 'pfScroll')}</div>
      <button type="button" class="pf-fold" data-k="fold" aria-label="${esc(t('pfFold'))}">${icon('i-close')}</button>`;
    host.appendChild(el);
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-k]');
      if (!btn || this._dragged) return;
      const k = btn.dataset.k;
      if (k === 'fold' || (k === 'grip' && this.s.floatCollapsed)) { this.s.floatCollapsed = !this.s.floatCollapsed; this.save(); this.sync(); this._placeFloat(); return; }
      if (k === 'grip') return;
      const st = this.input.noteStyle;
      if (k === 'pen' || k === 'compare' || k === 'scroll') this.setMode(k);
      else if (k === 'note') { this.input.noteStyle = { ...st, highlighter: false, eraser: false, color: this.s.color, width: this.s.width }; this.setMode('note'); }
      else if (k === 'hl') { this.input.noteStyle = { ...st, highlighter: true, eraser: false, color: st.highlighter ? st.color : '#f9a825' }; this.setMode('note'); }
      else if (k === 'eraser') { this.input.noteStyle = { ...st, eraser: true }; this.setMode('note'); }
      else if (k === 'undo') this.undo();
      this.updatePalette();
      this.sync();
    });
    // drag by the grip (finger, pen or mouse); a short tap on the grip of a folded toolbar opens it
    const grip = el.querySelector('.pf-grip');
    let drag = null;
    grip.addEventListener('pointerdown', (e) => {
      const r = el.getBoundingClientRect();
      drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false };
      this._dragged = false;
      try { grip.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      e.preventDefault();
    });
    grip.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
      drag.moved = true;
      const h = host.getBoundingClientRect(), v = this._bounds();
      const x = clamp(e.clientX - drag.dx - h.left, v.x0, Math.max(v.x0, v.x1 - el.offsetWidth)), y = clamp(e.clientY - drag.dy - h.top, v.y0, Math.max(v.y0, v.y1 - el.offsetHeight));
      el.style.left = x + 'px'; el.style.top = y + 'px';
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved; drag = null;
      if (!moved) return;
      this._dragged = true; setTimeout(() => { this._dragged = false; }, 60);
      // remember the place as a share of the document area, and which edge it sits at
      const v = this._bounds();
      this.s.floatPos = { fx: (el.offsetLeft - v.x0 + el.offsetWidth / 2) / Math.max(1, v.x1 - v.x0), fy: (el.offsetTop - v.y0 + el.offsetHeight / 2) / Math.max(1, v.y1 - v.y0) };
      this.save(); this._placeFloat();
    };
    grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
  }
  /** Document area inside the workspace (the toolbar never sits on the answers panel). */
  _bounds() {
    const h = $('workspace').getBoundingClientRect(), v = $('viewer').getBoundingClientRect();
    return { x0: v.left - h.left + 6, y0: v.top - h.top + 6, x1: v.right - h.left - 6, y1: v.bottom - h.top - 6 };
  }
  _placeFloat() {
    const el = this.floatEl;
    if (!el || el.hidden) { const v = this.input && this.input.viewer; if (v && v.setReserve) v.setReserve(0, 0); return; }
    const v = this._bounds(), vw = v.x1 - v.x0, vh = v.y1 - v.y0;
    // default: the side of the writing hand, vertically centred; near the top or bottom edge it lies flat
    const small = vh < 430 || vw < 500;
    const pos = this.s.floatPos || { fx: this.s.hand === 'left' ? 0 : 1, fy: small ? 0.98 : 0.5 };
    const flat = !this.s.floatCollapsed && (pos.fy < 0.14 || pos.fy > 0.86 || vh < 430);
    el.classList.toggle('flat', flat);
    el.classList.toggle('folded', !!this.s.floatCollapsed);
    el.classList.toggle('compact', !flat && vh < 560);
    const w = el.offsetWidth, hgt = el.offsetHeight;
    el.style.left = clamp(v.x0 + pos.fx * vw - w / 2, v.x0, Math.max(v.x0, v.x1 - w)) + 'px';
    el.style.top = clamp(v.y0 + pos.fy * vh - hgt / 2, v.y0, Math.max(v.y0, v.y1 - hgt)) + 'px';
    // v1.9 QA: docked at the side, the bar gets its own strip — the page is laid out beside it, never under it
    const viewer = this.input && this.input.viewer;
    if (viewer && viewer.setReserve) {
      const side = !flat && vw > 420 ? (pos.fx >= 0.85 ? 'right' : pos.fx <= 0.15 ? 'left' : '') : '';
      const need = side ? w + 10 : 0;
      viewer.setReserve(side === 'left' ? need : 0, side === 'right' ? need : 0);
    }
  }
  /** Reflect the current mode / pen in the floating toolbar and the palette extras. */
  sync() {
    const el = this.floatEl;
    const on = !!this.s.float && this.hasDoc();
    if (el.hidden === on) { el.hidden = !on; }
    const m = this.input.mode, st = this.input.noteStyle;
    const active = m === 'note' ? (st.eraser ? 'eraser' : st.highlighter ? 'hl' : 'note') : m;
    el.querySelectorAll('.pf-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === active)));
    el.dataset.active = active;
    if (on) this._placeFloat();
    this._syncPalette();
  }

  // ------------------------------------------------------------ Note-Pen palette extras
  _buildPaletteExtras() {
    const pal = $('note-palette');
    const box = document.createElement('div');
    box.className = 'np-extra';
    box.innerHTML = `<button type="button" class="np-btn np-type" id="np-type"></button>
      <button type="button" class="np-btn np-emode" id="np-emode" hidden></button>
      <span class="np-favs" id="np-favs">${[0, 1, 2].map((i) => `<button type="button" class="np-btn np-fav" data-f="${i}" aria-label="${esc(t('npFav', { n: i + 1 }))}"><i></i></button>`).join('')}</span>`;
    pal.insertBefore(box, $('np-swatches'));
    $('np-type').addEventListener('click', () => {
      const st = this.input.noteStyle;
      const next = PEN_TYPES[(PEN_TYPES.indexOf(st.pen || 'pen') + 1) % PEN_TYPES.length];
      this.input.noteStyle = { ...st, pen: next, highlighter: false, eraser: false };
      this.rememberStyle(); this.updatePalette(); this.sync();
      this.toast(t('penType_' + next));
    });
    $('np-emode').addEventListener('click', () => { this.s.eraser = this.s.eraser === 'precise' ? 'stroke' : 'precise'; this.apply(); this.save(); this._syncPalette(); this.toast(t(this.s.eraser === 'precise' ? 'eraserPreciseOn' : 'eraserStrokeOn')); });
    // favourite pens: tap = use, press and hold = keep the current pen there
    $('np-favs').querySelectorAll('.np-fav').forEach((b) => {
      let timer = 0, held = false;
      const i = +b.dataset.f;
      b.addEventListener('pointerdown', () => { held = false; timer = setTimeout(() => { held = true; const st = this.input.noteStyle; this.s.favs[i] = { color: st.color, width: st.width, pen: st.pen || 'pen', highlighter: !!st.highlighter }; this.save(); this._syncPalette(); this.toast(t('npFavSaved', { n: i + 1 })); }, 600); });
      const stop = () => clearTimeout(timer);
      b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop); b.addEventListener('pointercancel', stop);
      b.addEventListener('click', () => { if (held) return; const f = this.s.favs[i]; this.input.noteStyle = { ...this.input.noteStyle, color: f.color, width: f.width, pen: f.pen || 'pen', highlighter: !!f.highlighter, eraser: false }; this.rememberStyle(); this.updatePalette(); this.sync(); });
    });
  }
  _syncPalette() {
    const st = this.input.noteStyle;
    const ty = $('np-type');
    if (!ty) return;
    ty.textContent = t('penTypeShort_' + (st.pen || 'pen'));
    ty.setAttribute('aria-label', t('penType_' + (st.pen || 'pen')));
    ty.disabled = !!st.highlighter || !!st.eraser;
    const em = $('np-emode');
    em.hidden = !st.eraser;
    em.textContent = t(this.s.eraser === 'precise' ? 'eraserPreciseShort' : 'eraserStrokeShort');
    $('np-favs').querySelectorAll('.np-fav').forEach((b) => {
      const f = this.s.favs[+b.dataset.f], dot = b.firstElementChild;
      const d = f.highlighter ? 16 : clamp(Math.round(f.width * 2600), 5, 16);
      dot.style.width = dot.style.height = d + 'px';
      dot.style.background = f.color; dot.style.borderRadius = f.highlighter ? '3px' : '50%'; dot.style.opacity = f.highlighter ? '.55' : '1';
      b.setAttribute('aria-pressed', String(!st.eraser && st.color === f.color && st.width === f.width && (st.pen || 'pen') === (f.pen || 'pen') && !!st.highlighter === !!f.highlighter));
    });
  }

  // ------------------------------------------------------------ pen settings sheet
  _buildSheet() {
    const sh = this.sheet = $('pen-settings');
    sh.addEventListener('click', (e) => { if (e.target === sh || e.target.closest('#pen-settings-close')) this.close(); });
    $('pen-body').addEventListener('click', (e) => this._onSheetClick(e));
    $('pen-body').addEventListener('input', (e) => this._onSheetInput(e));
  }
  open() { this.sheet.hidden = false; this._renderSheet(); this._capsTimer = setInterval(() => this._renderCaps(), 700); }
  close() { this.sheet.hidden = true; clearInterval(this._capsTimer); this._practiceOff(); }

  _renderSheet() {
    const s = this.s;
    const seg = (id, cur, opts) => `<div class="seg seg-wrap" data-seg="${id}">${opts.map(([v, label]) => `<button type="button" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${esc(label)}</button>`).join('')}</div>`;
    const range = (id, min, max, step, val, out) => `<div class="pen-range"><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" aria-label="${esc(t(id))}"><output id="${id}-out">${esc(out)}</output></div>`;
    const row = (label, help, control) => `<div class="set-row pen-row"><span><span>${esc(t(label))}</span>${help ? `<small>${esc(t(help))}</small>` : ''}</span>${control}</div>`;
    const sw = (id, on) => `<button type="button" class="pen-switch" id="${id}" role="switch" aria-checked="${!!on}"><i></i></button>`;
    $('pen-body').innerHTML = `
      <div class="pen-presets" data-seg="preset">
        ${['fast', 'balanced', 'precision'].map((p) => `<button type="button" data-v="${p}" aria-pressed="${s.preset === p}"><b>${esc(t('preset_' + p))}</b><small>${esc(t('presetHelp_' + p))}</small></button>`).join('')}
      </div>
      ${s.preset === 'custom' ? `<p class="muted pen-custom">${esc(t('presetCustom'))}</p>` : ''}
      ${row('inputSetting', 'inputHelp', seg('finger', this.getFinger(), [['auto', t('auto')], ['finger', t('inputFinger')], ['stylus', t('inputStylus')]]))}
      ${row('penPalm', 'penPalmHelp', seg('palm', s.palm, [['low', t('levelLow')], ['normal', t('levelNormal')], ['high', t('levelHigh')]]))}
      ${row('penPressure', 'penPressureHelp', range('penPressure', 0, 100, 5, Math.round(s.pressure * 100), Math.round(s.pressure * 100) + '%'))}
      ${row('penSmoothing', 'penSmoothingHelp', range('penSmoothing', 0, 50, 2, Math.round(s.smoothing * 100), Math.round(s.smoothing * 100) + '%'))}
      ${row('penWidth', '', range('penWidth', 15, 90, 1, Math.round(s.width * 10000), ''))}
      ${row('penColor', '', `<div class="pen-colors" data-seg="color">${COLORS.map((c) => `<button type="button" data-v="${c}" aria-pressed="${s.color === c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>`)}
      ${row('penDelay', 'penDelayHelp', range('penDelay', 300, 1500, 50, s.delay, (s.delay / 1000).toFixed(2) + ' s'))}
      ${row('penHand', 'penHandHelp', seg('hand', s.hand, [['right', t('handRight')], ['left', t('handLeft')]]))}
      ${row('penFloat', 'penFloatHelp', sw('sw-float', s.float))}
      <details class="pen-adv"><summary>${esc(t('penAdvanced'))}</summary>
        ${row('penTilt', 'penTiltHelp', sw('sw-tilt', s.tilt))}
        ${row('penBarrel', 'penBarrelHelp', sw('sw-barrel', s.barrelErase))}
        ${row('penPrediction', 'penPredictionHelp', sw('sw-prediction', s.prediction))}
        ${row('penLowLatency', 'penLowLatencyHelp', sw('sw-low', s.lowLatency))}
        <button type="button" class="btn-secondary" id="pen-reset">${esc(t('penReset'))}</button>
      </details>
      <div class="set-group pen-caps"><h3>${esc(t('penCaps'))}</h3><p class="muted">${esc(t('penCapsHelp'))}</p><ul id="pen-caps"></ul></div>
      <div class="set-group pen-practice">
        <h3>${esc(t('practice'))}</h3>
        <p class="muted">${esc(t('practiceHelp'))}</p>
        <div class="seg" data-seg="ptab"><button type="button" data-v="write" aria-pressed="${this._ptab !== 'ai'}">${esc(t('practiceWrite'))}</button><button type="button" data-v="ai" aria-pressed="${this._ptab === 'ai'}">${esc(t('practiceAi'))}</button>
          <button type="button" id="practice-clear">${esc(t('practiceClear'))}</button></div>
        <div class="practice-page" id="practice-page">
          <div class="practice-text" id="practice-text"><p>${esc(t('practiceP1'))}</p><p>${esc(t('practiceP2'))}</p><p>${esc(t('practiceP3'))}</p></div>
          <canvas id="practice-canvas"></canvas>
        </div>
        <p class="practice-out" id="practice-out" role="status" aria-live="polite">${esc(t('practiceIdle'))}</p>
      </div>`;
    this._drawWidthSample();
    this._renderCaps();
    this._practiceOn();
  }
  _drawWidthSample() { const o = $('penWidth-out'); if (o) o.innerHTML = `<i style="display:inline-block;border-radius:50%;background:${this.s.color};width:${clamp(this.s.width * 2600, 4, 24)}px;height:${clamp(this.s.width * 2600, 4, 24)}px"></i>`; }
  _renderCaps() {
    const ul = $('pen-caps');
    if (!ul) return;
    const c = this.input.caps, pc = this._pcaps || {};
    const yes = (v) => (v ? '✓' : '—');
    const any = (k) => c[k] || pc[k];
    ul.innerHTML = [['capPen', any('pen')], ['capPressure', any('pressure')], ['capTilt', any('tilt')], ['capHover', any('hover')], ['capEraser', any('eraserEnd')], ['capBarrel', any('barrelButton')], ['capCoalesced', c.coalesced], ['capPredicted', c.predicted]]
      .map(([k, v]) => `<li class="${v ? 'yes' : ''}"><b>${yes(v)}</b> ${esc(t(k))}</li>`).join('');
  }
  _onSheetClick(e) {
    const s = this.s;
    const segBtn = e.target.closest('[data-seg] button[data-v]');
    if (segBtn) {
      const key = segBtn.closest('[data-seg]').dataset.seg, v = segBtn.dataset.v;
      if (key === 'preset') { this.setPreset(v); return; }
      if (key === 'finger') { this.setFinger(v); this._renderSheet(); return; }
      if (key === 'ptab') { this._ptab = v; this._practiceClear(); this._renderSheet(); return; }
      if (key === 'palm') { s.palm = v; s.preset = 'custom'; }
      if (key === 'hand') { s.hand = v; s.floatPos = null; }
      if (key === 'color') { s.color = v; this.input.noteStyle = { ...this.input.noteStyle, color: v, highlighter: false, eraser: false }; this.updatePalette(); }
      this.apply(); this.save(); this.sync(); this._renderSheet();
      return;
    }
    const swb = e.target.closest('.pen-switch');
    if (swb) {
      const map = { 'sw-float': 'float', 'sw-tilt': 'tilt', 'sw-barrel': 'barrelErase', 'sw-prediction': 'prediction', 'sw-low': 'lowLatency' };
      const k = map[swb.id];
      s[k] = !s[k];
      swb.setAttribute('aria-checked', String(s[k]));
      this.apply(); this.save(); this.sync();
      return;
    }
    if (e.target.closest('#pen-reset')) { const keep = { favs: s.favs }; this.s = { ...DEFAULTS, ...keep }; this.input.noteStyle = { ...this.input.noteStyle, color: this.s.color, width: this.s.width, pen: this.s.penType, highlighter: false, eraser: false }; this.apply(); this.save(); this.updatePalette(); this.sync(); this._renderSheet(); return; }
    if (e.target.closest('#practice-clear')) this._practiceClear();
  }
  _onSheetInput(e) {
    const s = this.s, el = e.target;
    if (el.type !== 'range') return;
    const v = +el.value;
    if (el.id === 'penPressure') { s.pressure = v / 100; $('penPressure-out').textContent = v + '%'; s.preset = 'custom'; }
    else if (el.id === 'penSmoothing') { s.smoothing = v / 100; $('penSmoothing-out').textContent = v + '%'; s.preset = 'custom'; }
    else if (el.id === 'penDelay') { s.delay = v; $('penDelay-out').textContent = (v / 1000).toFixed(2) + ' s'; s.preset = 'custom'; }
    else if (el.id === 'penWidth') { s.width = v / 10000; this.input.noteStyle = { ...this.input.noteStyle, width: s.width, highlighter: false, eraser: false }; this._drawWidthSample(); this.updatePalette(); }
    $('pen-body').querySelectorAll('.pen-presets button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === s.preset)));
    this.apply(); this.save();
  }

  // ------------------------------------------------------------ practice area (no document, no AI, nothing saved)
  _practiceOn() {
    const cv = $('practice-canvas'), pg = $('practice-page');
    if (!cv) return;
    const P = this._p = { cv, pg, strokes: [], pending: [], cur: null, sel: null, lastPen: -1e9, penSeen: false, timer: 0 };
    this._pcaps = this._pcaps || {};
    const size = () => { const r = pg.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 3); cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); this._practiceDraw(); };
    size();
    this._presize = size; window.addEventListener('resize', size);
    const pt = (e) => { const r = cv.getBoundingClientRect(); return { r, x: e.clientX, y: e.clientY }; };
    const style = () => ({ ...this.input.noteStyle, eraser: false });
    cv.addEventListener('pointerdown', (e) => {
      const now = performance.now();
      if (e.pointerType === 'pen') { P.penSeen = true; P.lastPen = now; this._noteCaps(e); if (P.cur && P.cur.touch) P.cur = null; }
      if (P.cur) return;
      if (e.pointerType === 'touch') {
        const k = classifyTouch({ width: e.width, height: e.height }, { setting: this.getFinger(), sincePen: P.penSeen ? now - P.lastPen : Infinity, penDown: false, level: PALM_LEVELS[this.s.palm], drawMode: true, otherTouches: 0 });
        if (k !== 'draw') { this._practiceSay(t(k === 'palm' ? 'practicePalm' : 'practiceNav')); return; }
      }
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      const ai = this._ptab === 'ai', st = style();
      const shaped = !ai && !st.highlighter && (st.pen === 'pen' || st.pen === 'fountain');
      P.cur = { id: e.pointerId, touch: e.pointerType === 'touch', ai, style: st, pts: [], rect: cv.getBoundingClientRect(), shaper: new StrokeShaper({ type: shaped ? st.pen : 'plain', pointerType: e.pointerType, pressure: this.s.pressure, smoothing: ai ? 0 : this.s.smoothing, tilt: this.s.tilt }) };
      if (ai) { clearTimeout(P.timer); P.sel = null; }
      this._practiceAdd(e);
    });
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'pen') { P.lastPen = performance.now(); P.penSeen = true; this._noteCaps(e, !P.cur && e.buttons === 0); }
      if (!P.cur || e.pointerId !== P.cur.id) return;
      e.preventDefault();
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      if (evs && evs.length) for (const ce of evs) this._practiceAdd(ce); else this._practiceAdd(e);
      this._practiceDraw();
    });
    const up = (e) => {
      if (!P.cur || e.pointerId !== P.cur.id) return;
      const c = P.cur; P.cur = null;
      if (e.pointerType === 'pen') P.lastPen = performance.now();
      if (c.ai) { P.pending.push(c); clearTimeout(P.timer); P.timer = setTimeout(() => this._practiceRecognise(), this.s.delay); }
      else { P.strokes.push(c); this._practiceSay(t('practiceWrote', { n: P.strokes.length })); }
      this._practiceDraw();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    cv.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    void pt;
  }
  _practiceOff() { if (this._presize) window.removeEventListener('resize', this._presize); this._presize = null; if (this._p) clearTimeout(this._p.timer); this._p = null; }
  _noteCaps(e, hover) {
    const c = this._pcaps; c.pen = true;
    if (hover) c.hover = true;
    if (e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1) c.pressure = true;
    if (e.tiltX || e.tiltY || (typeof e.altitudeAngle === 'number' && e.altitudeAngle > 0 && e.altitudeAngle < 1.55)) c.tilt = true;
    if (e.buttons & 32 || e.button === 5) c.eraserEnd = true;
    if (e.buttons & 2 || e.button === 2) c.barrelButton = true;
  }
  _practiceAdd(e) {
    const c = this._p.cur, r = c.rect;
    const p = c.shaper.add({ x: e.clientX, y: e.clientY, pressure: e.pressure, tiltX: e.tiltX, tiltY: e.tiltY, altitudeAngle: e.altitudeAngle, t: e.timeStamp });
    if (!p) return;
    const q = { nx: (p.x - r.left) / r.width, ny: (p.y - r.top) / r.height };
    if (p.w !== undefined) q.w = p.w;
    c.pts.push(q);
  }
  _practiceSay(msg) { const o = $('practice-out'); if (o) o.textContent = msg; }
  _practiceClear() { const P = this._p; if (!P) return; P.strokes = []; P.pending = []; P.sel = null; P.cur = null; clearTimeout(P.timer); this._practiceDraw(); this._practiceSay(t('practiceIdle')); }
  _practiceDraw() {
    const P = this._p;
    if (!P) return;
    const ctx = P.cv.getContext('2d'), W = P.cv.width, H = P.cv.height;
    ctx.clearRect(0, 0, W, H);
    if (P.sel) { ctx.fillStyle = 'rgba(255, 199, 44, 0.4)'; for (const r of P.sel) ctx.fillRect(r.x0 * W, r.y0 * H, (r.x1 - r.x0) * W, (r.y1 - r.y0) * H); }
    // the practice page is narrower than a document page: scale the pen so it looks like it will on a page
    const k = 0.55;
    const one = (c) => {
      if (!c.pts.length) return;
      if (c.ai) { ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(30, 58, 110, 0.85)'; ctx.lineWidth = Math.max(2, W / 260); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); tracePath(ctx, c.pts, W, H); ctx.stroke(); return; }
      const base = applyNoteStyle(ctx, { ...c.style, width: c.style.width / k }, W);
      if (c.style.highlighter || c.pts[0].w === undefined) { ctx.beginPath(); tracePath(ctx, c.pts, W, H); ctx.stroke(); } else drawPieces(ctx, c.pts, base, W, H, 0, c.pts.length - 2);
      ctx.globalAlpha = 1;
    };
    for (const c of P.strokes) one(c);
    for (const c of P.pending) one(c);
    if (P.cur) one(P.cur);
  }
  /** Run the real gesture recogniser on the practice text and show what WOULD be selected. Nothing is sent anywhere. */
  _practiceRecognise() {
    const P = this._p;
    if (!P || !P.pending.length) return;
    const r = P.pg.getBoundingClientRect();
    const W = 595, H = 595 * r.height / r.width;                   // treat the practice page like a document page (PDF points)
    const model = buildDomTextModel($('practice-text'), P.pg, W, H);
    const group = classifyGroup(P.pending.map((c) => c.pts.map((q) => ({ x: q.nx * W, y: q.ny * H }))));
    const t0 = performance.now();
    P.pending = [];
    if (group.gesture === 'none') { P.sel = null; this._practiceDraw(); this._practiceSay(t('practiceNone')); return; }
    const sel = selectFromGesture(model, group, W, H);
    const ms = performance.now() - t0;
    P.sel = sel.rects.map((q) => ({ x0: q.x0 / W, y0: q.y0 / H, x1: q.x1 / W, y1: q.y1 / H }));
    this._lastPractice = { gesture: group.gesture, lines: sel.lines.length, confidence: sel.confidence, text: sel.text, ms };
    this._practiceDraw();
    const ask = sel.confidence < this.confirmBelow();
    this._practiceSay(sel.text
      ? `${t('gesture_' + group.gesture)} · ${t('practiceLines', { n: sel.lines.length })} · ${t(ask ? 'practiceWouldAsk' : 'practiceWouldSend')} — «${sel.text.slice(0, 60)}${sel.text.length > 60 ? '…' : ''}»`
      : `${t('gesture_' + group.gesture)} · ${t('practiceNoText')}`);
  }
}
