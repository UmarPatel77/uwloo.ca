import { nearby, normalizeCode, termPagePath } from '/route.js';

let index = null;
async function loadIndex() {
  if (!index) index = fetch('/search.json').then((r) => r.json()).catch(() => []);
  return index;
}

const fmt = (code) => code.replace(/^([A-Z]+)(\d)/, '$1 $2');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function search(q, rows, limit = 12) {
  const raw = q.trim().toLowerCase();
  if (!raw) return [];
  const compact = raw.replace(/[\s\-_.]+/g, '');
  const words = raw.split(/\s+/);
  const scored = [];
  for (const row of rows) {
    const code = row[0].toLowerCase();
    const title = row[1].toLowerCase();
    let s = -1;
    if (code === compact) s = 0;
    else if (code.startsWith(compact)) s = 1 + code.length / 100;
    else if (title.startsWith(raw)) s = 2;
    else if (title.includes(raw)) s = 3;
    else if (words.every((w) => title.includes(w) || code.startsWith(w))) s = 4;
    if (s >= 0 && row[2]) s += 0.5; // no longer offered: after current courses that match as well
    if (s >= 0) scored.push([s, row]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1][0].localeCompare(b[1][0], 'en', { numeric: true }));
  return scored.slice(0, limit).map((x) => x[1]);
}

function go(value) {
  const v = value.trim();
  if (!v) return;
  // A term ("w27", "2627w", "winter 2027"): every course with a class that term.
  const term = termPagePath(v.replace(/\s+/g, '-'));
  if (term) {
    location.href = term;
    return;
  }
  const code = normalizeCode(v);
  // Anything but a course code: /search/, which finds courses by what they're about.
  location.href = code ? `/${code}/` : `/search/?q=${encodeURIComponent(v)}`;
}
const searchLink = (q) => `<li class="more"><a href="/search/?q=${encodeURIComponent(q)}">Search what courses are about: “${esc(q)}” →</a></li>`;

// More, in the header: a panel over the page you're on. Tapping elsewhere, Escape, or tabbing past its end closes it,
// and uwloo.ca/#more opens it.
const menu = document.querySelector('details.menu');
if (menu) {
  const shut = () => (menu.open = false);
  // (Both: an iPhone sends no click for a tap on plain text.)
  for (const how of ['pointerdown', 'click']) document.addEventListener(how, (e) => menu.open && !menu.contains(e.target) && shut());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    const inside = menu.contains(document.activeElement);
    shut();
    if (inside) menu.querySelector('summary').focus({ preventScroll: true });
  });
  menu.addEventListener('focusout', (e) => e.relatedTarget && !menu.contains(e.relatedTarget) && shut());
  const asked = () => {
    if (location.hash === '#more') menu.open = true;
  };
  asked();
  addEventListener('hashchange', asked);
  // (So the browser's Back finds it closed.)
  addEventListener('pagehide', shut);
}

// Header search box on every page. "/" focuses it.
const jump = document.querySelector('form.jump');
if (jump) {
  jump.addEventListener('submit', (e) => {
    e.preventDefault();
    go(jump.q.value);
  });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (e.key === '/' && !typing) {
      e.preventDefault();
      (document.getElementById('home-q') ?? jump.q).focus();
    }
  });
}

// Home page search.
const box = document.getElementById('home-q');
const list = document.getElementById('results');
if (box && list) {
  let active = -1;
  let rows = [];
  let near = false; // rows are the nearest courses to a code that doesn't exist
  const render = () => {
    if (!box.value.trim()) {
      list.innerHTML = '';
      return;
    }
    const q = box.value.trim();
    const topic = q.length >= 3 && !normalizeCode(q);
    if (!rows.length) {
      list.innerHTML = `<li class="empty">No course matches “${esc(q)}”. Try a subject like “math” or a title word like “calculus”.</li>${topic ? searchLink(q) : ''}`;
      return;
    }
    list.innerHTML = (near ? `<li class="empty">No ${esc(fmt(normalizeCode(box.value)?.toUpperCase() ?? box.value.trim()))}. Nearest:</li>` : '') + rows
      .map(([code, title, old], i) => `<li><a id="r${i}" role="option" href="/${code.toLowerCase()}/" aria-selected="${i === active}"><span class="cc">${esc(fmt(code))}</span><span>${esc(title)}${old ? ' <span class="t">· no longer offered</span>' : ''}</span></a></li>`)
      .join('') + (topic && !near ? searchLink(q) : '');
  };
  const update = async () => {
    const idx = await loadIndex();
    rows = search(box.value, idx);
    near = !rows.length;
    if (near) rows = nearby(box.value, idx, 8);
    active = rows.length && !near ? 0 : -1; // Enter on a code that doesn't exist goes to its page, which says so
    render();
  };
  box.addEventListener('focus', loadIndex, { once: true });
  box.addEventListener('input', update);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!rows.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      render();
    }
  });
  box.form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (active >= 0 && rows[active]) location.href = `/${rows[active][0].toLowerCase()}/`;
    else go(box.value);
  });
  const q = new URLSearchParams(location.search).get('q');
  if (q) {
    box.value = q;
    update();
  }
}

