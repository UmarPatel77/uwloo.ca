// Reads an older undergraduate calendar's course PDF into data/ug-archive (/1819/, /1819/cs/), for the years whose
// pages ucalendar's robots.txt asks programs to stay out of. A person downloads the file in a browser:
//
//   https://ucalendar.uwaterloo.ca/1819/COURSE/pdfs/UG_Course_Chapter.pdf   2009–10 to 2019–20, the year in the address
//   https://ucalendar.uwaterloo.ca/0809/PDFS/Ch13_courses.pdf               2008–09
//   https://ucalendar.uwaterloo.ca/0708/PDFS/chapter13.courses.pdf          2007–08
//
//   node scripts/read-ug-pdf.mjs 1819 UG_Course_Chapter.pdf           read it, check it, save it
//   node scripts/read-ug-pdf.mjs 1819 UG_Course_Chapter.pdf --check   say what it reads, save nothing
//   … --force                                                         save it whatever the checks say
//
// Needs poppler (pdftohtml, pdfinfo). The reader and its checks are scripts/lib/ugpdf.mjs. The two oldest are the
// printed book's own chapter, which scripts/lib/ugbook.mjs reads, from what scripts/pdf-runs.py finds in it (python3
// with pdfminer.six). Read 2008–09 before 2007–08: its words help tell which hyphens the typesetter put in.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readStore, saveTerm } from './lib/gradarchive.mjs';
import { coursePdf, oldYears, UG_DIR } from './lib/ugarchive.mjs';
import { BOOKS, bookYear, checkBook, readBookPdf, wordsIn } from './lib/ugbook.mjs';
import { checkRead, pdfSubjects, pdfYear, readCoursePdf } from './lib/ugpdf.mjs';
import { yearLabel } from './lib/terms.mjs';

const [year, file, ...flags] = process.argv.slice(2);
const plan = oldYears().find((y) => y.yearCode === year);
if (!plan || !file) {
  console.error('node scripts/read-ug-pdf.mjs 1819 UG_Course_Chapter.pdf [--check] [--force]   (a year from 0708 to 1920)');
  process.exit(2);
}
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
// The day it was made, in Waterloo: "D:20190201050915Z" is five hours ahead.
const d = /^CreationDate:\s+D:(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d)?(?:(Z)|([+-]\d\d)'?(\d\d)?)?/m.exec(run('pdfinfo', ['-rawdates', file]));
const at = d && new Date(`${d[1]}-${d[2]}-${d[3]}T${d[4] ?? '12'}:${d[5] ?? '00'}:${d[6] ?? '00'}${d[8] ? `${d[8]}:${d[9] ?? '00'}` : 'Z'}`);
const day = (t) => t.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const made = at ? day(at) : null;
const store = await readStore(UG_DIR);
const far = (t) => Math.abs(oldYears().find((y) => y.yearCode === t.term).start - plan.start);
const others = Object.values(store.terms).filter((t) => t.term !== year || t.source !== 'calendar').sort((a, b) => far(a) - far(b));
/** Another year's courses: Map code → one thing about each (its ID, its title). */
const facts = (doc, key) => new Map(doc.subjects.flatMap((s) => s.courses).map((k) => [k.split('~')[0], store.entries[k]?.[key]]));

const book = BOOKS[year];
let read;
let checks;
if (book) {
  const pages = JSON.parse(run('python3', ['-I', fileURLToPath(new URL('./pdf-runs.py', import.meta.url)), file]));
  read = readBookPdf(pages, book, { words: book.breaks ? wordsIn(others.flatMap((t) => t.subjects.flatMap((s) => s.courses)).flatMap((k) => { const e = store.entries[k]; return e ? [e.t, ...e.d, ...e.x] : []; })) : null });
  checks = checkBook(read, others.map((t) => ({ term: t.term, titles: facts(t, 't') })));
} else {
  read = readCoursePdf(run('pdftohtml', ['-xml', '-i', '-stdout', '-enc', 'UTF-8', file]));
  checks = checkRead(read, others.map((t) => ({ term: t.term, ids: facts(t, 'id') })));
}
const { problems, near } = checks;
const from = made && (book ? bookYear : pdfYear)(made);
if (made && from !== plan.start) problems.push(`made ${made}: that's ${yearLabel(from)}'s calendar, not ${plan.label}'s`);

const subjects = pdfSubjects(read.subjects);
const courses = subjects.reduce((n, s) => n + s.courses.length, 0);
console.log(`${plan.label}: ${read.report.pages} pages, made ${made ?? 'on an unknown date'}; ${book ? '' : `${read.report.ids} course IDs, `}${read.report.headers} headers, ${courses} courses in ${subjects.length} subjects, ${subjects.reduce((n, s) => n + (s.notes?.length ?? 0), 0)} notes`);
for (const line of read.report.stand ?? []) console.log(`  not a course: ${line}`);
const unsure = (read.report.hyphens ?? []).filter((h) => !h.sure);
if (unsure.length) console.log(`  hyphens to look at: ${unsure.map((h) => `${h.text} → "${h.join}"`).join(', ')}`);
for (const n of near.slice(0, 3)) console.log(`  against ${n.term}: ${n.same} of ${n.both} ${book ? 'titles' : 'course IDs'} the same${n.off.length ? ` (not ${n.off.slice(0, 8).join(', ')})` : ''}`);
for (const p of problems.slice(0, 20)) console.warn(`! ${p}`);
if (problems.length > 20) console.warn(`! and ${problems.length - 20} more`);
if (flags.includes('--check')) process.exit(problems.length ? 1 : 0);
if (problems.length && !flags.includes('--force')) {
  console.error('Not saved. (--force saves it anyway.)');
  process.exit(1);
}

// Open Data's list for the year (2019–20 on) stays beside the calendar: it has the courses the calendar didn't
// print, most of them Laurier's, and it's what the next year's Open Data list compares with.
const have = store.terms[year];
const catalog = have?.source === 'opendata' ? { from: have.from, fetched: have.fetched, subjects: have.subjects } : have?.catalog;
await saveTerm(
  store,
  {
    term: year,
    label: plan.label,
    source: 'calendar',
    from: coursePdf(plan.start),
    asOf: made,
    fetched: day(new Date()),
    ...(book && { printed: true }),
    stats: { pages: read.report.pages, courses, ...(!book && { ids: read.report.ids }) },
    ...(catalog && { catalog }),
  },
  subjects,
  UG_DIR,
);
console.log(`Saved data/ug-archive/terms/${year}.json`);
