// Every course with a class in a term, one page a term, for every term since Fall 2001:
//   /2627f/ Fall 2026, /2627w/ Winter 2027, /2627s/ Spring 2027 (the academic year, then the term's letter).
// /f26/, /w27/ and /s27/ (how a term is usually written) lead to the same pages, and the header's box takes them.
//
// Where a term's classes come from: UW Open Data at build time for the term in progress and the next (seats as of that
// day); for one that's over, the Schedule of Classes read whole (data/terms-soc), or until it has been, the weekly
// saved copy of Open Data from Fall 2025 on (data/terms-od) or WClasses' copy of Quest before that (data/schedules). A course only by individual
// arrangement (sections of one seat) is counted apart, not listed.
import { esc, slug } from './requisites.mjs';
import { parseTerm, shiftTerm, termFrom, termName, termRange, termShort, yearLabel } from './terms.mjs';
import { split } from './layout.mjs';
import { arranged } from './classes.mjs';
import { tagOnline } from './online.mjs';
import { shell } from './render.mjs';
import { EMPTY, ENOUGH, FLAG, LINE, matches } from '../../site/terms/filter.js';

const LETTER = { 9: 'f', 1: 'w', 5: 's' };
const MONTH = { f: 9, w: 1, s: 5 };
const yy = (y) => String(y % 100).padStart(2, '0');
const plural = (n, w) => `${n.toLocaleString('en-CA')} ${w}${n === 1 ? '' : 's'}`;
const fmtCode = (c) => c.replace(/^([A-Z]+)(\d)/, '$1 $2');

/** The academic year a term is in, by its Fall's year: Fall 2026, Winter 2027 and Spring 2027 → 2026. */
export const yearStartOf = (term) => {
  const t = parseTerm(term);
  return t.month === 9 ? t.year : t.year - 1;
};
/** 1271 → "2627w" */
export function termSlug(term) {
  const t = parseTerm(term);
  if (!t) return null;
  const start = yearStartOf(term);
  return `${yy(start)}${yy(start + 1)}${LETTER[t.month]}`;
}
/** "2627w" → 1271; null for anything else. Terms from 2000 on. */
export function termOfSlug(s) {
  const m = /^(\d\d)(\d\d)([fws])$/.exec(String(s ?? ''));
  if (!m || Number(m[2]) !== (Number(m[1]) + 1) % 100) return null;
  const start = 2000 + Number(m[1]);
  const month = MONTH[m[3]];
  return termFrom(month === 9 ? start : start + 1, month);
}
/** 1271 → "w27", the way a term is usually written. */
export const shortSlug = (term) => termShort(term).toLowerCase();
/** The three terms of an academic year, in the order they run: Fall, Winter, Spring. */
export const yearTerms = (start) => [termFrom(start, 9), termFrom(start + 1, 1), termFrom(start + 1, 5)];

/** Main-section rows of one course's Open Data sections (toSection's shape), as data/schedules keeps them, leaving out
 *  one student's own arrangements. all: the term's sections, to tell those from a seat in a bigger class. */
function liveRows(sections, all) {
  const MAIN = ['LEC', 'SEM', 'LAB', 'STU', 'CLN', 'PRJ', 'RDG', 'TST'];
  const kind = MAIN.find((k) => sections.some((s) => s.comp === k)) ?? sections[0]?.comp;
  return sections.filter((s) => s.comp === kind && !arranged(s, all)).map((s) => [`${s.comp} ${s.sec}`, s.cap ?? null, s.enrl ?? null, '', '', '']);
}

/**
 * One term's courses: [{code, rows}] (rows of its classes, data/schedules' shape), with `solo`, how many
 * courses ran only by individual arrangement. `live` is that term's Open Data sections ({CS135: [section]})
 * when the build has them; they stand in for saved rows of the same course.
 */