// Not-found page: offer the closest courses.
const miss = document.getElementById('suggest');
if (miss?.dataset.query) {
  loadIndex().then((rows) => {
    let hits = search(miss.dataset.query, rows, 8);
    if (!hits.length) hits = nearby(miss.dataset.query, rows, 8); // cs421 → CS 420, 418, 431…
    const subject = /^[a-z]{2,8}/i.exec(miss.dataset.query)?.[0];
    if (!hits.length && subject) hits = search(subject, rows, 8);
    if (hits.length) {
      miss.innerHTML = `<h2>Closest courses</h2><ul class="results">${hits
        .map(([code, title, old]) => `<li><a href="/${code.toLowerCase()}/"><span class="cc">${esc(fmt(code))}</span><span>${esc(title)}${old ? ' <span class="t">· no longer offered</span>' : ''}</span></a></li>`)
        .join('')}</ul>`;
    }
  });
}

// Course page sections that fold (r/uwaterloo, UW Flow, every term): each stays open or closed the way you last left
// it (this browser only).
for (const fold of document.querySelectorAll('details[data-fold]')) {
  const key = `uwloo.${fold.dataset.fold}`;
  try {
    const kept = localStorage.getItem(key);
    if (kept) fold.open = kept !== 'closed';
  } catch {}
  fold.addEventListener('toggle', () => {
    try {
      localStorage.setItem(key, fold.open ? 'open' : 'closed');
    } catch {}
  });
}

// A link into something folded (#sec-1269 from a term's list, #t1251 from the terms at the top, #reviews) opens it.
function reveal() {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id && document.getElementById(id);
  if (!el) return;
  let shut = false;
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details')) {
    if (!d.open) shut = d.open = true;
  }
  if (shut) el.scrollIntoView();
}
if (typeof document !== 'undefined' && document.querySelector('main details')) {
  reveal();
  addEventListener('hashchange', reveal);
  // (The same link again: the address doesn't change, and the section may have been closed since.)
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (a && a.getAttribute('href') === location.hash) reveal();
  });
}

// A long list's own box (layout.mjs's finder): lines that have every word typed stay, and groups left empty go.
const finds = document.querySelector('input[data-find]');
if (finds) {
  const lines = [...document.querySelectorAll(finds.dataset.find)].map((li) => [li, (li.dataset.s ?? li.textContent).toLowerCase()]);
  const groups = [...document.querySelectorAll(finds.dataset.groups)];
  const none = document.getElementById('pf-none');
  // The rail's links to the groups: one that's left empty has nothing to jump to.
  const jumps = [...document.querySelectorAll('.jumps a[href^="#"], .chg-jump a')].map((a) => [a, document.getElementById(a.hash.slice(1))?.closest('section')]);
  const narrow = () => {
    const words = finds.value.toLowerCase().split(/\s+/).filter(Boolean);
    let left = 0;
    for (const [li, text] of lines) {
      li.hidden = !words.every((w) => text.includes(w));
      if (!li.hidden) left++;
    }
    // Innermost first: a faculty is empty once its lists are.
    for (const g of [...groups].reverse()) {
      g.hidden = words.length > 0 && !g.querySelector(':scope li:not([hidden])');
      // A list's heading sits before it.
      if (g.matches('ul') && /^H[2-6]$/.test(g.previousElementSibling?.tagName ?? '')) g.previousElementSibling.hidden = g.hidden;
      if (g.matches('details') && words.length && !g.hidden) g.open = true;
    }
    for (const [a, to] of jumps) a.hidden = Boolean(to?.hidden);
    const code = finds.dataset.code && normalizeCode(finds.value.trim());
    none.hidden = !code && (left > 0 || !words.length);
    none.innerHTML = code ? `<a href="${finds.dataset.code}${code}">What has counted as ${esc(fmt(code.toUpperCase()))} →</a>` : 'Nothing here by that name.';
  };
  finds.addEventListener('input', narrow);
  finds.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') none.querySelector('a')?.click();
  });
  // /changes/2627/?q=geog starts narrowed.
  finds.value ||= new URLSearchParams(location.search).get('q') ?? '';
  if (finds.value) narrow();
}

