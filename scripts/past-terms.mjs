// A past term's classes, whole, from Waterloo's Schedule of Classes itself (classes.uwaterloo.ca), which still answers
// for every term back to Fall 2001: every class that wasn't cancelled, its seats, its usual week, and whether it was
// online. Into data/terms-soc/{term}.json, which the build lays over WClasses' copy (layOver, scripts/lib/schedules.mjs).
// That copy has no Fall 2001 to Winter 2004 to speak of and little of Fall 2024; in Fall 2015, an ordinary term, it's
// short 93 courses, has 53 that didn't run, and gives 1 class in 11 the wrong time or half of it.
//
// Polite like scripts/classes.mjs: robots.txt first, one request at a time, a second apart, and a name of its own. It
// asks for every subject that had a class in the years around the term, or is in that time's calendars: 175 to 250
// pages, about four minutes a term. A term that's over doesn't change, so each is read once, and one with a page
// missing isn't saved. The daily run of .github/workflows/classes.yml reads a few, newest first, until they're all in,
// then each term when it ends.
//
//   node scripts/past-terms.mjs                      the newest terms not read yet, until the time's up
//   node scripts/past-terms.mjs --terms 1249,1019    just these, again if they've been read
//   node scripts/past-terms.mjs --minutes 40         how long
//   node scripts/past-terms.mjs --from dir --terms 1249    from saved pages ({dir}/1249/CS-under.html), asking for nothing
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isEmpty, meetsOf, parseListing, socUrl } from './lib/classes.mjs';
import { mainOf } from './lib/coursefacts.mjs';
import { deliveryOf, KEYS, ONLINE_DIR } from './lib/online.mjs';
import { loadSchedules, SOC_DIR } from './lib/schedules.mjs';
import { termCode, termName } from './lib/terms.mjs';
import { fileText } from './classes.mjs';
import { decodeBody } from './grad-archive.mjs';
import { loadOdTerms } from './term-archive.mjs';
import { fetcher } from './topics.mjs';

const UA = 'uwloo.ca-classes/1.0 (+https://uwloo.ca)';
const GIVE_UP = 5; // failures in a row: the site is down or has shut uwloo out, so stop asking

// ---------------- a class ----------------

const noZero = (t) => String(t ?? '').replace(/^0(\d)/, '$1');
const WEEK = ['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su'];
const DAY = /Th|Sa|Su|[MTWF]/g;
const TERM = 12; // weeks, for a meeting with no dates of its own
/**
 * When a class met in a usual week, from every meeting it's listed with: "14:30-15:20 MWF", or two times, the one with
 * more of them first: "13:00-14:20 MF, 11:30-12:20 T". The listing puts make-up days and midterms among them, a date
 * each and often first; a time it kept for under a third as many weeks as its main one is one of those.
 */
export function usualWeek(meets) {
  const by = new Map(); // "14:30-15:20" → Map(day → weeks)
  for (const m of meets) {
    const weeks = m.from && m.to ? Math.round((Date.parse(m.to) - Date.parse(m.from)) / 604800000) + 1 : TERM;
    const time = `${noZero(m.start)}-${noZero(m.end)}`;
    if (!by.has(time)) by.set(time, new Map());
    for (const d of m.days.match(DAY) ?? ['']) by.get(time).set(d, (by.get(time).get(d) ?? 0) + weeks);
  }
  const most = Math.max(0, ...[...by.values()].flatMap((x) => [...x.values()]));
  return [...by]
    .map(([time, days]) => [time, [...days].filter(([, n]) => n * 3 >= most)])
    .filter(([, days]) => days.length)
    .map(([time, days]) => [time, days.map(([d]) => d).sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b)), days.reduce((n, [, w]) => n + w, 0)])
    .sort((a, b) => b[2] - a[2] || WEEK.indexOf(a[1][0]) - WEEK.indexOf(b[1][0]))
    .map(([time, days]) => `${time} ${days.join('')}`.trim())
    .join(', ');
}

