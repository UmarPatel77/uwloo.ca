// Every course with a class in a term, one page a term, for every term since Fall 2001:
//   /2627f/ Fall 2026, /2627w/ Winter 2027, /2627s/ Spring 2027 (the academic year, then the term's letter).
// /f26/, /w27/ and /s27/ (how a term is usually written) lead to the same pages, and the header's box takes them.
//
// Where a term's classes come from, newest first: UW Open Data at build time for the term in progress and the
// next (seats as of that day), the weekly saved copy of Open Data from Fall 2025 on (data/terms-od), and
// WClasses' copy of Quest from Fall 2001 to Spring 2026 (data/schedules). A course only by individual
// arrangement (sections of one seat) is counted apart, not listed.
import { esc, slug } from './requisites.mjs';
import { parseTerm, shiftTerm, termFrom, termName, termRange, termShort, yearLabel } from './terms.mjs';
import { split } from './layout.mjs';
import { shell } from './render.mjs';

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

/** Main-section rows of one course's Open Data sections (toSection's shape), as data/schedules keeps them. */
function liveRows(sections) {
  const MAIN = ['LEC', 'SEM', 'LAB', 'STU', 'CLN', 'PRJ', 'RDG', 'TST'];
  const kind = MAIN.find((k) => sections.some((s) => s.comp === k)) ?? sections[0]?.comp;
  return sections.filter((s) => s.comp === kind).map((s) => [`${s.comp} ${s.sec}`, s.cap ?? null, s.enrl ?? null, '', '', '']);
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
  for (const [code, list] of Object.entries(live ?? {})) if (list.length) add(code, liveRows(list));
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
 * fall, say). WClasses has little before 2004, and mostly missed Fall 2024.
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
/** "4 lectures · 412 of 450 seats filled", and with seats as of today "· 38 open" or "· full". */
function stats(rows, live, prelim = false) {
  const kind = KIND[/^[A-Z]+/.exec(rows[0][0])?.[0]] ?? 'section';
  const n = new Set(rows.map((r) => r[0])).size;
  const cap = rows.reduce((t, r) => t + (Number(r[1]) || 0), 0);
  const tot = rows.reduce((t, r) => t + (Number(r[2]) || 0), 0);
  const open = rows.reduce((t, r) => t + Math.max(0, (Number(r[1]) || 0) - (Number(r[2]) || 0)), 0);
  // (Before enrolment opens there's nobody in them.)
  const seats = cap ? (prelim ? plural(cap, 'seat') : `${tot.toLocaleString('en-CA')} of ${cap.toLocaleString('en-CA')} seats filled`) : '';
  const left = live && cap ? (open ? `${open.toLocaleString('en-CA')} open` : 'full') : '';
  return { text: [plural(n, kind), seats, left].filter(Boolean).join(' · '), open: open > 0 };
}

/** The line of terms on a term page and on /timetable/: "2026–27 Fall · Winter · Spring". */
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

/**
 * The page for one term. `have` is Map(term → {soon}) of every term with a page; `courses` termCourses' list;
 * `source` says where the classes came from and when ({kind: 'live'|'prelim'|'od'|'wclasses', asOf?, final?}).
 * `permission(code)`: 'D', 'I' or 'A' for a course that takes consent, or an application or audition, that term.
 */
