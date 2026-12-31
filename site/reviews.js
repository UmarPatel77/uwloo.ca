// UW Flow's reviews on a course's page. The newest few come with the page (scripts/lib/uwflow.mjs, which uses the
// markup here). Tap the rating, or "Read all", and this browser asks UW Flow for every one of them and puts them in a
// box: newest or most helpful first, by prof, by what they mention, or searched.
//
// UW Flow is asked nothing until then, and it's told only which course. Reviews are shown as written, without their
// authors' names, and what's said of a prof is only ever read from UW Flow like this, never kept by uwloo.

const API = 'https://uwflow.com/graphql';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (code) => code.replace(/^([A-Z]+)(\d)/, '$1 $2');
const num = (n) => n.toLocaleString('en-CA');
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
const pct = (x) => (x == null ? null : `${Math.round(x * 100)}%`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-28' → 'Dec 28, 2026' */
const day = (d) => (/^\d{4}-\d\d-\d\d$/.test(d) ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}, ${d.slice(0, 4)}` : '');

export const courseUrl = (code) => `https://uwflow.com/course/${code.toLowerCase()}`;
/**
 * Where one is written: UW Flow's page for the course, at its "Add your review" button (a browser that can jump to words
 * does). ?review is for the day UW Flow opens the box itself; until then its page takes no notice of it.
 */
export const writeUrl = (code) => `${courseUrl(code)}?review#:~:text=Add%20your%20review`;

// ---------------- one review ----------------

export const tidy = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
/** Whether there's anything to read in it: a bare link isn't. */
const words = (s) => s.replace(/https?:\S+/g, '').trim();

/** A row of UW Flow's API as uwloo has it. easy, useful, clear and engaging are its five steps, 0 to 4. */
export function reviewOf(r, course) {
  return {
    id: r.id,
    date: String(r.created_at ?? '').slice(0, 10),
    course,
    liked: r.liked ?? null,
    easy: r.course_easy ?? null,
    useful: r.course_useful ?? null,
    text: words(tidy(r.course_comment)) ? tidy(r.course_comment) : '',
    prof: r.prof?.name ?? '',
    profCode: r.prof?.code ?? '',
    clear: r.prof_clear ?? null,
    engaging: r.prof_engaging ?? null,
    onProf: words(tidy(r.prof_comment)) ? tidy(r.prof_comment) : '',
    helped: (r.course_review_rating?.upvote_count ?? 0) + (r.prof_review_rating?.upvote_count ?? 0),
  };
}

export const newest = (a, b) => b.date.localeCompare(a.date) || b.id - a.id;
const helpful = (a, b) => b.helped - a.helped || newest(a, b);

const CLIP = 700; // a longer one is cut here, with the rest a tap away

/** Text for the page, the found words marked. ranges: [[from, to], …], in order and apart. */
function marked(text, ranges = []) {
  let out = '';
  let at = 0;
  for (const [a, b] of ranges) {
    out += `${esc(text.slice(at, a))}<mark>${esc(text.slice(a, b))}</mark>`;
    at = b;
  }
  return (out + esc(text.slice(at))).replace(/\n+/g, '<br>');
}

function quote(text, find, { label = '', clip = CLIP } = {}) {
  const ranges = find(text);
  // Cut at a word, unless what was looked for is past the cut.
  const cut = text.length > clip * 1.2 && !ranges.some(([, b]) => b > clip) ? text.slice(0, clip).replace(/\s+\S*$/, '') : text;
  const rest = cut === text ? '' : `<span class="fr-cut">… <button type="button">the rest</button></span><span hidden>${marked(text.slice(cut.length))}</span>`;
  return `<p class="fr-q">${label}${marked(cut, ranges)}${rest}</p>`;
}

const five = (x) => `${x + 1}/5`;
const none = () => [];

/**
 * One review. page: the course whose page it's on (one written for its other code says so). find: text → the ranges to
 * mark. clip: how much of a long one shows at first.
 */
export function itemHtml(r, { page = r.course, find = none, clip = CLIP } = {}) {
  const who = r.prof ? marked(r.prof, find(r.prof)) : '';
  const head = [`<time datetime="${esc(r.date)}">${day(r.date)}</time>`, r.course !== page && `for ${esc(fmt(r.course))}`, who].filter(Boolean).join(' · ');
  const facts = [
    r.liked === 1 && 'liked it',
    r.liked === 0 && 'didn’t like it',
    r.easy != null && `easy ${five(r.easy)}`,
    r.useful != null && `useful ${five(r.useful)}`,
    r.clear != null && `clear ${five(r.clear)}`,
    r.engaging != null && `engaging ${five(r.engaging)}`,
    r.helped > 0 && `${num(r.helped)} found this helpful`,
  ].filter(Boolean);
  return `<article class="fr">
  <p class="fr-h">${head}</p>
  ${r.text ? quote(r.text, find, { clip }) : ''}${r.onProf ? quote(r.onProf, find, { clip, label: '<b>The prof:</b> ' }) : ''}
  ${facts.length ? `<p class="fr-f">${facts.join(' · ')}</p>` : ''}
</article>`;
}

const stats = (f) =>
  [
    [pct(f?.liked), 'liked'],
    [pct(f?.easy), 'easy'],
    [pct(f?.useful), 'useful'],
  ].filter(([v]) => v);
/** "86% liked  67% easy  84% useful", as numbers to look at and as words. */
export const statsHtml = (f) => stats(f).map(([v, w]) => `<span><b>${v}</b> ${w}</span>`).join(' ');
export const statsWords = (f) => stats(f).map((x) => x.join(' ')).join(', ');

export const readWords = (n) => (n === 1 ? 'Read the review' : `Read ${num(n)} reviews`);

/**
 * What's under a course's name: UW Flow's three numbers and the way to what people wrote. to: where that is. others: the
 * reviews written for its other codes, [['PSYCH101', 897]].
 */
export function rateHtml(f, n, to, others = []) {
  const as = others.filter(([, k]) => k).map(([c, k]) => `${num(k)} as ${esc(fmt(c))}`).join(', ');
  return `<a href="${esc(to)}">${statsHtml(f)}</a>${n ? ` <a class="rate-go" href="${esc(to)}">${readWords(n)}${as ? `, ${as}` : ''}</a>` : ''} <span class="t">${plural(f.ratings, 'rating')} on UW Flow</span>`;
}

// ---------------- what they mention ----------------

/** What students look for in a review, by the words for it. */
export const TOPICS = [
  ['final', /\bfinals?\b(?! (?:years?|projects?|papers?|essays?|reports?|presentations?|grades?|marks?|assignments?|averages?)\b)/gi],
  ['midterm', /\bmid-? ?terms?\b/gi],
  ['quizzes', /\bquiz(?:z?es)?\b/gi],
  ['assignments', /\bassignments?\b|\bhome ?work\b|\bproblem sets?\b/gi],
  ['labs', /\blabs?\b/gi],
  ['projects', /\bprojects?\b/gi],
  ['essays', /\bessays?\b|\b(?:term|research|reflection|final) papers?\b/gi],
  ['readings', /\breadings\b|\b(?:the|of|course|weekly|assigned|required) reading\b/gi],
  ['textbook', /\btext ?books?\b/gi],
  ['attendance', /\battend(?:s|ed|ing|ance)?\b|\bparticipation\b|\bi-?clickers?\b/gi],
  ['group work', /\bgroups?\b|\bgroup ?mates?\b|\bteams?\b|\bteam ?mates?\b/gi],
  ['workload', /\bwork ?load\b|\btime[- ]consuming\b|\bhours? (?:a|per|each|every) (?:week|day)\b|\b(?:lots?|tons?) of work\b/gi],
  ['bird', /\bbird(?:s|y|ie)?\b/gi],
  ['curve', /\bcurv(?:e[ds]?|ing)\b(?![- ]?ball)|\bbell(?:ed| curved?)\b/gi],
  ['multiple choice', /\bmultiple[- ]choice\b|\bmcqs?\b/gi],
  ['cheat sheet', /\b(?:cheat|crib|formula)[- ]?sheets?\b|\bopen[- ]book\b/gi],
  ['past exams', /\b(?:past|old|previous|practice|sample) (?:finals?|mid-?terms?|exams?|tests?|quiz(?:z?es)?)\b/gi],
  ['marking', /\bmarking\b|\bmarkers?\b|\bgrading\b|\bgraders?\b|\bTAs?\b/gi],
  ['online', /\bonline\b/gi],
];
const topicRe = new Map(TOPICS);
const said = (r) => `${r.text}\n${r.onProf}`;
/** The topics one review mentions. */
export const topicsOf = (r) => new Set(TOPICS.filter(([, re]) => said(r).search(re) >= 0).map(([t]) => t));

const plain = (s) => {
  const low = s.toLowerCase().replace(/[’‘]/g, "'");
  return low.length === s.length ? low : s; // (a letter that grows in lower case would put the marks out)
};
/** Where a typed word is, at the start of one: "mid" finds midterm, "art" doesn't find start. */
function wordAt(text, word) {
  const out = [];
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length)) if (!/[\p{L}\p{N}]/u.test(text[i - 1] ?? ' ')) out.push([i, i + word.length]);
  return out;
}
const typed = (q) => [...new Set(plain(q ?? '').split(/\s+/).filter(Boolean))];