// Your place, kept. A subject's page in another year or term opens at the course you're reading here; and /terms/, come
// to from a term's filtered list, passes the filters on to the one picked.
const listed = [...document.querySelectorAll('.entry[id]')];
if (listed.length) {
  const top = (x) => x.getBoundingClientRect().top;
  /** The first entry still in sight, once the page has been scrolled to one; of two side by side, the one asked for. */
  const reading = () => {
    const under = (document.querySelector('.bar')?.getBoundingClientRect().bottom ?? 0) + 48;
    if (top(listed[0]) >= under) return null;
    const first = listed.find((x) => x.getBoundingClientRect().bottom > under);
    const asked = listed.find((x) => `#${x.id}` === location.hash);
    return first && asked && Math.abs(top(asked) - top(first)) < 2 ? asked : first;
  };
  const point = (e) => {
    const a = e.target.closest?.('.years a:not(.no), .tgrid a:not(.no), .tstep a');
    if (a?.origin === location.origin) a.hash = reading()?.id ?? '';
  };
  document.addEventListener('pointerdown', point);
  document.addEventListener('click', point, true);
}

// Any year's calendar, typed (20__–20__, yearBoxes in scripts/lib/render.mjs): half of a year gives the other half.
for (const f of document.querySelectorAll('.yr')) {
  const [a, b] = f.querySelectorAll('input');
  const say = f.querySelector('small');
  const hint = say.textContent;
  const { c, s, from = 0, own } = f.dataset;
  const two = (n) => String(n % 100).padStart(2, '0');
  const read = (el) => ((el.value = el.value.replace(/\D/g, '')).length === 2 ? Number(el.value) : null);
  const start = () => (read(a) == null ? null : Number(c + a.value));
  const show = () => {
    const y = start();
    b.previousSibling.data = y === 1999 ? '20' : c;
    say.textContent = y >= 1995 && y < own ? 'Waterloo’s copy' : hint;
  };
  a.addEventListener('input', () => {
    const y = read(a);
    b.value = y == null ? '' : two(y + 1);
    show();
    // On to the second half, so a year typed straight through (1516) lands right.
    if (y != null) {
      b.focus();
      b.select();
    }
  });
  b.addEventListener('input', () => {
    const y = read(b);
    if (y == null) return;
    // (2015 typed in full: the century was there already.)
    const whole = a.value === c && y !== (Number(c) + 1) % 100;
    a.value = whole ? two(y) : two(y + 99);
    b.value = two(Number(a.value) + 1);
    show();
  });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const y = start();
    if (y == null) a.focus();
    else location.href = `/${two(y)}${two(y + 1)}/${s && y >= from ? `${s}/` : ''}`;
  });
  show();
}
if (location.pathname === '/terms/' && location.search) for (const a of document.querySelectorAll('.tm-years a')) a.search = location.search;

// The timetable planner: the header's "Timetable" link shows how many courses are in the plan, and a course
// page's button adds the course to it without leaving the page (site/timetable/plans.js keeps the plans).
import(`/timetable/plans.js${new URL(import.meta.url).search}`)
  .then((Plans) => {
    Plans.paintCount();
    paintHome(Plans);
    const box = document.querySelector('.plan-add');
    if (box && Plans.readPlans()) planButton(box, Plans);
    addEventListener('storage', (e) => {
      if (e.key !== 'uwloo.plans') return;
      Plans.paintCount();
      if (box) box.repaint?.();
    });
    // Back from the planner (the page may come from the browser's back-forward cache).
    addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      Plans.paintCount();
      paintHome(Plans);
      box?.repaint?.();
    });
  })
  .catch(() => {});

/** The home page's two pictures: each opens the plan it's of, or yours once this browser has one. */
function paintShots(Plans) {
  const pw = pathwaysGrid();
  const yours = {
    '/timetable/': Object.values(Plans.readPlans()?.terms ?? {}).some((qs) => Plans.codesOf(qs).length),
    '/pathways/': Boolean(pw && (pw.where.size || pw.plans.size)),
  };
  for (const a of document.querySelectorAll('[data-eg]')) {
    a.dataset.own ??= a.getAttribute('href');
    a.href = yours[a.dataset.own] ? a.dataset.own : a.dataset.eg;
  }
}
/** The home page, under the term: what's in your timetable for it and in your Pathways, once there's something. */
function paintHome(Plans) {
  paintShots(Plans);
  const line = document.querySelector('.yours');
  if (!line) return;
  const { term, name } = line.dataset;
  const codes = term ? Plans.codesOf(Plans.readPlans()?.terms?.[term]) : [];
  const n = pathwaysGrid()?.where.size ?? 0;
  line.innerHTML = [
    codes.length && `<a href="/timetable/?t=${term}">Your ${esc(name)} timetable</a>: ${codes.map((c) => esc(fmt(c))).join(', ')}.`,
    n && `<a href="/pathways/">Your Pathways</a>: ${n} course${n === 1 ? '' : 's'} planned.`,
  ]
    .filter(Boolean)
    .join(' ');
  line.hidden = !line.innerHTML;
}