export function termCourses(term, schedules, live = null) {
  const out = new Map();
  let solo = 0;
  const add = (code, rows) => {
    const classes = rows.filter((r) => r[1] !== 1);
    if (classes.length) out.set(code, classes);
    else if (rows.length) solo++;
  };
  for (const [code, e] of schedules) {
    if (live?.[code]?.length) continue;
    const rows = e.terms?.[term];
    if (rows?.length) add(code, rows);
  }
  for (const [code, list] of Object.entries(live ?? {})) {
    if (!list.length) continue;
    const rows = liveRows(list, live);
    if (rows.length) out.set(code, rows);
    else solo++;
  }
  const courses = [...out]
    .map(([code, rows]) => ({ code, rows }))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  return { courses, solo };
}

/** How many courses each term with saved rows has: Map(term → n). */
export function termCounts(schedules) {
  const n = new Map();
  for (const e of schedules.values())
    for (const [term, rows] of Object.entries(e.terms ?? {})) if (rows.some((r) => r[1] !== 1)) n.set(term, (n.get(term) ?? 0) + 1);
  return n;
}

/**
 * Why a term's list is short, if it is: under half the courses the same season usually has (the median of every
 * fall, say). None is now: WClasses has little before 2004 and mostly missed Fall 2024, and those were read whole.
 */
export function shortNote(term, counts) {
  const n = counts.get(term) ?? 0;
  const season = parseTerm(term).season;
  const same = [...counts]
    .filter(([t, k]) => k > 0 && parseTerm(t).season === season)
    .map(([, k]) => k)
    .sort((a, b) => a - b);
  if (same.length < 3) return '';
  const usual = same[Math.floor(same.length / 2)];
  return n < usual / 2 ? `This term’s record is incomplete: ${plural(n, 'course')}, where a ${season.toLowerCase()} term usually has about ${(Math.round(usual / 100) * 100).toLocaleString('en-CA')}. Many courses that ran are missing.` : '';
}

const PERMISSION = { D: 'department consent', I: 'instructor consent', A: 'by application' };
const KIND = { LEC: 'lecture', SEM: 'seminar', LAB: 'lab', STU: 'studio', CLN: 'clinical', PRJ: 'project', RDG: 'reading', TST: 'test' };
/**
 * "38 of 450 open · 4 lectures", "Full, 60 seats", "412 of 450 filled" (a past term), "240 seats". held: every seat
 * that's open is kept for some group of students.
 */
function stats(rows, live, prelim = false, held = false) {
  const kind = KIND[/^[A-Z]+/.exec(rows[0][0])?.[0]] ?? 'section';
  const n = new Set(rows.map((r) => r[0])).size;
  const cap = rows.reduce((t, r) => t + (Number(r[1]) || 0), 0);
  const tot = rows.reduce((t, r) => t + (Number(r[2]) || 0), 0);
  const left = rows.reduce((t, r) => t + Math.max(0, (Number(r[1]) || 0) - (Number(r[2]) || 0)), 0);
  const of = (k) => k.toLocaleString('en-CA');
  // (9,999 is how Quest writes no limit: the academic integrity modules.)
  if (rows.some((r) => Number(r[1]) >= 9999)) return { text: `${of(tot)} in it, no limit on seats`, left: 0 };
  // (Before enrolment opens there's nobody in them.)
  const seats = !cap ? '' : prelim ? plural(cap, 'seat') : !live ? `${of(tot)} of ${of(cap)} filled` : left ? `${of(left)} of ${of(cap)} open${held ? ', all reserved' : ''}` : `Full, ${plural(cap, 'seat')}`;
  return { text: [seats, (n > 1 || kind !== 'lecture') && !(held && left) ? plural(n, kind) : ''].filter(Boolean).join(' · '), left };
}
/** A time doesn't break across lines: "TTh 10:00–11:20 am" in one piece. */
const whole = (t) => t.replace(/[A-Z][A-Za-z]* \d+:\d\d(?: [ap]m)?–\d+:\d\d [ap]m/g, (x) => x.replace(/ /g, '\u00a0').replace('–', '–\u2060'));

