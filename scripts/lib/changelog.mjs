// The changelog's pages and notes, from scripts/lib/changes.mjs's comparisons:
//   /changes/            every calendar year uwloo can compare, with what changed in each
//   /changes/2627/       one year against the one before it, by faculty and subject
//   a subject page's "Changed in 2026–27" list, a course page's note and its list of calendar versions.
import { kindOf, phrases } from './changes.mjs';
import { FACULTY_NAMES } from './opendata.mjs';
import { split, stacks } from './layout.mjs';
import { giveNote, shell } from './render.mjs';
import { esc, fmtCode, hrefFor, slug } from './requisites.mjs';
import { num } from './fmt.mjs';

const plural = (n, w, many = `${w}s`) => `${num(n)} ${n === 1 ? w : many}`;
const byCode = (a, b) => a.code.localeCompare(b.code, 'en', { numeric: true });
const REGISTRAR = 'https://uwaterloo.ca/academic-calendar-curriculum-management-resources/curriculum-management/undergraduate-studies-academic-calendar';
const SUC = 'https://uwaterloo.ca/secretariat/undergraduate-council-agenda-minutes';
const FACULTY_ORDER = ['mat', 'eng', 'sci', 'hea', 'env', 'art'];
const and = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
// A calendar is published in April and takes effect on September 1 (diff.pending, set by the build: published,
// not in effect yet). Until then its changes are still to come.
const effective = (cat) => `September 1, ${cat.start}`;
const when = (d) => (d.pending ? ` (in effect ${effective(d.to)})` : '');

/** A code as a link to its page (a gone one to the page that says where it went), or plain. */
const codeLink = (known) => (code) => {
  const href = hrefFor(known, code);
  return href ? `<a class="cc" href="${href}">${esc(fmtCode(code))}</a>` : `<span class="cc">${esc(fmtCode(code))}</span>`;
};

/** An entry's phrases as HTML, codes linked. */
export const entryWords = (e, known) => phrases(e, (c) => `\u0000${c}\u0000`)
  .map((p) => p.split('\u0000').map((bit, i) => (i % 2 ? codeLink(known)(bit) : esc(bit))).join(''))
  .join('; ');
/** The same as plain text: "0.50 units (was 1.00); no longer also GEOG 416". */
export const entryText = (e) => phrases(e, fmtCode).join('; ');

/** What a year's comparison can't say, in a sentence (see changes.mjs). */
function caveat(d) {
  const from = kindOf(d.from);
  const to = kindOf(d.to);
  const od = (cat) => `${esc(cat.label)} here is Waterloo’s course catalog from UW Open Data, standing in for a calendar uwloo can’t read`;
  if (from === 'opendata' && to === 'opendata') return `Both years are Waterloo’s course catalog from UW Open Data, standing in for calendars uwloo can’t read: it has no units, so unit changes can’t show.`;
  if (from === 'opendata') return `${od(d.from)}. It lists courses the calendar didn’t print and has no units, so this year shows only what’s sure: codes that changed (the registrar’s course ID says so) and titles.`;
  if (to === 'opendata') return `${od(d.to)}.`;
  if (from !== to) return `${esc(d.from.label)} is the old calendar and ${esc(d.to.label)} the new one, which write requisites differently, so requisite changes can’t show for this year. Units, codes, titles, cross-listings and consent to enrol can.`;
  return '';
}
const SKIPPED = { units: 'units', consent: 'consent to enrol', listings: 'cross-listings', titles: 'titles', requisites: 'requisites', courses: 'which courses are new or gone' };
/** The kinds of change a year leaves out because the two years' data didn't line up (changes.mjs's skipped). */
const skippedNote = (d) => (d.skipped?.length ? `Not compared for this year: ${and(d.skipped.map((s) => SKIPPED[s.kind]))}. The two calendars’ data didn’t line up there (far more differences than a calendar changes in a year), so uwloo doesn’t show them as changes.` : '');

