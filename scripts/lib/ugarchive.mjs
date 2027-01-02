// Undergraduate calendars from before Kuali that uwloo can host (uwloo.ca/2324/cs/#CS135):
//   2022–23, 2023–24   ucalendar.uwaterloo.ca/{2223,2324}/COURSE/course-{SUBJ}.html, found through the
//                      "Course Descriptions Index" of each year in academic-calendar-archive.uwaterloo.ca.
//                      ucalendar's robots.txt asks programs to stay out of every earlier year (9596 to 2122).
//   2007–08 to 2019–20 each year's course descriptions as one PDF, downloaded by a person and read here by
//                      scripts/read-ug-pdf.mjs (the first two are the printed book's chapter).
//   2020–21, 2021–22   UW Open Data's course catalog for the year's terms, standing in for the calendar (there is no
//                      PDF of their courses). 2019–20 has it too, beside the calendar (`catalog`): it lists the
//                      courses the calendar didn't print, most of them Laurier's, and it's what 2020–21 compares with.
// scripts/grad-archive.mjs reads the first and the last into data/ug-archive/, stored like data/grad-archive/
// (terms/{YYyy}.json and entries.json); builds only read that.
import { ugArchiveUrl } from '../../site/route.js';
import { dateFmt, num } from './fmt.mjs';
import { notesHtml, readStore, reqSignature, roomy } from './gradarchive.mjs';
import { split } from './layout.mjs';
import { entries, numsNav, shell, subjectList } from './render.mjs';
import { esc, fmtCode, linkCodes, slug } from './requisites.mjs';
import { termName, yearCodeFor, yearLabel } from './terms.mjs';

export const UG_DIR = 'data/ug-archive';
const OD_FIRST = 1201; // Winter 2020, the first term Open Data has
export const UG_PARSER = 1; // bump when the reader changes for these years, and the next run reads them again
const UCAL = process.env.UCAL_BASE ?? 'https://ucalendar.uwaterloo.ca';
const ACA_UG = process.env.ACA_UG_BASE ?? 'https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies';
const PDF_FIRST = 2007; // 2007–08, the first year whose course descriptions Waterloo kept as a PDF

/** A year's course descriptions as one PDF (2007–08 to 2019–20), as its page of PDFs in Waterloo's archive links it. */
export const coursePdf = (start) =>
  `${UCAL}/${yearCodeFor(start)}/${start === 2007 ? 'PDFS/chapter13.courses.pdf' : start === 2008 ? 'PDFS/Ch13_courses.pdf' : 'COURSE/pdfs/UG_Course_Chapter.pdf'}`;

/**
 * The years uwloo hosts from before Kuali (or can, once a person has downloaded the year's PDF), and where each one
 * comes from.
 */
export function oldYears({ ucal = UCAL, aca = ACA_UG } = {}) {
  const at = (start) => ({ start, yearCode: yearCodeFor(start), term: yearCodeFor(start), label: yearLabel(start) });
  const od = (start) => ({ ...at(start), kind: 'opendata', terms: [`1${String(start % 100).padStart(2, '0')}9`, `1${String((start + 1) % 100).padStart(2, '0')}1`, `1${String((start + 1) % 100).padStart(2, '0')}5`].filter((t) => Number(t) >= OD_FIRST) });
  const cal = (start) => ({ ...at(start), kind: 'ucal', start, index: `${aca}/${start}-${start + 1}/page/Course-Descriptions-Index.html`, scope: `${ucal}/${yearCodeFor(start)}/COURSE/` });
  const pdf = (start) => ({ ...at(start), kind: 'pdf' });
  return [...Array.from({ length: 2019 - PDF_FIRST }, (_, i) => pdf(PDF_FIRST + i)), od(2019), od(2020), od(2021), cal(2022), cal(2023)];
}

/**
 * data/ug-archive → one catalog per year, oldest first, shaped like the Kuali years where the pages need it.
 *   names     a subject as that year's calendar named it ("Women's Studies"), else as a later one does (names())
 *   notes     subject → the notes the calendar printed above its courses, which they point at ("See Note 2 above")
 *   printed   read from the printed book's own chapter (2007–08, 2008–09), which has no course IDs
 *   catalog   for a year read from the calendar that Open Data has too: Open Data's list, as a catalog of its own.
 *             The courses only it has are in `courses` as well, marked `unprinted`.
 */