function planButton(box, Plans) {
  const code = box.dataset.code;
  const terms = JSON.parse(box.dataset.plan);
  const ctl = box.querySelector('.plan-ctl');
  const note = box.querySelector('.plan-note');
  let term = null;
  let quiet = 0;
  const open = (t, label) => `<a class="plan-open" href="/timetable/?t=${t}">${label}</a>`;
  box.repaint = (focus = false) => {
    const all = Plans.readPlans();
    if (!all) return;
    term = Plans.chooseTerm(all, terms);
    let t = terms.find((x) => x.term === term);
    let codes = Plans.codesOf(all.terms[term]);
    // Nothing planned yet and the course isn't in that term: offer the term it is in.
    if (!t?.has && !codes.length) {
      const other = [...terms].reverse().find((x) => x.has);
      if (other) {
        t = other;
        term = other.term;
        codes = Plans.codesOf(all.terms[term]);
      }
    }
    const n = codes.length;
    let html;
    if (codes.includes(code)) {
      html = `<button type="button" class="plan-btn" aria-pressed="true" title="Take it out">✓ In your ${esc(t.name)} timetable</button>`;
    } else if (!t.has) {
      const other = [...terms].reverse().find((x) => x.has);
      html = `<span class="plan-no">Not in ${esc(t.name)}</span>${other ? `<a class="plan-open" href="/timetable/?t=${other.term}&amp;c=${code}">Plan ${esc(other.name)} with it →</a>` : ''}`;
    } else if (n >= 8) {
      html = `<span class="plan-no">Your ${esc(t.name)} timetable is full: 8 courses</span>${open(term, 'Open it →')}`;
    } else {
      html = `<button type="button" class="plan-btn" aria-pressed="false">+ ${esc(t.name)} timetable</button>`;
    }
    ctl.innerHTML = html;
    if (focus) ctl.querySelector('.plan-btn')?.focus();
  };
  box.addEventListener('click', (e) => {
    if (!e.target.closest('.plan-btn')) return;
    const all = Plans.readPlans();
    if (!all || !term) return;
    const t = terms.find((x) => x.term === term);
    const codes = Plans.toggleCourse(all, term, code);
    if (!codes || !Plans.writePlans(all)) return;
    const n = codes.length;
    note.innerHTML = codes.includes(code) ? `Added: ${n} course${n === 1 ? '' : 's'} so far. ${open(term, 'See your timetable →')}` : `Taken out of your ${esc(t.name)} timetable.`;
    clearTimeout(quiet);
    quiet = setTimeout(() => (note.textContent = ''), 12000);
    Plans.paintCount(all);
    box.repaint(true);
  });
  box.repaint();
}