/** An academic year's three terms, on a term's page and /terms/: "2026–27 Fall Winter Spring". */
function yearLine(start, have, current) {
  return yearTerms(start)
    .map((t) => {
      const name = parseTerm(t).season;
      if (!have.has(t)) return `<span class="t">${name}</span>`;
      const soon = have.get(t).soon;
      return `<span><a href="/${termSlug(t)}/"${t === current ? ' aria-current="page"' : ''}>${name}</a>${soon ? ' <span class="t">(not out yet)</span>' : ''}</span>`;
    })
    .join(' ');
}

// ---------------- the filters ----------------

const FACULTIES = { art: 'Arts', eng: 'Engineering', env: 'Environment', hea: 'Health', mat: 'Mathematics', sci: 'Science', other: 'Other subjects' };
/** A chip: a filter that's on or off. k: its name; v: its value, where one name has several. */
const chip = (k, v, label, title = '') => `<button type="button" data-k="${k}"${v !== '' ? ` data-v="${esc(v)}"` : ''} aria-pressed="false"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}<small></small></button>`;
const row_ = (name, chips, note = '') => `<div class="tf-row" role="group" aria-label="${esc(name)}"><span class="tf-n">${esc(name)}${note ? ` <span class="t">${note}</span>` : ''}</span><span class="tf-c">${chips.join('')}</span></div>`;

/**
 * The panel of filters. A course by name, then your program, then what's asked for most, always in view (from 2,968
 * r/uwaterloo posts asking what to take: easy, half of them; online, one in five lately; no prerequisites; a seat);
 * everything else is one tap away. has: which of them this term's courses can answer.
 */
function filters({ term, has, groups, units, faculties, live, coming, rules }) {
  const quick = [
    has.rated && chip('easy', '', 'Easy', `${LINE.easy}% or more on UW Flow found it easy, from ${ENOUGH} ratings or more`),
    has.rated && chip('liked', '', 'Well liked', `${LINE.liked}% or more on UW Flow liked it, from ${ENOUGH} ratings or more`),
    has.rated && chip('useful', '', 'Useful', `${LINE.useful}% or more on UW Flow found it useful, from ${ENOUGH} ratings or more`),
    has.online && chip('online', '', 'Online'),
    has.nopre && chip('nopre', '', 'No prereqs', 'Nothing to have taken first (some still ask for a year of study)'),
    live && chip('open', '', 'Open seats'),
    has.ask && chip('noask', '', 'No permission needed', 'No department’s or instructor’s consent, or application'),
  ].filter(Boolean);
  const more = [
    row_('Level', [['1', '100s'], ['2', '200s'], ['3', '300s'], ['4', '400s'], ['5', '500 and up']].map(([v, l]) => chip('l', v, l))),
    has.times && row_('A day off', [['M', 'Mon'], ['T', 'Tue'], ['W', 'Wed'], ['Th', 'Thu'], ['F', 'Fri']].map(([v, l]) => chip('off', v, l, `Not on ${l}`))),
    has.times && row_('Hours', [chip('from', '1000', 'Starts 10 or later'), chip('from', '1130', '11:30 or later'), chip('to', '1430', 'Done by 2:30'), chip('to', '1700', 'Done by 5'), chip('eve', '', has.online ? 'Evening or online' : 'Evening', 'Starts at 5 or later: for a work term, say')], `by lectures; the <a href="/timetable/">timetable</a> fits tutorials in`),
    faculties.length > 1 && row_('Faculty', faculties.map((f) => chip('f', f, FACULTIES[f]))),
    units.length > 1 && row_('Units', units.map((u) => chip('u', u, `${(u / 100).toFixed(2)}`))),
    has.often && row_('How often', [chip('only', '', `Only in ${parseTerm(term).season} lately`), chip('rare', '', 'First time in 2 years or more')], 'by the last four years'),
    groups.length &&
      `<details class="tf-more" data-tf="as"><summary>${rules ? 'Every faculty’s breadth and other lists' : 'Breadth, depth and other lists'}</summary>
${groups.map((g) => row_(g.name, g.items.map((x) => chip('as', x.id, x.label, x.about)), esc(g.who))).join('\n')}
<p class="t">${coming ? '' : 'From today’s calendars, so a course gone since isn’t on them. '}Which apply depends on your program and start year: <a href="/pathways/">Pathways</a> checks yours.</p></details>`,
    coming && '<div id="tm-hint"></div>',
  ].filter(Boolean);
  return `<div class="tm-find" data-tm hidden>
  <label class="vh" for="tm-q">Find a course</label>
  <input id="tm-q" type="search" placeholder="Find one: cs 2, linear algebra, quantum…" autocomplete="off" autocapitalize="none" spellcheck="false">
  ${rules ? `<div class="tf-prog" id="tm-prog"><span class="tf-c" id="tm-chosen"></span><label class="vh" for="tm-p">Your program, for its own breadth, lists and electives</label><input id="tm-p" type="search" placeholder="Your program: economics, mech eng…" autocomplete="off" autocapitalize="none" spellcheck="false"><span class="tf-c" id="tm-found"></span><span class="tf-busy" role="status"></span><div id="tm-needs"></div></div>` : ''}
  <div class="tf-row" role="group" aria-label="Most asked for"><span class="tf-c">${quick.join('')}</span></div>
  ${coming ? '<div id="tm-yours"></div>' : ''}
  <details class="tf-more tf-all"><summary>More filters</summary>
${more.join('\n')}</details>
  <p class="tf-now" id="tm-now" hidden><span id="tm-n"></span> <button type="button" id="tm-see">See them</button> <button type="button" data-do="clear">Clear</button></p>
</div>`;
}