/** "12 new courses, 5 renumbered, 9 gone, 3 worth different units, …": only what the year has. */
export function statWords(d) {
  const s = d.stats;
  return [
    s.units && `${plural(s.units, 'course')} worth different units`,
    s.listings && `${plural(s.listings, 'cross-listing')} added or dropped`,
    s.renumbered && `${plural(s.renumbered, 'code')} renumbered`,
    s.gone && `${plural(s.gone, 'course')} gone`,
    s.new && `${plural(s.new, 'new course')}`,
    s.consent && `consent to enrol added or dropped for ${plural(s.consent, 'course')}`,
    s.named && `${plural(s.named, 'course')} renamed`,
    s.reqs && `${plural(s.reqs, 'course')} with requisites changed`,
  ].filter(Boolean);
}

/** One course's line. The id is the code, so /changes/2627/#AVIA416 lands on it. */
function line(e, known, { id = true } = {}) {
  const tag = e.state === 'gone' ? (e.how ? 'moved' : 'gone') : e.state === 'new' ? (e.was || e.of ? 'moved' : 'new') : e.units || e.lost ? 'key' : '';
  // What the filter box finds a line by: its code, title and words, and "new" or "gone" for a course that is (a
  // code that changed is "renumbered", not gone).
  const kind = tag === 'new' || tag === 'gone' ? tag : tag === 'moved' ? (e.how === 'listing' || e.of ? 'listing' : 'renumbered code') : 'changed';
  const search = `${e.code} ${fmtCode(e.code)} ${e.subject} ${e.title} ${e.state === 'gone' && !e.how ? '' : entryText(e)} ${kind}`.toLowerCase();
  // "new" and "gone" are said by the tag alone.
  const words = (e.state === 'new' && !e.was && !e.of && phrases(e).length === 1) || (e.state === 'gone' && !e.how) ? '' : entryWords(e, known);
  return `<li${id ? ` id="${esc(e.code)}"` : ''}${tag ? ` class="${tag}"` : ''} data-s="${esc(search)}">${codeLink(known)(e.code)} <span class="ct">${esc(e.title)}</span> <span class="cw">${words}</span></li>`;
}

/** A course whose requisites changed and nothing else: these share one line in a subject's list. */
const reqsOnly = (e) => e.state === 'same' && e.reqs && !e.units && !e.gained && !e.lost && !e.named && !e.consent;
/**
 * A subject's changes as list items: a line for each course with something to say, then the courses whose
 * requisites changed and nothing else on one line (a calendar that adds a plan to "Enrolled in…" touches every
 * course of a subject: 85 of AFM's in 2026–27). Each code keeps its anchor and says which part changed in its tip.
 */
function lines(list, known, { id = true } = {}) {
  const quiet = list.filter(reqsOnly);
  const rows = list.filter((e) => !reqsOnly(e)).map((e) => line(e, known, { id }));
  if (!quiet.length) return rows.join('');
  const link = codeLink(known);
  const one = (e) => link(e.code).replace(/^<(a|span) /, (m, tag) => `<${tag} ${id ? `id="${esc(e.code)}" ` : ''}title="${esc(`${e.title}: ${entryText(e)}`)}" `);
  const search = `${quiet.map((e) => `${e.code} ${fmtCode(e.code)}`).join(' ')} requisites prerequisites corequisites antirequisites changed`.toLowerCase();
  return `${rows.join('')}<li class="reqs" data-s="${esc(search)}"><span class="ct">Requisites changed${rows.length ? ', nothing else' : ''}</span> <span class="cw">${quiet.map(one).join(', ')}</span></li>`;
}

/** The years as links, the one shown marked. */
const yearsNav = (diffs, active) =>
  `<nav aria-label="Calendar year"><ul class="years">${[...diffs]
    .reverse()
    .map((d) => `<li><a href="/changes/${d.to.yearCode}/"${d === active ? ' aria-current="page"' : ''}>${esc(d.to.label)}</a></li>`)
    .join('')}<li><a href="/changes/">All years</a></li></ul></nav>`;

/**
 * /changes/2627/: one calendar against the one before. The changes that can cost credit first (units, a listing
 * dropped), then every course by faculty and subject, with a filter box.
 * names: subject → its name; facultyOf: subject → 'mat' | 'eng' | … | null; known: the site's linker.
 */