/** For marking: text → every range a topic or a typed word is at, in order, run together where they touch. */
export function finder({ topic = '', q = '' } = {}) {
  const list = typed(q);
  const re = topicRe.get(topic);
  if (!list.length && !re) return none;
  return (text) => {
    const low = plain(text);
    const all = [...list.flatMap((w) => wordAt(low, w)), ...(re ? [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length]) : [])].sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const [a, b] of all) {
      if (out.length && a <= out.at(-1)[1]) out.at(-1)[1] = Math.max(out.at(-1)[1], b);
      else out.push([a, b]);
    }
    return out;
  };
}

/** Those with every word typed, in what they say, the prof's name or the course's code. */
function having(list, q) {
  const need = typed(q);
  if (!need.length) return list;
  return list.filter((r) => {
    const text = plain(`${said(r)}\n${r.prof}\n${fmt(r.course)}`);
    return need.every((w) => wordAt(text, w).length);
  });
}
/** Those that fit what's picked. view: liked, not, or an order; prof: a name. */
const fitting = (list, { view = 'new', prof = '', topic = '' }) =>
  list.filter((r) => (view !== 'liked' || r.liked === 1) && (view !== 'not' || r.liked === 0) && (!prof || r.prof === prof) && (!topic || (r.topics ?? topicsOf(r)).has(topic)));