/** Above the list: how many there are, what to do with them, and their order. */
function topLine({ has, live, count }) {
  const sorts = [['', 'Subject'], has.rated && ['easy', 'Easiest'], has.rated && ['liked', 'Best liked'], has.rated && ['useful', 'Most useful'], live && ['seats', 'Most open'], has.times && ['early', 'Earliest']].filter(Boolean);
  return `<div class="tm-top" id="tm-top" hidden>
  <div class="tm-topline"><h2 id="tm-rh" tabindex="-1" role="status" data-all="${esc(count)}">${esc(count)}</h2><span class="tf-c tm-acts" hidden><button type="button" data-do="clear">Clear</button><button type="button" data-do="link">Copy link</button></span></div>
  <div class="tf-row" role="group" aria-label="Order"><span class="tf-c"><span class="tf-n">Sort</span>${sorts.map(([v, l]) => `<button type="button" data-sort="${v}" aria-pressed="${v === ''}">${l}</button>`).join('')}</span></div>
</div>`;
}

/** What the filters need to know about a course, small: see site/terms/filter.js. */
function rowData(c, f, st, ask, live) {
  const flags = (ask ? FLAG.ask : 0) | (f.needs && ['none', 'level'].includes(f.needs.kind) ? FLAG.noPre : 0) | (f.needs?.kind === 'plans' ? FLAG.plans : 0) | (f.often?.kind === 'only' ? FLAG.only : 0) | (f.often?.kind === 'rare' ? FLAG.rare : 0);
  const pct = (x) => (x == null ? -1 : Math.round(x * 100));
  const secs = [];
  const seen = new Set();
  for (const m of f.meets ?? []) {
    const x = [!live || m.room !== 0 ? 1 : 0, m.on === 'online' ? (m.slots.length ? 3 : 1) : m.slots.length ? 0 : 2, ...m.slots.flat()];
    const k = x.join();
    if (!seen.has(k)) seen.add(k) && secs.push(x);
  }
  const r = f.flow?.ratings ?? 0;
  return [flags, r ? pct(f.flow.easy) : -1, r ? pct(f.flow.liked) : -1, r ? pct(f.flow.useful) : -1, r, Math.round((f.units ?? 0) * 100), f.lists ?? 0, live ? st.left : 0, secs];
}

/** What a term's page works out about a course: its facts, its seats in words, whose permission it takes, its row. */
function readCourse(c, { facts, permission, live, prelim }) {
  const f = facts(c.code, c.rows) ?? {};
  const open = (f.meets ?? []).filter((m) => m.room);
  const st = stats(c.rows, live, prelim, open.length > 0 && open.every((m) => m.held));
  const ask = PERMISSION[permission(c.code)] ?? '';
  return { f, st, ask, d: rowData(c, f, st, ask, live) };
}