// Pathways (the degree planner) keeps its grid in this browser. Pages use it to say what's yours: a course's page
// where the course is in your grid, a plan's page whether it's one of your plans and which of its courses you have
// (✓), and lists of plans ("Counts toward", a subject's plans, /programs) which ones you picked.
function pathwaysGrid() {
  let s = null;
  try {
    s = JSON.parse(localStorage.getItem('uwloo.pathways') ?? 'null');
  } catch {}
  if (s?.v !== 1 || !Array.isArray(s.rows) || !/^\d{4}$/.test(String(s.start))) return null;
  const SEASON = { 1: 'Winter', 5: 'Spring', 9: 'Fall' };
  const where = new Map(); // code → "3A, Fall 2028"
  let t = String(s.start);
  let n = 0;
  for (const r of s.rows) {
    const level = r.k === 's' ? `${Math.floor(n / 2) + 1}${n % 2 ? 'B' : 'A'}` : r.k === 'c' ? 'work term' : '';
    for (const c of r.c ?? []) if (c && !where.has(c)) where.set(c, `${level ? `${level}, ` : ''}${SEASON[t.slice(-1)]} ${1900 + Number(t.slice(0, 3))}`);
    if (r.k === 's') n++;
    const y = Number(t.slice(0, 3));
    const se = Number(t.slice(-1));
    t = se === 9 ? `${y + 1}1` : `${y}${se + 4}`;
  }
  return { where, plans: new Set(s.plans ?? []) };
}
function markPathways() {
  const pw = pathwaysGrid();
  for (const el of document.querySelectorAll('.pw-yours, .pw-mark')) el.remove();
  for (const a of document.querySelectorAll('a.in-grid')) {
    a.classList.remove('in-grid');
    a.removeAttribute('title');
  }
  if (!pw || (!pw.where.size && !pw.plans.size)) return;
  const tie = document.querySelector('.deg-tie[data-code]');
  if (tie) {
    const at = pw.where.get(tie.dataset.code);
    tie.classList.toggle('in', Boolean(at));
    tie.querySelector('a').textContent = at ? `✓ In Pathways: ${at}` : 'See in Pathways';
  }
  for (const a of document.querySelectorAll('main li > a[href^="/programs/"]')) {
    if (pw.plans.has(a.getAttribute('href').split('/')[2])) a.insertAdjacentHTML('afterend', ' <span class="pw-yours">yours</span>');
  }
  const link = document.querySelector('.do a[href^="/pathways/#add="]');
  if (link) {
    const yours = pw.plans.has(decodeURIComponent(link.getAttribute('href').slice(15)));
    link.textContent = yours ? '✓ In your Pathways' : 'Plan it in Pathways';
  }
  let n = 0;
  const seen = new Set();
  for (const a of document.querySelectorAll('main a.cc[href]')) {
    if (a.getAttribute('href') === location.pathname) continue;
    // (A term's list links to a course's classes that term: /cs136/#sec-1271.)
    const code = a.getAttribute('href').replace(/#.*$/, '').replace(/\//g, '').toUpperCase();
    const at = pw.where.get(code);
    if (!at) continue;
    a.classList.add('in-grid');
    a.title = `In your degree plan: ${at}`;
    if (!seen.has(code)) {
      seen.add(code);
      n++;
    }
  }
  if (link && n) link.closest('.do').insertAdjacentHTML('afterend', `<p class="pw-mark t">✓ marks the ${n === 1 ? 'course' : `${n} courses`} here in your Pathways grid.</p>`);
}
markPathways();
addEventListener('storage', (e) => e.key === 'uwloo.pathways' && markPathways());
addEventListener('pageshow', (e) => e.persisted && markPathways());

// Light or dark. With no choice made here the device's setting decides (the stylesheets' own rule); a choice is kept
// in this browser and put on <html>, where the page's first script has already set it before anything was drawn.
const THEME_KEY = 'uwloo.theme';
const themeMedia = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
/** The choice kept in this browser: 'light', 'dark', or '' for the device's setting. */
export function storedTheme(store = globalThis.localStorage) {
  try {
    const t = store?.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : '';
  } catch {
    return '';
  }
}
/** What the header's button switches to: the other of light and dark, from what the page looks like now. */
export const flippedTheme = (choice, deviceDark) => ((choice ? choice === 'dark' : deviceDark) ? 'light' : 'dark');
function showTheme() {
  const choice = document.documentElement.dataset.theme ?? '';
  for (const b of document.querySelectorAll('[data-theme-set]')) b.setAttribute('aria-pressed', String(b.dataset.themeSet === choice));
  const to = flippedTheme(choice, Boolean(themeMedia?.matches));
  for (const b of document.querySelectorAll('[data-theme-flip]')) {
    b.setAttribute('aria-label', `Switch to ${to} colours`);
    b.title = `Switch to ${to} colours`;
  }
}
function setTheme(choice, keep = true) {
  if (keep) {
    try {
      if (choice) localStorage.setItem(THEME_KEY, choice);
      else localStorage.removeItem(THEME_KEY);
    } catch {
      // Private windows can refuse: the choice then lasts for this page.
    }
  }
  if (choice) document.documentElement.dataset.theme = choice;
  else delete document.documentElement.dataset.theme;
  showTheme();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const set = e.target.closest?.('[data-theme-set]');
    if (set) return setTheme(set.dataset.themeSet);
    if (e.target.closest?.('[data-theme-flip]')) setTheme(flippedTheme(document.documentElement.dataset.theme ?? '', Boolean(themeMedia?.matches)));
  });
  // Changed in another tab, or the device switched while following it.
  addEventListener('storage', (e) => e.key === THEME_KEY && setTheme(storedTheme(), false));
  themeMedia?.addEventListener?.('change', showTheme);
  showTheme();
}