export function termPage({ term, courses, solo = 0, have, source, note = '', titleOf, hrefOf, subjectName, subjectHref = () => null, permission = () => '', builtAt, version }) {
  const name = termName(term);
  const start = yearStartOf(term);
  const live = source?.kind === 'live';
  const prelim = source?.kind === 'prelim';
  const prev = [...have.keys()].filter((t) => Number(t) < Number(term)).sort().at(-1);
  const next = [...have.keys()].filter((t) => Number(t) > Number(term)).sort()[0];
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' }) : '');
  const from =
    source?.kind === 'live'
      ? `Seats as of ${day(source.asOf ?? builtAt)}, from UW Open Data. Rebuilt daily.`
      : prelim
        ? `Preliminary, from Waterloo’s Schedule of Classes, read ${day(source.asOf)}. Classes and times can change until enrolment opens.`
        : source?.kind === 'od'
          ? source.final
            ? 'Final enrolment, from UW Open Data, read after the term ended.'
            : `From UW Open Data, last read ${day(source.asOf)}.`
          : 'Final enrolment, from WClasses’ copy of Quest. A course that came and went between the calendars uwloo has may be missing.';
  const subjects = [...new Set(courses.map((c) => /^[A-Z]+/.exec(c.code)[0]))];
  const nav = `<nav class="tm-nav" aria-label="Terms">
  <p>${prev ? `<a href="/${termSlug(prev)}/" rel="prev">← ${esc(termName(prev))}</a>` : ''}${next ? `<a href="/${termSlug(next)}/" rel="next">${esc(termName(next))} →</a>` : ''}</p>
  <p><span class="tm-y">${esc(yearLabel(start))}</span> ${yearLine(start, have, term)}</p>
  <p><a href="/timetable/#terms">Every term since 2001</a></p>
</nav>`;
  let body;
  if (!courses.length) {
    const lastYear = shiftTerm(term, -3);
    body = `<header class="cal-head tm-head">
  <h1>${esc(name)} courses</h1>
  <p class="lede">${esc(name)}’s classes aren’t out yet. This page fills in once UW Open Data has them: the site is rebuilt daily.</p>
  ${have.has(lastYear) && !have.get(lastYear).soon ? `<p>Meanwhile, what ran a year before: <a href="/${termSlug(lastYear)}/">${esc(termName(lastYear))}</a>.</p>` : ''}
  ${nav}
</header>`;
  } else {
    let asked = 0;
    const groups = subjects
      .map((s) => {
        const list = courses.filter((c) => c.code.startsWith(s) && /^\d/.test(c.code.slice(s.length)));
        const href = subjectHref(s, start);
        const head = href ? `<a href="${href}">${esc(s)}</a>` : esc(s);
        const items = list
          .map((c) => {
            const st = stats(c.rows, live, prelim);
            const ask = PERMISSION[permission(c.code)] ?? '';
            if (ask) asked++;
            const lvl = /\d/.exec(c.code.slice(s.length))?.[0] ?? '';
            const href = hrefOf(c.code, term);
            const title = titleOf(c.code) ?? '';
            const code = href ? `<a class="cc" href="${href}">${esc(fmtCode(c.code))}</a>` : `<span class="cc">${esc(fmtCode(c.code))}</span>`;
            return `<li data-l="${Number(lvl) >= 5 ? 5 : lvl}"${live ? ` data-o="${st.open ? 1 : 0}"` : ''}${ask ? ' data-p="1"' : ''}>${code} <span class="tm-t">${esc(title)}</span> <span class="tm-s">${esc(st.text)}${ask ? ` · <b>${ask}</b>` : ''}</span></li>`;
          })
          .join('');
        return `<section class="tm-g" id="${esc(s)}" aria-labelledby="h-${esc(s)}"><h2 id="h-${esc(s)}">${head} <span class="tm-sn">${esc(subjectName(s) ?? '')}</span> <span class="t">${list.length}</span></h2><ul class="tm-l">${items}</ul></section>`;
      })
      .join('\n');
    const levels = [
      ['', 'All'],
      ['1', '100s'],
      ['2', '200s'],
      ['3', '300s'],
      ['4', '400s'],
      ['5', '500s and up'],
    ];
    body = split(
      `<header class="cal-head tm-head">
  <h1>${esc(name)} courses</h1>
  <p class="lede">Every course with a class in ${esc(name)}: ${plural(courses.length, 'course')} in ${plural(subjects.length, 'subject')}.</p>
  <p class="t">${esc(from)}${solo ? ` Not listed: ${plural(solo, 'course')} by individual arrangement only (one student each).` : ''}</p>
  ${note ? `<p class="tm-note">${esc(note)}</p>` : ''}
  ${live ? `<p><a href="/timetable/?t=${esc(term)}">Plan a timetable for ${esc(name)}</a></p>` : ''}
  ${nav}
</header>
<div class="tm-find" data-tm hidden>
  <label for="tm-q">Find a course</label>
  <input id="tm-q" type="search" placeholder="cs 2, linear algebra, …" autocomplete="off" autocapitalize="none" spellcheck="false">
  <div class="tm-lv" role="group" aria-label="Level">${levels.map(([v, l]) => `<button type="button" data-lv="${v}" aria-pressed="${v === ''}">${l}</button>`).join('')}${live ? '<label class="tm-open"><input type="checkbox" id="tm-open"> Open seats only</label>' : ''}${asked ? '<label class="tm-open"><input type="checkbox" id="tm-free"> No permission needed</label>' : ''}</div>
  <p class="t" id="tm-n" aria-live="polite"></p>
</div>
<p class="tm-jump">${subjects.map((s) => `<a href="#${esc(s)}">${esc(s)}</a>`).join(' ')}</p>`,
      groups,
    );
  }
  return shell({
    title: `${name} courses | uwloo`,
    description: courses.length ? `All ${courses.length.toLocaleString('en-CA')} Waterloo courses with a class in ${name}, by subject, with sections and seats.` : `Waterloo courses in ${name}: not out yet.`,
    path: `/${termSlug(term)}/`,
    body,
    builtAt,
    version,
  });
}

/** "Every course in a term" for /timetable/: a line an academic year, newest first. */
export function termsIndex(have) {
  if (!have.size) return '';
  const starts = [...new Set([...have.keys()].map(yearStartOf))].sort((a, b) => b - a);
  return `<section class="tm-idx" id="terms" aria-labelledby="terms-h">
  <h2 id="terms-h">Every course in a term</h2>
  <p class="t">What ran each term since Fall 2001, by subject, with sections and seats.</p>
  <ul class="tm-years">${starts.map((y) => `<li><span class="tm-y">${esc(yearLabel(y))}</span> ${yearLine(y, have, null)}</li>`).join('')}</ul>
</section>`;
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