/**
 * The home page's ways into a term: what's asked for most, each with how many courses its page then shows (the same
 * rows, by the same rules). → [{href, label, n}]
 */
export function quickPicks({ term, courses, source, facts, permission = () => '' }) {
  const live = source?.kind === 'live';
  const rows = courses.map((c) => ({ d: readCourse(c, { facts, permission, live, prelim: source?.kind === 'prelim' }).d }));
  return [['easy', 'Easy'], ['online', 'Online'], ['nopre', 'No prereqs'], live && ['open', 'Open seats']]
    .filter(Boolean)
    .map(([k, label]) => ({ href: `/${termSlug(term)}/?${k}`, label, n: rows.filter((r) => matches(r, { ...EMPTY, [k]: 1 })).length }))
    .filter((x) => x.n);
}

/**
 * The page for one term. `have` is Map(term → {soon}) of every term with a page; `courses` termCourses' list;
 * `source` says where the classes came from and when ({kind: 'live'|'prelim'|'od'|'soc'|'wclasses', asOf?, final?}).
 * `permission(code)`: 'D', 'I' or 'A' for a course that takes consent, or an application or audition, that term.
 * `facts(code, rows)`: what coursefacts.mjs works out ({meets, when, needs, flow, units, lists, often, topics}).
 * `rules`: whether Pathways' data is there to read a program's own requirements from ("Your program");
 * `absent`: the codes this season usually has and this term doesn't; `groups`: the lists a course can count toward (coursefacts' categories); `facultyOf(subject)`; `dates`: the term's
 * own ([[name, kind, from, to]], planner.mjs's termDates).
 */
