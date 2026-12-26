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
// Needs poppler (pdftohtml, pdfinfo). The reader and its checks are scripts/lib/ugpdf.mjs.
import { execFileSync } from 'node:child_process';
import { readStore, saveTerm } from './lib/gradarchive.mjs';
import { coursePdf, oldYears, UG_DIR } from './lib/ugarchive.mjs';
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
const made = at ? at.toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }) : null;
const read = readCoursePdf(run('pdftohtml', ['-xml', '-i', '-stdout', '-enc', 'UTF-8', file]));
const store = await readStore(UG_DIR);
const ids = (doc) => new Map(doc.subjects.flatMap((s) => s.courses).map((k) => [k.split('~')[0], store.entries[k]?.id]));
const years = Object.values(store.terms).filter((t) => t.term !== year || t.source !== 'calendar').map((t) => ({ term: t.term, ids: ids(t) }));
const { problems, near } = checkRead(read, years);
if (made && pdfYear(made) !== plan.start) problems.push(`made ${made}: that's ${yearLabel(pdfYear(made))}'s calendar, not ${plan.label}'s`);

const subjects = pdfSubjects(read.subjects);
const courses = subjects.reduce((n, s) => n + s.courses.length, 0);
console.log(`${plan.label}: ${read.report.pages} pages, made ${made ?? 'on an unknown date'}; ${read.report.ids} course IDs, ${read.report.headers} headers, ${courses} courses in ${subjects.length} subjects, ${subjects.reduce((n, s) => n + (s.notes?.length ?? 0), 0)} notes`);
for (const line of read.report.stand ?? []) console.log(`  not a course: ${line}`);
for (const n of near) console.log(`  against ${n.term}: ${n.same} of ${n.both} course IDs the same${n.off.length ? ` (not ${n.off.slice(0, 8).join(', ')})` : ''}`);
for (const p of problems) console.warn(`! ${p}`);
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
    fetched: new Date().toISOString().slice(0, 10),
    stats: { pages: read.report.pages, courses, ids: read.report.ids },
    ...(catalog && { catalog }),
  },
  subjects,
  UG_DIR,
);
console.log(`Saved data/ug-archive/terms/${year}.json`);
