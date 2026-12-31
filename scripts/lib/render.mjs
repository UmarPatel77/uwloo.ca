import { codeRun, esc, fmtCode, hrefFor, linkCodes, needsLine, renderNeeds, renderTree, sanitize, slug, treeCodes } from './requisites.mjs';
import { CALENDAR_PAGE, GRAD_CALENDAR_PAGE, calendarCourseUrl } from './kuali.mjs';
import { FACULTY_NAMES } from './opendata.mjs';
import { parseTerm, SEASONS, shiftTerm, termFrom, termName, termShort, yearLabel } from './terms.mjs';
import { dateFmt } from './fmt.mjs';
import { linkNote, noteEmails, noteRules } from './classes.mjs';
import { consentLine, contactFor, permissionSection, termConsent, termConsentWords, termLine, WHO } from './consent.mjs';
import { split, stacks } from './layout.mjs';
import { onlineIn, onlineTag } from './online.mjs';

export const SITE = 'https://uwloo.ca';
const FONTS = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap';
const QUEST = 'https://quest.pecs.uwaterloo.ca/psc/PB/ACADEMIC/SA/c/NUI_FRAMEWORK.PT_LANDINGPAGE.GBL';
const ARCHIVES = 'https://uwaterloo.ca/academic-calendar/archives';