export function changesYearPage({ diff: d, diffs, names = () => null, facultyOf = () => null, known, builtAt, version }) {
  const all = [...d.items.values()].sort(byCode);
  const key = all.filter((e) => e.units || e.lost || e.how === 'listing');
  const bySubject = new Map();
  for (const e of all) {
    if (!bySubject.has(e.subject)) bySubject.set(e.subject, []);
    bySubject.get(e.subject).push(e);
  }
  const subjects = [...bySubject.keys()].sort();
  const groups = [...FACULTY_ORDER, null]
    .map((f) => ({ f, name: f ? FACULTY_NAMES[f] : 'Other subjects', subjects: subjects.filter((s) => (facultyOf(s) ?? null) === f) }))
    .filter((g) => g.subjects.length);
  const one = groups.length === 1 && !groups[0].f; // no faculties to go by (a build without Open Data): one list
  const subjectHtml = (s) => {
    const list = bySubject.get(s);
    const page = d.to.pageSubjects?.has(s) ? `/${d.to.yearCode}/${slug(s)}/` : null;
    const name = names(s);
    return `<section class="chg-subj" id="${esc(s)}"><h3>${page ? `<a class="cc" href="${page}">${esc(s)}</a>` : `<span class="cc">${esc(s)}</span>`} ${name && name !== s ? esc(name) : ''} <span class="t">${list.length}</span></h3><ul class="chg">${lines(list, known)}</ul></section>`;
  };
  const stats = statWords(d);
  const note = [caveat(d), skippedNote(d)].filter(Boolean).join(' ');
  const body = split(
    `<header class="cal-head">
  <h1>What ${d.pending ? 'Changes' : 'Changed'} in ${esc(d.to.label)}</h1>
  <p>The ${esc(d.to.label)} Undergraduate Calendar against ${esc(d.from.label)}, course by course${stats.length ? `: ${stats.join(', ')}.` : '. Nothing that uwloo compares changed.'}</p>
  ${d.pending ? `<p><b class="chg-next">Published, in effect ${effective(d.to)}</b> <span class="t">Until then ${esc(d.from.label)} is the calendar in force.</span></p>` : ''}
  ${yearsNav(diffs, d)}
</header>
${note ? `<p class="t chg-note">${note}</p>` : ''}
${all.length ? `<div class="pfilter"><label for="cf">Filter</label><input id="cf" type="search" placeholder="geog, 416, units, new, gone…" autocomplete="off" spellcheck="false"></div>
<nav class="tm-jump chg-jump" aria-label="Subjects">${groups.flatMap((g) => g.subjects).sort().map((s) => `<a href="#${esc(s)}">${esc(s)}</a>`).join(' ')}</nav>` : ''}`,
    `${
  key.length
    ? `<section aria-labelledby="key-h"><h2 id="key-h">Check these against your plan</h2>
<p class="t">Courses worth a different number of units, or no longer listed under one of their subjects. If your plan counts one, ask your advisor how it counts for you: which calendar’s rules you follow depends on when you started.</p>
<ul class="chg chg-key">${key.map((e) => line(e, known, { id: false })).join('')}</ul></section>`
    : ''
}
${all.length ? `<h2 id="all-h">Every change, by subject</h2>
${groups.map((g) => `<section class="chg-fac${g.f ? ` f-${g.f}` : ''}">${one ? '' : `<h2 class="chg-fach">${esc(g.name)}</h2>`}${g.subjects.map(subjectHtml).join('')}</section>`).join('\n')}
<p class="none" id="cnone" hidden>No change matches.</p>` : ''}
<p class="t chg-foot">Compared by uwloo from the calendars themselves; the <a href="/${d.to.yearCode}/">${esc(d.to.label)} calendar</a> is the authority. A course’s own page lists every calendar it’s been in. <a href="/changes/">How this is made, and other years</a>.</p>
<p class="t chg-data">This page as data: <a href="/changes/${d.to.yearCode}.json">${d.to.yearCode}.json</a> · <a href="/changes/#data-h">what’s in it</a></p>`,
  ) + `
${all.length ? `<script type="module">
const box = document.getElementById('cf');
const items = [...document.querySelectorAll('.chg-key li, .chg-subj li')];
const jumps = new Map([...document.querySelectorAll('.chg-jump a')].map((a) => [a.getAttribute('href').slice(1), a]));
const first = document.querySelector('.chg-key')?.parentElement;
const apply = () => {
  const words = box.value.toLowerCase().split(/\\s+/).filter(Boolean);
  for (const li of items) li.hidden = !words.every((w) => li.dataset.s.includes(w));
  const none = (el) => ![...el.querySelectorAll('li')].some((li) => !li.hidden);
  if (first) first.hidden = none(first);
  for (const s of document.querySelectorAll('.chg-subj')) {
    s.hidden = none(s);
    if (jumps.has(s.id)) jumps.get(s.id).hidden = s.hidden;
  }
  for (const f of document.querySelectorAll('.chg-fac')) f.hidden = none(f);
  document.getElementById('cnone').hidden = items.some((li) => !li.hidden);
};
box.addEventListener('input', apply);
// /changes/2627/?q=geog starts filtered.
const q = new URLSearchParams(location.search).get('q');
if (q) { box.value = q; apply(); }
</script>` : ''}`;
  return shell({
    title: `What ${d.pending ? 'changes' : 'changed'} in the ${d.to.label} calendar | uwloo`,
    description: `Every course that changed between Waterloo’s ${d.from.label} and ${d.to.label} Undergraduate Calendars: units, cross-listings, new codes, courses gone, titles and requisites, by subject.`,
    path: `/changes/${d.to.yearCode}/`,
    body,
    builtAt,
    version,
  });
}