export async function loadUgArchive({ dir = UG_DIR, names = () => null } = {}) {
  const { entries, terms } = await readStore(dir);
  const plan = new Map(oldYears().map((y) => [y.yearCode, y]));
  const read = (y, source, subjects) => {
    const cat = { yearCode: y.yearCode, start: y.start, label: y.label, kind: 'oldug', level: 'ug', status: 'past', source, terms: y.terms ?? null, subjects: new Set(), bySubject: new Map(), courses: new Map(), names: new Map(), notes: new Map() };
    for (const s of subjects) {
      if (s.dept) cat.names.set(s.code, s.dept);
      if (s.notes?.length) cat.notes.set(s.code, s.notes);
      for (const key of s.courses) {
        const e = entries[key];
        const code = key.split('~')[0];
        if (!e || cat.courses.has(code)) continue;
        const subject = /^[A-Z]+/.exec(code)[0];
        cat.courses.set(code, { code, subject, number: code.slice(subject.length), title: e.t, units: e.u, comp: e.c, cid: e.id, paras: e.d, description: e.d.join(' '), notes: e.x, signature: reqSignature(e.x), key });
      }
    }
    return cat;
  };
  const out = [];
  for (const doc of Object.values(terms)) {
    const y = plan.get(doc?.term);
    if (!y || !doc.subjects?.length) continue;
    const cat = read(y, doc.source, doc.subjects);
    if (doc.asOf) cat.asOf = doc.asOf;
    if (doc.printed) cat.printed = true;
    if (doc.catalog) {
      cat.catalog = read(y, 'opendata', doc.catalog.subjects);
      for (const [code, c] of cat.catalog.courses) if (!cat.courses.has(code)) cat.courses.set(code, { ...c, unprinted: true });
    }
    for (const k of [cat, cat.catalog].filter(Boolean)) {
      for (const c of k.courses.values()) {
        if (!k.bySubject.has(c.subject)) k.bySubject.set(c.subject, []);
        k.bySubject.get(c.subject).push(c);
      }
      for (const [subject, list] of k.bySubject) {
        list.sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));
        k.subjects.add(subject);
        if (!k.names.get(subject)) k.names.set(subject, names(subject) ?? null);
      }
      k.pageSubjects = k.subjects;
    }
    out.push(cat);
  }
  out.sort((a, b) => a.start - b.start);
  // A subject today's calendars don't have goes by the name another older year printed: the nearest one.
  for (const cat of out) {
    for (const s of cat.subjects) {
      if (cat.names.get(s)) continue;
      const near = out.filter((k) => k.names.get(s)).sort((a, b) => Math.abs(a.start - cat.start) - Math.abs(b.start - cat.start))[0];
      if (near) cat.names.set(s, near.names.get(s));
    }
  }
  return out;
}

/**
 * What a course was in one of the older calendars, for the plans of that year (Pathways): → {units(code), course(code)}. A year whose
 * courses are Open Data's has no units, and a plan's page can name a course its year's own list has dropped (SYDE 113, 0.25 unit, in
 * 2022–23): then it's what the nearest calendar that printed it says. Null where none did.
 */
export function courseThen(cats, year) {
  const own = cats.find((k) => k.start === year);
  const near = cats.filter((k) => k.source === 'calendar').sort((a, b) => Math.abs(a.start - year) - Math.abs(b.start - year));
  const units = (c) => own?.courses.get(c)?.units ?? near.map((k) => k.courses.get(c)?.units).find((u) => u != null) ?? null;
  const course = (c) => {
    const x = [own, ...near].find((k) => k?.courses.has(c))?.courses.get(c);
    return x ? { title: x.title, units: units(c) ?? 0.5 } : null;
  };
  return { units, course };
}

/**
 * For each course: the older years uwloo has it in, oldest first ({start, label, href, printed: whether the calendar
 * itself has it}), its newest entry, and what it was worth by the newest calendar that says (Open Data's list doesn't).
 */
export function ugAppearances(cats) {
  const out = new Map();
  for (const cat of cats) {
    for (const c of cat.courses.values()) {
      const a = out.get(c.code) ?? { years: [], latest: null, units: null };
      a.years.push({ start: cat.start, label: cat.label, href: `/${cat.yearCode}/${slug(c.subject)}/#${c.code}`, printed: cat.source === 'calendar' && !c.unprinted });
      a.latest = c;
      if (c.units > 0) a.units = c.units;
      out.set(c.code, a);
    }
  }
  return out;
}