/** The reviews that are left, in order. */
export const narrow = (list, at = {}) => [...fitting(having(list, at.q), at)].sort(at.view === 'helpful' ? helpful : newest);

const mean = (list, key, over = 1) => {
  const got = list.map((r) => r[key]).filter((x) => x != null);
  return got.length ? got.reduce((a, b) => a + b, 0) / got.length / over : null;
};

/**
 * The profs its reviews name: whoever has the most from the last three years first, then the most ever. (By name: UW Flow
 * has a few of them twice.) rows: ratings with nothing written count towards how a prof's classes went. since: '2023-12-31'.
 */
export function profsOf(rows, since) {
  const by = new Map();
  for (const r of rows) {
    if (!r.prof) continue;
    if (!by.has(r.prof)) by.set(r.prof, []);
    by.get(r.prof).push(r);
  }
  return [...by]
    .map(([name, own]) => {
      const wrote = own.filter((r) => r.text || r.onProf);
      const codes = own.map((r) => r.profCode);
      const often = (c) => codes.filter((x) => x === c).length;
      return {
        name,
        code: [...new Set(codes)].sort((a, b) => often(b) - often(a))[0],
        n: wrote.length,
        lately: wrote.filter((r) => r.date >= since).length,
        ratings: own.filter((r) => r.liked != null || r.clear != null || r.engaging != null).length,
        liked: mean(own, 'liked'),
        clear: mean(own, 'clear', 4),
        engaging: mean(own, 'engaging', 4),
      };
    })
    .filter((p) => p.n)
    .sort((a, b) => b.lately - a.lately || b.n - a.n || a.name.localeCompare(b.name));
}