/** /changes/: every year compared, newest first, and how to read it. */
export function changesIndexPage({ diffs, builtAt, version }) {
  const rows = [...diffs]
    .reverse()
    .map((d) => {
      const stats = statWords(d);
      return `<li><a href="/changes/${d.to.yearCode}/">${esc(d.to.label)}</a>${d.pending ? ` <b class="chg-next">in effect ${effective(d.to)}</b>` : ''} <span class="t">against ${esc(d.from.label)}: ${stats.length ? stats.join(', ') : 'nothing uwloo compares changed'}</span></li>`;
    })
    .join('');
  const body = split(
    `<header class="cal-head">
  <h1>Calendar Changes</h1>
  <p>What changed in each Undergraduate Calendar, course by course: units, cross-listings, codes, titles, requisites and consent to enrol.</p>
  ${giveNote('Pivot earlier, you can now email your advisor w/o making a silly mistake in cross-listings and requisites <img class="emoji" src="/img/loudly-crying-face.svg" alt="😭" width="20" height="20">')}
</header>
<ul class="plinks chg-years">${rows}</ul>`,
    stacks(
      `<section aria-labelledby="how-h"><h2 id="how-h">How to use it</h2>
<p>Waterloo publishes next year’s calendar <a href="${REGISTRAR}">each April</a>, and it takes effect on September 1. A course can come out of it worth fewer units, without one of its codes, or gone. Which calendar’s rules you follow depends on when you started or declared your plan (your advisor can confirm), so a change like that is worth raising well before the term you planned the course for.</p>
<p><a href="/pathways/">Pathways</a> checks your own plan against these changes: it flags a course in your grid, or one your plans name, that changed since the calendar you follow. Each course’s page says what changed in every calendar it’s been in.</p>
<p class="t">uwloo compares the calendars itself, each year against the one before. Changes are approved months earlier at the <a href="${SUC}">Senate Undergraduate Council</a>, whose agendas are public but run to thousands of pages. The calendar is the authority; this is a reading aid.</p>
</section>`,
      `<section aria-labelledby="data-h"><h2 id="data-h">As data</h2>
<p>Each year’s changes are a JSON file too, free to use in whatever you’re building: ${[...diffs].reverse().map((d) => `<a href="/changes/${d.to.yearCode}.json">${esc(d.to.label)}</a>`).join(', ')}. <a href="/changes/index.json">index.json</a> lists them.</p>
<p>One entry per course that changed:</p>
<ul class="chg-fields">
<li><code>code</code>, <code>subject</code>, <code>title</code>, and <code>page</code>, the course’s page here</li>
<li><code>change</code>: <code>new</code>, <code>gone</code> or <code>changed</code></li>
<li>A new code: <code>was</code>, the codes the course had before; <code>listing_of</code>, the course it’s another listing of</li>
<li>A code that’s gone: <code>now</code>, the codes it carries on under; <code>how</code>, <code>renumbered</code> or <code>listing</code> (its other listing stays)</li>
<li><code>basis</code>, how uwloo knows a renumbered course is the same one: <code>course id</code>, <code>formerly</code> (the new course says so) or <code>title</code> (the same title, and the same number or subject: an inference, so check it)</li>
<li><code>units</code>: before and after; <code>consent</code>: whose consent it took to enrol, before and after (<code>department</code>, <code>instructor</code> or <code>null</code>); <code>title_was</code>; <code>listings_gained</code> and <code>listings_lost</code>; <code>requisites_changed</code>: which of <code>pre</code>, <code>co</code>, <code>anti</code></li>
</ul>
<p class="t">The file’s <code>from</code> and <code>to</code> name the two calendars and how each one’s records were made, and <code>compares</code> says whether new and gone courses, and requisites, compare between them at all: across the 2021–22 and 2022–23 calendars they don’t. Unofficial, like the page.</p>
</section>`,
    ),
  );
  return shell({
    title: 'Calendar Changes: what changed each year | uwloo',
    description: 'What changed in each University of Waterloo Undergraduate Calendar: courses worth different units, cross-listings dropped, codes renumbered, courses new and gone, by subject and faculty.',
    path: '/changes/',
    body,
    builtAt,
    version,
  });
}