/** Years as people say them: [1995, 1996, …, 2017] → "1995–96 to 2017–18"; with a gap, "1995–96 to 2006–07 and 2012–13". */
export function yearSpans(starts) {
  const spans = [];
  for (const y of [...starts].sort((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last && last[1] === y - 1) last[1] = y;
    else spans.push([y, y]);
  }
  const words = spans.map(([a, b]) => (a === b ? yearLabel(a) : `${yearLabel(a)} to ${yearLabel(b)}`));
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

// ---------------- pages ----------------

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtUnits = (u) => (u == null ? null : Number(u).toFixed(2));
const bare = (u) => u.replace(/^https?:\/\//, '');

/** Links in one old year: to the course in the same year when it's there, else to its page today. */
export function yearLinker(cat, linkable) {
  const inYear = (c) => cat.courses.get(c);
  return {
    short: true,
    has: (c) => Boolean(inYear(c)) || linkable.has(c),
    href: (c) => (inYear(c) ? `/${cat.yearCode}/${slug(inYear(c).subject)}/#${c}` : linkable.href(c)),
    retired: { has: (c) => !inYear(c) && Boolean(linkable.retired?.has(c)) },
  };
}

function entryHtml(c, cat, linker, linkable) {
  const main = linkable.href(c.code);
  const facts = [c.comp && c.comp.replace(/,/g, ', '), c.cid && `Course ID ${c.cid}`].filter(Boolean).join(' · ');
  const links = [[ugArchiveUrl(cat.start, c.subject, c.code), 'On ucalendar'], main && [main, `${fmtCode(c.code)} today`]].filter(Boolean);
  return `<section class="entry" id="${c.code}">
  <h2>${main ? `<a class="cc" href="${main}">${esc(fmtCode(c.code))}</a>` : `<span class="cc">${esc(fmtCode(c.code))}</span>`} <span>${esc(c.title)}</span>${c.units != null ? `<span class="u">${fmtUnits(c.units)} units</span>` : ''}</h2>
  ${c.paras.map((p) => `<p>${roomy(linkCodes(p, linker))}</p>`).join('\n  ')}
  ${notesHtml(c.notes, linker)}
  <p class="entry-links">${facts ? `<span class="t">${esc(facts)}</span>` : ''}${links.map(([u, label]) => `<a href="${esc(u)}">${esc(label)}</a>`).join('')}</p>
</section>`;
}

const longDay = dateFmt({ month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const OPEN_DATA = '<a href="https://openapi.data.uwaterloo.ca/api-docs">UW Open Data</a>';
const isLaurier = (c) => /W$/.test(c.number); // a course of Wilfrid Laurier University's: BUS 111W, ECON 120W

/**
 * "43 courses in the 2023–24 Undergraduate Calendar. Original: ucalendar.uwaterloo.ca/2324/COURSE/course-CS.html"
 * courses: the page's; count: how they're counted ("43 courses", or "4,099 courses in 118 subjects").
 */
function countLine(cat, courses, count, subject) {
  const original = ugArchiveUrl(cat.start, subject);
  const orig = subject ? ` Original: <a href="${esc(original)}">${esc(bare(original))}</a>` : '';
  const terms = (cat.terms ?? []).map(termName);
  const year = `<span class="nb">${esc(cat.label)}</span>`;
  if (cat.source === 'opendata') {
    return `${count(courses)} in Waterloo’s course catalog for ${year} (${esc(terms.join(', '))}), from ${OPEN_DATA}. ucalendar asks programs not to read that year’s calendar, so this stands in for it.${orig}`;
  }
  const printed = courses.filter((c) => !c.unprinted);
  const extra = courses.length - printed.length;
  const calendar = `the ${cat.printed ? 'printed ' : ''}${year} Undergraduate Calendar${cat.asOf ? `, as of ${esc(longDay(new Date(`${cat.asOf}T12:00:00Z`)))}` : ''}`;
  if (!printed.length) return `${count(courses)} in Waterloo’s course catalog for ${esc(terms.join(' and '))}, from ${OPEN_DATA}. The ${year} calendar didn’t print them.`;
  return `${count(printed)} in ${calendar}.${extra ? ` ${plural(extra, 'more course').replace('more courses', 'more')} ${extra === 1 ? 'is' : 'are'} only in Waterloo’s course catalog${subject ? ', at the end' : ''}.` : ''}${orig}`;
}

/** The notes a calendar printed above a subject's courses, with their own numbers. A long set starts folded. */
export function subjectNotes(notes, linker) {
  if (!notes?.length) return '';
  const paras = (t) => t.split('\n').map((x) => linkCodes(x, linker));
  let html = '';
  const open = []; // the lists open now, by depth
  const close = (d) => {
    while (open.length && open.at(-1) > d) {
      html += '</li></ul>';
      open.pop();
    }
  };
  for (const n of notes) {
    const d = n.m ? n.d ?? 0 : -1;
    close(d);
    if (!n.m) {
      html += paras(n.t).map((x) => `<p>${x}</p>`).join('');
      continue;
    }
    if (open.at(-1) === d) html += '</li>';
    else {
      html += '<ul>';
      open.push(d);
    }
    const [first, ...rest] = paras(n.t);
    html += `<li${d ? '' : ` id="note-${esc(n.m)}"`}><span class="nm">${/\d/.test(n.m) ? `${esc(n.m)}.` : '•'}</span> ${first}${rest.map((x) => `<br>${x}`).join('')}`;
  }
  close(-2);
  const long = notes.reduce((t, n) => t + n.t.length, 0) > 600;
  return `<section class="subj-chg cal-notes" aria-labelledby="cn-h"><details${long ? '' : ' open'}><summary><h2 id="cn-h">Notes</h2> <span class="t">from the calendar</span></summary>
${html}</details></section>`;
}

/** /2324/cs: one subject as an old year's Undergraduate Calendar had it. */
export function ugOldSubjectPage({ cat, nav, subject, courses, linkable, faculty, changes = '', builtAt, version }) {
  const name = cat.names.get(subject);
  const linker = yearLinker(cat, linkable);
  const printed = courses.filter((c) => !c.unprinted);
  const extra = courses.filter((c) => c.unprinted);
  const both = printed.length > 0 && extra.length > 0;
  const list = (cs) => entries(cs.map((c) => entryHtml(c, cat, linker, linkable)));
  const body = split(
    `<header class="cal-head">
  <h1>${name ? `${esc(name)} (${esc(subject)})` : esc(subject)}</h1>
  <p>${countLine(cat, courses, (cs) => plural(cs.length, 'course'), subject)}</p>
  ${nav}
</header>
${numsNav('', both ? printed : courses)}${both ? numsNav('Catalog only', extra) : ''}`,
    `${subjectNotes(cat.notes?.get(subject), linker)}
${changes}
${list(both ? printed : courses)}${
      both
        ? `
<section class="cal-extra" aria-labelledby="cx-h"><h2 id="cx-h">Only in the course catalog</h2>
<p class="t">The calendar didn’t print ${extra.length === 1 ? 'this one' : 'these'}. ${extra.length === 1 ? 'It’s' : 'They’re'} from ${OPEN_DATA}’s catalog for ${esc((cat.terms ?? []).map(termName).join(' and '))}, which has no units.${extra.some(isLaurier) ? ' A W at the end of the number means the course is taught at Laurier.' : ''}</p>
${list(extra)}</section>`
        : ''
    }`,
  );
  return shell({
    title: `${subject} courses, ${cat.label} | uwloo`,
    description: `Every ${name ? `${name} (${subject})` : subject} course in Waterloo’s ${cat.label} Undergraduate Calendar.`,
    path: `/${cat.yearCode}/${slug(subject)}/`,
    body,
    faculty,
    builtAt,
    version,
  });
}

export function ugOldYearPage({ cat, nav, changes = '', builtAt, version }) {
  const rows = [...cat.bySubject.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([subject, list]) => ({ subject, name: cat.names.get(subject) ?? '', ug: list.length, grad: 0 }));
  const body = split(
    `<header class="cal-head">
  <h1>${esc(cat.label)} Calendar</h1>
  <p>${countLine(cat, [...cat.courses.values()], (cs) => `${num(cs.length)} course${cs.length === 1 ? '' : 's'} in ${plural(new Set(cs.map((c) => c.subject)).size, 'subject')}`)} Each subject is one page, like the old ucalendar.</p>
  ${changes}
  ${nav}
</header>`,
    subjectList(`/${cat.yearCode}/`, rows),
  );
  return shell({
    title: `${cat.label} calendar by subject | uwloo`,
    description: `All subjects in Waterloo’s ${cat.label} Undergraduate Calendar.`,
    path: `/${cat.yearCode}/`,
    body,
    builtAt,
    version,
  });
}