const fmtUnits = (u) => (u == null ? null : u.toFixed(2));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shortDay = dateFmt({ month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtDate = (iso) => shortDay(new Date(`${iso}T12:00:00Z`));
// Every page carries the same build time: formatted once.
const stampFmt = dateFmt({ dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
const stamps = new Map();
const fmtStamp = (d) => {
  const k = d.getTime();
  if (!stamps.has(k)) stamps.set(k, stampFmt(d));
  return stamps.get(k);
};

// The term people are choosing courses for ({name, href}), which the header's Courses goes to. build.mjs sets it once,
// before any page is made; without it (no class schedule to read) Courses goes to the list of terms.
let NOW = null;
export const setNow = (x) => {
  NOW = x?.href ? x : null;
};
// And the current Undergraduate Calendar's address ("/2627/"), for More's Academic Calendar.
let CALENDAR = null;
export const setCalendar = (code) => {
  CALENDAR = code ? `/${code}/` : null;
};

/** The header's four, and the pages that mark each: what most people come for. */
const NAV = [
  ['Courses', () => NOW?.href ?? '/terms/', /^\/\d{4}[fws]\/$/],
  ['Timetable', () => '/timetable/', /^\/timetable\/$/],
  ['Pathways', () => '/pathways/', /^\/pathways\/$/],
  ['Programs', () => '/programs/', /^\/programs\//],
];
/** Then More: the rest of the site, by what you'd want it for, in a panel that opens under the header where you are. */
const MORE = [
  ['Find', [
    ['/topics/', 'Topics Courses', 'What each section covers this term'],
    ['/terms/', 'Past Terms', 'What ran each Fall, Winter and Spring since 2001'],
    ['/programs/grad/', 'Graduate Programs', 'Master’s and PhDs'],
  ]],
  ['Plan', [
    ['/exchange/', 'Exchange and Transfer', 'Courses Waterloo has accepted before'],
    ['/changes/', 'Calendar Changes', 'What Senate changed this year'],
  ]],
  // (Every year has an address like it: the ones uwloo doesn't have go to Waterloo's own copy.)
  ['Read', [[() => CALENDAR ?? '/#cal-h', 'Academic Calendar', 'Every year since 1963. Try <a href="/6364/">uwloo.ca/6364</a>']]],
  ['uwloo', [['/support/', 'Support uwloo', 'Free, with no ads']]],
];
const A_CALENDAR = /^\/\d{4}\//; // a year's pages, or a graduate term's
const IN_MORE = new RegExp(`${A_CALENDAR.source}|^\\/(?:topics|terms|exchange|cpa|changes|support|about)\\/`);
/** One of them: its name and what's there, all one link; a line with a link of its own goes under the name's instead. */
function menuLine([to, name, what], path = '') {
  const href = typeof to === 'function' ? to() : to;
  const here = path.startsWith(href) ? ' aria-current="page"' : href === CALENDAR && A_CALENDAR.test(path) ? ' aria-current="true"' : '';
  return what.includes('<a ') ? `<a class="alone" href="${href}"${here}>${name}</a><small>${what}</small>` : `<a href="${href}"${here}>${name}<small>${what}</small></a>`;
}
const menuLinks = (path) => MORE.map(([group, links]) => `<div><p>${group}</p>${links.map((x) => menuLine(x, path)).join('')}</div>`).join('');

export function shell({ title, description, path, body, faculty, builtAt, version, head = '', noindex = false }) {
  const nav = NAV.map(([name, href, mine]) => `<a class="nav-plan" href="${href()}"${mine.test(path ?? '') ? ' aria-current="page"' : ''}>${name}${name === 'Timetable' ? '<span class="nav-count" aria-hidden="true"></span>' : ''}</a>`).join('');
  // (A <details>, so it opens without JavaScript; app.js closes it when you tap elsewhere.)
  const menu = `<details class="menu" id="more"><summary class="nav-plan"${IN_MORE.test(path ?? '') ? ' aria-current="true"' : ''}>More</summary><div class="menu-in">${menuLinks(path)}${themeChoices()}</div></details>`;
  return `<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${THEME_BOOT}
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">` : ''}
${path ? `<link rel="canonical" href="${SITE}${esc(path)}">` : ''}
${noindex ? '<meta name="robots" content="noindex">' : ''}
<meta name="theme-color" content="#1d1f22">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="/style.css?v=${version}">
${head}
</head>
<body${faculty ? ` class="f-${faculty}"` : path === '/' ? ' class="home"' : ''}>
<header class="bar">
  <a class="mark" href="/">uwloo</a>
  <nav class="nav" aria-label="Sections">${nav}${menu}</nav>
  <form class="jump" action="/" role="search">
    <label class="vh" for="q">A course code, or what a course is about</label>
    <input id="q" name="q" placeholder="Search courses" autocomplete="off" autocapitalize="none" spellcheck="false">
  </form>
  <span class="give-set">${giveLinks()}${themeButton()}</span>
</header>
<main id="main">
${body}
</main>
<footer>
  <p>Unofficial: the <a href="${CALENDAR_PAGE}">Undergraduate</a> and <a href="${GRAD_CALENDAR_PAGE}">Graduate</a> Calendars have the final say. Classes and seats from <a href="https://openapi.data.uwaterloo.ca/api-docs">UW Open Data</a>. Rebuilt daily; last ${esc(fmtStamp(builtAt).replace(/\.?$/, '.'))}</p>
  <p class="support">uwloo is free and has no ads. If it’s useful to you: <span class="give-set">${giveLinks({ long: true })}</span></p>
</footer>
<script type="module" src="/app.js?v=${version}"></script>
</body>
</html>
`;
}

// ---------------- course page ----------------

function stripHtml(strip, hint, sectionsByTerm, linked = new Set()) {
  if (strip?.length) {
    const cells = strip
      .map((s, i) => {
        // tbd: no class schedule from Open Data. Ahead, it isn't out yet; for a past term, the read came back empty.
        const label = s.state === 'on' ? (s.prelim ? 'on the preliminary schedule' : 'ran') : s.state === 'tbd' ? (s.prelim ? 'not on the preliminary schedule' : s.future || s.now ? 'schedule not published yet' : 'no schedule data') : 'not offered';
        // A term with saved sections (data/schedules) links down to them in "Every term since 2001".
        const abbr = `<abbr title="${esc(termName(s.term))}: ${label}">${esc(termShort(s.term))}</abbr>`;
        return `<li class="${s.state}${s.now ? ' now' : ''}" style="--i:${i}">${linked.has(s.term) ? `<a href="#t${s.term}">${abbr}</a>` : abbr}</li>`;
      })
      .join('');
    const known = strip.filter((s) => s.state !== 'tbd' && !s.future);
    const ran = known.filter((s) => s.state === 'on').length;
    const ahead = strip.filter((s) => s.future);
    const nextBits = ahead.map((s) => {
      const list = sectionsByTerm.find((x) => x.term === s.term)?.list ?? [];
      const on = onlineIn(list);
      const lecs = list.filter((x) => x.comp === 'LEC');
      const n = lecs.length;
      const k = lecs.filter((x) => on.get(x) === 'online').length;
      const how = !k ? '' : k < n ? `, ${k} online` : n > 1 ? ', all online' : ', online';
      const name = termName(s.term);
      if (s.state === 'on') return s.prelim ? `On ${name}’s preliminary schedule.` : n ? `${name} has ${plural(n, 'lecture section')}${how}.` : `It’s on in ${name}.`;
      if (s.state === 'tbd') return s.prelim ? `Not on ${name}’s preliminary schedule.` : `${name} isn’t out yet.`;
      return `Not on in ${name}.`;
    });
    return `<section class="terms" aria-labelledby="terms-h">
  <h2 id="terms-h" class="vh">When it runs</h2>
  <ol class="strip">${cells}</ol>
  <p class="strip-note">${known.length > 1 ? `Filled means it ran: ${ran} of the last ${known.length} terms. ` : ''}${esc(nextBits.join(' '))}</p>
</section>`;
  }
  if (hint) {
    const names = { F: 'Fall', W: 'Winter', S: 'Spring' };
    return `<p class="strip-note">The calendar lists it as offered in ${esc(hint.map((h) => names[h]).join(', '))}.</p>`;
  }
  return '';
}

function meetText(m) {
  const time = m.start && m.end ? `${m.start}–${m.end}` : '';
  const when = m.date ? fmtDate(m.date) : m.days;
  return esc([when, time].filter(Boolean).join(' ')) || '<span class="t">Time to be announced</span>';
}

/**
 * Which topic each section has (topics: that term's, from data/topics): by section number, or the one topic when
 * the course runs as one section. → Map section → topic, and the topics no section claims.
 */
function sectionTopics(list, topics = []) {
  const bySec = new Map();
  const free = [];
  for (const x of topics) {
    const s = x.sec && list.find((s) => x.sec === `${s.comp} ${s.sec}` || (/^\d{3}$/.test(x.sec) && x.sec === s.sec && s.comp === list[0].comp));
    if (s && !bySec.has(s)) bySec.set(s, x);
    else free.push(x);
  }
  const main = list.filter((s) => s.comp === list[0]?.comp);
  if (!bySec.size && free.length === 1 && main.length === 1) bySec.set(main[0], free.pop());
  return { bySec, free };
}

const AT = { G: 'Conrad Grebel', J: 'St. Jerome’s', R: 'Renison', L: 'Laurier', UTD: 'United College', CAMBRIDGE: 'Cambridge campus', STRATFORD: 'Stratford campus', KITCHENER: 'Kitchener campus' };
/**
 * Where a class is taught, from the listing's campus and location ("STJ U"): the first says who offers it, the second
 * where it meets. '' for main campus, for one that's online (it's marked: online.mjs), or when there's no word.
 */
export function placeOf(loc) {
  const [camp = '', at = ''] = String(loc ?? '').split(' ');
  if (/^ONLN/.test(camp)) return '';
  if (camp === 'OFF') return 'Off campus';
  return AT[at] ?? '';
}
/**
 * The other courses a term's class is taught with ("Held With"), when the calendar doesn't list them as the same
 * course: {all: [code]} when every main section has the same ones, else {by: Map section → [code]}.
 */
function heldWith(list, course) {
  const main = list.filter((s) => s.comp === list[0].comp);
  const others = (s) => [...new Set((s.held ?? []).map((h) => h.split(' ')[0]))].filter((c) => c !== course.code && !course.crossListed.includes(c));
  const sets = main.map(others);
  if (!sets.some((x) => x.length)) return null;
  return sets.every((x) => x.join() === sets[0].join()) ? { all: sets[0] } : { by: new Map(main.map((s, i) => [s, sets[i]])) };
}

const KINDS_OF = { LEC: 'lecture', SEM: 'seminar', LAB: 'lab', STU: 'studio', TUT: 'tutorial', TST: 'test slot', PRJ: 'project', RDG: 'reading', CLN: 'clinic', PRA: 'practicum', ESS: 'essay', FLD: 'field course', WRK: 'work term', DIS: 'discussion' };
/** "4 lectures (1 online), 4 tutorials, 1 test slot": what a folded term holds. */
function kindsText(list) {
  const on = onlineIn(list);
  const by = new Map();
  for (const s of list) by.set(s.comp, [...(by.get(s.comp) ?? []), on.get(s) === 'online']);
  const all = list.every((s) => on.get(s) === 'online');
  const how = (xs) => {
    const k = xs.filter(Boolean).length;
    return all || !k ? '' : ` (${k < xs.length ? `${k} online` : k > 1 ? 'all online' : 'online'})`;
  };
  return `${[...by].map(([k, xs]) => `${plural(xs.length, KINDS_OF[k] ?? k)}${how(xs)}`).join(', ')}${all ? `, ${list.length > 1 ? 'all ' : ''}online` : ''}`;
}

/**
 * One term's sections, with what's true for that term alone: its class note, and the courses it's taught with. fold:
 * a term nobody can get into any more (or can't yet), under its heading until it's asked for.
 */
function sectionsHtml({ term, list, topics = [], notes = [], read = null, prelim = false }, course, known, { fold = false } = {}) {
  const { bySec, free } = sectionTopics(list, topics);
  const tcell = (s) => {
    if (!bySec.size) return '';
    const x = bySec.get(s);
    return `<td class="tp">${x ? (x.u ? `<a href="${esc(x.u)}">${esc(x.t)}</a>` : esc(x.t)) : ''}</td>`;
  };
  const code = (c) => (known.has(c) ? `<a class="cc" href="${hrefFor(known, c)}">${esc(fmtCode(c))}</a>` : `<span class="cc">${esc(fmtCode(c))}</span>`);
  const and = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const held = heldWith(list, course);
  // Sections whose consent differs from each other's say so, each on its row.
  const main = list.filter((s) => s.comp === list[0].comp && s.con);
  const mixed = new Set(main.map((s) => s.con)).size > 1;
  const reserved = list.some((s) => s.reserves?.length);
  const on = onlineIn(list);
  const rows = list
    .map((s) => {
      const pct = s.cap ? Math.min(100, Math.round((100 * (s.enrl ?? 0)) / s.cap)) : 0;
      const seats = prelim
        ? (s.cap ?? '')
        : s.cap != null
          ? `<span class="seats">${s.enrl ?? 0} / ${s.cap}<span class="meter${pct >= 100 ? ' full' : ''}" aria-hidden="true"><i style="width:${pct}%"></i></span></span>`
          : '<span class="t">n/a</span>';
      const holds = (s.reserves ?? []).map(([who, cap, got]) => `<small class="rsv">${esc(who)}: ${prelim || got == null ? cap : `${got} of ${cap}`}</small>`).join('');
      const under = [mixed && WHO[s.con] ? `${WHO[s.con]} consent` : '', held?.by?.get(s)?.length ? `with ${and(held.by.get(s).map(code))}` : ''].filter(Boolean).map((x) => `<small>${x}</small>`).join('');
      const place = placeOf(s.loc);
      const when = s.meets.map(meetText).join('<br>');
      const no = prelim ? 'time not posted yet' : on.get(s) || place ? 'no set time' : s.loc ? 'by arrangement' : 'online or by arrangement';
      return `<tr><td>${esc(s.comp)} ${esc(s.sec)}${on.get(s) ? ` ${onlineTag(on.get(s))}` : ''}${under}</td>${tcell(s)}<td>${s.cls ?? ''}</td><td>${seats}${holds}${prelim || s.free == null ? '' : `<small class="rsv">Unreserved: ${s.free} left</small>`}</td><td>${when ? `${when}${place ? `<small>${esc(place)}</small>` : ''}` : `<span class="t">${place ? `${esc(place)}, ${no}` : no.replace(/^./, (x) => x.toUpperCase())}</span>`}</td></tr>`;
    })
    .join('');
  const grad = Number.parseInt(course.number, 10) >= 600;
  const name = esc(termName(term));
  const from = `<a href="${esc(socUrl(term, course.subject, course.number, grad))}">Schedule of Classes</a>${read ? `, read ${esc(shortDay(new Date(read)))}` : ''}`;
  const src = [
    prelim ? `Preliminary: it can change until enrolment opens. From the ${from}.` : `Seats can be up to 2 days behind <a href="${QUEST}">Quest</a>.${read ? ` Notes from the ${from}.` : ''}`,
    reserved ? 'Small print under the seats: who they’re held for.' : '',
    free.length ? `Topics this term: ${free.map((x) => esc(x.t)).join('; ')} (<a href="#topics-h">which section</a> isn’t posted).` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const head = `<h2 id="sec-${term}">${name} sections${prelim ? ' <span class="t">preliminary</span>' : ''}</h2>`;
  const inner = `${notes.length ? `<div class="cnote"><p class="cnote-h">${name} class note</p>${notes.map((n) => `<p>${linkNote(n, known)}</p>`).join('')}${notes.some((n) => /\bRel(?:ated|\.)? ?[12]\b/i.test(n)) ? '<p class="t">“Related 1” and “Related 2” are what Quest asks for after the lecture, like a tutorial.</p>' : ''}</div>` : ''}
  ${held?.all ? `<p class="held"><b>Taught together with ${and(held.all.map(code))}</b> in ${name}: one class, though the calendar has them as separate courses.</p>` : ''}
  <div class="scroll"><table class="sec">
    <thead><tr><th scope="col">Section</th>${bySec.size ? '<th scope="col">Topic</th>' : ''}<th scope="col">Class</th><th scope="col">${prelim ? 'Seats' : 'Enrolled'}</th><th scope="col">Meets</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
  <p class="t src">${src}</p>`;
  return fold
    ? `<section aria-labelledby="sec-${term}"><details class="fold"><summary>${head} <span class="t">${esc(kindsText(list))}</span></summary>
  ${inner}</details></section>`
    : `<section aria-labelledby="sec-${term}">
  ${head}
  ${inner}
</section>`;
}

const acalUrl = (term, S, N) => `https://acal.fast.uwaterloo.ca/course/${term}/${S}/${N}`;
/** outline.uwaterloo.ca search, in the form the site itself uses: ?q=econ%2520221 (login required). */
export const outlineUrl = (S, N) => `https://outline.uwaterloo.ca/viewer/?q=${String(S).toLowerCase()}%2520${String(N).toLowerCase()}`;
const socUrl = (term, S, N, grad) =>
  `https://classes.uwaterloo.ca/cgi-bin/cgiwrap/infocour/salook.pl?level=${grad ? 'grad' : 'under'}&sess=${term}&subject=${S}&cournum=${N}`;

/**
 * External links for one course in one calendar and term. The Schedule of Classes and Quest only
 * cover recent and upcoming terms, so they're left off for older ones.
 */
function elsewhereLinks(c, cat, term, curTerm, unreviewed) {
  const grad = cat.level === 'grad' || Number.parseInt(c.number, 10) >= 600;
  const calendarName = cat.level === 'grad' ? 'Graduate Calendar' : 'Undergraduate Calendar';
  const recent = Number(term) >= Number(shiftTerm(curTerm, -1));
  return [
    [calendarCourseUrl(cat, c.pid), calendarName, `${cat.label}: the ${cat.status === 'past' ? 'archived' : 'official'} entry`],
    [acalUrl(term, c.subject, c.number), 'Requisite checker', 'Waterloo’s own'],
    recent && [socUrl(term, c.subject, c.number, grad), 'Schedule of Classes', 'Live seats and class notes'],
    recent && [QUEST, 'Quest', 'Instructors and rooms'],
    [outlineUrl(c.subject, c.number), 'Course outlines', 'Past syllabi (UW login)'],
    [`https://uwflow.com/course/${slug(c.code)}`, 'UW Flow', unreviewed ? 'No reviews yet' : 'All the reviews'],
    [`https://wclasses.vercel.app/course?subjectCode=${encodeURIComponent(c.subject.toLowerCase())}&catalogNumber=${encodeURIComponent(c.number)}`, 'WClasses', 'Who taught it before'],
  ].filter(Boolean);
}

/**
 * The undergraduate calendars a course was likely in that uwloo doesn't host (on ucalendar), each as its
 * own uwloo address (/0607/afm322, which goes to that year's ucalendar entry). A short run is listed; a long
 * one folds.
 */
function olderYears(years, code) {
  if (!years.length) return '';
  const items = [...years]
    .sort((a, b) => b - a)
    .map((y) => `<li><a href="/${String(y % 100).padStart(2, '0')}${String((y + 1) % 100).padStart(2, '0')}/${slug(code)}">${esc(yearLabel(y))}</a></li>`)
    .join('');
  const span = years.length === 1 ? yearLabel(years[0]) : `${yearLabel(Math.min(...years))} to ${yearLabel(Math.max(...years))}`;
  const why = 'Each opens that year’s entry on ucalendar.';
  return years.length <= 4
    ? `<p class="t ver-older">On ucalendar: </p><ul class="versions">${items}</ul><p class="t">${why}</p>`
    : `<details class="ver-old"><summary>${esc(span)} <span class="t">on ucalendar, ${years.length} calendars</span></summary><ul class="versions">${items}</ul><p class="t">${why}</p></details>`;
}

/**
 * "Add to your Winter 2027 timetable" (app.js makes it a toggle that saves to this browser's plans). Without
 * JavaScript, a link to the planner with the course added. plan: [{t, n, f, h}] (term, name, first day, has it).
 */
export const BMC = 'https://buymeacoffee.com/umarhq';
export const SPONSORS = 'https://github.com/sponsors/UmarPatel77';
// A heart and a cup, drawn plainly (nobody's logo), so the two read at a glance where there's no room for words. The
// drawings themselves are in style.css: written out on each of the site's pages, they were 50 MB of it.
const icon = (name) => `<i class="give-i i-${name}"></i>`;
/**
 * The two ways to chip in, as a pair of small buttons: GitHub Sponsors and Buy Me a Coffee. In the header of every
 * page (where a phone shows the drawings alone, so each link carries its name for a screen reader and as a tooltip),
 * in the footer, on the home page and on /support/.
 */
// Light or dark. The choice is kept in this browser (uwloo.theme) and put on <html> before the page is drawn, so a
// page never flashes the other colours; with no choice the device's setting decides, as it always has.
export const THEME_BOOT = `<script>try{var t=localStorage.getItem('uwloo.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}</script>`;
/** The header's button: switches to the other of light and dark (app.js). */
export const themeButton = () => `<button type="button" class="theme" data-theme-flip aria-label="Switch between light and dark colours" title="Light or dark">${icon('contrast')}</button>`;
/** The three choices at the end of More: Auto is the device's own setting. The one in force is marked by app.js. */
export const themeChoices = () =>
  `<p class="theme-row">Colours <button type="button" data-theme-set="" aria-pressed="true" title="Same as my device">Auto</button> <button type="button" data-theme-set="light" aria-pressed="false">Light</button> <button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></p>`;

export function giveLinks({ long = false } = {}) {
  return `<a class="give give-gh" href="${SPONSORS}" title="Sponsor uwloo on GitHub" aria-label="Sponsor on GitHub">${icon('heart')}<span>${long ? 'Sponsor on GitHub' : 'Sponsor'}</span></a><a class="give give-bmc" href="${BMC}" title="Buy me a coffee" aria-label="Buy me a coffee">${icon('cup')}<span>Buy me a coffee</span></a>`;
}

/**
 * A line of thanks at the top of a page, with the two ways to chip in after it ("You’re a Genius" on Pathways). It's
 * part of the page's header, so it scrolls away with it: nothing to dismiss. html: the line, already escaped.
 */
export const giveNote = (html) => `<p class="give-note"><span class="give-msg">${html}</span> <span class="give-set">${giveLinks()}</span></p>`;

/** The prompt uwloo began with, word for word, on /support/. */
export const FIRST_PROMPT =
  'uwloo./[2627≥YYyy≥5758]/[subj] uses new course index uwaterloo.ca/academic-calendar/[(under)graduate]-studies/catalog#/courses/ to replicate ucalendar.uwaterloo.ca/[≤2324]/COURSE/course-[SUBJ].html, and uwloo./[subj][ID][suffix] is an updated version of uwflow.com’s outdated requisites and pathways vs acal.fast.uwaterloo.ca/course/[current or 4#’s:Century less 20 + /YY/ + 1stMofTerm]/[subj]/[ID#] and quest.pecs.uW/psc/PB/ACADEMIC/SA/c/NUI_FRAMEWORK.PT_LANDINGPAGE.GBL#:~:text=Class,Search and https://classes.uwaterloo.ca/cgi-bin/cgiwrap/infocour/salook.pl?level=under&sess=[4#’s]&subject=[subj]';

/** /support/: the two ways to chip in, uwloo's very first prompt, and where to say what's iffy. repo: "owner/name" on GitHub. */
export function supportPage({ builtAt, version, repo }) {
  const body = split(
    `<header class="cal-head"><h1>Support uwloo</h1></header>
<p class="give-row"><span class="give-set">${giveLinks({ long: true })}</span></p>`,
    `<section aria-labelledby="first-h"><h2 id="first-h">uwloo’s very First prompt</h2>
<pre class="first-prompt">${esc(FIRST_PROMPT)}</pre>
<p>I think it means something that to perch and fangle, it’s totally okay to come across or pick up/acquire knowledge/perspectives/pronunciations in a different way (this is true for Math textbooks). Also, I hope you have a ‘study room’ so-to-speak where you don’t feel constantly agitated.</p>
<p>I’ve actually cut out coffee I can’t lie, <a href="${BMC}">buymeacoffee</a> will go (after credit cards) towards opulence i.e. clothes, and bootstrapping more projects for society. Oh and books.</p>
</section>
<p class="issue-row">${repo ? `<a href="https://github.com/${esc(repo)}/issues/new">Open an issue on GitHub</a>` : 'Open an issue on GitHub.'} Let me know if anything is iffy, or if you have a feature suggestion.</p>`,
  );
  return shell({
    title: 'Support uwloo',
    description: 'uwloo is free and has no ads. Two ways to chip in, GitHub Sponsors and Buy Me a Coffee; the prompt uwloo began with; and where to say what’s iffy or suggest a feature.',
    path: '/support/',
    body,
    builtAt,
    version,
  });
}

export function planButton(code, plan) {
  const has = plan?.filter((p) => p.h) ?? [];
  if (!has.length) return '';
  const t = has.at(-1);
  const terms = plan.map((p) => ({ term: p.t, name: p.n, from: p.f, has: Boolean(p.h) }));
  return `<div class="plan-add" data-code="${esc(code)}" data-name="${esc(fmtCode(code))}" data-plan="${esc(JSON.stringify(terms))}"><span class="plan-ctl"><a class="plan-btn" href="/timetable/?t=${esc(t.t)}&amp;c=${esc(code)}">Add to a ${esc(t.n)} timetable</a></span><span class="t plan-note" role="status"></span></div>`;
}

/**
 * "See in Pathways": Pathways' card for the course (where it'd go, what it counts toward and leads to). /app.js says
 * where it is when your grid has it.
 */
export const degreeTie = (code) => `<p class="deg-tie" data-code="${esc(code)}"><a class="plan-btn" href="/pathways/#course=${esc(code)}" title="What it counts toward and leads to, in your degree">See in Pathways</a></p>`;

/**
 * One line at the end of a page that quotes people or links to their work: how to have something taken down. What to
 * remove goes in data/reddit/removed.txt, data/uwflow/removed.txt or data/links/removed.txt.
 */
export function takedown(path, repo) {
  const url = `https://github.com/${repo}/issues/new?title=${encodeURIComponent(`Take down from uwloo.ca${path}`)}&body=${encodeURIComponent(`Please take this off uwloo.ca${path}:\n\n(paste the link, the comment or the thread, and say if it's yours, wrong or out of date)\n`)}`;
  return `<p class="t takedown">Something here yours, or wrong? <a href="${esc(url)}">Ask for it to come down</a>.</p>`;
}

/** What a course leads to, a run for each subject, its own first: "CS 116, 136, 136L · ACTSC 127 · ECE 222". */
function leadsHtml(list, own, known) {
  const by = new Map([[own, []]]);
  for (const x of list) {
    const S = /^[A-Z]+/.exec(x.code)[0];
    if (!by.has(S)) by.set(S, []);
    by.get(S).push(x);
  }
  return `<p class="leads">${[...by.values()].filter((xs) => xs.length).map((xs) => `<span>${codeRun(xs, known)}</span>`).join(' ')}</p>`;
}

export function coursePage(ctx) {
  const { course: c, cat, known, leadsTo, history, faculty, strip, hint, sectionsByTerm, curTerm, subjectHref } = ctx;
  // Version pages (/1249/math631) show one calendar's entry; links and "On other sites" follow its term.
  const version = Boolean(ctx.versionTerm);
  const S = c.subject;
  const N = c.number;
  const isGrad = cat.level === 'grad';
  const calendarName = isGrad ? 'Graduate Calendar' : 'Undergraduate Calendar';
  // A slim row above the code: the course before, the subject, the course after. By their numbers, with the subject's
  // name between them: "← 134  Computer Science  136 →". (A version page's subject is in its facts.)
  const { prev, next } = ctx.beside ?? {};
  const near = (code) => esc(code.slice(S.length));
  const step = ctx.beside
    ? `<nav class="beside" aria-label="${esc(S)} courses">${prev ? `<a href="/${slug(prev)}/" rel="prev">← ${near(prev)}</a>` : ''}<a class="up" href="${esc(subjectHref)}">${esc(c.subjectName)}</a>${next ? `<a href="/${slug(next)}/" rel="next">${near(next)} →</a>` : ''}</nav>
`
    : '';
  // The faculty's name in the colour its courses' codes have everywhere: the key to it.
  const facts = [
    c.units != null && `${fmtUnits(c.units)} units`,
    isGrad && 'Graduate',
    faculty && FACULTY_NAMES[faculty] && `<b class="fac">${FACULTY_NAMES[faculty]}</b>`,
    !step && `<a href="${esc(subjectHref)}">${esc(c.subjectName)}</a>`,
    c.crossListed.length && `also ${c.crossListed.map((x) => linkCodes(fmtCode(x), known)).join(', ')}`,
  ].filter(Boolean);

  // What only one term asks for: its class note's sentences about getting in, and its sections' own consent, for the
  // terms people can still get into. Each goes under the heading it belongs to, after the calendar's rule and tagged
  // with its term; the note itself is with that term's sections.
  const terms = version ? [] : sectionsByTerm.filter((t) => t.list.length);
  const openTerms = terms.filter((t) => t.open);
  const rules = openTerms.flatMap((t) => (t.notes ?? []).flatMap(noteRules).map((r) => ({ ...r, term: t.term })));
  // (Not what the calendar says already: PHYS 391's note asks for PHYS 391L, and so do its corequisites.)
  const treeOf = { pre: c.prereq, co: c.coreq, anti: c.antireq };
  const said = (r) => {
    const codes = [...r.text.matchAll(/\b(?!(?:LEC|TUT|LAB|TST|SEM)\b)([A-Z]{2,8}) ?(\d{1,3}[A-Z]{0,2})\b/g)].map((m) => m[1] + m[2]).filter((x) => x !== c.code);
    const has = new Set(treeCodes(treeOf[r.kind] ?? []));
    return codes.length > 0 && codes.every((x) => has.has(x));
  };
  const termOnly = (kind) => rules.filter((r) => r.kind === kind && !said(r)).map((r) => termLine(r.term, linkNote(r.text, known))).join('');
  // What a course needs, the way ucalendar and UW Flow say it. A part that's new this year says so beside its name.
  const changed = version ? null : ctx.changeTag;
  const block = (id, heading, tree, kind) => {
    const extra = termOnly(kind);
    const tag = changed?.parts.includes(kind) ? ` <a class="chg-tag" href="${esc(changed.href)}">${esc(changed.text)}</a>` : '';
    return `<section class="rq" aria-labelledby="${id}"><h2 id="${id}">${heading}${tag}</h2>${tree ? renderNeeds(tree, known, cat.pageUrl, { coreq: kind === 'co', anti: kind === 'anti' }) : `<p class="none">${extra ? 'None in the calendar.' : 'None.'}</p>`}${extra}</section>`;
  };
  const inWords = [['Prerequisites', c.prereq], ['Corequisites', c.coreq], ['Antirequisites', c.antireq]].filter(([, t]) => t?.length);
  const words = inWords.length
    ? `<details class="fold rq-words"><summary>In the calendar’s own words</summary>${inWords.map(([h, t]) => `<h3>${h}</h3>${renderTree(t, known, cat.pageUrl)}`).join('')}</details>`
    : '';
  const consent = c.consent ?? { add: '', drop: '' };
  // (A note that only repeats the calendar's rule adds its address, not another line.)
  const repeats = (text) => new RegExp(`^${WHO[consent.add] ?? '-'} consent (?:is )?required\\.?(?: (?:please )?email \\S+(?: for more information)?\\.?)?$`, 'i').test(text);
  const permission = permissionSection({
    consent,
    status: cat.status,
    contact: contactFor(S, { grad: isGrad, gone: ctx.gone }),
    terms: openTerms.map((t) => {
      const mine = rules.filter((r) => r.term === t.term);
      const asks = mine.filter((r) => r.kind === 'perm');
      const differs = termConsent(t.list, consent.add);
      return {
        term: t.term,
        words: termConsentWords(differs, consent.add),
        needs: asks.length > 0 || Boolean(differs && differs.all !== 'N'),
        notes: [...new Set(mine.filter((r) => (r.kind === 'drop' && !(consent.drop && !/\d{3}/.test(r.text)) && !asks.some((x) => x.text === r.text)) || (r.kind === 'perm' && !repeats(r.text))).map((r) => r.text))].map((x) => linkNote(x, known)),
        emails: noteEmails(asks.map((r) => r.text)),
      };
    }),
  });

  const notes = sanitize(c.notesHtml, known);
  // The term you can get into comes first and open. One that's over, or not out yet, waits under its heading. (With
  // none to get into, the one that's on.)
  const first = openTerms.find((t) => !t.prelim) ?? openTerms[0] ?? terms.find((t) => t.term === curTerm) ?? terms.at(-1);
  const sectionBlocks = [...(first ? [first] : []), ...terms.filter((t) => t !== first).sort((a, b) => (b.open ? 1 : 0) - (a.open ? 1 : 0) || Number(a.term) - Number(b.term))]
    .map((t) => sectionsHtml(t, c, known, { fold: t !== first }))
    .join('\n');
  const linkTerm = ctx.versionTerm ?? first?.term ?? curTerm;
  const out = elsewhereLinks(c, cat, linkTerm, curTerm, ctx.unreviewed);

  const verItems = (items) =>
    items
      .map(
        (h) =>
          `<li><a href="${esc(h.href)}">${esc(h.cat.label)}</a>${h.notes ? ` <span class="changed">${esc(h.notes)}</span>` : h.changed ? ' <span class="changed">requisites changed</span>' : ''}${h.cat === cat ? ' <span class="t">(shown here)</span>' : ''}</li>`,
      )
      .join('');
  const old = history.old ?? [];
  const versions = [
    history.ug.length &&
      `<h3 class="ver-h">Undergraduate Calendar</h3><ul class="versions">${verItems(history.ug)}</ul>${olderYears(ctx.ugOlder ?? [], c.code)}`,
    history.grad.length &&
      `<h3 class="ver-h">Graduate Calendar</h3><ul class="versions">${verItems(history.grad)}${old.length ? '' : `<li><a href="${ARCHIVES}">Winter 2024 and earlier</a> <span class="t">in the calendar archives</span></li>`}</ul>`,
    // (The main page has the whole list. A version page is one of 18,000, so it says how many and links it.)
    old.length &&
      version &&
      `<h3 class="ver-h">Older Graduate Calendars</h3><p><a href="/${slug(c.code)}/#ver-h">In ${plural(old.length, 'term')}, ${esc(old[0].cat.label)} to ${esc(old.at(-1).cat.label)}</a></p>`,
    old.length &&
      !version &&
      `<h3 class="ver-h">Older Graduate Calendars</h3><details class="ver-old"${old.length <= 6 ? ' open' : ''}><summary>In ${plural(old.length, 'term')}, ${esc(old[0].cat.label)} to ${esc(old.at(-1).cat.label)}</summary><ul class="versions">${verItems(old)}<li><a href="${ARCHIVES}">All archived calendars</a></li></ul></details>`,
  ]
    .filter(Boolean)
    .join('');

  const note = version
    ? `${esc(fmtCode(c.code))} as listed in the ${esc(cat.label)} ${calendarName}. <a href="/${slug(c.code)}/">The main page</a> has the current version, when it runs, and seats.`
    : esc(
        cat.status === 'past'
          ? `Not in the current ${calendarName}. Shown as it appeared in ${cat.label}.`
          : cat.status === 'future'
            ? `New in the ${cat.label} ${calendarName}.`
            : '',
      );
  const desc = c.description || (c.detailMissing ? 'The calendar entry could not be loaded on the last rebuild.' : '');

  const doRow = version ? '' : `${planButton(c.code, ctx.plan)}${isGrad || cat.status === 'past' ? '' : degreeTie(c.code)}`;
  const rail = `${step}<header class="course-head">
  <h1>${codeBig(c.code)}<span class="title">${esc(c.title)}</span></h1>
  <p class="facts">${facts.join(' <span aria-hidden="true">·</span> ')}</p>
  ${version ? '' : ctx.rating ?? ''}
  ${note ? `<p class="gone-note">${note}</p>` : ''}
  ${version ? '' : ctx.changeNote ?? ''}
  ${doRow ? `<div class="do">${doRow}</div>` : ''}
</header>
${version ? '' : stripHtml(strip, hint, sectionsByTerm, ctx.offeredTerms)}`;
  // What it's about, what it needs and what it leads to; then the term you can take it in and what it counts toward,
  // with what people say of it beside them; then the record (every term, the official pages, older calendars). A
  // topics course's tables have a column more (each section's topic), so its terms come before the stacks and get the
  // whole width. (.late: the last of these on a phone too, where the two stacks run into one.)
  const classes = `${version ? '' : ctx.topics ?? ''}
${sectionBlocks}`;
  const wide = !version && Boolean(ctx.topics);
  const sheet = `<div class="reqs">
  <div>
    ${desc ? `<p class="desc">${linkCodes(desc, known)}</p>` : ''}
    ${permission}
    ${block('pre-h', 'Prerequisites', c.prereq, 'pre')}
    ${c.coreq || termOnly('co') ? block('co-h', 'Corequisites', c.coreq, 'co') : ''}
    ${block('anti-h', 'Antirequisites', c.antireq, 'anti')}
    ${words}
    ${notes ? `<section class="rq" aria-labelledby="notes-h"><h2 id="notes-h">Notes</h2><div class="notes">${notes}</div></section>` : ''}
  </div>
  <section class="rq" aria-labelledby="leads-h"><h2 id="leads-h">Leads to</h2>${leadsTo.length ? leadsHtml(leadsTo, S, known) : '<p class="none">No course lists it as a requisite.</p>'}</section>
</div>
${wide ? classes : ''}
${stacks(
    `${wide ? '' : classes}
${version ? '' : ctx.counts ?? ''}
<section class="late" aria-labelledby="out-h">
  <h2 id="out-h">On other sites <span class="t">for ${esc(termName(linkTerm))}</span></h2>
  <ul class="out">${out.map(([href, label, n]) => `<li><a href="${esc(href)}">${esc(label)}</a><small>${esc(n)}</small></li>`).join('')}</ul>
</section>
<section class="late" aria-labelledby="ver-h">
  <h2 id="ver-h">Calendar versions</h2>
  ${versions}
  <p class="chg-link"><a href="/changes/">What changed in each calendar</a></p>
</section>`,
    `${version ? '' : ctx.uwflow ?? ''}
${version ? '' : ctx.resources ?? ''}
${version ? '' : ctx.offerings ?? ''}
${version ? '' : ctx.elsewhere ?? ''}`,
  )}
${version ? '' : ctx.reddit ?? ''}
${!version && ctx.repo && (ctx.reddit || ctx.uwflow || ctx.resources) ? takedown(`/${slug(c.code)}/`, ctx.repo) : ''}`;
  const body = `<article class="course">\n${split(rail, sheet, { toc: !version })}\n</article>`;

  return shell({
    title: version ? `${fmtCode(c.code)}: ${c.title}, ${cat.label} | uwloo` : `${fmtCode(c.code)}: ${c.title} | uwloo`,
    description: version
      ? `${fmtCode(c.code)} ${c.title} as listed in Waterloo’s ${cat.label} ${calendarName}.`
      : `${fmtCode(c.code)} ${c.title} at the University of Waterloo: its prerequisites, and when it runs.`,
    path: version ? `/${ctx.versionTerm}/${slug(c.code)}/` : `/${slug(c.code)}/`,
    body,
    faculty,
    builtAt: ctx.builtAt,
    version: ctx.version,
  });
}

// ---------------- calendar pages (ucalendar / gradcalendar replicas) ----------------

// What the boxes need to know about the years (build.mjs sets it once): own, the first year after the scans that uwloo has
// (the ones between go to Waterloo's own copy); since, the year each subject was first taught, for those that came later.
let YEARS = { own: 2020, since: new Map() };
export const setYears = (x) => {
  YEARS = { ...YEARS, ...x };
};
/**
 * Any year's calendar, typed: 20__–20__, and 19__–19__ under it, back to 1963–64. The century's in each half already, and
 * site/app.js fills in the other half and goes: to the subject the page is about, if it was taught by then.
 */
export function yearBoxes(subject = '') {
  const since = YEARS.since.get(subject);
  const about = `data-own="${YEARS.own}"${subject ? ` data-s="${slug(subject)}"${since ? ` data-from="${since}"` : ''}` : ''}`;
  const half = (c, name) => `<label>${c}<input inputmode="numeric" maxlength="2" placeholder="__" autocomplete="off" aria-label="${name} in ${c}__: its last two digits"></label>`;
  return [[20, 'Type any year'], [19, 'From 1963–64']]
    .map(([c, hint]) => `<form class="yr" data-c="${c}" ${about}>${half(c, 'Starts')}–${half(c, 'Ends')}<button>Go</button><small role="status">${hint}</small></form>`)
    .join('');
}

const LISTED_FROM = 2020; // the oldest year listed as a link; the ones before are typed
/**
 * The undergrad years back to 2020–21, newest first, and boxes for any other; links to this subject in that year when
 * the year has it, else to the year's subject list.
 */
export function yearNav(catalogs, active, subject) {
  const items = catalogs
    .filter((k) => k.start >= LISTED_FROM || k === active)
    .sort((a, b) => b.start - a.start)
    .map((k) => {
      const has = subject && (!k.pageSubjects || k.pageSubjects.has(subject));
      const href = `/${k.yearCode}/${has ? `${slug(subject)}/` : ''}`;
      const missing = subject && !has ? ` class="no" title="No ${esc(subject)} courses in ${esc(k.label)}"` : '';
      return `<li><a href="${href}"${k === active ? ' aria-current="page"' : ''}${missing}>${esc(k.label)}</a></li>`;
    })
    .join('');
  return `<nav aria-label="Undergraduate calendar year"><ul class="years">${items}</ul>${yearBoxes(subject)}</nav>`;
}

const academicStart = (term) => {
  const t = parseTerm(term);
  return t.month === 9 ? t.year : t.year - 1;
};

/**
 * The older terms (kind 'old': pages on uwloo; kind 'link': only in Waterloo's archive) as a grid, one row
 * per academic year, newest first: Fall, Winter, Spring.
 */
function olderGrid(list, active, subject) {
  const older = list.filter((t) => t.kind === 'old' || t.kind === 'link');
  if (!older.length) return '';
  const byTerm = new Map(list.map((t) => [t.term, t]));
  const years = [...new Set(older.map((t) => academicStart(t.term)))].sort((a, b) => b - a);
  const cell = (term) => {
    const t = byTerm.get(term);
    if (!t) return '<td></td>';
    const season = SEASONS[term[3]];
    if (t.kind === 'link') return `<td><a class="ext" href="${esc(t.href)}" title="${esc(t.label)}, in Waterloo’s archive">${season}</a></td>`;
    const has = !subject || t.subjects?.has(subject);
    const href = subject && has ? `/${t.term}/${slug(subject)}/` : `/${t.term}/`;
    return `<td><a href="${href}"${t === active ? ' aria-current="page"' : ''}${has ? '' : ` class="no" title="No ${esc(subject)} courses in ${esc(t.label)}"`}>${season}</a></td>`;
  };
  const rows = years
    .map((y) => `<tr><th scope="row">${y}–${String((y + 1) % 100).padStart(2, '0')}</th>${cell(termFrom(y, 9))}${cell(termFrom(y + 1, 1))}${cell(termFrom(y + 1, 5))}</tr>`)
    .join('');
  const kinds = new Set(older.map((t) => (t.kind === 'link' ? 'link' : t.source)));
  const notes = [
    kinds.has('opendata') && 'Some of these lists are UW Open Data’s, for terms whose calendar uwloo can’t read.',
    kinds.has('link') && 'Terms marked ↗ open in Waterloo’s archive.',
  ].filter(Boolean);
  const first = older[0].label;
  const last = older.at(-1).label;
  return `<details class="older"><summary>Older calendars, ${esc(first)} to ${esc(last)}</summary>
<table class="tgrid"><thead><tr><th scope="col">Year</th><th scope="col">Fall</th><th scope="col">Winter</th><th scope="col">Spring</th></tr></thead><tbody>${rows}</tbody></table>
${notes.length ? `<p class="t">${notes.join(' ')}</p>` : ''}</details>`;
}

/**
 * Every grad term: Kuali's as a row of links, older ones in a grid under them. Links go to this subject in
 * that term when it's there, else to the term's subject list.
 */
export function termNav(gradCatalogs, active, subject) {
  const items = gradCatalogs
    .filter((t) => t.kind !== 'old' && t.kind !== 'link')
    .map((t) => {
      const href = subject && t.subjects.has(subject) ? `/${t.term}/${slug(subject)}/` : `/${t.term}/`;
      return `<li><a href="${href}"${t === active ? ' aria-current="page"' : ''}>${esc(t.label)}</a></li>`;
    })
    .join('');
  const grid = olderGrid(gradCatalogs, active, subject);
  // On an older term's page: the terms either side that uwloo has (with this subject), so you can step through.
  let step = '';
  if (active?.kind === 'old') {
    const pages = gradCatalogs.filter((t) => t.kind !== 'link' && (t === active || !subject || t.subjects?.has(subject)));
    const i = pages.indexOf(active);
    const to = (t) => (subject && t.subjects?.has(subject) ? `/${t.term}/${slug(subject)}/` : `/${t.term}/`);
    const prev = pages[i - 1];
    const next = pages[i + 1];
    step = `<p class="tstep">${prev ? `<a href="${to(prev)}" rel="prev">← ${esc(prev.label)}</a>` : ''}${next ? `<a href="${to(next)}" rel="next">${esc(next.label)} →</a>` : ''}</p>`;
  }
  return `<nav aria-label="Graduate calendar term">${items ? `<ul class="years">${items}${grid ? '' : `<li><a href="${ARCHIVES}">Winter 2024 and earlier</a></li>`}</ul>` : ''}${step}${grid}</nav>`;
}

/** A list of course entries: one under another, and two abreast on a very wide sheet. */
export const entries = (list) => `<div class="entries">\n${list.join('\n')}\n</div>`;

/**
 * A course code as its page's biggest line. --w is how wide it sets in ems of the condensed face (Archivo at 62.5%,
 * measured: M and W are wide, I and 1 narrow), so in the rail style.css can size it to fill the width exactly.
 */
export function codeBig(code) {
  const text = fmtCode(code);
  const w = [...text].reduce((n, ch) => n + (ch === ' ' ? 0.15 : /[MW]/.test(ch) ? 0.69 : ch === 'I' ? 0.25 : /\d/.test(ch) ? 0.42 : 0.5), 0);
  return `<span class="code" style="--w:${w.toFixed(2)}">${esc(text)}</span>`;
}

/**
 * A subject's course numbers, a line for each hundred ("100s 100 105 106 114"), each a jump to its entry. A phone shows
 * the hundreds alone (style.css), unless there are only a few courses.
 */
export function numsNav(label, courses) {
  if (!courses.length) return '';
  const by = new Map();
  for (const c of courses) {
    const h = Math.floor((Number.parseInt(c.number, 10) || 0) / 100);
    if (!by.has(h)) by.set(h, []);
    by.get(h).push(c);
  }
  const few = courses.length <= 14 || by.size < 2;
  const rows = [...by].sort((a, b) => a[0] - b[0]).map(([h, cs]) => `<p>${few ? '' : `<a class="nh" href="#${cs[0].code}">${h ? `${h}00s` : '1 to 99'}</a>`}${cs.map((c) => `<a href="#${c.code}">${esc(c.number)}</a>`).join('')}</p>`);
  return `<nav class="nums${few ? ' few' : ''}" aria-label="${label || 'Course'} numbers">${label ? `<span class="nums-label">${label}</span>` : ''}${rows.join('')}</nav>`;
}

/** One line of a ucalendar entry: "Prereq: One of CS 116, 136, 138; Level at least 2A". */
const reqLine = (label, html) => `<p class="rl"><b>${label}:</b> ${html}</p>`;

/**
 * One course on a calendar page, the way ucalendar printed them: its code, title and units, what it's about, then a
 * line each for what it needs. opts.term: the term its links are for; opts.codeHref: where the code links (the course's
 * own page has the rest); opts.runs(code): the year's terms it runs in ("Fall, Winter").
 */
function entryHtml(c, known, cat, opts) {
  const base = cat.pageUrl;
  const notes = sanitize(c.notesHtml, known);
  const consent = consentLine(c.consent);
  const lines = [
    c.prereq && reqLine('Prereq', needsLine(c.prereq, known, base)),
    c.coreq && reqLine('Coreq', needsLine(c.coreq, known, base, { coreq: true })),
    c.antireq && reqLine('Antireq', needsLine(c.antireq, known, base, { anti: true })),
    c.crossListed.length && reqLine('Also', c.crossListed.map((x) => linkCodes(fmtCode(x), known)).join(', ')),
    consent && reqLine('Consent', esc(consent)),
  ].filter(Boolean);
  const href = opts.codeHref(c.code);
  // A calendar that's over: this year's own entry, which the course's page doesn't show.
  const links = cat.status === 'past' && cat.level !== 'grad' ? [[calendarCourseUrl(cat, c.pid), `${cat.label} entry`], [acalUrl(opts.term, c.subject, c.number), `Requirements, ${termName(opts.term)}`]] : [];
  const runs = opts.runs?.(c.code) ?? '';
  return `<section class="entry" id="${c.code}">
  <h2>${href ? `<a class="cc" href="${href}">${esc(fmtCode(c.code))}</a>` : `<span class="cc">${esc(fmtCode(c.code))}</span>`} <span>${esc(c.title)}</span><span class="u">${[c.units != null && `${fmtUnits(c.units)} units`, esc(runs)].filter(Boolean).join(' · ')}</span></h2>
  ${c.description ? `<p>${linkCodes(c.description, known)}</p>` : ''}
  ${notes ? `<div class="notes">${notes}</div>` : ''}
  ${lines.join('\n  ')}
  ${links.length ? `<p class="entry-links">${links.map(([u, label]) => `<a href="${esc(u)}">${esc(label)}</a>`).join('')}</p>` : ''}
</section>`;
}

const PLAN_KINDS = ['Major', 'Specialization', 'Minor', 'Option', 'Diploma', 'Certificate'];
const PLAN_PLURAL = { Major: 'majors', Specialization: 'specializations', Minor: 'minors', Option: 'options', Diploma: 'diplomas', Certificate: 'certificates' };
/**
 * A subject page's plans built on its courses (pathways.mjs's subjectPlans, with their programs): the ones that
 * name two or more of them, and the ones whose rules in words take them, by kind, each with its Pathways panel.
 */
export function subjectPlansSection(subject, plans) {
  if (!plans?.length) return '';
  const kinds = [...PLAN_KINDS, ...new Set(plans.map((x) => x.p.type).filter((t) => !PLAN_KINDS.includes(t)))].filter((t) => plans.some((x) => x.p.type === t));
  const item = (x) => {
    const what = [x.named ? `names ${x.named} ${esc(subject)} course${x.named === 1 ? '' : 's'}` : '', ...x.words.map((w) => esc(w.replace(/^Complete /, '')))].filter(Boolean).join('; ');
    return `<li><a href="/programs/${esc(x.p.slug)}/">${esc(x.p.name)}</a> <span class="t">${what}</span> <a class="sp-pw" href="/pathways/#show=${esc(x.p.slug)}">See in Pathways</a></li>`;
  };
  const groups = kinds.map((t) => {
    const xs = plans.filter((x) => x.p.type === t);
    return `<h3>${esc((PLAN_PLURAL[t] ?? `${t.toLowerCase()}s`).replace(/^./, (c) => c.toUpperCase()))} <span class="t">${xs.length}</span></h3><ul class="plinks">${xs.map(item).join('')}</ul>`;
  });
  return `<section class="subj-plans" aria-labelledby="sp-h"><details${plans.length <= 12 ? ' open' : ''}><summary><h2 id="sp-h">Programs built on ${esc(subject)} courses</h2> <span class="t">${plans.length}</span></summary>
<p class="t">What each asks for in ${esc(subject)}, by the calendar.</p>
${groups.join('')}</details></section>`;
}

/** /2627/cs: the year's undergrad courses, then grad courses from that year's latest grad calendar. */
export function yearSubjectPage(p) {
  const { cat, catalogs, gradCat, gradCatalogs, subject, subjectName, ugCourses, gradCourses, known, faculty, plans } = p;
  const both = ugCourses.length > 0 && gradCourses.length > 0;
  const counts = both ? `${ugCourses.length} undergraduate and ${plural(gradCourses.length, 'graduate course')}` : ugCourses.length ? plural(ugCourses.length, 'undergraduate course') : plural(gradCourses.length, 'graduate course');
  const otherTerms = gradCat
    ? gradCatalogs.filter((t) => t.yearCode === cat.yearCode && t !== gradCat && t.subjects.has(subject))
    : [];
  const gradNote = gradCat
    ? `From the ${esc(gradCat.label)} Graduate Calendar.${otherTerms.length ? ` Also this year: ${otherTerms.map((t) => `<a href="/${t.term}/${slug(subject)}/">${esc(t.label)}</a>`).join(', ')}.` : ''}`
    : '';
  // The courses come first, as on ucalendar; what else there is about the subject is under them, a tap from the top.
  const { runs, term = null } = p;
  const planSection = subjectPlansSection(subject, plans);
  const also = [
    term && `<a href="${esc(term.href)}#${esc(subject)}">In ${esc(term.name)}</a>`,
    planSection && `<a href="#sp-h">${plural(plans.length, 'program')} built on ${esc(subject)}</a>`,
    /id="sc-h"/.test(p.changes ?? '') && '<a href="#sc-h">What changed this year</a>',
  ].filter(Boolean);
  const body = split(
    `<header class="cal-head">
  <h1>${esc(subjectName)} (${esc(subject)})</h1>
  <p>${FACULTY_NAMES[faculty] ? `<b class="fac">${FACULTY_NAMES[faculty]}</b> · ` : ''}${counts}</p>
  ${yearNav(catalogs, cat, subject)}
</header>
${both ? numsNav('Undergraduate', ugCourses) + numsNav('Graduate', gradCourses) : numsNav('', [...ugCourses, ...gradCourses])}
${also.length ? `<p class="also">${also.join(' ')}</p>` : ''}`,
    `${both ? '<h2 class="level" id="undergraduate">Undergraduate</h2>' : ''}
${entries(ugCourses.map((c) => entryHtml(c, known, cat, { term: termFrom(cat.start, 9), codeHref: (code) => hrefFor(known, code), runs })))}
${gradCourses.length ? `<h2 class="level" id="graduate">Graduate</h2><p class="level-note">${gradNote}</p>` : ''}
${entries(gradCourses.map((c) => entryHtml(c, known, gradCat, { term: gradCat.term, codeHref: (code) => `/${gradCat.term}/${slug(code)}/`, runs })))}
${planSection}
${p.changes ?? ''}`,
  );
  return shell({
    title: `${subject} courses, ${cat.label} | uwloo`,
    description: `Every ${subjectName} (${subject}) course in Waterloo’s ${cat.label} calendars, on one page.`,
    path: `/${cat.yearCode}/${slug(subject)}/`,
    body,
    faculty,
    builtAt: p.builtAt,
    version: p.version,
  });
}

/** /1249/cs: one subject exactly as one term's Graduate Calendar has it. */
export function termSubjectPage(p) {
  const { cat, gradCatalogs, subject, subjectName, courses, known, faculty } = p;
  const body = split(
    `<header class="cal-head">
  <h1>${esc(subjectName)} (${esc(subject)})</h1>
  <p>${plural(courses.length, 'graduate course')} in the ${esc(cat.label)} Graduate Calendar.</p>
  ${termNav(gradCatalogs, cat, subject)}
</header>
${numsNav('', courses)}`,
    entries(courses.map((c) => entryHtml(c, known, cat, { term: cat.term, codeHref: (code) => `/${cat.term}/${slug(code)}/` }))),
  );
  return shell({
    title: `${subject} graduate courses, ${cat.label} | uwloo`,
    description: `Every ${subjectName} (${subject}) course in Waterloo’s ${cat.label} Graduate Calendar.`,
    path: `/${cat.term}/${slug(subject)}/`,
    body,
    faculty,
    builtAt: p.builtAt,
    version: p.version,
  });
}

export const subjectList = (base, subjects) =>
  `<ul class="cols">${subjects
    .map((s) => {
      const counts = [s.ug && `${s.ug} undergrad`, s.grad && `${s.grad} grad`].filter(Boolean).join(', ');
      return `<li><a class="cc" href="${base}${slug(s.subject)}/">${esc(s.subject)}</a> <span>${esc(s.name)}</span> <span class="count">${counts}</span></li>`;
    })
    .join('')}</ul>`;

export function yearPage({ cat, catalogs, gradCat, subjects, changes = '', builtAt, version }) {
  const body = split(
    `<header class="cal-head">
  <h1>${esc(cat.label)} Calendar</h1>
  <p>Each subject is one page, like the old ucalendar.</p>
  ${changes}
  ${yearNav(catalogs, cat)}
</header>`,
    subjectList(`/${cat.yearCode}/`, subjects),
  );
  return shell({
    title: `${cat.label} Calendar by subject | uwloo`,
    description: `All subjects in Waterloo’s ${cat.label} undergraduate and graduate calendars.`,
    path: `/${cat.yearCode}/`,
    body,
    builtAt,
    version,
  });
}

export function termIndexPage({ cat, gradCatalogs, subjects, builtAt, version }) {
  const body = split(
    `<header class="cal-head">
  <h1>${esc(cat.label)} Graduate Calendar</h1>
  <p>Graduate courses by subject.</p>
  ${termNav(gradCatalogs, cat)}
</header>`,
    subjectList(`/${cat.term}/`, subjects),
  );
  return shell({
    title: `${cat.label} Graduate Calendar by subject | uwloo`,
    description: `All subjects in Waterloo’s ${cat.label} Graduate Calendar.`,
    path: `/${cat.term}/`,
    body,
    builtAt,
    version,
  });
}

/**
 * One of the home page's two pictures: the tool itself, with a real plan open in it (examples.mjs, homeShots). By day and
 * by night (style.css shows the one that's on, and only that one is fetched), and a narrower one for a phone. The picture
 * opens the plan it shows (data-eg), or the visitor's own once they have one (app.js); its name opens the tool.
 */
const homeShot = ({ tool, href, eg, name, says, alt, day, night }) =>
  `<figure class="shot shot-${tool}"><a href="${href}" data-eg="${esc(eg)}">${[
    ['day', day],
    ['night', night],
  ]
    .map(([when, x]) => `<picture class="${when}"><source media="(max-width: 48rem)" srcset="${x.phone.src}" width="${x.phone.w}" height="${x.phone.h}"><img src="${x.wide.src}" width="${x.wide.w}" height="${x.wide.h}" alt="${esc(alt)}" loading="lazy"></picture>`)
    .join('')}</a><figcaption><a href="${href}">${name}</a> ${says}</figcaption></figure>`;

/**
 * The home page: the box to search with, its two planners as they are (homeShot), the term people are choosing for (its
 * next dates, and the four things they ask for most, each with how many courses there are), a few of the other things
 * here in a word or three, every subject, then the calendars. app.js shows what's yours under the term (.yours).
 * shots: homeShots(); now: {term, name, href}; dates: that term's next ones, in words; picks: [{href, label, n}]
 * (termpages.mjs).
 */
export function homePage({ current, catalogs, gradCatalogs, groups, builtAt, version, shots = [], now = null, dates = '', picks = [] }) {
  const n = (x) => x.toLocaleString('en-CA');
  const facs = groups.filter((g) => g.subjects.length);
  const body = `<div class="hello">
<div class="home-find">
<h1 class="vh">Every Waterloo Course in One Place</h1>
<form class="go" action="/" role="search">
  <label class="vh" for="home-q">A course code, a title, or what it’s about</label>
  <input id="home-q" name="q" placeholder="cs 135, calculus, film…" autocomplete="off" autocapitalize="none" spellcheck="false" role="combobox" aria-controls="results" aria-expanded="true" autofocus>
  <button type="submit">Search</button>
</form>
<ol id="results" class="results" role="listbox" aria-label="Matching courses"></ol>
</div>
${shots.map(homeShot).join('\n')}
<div class="home-now">
${
  now
    ? `<h2 class="now-h"><a href="${esc(now.href)}">${esc(now.name)}</a></h2>
${dates ? `<p class="t now-d">${dates.split(/(?<=\.) /).map((x) => `<span>${esc(x)}</span>`).join(' ')}</p>` : ''}
<p class="picks">${picks.map((p) => `<a href="${esc(p.href)}">${esc(p.label)} <small>${n(p.n)}</small></a>`).join(' ')}</p>`
    : ''
}
<p class="yours"${now ? ` data-term="${esc(now.term)}" data-name="${esc(now.name)}"` : ''} hidden></p>
</div>
<nav class="home-links" aria-label="Also on uwloo">${[
    ['/changes/', 'Senate’s calendar changes'],
    ['/programs/combinations/', 'Invalid combos'],
    ['/exchange/', 'Exchange/transfer credits'],
    ['/topics/', 'Topics courses'],
    [`/${current.yearCode}/`, 'Calendars since 1963'],
    ['/terms/', 'Every term since 2001'],
  ]
    .map(([to, name]) => `<a href="${to}">${name}</a>`)
    .join(' ')}</nav>
</div>
<div class="home-grid">
<div class="home-sub"><h2 id="subjects">Courses by Subject</h2>${facs.length > 1 ? `<nav class="home-fac" aria-label="Faculties">${facs.map((g) => `<a href="#g-${g.key}">${esc(g.name)}</a>`).join('')}</nav>` : ''}</div>
${groups
  .map(
    (g) => `<section aria-labelledby="g-${g.key}" class="home-f${FACULTY_NAMES[g.key] ? ` f-${g.key}` : ''}"><h3 id="g-${g.key}">${esc(g.name)}</h3><ul class="cols">${g.subjects
      .map((s) => `<li><a class="cc" href="/${current.yearCode}/${slug(s.subject)}/">${esc(s.subject)}</a> <span>${esc(s.name)}</span></li>`)
      .join('')}</ul></section>`,
  )
  .join('\n')}
<section aria-labelledby="give-h"><h2 id="give-h"><a href="/support/">Support uwloo</a></h2><p>Free, no ads, nothing to sign up for. If it saved you time: <span class="give-set">${giveLinks({ long: true })}</span></p></section>
<section aria-labelledby="cal-h"><h2 id="cal-h">Undergraduate Calendar</h2>${yearNav(catalogs, current)}</section>
${gradCatalogs.length ? `<section aria-labelledby="gcal-h"><h2 id="gcal-h">Graduate Calendar</h2>${termNav(gradCatalogs, gradCatalogs.find((t) => t.status === 'current'))}</section>` : ''}
</div>`;
  return shell({
    title: 'uwloo: every Waterloo course in one place',
    description: 'A free, unofficial course planner for the University of Waterloo. Requirements, class times, open seats, student ratings and Reddit on one page per course, then every schedule that fits.',
    path: '/',
    body,
    builtAt,
    version,
  });
}

export function notFoundPage({ meta, builtAt, version }) {
  const body = `<div id="nf">
  <h1 class="cal-head" style="margin:0"><span class="code" id="nf-path" style="font-size:clamp(2.5rem,10vw,5rem)"></span></h1>
  <p id="nf-msg" class="lede">Finding that page…</p>
  <div id="suggest"></div>
</div>
<script type="module">
import { resolve } from '/route.js';
const meta = ${JSON.stringify(meta)};
// For the scanned-PDF years (6364 to 9495), load that year's page index before resolving.
const year = location.pathname.split('/').filter(Boolean)[0];
if (/^[0-9]{4}$/.test(year ?? '')) {
  try {
    const res = await fetch(\`/archive/\${year}.json\`);
    if (res.ok) meta.pdfPages = { [year]: await res.json() };
  } catch {}
}
const r = resolve(location.pathname, meta);
if (r.type === 'redirect') {
  location.replace(r.to.includes('#') ? r.to : r.to + location.hash);
} else {
  document.title = 'Not found | uwloo';
  document.getElementById('nf-path').textContent = decodeURIComponent(location.pathname);
  const msg = document.getElementById('nf-msg');
  msg.textContent = r.message ?? 'No page here. Check the course code, or search from the top of the page.';
  for (const [href, words] of r.links ?? []) {
    const a = Object.assign(document.createElement('a'), { href, textContent: words });
    msg.append(' ', a, '.');
  }
  // app.js runs after this (module scripts execute in document order) and fills in suggestions.
  if (r.query) document.getElementById('suggest').dataset.query = r.query;
}
</script>`;
  return shell({ title: 'uwloo', body, builtAt, version, noindex: true });
}

export function redirectPage(to) {
  return `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><title>Redirecting</title><meta name="robots" content="noindex"><link rel="canonical" href="${SITE}${esc(to)}"><meta http-equiv="refresh" content="0; url=${esc(to)}"></head><body><p><a href="${esc(to)}">Continue to ${esc(to)}</a></p></body></html>\n`;
}