// ---------------- asking UW Flow ----------------

// Everything with words in it, and the ratings that name a prof.
const QUERY = `query ($codes: [String!]!) {
  course(where: { code: { _in: $codes } }) {
    code
    rating { liked easy useful filled_count }
    reviews(order_by: { created_at: desc }, where: { _or: [{ course_comment: { _is_null: false } }, { prof_comment: { _is_null: false } }, { prof_id: { _is_null: false } }] }) {
      id created_at liked course_easy course_useful course_comment course_review_rating { upvote_count }
      prof { code name } prof_clear prof_engaging prof_comment prof_review_rating { upvote_count }
    }
  }
}`;

/** UW Flow's answer → {ratings: {CS135: {…}}, rows, list}: list is the rows with something written, newest first. */
export function readAnswer(courses, removed = new Set()) {
  const ratings = {};
  const rows = [];
  for (const c of courses ?? []) {
    const code = String(c.code).toUpperCase();
    ratings[code] = { liked: c.rating?.liked ?? null, easy: c.rating?.easy ?? null, useful: c.rating?.useful ?? null, ratings: c.rating?.filled_count ?? 0 };
    for (const r of c.reviews ?? []) if (!removed.has(r.id)) rows.push(reviewOf(r, code));
  }
  return { ratings, rows, list: rows.filter((r) => r.text || r.onProf).sort(newest) };
}

async function ask(codes, removed) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { codes: codes.map((c) => c.toLowerCase()) } }),
    credentials: 'omit',
    signal: AbortSignal.timeout?.(20_000),
  });
  const body = await res.json();
  if (!res.ok || body.errors || !body.data?.course) throw new Error(body.errors?.[0]?.message ?? res.status);
  return readAnswer(body.data.course, removed);
}

// ---------------- on the page ----------------

const FEW = 8; // a list this short needs nothing to narrow it
const STEP = 40; // drawn at a time, as the box is scrolled
const PROFS = 4; // named at first
const MORE_PROFS = 16; // and at each "more"
const MENTIONS = 6;