/** Someone's credit for a course they took somewhere else, which the listing has as a class of one seat. */
const credit = (code, s) => /XX/.test(code) || s.loc === 'OFF EXCHANGE' || (s.loc === 'OFF OTHER' && s.cap === 1);
/**
 * A parsed course → its main classes, [sec, cap, enrolled, time, kind?]. kind: 'o' online, 'p' part online, 'd' distance
 * ed. A cancelled class didn't run, and an exchange credit isn't one. The listing has no instructor or room.
 */
export function classRows(course, term) {
  const live = course.sections.filter((s) => s.off !== 'cancelled' && !credit(course.code, s));
  return mainOf(live, (s) => s.sec.slice(0, 3))
    .map((s) => {
      const kind = KEYS[deliveryOf(s.loc)];
      return [s.sec, s.cap, s.enrl, usualWeek(meetsOf(term, s.when)), ...(kind ? [kind] : [])];
    })
    .sort((a, b) => a[0].localeCompare(b[0]) || a.length - b.length);
}

// ---------------- a term ----------------

/** The subjects uwloo knows had a class, by term: Map term → ["CS/under", …]. */
export function subjectsOf(schedules, odTerms = new Map()) {
  const out = new Map();
  const add = (term, code) => {
    if (!out.has(term)) out.set(term, new Set());
    out.get(term).add(`${code.replace(/\d.*$/, '')}/${Number(/\d+/.exec(code)?.[0] ?? 0) >= 600 ? 'grad' : 'under'}`);
  };
  for (const [code, e] of schedules) for (const term of Object.keys(e.terms ?? {})) add(term, code);
  for (const [term, doc] of odTerms) for (const code of Object.keys(doc.courses)) add(term, code);
  return new Map([...out].map(([term, set]) => [term, [...set].sort()]));
}
const subjectsIn = async (path) =>
  JSON.parse(await readFile(path, 'utf8'))
    .subjects.flatMap((s) => [s.code, ...(s.aliases ?? [])])
    .filter((c) => /^[A-Z]{2,8}$/.test(c));
/** The pages to ask for, for all of a term: every subject with a class within four years of it. */
export async function pagesFor(term, by) {
  const t = Number(term);
  const near = (from, to) => [...by].filter(([x]) => Number(x) >= from && Number(x) <= to).flatMap(([, list]) => list);
  if (t >= 1069) return [...new Set(near(t - 40, t + 40))].sort();
  // uwloo has less to go by before that: every year to 2009, and the calendars on either side.
  const under = [...(await subjectsIn('data/archive-text/9495.json')), ...(await subjectsIn('data/ug-archive/terms/0708.json'))];
  const grad = await subjectsIn('data/grad-archive/terms/1069.json');
  return [...new Set([...near(1019, 1099), ...under.map((s) => `${s}/under`), ...grad.map((s) => `${s}/grad`)])].sort();
}

/**
 * One term → {doc, pages, failed, off}: doc is {term, read, courses: {CS135: {s: rows, t?}}}, or null when a page didn't
 * come (it's asked for once more at the end). t: the listing's short title, for a course no calendar uwloo has names.
 */
export async function readTerm(term, pages, get, { late = () => false, named = () => true, now = new Date(), log = console } = {}) {
  const courses = {};
  let off = 0;
  let asked = 0;
  let row = 0;
  const again = [];
  const ask = async (key) => {
    const [subject, level] = key.split('/');
    const r = await get(socUrl(term, subject, { grad: level === 'grad' }));
    asked++;
    const list = r.status === 200 ? parseListing(r.html) : [];
    if (r.status !== 200 || (!list.length && !isEmpty(r.html) && !/Your selection was:/i.test(r.html))) return false;
    for (const c of list) {
      off += c.sections.filter((s) => s.off === 'cancelled').length;
      const rows = classRows(c, term);
      if (rows.length) courses[c.code] = named(c.code) ? { s: rows } : { t: c.title, s: rows };
    }
    return true;
  };
  for (const key of pages) {
    if (late()) return { doc: null, pages: asked, failed: again.length, late: true };
    if (await ask(key)) row = 0;
    else if ((again.push(key), ++row) >= GIVE_UP) return { doc: null, pages: asked, failed: again.length };
  }
  const failed = [];
  for (const key of again) if (!(await ask(key))) failed.push(key);
  if (failed.length) log.warn(`! ${termName(term)}: ${failed.join(', ')} didn't come; not saved`);
  return { doc: failed.length ? null : { term, read: now.toISOString().slice(0, 10), courses }, pages: asked, failed: failed.length, off };
}

