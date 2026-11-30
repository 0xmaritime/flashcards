/* QA Interview Notes.
   articles.json holds every article. The page has four views, chosen by the address after the #:
     #/                 the topic index
     #/t/<topic id>     the articles of one topic
     #/s?q=<words>      search results: every article that mentions all the words
     #/a/<article id>   one article (with ?q=<words> the words are highlighted in it)
   Nothing is stored or sent anywhere. */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const main = $('main'), side = $('side'), input = $('q'), clearBtn = $('clear');
const SITE = 'QA Interview Notes';
const SUGGEST = ['status codes', 'REST', 'estimation', 'DevTools', 'cookies', 'SQL injection', 'regression', 'JOIN'];

let ARTICLES = [], BY_ID = new Map(), TOPICS = [], INDEX = [];
let route = { view: 'home' };
let found = null;            // result of the search on screen
let showAll = false;         // results list expanded past the first page
let fromSearch = false;      // the article on screen was opened from a results list
let marks = [], markAt = -1; // highlighted words in the open article
const scrollMem = new Map(); // address -> scroll position, for Back

/* ---------- addresses ---------- */
const topicOf = tid => TOPICS.find(t => t.tid === tid);
function parse(hash) {
  const [path, qs = ''] = hash.replace(/^#\/?/, '').split('?');
  const seg = path.split('/').filter(Boolean), p = new URLSearchParams(qs);
  if (seg[0] === 'a' && BY_ID.has(seg[1])) return { view: 'article', id: seg[1], q: p.get('q') || '' };
  if (seg[0] === 't' && (seg[1] === 'priority' || topicOf(seg[1]))) return { view: 'topic', tid: seg[1] };
  if (seg[0] === 's' && (p.get('q') || '').trim()) return { view: 'search', q: p.get('q'), tf: p.get('t') || '' };
  return { view: 'home' };
}
function hrefOf(r) {
  if (r.view === 'article') return '#/a/' + r.id + (r.q && r.q.trim() ? '?q=' + encodeURIComponent(r.q) : '');
  if (r.view === 'topic') return '#/t/' + r.tid;
  if (r.view === 'search') return '#/s?q=' + encodeURIComponent(r.q) + (r.tf ? '&t=' + encodeURIComponent(r.tf) : '');
  return '#/';
}
function go(r, { replace = false, keepInput = false } = {}) {
  const h = hrefOf(r);
  if (replace) history.replaceState(null, '', h); else history.pushState(null, '', h);
  render({ keepInput });
}

/* ---------- search ---------- */
// Each article is cut into passages (paragraphs, list items, table rows, code blocks) so a result can show the exact place.
function buildIndex() {
  const doc = document.implementation.createHTMLDocument('');
  const BLOCK = 'p,li,tr,pre';
  const clean = s => s.replace(/\s+/g, ' ').trim();
  INDEX = ARTICLES.map(a => {
    const passages = [];
    const add = html => {
      const box = doc.createElement('div'); box.innerHTML = html;
      box.querySelectorAll(BLOCK).forEach(el => {
        let text;
        if (el.tagName === 'TR') text = el.querySelector('td') ? [...el.children].map(c => clean(c.textContent)).filter(Boolean).join(' · ') : '';   // header rows make poor snippets
        else if (el.querySelector(BLOCK)) text = clean([...el.childNodes].filter(n => n.nodeType === 3 || !n.matches || !n.matches('ul,ol,p,pre,div')).map(n => n.textContent).join(' '));
        else text = clean(el.textContent);
        if (text) passages.push(text);
      });
    };
    if (a.plain) add(a.plain);
    passages.push(a.a);
    add(a.d);
    return { a, passages, all: a.q + '\n' + passages.join('\n') };
  });
}
// Words are split on spaces; "quoted words" stay together and must appear exactly.
// A plain word matches from the start of a word and ignores a plural ending: code finds code, codes and coded; rest finds REST and RESTful.
function termsOf(q) {
  const out = [];
  q.replace(/"([^"]+)"|(\S+)/g, (m, phrase, word) => {
    const text = (phrase || word).replace(/"/g, '').trim().toLowerCase();
    if (text.length > 1 && !out.some(t => t.text === text)) out.push({ text, exact: phrase != null });
  });
  return out.slice(0, 8);
}
const stem = w => w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) : w.length > 4 && /(ss|x|z|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
const quote = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rx = t => '(?<![\\p{L}\\p{N}])' + (t.exact ? quote(t.text).replace(/\s+/g, '\\s+') : quote(stem(t.text)) + '[\\p{L}\\p{N}]*');
const count = (s, re) => { re.lastIndex = 0; let n = 0, m; while ((m = re.exec(s))) { if (!m[0]) re.lastIndex++; else n++; } return n; };
function search(q) {
  const terms = termsOf(q);
  if (!terms.length) return null;
  const each = terms.map(t => new RegExp(rx(t), 'iu'));
  const any = new RegExp(terms.map(rx).join('|'), 'giu');
  const results = []; let mentions = 0;
  for (const e of INDEX) {
    if (!each.every(r => r.test(e.all))) continue;          // the article must mention every word
    const inTitle = count(e.a.q, any); let n = inTitle; const hits = [];
    e.passages.forEach((p, i) => { const c = count(p, any); if (c) { n += c; hits.push({ i, c, kinds: each.filter(r => r.test(p)).length }); } });
    mentions += n;
    results.push({ e, n, hits, score: inTitle * 20 + n });
  }
  results.sort((x, y) => y.score - x.score || x.e.a.n - y.e.a.n);
  return { terms, any, results, mentions };
}
function hl(text, re) {
  let out = '', last = 0, m; re.lastIndex = 0;
  while ((m = re.exec(text))) { if (!m[0]) { re.lastIndex++; continue; } out += esc(text.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>'; last = m.index + m[0].length; }
  return out + esc(text.slice(last));
}
function snippet(text, re) {
  if (text.length <= 230) return hl(text, re);
  re.lastIndex = 0; const m = re.exec(text); const at = m ? m.index : 0;
  let from = Math.max(0, at - 80), to = Math.min(text.length, at + 150);
  if (from > 0) { const sp = text.indexOf(' ', from); if (sp > -1 && sp < at) from = sp + 1; }
  if (to < text.length) { const sp = text.lastIndexOf(' ', to); if (sp > at) to = sp; }
  return (from > 0 ? '… ' : '') + hl(text.slice(from, to), re) + (to < text.length ? ' …' : '');
}

/* ---------- views ---------- */
const rowsOf = list => '<div class="rows">' + list.map(a => `<a class="row" href="${hrefOf({ view: 'article', id: a.id })}"><span>${esc(a.q)}</span></a>`).join('') + '</div>';

function viewHome() {
  const secs = [...new Set(TOPICS.map(t => t.s))];
  const pri = ARTICLES.filter(a => a.pri).length;
  return `<div class="intro"><h1>What do you need to look up?</h1>
    <p>${ARTICLES.length} short articles on QA interview topics. Type a word in the search box to see every place it is mentioned, or pick a topic below. Shorter words find more: <i>estimat</i> finds estimate, estimation and estimating.</p>
    <div class="chips">${SUGGEST.map(s => `<a class="chip" href="${hrefOf({ view: 'search', q: s })}">${esc(s)}</a>`).join('')}</div></div>
    <section class="sec"><h2>Start here</h2><div class="rows"><a class="row" href="#/t/priority"><span>Priority articles</span><span class="n">${pri}</span></a></div></section>` +
    secs.map(s => `<section class="sec"><h2>${esc(s)}</h2><div class="rows">${TOPICS.filter(t => t.s === s).map(t => `<a class="row" href="#/t/${t.tid}"><span>${esc(t.t)}</span><span class="n">${t.items.length}</span></a>`).join('')}</div></section>`).join('');
}
function viewTopic(tid) {
  if (tid === 'priority') {
    const groups = TOPICS.map(t => ({ t, items: t.items.filter(a => a.pri) })).filter(g => g.items.length);
    return `<a class="back" href="#/">← All topics</a><div class="page-h"><h1>Priority articles</h1><p class="note">${groups.reduce((n, g) => n + g.items.length, 0)} articles on the topics worth knowing best.</p></div>` +
      groups.map(g => `<section class="sec"><h2>${esc(g.t.t)}</h2>${rowsOf(g.items)}</section>`).join('');
  }
  const t = topicOf(tid);
  return `<a class="back" href="#/">← All topics</a><div class="page-h"><span class="eyebrow">${esc(t.s)}</span><h1>${esc(t.t)}</h1><p class="note">${t.items.length} articles</p></div>${rowsOf(t.items)}`;
}
function viewSearch(r) {
  found = search(r.q);
  if (!found) return `<div class="empty"><h2>Type at least two letters.</h2><p>The search looks for every word you type, in every article.</p></div>`;
  const all = found.results;
  if (!all.length) return `<div class="empty"><h2>Nothing mentions ${esc(found.terms.map(t => '"' + t.text + '"').join(' and '))}.</h2><p>Try one word, a shorter word, or a different spelling. Every word you type must appear in the article.</p></div>`;
  const byTopic = new Map(); all.forEach(x => byTopic.set(x.e.a.tid, (byTopic.get(x.e.a.tid) || 0) + 1));
  const tf = byTopic.has(r.tf) ? r.tf : '';
  const list = tf ? all.filter(x => x.e.a.tid === tf) : all;
  const shown = showAll ? list : list.slice(0, 40);
  const chip = (id, label, n) => `<button class="chip" data-tf="${id}" aria-pressed="${tf === id}">${esc(label)} <small>${n}</small></button>`;
  const filters = byTopic.size > 1 ? `<div class="filters" role="group" aria-label="Filter by topic">${chip('', 'All', all.length)}${TOPICS.filter(t => byTopic.has(t.tid)).map(t => chip(t.tid, t.t, byTopic.get(t.tid))).join('')}</div>` : '';
  return `<p class="sum" aria-live="polite"><b>${found.mentions}</b> ${found.mentions === 1 ? 'mention' : 'mentions'} in <b>${all.length}</b> ${all.length === 1 ? 'article' : 'articles'}</p>${filters}
    <div class="hits">${shown.map(x => {
      const a = x.e.a, best = [...x.hits].sort((p, q) => q.kinds - p.kinds || p.i - q.i).slice(0, 3).sort((p, q) => p.i - q.i);
      const rest = x.hits.length - best.length;
      return `<a class="hit" href="${hrefOf({ view: 'article', id: a.id, q: r.q })}" data-hit>
        <span class="eyebrow">${esc(a.s)} · ${esc(a.t)}</span><span class="hit-t">${hl(a.q, found.any)}</span>
        ${best.length ? `<ul class="snips">${best.map(h => `<li>${snippet(x.e.passages[h.i], found.any)}</li>`).join('')}</ul>` : ''}
        ${rest > 0 ? `<span class="more">+${rest} more ${rest === 1 ? 'place' : 'places'} in this article</span>` : ''}</a>`;
    }).join('')}</div>
    ${list.length > shown.length ? `<button class="btn" data-act="all">Show all ${list.length} articles</button>` : ''}`;
}
function viewArticle(r) {
  const a = BY_ID.get(r.id), i = ARTICLES.indexOf(a), prev = ARTICLES[i - 1], next = ARTICLES[i + 1];
  const q = (r.q || '').trim();
  const back = q ? `<a class="back" href="${hrefOf({ view: 'search', q: r.q })}" data-back>← Results for "${esc(q)}"</a>` : `<a class="back" href="#/t/${a.tid}">← ${esc(a.t)}</a>`;
  const link = (x, cls, label) => x ? `<a class="${cls}" href="${hrefOf({ view: 'article', id: x.id })}"><span class="eyebrow">${label}</span><span>${esc(x.q)}</span></a>` : '';
  return `${back}
    <article class="doc" id="doc">
      <div class="doc-h"><a class="eyebrow" href="#/t/${a.tid}">${esc(a.s)} · ${esc(a.t)}</a><h1>${esc(a.q)}</h1></div>
      <div class="matchbar" id="matchbar" hidden><span id="mcount"></span><button data-act="mprev" aria-label="Previous match">↑</button><button data-act="mnext" aria-label="Next match">↓</button></div>
      ${a.plain ? `<section class="part plain"><h2>In plain words</h2><div class="body">${a.plain}</div></section>` : ''}
      <section class="part"><h2>Short answer</h2><p class="lead">${esc(a.a)}</p></section>
      <section class="part"><h2>More detail</h2><div class="body">${a.d}</div></section>
    </article>
    <nav class="pager" aria-label="Neighbouring articles">${link(prev, 'prev', '← Previous')}${link(next, 'next', 'Next →')}</nav>`;
}

/* ---------- highlighting inside an open article ---------- */
function markArticle(q) {
  marks = []; markAt = -1;
  const terms = termsOf(q || ''); if (!terms.length) return;
  const re = new RegExp(terms.map(rx).join('|'), 'giu'), root = $('doc');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('.matchbar,.eyebrow')) nodes.push(walker.currentNode);
  nodes.forEach(node => {
    const text = node.nodeValue; let last = 0, frag = null, m; re.lastIndex = 0;
    while ((m = re.exec(text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      frag = frag || document.createDocumentFragment();
      frag.append(text.slice(last, m.index));
      const mk = document.createElement('mark'); mk.textContent = m[0]; frag.append(mk); marks.push(mk);
      last = m.index + m[0].length;
    }
    if (frag) { frag.append(text.slice(last)); node.parentNode.replaceChild(frag, node); }
  });
  if (marks.length) { $('matchbar').hidden = false; $('mcount').textContent = marks.length + (marks.length === 1 ? ' match' : ' matches'); }
}
function jump(step, smooth = true) {
  if (!marks.length) return;
  if (markAt >= 0) marks[markAt].classList.remove('current');
  markAt = (markAt + step + marks.length) % marks.length;
  const mk = marks[markAt]; mk.classList.add('current');
  $('mcount').textContent = (markAt + 1) + ' of ' + marks.length;
  mk.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
}

/* ---------- drawing ---------- */
function render({ keepInput = false, restore = false } = {}) {
  route = parse(location.hash);
  if (route.view !== 'search') { found = null; showAll = false; }
  const q = route.view === 'search' || route.view === 'article' ? (route.q || '') : '';
  if (!keepInput) input.value = q;
  clearBtn.hidden = !input.value;

  if (route.view === 'article') main.innerHTML = viewArticle(route);
  else if (route.view === 'topic') main.innerHTML = viewTopic(route.tid);
  else if (route.view === 'search') main.innerHTML = viewSearch(route);
  else main.innerHTML = viewHome();

  const a = route.view === 'article' ? BY_ID.get(route.id) : null;
  document.title = a ? a.q + ' · ' + SITE : route.view === 'topic' ? (route.tid === 'priority' ? 'Priority articles' : topicOf(route.tid).t) + ' · ' + SITE : route.view === 'search' ? route.q.trim() + ' · ' + SITE : SITE;
  const curTid = a ? a.tid : route.view === 'topic' ? route.tid : '';
  side.querySelectorAll('a').forEach(l => l.setAttribute('aria-current', l.dataset.tid === curTid));

  if (a) markArticle(route.q);
  if (restore && scrollMem.has(location.hash)) window.scrollTo(0, scrollMem.get(location.hash));
  else if (a && marks.length && !marks[0].closest('h1')) jump(1, false);
  else window.scrollTo(0, 0);
}
function drawSide() {
  const secs = [...new Set(TOPICS.map(t => t.s))];
  side.innerHTML = `<a href="#/t/priority" data-tid="priority">Priority articles <span>${ARTICLES.filter(a => a.pri).length}</span></a>` +
    secs.map(s => `<h2>${esc(s)}</h2>` + TOPICS.filter(t => t.s === s).map(t => `<a href="#/t/${t.tid}" data-tid="${t.tid}">${esc(t.t)} <span>${t.items.length}</span></a>`).join('')).join('');
}

/* ---------- input ---------- */
let typing = null;
function applyInput() {
  clearTimeout(typing);
  const q = input.value;
  if (!q.trim()) { if (route.view === 'search') go({ view: 'home' }, { replace: true, keepInput: true }); return; }
  showAll = false;
  // While you keep typing, the address is replaced, so Back returns to where you were before the search.
  go({ view: 'search', q }, { replace: route.view === 'search', keepInput: true });   // a new query drops the topic filter
}
input.addEventListener('input', () => { clearBtn.hidden = !input.value; clearTimeout(typing); typing = setTimeout(applyInput, 90); });
$('searchForm').addEventListener('submit', e => {
  e.preventDefault(); applyInput();
  const first = main.querySelector('[data-hit]');
  if (first) first.focus(); else input.blur();           // on a phone this also closes the keyboard so the results are visible
});
clearBtn.addEventListener('click', () => { input.value = ''; clearBtn.hidden = true; applyInput(); input.focus(); });
input.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (input.value) { input.value = ''; clearBtn.hidden = true; applyInput(); } else input.blur(); }
  else if (e.key === 'ArrowDown') { const first = main.querySelector('[data-hit]'); if (first) { e.preventDefault(); first.focus(); } }
});
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const inField = e.target.closest('input,textarea,select');
  if (e.key === '/' && !inField) { e.preventDefault(); input.focus(); input.select(); return; }
  const hit = e.target.closest && e.target.closest('[data-hit]');
  if (hit && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const list = [...main.querySelectorAll('[data-hit]')], k = list.indexOf(hit) + (e.key === 'ArrowDown' ? 1 : -1);
    if (k < 0) input.focus(); else if (list[k]) list[k].focus();
  }
});
document.addEventListener('click', e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  const act = e.target.closest('[data-act]');
  if (act) {
    if (act.dataset.act === 'all') { showAll = true; const y = window.scrollY; render({ keepInput: true }); window.scrollTo(0, y); }
    else if (act.dataset.act === 'mnext') jump(1);
    else if (act.dataset.act === 'mprev') jump(-1);
    return;
  }
  const chip = e.target.closest('[data-tf]');
  if (chip) { showAll = false; go({ view: 'search', q: route.q, tf: chip.dataset.tf }, { replace: true }); return; }
  const link = e.target.closest('a[href^="#/"]');
  if (!link) return;
  e.preventDefault();
  if (link.hasAttribute('data-back') && fromSearch) { history.back(); return; }   // Back keeps your place in the results
  const target = parse(link.getAttribute('href'));
  fromSearch = link.hasAttribute('data-hit');
  go(target);
  if (target.view !== 'search') main.focus({ preventScroll: true });
});
window.addEventListener('popstate', () => { fromSearch = false; render({ restore: true }); });
window.addEventListener('scroll', () => scrollMem.set(location.hash, window.scrollY), { passive: true });
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

/* ---------- start ---------- */
fetch('articles.json')
  .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
  .then(list => {
    ARTICLES = list; BY_ID = new Map(list.map(a => [a.id, a]));
    list.forEach(a => { let t = TOPICS.find(x => x.tid === a.tid); if (!t) TOPICS.push(t = { tid: a.tid, t: a.t, s: a.s, items: [] }); t.items.push(a); });
    buildIndex(); drawSide(); render();
  })
  .catch(() => { main.innerHTML = '<div class="empty"><h2>The articles did not load.</h2><p>Check your connection, then reload the page.</p></div>'; });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
})();