function start(section) {
  const codes = section.dataset.codes.split(' ');
  const page = codes[0];
  const removed = new Set((section.dataset.out ?? '').split(' ').filter(Boolean).map(Number));
  const box = section.querySelector('.flow-list');
  const say = section.querySelector('.flow-say');
  const tools = section.querySelector('.flow-tools');
  const at = { view: 'new', prof: '', topic: '', q: '' };
  let got = null;
  let asked = null;
  let left = [];
  let drawn = 0;
  let named = PROFS; // how many profs are

  const flowLink = (label) => `<a href="${courseUrl(page)}">${label}</a>`;
  const chip = (kind, value, label, n) =>
    `<button type="button" data-${kind}="${esc(value)}" aria-pressed="${at[kind] === value}"${n === 0 ? ' class="none"' : ''}>${esc(label)}${n == null ? '' : ` <small>${num(n)}</small>`}</button>`;
  const button = (kind, value) => tools.querySelector(`[data-${kind}="${CSS.escape(value)}"]`);
  const row = (label, chips, shown = true) => `<div class="flow-row" role="group" aria-label="${label}">${shown ? `<span>${label}</span>` : ''}${chips.join('')}</div>`;

  /** What the buttons offer, fixed when the reviews arrive so they stay where they are; their numbers follow what's picked. */
  function offers() {
    const many = got.list.length;
    const since = `${new Date().getUTCFullYear() - 3}${new Date().toISOString().slice(4, 10)}`;
    const count = new Map(TOPICS.map(([t]) => [t, got.list.filter((r) => r.topics.has(t)).length]));
    got.topics = [...count].filter(([, n]) => n >= (many < 20 ? 2 : 3)).sort((a, b) => b[1] - a[1]).slice(0, MENTIONS).map(([t]) => t);
    got.profs = profsOf(got.rows, since);
    got.helped = got.list.some((r) => r.helped);
    got.split = [0, 1].every((x) => got.list.some((r) => r.liked === x)); // some liked it and some didn't
  }

  function paintTools() {
    const some = having(got.list, at.q);
    const n = (change) => fitting(some, { ...at, ...change }).length;
    const views = [['new', 'Newest'], got.helped && ['helpful', 'Most helpful'], got.split && ['liked', 'Liked it'], got.split && ['not', 'Didn’t']].filter(Boolean);
    const profs = got.profs.filter((p, i) => i < named || p.name === at.prof);
    const more = got.profs.length - profs.length;
    const rows = [
      views.length > 1 && row('Show', views.map(([v, label]) => chip('view', v, label)), false),
      got.topics.length > 1 && row('Mentions', got.topics.map((t) => chip('topic', t, t, n({ topic: t })))),
      got.profs.length > 1 && row('Prof', [...profs.map((p) => chip('prof', p.name, p.name, n({ prof: p.name }))), ...(more > 0 ? [`<button type="button" class="flow-every">${more} more</button>`] : [])]),
    ].filter(Boolean);
    tools.querySelector('.flow-rows').innerHTML = rows.join('');
  }

  function paintSay() {
    const all = got.list.length;
    const any = at.prof || at.topic || at.q.trim() || at.view === 'liked' || at.view === 'not';
    say.innerHTML = any
      ? `${num(left.length)} of ${plural(all, 'review')}. <button type="button" class="flow-clear">Show them all</button>`
      : `${all === 1 ? 'The one review' : `All ${num(all)} reviews`}, straight from ${flowLink('UW Flow')}.`;
    const p = got.profs.find((x) => x.name === at.prof);
    const line = section.querySelector('.flow-who');
    const how = p && [p.liked != null && `${pct(p.liked)} liked the course`, p.clear != null && `${pct(p.clear)} clear`, p.engaging != null && `${pct(p.engaging)} engaging`].filter(Boolean).join(', ');
    line.innerHTML = p ? `<b>${esc(p.name)}</b> in ${esc(fmt(page))}${how ? `: ${how}, from ${plural(p.ratings, 'rating')}` : ''}. <a href="https://uwflow.com/professor/${encodeURIComponent(p.code)}">All their courses</a>` : '';
    line.hidden = !p;
  }

  function more() {
    const find = finder(at);
    box.insertAdjacentHTML('beforeend', left.slice(drawn, drawn + STEP).map((r) => itemHtml(r, { page, find })).join(''));
    drawn += STEP;
  }

  function paint() {
    left = narrow(got.list, at);
    box.innerHTML = '';
    box.scrollTop = 0;
    drawn = 0;
    more();
    if (!left.length) box.innerHTML = '<p class="fr-none">None like that.</p>';
    if (tools.firstElementChild) paintTools();
    paintSay();
  }

  function open(answer) {
    got = answer;
    for (const r of got.list) r.topics = topicsOf(r);
    offers();
    section.classList.add('live');
    box.classList.add('rd-box');
    box.tabIndex = 0;
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Reviews');
    section.querySelector('.flow-all')?.remove();
    if (got.list.length >= FEW) {
      tools.innerHTML = `<label class="vh" for="flow-q">Search the reviews</label><input id="flow-q" type="search" placeholder="Search ${num(got.list.length)} reviews" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="search"><div class="flow-rows"></div>`;
      tools.hidden = false;
      let wait = 0;
      tools.querySelector('input').addEventListener('input', (e) => {
        at.q = e.target.value;
        clearTimeout(wait);
        wait = setTimeout(paint, 120);
      });
      // (A phone's keyboard goes away.)
      tools.querySelector('input').addEventListener('keydown', (e) => e.key === 'Enter' && e.target.blur());
    }
    // The numbers under the course's name, as they are now; and "nobody since…" only while it's so.
    const own = got.ratings[page];
    const rate = document.querySelector('.rate[data-own]');
    if (rate && own?.ratings) rate.innerHTML = rateHtml(own, got.list.length, '#flow-h', codes.slice(1).map((c) => [c, got.list.filter((r) => r.course === c).length]));
    if (got.list[0].date > (section.dataset.newest ?? '')) section.querySelector('.flow-since')?.remove();
    paint();
  }

  const load = () =>
    (asked ??= (async () => {
      const slow = setTimeout(() => {
        say.textContent = 'Asking UW Flow…';
      }, 400);
      const was = say.innerHTML;
      try {
        const answer = await ask(codes, removed);
        clearTimeout(slow);
        if (!answer.list.length) throw new Error('nothing there');
        // Nothing the page doesn't have already: it stays as it is.
        if (answer.list.length <= box.querySelectorAll('.fr').length && !section.querySelector('.flow-all')) say.innerHTML = was;
        else open(answer);
      } catch {
        clearTimeout(slow);
        asked = null;
        say.innerHTML = `UW Flow didn’t answer. <button type="button" class="flow-again">Try again</button>, or ${flowLink('read them there')}.`;
      }
    })());

  box.addEventListener('scroll', () => got && drawn < left.length && box.scrollTop + box.clientHeight > box.scrollHeight - 1500 && more(), { passive: true });

  section.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.matches('.flow-again')) return void load();
    if (b.matches('.fr-cut button')) {
      const cut = b.parentElement;
      cut.nextElementSibling.hidden = false;
      cut.nextElementSibling.tabIndex = -1;
      cut.nextElementSibling.focus({ preventScroll: true });
      return void cut.remove();
    }
    if (!got) return;
    if (b.matches('.flow-every')) {
      const next = got.profs.slice(named).find((p) => p.name !== at.prof);
      named += MORE_PROFS;
      paintTools();
      return void button('prof', next.name).focus({ preventScroll: true });
    }
    named = PROFS;
    if (b.matches('.flow-clear')) {
      Object.assign(at, { view: at.view === 'helpful' ? 'helpful' : 'new', prof: '', topic: '', q: '' });
      const input = tools.querySelector('input');
      if (input) input.value = '';
      paint();
      return void box.focus({ preventScroll: true });
    }
    const kind = ['view', 'topic', 'prof'].find((k) => k in b.dataset);
    if (!kind) return;
    const value = b.dataset[kind];
    at[kind] = at[kind] === value ? (kind === 'view' ? 'new' : '') : value;
    paint();
    // (The buttons are drawn afresh, and a long list of profs above this one may have folded.)
    const on = button(kind, value);
    on.focus({ preventScroll: true });
    on.scrollIntoView({ block: 'nearest' });
  });

  // The rating, "On this page" and "Read all" all come here; so does uwloo.ca/cs135/#flow-h.
  document.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href="#flow-h"], .flow-all a');
    if (!a) return;
    const all = a.closest('.flow-all');
    if (all) {
      // (Its own address is UW Flow's, for a browser without this script.)
      e.preventDefault();
      if (location.hash === '#flow-h') document.getElementById('flow-h').scrollIntoView();
      else location.hash = 'flow-h';
    }
    load().then(() => all && got && box.focus({ preventScroll: true }));
  });
  if (location.hash === '#flow-h') load();
}

if (typeof document !== 'undefined') {
  const section = document.querySelector('.uwflow[data-codes]');
  if (section) start(section);
}