/** A subject page's "Changed in 2026–27": this subject's courses in that year's comparison. */
export function subjectChangesSection(d, subject, known) {
  if (!d) return '';
  const list = [...d.items.values()].filter((e) => e.subject === subject).sort(byCode);
  // Nothing for this subject: still one line to the year's changes.
  if (!list.length) return `<p class="chg-link t">Nothing uwloo compares ${d.pending ? 'changes' : 'changed'} for ${esc(subject)} in ${esc(d.to.label)}. <a href="/changes/${d.to.yearCode}/">What ${d.pending ? 'changes' : 'changed'} in other subjects</a></p>`;
  return `<section class="subj-chg" aria-labelledby="sc-h"><details${list.length <= 6 ? ' open' : ''}><summary><h2 id="sc-h">${d.pending ? 'Changing' : 'Changed'} in ${esc(d.to.label)}</h2> <span class="t">${plural(list.length, 'course')}, against ${esc(d.from.label)}</span></summary>
<ul class="chg">${lines(list, known, { id: false })}</ul>
<p class="t"><a href="/changes/${d.to.yearCode}/#${esc(subject)}">Every subject’s ${esc(d.to.label)} changes</a></p></details></section>`;
}

/**
 * "What changed in 2026–27", with the year's numbers: the line a year's own page carries, and the home page.
 */
export function yearChangesLink(d, most = 4) {
  if (!d) return '';
  const stats = statWords(d);
  return `<p class="chg-link"><a href="/changes/${d.to.yearCode}/">What ${d.pending ? 'changes' : 'changed'} in ${esc(d.to.label)}</a> <span class="t">against ${esc(d.from.label)}: ${stats.length ? `${stats.slice(0, most).join(', ')}${stats.length > most ? ', and more' : ''}` : 'nothing uwloo compares'}</span></p>`;
}

/** Whether a change is one a plan can feel: units, a code lost or dropped, a code that changed, a course gone. */
const felt = (e) => Boolean(e.units || e.lost || e.was || e.state === 'gone');

/**
 * A program page's list of its own courses that the newest calendar changed (codes: the courses it names), the
 * ones a plan can feel. With none, one line that says so and links the year.
 */