/**
 * The courses that have a page to name them, by the calendars in data/: a title from the listing ("Intro to
 * Microeconomics") is only for the rest, and for a test slot or a seminar like PHYS 10, which has no page.
 */
async function namedCourses() {
  const out = new Set();
  for (const dir of ['data/ug-archive', 'data/grad-archive']) for (const key of Object.keys(JSON.parse(await readFile(`${dir}/entries.json`, 'utf8')))) if (/\d{3}/.test(key)) out.add(key.split('~')[0]);
  return out;
}
/** Pages kept in a folder, as the answers to get(). */
const kept = (dir) => async (url) => {
  const u = new URL(url).searchParams;
  const html = await readFile(`${dir}/${u.get('sess')}/${u.get('subject')}-${u.get('level')}.html`, 'utf8').catch(() => null);
  return { status: html === null ? 404 : 200, url, html: html ?? '' };
};

export async function main(argv = process.argv.slice(2), { now = new Date(), dir = SOC_DIR, online = ONLINE_DIR, get = null, log = console, by = null, pages = pagesFor, named = null } = {}) {
  const args = argv.join(' ');
  const want = /--terms[= ](\S+)/.exec(args)?.[1]?.split(',') ?? null;
  const from = /--from[= ](\S+)/.exec(args)?.[1] ?? null;
  const deadline = Date.now() + Number(/--minutes[= ](\d+)/.exec(args)?.[1] ?? 40) * 60_000;
  get ??= from ? kept(from) : fetcher({ log, ua: UA, pause: 1000, decode: decodeBody });
  by ??= subjectsOf(await loadSchedules(), await loadOdTerms());
  named ??= await namedCourses();
  const have = new Set((await readdir(dir).catch(() => [])).map((f) => f.replace('.json', '')));
  const over = [...by.keys()].filter((t) => Number(t) < Number(termCode(now))).sort().reverse();
  let saved = 0;
  for (const term of want ?? over.filter((t) => !have.has(t))) {
    const list = await pages(term, by);
    if (!list.length) continue;
    if (!from && Date.now() + list.length * 1100 > deadline) break; // not enough time left to finish it
    const r = await readTerm(term, list, get, { late: () => Date.now() > deadline, named: (c) => named.has(c), now, log });
    if (r.late) break;
    if (!r.doc) {
      log.warn(`! ${termName(term)}: ${r.failed} of ${r.pages} pages failed; stopping`);
      process.exitCode = 1;
      break;
    }
    const rows = Object.values(r.doc.courses).flatMap((c) => c.s);
    const n = (k) => rows.filter((x) => x[4] === k).length;
    log.log(`${termName(term)} (${term}): ${r.pages} pages; ${Object.keys(r.doc.courses).length} courses, ${rows.length} classes (${n('o')} online, ${n('p')} part online, ${n('d')} by distance); ${r.off} cancelled ones left out`);
    await mkdir(dir, { recursive: true });
    await writeFile(`${dir}/${term}.json.part`, fileText(r.doc));
    await rename(`${dir}/${term}.json.part`, `${dir}/${term}.json`);
    await rm(`${online}/${term}.json`, { force: true }); // (its online classes, read on their own before: it has them)
    saved++;
  }
  log.log(`Saved ${saved} term${saved === 1 ? '' : 's'} to ${dir}/`);
  return { saved };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
