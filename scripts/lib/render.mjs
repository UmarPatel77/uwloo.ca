import { esc, fmtCode, hrefFor, linkCodes, renderTree, sanitize, slug, treeCodes } from './requisites.mjs';
import { CALENDAR_PAGE, GRAD_CALENDAR_PAGE, calendarCourseUrl } from './kuali.mjs';
import { ugArchiveUrl } from '../../site/route.js';
import { FACULTY_NAMES } from './opendata.mjs';
import { parseTerm, SEASONS, shiftTerm, termFrom, termName, termShort, yearLabel } from './terms.mjs';
import { dateFmt } from './fmt.mjs';
import { linkNote, noteEmails, noteRules } from './classes.mjs';
import { consentLine, contactFor, permissionSection, termConsent, termConsentWords, termLine, WHO } from './consent.mjs';
import { split, stacks } from './layout.mjs';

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

export function shell({ title, description, path, body, faculty, builtAt, version, head = '', noindex = false }) {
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
<body${faculty ? ` class="f-${faculty}"` : ''}>
<header class="bar">
  <a class="mark" href="/">uwloo</a>
  <nav class="nav" aria-label="Sections">
    <a class="nav-plan nav-path" href="/pathways/"${path === '/pathways/' ? ' aria-current="page"' : ''}>Pathways</a>
    <a class="nav-plan" href="/timetable/"${path === '/timetable/' ? ' aria-current="page"' : ''}>Timetable<span class="nav-count" aria-hidden="true"></span></a>
    <a class="nav-plan" href="/changes/"${path?.startsWith('/changes/') ? ' aria-current="page"' : ''}>Changes</a>
    <a class="nav-plan" href="/exchange/"${path?.startsWith('/exchange/') || path === '/cpa/' ? ' aria-current="page"' : ''}>Exchange</a>
    <a class="nav-plan" href="/search/"${path === '/search/' ? ' aria-current="page"' : ''}>Search</a>
  </nav>
  <form class="jump" action="/" role="search">
    <label class="vh" for="q">Go to a course code, or search courses</label>
    <span aria-hidden="true">uwloo.ca/</span><input id="q" name="q" placeholder="cs135" autocomplete="off" autocapitalize="none" spellcheck="false">
  </form>
  <span class="give-set">${giveLinks()}${themeButton()}</span>
</header>
<main id="main">
${body}
</main>
<footer>
  <p>Unofficial. The <a href="${CALENDAR_PAGE}">Undergraduate</a> and <a href="${GRAD_CALENDAR_PAGE}">Graduate</a> Calendars are the authority on requirements. <a href="/changes/">Calendar Changes</a> · <a href="/topics/">Topics Courses This Term</a> · <a href="/exchange/">Courses at Other Universities</a></p>
  <p>Course data from Waterloo’s Academic Calendar; offerings and seats from <a href="https://openapi.data.uwaterloo.ca/api-docs">UW Open Data</a>. Rebuilt daily; last ${esc(fmtStamp(builtAt).replace(/\.?$/, '.'))}</p>
  <p class="support">uwloo is free and has no ads. If it’s useful to you: <span class="give-set">${giveLinks({ long: true })}</span> <a href="/support/">Other ways to help</a></p>
  ${themeChoices()}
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
      const n = sectionsByTerm.find((x) => x.term === s.term)?.list.filter((x) => x.comp === 'LEC').length;
      if (s.state === 'on') return `${termName(s.term)}: ${s.prelim ? 'on the preliminary schedule' : 'scheduled'}${n ? `, ${n} lecture section${n === 1 ? '' : 's'}` : ''}.`;
      if (s.state === 'tbd') return `${termName(s.term)}: ${s.prelim ? 'not on the preliminary schedule' : 'schedule not out yet'}.`;
      return `${termName(s.term)}: not on the schedule.`;
    });
    return `<section class="terms" aria-labelledby="terms-h">
  <h2 id="terms-h" class="vh">When it runs</h2>
  <ol class="strip">${cells}</ol>
  <p class="strip-note">Ran in ${ran} of the last ${known.length} terms. ${esc(nextBits.join(' '))}</p>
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
 * where it meets. '' for main campus, or when there's no word.
 */
export function placeOf(loc) {
  const [camp = '', at = ''] = String(loc ?? '').split(' ');
  if (/^BLND/.test(camp)) return `Part online, part ${AT[at] ? `at ${AT[at]}` : 'on campus'}`;
  if (at === 'ONLINE' || /^ONLN/.test(camp)) return 'Online';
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

/** One term's sections, with what's true for that term alone: its class note, and the courses it's taught with. */
function sectionsHtml({ term, list, topics = [], notes = [], read = null, prelim = false }, course, known) {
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
      return `<tr><td>${esc(s.comp)} ${esc(s.sec)}${under}</td>${tcell(s)}<td>${s.cls ?? ''}</td><td>${seats}${holds}${prelim || s.free == null ? '' : `<small class="rsv">Unreserved: ${s.free} left</small>`}</td><td>${when ? `${when}${place ? `<small>${esc(place)}</small>` : ''}` : `<span class="t">${prelim ? [place && esc(place), 'time not posted yet'].filter(Boolean).join(', ').replace(/^t/, 'T') : place ? `${esc(place)}, no set time` : s.loc ? 'By arrangement' : 'Online or by arrangement'}</span>`}</td></tr>`;
    })
    .join('');
  const grad = Number.parseInt(course.number, 10) >= 600;
  const name = esc(termName(term));
  const from = `<a href="${esc(socUrl(term, course.subject, course.number, grad))}">Schedule of Classes</a>${read ? `, read ${esc(shortDay(new Date(read)))}` : ''}`;
  const caption = [
    prelim ? `Preliminary: Waterloo’s ${from}. It can change until enrolment opens.` : `Enrolment from UW Open Data, which can trail Quest by up to two days.${read ? ` Notes and reserved seats from the ${from}.` : ''}`,
    reserved ? `Under a section’s seats: the ones held for a group${prelim ? '' : ', how many of those are taken, and how many seats are left that no group holds'}.` : '',
    `Instructors and rooms: <a href="${QUEST}">Quest</a>.`,
    free.length ? `Topics this term: ${free.map((x) => esc(x.t)).join('; ')} (<a href="#topics-h">which section</a> isn’t posted).` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return `<section aria-labelledby="sec-${term}">
  <h2 id="sec-${term}">${name} sections${prelim ? ' <span class="t">preliminary</span>' : ''}</h2>
  ${notes.length ? `<div class="cnote"><p class="cnote-h">${name} class note</p>${notes.map((n) => `<p>${linkNote(n, known)}</p>`).join('')}${notes.some((n) => /\bRel(?:ated|\.)? ?[12]\b/i.test(n)) ? '<p class="t">“Related 1” and “Related 2” are the parts Quest asks for after the main one: usually a tutorial, lab or test (sections numbered from 101, then from 201).</p>' : ''}</div>` : ''}
  ${held?.all ? `<p class="held"><b>Taught together with ${and(held.all.map(code))}</b> in ${name}: one class, though the calendar has them as separate courses.</p>` : ''}
  <div class="scroll"><table class="sec">
    <caption>${caption}</caption>
    <thead><tr><th scope="col">Section</th>${bySec.size ? '<th scope="col">Topic</th>' : ''}<th scope="col">Class</th><th scope="col">${prelim ? 'Seats' : 'Enrolled'}</th><th scope="col">Meets</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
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
function elsewhereLinks(c, cat, term, curTerm) {
  const grad = cat.level === 'grad' || Number.parseInt(c.number, 10) >= 600;
  const calendarName = cat.level === 'grad' ? 'Graduate Calendar' : 'Undergraduate Calendar';
  const recent = Number(term) >= Number(shiftTerm(curTerm, -1));
  return [
    [calendarCourseUrl(cat, c.pid), `${calendarName}, ${cat.label}`, cat.status === 'past' ? 'The archived entry' : 'The official entry'],
    [acalUrl(term, c.subject, c.number), `Requirements for ${termName(term)}`, 'Waterloo’s requisite checker'],
    recent && [socUrl(term, c.subject, c.number, grad), `Schedule of Classes, ${termName(term)}`, 'Live seats, reserved seats and class notes'],
    recent && [QUEST, 'Quest Class Search', 'Instructors and rooms, and where you enrol'],
    [outlineUrl(c.subject, c.number), 'Course outlines', 'Syllabi from past terms (UW login)'],
    [`https://uwflow.com/course/${slug(c.code)}`, 'UW Flow', 'Student ratings and reviews'],
    [`https://wclasses.vercel.app/course?subjectCode=${encodeURIComponent(c.subject.toLowerCase())}&catalogNumber=${encodeURIComponent(c.number)}`, 'WClasses', 'Past sections back to 2004, and who taught them'],
  ].filter(Boolean);
}