export function termPage({ term, courses, solo = 0, have, source, note = '', titleOf, hrefOf, subjectName, subjectHref = () => null, permission = () => '', facts = () => ({}), absent = [], groups = [], rules = false, facultyOf = () => null, dates = [], builtAt, version }) {
  const name = termName(term);
  const start = yearStartOf(term);
  const live = source?.kind === 'live';
  const prelim = source?.kind === 'prelim';
  const prev = [...have.keys()].filter((t) => Number(t) < Number(term)).sort().at(-1);
  const next = [...have.keys()].filter((t) => Number(t) > Number(term)).sort()[0];
  // (A date alone is that day here, not the evening before.)
  const day = (iso) => (iso ? new Date(/^\d{4}-\d\d-\d\d$/.test(iso) ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' }) : '');
  const from =
    source?.kind === 'live'
      ? `Seats as of ${day(source.asOf ?? builtAt)}, from UW Open Data.`
      : prelim
        ? `Preliminary, from Waterloo’s Schedule of Classes, read ${day(source.asOf)}.`
        : source?.kind === 'od'
          ? source.final
            ? 'Final enrolment, from UW Open Data, read after the term ended.'
            : `From UW Open Data, last read ${day(source.asOf)}.`
          : source?.kind === 'soc'
            ? `Final enrolment, from Waterloo’s Schedule of Classes, read ${day(source.asOf)}.`
            : 'Final enrolment, from WClasses’ copy of Quest. A few short-lived courses may be missing.';
  const subjects = [...new Set(courses.map((c) => /^[A-Z]+/.exec(c.code)[0]))];
  const nav = `<nav class="tm-nav" aria-label="Terms">
  <p>${prev ? `<a href="/${termSlug(prev)}/" rel="prev">← ${esc(termName(prev))}</a>` : ''}${next ? `<a href="/${termSlug(next)}/" rel="next">${esc(termName(next))} →</a>` : ''}</p>
  <p><span class="tm-y">${esc(yearLabel(start))}</span> ${yearLine(start, have, term)}</p>
  <p><a href="/terms/">Every term since 2001</a></p>
</nav>`;
  let body;
  let head = '';
  let ways = [];
  if (!courses.length) {
    const lastYear = shiftTerm(term, -3);
    body = `<header class="cal-head tm-head">
  <h1>${esc(name)} Courses</h1>
  <p class="lede">Not out yet. This page fills in once Waterloo lists ${esc(name)}’s classes.</p>
  ${have.has(lastYear) && !have.get(lastYear).soon ? `<p>What ran a year before: <a href="/${termSlug(lastYear)}/">${esc(termName(lastYear))}</a>.</p>` : ''}
  ${nav}
</header>`;
  } else {
    const has = { nopre: false, rated: false, online: false, ask: false, times: false, often: false };
    const units = new Set();
    const data = [];
    const row = (c, s) => {
      const { f, st, ask, d } = readCourse(c, { facts, permission, live, prelim });
      data.push(d);
      if (ask) has.ask = true;
      if (d[0] & FLAG.noPre) has.nopre = true;
      if (d[4] >= ENOUGH) has.rated = true;
      if (d[8].some((x) => x[1] === 1 || x[1] === 3)) has.online = true;
      if (d[8].some((x) => x[1] === 0 || x[1] === 3)) has.times = true;
      if (d[0] & (FLAG.only | FLAG.rare)) has.often = true;
      if (d[5]) units.add(d[5]);
      const href = hrefOf(c.code, term);
      const code = href ? `<a class="cc" href="${href}">${esc(fmtCode(c.code))}</a>` : `<span class="cc">${esc(fmtCode(c.code))}</span>`;
      const when = f.when || (prelim ? 'Times not posted yet' : '');
      const rated = d[4] ? `Easy ${d[1] < 0 ? '–' : `${d[1]}%`} · liked ${d[2] < 0 ? '–' : `${d[2]}%`} <span class="t">(${d[4].toLocaleString('en-CA')})</span>` : '';
      const topics = f.topics?.length ? `<span class="tm-p">${f.topics.length > 1 ? 'Topics' : 'Topic'}: ${f.topics.slice(0, 3).map(esc).join('; ')}${f.topics.length > 3 ? `<span class="tm-px">; ${f.topics.slice(3).map(esc).join('; ')}</span><i> and ${f.topics.length - 3} more</i>` : ''}</span>` : '';
      const more = [f.needs?.text && esc(f.needs.text), ask && `<b>${ask}</b>`, f.units != null && f.units !== 0.5 && `${f.units.toFixed(2)} units`, f.often?.text && esc(f.often.text), topics].filter(Boolean).join(' · ');
      return `<li>${code}<span class="tm-t">${esc(titleOf(c.code) ?? '')}</span><span class="tm-w">${tagOnline(esc(whole(when)))}</span><span class="tm-s">${[esc(st.text), rated].filter(Boolean).join('<br>')}</span>${more ? `<span class="tm-m">${more}</span>` : ''}</li>`;
    };
    // By faculty, each subject folded: the page is a contents list until something's opened or asked for.
    const byFaculty = new Map(Object.keys(FACULTIES).map((f) => [f, []]));
    for (const s of subjects) (byFaculty.get(facultyOf(s) ?? 'other') ?? byFaculty.get('other')).push(s);
    const faculties = [...byFaculty].filter(([, list]) => list.length);
    const alone = faculties.length === 1;
    const lists = faculties
      .map(([f, list]) => {
        const inner = list
          .map((s) => {
            const mine = courses.filter((c) => c.code.startsWith(s) && /^\d/.test(c.code.slice(s.length)));
            const href = subjectHref(s, start);
            return `<details class="tm-g" id="${esc(s)}" data-f="${f}"><summary><span class="cc">${esc(s)}</span> <span class="tm-sn">${esc(subjectName(s) ?? '')}</span> <span class="t">${mine.length}</span></summary><ul class="tm-l">${mine.map((c) => row(c, s)).join('')}</ul>${href ? `<p class="t"><a href="${href}">${esc(s)} in the ${esc(yearLabel(start))} calendar</a></p>` : ''}</details>`;
          })
          .join('');
        const n = courses.filter((c) => list.includes(/^[A-Z]+/.exec(c.code)[0])).length;
        return `<section class="tm-f${f === 'other' ? '' : ` f-${f}`}" aria-labelledby="f-${f}"><h2 id="f-${f}">${alone ? 'By subject' : FACULTIES[f]} <span class="t">${n.toLocaleString('en-CA')}</span></h2><div class="tm-gs">${inner}</div></section>`;
      })
      .join('\n');
    const when = keyDates(dates, builtAt);
    ways = [has.rated && 'easy', has.online && 'online'].filter(Boolean);
    const panel = filters({ term, has, groups, units: [...units].sort((a, b) => a - b), faculties: faculties.map(([f]) => f).filter((f) => f !== 'other'), live, coming: live || prelim, rules });
    body = split(
      `<header class="cal-head tm-head">
  <h1>${esc(name)} Courses</h1>
  <p class="tm-nav tm-year"><span class="tm-y">${esc(yearLabel(start))}</span> ${yearLine(start, have, term)} <a href="/terms/">Past Terms</a></p>
  ${when ? `<p class="tm-dates tm-side">${when}</p>` : ''}
  ${note || prelim ? `<p class="tm-note">${esc(note || 'Preliminary: this can change until enrolment opens.')}</p>` : ''}
</header>
${panel}`,
      `${topLine({ has, live, count: plural(courses.length, 'course') })}
<section class="tm-res" id="tm-res" aria-labelledby="tm-rh" hidden><ul class="tm-l" id="tm-list"></ul><p><button type="button" id="tm-more" hidden></button></p></section>
<div id="tm-all">
${lists}
${absent.length ? `<details class="tm-g tm-abs" id="absent"><summary><span class="tm-sn">Usually ${LETTER[term[3]] === 'f' ? 'in Fall' : LETTER[term[3]] === 'w' ? 'in Winter' : 'in Spring'}, not ${prelim ? 'listed so far' : 'this time'}</span> <span class="t">${absent.length}</span></summary><p class="t">Still in the calendar, and ran in most of the last four ${parseTerm(term).season} terms. ${prelim ? 'Waterloo can still add them.' : live ? 'Its department knows when one is next on.' : ''}</p><ul class="tm-al">${absent.map((c) => `<li>${hrefOf(c, term) ? `<a class="cc" href="${hrefOf(c, term)}">${esc(fmtCode(c))}</a>` : `<span class="cc">${esc(fmtCode(c))}</span>`} ${esc(titleOf(c) ?? '')}</li>`).join('')}</ul></details>` : ''}
</div>
${live ? `<p class="tm-cart" id="tm-cart" hidden><a href="/timetable/?t=${esc(term)}"></a></p>` : ''}
<div class="tm-foot">
  ${when ? `<p class="tm-dates tm-under">${when}</p>` : ''}
  ${nav}
  <p class="t">${esc(from)}${solo ? ` Not listed: ${plural(solo, 'course')} arranged for one student.` : ''}${live ? ' “All reserved” means every open seat is held for a group; the course’s page says which.' : ''}${has.rated ? ` Ratings from <a href="https://uwflow.com">UW Flow</a>.` : ''}</p>
</div>
<script type="application/json" id="tm-data">${JSON.stringify({ t: term, live: live ? 1 : 0, as: groups.flatMap((g) => g.items.map((x) => [x.id, x.label])), r: data }).replace(/</g, '\\u003c')}</script>`,
    );
    head = `<link rel="stylesheet" href="/terms/app.css?v=${version}">\n<script type="module" src="/terms/app.js?v=${version}"></script>`;
  }
  return shell({
    title: `${name} courses | uwloo`,
    description: courses.length ? `Every Waterloo course running in ${name}, ${courses.length.toLocaleString('en-CA')} in all${ways.length ? `. Filter by ${ways.join(' or ')}` : ''}.` : `Waterloo courses in ${name}: not out yet.`,
    path: `/${termSlug(term)}/`,
    body,
    head,
    builtAt,
    version,
  });
}

// The dates that decide things while choosing, by the name Waterloo gives each: the term page's label for it, and the
// home page's sentence. (A drop by the first of the two without one leaves nothing on the record; by the second, a WD.
// The home page says when each mark is given instead: nextDates.)
const DATES = [
  [/^Course Selection Period$/i, 'Course selection', (a, b) => `Course selection is ${a} to ${b}.`],
  [/^Add Period begins/i, 'Open enrolment from', (a) => `Open enrolment starts ${a}.`],
  [/^Classes begin$/i, 'Classes start', (a) => `Classes start ${a}.`],
  [/^Add Period ends$/i, 'Last day to add', (a) => `Last day to add is ${a}.`],
  [/^Last day to drop a class from the academic record$/i, 'Last day to drop without a WD'],
  [/^Drop with WD ends$/i, 'Last day to drop with a WD'],
  [/^Final examinations$/i, 'Exams', (a, b) => `Exams are ${a} to ${b}.`],
];
const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).replace('.', '');
/** Those of a term's dates that are still to come (or on now): [[label, sentence, from, to]], soonest first. */
function toCome(dates, now) {
  const today = now.toISOString().slice(0, 10);
  return DATES.map(([re, label, say]) => {
    const d = (dates ?? []).find((x) => re.test(x[0]));
    return d && d[3] >= today ? [label, say, d[2], d[3]] : null;
  })
    .filter(Boolean)
    .sort((a, b) => a[3].localeCompare(b[3]));
}
/** "Classes start Jan 11 · Last day to add Jan 22 · …", for a term's own page. */
export const keyDates = (dates, now = new Date()) =>
  toCome(dates, now)
    .map(([label, , a, b]) => `<span>${esc(label)} <b>${esc(shortDate(a))}${b !== a ? ` to ${esc(shortDate(b))}` : ''}</b></span>`)
    .join(' ');
/**
 * The next four in words, for the home page, with when a dropped course is marked WD (it stays on the record, out of the
 * average) and when WF (it counts as 32): "Classes start Jan 11. Last day to add is Jan 22. WD: Jan 30 to Mar 29. WF: …".
 */
export function nextDates(dates, now = new Date()) {
  const day = (name) => (dates ?? []).find((x) => x[0].toLowerCase() === name)?.[2];
  const marks = ['WD', 'WF']
    .map((m) => [m, (a, b) => `${m}: ${a} to ${b}.`, day(`drop with ${m.toLowerCase()} begins`), day(`drop with ${m.toLowerCase()} ends`)])
    .filter(([, , a, b]) => a && b && b >= now.toISOString().slice(0, 10));
  const next = [...toCome(dates, now).filter(([, say]) => say), ...marks].sort((a, b) => a[3].localeCompare(b[3])).slice(0, 4);
  if (next[3]?.[0] === 'WD') next.pop(); // (one of the two on its own says half of it)
  return next.map(([, say, a, b]) => say(shortDate(a), shortDate(b))).join(' ');
}

/** /terms/: every term since Fall 2001 that has a list of its courses, an academic year a line, newest first. */
export function termsPage({ have, now = null, builtAt, version }) {
  const starts = [...new Set([...have.keys()].map(yearStartOf))].sort((a, b) => b - a);
  const body = split(
    `<header class="cal-head"><h1>Past Terms</h1>
  <p>Every course that ran, back to Fall 2001.</p>
  ${now ? `<p class="plan-link"><a href="${esc(now.href)}">${esc(now.name)} courses</a></p>` : ''}
</header>`,
    `<ul class="tm-years">${starts.map((y) => `<li><span class="tm-y">${esc(yearLabel(y))}</span> ${yearLine(y, have, null)}</li>`).join('')}</ul>`,
  );
  return shell({
    title: 'Past Terms: every course that ran | uwloo',
    description: 'Every Waterloo course that ran in each term since Fall 2001.',
    path: '/terms/',
    body,
    builtAt,
    version,
  });
}

/** The terms to give pages: every term with courses, and the rest of the academic year of the latest one. */
export function termsWithPages(withCourses) {
  const have = new Map();
  const sorted = [...withCourses].sort();
  for (const t of sorted) have.set(t, { soon: false });
  const last = sorted.at(-1);
  if (last) for (const t of termRange(shiftTerm(last, 1), yearTerms(yearStartOf(last))[2])) have.set(t, { soon: true });
  return have;
}
