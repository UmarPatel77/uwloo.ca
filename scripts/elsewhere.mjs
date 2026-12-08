#!/usr/bin/env node
// Courses taken at another school that count at Waterloo: the lists that say which, into data/elsewhere/.
//
//   node scripts/elsewhere.mjs                 read them all
//   node scripts/elsewhere.mjs --only math     just one (math, eng, pharm, first, colleges, athabasca)
//   node scripts/elsewhere.mjs --from x.json   pages from a file {url: html}, not the network (the tests)
//
//   math.json       Mathematics' exchange course equivalencies: {source, read, schools: [{name, country, rows}]}
//   eng.json        Engineering's course packages, a page per partner school: {source, read, pages: [{url, name,
//                   country, rows}]}
//   pharm.json      the School of Pharmacy's acceptable courses for PharmD admission: {…, schools: [{name, reqs}]}
//   first.json      Engineering's approved courses for clearing failed 1A and 1B courses: {…, rows}
//   colleges.json   the college pathway pages' unofficial transfer guides: {…, pages: [{url, title, colleges}]}
//   athabasca.json  Athabasca University's own decisions on Waterloo courses (one request to its transfer credit
//                   search): {…, rows}
//
// Each row is the page's own words; lib/elsewhere.mjs works out what they mean when the site is built. A page
// that can't be read, or that comes back with far fewer rows than last time, keeps what was read before: a
// faculty's site having a bad day must not empty the list. Engineering's older tables name a student beside the
// term; only the term's month is ever kept (lib/elsewhere.mjs termLabel), so no name reaches this repository.
//
// Polite like the topics reader: robots.txt first, one request at a time, a pause between them, a plain
// User-Agent that says who is asking.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { AU_PAGE, AU_URL, COLLEGE_INDEX, COLLEGE_URLS, ENG_URL, FIRST_URL, MATH_URL, PHARM_URL, collegeLinks, engLinks, readAu, readCollege, readEng, readFirst, readMath, readPharm } from './lib/elsewhere.mjs';
import { fetcher, fromFile } from './topics.mjs';