/**
 * The undergraduate calendars a course was likely in that uwloo doesn't host (on ucalendar), each as its
 * own uwloo address (/1920/afm322, which goes to that year's ucalendar entry). A short run is listed; a long
 * one folds.
 */
function olderYears(years, code) {
  if (!years.length) return '';
  const items = [...years]
    .sort((a, b) => b - a)
    .map((y) => `<li><a href="/${String(y % 100).padStart(2, '0')}${String((y + 1) % 100).padStart(2, '0')}/${slug(code)}">${esc(yearLabel(y))}</a></li>`)
    .join('');
  const span = years.length === 1 ? yearLabel(years[0]) : `${yearLabel(Math.min(...years))} to ${yearLabel(Math.max(...years))}`;
  const why = 'From the first year it ran or was listed. These aren’t on uwloo; each opens that year’s entry on ucalendar.';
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
// A heart and a cup, drawn plainly (nobody's logo), so the two read at a glance where there's no room for words.
const HEART = '<svg class="give-i" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M8 14.2 2.3 8.6a3.5 3.5 0 0 1 5-5L8 4.4l.7-.8a3.5 3.5 0 0 1 5 5z"/></svg>';
const CUP = '<svg class="give-i" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M2.5 6h9v3.6A3.4 3.4 0 0 1 8.1 13H5.9a3.4 3.4 0 0 1-3.4-3.4z"/><path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="M11.5 7.1h.8a1.5 1.5 0 0 1 0 3h-.8M5.4 1.9v2M8.6 1.9v2"/></svg>';
/**
 * The two ways to chip in, as a pair of small buttons: GitHub Sponsors and Buy Me a Coffee. In the header of every
 * page (where a phone shows the drawings alone, so each link carries its name for a screen reader and as a tooltip),
 * in the footer, on the home page and on /support/.
 */
// Light or dark. The choice is kept in this browser (uwloo.theme) and put on <html> before the page is drawn, so a
// page never flashes the other colours; with no choice the device's setting decides, as it always has.
export const THEME_BOOT = `<script>try{var t=localStorage.getItem('uwloo.theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}</script>`;
const CONTRAST = '<svg class="give-i" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path fill="currentColor" d="M8 1.8a6.2 6.2 0 0 1 0 12.4z"/></svg>';
/** The header's button: switches to the other of light and dark (app.js). */
export const themeButton = () => `<button type="button" class="theme" data-theme-flip aria-label="Switch between light and dark colours" title="Light or dark">${CONTRAST}</button>`;
/** The footer's three choices; the one in force is marked by app.js. */
export const themeChoices = () =>
  `<p class="theme-row">Light or dark: <button type="button" data-theme-set="" aria-pressed="true">Same as my device</button><button type="button" data-theme-set="light" aria-pressed="false">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></p>`;

export function giveLinks({ long = false } = {}) {
  return `<a class="give give-gh" href="${SPONSORS}" title="Sponsor uwloo on GitHub" aria-label="Sponsor on GitHub">${HEART}<span>${long ? 'Sponsor on GitHub' : 'Sponsor'}</span></a><a class="give give-bmc" href="${BMC}" title="Buy me a coffee" aria-label="Buy me a coffee">${CUP}<span>Buy me a coffee</span></a>`;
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
  return `<div class="plan-add" data-code="${esc(code)}" data-name="${esc(fmtCode(code))}" data-plan="${esc(JSON.stringify(terms))}"><span class="plan-ctl"><a class="plan-btn" href="/timetable/?t=${esc(t.t)}&amp;c=${esc(code)}">Plan a ${esc(t.n)} timetable with ${esc(fmtCode(code))}</a></span><span class="t plan-note" role="status"></span></div>`;
}

/**
 * "Plan your degree with ECON 322": Pathways' card for the course (where it'd go, what it counts toward and leads to).
 * /app.js says where it is when your grid has it.
 */
export const degreeTie = (code) => `<p class="deg-tie" data-code="${esc(code)}"><a href="/pathways/#course=${esc(code)}">Plan your degree with ${esc(fmtCode(code))}</a> <span class="t">what it counts toward and leads to, term by term</span></p>`;

export function coursePage(ctx) {
  const { course: c, cat, known, leadsTo, history, faculty, strip, hint, sectionsByTerm, curTerm, subjectHref } = ctx;
  // Version pages (/1249/math631) show one calendar's entry; links and "Check it elsewhere" follow its term.
  const version = Boolean(ctx.versionTerm);
  const linkTerm = ctx.versionTerm ?? curTerm;
  const S = c.subject;
  const N = c.number;
  const isGrad = cat.level === 'grad';
  const calendarName = isGrad ? 'Graduate Calendar' : 'Undergraduate Calendar';
  const facts = [
    c.units != null && ['Units', fmtUnits(c.units)],
    isGrad && ['Level', 'Graduate'],
    faculty && ['Faculty', FACULTY_NAMES[faculty]],
    ['Subject', `<a href="${esc(subjectHref)}">${esc(c.subjectName)}</a>`],
    c.crossListed.length && ['Cross-listed', c.crossListed.map((x) => linkCodes(fmtCode(x), known)).join(', ')],
  ].filter(Boolean);

  // What only one term asks for: its class note's sentences about getting in, and its sections' own consent, for the
  // terms people can still get into. Each goes under the heading it belongs to, after the calendar's rule and tagged
  // with its term; the note itself is with that term's sections.
  const openTerms = version ? [] : sectionsByTerm.filter((t) => t.open && t.list.length);
  const rules = openTerms.flatMap((t) => (t.notes ?? []).flatMap(noteRules).map((r) => ({ ...r, term: t.term })));
  // (Not what the calendar says already: PHYS 391's note asks for PHYS 391L, and so do its corequisites.)
  const treeOf = { pre: c.prereq, co: c.coreq, anti: c.antireq };
  const said = (r) => {
    const codes = [...r.text.matchAll(/\b(?!(?:LEC|TUT|LAB|TST|SEM)\b)([A-Z]{2,8}) ?(\d{1,3}[A-Z]{0,2})\b/g)].map((m) => m[1] + m[2]).filter((x) => x !== c.code);
    const has = new Set(treeCodes(treeOf[r.kind] ?? []));
    return codes.length > 0 && codes.every((x) => has.has(x));
  };
  const termOnly = (kind) => rules.filter((r) => r.kind === kind && !said(r)).map((r) => termLine(r.term, linkNote(r.text, known))).join('');
  const block = (id, heading, tree, kind) => {
    const extra = termOnly(kind);
    return `<section aria-labelledby="${id}"><h2 id="${id}">${heading}</h2>${tree ? renderTree(tree, known, cat.pageUrl) : `<p class="none">${extra ? 'None in the calendar.' : 'None listed.'}</p>`}${extra}</section>`;
  };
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

  const leads = leadsTo.length
    ? `<ul class="leads">${leadsTo.map((x) => `<li><a class="cc" href="${hrefFor(known, x.code)}" title="${esc(x.title)}">${esc(fmtCode(x.code))}</a></li>`).join('')}</ul>`
    : '<p class="none">No course lists it as a requisite.</p>';

  const notes = sanitize(c.notesHtml, known);
  const sectionBlocks = version ? '' : sectionsByTerm.filter((s) => s.list.length).map((s) => sectionsHtml(s, c, known)).join('\n');
  const out = elsewhereLinks(c, cat, linkTerm, curTerm);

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
    old.length &&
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

  const rail = `<header class="course-head">
  <h1>${codeBig(c.code)}<span class="title">${esc(c.title)}</span></h1>
  <dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
  ${note ? `<p class="gone-note">${note}</p>` : ''}
  ${version ? '' : ctx.changeNote ?? ''}
  ${version ? '' : planButton(c.code, ctx.plan)}
  ${version || isGrad || cat.status === 'past' ? '' : degreeTie(c.code)}
</header>
${version ? '' : stripHtml(strip, hint, sectionsByTerm, ctx.offeredTerms)}`;
  // What it's about, what it needs and what it leads to; then the pieces that differ from course to course, in two
  // stacks (this term first), and the longest of them, what r/uwaterloo says, last and across. A topics course's
  // tables have a column more (each section's topic), so its terms come before the stacks and get the whole width.
  const terms = `${version ? '' : ctx.topics ?? ''}
${sectionBlocks}`;
  const wide = !version && Boolean(ctx.topics);
  const sheet = `<div class="reqs">
  <div>
    ${desc ? `<p class="desc">${linkCodes(desc, known)}</p>` : ''}
    ${permission}
    ${block('pre-h', 'Prerequisites', c.prereq, 'pre')}
    ${c.coreq || termOnly('co') ? block('co-h', 'Corequisites', c.coreq, 'co') : ''}
    ${block('anti-h', 'Antirequisites', c.antireq, 'anti')}
    ${notes ? `<section aria-labelledby="notes-h"><h2 id="notes-h">Notes</h2><div class="notes">${notes}</div></section>` : ''}
  </div>
  <section aria-labelledby="leads-h"><h2 id="leads-h">Leads to</h2>${leads}</section>
</div>
${wide ? terms : ''}
${stacks(
    `${wide ? '' : terms}
${version ? '' : ctx.counts ?? ''}
${version ? '' : ctx.resources ?? ''}
<section aria-labelledby="out-h">
  <h2 id="out-h">Check it elsewhere for ${esc(termName(linkTerm))}</h2>
  <ul class="out">${out.map(([href, label, n]) => `<li><a href="${esc(href)}">${esc(label)}</a><small>${esc(n)}</small></li>`).join('')}</ul>
</section>`,
    `${version ? '' : ctx.offerings ?? ''}
${version ? '' : ctx.elsewhere ?? ''}
${version ? '' : ctx.uwflow ?? ''}
<section aria-labelledby="ver-h">
  <h2 id="ver-h">Calendar versions</h2>
  ${versions}
  <p class="chg-link"><a href="/changes/">What changed in each calendar</a> <span class="t">every course, year by year</span></p>
</section>`,
  )}
${version ? '' : ctx.reddit ?? ''}`;
  const body = `<article class="course">\n${split(rail, sheet, { toc: !version })}\n</article>`;

  return shell({
    title: version ? `${fmtCode(c.code)}: ${c.title}, ${cat.label} | uwloo` : `${fmtCode(c.code)}: ${c.title} | uwloo`,
    description: version
      ? `${fmtCode(c.code)} ${c.title} as listed in Waterloo’s ${cat.label} ${calendarName}.`
      : `${fmtCode(c.code)} ${c.title} at the University of Waterloo: prerequisites, antirequisites, what it leads to, and when it runs.`,
    path: version ? `/${ctx.versionTerm}/${slug(c.code)}/` : `/${slug(c.code)}/`,
    body,
    faculty,
    builtAt: ctx.builtAt,
    version: ctx.version,
  });
}

// ---------------- calendar pages (ucalendar / gradcalendar replicas) ----------------

/**
 * Every undergrad year uwloo has (Kuali's, and the older ones it hosts); links to this subject in that year
 * when the year has it, else to the year's subject list. Earlier years go to ucalendar.
 */
export function yearNav(catalogs, active, subject) {
  const items = catalogs
    .map((k) => {
      const has = subject && (!k.pageSubjects || k.pageSubjects.has(subject));
      const href = `/${k.yearCode}/${has ? `${slug(subject)}/` : ''}`;
      const missing = subject && !has ? ` class="no" title="No ${esc(subject)} courses in ${esc(k.label)}"` : '';
      return `<li><a href="${href}"${k === active ? ' aria-current="page"' : ''}${missing}>${esc(k.label)}</a></li>`;
    })
    .join('');
  const first = Math.min(...catalogs.map((k) => k.start));
  const old = ugArchiveUrl(first - 1, subject);
  return `<nav aria-label="Undergraduate calendar year"><ul class="years">${items}<li><a href="${old}">${yearLabel(first - 1)} and earlier</a></li></ul></nav>`;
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
    kinds.has('calendar') && 'Terms on uwloo come from Waterloo’s archived copies of the calendar.',
    kinds.has('opendata') && 'Where uwloo can’t read a term’s calendar, its course list is Waterloo’s course catalog for that term (UW Open Data).',
    kinds.has('link') && 'Terms marked ↗ aren’t on uwloo yet: they go to Waterloo’s archive.',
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

export function numsNav(label, courses) {
  if (!courses.length) return '';
  return `<nav class="nums" aria-label="${label || 'Course'} numbers">${label ? `<span class="nums-label">${label}</span>` : ''}${courses.map((c) => `<a href="#${c.code}">${esc(c.number)}</a>`).join('')}</nav>`;
}

/** One course on a calendar page. `opts.term` picks the term its links are for; `opts.codeHref` where the code links. */
function entryHtml(c, known, cat, opts) {
  const calendarBase = cat.pageUrl;
  const notes = sanitize(c.notesHtml, known);
  const consent = consentLine(c.consent);
  const dl = [
    consent && ['Consent', `<p>${esc(consent)}</p>`],
    c.prereq && ['Prerequisites', renderTree(c.prereq, known, calendarBase)],
    c.coreq && ['Corequisites', renderTree(c.coreq, known, calendarBase)],
    c.antireq && ['Antirequisites', renderTree(c.antireq, known, calendarBase)],
    c.crossListed.length && ['Cross-listed', c.crossListed.map((x) => linkCodes(fmtCode(x), known)).join(', ')],
  ].filter(Boolean);
  const href = opts.codeHref(c.code);
  const links = [
    [calendarCourseUrl(cat, c.pid), cat.status === 'past' ? 'Archived calendar entry' : 'Calendar entry'],
    [acalUrl(opts.term, c.subject, c.number), `Requirements, ${termName(opts.term)}`],
    [outlineUrl(c.subject, c.number), 'Course outlines'],
  ];
  return `<section class="entry" id="${c.code}">
  <h2>${href ? `<a class="cc" href="${href}">${esc(fmtCode(c.code))}</a>` : `<span class="cc">${esc(fmtCode(c.code))}</span>`} <span>${esc(c.title)}</span>${c.units != null ? `<span class="u">${fmtUnits(c.units)} units</span>` : ''}</h2>
  ${c.description ? `<p>${linkCodes(c.description, known)}</p>` : ''}
  ${notes ? `<div class="notes">${notes}</div>` : ''}
  ${dl.length ? `<dl>${dl.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}
  <p class="entry-links">${links.map(([u, label]) => `<a href="${esc(u)}">${esc(label)}</a>`).join('')}</p>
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
  const count = kinds
    .map((t) => {
      const n = plans.filter((x) => x.p.type === t).length;
      return `${n} ${n === 1 ? t.toLowerCase() : (PLAN_PLURAL[t] ?? `${t.toLowerCase()}s`)}`;
    })
    .join(', ');
  const item = (x) => {
    const what = [x.named ? `names ${x.named} ${esc(subject)} course${x.named === 1 ? '' : 's'}` : '', ...x.words.map((w) => esc(w.replace(/^Complete /, '')))].filter(Boolean).join('; ');
    return `<li><a href="/programs/${esc(x.p.slug)}/">${esc(x.p.name)}</a> <span class="t">${what}</span> <a class="sp-pw" href="/pathways/#show=${esc(x.p.slug)}">its courses in Pathways</a></li>`;
  };
  const groups = kinds.map((t) => {
    const xs = plans.filter((x) => x.p.type === t);
    return `<h3>${esc((PLAN_PLURAL[t] ?? `${t.toLowerCase()}s`).replace(/^./, (c) => c.toUpperCase()))} <span class="t">${xs.length}</span></h3><ul class="plinks">${xs.map(item).join('')}</ul>`;
  });
  return `<section class="subj-plans" aria-labelledby="sp-h"><details${plans.length <= 12 ? ' open' : ''}><summary><h2 id="sp-h">Plans built on ${esc(subject)} courses</h2> <span class="t">${plans.length}: ${esc(count)}</span></summary>
<p class="t">Majors, minors, specializations and more that name ${esc(subject)} courses or ask for them in words (“2.0 units of ${esc(subject)} at the 300-level”). Pick from them as electives toward one in <a href="/pathways/">Pathways</a>.</p>
${groups.join('')}</details></section>`;
}

/** /2627/cs: the year's undergrad courses, then grad courses from that year's latest grad calendar. */
export function yearSubjectPage(p) {
  const { cat, catalogs, gradCat, gradCatalogs, subject, subjectName, ugCourses, gradCourses, known, faculty, plans } = p;
  const both = ugCourses.length > 0 && gradCourses.length > 0;
  const counts = [
    ugCourses.length && `${plural(ugCourses.length, 'undergraduate course')} in the ${cat.label} Undergraduate Calendar`,
    gradCourses.length && `${plural(gradCourses.length, 'graduate course')} in the ${gradCat.label} Graduate Calendar`,
  ]
    .filter(Boolean)
    .join(', and ');
  const otherTerms = gradCat
    ? gradCatalogs.filter((t) => t.yearCode === cat.yearCode && t !== gradCat && t.subjects.has(subject))
    : [];
  const gradNote = gradCat
    ? `From the ${esc(gradCat.label)} Graduate Calendar.${otherTerms.length ? ` Also this year: ${otherTerms.map((t) => `<a href="/${t.term}/${slug(subject)}/">${esc(t.label)}</a>`).join(', ')}.` : ''}`
    : '';
  const body = split(
    `<header class="cal-head">
  <h1>${esc(subjectName)} (${esc(subject)})</h1>
  <p>${counts}.</p>
  ${yearNav(catalogs, cat, subject)}
</header>
${both ? numsNav('Undergraduate', ugCourses) + numsNav('Graduate', gradCourses) : numsNav('', [...ugCourses, ...gradCourses])}`,
    `${subjectPlansSection(subject, plans)}
${p.changes ?? ''}
${both ? '<h2 class="level" id="undergraduate">Undergraduate</h2>' : ''}
${entries(ugCourses.map((c) => entryHtml(c, known, cat, { term: termFrom(cat.start, 9), codeHref: (code) => hrefFor(known, code) })))}
${gradCourses.length ? `<h2 class="level" id="graduate">Graduate</h2><p class="level-note">${gradNote}</p>` : ''}
${entries(gradCourses.map((c) => entryHtml(c, known, gradCat, { term: gradCat.term, codeHref: (code) => `/${gradCat.term}/${slug(code)}/` })))}`,
  );
  return shell({
    title: `${subject} courses, ${cat.label} | uwloo`,
    description: `Every ${subjectName} (${subject}) course in Waterloo’s ${cat.label} calendars, undergraduate and graduate, with descriptions and requisites on one page.`,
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
  <p>Courses by subject: the ${esc(cat.label)} Undergraduate Calendar${gradCat ? ` and the ${esc(gradCat.label)} Graduate Calendar` : ''}. Each subject is one page, like the old ucalendar.</p>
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
  <p>Graduate courses by subject, as this term’s calendar has them.</p>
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

export function homePage({ current, catalogs, gradCatalogs, groups, courseCount, builtAt, version, pick = null, planner = null, programCount = 0, changes = null, topics = null, exchange = null }) {
  // The page opens on its search box; the heading is there for screen readers and for anything that reads outlines.
  const body = `<h1 class="vh">uwloo: Waterloo courses, what they need and when they run</h1>
<form class="go" action="/" role="search">
  <label for="home-q">Type a course code or title</label>
  <div class="url"><span aria-hidden="true">uwloo.ca/</span><input id="home-q" name="q" placeholder="cs135" autocomplete="off" autocapitalize="none" spellcheck="false" role="combobox" aria-controls="results" aria-expanded="true" autofocus></div>
</form>
<p class="lede">Prerequisites, what a course leads to, and when it actually&nbsp;runs, for ${courseCount.toLocaleString('en-CA')} Waterloo undergraduate and graduate&nbsp;courses.</p>
<ol id="results" class="results" role="listbox" aria-label="Matching courses"></ol>
<div class="home-links">
${planner ? `<p class="plan-link home-plan"><a href="/timetable/">Plan your ${esc(planner)} timetable</a> <span class="t">Add your courses; see every schedule that fits, best first.</span></p>` : ''}
${pick ? `<p class="plan-link home-plan"><a href="${esc(pick.href)}">Pick a course for ${esc(pick.name)}</a> <span class="t">All ${pick.count.toLocaleString('en-CA')} with a class, by what you’re after: easy, online, open seats, breadth and depth, a day off.</span></p>` : ''}
${changes ? `<p class="plan-link home-plan"><a href="${esc(changes.href)}">See what ${changes.upcoming ? 'changes' : 'changed'} in the ${esc(changes.label)} calendar</a> <span class="t">${changes.stats?.length ? `${esc(changes.stats.join(', '))}. ` : ''}Check the courses your plan counts on${changes.upcoming ? ` before it takes effect on September 1` : ''}.</span></p>` : ''}
${topics ? `<p class="plan-link home-plan"><a href="/topics/">See what each topics course is about</a> <span class="t">${esc(topics)}</span></p>` : ''}
<p class="plan-link home-plan"><a href="/search/">Search courses by topic</a> <span class="t">“dynamic programming”, “latin”, “fourier series”: what courses are about, from their descriptions, course websites and r/uwaterloo.</span></p>
${programCount ? `<p class="plan-link home-plan"><a href="/pathways/">Map out your degree</a> <span class="t">Your major, minors and specializations, term by term: prerequisites, course loads, and what’s still open.</span></p>
<p class="plan-link home-plan"><a href="/programs/">Browse all ${programCount} programs</a> <span class="t">Majors, minors, options and specializations, with their courses and what can’t be combined.</span></p>` : ''}
${exchange ? `<p class="plan-link home-plan"><a href="/exchange/">Find courses for an exchange</a> <span class="t">${exchange.courses.toLocaleString('en-CA')} courses at ${exchange.schools} universities that Waterloo has counted before, and what each counted as.</span></p>` : ''}
<p class="plan-link home-plan home-give"><a href="/support/">Keep uwloo free</a> <span class="t">No ads and nothing to sign up for. If it saved you time:</span> <span class="give-set">${giveLinks({ long: true })}</span></p>
</div>
<div class="home-grid">
${groups
  .map(
    (g) => `<section aria-labelledby="g-${g.key}" class="home-f${FACULTY_NAMES[g.key] ? ` f-${g.key}` : ''}"><h2 id="g-${g.key}">${esc(g.name)}</h2><ul class="cols">${g.subjects
      .map((s) => `<li><a class="cc" href="/${current.yearCode}/${slug(s.subject)}/">${esc(s.subject)}</a> <span>${esc(s.name)}</span></li>`)
      .join('')}</ul></section>`,
  )
  .join('\n')}
<section aria-labelledby="cal-h"><h2 id="cal-h">Undergraduate Calendar</h2>${yearNav(catalogs, current)}${changes ? `<p class="chg-link"><a href="/changes/">What changed in each</a> <span class="t">units, codes, cross-listings, new and gone</span></p>` : ''}</section>
${gradCatalogs.length ? `<section aria-labelledby="gcal-h"><h2 id="gcal-h">Graduate Calendar</h2>${termNav(gradCatalogs, gradCatalogs.find((t) => t.status === 'current'))}</section>` : ''}
</div>`;
  return shell({
    title: 'uwloo: Waterloo courses at a short URL',
    description: 'Waterloo course lookup: uwloo.ca/cs135 shows prerequisites, what it leads to, and when it runs.',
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
  document.getElementById('nf-msg').textContent = r.message ?? 'No page here. Check the course code, or search from the top of the page.';
  // app.js runs after this (module scripts execute in document order) and fills in suggestions.
  if (r.query) document.getElementById('suggest').dataset.query = r.query;
}
</script>`;
  return shell({ title: 'uwloo', body, builtAt, version, noindex: true });
}

export function redirectPage(to) {
  return `<!doctype html><html lang="en-CA"><head><meta charset="utf-8"><title>Redirecting</title><meta name="robots" content="noindex"><link rel="canonical" href="${SITE}${esc(to)}"><meta http-equiv="refresh" content="0; url=${esc(to)}"></head><body><p><a href="${esc(to)}">Continue to ${esc(to)}</a></p></body></html>\n`;
}