export function programChangesSection(d, codes, known, most = 8) {
  if (!d) return '';
  const year = `<a href="/changes/${d.to.yearCode}/">${d.pending ? 'What changes' : 'What changed'} in ${esc(d.to.label)}</a>`;
  const list = [...new Set(codes)].map((c) => d.items.get(c)).filter((e) => e && felt(e)).sort(byCode);
  if (!list.length) return `<p class="chg-link t">None of the courses it names ${d.pending ? 'changes' : 'changed'} units or codes in ${esc(d.to.label)}. ${year}</p>`;
  return `<section class="subj-chg" aria-labelledby="pc-h"><h2 id="pc-h">${plural(list.length, 'course')} it names ${d.pending ? (list.length === 1 ? 'changes' : 'change') : 'changed'} in ${esc(d.to.label)}</h2>${d.pending ? `<p class="t">In effect ${effective(d.to)}.</p>` : ''}
<ul class="chg">${list.slice(0, most).map((e) => line(e, known, { id: false })).join('')}</ul>
<p class="t">${list.length > most ? `And ${list.length - most} more. ` : ''}${year} <span class="t">· A plan follows the calendar of the year you started or declared it: ask your advisor how a changed course counts for you.</span></p></section>`;
}

/**
 * A course page's note on what changed, from the comparisons into and out of the calendar shown.
 *   into: its entry in the comparison that ends at this calendar; out: in the one that starts from it (gone);
 *   next: in the comparison into a calendar that isn't in effect yet.
 */
export function courseChangeNote({ code, into, intoDiff, out, outDiff, next, nextDiff, known }) {
  const bits = [];
  const more = (d) => ` <a href="/changes/${d.to.yearCode}/#${esc(code)}">${esc(d.to.label)} changes</a>`;
  if (out?.state === 'gone') {
    const where = out.how === 'renumbered' ? `It’s now ${out.to.map(codeLink(known)).join(' and ')}.` : out.how === 'listing' ? `The course carries on as ${out.to.map(codeLink(known)).join(' and ')}: this listing of it was dropped.` : '';
    bits.push(`<p class="chg-note"><b>${outDiff.pending ? 'Leaves' : 'Left'} the calendar in ${esc(outDiff.to.label)}${when(outDiff)}.</b>${where ? ` ${where}` : ''}${more(outDiff)}</p>`);
  }
  if (next && nextDiff) {
    const words = next.state === 'gone' ? (next.how ? entryWords(next, known) : 'it leaves the calendar') : entryWords(next, known);
    bits.push(`<p class="chg-note"><b>Changing in ${esc(nextDiff.to.label)}</b> (in effect September 1, ${nextDiff.to.start}): ${words}.${more(nextDiff)}</p>`);
  }
  if (into && (into.state === 'same' || into.was || into.of)) bits.push(`<p class="chg-note"><b>${intoDiff.pending ? 'Changing' : 'Changed'} in ${esc(intoDiff.to.label)}${when(intoDiff)}:</b> ${entryWords(into, known)}.${more(intoDiff)}</p>`);
  else if (into?.state === 'new' && intoDiff.to.status !== 'future') bits.push(`<p class="chg-note"><b>New in ${esc(intoDiff.to.label)}${when(intoDiff)}.</b>${more(intoDiff)}</p>`);
  return bits.join('\n');
}

/** For a page of a course that's in no calendar uwloo builds pages from: where it went, when a comparison knows. */
export function carriedOnNote(code, gone, known) {
  if (!gone?.entry.how) return '';
  const e = gone.entry;
  const where = e.how === 'renumbered' ? `It became ${e.to.map(codeLink(known)).join(' and ')}` : `The course carried on as ${e.to.map(codeLink(known)).join(' and ')} (this listing of it was dropped)`;
  return `<p class="chg-note">${where} in ${esc(gone.diff.to.label)}. <a href="/changes/${gone.diff.to.yearCode}/#${esc(code)}">${esc(gone.diff.to.label)} changes</a></p>`;
}
