// Answer cards in the side panel. Markdown is rendered from escaped text
// (never innerHTML of raw model output), so answers cannot inject markup.

import { t, num } from './i18n.js';

function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>');
}

/** Minimal, safe Markdown: ### headings, bullets, numbered lists, bold, paragraphs. */
export function renderMarkdown(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  let html = '';
  let list = null;
  let table = null;      // v1.6: | a | b | tables (used by comparisons)
  const closeTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    html += '<div class="md-table"><table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
      rows.map((r) => '<tr>' + head.map((_, i) => `<td>${inline(r[i] || '')}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
    table = null;
  };
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } closeTable(); };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { closeList(); continue; }
    let m;
    if (/^\s*\|/.test(line)) {
      if (list) { html += `</${list}>`; list = null; }
      const cells = line.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c) || c === '')) { if (!table) table = [cells.map(() => '')]; continue; }   // separator row
      (table = table || []).push(cells.slice(0, 6));
      continue;
    }
    closeTable();
    if ((m = line.match(/^\s*#{1,6}\s+(.*)$/))) { closeList(); html += `<h3>${inline(m[1])}</h3>`; continue; }
    if ((m = line.match(/^\s*[-•*]\s+(.*)$/))) {
      if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; }
      html += `<li>${inline(m[1])}</li>`; continue;
    }
    if ((m = line.match(/^\s*([0-9០-៩]+)[.)]\s+(.*)$/))) {
      if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; }
      html += `<li>${inline(m[2])}</li>`; continue;
    }
    closeList();
    const trimmed = line.trim();
    if (/^\*\*\s*(ចំណាំ|Note)/.test(trimmed)) html += `<p class="note">${inline(trimmed)}</p>`;
    else if (/^\*\*\s*(ប្រភព|Source)/.test(trimmed)) html += `<p class="src">${inline(trimmed)}</p>`;
    else html += `<p>${inline(trimmed)}</p>`;
  }
  closeList();
  return html;
}

function svg(id) { return `<svg><use href="#${id}"/></svg>`; }

export class Panel {
  constructor(root, hintEl, handlers) {
    this.root = root;
    this.hint = hintEl;
    this.h = handlers; // {onMore(card), onRetry(card), onCancel(card), onShow(card), onRemove(card)}
    this.cards = new Map();
  }

  clear() {
    for (const c of this.cards.values()) c.el.remove();
    this.cards.clear();
    this.hint.hidden = false;
  }

  /** Create a new card at the top; older cards collapse. */
  add(sel) {
    this.hint.hidden = true;
    for (const c of this.cards.values()) { c.el.classList.remove('current'); c.el.classList.add('collapsed'); }
    const el = document.createElement('article');
    el.className = 'card current' + (sel.kind === 'compare' ? ' card-compare' : '');
    el.dataset.id = sel.id;
    const cmp = sel.kind === 'compare';
    const label = sel.kind === 'overview'
      ? [`<b>${esc(t('docOverview'))}</b>`]
      : [`<b>${esc(t('page'))} ${num(sel.page + 1)}</b>`];
    if (cmp) { label.length = 0; label.push(`<b>${esc(t('cmpTitle'))}</b>`); }
    if (sel.heading && !cmp) label.push(esc(sel.heading.slice(0, 50)));
    if (sel.kind !== 'overview' && !cmp) label.push(esc(t('gesture_' + sel.gesture)));
    const side = (k) => {
      const p = sel[k] || {};
      return `<div class="cmp-src cmp-${k}"><button type="button" class="cmp-jump" data-a="show-${k}" aria-label="${esc(t('cmpGoTo', { x: k.toUpperCase() }))}"><span class="cmp-letter">${k.toUpperCase()}</span><span class="cmp-where">${esc(p.where || '')}</span></button><p class="card-quote cmp-quote"></p></div>`;
    };
    el.innerHTML = `
      <div class="card-head">
        <div class="card-title">${label.join(' · ')}</div>
        ${sel.kind === 'overview' || cmp ? '' : `<button class="card-btn" data-a="show" type="button" aria-label="${esc(t('showOnPage'))}">${svg('i-target')}</button>`}
        <button class="card-btn" data-a="remove" type="button" aria-label="${esc(t('remove'))}">${svg('i-close')}</button>
      </div>
      ${cmp ? side('a') + side('b') : '<p class="card-quote"></p>'}
      <div class="card-state"><span class="spinner"></span><span class="st-text">${esc(t('thinking'))}</span></div>
      <div class="card-body" hidden></div>
      <div class="card-foot" hidden>
        <button class="more-btn" data-a="more" type="button">${esc(t('explainMore'))}</button>
        <button class="more-btn note-btn" data-a="note" type="button">${svg('i-notes')} ${esc(t('toNotes'))}</button>
        ${cmp ? `<button class="more-btn copy-btn" data-a="copy" type="button">${esc(t('cmpCopy'))}</button>` : ''}
        ${sel.kind === 'overview' ? '' : `<button class="more-btn ask-btn" data-a="ask" type="button">${svg('i-chat')} ${esc(t('chatAskAbout'))}</button>`}
        <span class="card-meta"></span>
      </div>`;
    if (cmp) for (const k of ['a', 'b']) el.querySelector(`.cmp-${k} .cmp-quote`).textContent = (sel[k] && sel[k].text) ? sel[k].text : t('selectedImage');
    else el.querySelector('.card-quote').textContent = sel.text ? sel.text : t('selectedImage');
    const card = {
      id: sel.id, sel, el,
      body: el.querySelector('.card-body'),
      state: el.querySelector('.card-state'),
      foot: el.querySelector('.card-foot'),
      meta: el.querySelector('.card-meta'),
      more: el.querySelector('.more-btn'),
      brief: '', detail: '', status: 'loading', detailEl: null,
    };
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-a]');
      if (!btn) {
        if (e.target.closest('.card-quote')) e.target.closest('.card-quote').classList.toggle('open');
        else if (e.target.closest('.card-head') && el.classList.contains('collapsed')) this.focus(card.id);
        return;
      }
      const a = btn.dataset.a;
      if (a === 'more') this.h.onMore(card);
      else if (a === 'retry') this.h.onRetry(card);
      else if (a === 'cancel') this.h.onCancel(card);
      else if (a === 'show') this.h.onShow(card);
      else if ((a === 'show-a' || a === 'show-b') && this.h.onShowSide) this.h.onShowSide(card, a.slice(-1));
      else if (a === 'copy' && this.h.onCopy) this.h.onCopy(card);
      else if (a === 'ask' && this.h.onAsk) this.h.onAsk(card);
      else if (a === 'remove') this.h.onRemove(card);
      else if (a === 'note' && this.h.onNote) this.h.onNote(card);
    });
    this.root.insertBefore(el, this.root.firstChild === this.hint ? this.hint.nextSibling : this.root.firstChild);
    this.root.scrollTop = 0;
    this.cards.set(card.id, card);
    return card;
  }

  /** Rebuild a finished card from saved text (no AI call). */
  restore(card, brief, detail) {
    card.brief = brief || '';
    card.detail = detail || '';
    card.state.hidden = true;
    card.body.hidden = false;
    card.body.innerHTML = renderMarkdown(card.brief);
    if (card.detail) {
      card.detailEl = document.createElement('div');
      card.detailEl.className = 'card-detail';
      card.detailEl.innerHTML = renderMarkdown(card.detail);
      card.body.appendChild(card.detailEl);
    }
    this.finish(card, card.detail || card.sel.kind === 'overview' ? 'detail' : 'brief', null);
  }

  focus(id) {
    for (const c of this.cards.values()) {
      const on = c.id === id;
      c.el.classList.toggle('current', on);
      c.el.classList.toggle('collapsed', !on);
    }
    const c = this.cards.get(id);
    if (c) c.el.scrollIntoView({ block: 'nearest' });
  }

  remove(id) {
    const c = this.cards.get(id);
    if (!c) return;
    c.el.remove();
    this.cards.delete(id);
    if (!this.cards.size) this.hint.hidden = false;
    else {
      const firstEl = this.root.querySelector('.card');
      const next = [...this.cards.values()].find((x) => x.el === firstEl);
      if (next) this.focus(next.id);
    }
  }

  setLoading(card, textKey = 'thinking', cancellable = true) {
    card.status = 'loading';
    card.state.hidden = false;
    card.state.classList.remove('card-error');
    card.state.innerHTML = `<span class="spinner"></span><span class="st-text">${esc(t(textKey))}</span>` +
      (cancellable ? `<button class="card-btn" data-a="cancel" type="button" aria-label="${esc(t('cancel'))}">${svg('i-close')}</button>` : '');
  }

  appendText(card, part, text) {
    card.state.hidden = true;
    if (part === 'brief') {
      card.brief += text;
      card.body.hidden = false;
      card.body.innerHTML = renderMarkdown(card.brief);
      card.body.lastElementChild && card.body.lastElementChild.classList.add('cursor');
    } else {
      card.detail += text;
      if (!card.detailEl) {
        card.detailEl = document.createElement('div');
        card.detailEl.className = 'card-detail';
        card.body.appendChild(card.detailEl);
      }
      card.detailEl.innerHTML = renderMarkdown(card.detail);
      card.detailEl.lastElementChild && card.detailEl.lastElementChild.classList.add('cursor');
    }
    card.status = 'streaming';
  }

  finish(card, part, meta) {
    card.status = 'done';
    card.state.hidden = true;
    card.body.querySelectorAll('.cursor').forEach((n) => n.classList.remove('cursor'));
    card.foot.hidden = false;
    card.more.hidden = part === 'detail' || !!card.detail;
    card.more.disabled = false;
    if (meta && meta.ms) card.meta.textContent = (meta.ms / 1000).toFixed(1) + 's';
  }

  fail(card, part, code) {
    card.status = 'error';
    card.body.querySelectorAll('.cursor').forEach((n) => n.classList.remove('cursor'));
    card.state.hidden = false;
    card.state.classList.add('card-error');
    const key = code === 'cancelled' ? 'cancelled' : 'err_' + code;
    let msg = t(key);
    if (msg === key) msg = t('err_api_error');
    card.state.innerHTML = `<span>${esc(msg)}</span>` + (code === 'cancelled' || /^(api_auth|api_billing|api_model|budget_|rate_day|api_not_configured|refusal)/.test(code) ? '' :
      `<button class="more-btn" data-a="retry" type="button">${svg('i-retry')} ${esc(t('retry'))}</button>`);
    card.retryPart = part;
    if (part === 'detail') { card.foot.hidden = false; card.more.hidden = true; }
  }
}
