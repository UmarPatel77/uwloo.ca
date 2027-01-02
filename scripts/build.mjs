// Builds the static site into dist/. Run by GitHub Actions daily; also runnable locally:
//   node scripts/build.mjs                 (Kuali only)
//   UW_API_KEY=… node scripts/build.mjs    (adds offering history and section seats)
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { archiveSubjectPage, archiveYearPage, loadArchiveText, textMap } from './lib/archive.mjs';
import * as kuali from './lib/kuali.mjs';
import * as programsLib from './lib/programs.mjs';
import { antireqStats, coursesNamed, creditOf, pathwaysData, pathwaysPage, pathwaysPrograms, subjectPlans, unitsThen, wordsFits } from './lib/pathways.mjs';
import { gradCounts, gradPathways, gradProgramPage, gradProgramsIndexPage } from './lib/gradprograms.mjs';
import { archivePrograms, loadArchivePrograms, readArchivePage } from './lib/archiveprograms.mjs';
import { archiveParts, auditAll, kualiParts } from './lib/calendarview.mjs';
import { alsoRead, degreePlans, identicalPlans } from './lib/archivedegrees.mjs';
import { finishYear, formerAreas } from './lib/breadth.mjs';
import { addToSections, arranged, listedIn, loadClasses, noteRules, sectionsFrom } from './lib/classes.mjs';
import { needsPermission } from './lib/consent.mjs';
import { compactChanges, diffAll, exportChanges, formerCodes } from './lib/changes.mjs';
import { carriedOnNote, changesIndexPage, changesYearPage, courseChangeNote, courseChangeTag, entryText, programChangesSection, statWords, subjectChangesSection, yearChangesLink } from './lib/changelog.mjs';
import { searchDocs, searchIndex, searchPage } from './lib/search.mjs';
import { addClassTopics, officialTopics, topicsByCourse, topicsPage, topicsSection } from './lib/topics.mjs';
import { atLaurier, clearSection, countOf as elsewhereCount, cpaPage, elsewherePage, elsewhereSection, laurierSection, model as elsewhereModel, packed as elsewherePacked, schoolPage } from './lib/elsewhere.mjs';
import { loadReddit, overrideTalk, redditSection, SHOWN } from './lib/reddit.mjs';
import { categories, categoryBits, meetings, meetingsOfRows, missing, needsOf, rarity, whenText } from './lib/coursefacts.mjs';
import { flowLine, flowOf, flowSection, loadFlow } from './lib/uwflow.mjs';
import { available, entryPages, linksAboutPage, loadResources, publishFiles, resourcePage, resourcesSection, syncFiles } from './lib/resources.mjs';
import { loadHistory } from './lib/history.mjs';
import { archiveAppearances, mentionsOf, retiredCourses, retiredPage, retiredTitle } from './lib/retired.mjs';
import { offeringsSection, ranSince, termsWithData, yearOfTerm } from './lib/offerings.mjs';
import { loadOnline, pastOnline } from './lib/online.mjs';
import { layOver, loadSchedules, loadSocTerms } from './lib/schedules.mjs';
import { loadOdTerms } from './term-archive.mjs';
import { gradAppearances, loadGradArchive, oldTermIndexPage, oldTermSubjectPage, oldTerms } from './lib/gradarchive.mjs';
import { courseThen, loadUgArchive, ugAppearances, ugOldSubjectPage, ugOldYearPage, yearLinker, yearSpans } from './lib/ugarchive.mjs';
import { groupThreads } from '../site/reddit.js';
import * as opendata from './lib/opendata.mjs';
import { plannerData, plannerMoved, plannerPage, termDates, termExams } from './lib/planner.mjs';
import { homeShots } from './lib/examples.mjs';
import { nextDates, quickPicks, shortNote, shortSlug, termCourses, termPage, termSlug, termsPage, termsWithPages, yearStartOf, yearTerms } from './lib/termpages.mjs';
import { SITE, coursePage, homePage, notFoundPage, outlineUrl, redirectPage, setCalendar, setNow, setYears, supportPage, takedown, termIndexPage, termNav, termSubjectPage, yearNav, yearPage, yearSubjectPage } from './lib/render.mjs';
import { offeredHint, slug, treeCodes } from './lib/requisites.mjs';
import { shiftTerm, termCode, termName, termRange, yearLabel } from './lib/terms.mjs';

const OUT = 'dist';
const TERMS_BACK = Number(process.env.TERMS_BACK ?? 6);
const TERMS_AHEAD = Number(process.env.TERMS_AHEAD ?? 2);
const SECTION_TERMS = Number(process.env.SECTION_TERMS ?? 2); // current + next
const HISTORY_BACK = Number(process.env.HISTORY_TERMS_BACK ?? 21); // how far back courses.csv looks for "last ran" (7 years)
const byNumber = (a, b) => a.number.localeCompare(b.number, 'en', { numeric: true });
const byCode = (a, b) => a.localeCompare(b, 'en', { numeric: true });