export const DIR = 'data/elsewhere';
const MAX_PAGES = 150; // Engineering's partner pages (about 70)
const KEEP = 0.6; // fewer rows than this share of last time's: something is wrong with the page, not the list

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}
async function writeJson(path, value) {
  await mkdir(path.replace(/\/[^/]+$/, ''), { recursive: true });
  await writeFile(`${path}.part`, `${JSON.stringify(value)}\n`);
  await rename(`${path}.part`, path);
}
const rowsIn = (list) => (list ?? []).reduce((n, x) => n + (x.rows?.length ?? 0), 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Mathematics' page → {source, read, schools}, or what was read before when today's read is no good. */
export async function mathData(get, before, { day, log = console } = {}) {
  const r = await get(MATH_URL);
  if (r.status !== 200) {
    log.warn(`! Mathematics: ${r.status}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  const schools = readMath(r.html);
  const [now, was] = [rowsIn(schools), rowsIn(before?.schools)];
  if (!now || now < was * KEEP) {
    log.warn(`! Mathematics: ${now} rows where there were ${was}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  log.log(`Mathematics: ${schools.length} schools, ${now} courses approved`);
  return before && same(before.schools, schools) ? before : { source: MATH_URL, read: day, schools };
}

/** Engineering's index and the pages it links to → {source, read, pages}. A page that fails keeps its old rows. */
export async function engData(get, before, { day, log = console } = {}) {
  const index = await get(ENG_URL);
  const links = index.status === 200 ? engLinks(index.html, index.url || ENG_URL) : [];
  if (!links.length) {
    log.warn(`! Engineering: ${index.status === 200 ? 'no partner pages on the index' : index.status}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  const old = new Map((before?.pages ?? []).map((p) => [p.url, p]));
  const pages = new Map();
  let failed = 0;
  for (const link of links.slice(0, MAX_PAGES)) {
    const r = await get(link.url);
    const url = r.url || link.url;
    if (pages.has(url)) continue; // two links to one page (/node/455 and its name)
    if (r.status !== 200) {
      failed++;
      const had = old.get(url) ?? old.get(link.url);
      log.warn(`! ${link.name}: ${r.status}${had ? '; keeping its rows' : ''}`);
      if (had) pages.set(had.url, had);
      continue;
    }
    const page = readEng(r.html);
    const had = old.get(url);
    // A page that lost most of its rows since last time is a page having a bad day.
    const rows = had && page.rows.length < had.rows.length * KEEP ? had.rows : page.rows;
    if (rows !== page.rows) log.warn(`! ${link.name}: ${page.rows.length} rows where there were ${had.rows.length}; keeping its rows`);
    pages.set(url, { url, name: page.name || link.name, country: link.country || had?.country || '', rows });
  }
  // A page the index no longer links to stays (a partnership paused is still what students once took).
  for (const [url, p] of old) if (!pages.has(url) && p.rows.length) pages.set(url, p);
  const list = [...pages.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.url.localeCompare(b.url));
  const [now, was] = [rowsIn(list), rowsIn(before?.pages)];
  if (!now || now < was * KEEP) {
    log.warn(`! Engineering: ${now} rows where there were ${was}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  log.log(`Engineering: ${list.length} partner pages (${failed} not read), ${now} courses`);
  return before && same(before.pages, list) ? before : { source: ENG_URL, read: day, pages: list };
}

/** One page that is one list: read it, and keep what was there unless this read is sound. */
async function onePage(get, before, { url, name, read, size, sound = () => true, wrap, day, log }) {
  const r = await get(url);
  if (r.status !== 200) {
    log.warn(`! ${name}: ${r.status}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  const got = read(r.html);
  const [now, was] = [size(got), before ? size(wrap.of(before)) : 0];
  if (!now || now < was * KEEP || !sound(got)) {
    log.warn(`! ${name}: ${now} rows where there were ${was}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  log.log(`${name}: ${now} rows`);
  return before && same(wrap.of(before), got) ? before : wrap.to(got, day);
}

/** Pharmacy's acceptable courses, university by university (Waterloo's own among them, or the read is no good). */
export const pharmData = (get, before, { day, log = console } = {}) =>
  onePage(get, before, { url: PHARM_URL, name: 'Pharmacy', read: readPharm, size: (x) => x.reduce((n, s) => n + s.reqs.length, 0), sound: (x) => x.some((s) => /^Waterloo$/i.test(s.name)), wrap: { of: (b) => b.schools, to: (schools, d) => ({ source: PHARM_URL, read: d, schools }) }, day, log });

/** Engineering's courses for clearing a failed 1A or 1B course. */
export const firstData = (get, before, { day, log = console } = {}) =>
  onePage(get, before, { url: FIRST_URL, name: 'First-Year Engineering', read: readFirst, size: (x) => x.length, wrap: { of: (b) => b.rows, to: (rows, d) => ({ source: FIRST_URL, read: d, rows }) }, day, log });

/** Athabasca's decisions on Waterloo courses: one request for the whole list. */
export const auData = (get, before, { day, log = console } = {}) =>
  onePage(get, before, { url: AU_URL, name: 'Athabasca', read: readAu, size: (x) => x.length, wrap: { of: (b) => b.rows, to: (rows, d) => ({ source: AU_PAGE, read: d, rows }) }, day, log });

/** The college pathway pages that carry a course transfer guide: the two known, and any the index has since added. */
export async function collegeData(get, before, { day, log = console } = {}) {
  const index = await get(COLLEGE_INDEX);
  const urls = [...new Set([...COLLEGE_URLS, ...(index.status === 200 ? collegeLinks(index.html, index.url || COLLEGE_INDEX) : [])])];
  const old = new Map((before?.pages ?? []).map((p) => [p.url, p]));
  const pages = [];
  for (const url of urls) {
    const r = await get(url);
    const page = r.status === 200 ? readCollege(r.html) : null;
    const had = old.get(url);
    if (page?.colleges.length && rowsIn(page.colleges) >= rowsIn(had?.colleges) * KEEP) pages.push({ url, title: page.title, colleges: page.colleges });
    else if (had) {
      log.warn(`! ${url}: ${r.status === 200 ? 'no guide on the page' : r.status}; keeping its rows`);
      pages.push(had);
    }
  }
  const size = (list) => (list ?? []).reduce((n, p) => n + rowsIn(p.colleges), 0);
  if (!size(pages) || size(pages) < size(before?.pages) * KEEP) {
    log.warn(`! College guides: ${size(pages)} rows where there were ${size(before?.pages)}; keeping what was read ${before?.read ?? 'never'}`);
    return before;
  }
  log.log(`College guides: ${pages.length} pages, ${size(pages)} rows`);
  return before && same(before.pages, pages) ? before : { source: COLLEGE_INDEX, read: day, pages };
}

export async function main(argv = process.argv.slice(2), { now = new Date(), dir = DIR, get = null, log = console } = {}) {
  const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
  const only = arg('--only');
  const from = arg('--from');
  get ??= from ? fromFile(JSON.parse(await readFile(from, 'utf8'))) : fetcher({ log });
  const day = now.toISOString().slice(0, 10);
  let written = 0;
  for (const [name, read] of [
    ['math', mathData],
    ['eng', engData],
    ['pharm', pharmData],
    ['first', firstData],
    ['colleges', collegeData],
    ['athabasca', auData],
  ]) {
    if (only && only !== name) continue;
    const path = `${dir}/${name}.json`;
    const before = await readJson(path, null);
    const next = await read(get, before, { day, log });
    if (next && next !== before) {
      await writeJson(path, next);
      written++;
    }
  }
  log.log(written ? `Wrote ${written} file${written === 1 ? '' : 's'} to ${dir}/` : 'Nothing new');
  return { written };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