async function write(path, content) {
  const full = join(OUT, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
}

async function writeAll(entries, n = 64) {
  for (let i = 0; i < entries.length; i += n) await Promise.all(entries.slice(i, i + n).map(([p, c]) => write(p, c)));
}

/** subject → courses, numerically sorted. */
function bySubject(courses) {
  const out = new Map();
  for (const c of courses) {
    if (!out.has(c.subject)) out.set(c.subject, []);
    out.get(c.subject).push(c);
  }
  for (const list of out.values()) list.sort(byNumber);
  return out;
}

async function main() {
  // BUILT_AT (an ISO time) pins the build's clock, so two builds of the same data can be compared byte for byte.
  const builtAt = process.env.BUILT_AT ? new Date(process.env.BUILT_AT) : new Date();
  const css = await readFile('site/style.css');
  const js = await readFile('site/app.js');
  const rjs = await readFile('site/reddit.js');
  const vjs = await readFile('site/viewer.js');
  const hash = createHash('sha1').update(css).update(js).update(rjs).update(vjs);
  for (const f of ['site/pdf.js', 'site/quest.js', 'site/reviews.js']) hash.update(await readFile(f));
  for (const dir of ['site/timetable', 'site/pathways', 'site/terms']) for (const f of (await readdir(dir)).sort()) hash.update(await readFile(join(dir, f)));
  const version = hash.digest('hex').slice(0, 8);

  // 1. Calendars (Kuali): undergrad by academic year, grad by term.
  const { ug, grad } = await kuali.loadCatalogList(builtAt);
  if (!ug.length) throw new Error('No undergraduate calendars found in Kuali');
  if (!grad.length) console.warn('! No graduate calendars found in Kuali; building undergrad only');
  for (const cat of [...ug, ...grad]) {
    cat.courses = await kuali.loadCourses(cat);
    cat.bySubject = bySubject(cat.courses.values());
    cat.subjects = new Set(cat.bySubject.keys());
  }
  // Older Graduate Calendars, Fall 2006 to Winter 2024 (data/grad-archive, from scripts/grad-archive.mjs).
  // Terms not in there yet still show in the term grid, linked to Waterloo's archive.
  const subjectNames = new Map();
  for (const cat of [...ug, ...grad]) for (const c of cat.courses.values()) if (c.subjectName) subjectNames.set(c.subject, c.subjectName);
  const oldCats = await loadGradArchive({ names: (s) => subjectNames.get(s) ?? null });
  const oldHave = new Set(oldCats.map((c) => c.term));
  const gradNav = [
    ...oldCats,
    ...oldTerms()
      .filter((t) => !oldHave.has(t.term))
      .map((t) => ({ term: t.term, label: t.label, kind: 'link', href: t.official })),
    ...grad,
  ].sort((a, b) => Number(a.term) - Number(b.term));
  // Older Undergraduate Calendars uwloo hosts, to 2023–24 (data/ug-archive); the years since 1995–96 it doesn't are ucalendar's.
  const ugOld = (await loadUgArchive({ names: (s) => subjectNames.get(s) ?? null })).filter((k) => !ug.some((c) => c.yearCode === k.yearCode));
  const ugNav = [...ugOld, ...ug];
  const ugFirst = ugNav[0]?.start;
  console.log(`Older Undergraduate Calendars: ${ugOld.map((k) => `${k.label} (${k.source})`).join(', ') || 'none'}`);
  console.log(`Older Graduate Calendars: ${oldCats.length} terms (${oldCats.filter((c) => c.source === 'opendata').length} from Open Data), ${oldCats.reduce((n, c) => n + c.courses.size, 0)} course entries`);

  // What changed in each calendar against the one before it (scripts/lib/changes.mjs): /changes/, the notes on
  // course and subject pages, and what Pathways flags. Graduate terms too, for their lists of versions.
  const ugDiffs = diffAll(ugNav);
  const gradDiffs = diffAll(grad);
  const diffInto = new Map([...ugDiffs, ...gradDiffs].map((d) => [d.to, d]));
  const diffFrom = new Map(ugDiffs.map((d) => [d.from, d]));
  for (const d of ugDiffs) {
    // Published in April, in effect on September 1: until then a calendar's changes are still to come.
    d.pending = builtAt < new Date(Date.UTC(d.to.start, 8, 1, 4));
    console.log(`Changes ${d.from.label} to ${d.to.label}${d.pending ? ' (not in effect yet)' : ''}: ${statWords(d).join(', ') || 'none'}`);
    for (const s of d.skipped) console.warn(`! Changes ${d.from.label} to ${d.to.label}: ${s.n} differences in ${s.kind} is more than a calendar changes in a year; left out`);
  }

  const current = ug.find((c) => c.status === 'current');
  const gradCurrent = grad.find((c) => c.status === 'current') ?? null;
  console.log(`Current calendars: ${current.label} undergraduate, ${gradCurrent?.label ?? 'none'} graduate`);

  // The grad calendar shown on a year's subject pages: the latest term of that academic year that has started.
  const gradForYear = (yearCode) => {
    const inYear = grad.filter((g) => g.yearCode === yearCode);
    return inYear.filter((g) => g.status !== 'future').at(-1) ?? inYear.at(-1) ?? null;
  };
  const ugYears = new Set(ug.map((c) => c.yearCode));

  // Which version of each course gets the /code/ page: the live calendars, then newer ones, then the most recent older ones.
  const priority = [
    current,
    gradCurrent,
    ...ug.filter((c) => c.status === 'future'),
    ...grad.filter((c) => c.status === 'future'),
    ...ug.filter((c) => c.status === 'past').reverse(),
    ...grad.filter((c) => c.status === 'past').reverse(),
  ].filter(Boolean);
  const primary = new Map();
  for (const cat of priority) for (const [code, course] of cat.courses) if (!primary.has(code)) primary.set(code, { cat, course });
  const known = new Set(primary.keys());

  // "Leads to": every course whose prerequisites or corequisites mention this one (undergrad and grad).
  const leadsTo = new Map();
  for (const [code, { course }] of primary) {
    for (const ref of treeCodes([...(course.prereq ?? []), ...(course.coreq ?? [])])) {
      if (ref === code || !known.has(ref)) continue;
      if (!leadsTo.has(ref)) leadsTo.set(ref, new Set());
      leadsTo.get(ref).add(code);
    }
  }

  // 2. Offerings and sections (Open Data, optional)
  const curTerm = termCode(builtAt);
  const termWindow = termRange(shiftTerm(curTerm, -TERMS_BACK), shiftTerm(curTerm, TERMS_AHEAD));
  const historyWindow = termRange(shiftTerm(curTerm, -Math.max(HISTORY_BACK, TERMS_BACK)), shiftTerm(curTerm, TERMS_AHEAD));
  let offerings = null;
  const sections = {};
  const listings = await loadClasses();
  if (opendata.enabled()) {
    try {
      offerings = await opendata.loadOfferings(historyWindow, curTerm);
      // The term students are enrolling in goes first: if network time runs short, the settled one waits.
      const secTerms = termRange(curTerm, shiftTerm(curTerm, SECTION_TERMS - 1));
      for (const term of [...secTerms].sort((a, b) => opendata.enrolling(b, builtAt) - opendata.enrolling(a, builtAt))) {
        if (offerings.terms[term]?.published) sections[term] = await opendata.loadSections(term, offerings, known, builtAt, { listed: listedIn(listings.get(term)) });
      }
    } catch (err) {
      console.warn(`! Open Data unavailable (${err.message}); building without offerings`);
      offerings = null;
    }
  } else {
    console.log('UW_API_KEY not set: skipping offering history and seats');
  }

  // What the Schedule of Classes says about each term's classes (data/classes, kept daily by scripts/classes.mjs):
  // class notes, courses taught together, reserved seats, topics, and which tutorial goes with which lecture. And, for a
  // term Open Data hasn't published yet, its classes themselves, which Waterloo calls preliminary.
  const goneContacts = new Set(JSON.parse(await readFile('data/classes/contacts.json', 'utf8').catch(() => 'null'))?.gone ?? []);
  const prelim = {};
  for (const [term, doc] of listings) {
    if (Number(term) < Number(curTerm)) continue;
    if (sections[term] && Object.keys(sections[term]).length) {
      const total = Object.values(sections[term]).reduce((n, l) => n + l.length, 0);
      console.log(`Class notes ${term}: read ${doc.read.slice(0, 10)}, ${addToSections(sections[term], doc)} of ${total} sections matched, ${Object.values(doc.courses).filter((c) => c.n).length} courses with a note`);
    } else if (doc.full && Number(term) > Number(curTerm)) {
      prelim[term] = sectionsFrom(doc);
      console.log(`Class notes ${term}: Open Data doesn't have it yet; ${Object.keys(prelim[term]).length} courses on the preliminary schedule`);
    }
  }
  const notesOf = (term, code) => listings.get(term)?.courses[code]?.n ?? [];
  // Whether a course takes permission that term: 'D' department's, 'I' instructor's consent, 'A' an application or an
  // audition, or ''. Its sections' own setting first, then the calendar's, then a note that says so for all of it.
  const permissionIn = (term, code) => {
    const said = needsPermission(sections[term]?.[code] ?? prelim[term]?.[code], primary.get(code)?.course.consent?.add ?? '');
    if (said) return said;
    for (const r of notesOf(term, code).flatMap(noteRules)) {
      if (r.kind !== 'perm' || /\b\d{3}\b/.test(r.text.replace(/https?:\S+/g, '')) || /\b(?:after|will be|added)\b/i.test(r.text)) continue;
      return /^department consent/i.test(r.text) ? 'D' : /^instructor consent/i.test(r.text) ? 'I' : /\b(?:application|audition|apply)\b/i.test(r.text) ? 'A' : /^permission numbers? (?:is|are) required/i.test(r.text) ? 'D' : '';
    }
    return '';
  };

  // Faculty colour per course, falling back to the subject's most common faculty.
  const facultyOf = new Map();
  const subjectVotes = new Map();
  if (offerings) {
    for (const [code, group] of offerings.faculty) {
      const key = opendata.FACULTY[group];
      if (!key) continue;
      facultyOf.set(code, key);
      const subj = /^[A-Z]+/.exec(code)?.[0];
      const votes = subjectVotes.get(subj) ?? {};
      votes[key] = (votes[key] ?? 0) + 1;
      subjectVotes.set(subj, votes);
    }
  }
  const subjectFaculty = (s) => Object.entries(subjectVotes.get(s) ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const faculty = (code, subject) => facultyOf.get(code) ?? subjectFaculty(subject);

  // 3. Render
  const pages = [];
  const sitemap = [];
  const ctxBase = { builtAt, version };

  // Where a course sits on a calendar page: grad terms that share a year page link there, others to their term page.
  const subjectHref = (cat, subject, code) =>
    cat.level === 'ug' || (ugYears.has(cat.yearCode) && gradForYear(cat.yearCode) === cat)
      ? `/${cat.yearCode}/${slug(subject)}/#${code}`
      : `/${cat.term}/${slug(subject)}/#${code}`;

  const historyIn = (list, code, href) => {
    const out = [];
    let prevSig = null;
    let prevKind = null;
    for (const k of list) {
      const v = k.courses.get(code);
      if (!v) {
        prevSig = null;
        continue;
      }
      // Only like with like: Kuali's requisite trees, an old calendar's notes and Open Data's text never compare.
      const kind = `${k.kind ?? 'kuali'}/${k.source ?? ''}`;
      if (kind !== prevKind) prevSig = null;
      prevKind = kind;
      // What changed against the calendar before, in words; a new course says only where it came from.
      const e = diffInto.get(k)?.items.get(code);
      const notes = e && (e.state === 'same' || e.was || e.of || e.before) ? entryText(e) : '';
      out.push({ cat: k, changed: prevSig !== null && prevSig !== v.signature, notes, href: href(k, v) });
      prevSig = v.signature;
    }
    return out;
  };

  // Every calendar a course appears in: undergrad years link to that year's subject page, grad terms to their version page.
  const historyFor = (code) => ({
    ug: historyIn(ugNav, code, (k, v) => `/${k.yearCode}/${slug(v.subject)}/#${code}`),
    grad: historyIn(grad, code, (k) => `/${k.term}/${slug(code)}/`),
    old: historyIn(oldCats, code, (k, v) => `/${k.term}/${slug(v.subject)}/#${code}`),
  });
  const leadsList = (codes, titleOf) => [...(codes ?? [])].map((c) => ({ code: c, title: titleOf(c) })).sort((a, b) => byCode(a.code, b.code));

  // r/uwaterloo mentions (data/reddit/, see tools/reddit/). Pages show the newest; /reddit/{code}.json has the rest.
  const reddit = await loadReddit();
  const flow = await loadFlow(); // UW Flow ratings and reviews (scripts/lib/uwflow.mjs), refreshed weekly
  const repo = process.env.GITHUB_REPOSITORY || 'UmarPatel77/uwloo.ca';
  let redditPages = 0;

  // Courses no longer offered (in no calendar uwloo has): Open Data's catalog history, built up a few terms
  // per build, and the scanned 1963–64 to 1994–95 calendars. They get pages, and links to them from
  // today's calendar (an antirequisite that's gone, say) go there.
  const courseHistory = await loadHistory(curTerm, opendata.enabled() ? {} : { maxNew: 0 });
  const archiveText = await loadArchiveText();
  const gradOld = gradAppearances(oldCats);
  const archive = archiveAppearances(archiveText);
  const retired = retiredCourses({ history: courseHistory, archive, current: known, grad: gradOld, ug: ugAppearances(ugOld) });
  // Past sections, Fall 2001 to Spring 2026 (data/schedules, from WClasses).
  const schedules = await loadSchedules();
  // The terms read whole from the Schedule of Classes (data/terms-soc) go over it: WClasses is short of some, and wrong
  // about more.
  const socTerms = await loadSocTerms();
  for (const [term, doc] of socTerms) layOver(schedules, term, doc.courses);
  // From Fall 2025 on, terms kept from UW Open Data (data/terms-od) take over until they're read whole: WClasses
  // stopped in early 2026, and its Spring 2026 is from before enrolment settled.
  const odTerms = await loadOdTerms();
  for (const [term, doc] of odTerms) {
    if (socTerms.has(term)) continue;
    for (const [code, rows] of Object.entries(doc.courses)) {
      const e = schedules.get(code) ?? { terms: {} };
      e.terms = { ...e.terms, [term]: rows };
      schedules.set(code, e);
    }
  }
  const through = [...odTerms.keys()].sort().at(-1);
  // Which of those classes were online (data/online), or are (the listings).
  const readOnline = await loadOnline();
  const onlineThen = pastOnline({ read: readOnline, listings });
  const whole = new Set([...socTerms.keys(), ...odTerms.keys()]);
  console.log(`Online classes: ${readOnline.size} past terms read; ${socTerms.size} terms' classes whole`);
  console.log(`Past class schedules: ${schedules.size} courses, ${[...schedules.values()].filter((e) => Object.keys(e.terms ?? {}).length).length} with sections`);
  // Undergraduate calendars a course was likely in that uwloo doesn't host: from 1995–96 if the 1994–95 scan
  // has it, else from the year it first ran, to 2023–24.
  const hostedStarts = new Set(ugNav.map((k) => k.start));
  // For the boxes that take any year: the year a subject was first taught, when that's after 1995–96 (one the 1994–95
  // scan has, or that ran in the first year of schedules, has been there all along).
  const since = new Map();
  const scanned = new Set([...archive].filter(([, a]) => a.years.some((y) => y.year === '9495')).map(([code]) => /^[A-Z]+/.exec(code)[0]));
  for (const [code, e] of schedules) {
    const first = Object.keys(e.terms ?? {}).sort()[0];
    const S = /^[A-Z]+/.exec(code)[0];
    if (first) since.set(S, Math.min(since.get(S) ?? Infinity, yearOfTerm(first)));
  }
  const firstYear = Math.min(...since.values());
  for (const [S, y] of since) if (scanned.has(S) || y <= firstYear) since.delete(S);
  setYears({ own: Math.min(...ugNav.map((k) => k.start)), since });
  const ugOlderFor = (code) => {
    const ranTerms = Object.keys(schedules.get(code)?.terms ?? {}).sort();
    const start = archive.get(code)?.years.some((y) => y.year === '9495') ? 1995 : ranTerms.length ? Math.max(1995, yearOfTerm(ranTerms[0])) : null;
    if (start == null) return [];
    const out = [];
    for (let y = start; y <= 2023; y++) if (!hostedStarts.has(y)) out.push(y);
    return out;
  };
  const linkable = { has: (c) => known.has(c) || retired.has(c), href: (c) => (known.has(c) || retired.has(c) ? `/${slug(c)}/` : null), retired };

  // Topics courses (CS 886, ECE 750, ENGL 486…): what each offering is about. Departments' term-by-term pages
  // (data/topics, kept weekly by scripts/topics.mjs), and the Graduate Calendar's numbered topic lists to Winter
  // 2024 (data/grad-topics.json, and data/grad-archive's older calendars).
  const readJsonFile = async (path, fallback) => JSON.parse(await readFile(path, 'utf8').catch(() => 'null')) ?? fallback;
  const topicFiles = [];
  for (const f of (await readdir('data/topics').catch(() => [])).filter((f) => /^\d{4}\.json$/.test(f)).sort()) topicFiles.push(await readJsonFile(`data/topics/${f}`, {}));
  const topicSources = await readJsonFile('data/topics/sources.json', {});
  const official = officialTopics({ archive: await readJsonFile('data/grad-topics.json', null), entries: await readJsonFile('data/grad-archive/entries.json', {}) });
  const titleOf = (c) => primary.get(c)?.course.title ?? (retiredTitle(retired.get(c)) || null);
  const topics = topicsByCourse(topicFiles, { titleOf, official });
  // The listing names each section's topic, for the departments that post none and the sections others leave out.
  for (const [term, doc] of listings) {
    const n = addClassTopics(topics, term, doc, { titleOf });
    if (n) console.log(`Topics ${term}: ${n} more from the Schedule of Classes`);
  }
  // A cross-listed course has its other listings' topics for the terms its own department didn't post.
  for (const [code, { course }] of primary) {
    for (const x of course.crossListed ?? []) {
      if (!topics.has(x) || !titleOf(code)) continue;
      const own = topics.get(code) ?? new Map();
      for (const [term, list] of topics.get(x)) if (!own.has(term)) own.set(term, list);
      topics.set(code, own);
    }
  }
  const topicsFor = (code, gone = false) => topicsSection(code, topics.get(code), { curTerm, official: official.get(code) ?? [], gone, onlineOf: (term, sec) => onlineThen(code, term, sec) });
  // Courses at other universities that count here (data/elsewhere, kept monthly by scripts/elsewhere.mjs):
  // Mathematics' and Engineering's exchange lists, Engineering's courses for clearing a failed first-year course,
  // Pharmacy's acceptable courses for PharmD admission, the college transfer guides and Athabasca's own decisions
  // on Waterloo courses; and the CPA's courses (cpa.json, by hand from its sources). A course since renumbered
  // goes by today's code ("MSCI 261" is MSE 261).
  const awayFiles = {};
  for (const [name, file] of [['math', 'math'], ['eng', 'eng'], ['pharm', 'pharm'], ['first', 'first'], ['college', 'colleges'], ['au', 'athabasca']]) awayFiles[name] = await readJsonFile(`data/elsewhere/${file}.json`, null);
  const awayRead = Object.fromEntries(Object.entries(awayFiles).map(([k, f]) => [k, f?.read ?? '']));
  const cpa = await readJsonFile('data/elsewhere/cpa.json', null);
  const nowOf = new Map();
  // What the calendars renumbered, year over year (MSCI 261 became MSE 261, GENE 22C became GENE 311C), then what
  // courses' own notes say they used to be. A code still in this year's calendar is itself.
  const inCalendar = (c) => (current ?? ug.at(-1))?.courses.has(c) ?? false;
  for (const d of [...ugDiffs, ...gradDiffs]) for (const [old, e] of d.items) if (e.state === 'gone' && e.how === 'renumbered' && e.to?.length === 1 && !nowOf.has(old)) nowOf.set(old, e.to[0]);
  for (const [code, x] of primary) for (const old of formerCodes(x.course)) if (!inCalendar(old) && !nowOf.has(old)) nowOf.set(old, code);
  const today = (c) => {
    let x = c;
    for (let i = 0; i < 6 && !inCalendar(x) && nowOf.has(x); i++) x = nowOf.get(x);
    return x;
  };
  const away = elsewhereModel({ math: awayFiles.math?.schools ?? [], eng: awayFiles.eng?.pages ?? [], pharm: awayFiles.pharm?.schools ?? [], first: awayFiles.first?.rows ?? [], colleges: awayFiles.college?.pages ?? [], au: awayFiles.au?.rows ?? [] }, { resolve: (c) => (inCalendar(today(c)) ? today(c) : known.has(c) || retired.has(c) ? c : '') });
  // A course's page: the ways to clear it once failed (First-Year Engineering's table), then the courses elsewhere.
  // (And for a course Laurier teaches, how to get into it.)
  const awayFor = (code, course) => `${laurierSection(course)}${clearSection(code, away, { known: linkable })}${elsewhereSection(code, away.byCourse.get(code))}`;
  {
    const n = elsewhereCount(away);
    console.log(`Courses elsewhere: ${n.schools} universities, ${n.courses} courses, ${n.hits} approvals; ${away.byCourse.size} Waterloo courses they counted as`);
  }
  console.log(`Topics: ${topics.size} courses with ${[...topics.values()].reduce((n, m) => n + [...m.values()].reduce((k, l) => k + l.length, 0), 0)} offerings named, from ${Object.keys(topicSources).length} departments' pages; ${official.size} numbered lists`);

  // Course resources (data/resources/, see tools/resources/). Hosted PDFs come from the "files" release;
  // one that isn't there yet is hidden, so a page never links to a missing file.
  const res = await loadResources();
  for (const err of res.errors) console.warn(`! data/resources/${err}`);
  const onHand = await syncFiles(res.entries, { repo, token: process.env.GITHUB_TOKEN });
  for (const e of res.entries) if (!known.has(e.codes[0])) console.warn(`! Resource ${e.id}: ${e.codes[0]} has no page on uwloo, so it's hidden`);
  const shown = res.entries.filter((e) => known.has(e.codes[0])).map((e) => available(e, onHand)).filter(Boolean);
  // Links the finder found (data/links/found.json, from scripts/find-links.mjs), minus any removed on request.
  const foundFile = JSON.parse(await readFile('data/links/found.json', 'utf8').catch(() => 'null'));
  const removedLinks = (await readFile('data/links/removed.txt', 'utf8').catch(() => ''))
    .split('\n')
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter(Boolean);
  const linkRemoved = (url) =>
    removedLinks.some((r) => (r.endsWith('*') ? url.startsWith(r.slice(0, -1)) : r.includes('/') ? url.replace(/\/$/, '') === r.replace(/\/$/, '') : new URL(url).hostname.replace(/^www\./, '') === r.replace(/^www\./, '')));
  const foundFor = new Map();
  for (const l of foundFile?.links ?? []) {
    if (linkRemoved(l.url)) continue;
    for (const c of l.codes) {
      if (!linkable.has(c)) continue;
      if (!foundFor.has(c)) foundFor.set(c, []);
      foundFor.get(c).push(l);
    }
  }
  const resourcesFor = new Map();
  for (const e of shown) {
    for (const c of e.codes) {
      if (!known.has(c)) continue;
      if (!resourcesFor.has(c)) resourcesFor.set(c, []);
      resourcesFor.get(c).push(e);
    }
  }

  // The timetable planner (/timetable/): one file of sections per term that has them. Course pages get an
  // "Add to timetable" button for these terms.
  // With each term's important dates and final exams (Open Data), for its calendar file.
  const planTerms = [];
  const termKeyDates = new Map();
  const important = Object.keys(sections).length ? await opendata.loadImportantDates() : [];
  for (const term of Object.keys(sections).sort((a, b) => Number(a) - Number(b))) {
    if (!Object.keys(sections[term]).length) continue;
    const dates = termDates(important, term);
    const exams = termExams(await opendata.loadExams(term));
    const file = plannerData(term, sections[term], { asOf: opendata.sectionsAsOf[term] ?? null, titleOf: (c) => primary.get(c)?.course.title ?? '', dates, exams, permission: (c) => permissionIn(term, c) });
    console.log(`Planner ${term}: ${dates.length} dates, final exams for ${Object.keys(file.x ?? {}).length} courses`);
    pages.push([`timetable/${term}.json`, JSON.stringify(file)]);
    termKeyDates.set(term, dates);
    planTerms.push({ term, name: file.name, asOf: file.asOf, from: file.from, courses: Object.keys(file.c).length, has: new Set(Object.keys(file.c)) });
  }
  // The term people are choosing for: the header's Courses, the home page and each subject's page go to its list.
  const nowTerm = planTerms.length ? { term: planTerms.at(-1).term, name: planTerms.at(-1).name, href: `/${termSlug(planTerms.at(-1).term)}/` } : null;
  setNow(nowTerm);
  setCalendar(current.yearCode);
  const planFor = (code) => (planTerms.some((t) => t.has.has(code)) ? planTerms.map((t) => ({ t: t.term, n: t.name, f: t.from, h: t.has.has(code) ? 1 : 0 })) : null);

  // Programs (majors, minors, options, specializations…) in the current undergraduate calendar: a page each,
  // /programs/ and /programs/combinations/, and "Counts toward" on course pages. A failure here skips them
  // rather than the whole build.
  const progCat = ug.find((c) => c.status === 'current') ?? ug.at(-1);
  let programs = null;
  let counts = new Map();
  // From Pathways' data: the rules in words each course fits (course pages), the plans built on each subject.
  let fitsByCode = new Map();
  let plansBySubject = new Map();
  // What a course can count toward (breadth, depth and the other lists), for the terms' lists of courses.
  let countsAs = [];
  try {
    programs = await programsLib.loadPrograms(progCat);
    counts = programsLib.countsToward(programs);
    const policy = await programsLib.loadPolicy(progCat, programsLib.ICC_PID);
    const icc = programsLib.parseCombinations(policy?.body ?? '');
    const { byProgram, stats } = programsLib.combosFor(icc.rows, programs, icc.rulesHtml);
    console.log(`Programs: ${programs.list.length}; combinations table ${stats.rows} rows, ${stats.plans} matched to programs, ${stats.matched}/${stats.names} names`);
    // The policy's general rules too, on the program pages ("a minor in the same subject as a major"), read by the
    // same code Pathways uses.
    try {
      const E = await import('../site/pathways/engine.js');
      programsLib.addGeneralCombos(byProgram, programs, pathwaysPrograms({ programs, combos: byProgram }), (a, b) => E.planClash(a, b));
    } catch (err) {
      console.warn(`! General combination rules left off the program pages (${err.message})`);
    }
    // The newest term with its classes out: what someone picks courses for.
    const soonest = Object.keys(sections).filter((t) => Object.keys(sections[t] ?? {}).length).sort().at(-1);
    for (const p of programs.list) {
      pages.push([`programs/${p.slug}/index.html`, programsLib.programPage({ ...ctxBase, on: soonest ? { name: termName(soonest), href: `/${termSlug(soonest)}/` } : null, p, programs, combos: byProgram, cat: progCat, known: linkable, courses: progCat.courses, subjects: new Set(progCat.subjects), changes: programChangesSection(diffInto.get(progCat), programsLib.courseRoles(p).keys(), linkable) })]);
      sitemap.push(`/programs/${p.slug}/`);
    }
    pages.push(['programs/index.html', programsLib.programsIndexPage({ ...ctxBase, programs, cat: progCat, grad: Boolean(gradCurrent) })]);
    sitemap.push('/programs/');
    if (icc.rows.length) {
      pages.push(['programs/combinations/index.html', programsLib.combinationsPage({ ...ctxBase, icc, cat: progCat, known: linkable, programs })]);
      sitemap.push('/programs/combinations/');
    }
    // Pathways (/pathways/): the degree grid, with every program and current course in one file.
    try {
      const published = Object.fromEntries(Object.entries(sections).map(([t, s]) => [t, new Set(Object.keys(s))]));
      // Each other calendar year's programs too (past ones are cached for good), so a plan follows the
      // requirements of the year someone started.
      const years = [];
      const later = [];
      // The calendar's own words for each plan, a small file each (/pathways/cal/{year}/{slug}.json), for the
      // "In the calendar's words" view; and with them the audit of what the parsed rules don't account for.
      const calItems = [];
      const calFiles = (year, label, list, partsOf, srcOf, courseLines) => {
        for (const plan of list) {
          const parts = partsOf(plan);
          if (!parts.length) continue;
          pages.push([`pathways/cal/${year}/${plan.s}.json`, JSON.stringify({ y: year, label, src: srcOf(plan), parts })]);
          calItems.push({ year, plan, parts, courseLines });
        }
      };
      const kualiCal = (cat, progs, list) => calFiles(cat.start, cat.label, list, (x) => kualiParts(progs.bySlug.get(x.s) ?? {}), (x) => (progs.bySlug.get(x.s)?.pid ? `${cat.pageUrl}#/programs/${progs.bySlug.get(x.s).pid}` : ''), true);
      for (const cat of ug) {
        if (cat === progCat) {
          years.push({ year: cat.start, label: cat.label, file: null });
          continue;
        }
        try {
          const progs = await programsLib.loadPrograms(cat);
          const pol = await programsLib.loadPolicy(cat, programsLib.ICC_PID);
          const yicc = programsLib.parseCombinations(pol?.body ?? '');
          const combos = programsLib.combosFor(yicc.rows, progs, yicc.rulesHtml).byProgram;
          const file = `pathways/programs-${cat.start}.json`;
          const list = pathwaysPrograms({ programs: progs, combos });
          // Breadth across plans: CS's waived by a specialization; Engineering's complementary studies lists.
          const fin = finishYear(list, { linesOf: (x) => kualiParts(progs.bySlug.get(x.s) ?? {}).flatMap((part) => part.l) });
          console.log(`Pathways ${cat.label}: ${fin.cse} plans' complementary studies rules read, ${fin.waives} waiving CS breadth and depth`);
          later.push({ year: cat.start, label: cat.label, list, file, courses: cat.courses });
          kualiCal(cat, progs, list);
          years.push({ year: cat.start, label: cat.label, file: `/${file}` });
        } catch (err) {
          console.warn(`! Pathways: ${cat.label} programs skipped (${err.message})`);
        }
      }
      const pw = pathwaysData({ programs, combos: byProgram, catalog: progCat, schedules, published, curTerm, retired, years, faculty: offerings?.faculty ?? new Map(), listings });
      {
        const fin = finishYear(pw.programs, { linesOf: (x) => kualiParts(programs.bySlug.get(x.s) ?? {}).flatMap((part) => part.l) });
        console.log(`Pathways ${progCat.label}: ${fin.cse} plans' complementary studies rules read, ${fin.waives} waiving CS breadth and depth`);
      }
      formerAreas([...later, { year: progCat.start, list: pw.programs }]);
      kualiCal(progCat, programs, pw.programs);
      // Each other calendar's plans, with the courses they name that have left since (their titles and units), and what the
      // ones they require were worth then.
      const unitsNow = (c) => pw.courses[c]?.[1] ?? null;
      for (const x of later) unitsThen(x.list, (c) => (x.courses.has(c) ? creditOf(x.courses.get(c)) : null), unitsNow);
      for (const x of later) pages.push([x.file, JSON.stringify({ year: x.year, label: x.label, programs: x.list, courses: coursesNamed(x.list, pw.courses, (c) => x.courses.get(c) ?? null) })]);
      // What changed in each calendar, as far as a plan can feel it (units, listings, codes), by the year it took
      // effect: for someone whose rules come from an earlier calendar.
      // (Back to 2016–17: someone finishing now can have a course from then on a transcript, under the code it had.)
      pw.ch = Object.fromEntries(ugDiffs.filter((d) => d.to.start > 2015).map((d) => [d.to.start, compactChanges(d)]).filter(([, x]) => Object.keys(x).length));
      // Where students ask about overrides on r/uwaterloo, for the override box (removals already applied).
      pw.ov = Object.fromEntries(Object.entries(overrideTalk(reddit.map)).filter(([c]) => pw.courses[c]));
      const withPlan = (x) => ({ ...x, p: programs.bySlug.get(x.s) });
      fitsByCode = new Map([...wordsFits(pw.programs, progCat.courses.keys())].map(([c, xs]) => [c, xs.map((x) => ({ p: programs.bySlug.get(x.s), rules: x.t })).filter((x) => x.p)]));
      plansBySubject = new Map([...subjectPlans(pw.programs)].map(([sj, xs]) => [sj, xs.map(withPlan).filter((x) => x.p)]));
      // Start years before the Kuali calendars (2019–20 to 2023–24): plans read from the archive's program pages
      // (data/archive-programs), named and slugged as the same plans in the later calendars (the earliest that has
      // each, the closest to them). Courses they name that the current calendar doesn't have come along from that
      // year's calendar, for their titles.
      try {
        const known = [];
        const seen = new Set();
        for (const list of [...later.sort((a, b) => a.year - b.year).map((x) => x.list), pw.programs]) {
          for (const p of list) {
            if (seen.has(p.s)) continue;
            seen.add(p.s);
            known.push(p);
          }
        }
        const subjects = new Map([...subjectNames].map(([code, name]) => [name.toLowerCase(), code]));
        for (const { year, label, pages: archived } of await loadArchivePrograms()) {
          if (years.some((y) => y.year === year)) continue;
          const then = courseThen(ugOld, year);
          const list = archivePrograms(archived, { known, subjects, units: then.units, unitsNow });
          {
            const linesByUrl = new Map(archived.map((pg) => [pg.url, null]));
            const linesOfPage = (url) => {
              if (!linesByUrl.has(url)) return [];
              if (linesByUrl.get(url) === null) linesByUrl.set(url, archiveParts(archived.find((pg) => pg.url === url)?.html ?? '').flatMap((part) => part.l));
              return linesByUrl.get(url);
            };
            const also = { pages: archived, linesOf: linesOfPage, known };
            const same = identicalPlans(list, also);
            const deg = degreePlans(list, also);
            if (same.length || deg.added.length) console.log(`Pathways ${year}: ${[...same, ...deg.added].join(', ')} from pages of their own; ${deg.totals} plans with totals of their degree's`);
            const csePage = archived.find((pg) => /Complementary-Studies/i.test(pg.url));
            const fin = finishYear(list, { linesOf: (x) => linesOfPage(x.src), cseLines: csePage ? linesOfPage(csePage.url) : [] });
            console.log(`Pathways ${year}: ${fin.cse} plans' complementary studies rules read, ${fin.shared} sharing the BCS's breadth and depth, ${fin.waives} waiving it`);
          }
          if (!list.length) continue;
          unitsThen(list, then.units, unitsNow);
          const courses = coursesNamed(list, pw.courses, then.course);
          const file = `pathways/programs-${year}.json`;
          pages.push([file, JSON.stringify({ year, label, programs: list, courses })]);
          const byUrl = new Map(archived.map((pg) => [pg.url, pg]));
          // (A degree's rules can be on more pages than its own: each is a part, under its title.)
          const more = (x) => (alsoRead.get(x) ?? []).flatMap((url) => archiveParts(byUrl.get(url)?.html ?? '').map((part) => ({ ...part, h: readArchivePage(byUrl.get(url).html).title })));
          calFiles(year, label, list, (x) => [...archiveParts(byUrl.get(x.src)?.html ?? ''), ...more(x)], (x) => x.src ?? '', false);
          years.push({ year, label, file: `/${file}` });
          console.log(`Pathways ${label} (archive): ${list.length} plans, ${list.filter((p) => known.some((q) => q.s === p.s)).length} by their later names; ${Object.keys(courses).length} older courses`);
        }
        years.sort((a, b) => a.year - b.year);
      } catch (err) {
        console.warn(`! Pathways: archived calendars skipped (${err.message})`);
      }
      // The audit: what each calendar says that the parsed rules don't account for, and how much of each checklist
      // the calendar view can place in the calendar's own lines. Known findings are in data/pathways-audit.json
      // (AUDIT_WRITE=1 rewrites it); a build says what's new, and stops for it only when asked (AUDIT_STRICT=1).
      try {
        const E = await import('../site/pathways/engine.js');
        const knownFile = new URL('../data/pathways-audit.json', import.meta.url);
        const known = JSON.parse(await readFile(knownFile, 'utf8').catch(() => '[]'));
        const audit = auditAll(calItems, E, pw.courses, known);
        pages.push(['pathways/audit.json', JSON.stringify({ years: audit.years, findings: audit.findings.slice(0, 600) })]);
        const total = Object.values(audit.years).reduce((t, y) => ({ rules: t.rules + y.rules, placed: t.placed + y.placed }), { rules: 0, placed: 0 });
        console.log(`Pathways audit: ${calItems.length} plans in the calendar's words; ${total.placed} of ${total.rules} rules found in them; ${audit.findings.length} findings, ${audit.fresh.length} new`);
        for (const f of audit.fresh.slice(0, 12)) {
          const line = `${f.y} ${f.s}: ${f.k === 'course' ? `${f.c} is named and in no rule` : `not kept: ${f.why}`} · ${f.t.slice(0, 90)}`;
          console.warn(`  ! ${line}`);
          // On GitHub Actions, also as a warning on the run's page, where it's seen without reading the log.
          if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Pathways audit::${line.replace(/%/g, '%25').replace(/\r?\n/g, ' ')}`);
        }
        if (process.env.AUDIT_WRITE) await writeFile(knownFile, `${JSON.stringify(audit.keys.sort(), null, 0).replace(/","/g, '",\n"')}\n`);
        // (Strict: the site is still written, and the build ends as failed.)
        if (process.env.AUDIT_STRICT && audit.fresh.length) {
          console.error(`Pathways audit: ${audit.fresh.length} new findings (AUDIT_STRICT)`);
          process.exitCode = 1;
        }
      } catch (err) {
        console.warn(`! Pathways audit skipped (${err.message})`);
        if (process.env.AUDIT_STRICT) process.exitCode = 1;
      }
      const json = JSON.stringify(pw);
      pages.push(['pathways/data.json', json]);
      try {
        // (Computer Science's breadth and depth as they were until Fall 2026 are in the 2025–26 calendar.)
        countsAs = categories({ now: pw.programs, before: later.find((x) => x.year === 2025)?.list ?? [], courses: pw.courses, sf: pw.sf, E: await import('../site/pathways/engine.js') });
        console.log(`Counts as: ${countsAs.map((g) => `${g.name} ${g.items.map((x) => x.set.size).join('/')}`).join('; ')}`);
      } catch (err) {
        console.warn(`! Breadth and depth lists left off the terms' pages (${err.message})`);
      }
      // Courses elsewhere, for the grid: read only when someone opens them.
      pages.push(['pathways/elsewhere.json', JSON.stringify({ ...elsewherePacked(away, awayRead), cpa })]);
      pages.push(['pathways/index.html', pathwaysPage({ ...ctxBase, cat: progCat, curTerm })]);
      sitemap.push('/pathways/');
      console.log(`Pathways: ${Object.keys(pw.courses).length} courses, ${pw.programs.length} programs, ${(json.length / 1e6).toFixed(1)} MB; calendars ${years.map((y) => y.label).join(', ')}`);
      const anti = antireqStats(pw.courses);
      console.log(`Pathways: ${anti.listings} antirequisite listings: ${anti.mutual} returned by the other course, ${anti.oneWay} one-way (${anti.courses} courses), ${anti.gone} to courses no longer in the calendar; ${anti.closed} courses not open to some programs, ${anti.only} with antirequisites for one faculty alone`);
    } catch (err) {
      console.warn(`! Pathways skipped: ${err.message}`);
    }
  } catch (err) {
    console.warn(`! Programs skipped: ${err.message}`);
    programs = null;
    counts = new Map();
  }

  // Graduate programs (master's, PhDs, graduate diplomas, accelerated programs) in the current Graduate
  // Calendar, from the same Kuali API (scripts/lib/gradprograms.mjs): a page each, /programs/grad/, "Counts
  // toward" on graduate course pages, and Pathways' list (/pathways/grad.json). A failure here skips them.
  let gradPrograms = null;
  let gradCountsBy = new Map();
  if (gradCurrent) {
    try {
      gradPrograms = await programsLib.loadPrograms(gradCurrent);
      gradCountsBy = gradCounts(gradPrograms);
      for (const p of gradPrograms.list) {
        pages.push([`programs/grad/${p.slug}/index.html`, gradProgramPage({ ...ctxBase, p, programs: gradPrograms, ugPrograms: programs, cat: gradCurrent, known: linkable })]);
        sitemap.push(`/programs/grad/${p.slug}/`);
      }
      pages.push(['programs/grad/index.html', gradProgramsIndexPage({ ...ctxBase, programs: gradPrograms, cat: gradCurrent })]);
      sitemap.push('/programs/grad/');
      const gp = gradPathways(gradPrograms, (c) => primary.get(c)?.course.title ?? '');
      const json = JSON.stringify({ cat: gradCurrent.label, ...gp });
      pages.push(['pathways/grad.json', json]);
      console.log(`Graduate programs: ${gradPrograms.list.length} (${gradPrograms.list.filter((p) => p.sections.length).length} with course lists), ${gradCountsBy.size} courses named; Pathways' list ${(json.length / 1e3).toFixed(0)} kB`);
    } catch (err) {
      console.warn(`! Graduate programs skipped: ${err.message}`);
      gradPrograms = null;
      gradCountsBy = new Map();
    }
  }

  // A course page's note on what changed: in the calendar shown (worded as still to come from April, when it's
  // published, to September 1, when it takes effect: the early warning), on its way out of it, and in a calendar
  // Kuali lists before it starts.
  const nextCat = ug.find((c) => c.status === 'future') ?? null;
  const changeNoteFor = (code, cat) => {
    if (cat.level !== 'ug') return '';
    const intoDiff = diffInto.get(cat);
    const outDiff = cat.status === 'past' ? diffFrom.get(cat) : null;
    const nextDiff = cat.status === 'current' && nextCat && diffInto.get(nextCat)?.from === cat ? diffInto.get(nextCat) : null;
    return courseChangeNote({ code, into: intoDiff?.items.get(code), intoDiff, out: outDiff?.items.get(code), outDiff, next: nextDiff?.items.get(code), nextDiff, known: linkable });
  };
  // Where a code went when it left the calendars: the last comparison that has it gone.
  const goneIn = (code) => {
    for (const d of [...ugDiffs].reverse()) {
      const entry = d.items.get(code);
      if (entry?.state === 'gone') return { entry, diff: d };
    }
    return null;
  };

  // A term's courses (/2627f/ Fall 2026, /2627w/, /2627s/): every term since Fall 2001, from the sections above
  // (today's and the next term's), data/terms-od and data/schedules. /f26/ leads to the same page.
  const termLists = new Map();
  for (const term of termRange('1019', [...Object.keys(sections), ...Object.keys(prelim), ...odTerms.keys(), '1265'].sort().at(-1))) {
    const list = termCourses(term, schedules, sections[term] ?? prelim[term] ?? null);
    if (list.courses.length) termLists.set(term, list);
  }
  const termSize = new Map([...termLists].map(([t, l]) => [t, l.courses.length]));
  const goodTerms = [...termLists.keys()].filter((t) => !shortNote(t, termSize)).sort();
  const ranIn = new Map();
  for (const [t, l] of termLists) {
    for (const { code } of l.courses) {
      // A renumbered course ran under its old code too.
      for (const c of new Set([code, today(code)])) {
        if (!ranIn.has(c)) ranIn.set(c, new Set());
        ranIn.get(c).add(t);
      }
    }
  }
  // Every code with a class in a term, one student's own arrangement included.
  const hereKept = new Map();
  const hereIn = (term) => {
    if (!hereKept.has(term)) {
      const list = [...Object.keys(sections[term] ?? prelim[term] ?? {}), ...listedIn(listings.get(term)), ...[...schedules].filter(([, e]) => e.terms?.[term]?.length).map(([c]) => c)];
      hereKept.set(term, new Set(list.flatMap((c) => [c, today(c)])));
    }
    return hereKept.get(term);
  };
  // The terms of a calendar's year a course runs in, beside its units: "Fall, Winter", the way ucalendar had [Offered:
  // F,W]. '' when a term of that year isn't known and the others don't have it.
  const runsIn = (start) => {
    const known_ = yearTerms(start).filter((t) => goodTerms.includes(t));
    return (code) => {
      const on = known_.filter((t) => hereIn(t).has(code));
      if (on.length) return on.map((t) => termName(t).split(' ')[0]).join(', ');
      return known_.length === 3 ? `not in ${yearLabel(start)}` : '';
    };
  };

  // The courses either side of each by number, for stepping through a subject: the ones in the calendars now, and for a
  // course that has left them, the two around where it was.
  const inSubject = new Map();
  for (const [code, { cat, course }] of [...primary].sort((a, b) => byCode(a[0], b[0]))) {
    if (cat.status === 'past') continue;
    if (!inSubject.has(course.subject)) inSubject.set(course.subject, []);
    inSubject.get(course.subject).push(code);
  }
  const placeIn = new Map([...inSubject.values()].flatMap((list) => list.map((code, i) => [code, i])));
  const besideOf = (code, subject) => {
    const list = inSubject.get(subject) ?? [];
    const here = placeIn.get(code);
    if (here != null) return { prev: list[here - 1] ?? null, next: list[here + 1] ?? null };
    const after = list.findIndex((c) => byCode(c, code) > 0);
    return after < 0 ? { prev: list.at(-1) ?? null, next: null } : { prev: list[after - 1] ?? null, next: list[after] };
  };

  for (const [code, { cat, course }] of primary) {
    const history = historyFor(code);
    const strip = offerings
      ? termWindow.map((term) => {
          const t = offerings.terms[term];
          const future = Number(term) > Number(curTerm);
          const early = !t?.published && prelim[term] ? { prelim: true } : {};
          const state = !t?.published ? (prelim[term]?.[code] ? 'on' : 'tbd') : t.offered.has(code) ? 'on' : 'off';
          return { term, state, now: term === curTerm, future, ...early };
        })
      : null;
    // open: whether people can still get into that term's classes, so its own rules belong beside the calendar's.
    const sectionsByTerm = [...Object.entries(sections).map(([term, data]) => [term, data, false]), ...Object.entries(prelim).map(([term, data]) => [term, data, true])]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([term, data, early]) => ({ term, list: data[code] ?? [], topics: topics.get(code)?.get(term) ?? [], notes: notesOf(term, code), read: listings.get(term)?.read ?? null, prelim: early, open: opendata.enrolling(term, builtAt) }));
    const leads = leadsList(leadsTo.get(code), (c) => primary.get(c).course.title);
    const reviews = flowOf(flow, code, course.crossListed);
    pages.push([
      `${slug(code)}/index.html`,
      coursePage({
        ...ctxBase,
        course,
        cat,
        known: linkable,
        leadsTo: leads,
        history,
        faculty: faculty(code, course.subject),
        strip,
        hint: offeredHint(course.description, course.notesHtml),
        sectionsByTerm,
        curTerm,
        plan: planFor(code),
        subjectHref: subjectHref(cat, course.subject, code),
        beside: besideOf(code, course.subject),
        ugFirst,
        ugOlder: cat.level === 'grad' ? [] : ugOlderFor(code),
        offerings: offeringsSection(code, schedules.get(code), { through, whole, onlineOf: (t, sec, row) => onlineThen(code, t, sec, row) }),
        offeredTerms: termsWithData(schedules.get(code)),
        rating: flowLine(reviews),
        uwflow: flowSection(reviews, { version, now: builtAt, ran: (date) => ranSince(schedules.get(code), date) }),
        unreviewed: Boolean(flow) && !reviews?.reviews,
        reddit: redditSection(code, reddit.map.get(code), reddit.meta, { slug: slug(code), version }),
        resources: resourcesSection(code, resourcesFor.get(code), { known: linkable, repo, found: foundFor.get(code) }),
        counts: cat.level === 'grad' ? (gradCurrent ? programsLib.countsSection(code, gradCountsBy.get(code), gradCurrent, [], { grad: true }) : '') : programsLib.countsSection(code, counts.get(code), progCat, fitsByCode.get(code) ?? []),
        changeNote: changeNoteFor(code, cat),
        changeTag: cat.level === 'ug' ? courseChangeTag({ code, into: diffInto.get(cat)?.items.get(code), intoDiff: diffInto.get(cat) }) : null,
        repo,
        topics: topicsFor(code),
        elsewhere: cat.level === 'grad' ? '' : awayFor(code, course),
        gone: goneContacts,
      }),
    ]);
    sitemap.push(`/${slug(code)}/`);
    const mentions = reddit.map.get(code);
    if (mentions && groupThreads(mentions).length > SHOWN) pages.push([`reddit/${slug(code)}.json`, JSON.stringify(mentions)]);
    if (mentions?.length) redditPages++;
  }

  // "No longer offered" pages (/msci452/).
  const stillMentioned = mentionsOf(primary, retired);
  const hostedUg = (start, code) => {
    const k = ugOld.find((c) => c.start === start);
    const c = k?.courses.get(code);
    return c ? `/${k.yearCode}/${slug(c.subject)}/#${code}` : null;
  };
  // The oldest calendar in the unbroken run up to today's: a course in it was there at least since then.
  let oldestRun = current.start;
  while (hostedStarts.has(oldestRun - 1)) oldestRun--;
  const elsewhereYears = yearSpans(Array.from({ length: 2024 - 1995 }, (_, i) => 1995 + i).filter((y) => !hostedStarts.has(y)));
  for (const r of retired.values()) {
    const subject = /^[A-Z]+/.exec(r.code)[0];
    const mentions = reddit.map.get(r.code);
    const reviews = flowOf(flow, r.code);
    const extra = topicsFor(r.code, true) + flowSection(reviews, { stats: true, version }) + redditSection(r.code, mentions, reddit.meta, { slug: slug(r.code), version }) + resourcesSection(r.code, [], { known: linkable, repo, found: foundFor.get(r.code) }) + (mentions?.length || foundFor.get(r.code)?.length || reviews?.reviews ? takedown(`/${slug(r.code)}/`, repo) : '');
    pages.push([`${slug(r.code)}/index.html`, retiredPage({ ...ctxBase, r, unrated: Boolean(flow) && !reviews, known: linkable, mentions: stillMentioned, reddit: extra, offerings: offeringsSection(r.code, schedules.get(r.code), { current: false, whole, onlineOf: (t, sec, row) => onlineThen(r.code, t, sec, row), through }), floor: courseHistory.floor, oldHave, hosted: hostedUg, elsewhere: elsewhereYears, oldest: oldestRun, faculty: faculty(r.code, subject), listsTopics: official.has(r.code), after: carriedOnNote(r.code, goneIn(r.code), linkable) })]);
    sitemap.push(`/${slug(r.code)}/`);
    if (mentions && groupThreads(mentions).length > SHOWN) pages.push([`reddit/${slug(r.code)}.json`, JSON.stringify(mentions)]);
    if (mentions?.length) redditPages++;
  }

  // Resource pages (/cs341/1249-notes/, /cs341/1249-notes/2/): the notes, then one PDF.
  let hostedPages = 0;
  for (const e of shown) {
    const { course } = primary.get(e.codes[0]);
    for (const [path, p] of entryPages(e)) {
      if (!p) {
        pages.push([`${path.slice(1)}index.html`, redirectPage(entryPages(e)[0][0])]);
        continue;
      }
      const text = await readFile(`data/resources/text/${p.file.slice(0, -4)}.txt`, 'utf8').catch(() => '');
      pages.push([`${path.slice(1)}index.html`, resourcePage({ ...ctxBase, e, p, course, known, text, repo, faculty: faculty(e.codes[0], course.subject) })]);
      sitemap.push(path);
      hostedPages++;
    }
  }

  // Grad version pages (/1249/math631): each course exactly as one term's Graduate Calendar lists it.
  // Links on them stay in that term when the other course is in the same calendar.
  let versionPages = 0;
  for (const cat of grad) {
    const linker = {
      has: (c) => known.has(c),
      href: (c) => (cat.courses.has(c) ? `/${cat.term}/${slug(c)}/` : known.has(c) ? `/${slug(c)}/` : null),
    };
    const termLeads = new Map();
    for (const [code, course] of cat.courses) {
      for (const ref of treeCodes([...(course.prereq ?? []), ...(course.coreq ?? [])])) {
        if (ref === code || !cat.courses.has(ref)) continue;
        if (!termLeads.has(ref)) termLeads.set(ref, new Set());
        termLeads.get(ref).add(code);
      }
    }
    for (const [code, course] of cat.courses) {
      pages.push([
        `${cat.term}/${slug(code)}/index.html`,
        coursePage({
          ...ctxBase,
          course,
          cat,
          known: linker,
          leadsTo: leadsList(termLeads.get(code), (c) => cat.courses.get(c).title),
          history: historyFor(code),
          faculty: faculty(code, course.subject),
          strip: null,
          hint: null,
          sectionsByTerm: [],
          curTerm,
          subjectHref: `/${cat.term}/${slug(course.subject)}/`,
          versionTerm: cat.term,
          ugFirst,
        }),
      ]);
      versionPages++;
    }
  }

  // Year pages (/2627/cs): undergrad, then that year's grad calendar.
  // Which subjects each year has a page for, so a year's links never point at a subject it doesn't have.
  for (const cat of ug) cat.pageSubjects = new Set([...cat.subjects, ...((ugYears.has(cat.yearCode) && gradForYear(cat.yearCode)?.subjects) || [])]);
  const yearSubjects = new Map(); // yearCode → [{subject, name, ug, grad}]
  for (const cat of ug) {
    const gradCat = ugYears.has(cat.yearCode) ? gradForYear(cat.yearCode) : null;
    const subjects = [...new Set([...cat.subjects, ...(gradCat?.subjects ?? [])])].sort();
    const rows = [];
    for (const subject of subjects) {
      const ugCourses = cat.bySubject.get(subject) ?? [];
      const ugCodes = new Set(ugCourses.map((c) => c.code));
      const gradCourses = (gradCat?.bySubject.get(subject) ?? []).filter((c) => !ugCodes.has(c.code));
      const name = (ugCourses[0] ?? gradCourses[0]).subjectName;
      rows.push({ subject, name, ug: ugCourses.length, grad: gradCourses.length });
      pages.push([
        `${cat.yearCode}/${slug(subject)}/index.html`,
        yearSubjectPage({
          ...ctxBase,
          cat,
          catalogs: ugNav,
          gradCat,
          gradCatalogs: grad,
          subject,
          subjectName: name,
          ugCourses,
          gradCourses,
          known,
          faculty: subjectFaculty(subject),
          plans: cat === progCat ? (plansBySubject.get(subject) ?? []) : [],
          runs: runsIn(cat.start),
          term: cat === current && nowTerm ? nowTerm : null,
          changes: subjectChangesSection(diffInto.get(cat), subject, linkable),
        }),
      ]);
      if (cat === current) sitemap.push(`/${cat.yearCode}/${slug(subject)}/`);
    }
    yearSubjects.set(cat.yearCode, rows);
    pages.push([`${cat.yearCode}/index.html`, yearPage({ ...ctxBase, cat, catalogs: ugNav, gradCat, subjects: rows, changes: yearChangesLink(diffInto.get(cat)) })]);
    sitemap.push(`/${cat.yearCode}/`);
  }

  const yearNavHtml = (cat, subject) => yearNav(ugNav, cat, subject);
  // Older undergrad year pages (/2324/cs): one subject as that year's calendar had it; /2324/cs135 → /2324/cs/#CS135.
  let ugOldPages = 0;
  for (const cat of ugOld) {
    for (const [subject, courses] of [...cat.bySubject.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      pages.push([
        `${cat.yearCode}/${slug(subject)}/index.html`,
        ugOldSubjectPage({ ...ctxBase, cat, nav: yearNavHtml(cat, subject), subject, courses, linkable, faculty: subjectFaculty(subject), changes: subjectChangesSection(diffInto.get(cat), subject, yearLinker(cat, linkable)) }),
      ]);
      sitemap.push(`/${cat.yearCode}/${slug(subject)}/`);
      ugOldPages++;
    }
    pages.push([`${cat.yearCode}/index.html`, ugOldYearPage({ ...ctxBase, cat, nav: yearNavHtml(cat), changes: yearChangesLink(diffInto.get(cat)) })]);
    sitemap.push(`/${cat.yearCode}/`);
  }

  // The changelog (/changes/, /changes/2627/): each undergraduate calendar against the one before.
  const nameOfSubject = (s) => subjectNames.get(s) ?? ugOld.map((k) => k.names.get(s)).find(Boolean) ?? null;
  for (const d of ugDiffs) {
    pages.push([`changes/${d.to.yearCode}/index.html`, changesYearPage({ ...ctxBase, diff: d, diffs: ugDiffs, names: nameOfSubject, facultyOf: subjectFaculty, known: linkable })]);
    sitemap.push(`/changes/${d.to.yearCode}/`);
  }
  pages.push(['support/index.html', supportPage({ ...ctxBase, repo })]);
  sitemap.push('/support/');
  pages.push(['changes/index.html', changesIndexPage({ ...ctxBase, diffs: ugDiffs })]);
  // The same changes as data, for anyone building on them: /changes/2627.json, and index.json to find them.
  const builtDay = ctxBase.builtAt.toISOString().slice(0, 10);
  for (const d of ugDiffs) pages.push([`changes/${d.to.yearCode}.json`, JSON.stringify(exportChanges(d, { site: SITE, built: builtDay }))]);
  pages.push(['changes/index.json', JSON.stringify({ about: 'Calendar changes on uwloo.ca, one file per Undergraduate Calendar against the one before it.', fields: `${SITE}/changes/#data-h`, built: builtDay, years: ugDiffs.map((d) => ({ calendar: d.to.label, against: d.from.label, data: `${SITE}/changes/${d.to.yearCode}.json`, page: `${SITE}/changes/${d.to.yearCode}/`, counts: d.stats })) })]);
  sitemap.push('/changes/');

  // Grad term pages (/1249/cs): one subject exactly as that term's Graduate Calendar has it.
  for (const cat of grad) {
    const rows = [];
    for (const [subject, courses] of [...cat.bySubject.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      rows.push({ subject, name: courses[0].subjectName, ug: 0, grad: courses.length });
      pages.push([
        `${cat.term}/${slug(subject)}/index.html`,
        termSubjectPage({ ...ctxBase, cat, gradCatalogs: gradNav, subject, subjectName: courses[0].subjectName, courses, known, faculty: subjectFaculty(subject) }),
      ]);
      if (cat === gradCurrent) sitemap.push(`/${cat.term}/${slug(subject)}/`);
    }
    pages.push([`${cat.term}/index.html`, termIndexPage({ ...ctxBase, cat, gradCatalogs: gradNav, subjects: rows })]);
    sitemap.push(`/${cat.term}/`);
  }

  // Older grad term pages (/1109/co): one subject as that term's calendar had it. No per-course pages:
  // /1109/co602 goes to /1109/co/#CO602.
  let oldPages = 0;
  for (const cat of oldCats) {
    for (const [subject, courses] of [...cat.bySubject.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      pages.push([
        `${cat.term}/${slug(subject)}/index.html`,
        oldTermSubjectPage({ ...ctxBase, cat, nav: termNav(gradNav, cat, subject), subject, courses, linkable, faculty: subjectFaculty(subject) }),
      ]);
      sitemap.push(`/${cat.term}/${slug(subject)}/`);
      oldPages++;
    }
    pages.push([`${cat.term}/index.html`, oldTermIndexPage({ ...ctxBase, cat, nav: termNav(gradNav, cat) })]);
    sitemap.push(`/${cat.term}/`);
  }

  // Scanned-calendar years (6364 to 9495) with OCR text: real subject pages instead of the PDF.
  const archiveIndex = {};
  for (const f of await readdir('data/archive').catch(() => [])) {
    if (/^\d{4}\.json$/.test(f)) archiveIndex[f.slice(0, 4)] = JSON.parse(await readFile(`data/archive/${f}`, 'utf8'));
  }
  let archivePages = 0;
  for (const doc of archiveText.values()) {
    for (const subj of doc.subjects) {
      pages.push([
        `${doc.year}/${subj.slug}/index.html`,
        archiveSubjectPage({ ...ctxBase, doc, s: subj, index: archiveIndex[doc.year], today: known, faculty: subjectFaculty(subj.code) }),
      ]);
      for (const a of subj.aliases) pages.push([`${doc.year}/${slug(a)}/index.html`, redirectPage(`/${doc.year}/${subj.slug}/`)]);
      sitemap.push(`/${doc.year}/${subj.slug}/`);
      archivePages++;
    }
    pages.push([`${doc.year}/index.html`, archiveYearPage({ ...ctxBase, doc })]);
    sitemap.push(`/${doc.year}/`);
  }
  // 404.html fetches /archive/{year}.json for these years: the page index, plus _text listing subjects with pages.
  for (const [year, idx] of Object.entries(archiveIndex)) {
    const doc = archiveText.get(year);
    pages.push([`archive/${year}.json`, JSON.stringify(doc ? { ...idx, _text: textMap(doc) } : idx)]);
  }

  // /cs → the current year's CS page (or the newest page that has the subject), as a real file so it isn't a 404.
  // Subjects only in older Graduate Calendars go to the newest term that has them.
  const RESERVED = new Set(['about', 'archive', 'changes', 'cpa', 'exchange', 'files', 'reddit', 'search', 'support', 'topics', 'vendor']);
  const allSubjects = new Set();
  for (const cat of [...ug, ...grad, ...oldCats]) for (const s of cat.subjects) if (!RESERVED.has(slug(s))) allSubjects.add(s);
  for (const s of allSubjects) {
    const year = [current, ...[...ug].reverse()].find((k) => yearSubjects.get(k.yearCode)?.some((r) => r.subject === s));
    const term = [...grad].reverse().find((k) => k.subjects.has(s)) ?? [...oldCats].reverse().find((k) => k.subjects.has(s));
    const target = year ? `/${year.yearCode}/${slug(s)}/` : `/${term.term}/${slug(s)}/`;
    pages.push([`${slug(s)}/index.html`, redirectPage(target)]);
  }

  const groupNames = { mat: 'Mathematics', eng: 'Engineering', sci: 'Science', hea: 'Health', env: 'Environment', art: 'Arts' };
  const homeSubjects = yearSubjects.get(current.yearCode);
  const groups = subjectVotes.size
    ? [...Object.entries(groupNames), ['other', 'Other']]
        .map(([key, name]) => ({ key, name, subjects: homeSubjects.filter((s) => (subjectFaculty(s.subject) ?? 'other') === key) }))
        .filter((g) => g.subjects.length)
    : [{ key: 'all', name: 'Subjects', subjects: homeSubjects }];

  const termHave = termsWithPages(termLists.keys());
  const termSubjectHref = (s, start) => {
    const k = ugNav.find((c) => c.start === start);
    return k && (k.pageSubjects ?? k.bySubject)?.has(s) ? `/${k.yearCode}/${slug(s)}/` : null;
  };
  const termHrefOf = (code, term) => {
    const base = linkable.href(code);
    if (!base) return null;
    return (sections[term]?.[code] ?? prelim[term]?.[code])?.length ? `${base}#sec-${term}` : schedules.get(code)?.terms?.[term] ? `${base}#t${term}` : base;
  };
  const builtPaths = new Set(pages.map(([p]) => p));
  // What each row says beside the course and its seats (scripts/lib/coursefacts.mjs). What it needs first comes from
  // the calendar of that term's own year, so a term older than the calendars here says nothing of it.
  const { bits: listBits } = categoryBits(countsAs);
  // Usually on in a season, and not this time (undergraduate courses, by the term's own calendar).
  const missingIn = (term) => {
    const year = ug.find((k) => k.start === yearStartOf(term));
    if (!year || !goodTerms.includes(term)) return [];
    return missing(term, ranIn, goodTerms, (c) => year.courses.has(c), hereIn(term));
  };
  const needsKept = new Map();
  const factsFor = (term) => {
    const year = ug.find((k) => k.start === yearStartOf(term));
    const gradOf = grad.find((k) => k.term === term) ?? (year ? gradCurrent : null);
    const live_ = sections[term] ?? prelim[term] ?? null;
    return (code, rows) => {
      const course = year?.courses.get(code) ?? gradOf?.courses.get(code) ?? null;
      let needs = null;
      if (course) {
        if (!needsKept.has(course)) {
          const n = needsOf(course.prereq, course.coreq);
          // The Graduate Calendar lists few prerequisites, and none doesn't make a graduate course one for anyone.
          needsKept.set(course, n.kind === 'none' && !year?.courses.has(code) ? { kind: 'grad', text: 'Graduate course' } : n);
        }
        needs = needsKept.get(course);
      }
      const now = (live_?.[code] ?? []).filter((x) => !arranged(x, live_));
      const meets = now.length ? meetings(now) : meetingsOfRows(rows, (sec, row) => onlineThen(code, term, sec, row));
      const known_ = course ?? primary.get(code)?.course ?? null;
      const names = [...new Set((topics.get(code)?.get(term) ?? []).map((x) => x.t).filter(Boolean))];
      return {
        meets,
        when: whenText(meets),
        needs,
        flow: flow?.courses[code] ?? null,
        units: known_ && !known_.unitsVary ? known_.units : null,
        lists: listBits.get(code) ?? 0,
        often: year && goodTerms.includes(term) ? rarity(term, ranIn.get(code) ?? new Set(), goodTerms) : null,
        topics: names,
      };
    };
  };
  // Where a term's classes come from, and whose permission a course takes in it.
  const sourceOf = (term) => {
    const od = odTerms.get(term);
    if (sections[term] && Object.keys(sections[term]).length) return { kind: 'live', asOf: opendata.sectionsAsOf[term] ?? null };
    if (prelim[term]) return { kind: 'prelim', asOf: listings.get(term).read };
    if (socTerms.has(term)) return { kind: 'soc', asOf: socTerms.get(term).read };
    return od ? { kind: 'od', final: Boolean(od.final), asOf: od.read } : { kind: 'wclasses' };
  };
  const permissionOf = (term) => (c) => (sections[term] || prelim[term] ? permissionIn(term, c) : '');
  for (const [term, { soon }] of termHave) {
    const list = termLists.get(term) ?? { courses: [], solo: 0 };
    const source = sourceOf(term);
    pages.push([
      `${termSlug(term)}/index.html`,
      termPage({ ...ctxBase, term, courses: list.courses, solo: list.solo, have: termHave, source, note: soon || prelim[term] ? '' : shortNote(term, termSize), titleOf: (c) => titleOf(c) ?? listings.get(term)?.courses[c]?.t ?? socTerms.get(term)?.courses[c]?.t ?? null, hrefOf: termHrefOf, permission: permissionOf(term), subjectName: nameOfSubject, subjectHref: termSubjectHref, facts: factsFor(term), absent: missingIn(term), groups: countsAs, rules: countsAs.length > 0 && yearStartOf(term) >= 2021, facultyOf: subjectFaculty, dates: termKeyDates.get(term) ?? [] }),
    ]);
    sitemap.push(`/${termSlug(term)}/`);
    const alias = `${shortSlug(term)}/index.html`;
    if (!builtPaths.has(alias)) pages.push([alias, redirectPage(`/${termSlug(term)}/`)]);
  }
  console.log(`Term pages: ${termLists.size} terms with courses, ${termHave.size - termLists.size} not out yet`);
  pages.push(['timetable/index.html', plannerPage({ ...ctxBase, terms: planTerms })]);
  pages.push(['terms/index.html', termsPage({ ...ctxBase, have: termHave, now: nowTerm })]);
  sitemap.push('/terms/');
  sitemap.push('/timetable/');
  // Its address until Nov 2026: saved and shared links still land, with their timetable.
  pages.push(['calendar/index.html', plannerMoved()]);
  console.log(`Planner: ${planTerms.map((t) => `${t.name} (${t.courses} courses)`).join(', ') || 'no terms with sections'}`);
  pages.push(['about/links/index.html', linksAboutPage({ ...ctxBase, repo, meta: foundFile && { links: foundFile.links.length, courses: foundFor.size, generated: foundFile.generated } })]);
  // /topics/: every topics course's sections this term and the next few.
  pages.push(['topics/index.html', topicsPage({ ...ctxBase, topics, curTerm, now: nowTerm?.term, onlineOf: onlineThen, titleOf, facultyOf: (c) => faculty(c, /^[A-Z]+/.exec(c)[0]), subjectName: nameOfSubject, sources: topicSources })]);
  sitemap.push('/topics/');
  // /exchange/: courses at other universities that have counted here, a page per university; /cpa/.
  if (away.schools.size) {
    pages.push(['exchange/index.html', elsewherePage({ ...ctxBase, model: away, read: awayRead, known: linkable, laurier: [...((current ?? ug.at(-1))?.courses.values() ?? [])].filter(atLaurier) })]);
    sitemap.push('/exchange/');
    for (const s of away.schools.values()) {
      pages.push([`exchange/${s.slug}/index.html`, schoolPage(s, { ...ctxBase, known: linkable, titleOf })]);
      sitemap.push(`/exchange/${s.slug}/`);
    }
  }
  if (cpa) {
    pages.push(['cpa/index.html', cpaPage({ ...ctxBase, cpa, known: linkable, titleOf })]);
    sitemap.push('/cpa/');
  }
  const nowList = nowTerm ? termLists.get(nowTerm.term) : null;
  const picks = nowList ? quickPicks({ term: nowTerm.term, courses: nowList.courses, source: sourceOf(nowTerm.term), facts: factsFor(nowTerm.term), permission: permissionOf(nowTerm.term) }) : [];
  pages.push(['index.html', homePage({ ...ctxBase, current, catalogs: ugNav, gradCatalogs: gradNav, groups, shots: homeShots(planTerms), now: nowList ? nowTerm : null, dates: nowList ? nextDates(termKeyDates.get(nowTerm.term), builtAt) : '', picks })]);
  sitemap.push('/');

  const meta = {
    years: ugNav.map((c) => c.yearCode),
    current: current.yearCode,
    gradTerms: grad.map((c) => c.term),
    gradOld: oldCats.map((c) => c.term),
    subjects: [...allSubjects].map(slug).sort(),
  };
  pages.push(['404.html', notFoundPage({ ...ctxBase, meta })]);

  // Courses no longer offered are in the search too, flagged (third field) so they rank after current ones.
  const search = [
    ...[...primary.entries()].map(([code, { course }]) => [code, course.title]),
    ...[...retired.values()].map((r) => [r.code, retiredTitle(r), 1]),
  ].sort((a, b) => byCode(a[0], b[0]));
  pages.push(['search.json', JSON.stringify(search)]);

  // /search/: courses by what they're about (scripts/lib/search.mjs). A failure skips it, not the build.
  try {
    const links = new Map();
    const addLinks = (code, list) => links.set(code, [...(links.get(code) ?? []), ...list]);
    for (const [code, list] of foundFor) addLinks(code, list.map((l) => ({ title: l.title, url: l.url })));
    for (const e of shown) for (const [path, p] of entryPages(e)) if (p) for (const c of e.codes) addLinks(c, [{ title: p.title ? `${e.title}: ${p.title}` : e.title, url: path }]);
    const topicTitles = new Map([...topics].map(([c, m]) => [c, [...new Set([...m.values()].flat().map((x) => x.t))]]));
    for (const [c, list] of official) topicTitles.set(c, [...new Set([...(topicTitles.get(c) ?? []), ...list.map((x) => x.t)])]);
    const docs = searchDocs({ primary, older: [...ugOld, ...oldCats], retired, reddit: reddit.map, links, topics: topicTitles });
    const { files, stats } = searchIndex(docs);
    pages.push(...files);
    pages.push(['search/index.html', searchPage({ ...ctxBase, count: docs.length })]);
    sitemap.push('/search/');
    console.log(`Search: ${stats.docs} courses, ${stats.terms} terms (${stats.lsaTerms} in LSA, ${(stats.lsaMs / 1000).toFixed(1)} s), ${(stats.bytes / 1e6).toFixed(1)} MB`);
  } catch (err) {
    console.warn(`! Search skipped: ${err.stack ?? err.message}`);
  }

  // courses.csv: every course, whether it's in the current calendars, and the last term it ran.
  // Courses that haven't run in years are the likeliest to have no outline on outline.uwaterloo.ca.
  const pastTerms = historyWindow.filter((t) => Number(t) <= Number(curTerm));
  const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csvRows = [
    ['code', 'title', 'level', 'in_current_calendar', 'last_ran_term', 'last_ran', `terms_run_since_${termName(pastTerms[0]).replace(' ', '_')}`, 'outline_search', 'reddit_mentions', 'resources', 'links_found', 'uwloo'],
  ];
  for (const [code, { cat, course }] of [...primary.entries()].sort((a, b) => byCode(a[0], b[0]))) {
    const ran = offerings ? pastTerms.filter((t) => offerings.terms[t]?.offered.has(code)) : [];
    const last = ran.at(-1) ?? '';
    csvRows.push([
      code,
      course.title,
      cat.level === 'grad' ? 'graduate' : 'undergraduate',
      cat.status === 'past' ? 'no' : 'yes',
      last,
      last ? termName(last) : offerings ? 'not since ' + termName(pastTerms[0]) : 'unknown (no UW_API_KEY)',
      offerings ? ran.length : '',
      outlineUrl(course.subject, course.number),
      reddit.map.get(code)?.length ?? 0,
      resourcesFor.get(code)?.length ?? 0,
      foundFor.get(code)?.length ?? 0,
      `${SITE}/${slug(code)}/`,
    ]);
  }
  for (const r of [...retired.values()].sort((a, b) => byCode(a.code, b.code))) {
    const S = /^[A-Z]+/.exec(r.code)[0];
    const N = r.code.slice(S.length);
    const last = r.od?.ran.at(-1) ?? '';
    csvRows.push([
      r.code,
      retiredTitle(r),
      r.od?.career === 'GRD' || r.ga || Number.parseInt(N, 10) >= 600 ? 'graduate' : 'undergraduate',
      'no (no longer offered)',
      last,
      last ? termName(last) : r.od ? 'no classes in Open Data' : r.ga ? `in Graduate Calendars to ${r.ga.terms.at(-1).label}` : `in calendars to ${(r.ug ?? r.arch).years.at(-1).label}`,
      offerings ? pastTerms.filter((t) => offerings.terms[t]?.offered.has(r.code)).length : '',
      outlineUrl(S, N),
      reddit.map.get(r.code)?.length ?? 0,
      0,
      foundFor.get(r.code)?.length ?? 0,
      `${SITE}/${slug(r.code)}/`,
    ]);
  }
  pages.push(['courses.csv', `${csvRows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`]);
  pages.push(['sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map((p) => `<url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`]);
  pages.push(['robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`]);
  pages.push(['CNAME', 'uwloo.ca\n']);
  pages.push(['.nojekyll', '']);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await cp('site', OUT, { recursive: true });
  await writeAll(pages);
  const fileBytes = await publishFiles(new Set(shown.flatMap((e) => e.parts.map((p) => p.file).filter(Boolean))), { out: join(OUT, 'files') });
  const gradOnly = [...primary.values()].filter((p) => p.cat.level === 'grad').length;
  console.log(`Wrote ${pages.length} files to ${OUT}/ (${primary.size} course pages, ${retired.size} no longer offered (${[...retired.values()].filter((r) => r.od).length} from Open Data), ${gradOnly} from the Graduate Calendar, ${versionPages} grad term versions, ${oldPages} older grad subject pages, ${ugOldPages} older undergrad subject pages, ${archivePages} scanned-calendar subject pages, ${redditPages} with r/uwaterloo mentions${reddit.removed ? `, ${reddit.removed} removal requests applied` : ''}, ${shown.length} resources on ${resourcesFor.size} courses, ${[...foundFor.values()].reduce((n, x) => n + x.length, 0)} found links on ${foundFor.size} courses, ${hostedPages} hosted PDFs, ${(fileBytes / 1e6).toFixed(1)} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
