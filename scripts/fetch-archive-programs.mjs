// The 2019–20 to 2023–24 Undergraduate Calendars' program pages, for Pathways' older start years. They're at
// academic-calendar-archive.uwaterloo.ca, which has no robots.txt (checked again here; one that appears is
// honoured), and they don't change, so they're read once and kept in the repo: data/archive-programs/{year}.json.gz,
// each page's address and the HTML of its main part. scripts/lib/archiveprograms.mjs reads them into plans.
//
// Which pages: the ones linking to two or more courses, which is where requirements are, and the few that give theirs in words
// alone (IN_WORDS): a degree's own rules ("minimum academic course units at the 200-level or above: 8.0"), Liberal Studies, and
// minors and diplomas that are so many units of a subject. For 2021–22 on, the archive
// probe's map (data/probe/archive/{year}-map.json.gz) says which those are. A year without a map (2019–20, 2020–21) is
// walked from its front page, link by link, and its pages kept as they go by; one that's in already isn't walked again
// (WALK=2019-2020 to do it over). Pages already read are kept; run it again to fill gaps.
// Run by .github/workflows/archive-programs.yml (on push of this file, or by hand).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { mainPart } from './lib/archiveprograms.mjs';
import { parseRobots, robotsAllows } from './lib/links.mjs';

const OUT = 'data/archive-programs';
const ACA = process.env.ACA_BASE ?? 'https://academic-calendar-archive.uwaterloo.ca';
const YEARS = ['2019-2020', '2020-2021', '2021-2022', '2022-2023', '2023-2024'];
const UA = 'uwloo.ca-builder/1.0 (+https://uwloo.ca)';
const CONCURRENCY = 2;
// Not program pages: the University's general pages and regulations, co-op, fees and awards.
const SKIP = /\/(uWaterloo-|Acad-Regs-|Co-op|Co-operative-Education)|Fees|Award|Scholarship|Admission/i;
// Not worth walking through either: course lists (read elsewhere), fees, awards, admissions (scripts/probe-archive.mjs).
const NO_WALK = /Course-Descriptions|\/Courses-|Fees|Fee-|Award|Scholarship|Bursar|Admission|Financial-Aid|Student-Awards/i;
const isCourse = (href) => /ucalendar\.uwaterloo\.ca\/\d{4}\/COURSE\//i.test(href);
const IN_WORDS = /\/page\/(?:ARTS-BA-Degree-Requirements|(?:HEA|AHS)-(?:Undergraduate-)?Communication-Requirement|MATH-BCS-and-BMath-Academic-Plan-Combinations|MATH-Joint-Computer-Science-Bach-of-Math|ARTS-(?:Honours|Four-Year-General|Three-Year-General)-Liberal-Studies|ARTS-(?:Political-Science|Spanish|Gender-and-Social-Justice)-Minor|ARTS-Diploma-in-(?:Applied-Language-Studies|German-Language|Gender-and-Social-Justice)|SCI-Biology-Minor)\.html$/;
const isPlan = (url, courses) => /\/page\/[^/]+\.html$/.test(url) && !SKIP.test(url) && (courses >= 2 || IN_WORDS.test(url));

const robots = await fetch(`${ACA}/robots.txt`, { headers: { 'user-agent': UA } }).then(
  async (r) => (r.ok ? parseRobots(await r.text()) : []),
  () => [],
);
const allowed = (url) => !robots.length || robotsAllows(robots, new URL(url).pathname, 'uwloo.ca-builder');

async function getText(url, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45_000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (err) {
      if (i + 1 >= tries) throw err;
      await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
    }
  }
}
/** A year's program pages, by following its own links from its front page: [{url, html}], and how many it went through. */
async function walk(year) {
  const root = `${ACA}/undergraduate-studies/${year}/`;
  const seen = new Set();
  const queue = [];
  const add = (href) => {
    const u = href.split('#')[0];
    if (seen.has(u) || !u.startsWith(root) || !/\/(page|group)\/[^/#?]+\.html$/.test(u) || NO_WALK.test(u)) return;
    seen.add(u);
    queue.push(u);
  };
  add(`${root}page/uWaterloo-Undergraduate-Calendar-Access.html`);
  const pages = [];
  let read = 0;
  let failed = 0;
  while (queue.length && read < 1500) {
    await Promise.all(
      queue.splice(0, CONCURRENCY).map(async (url) => {
        if (!allowed(url)) return;
        read++;
        let html;
        try {
          html = await getText(url);
        } catch (err) {
          failed++;
          return console.warn(`! ${url}: ${err.message}`);
        }
        if (!html) return;
        let courses = 0;
        for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"/gi)) {
          let href;
          try {
            href = new URL(m[1].replace(/&amp;/g, '&').trim(), url).href;
          } catch {
            continue;
          }
          if (isCourse(href)) courses++;
          else add(href);
        }
        if (isPlan(url, courses)) pages.push({ url, html: mainPart(html) });
      }),
    );
    await new Promise((res) => setTimeout(res, 300));
  }
  return { pages, read, failed, left: queue.length };
}

await mkdir(OUT, { recursive: true });
for (const year of YEARS) {
  const file = `${OUT}/${year}.json.gz`;
  let kept = [];
  try {
    kept = JSON.parse(gunzipSync(await readFile(file))).pages;
  } catch {}
  const map = await readFile(`data/probe/archive/${year}-map.json.gz`).then((x) => JSON.parse(gunzipSync(x)), () => null);
  if (!map) {
    if (kept.length && process.env.WALK !== year) {
      console.log(`${year}: ${kept.length} program pages, in already`);
      continue;
    }
    const { pages, read, failed, left } = await walk(year);
    pages.sort((a, b) => a.url.localeCompare(b.url));
    console.log(`${year}: ${pages.length} program pages of ${read} read (${failed} failed, ${left} not reached)`);
    // (A walk that broke off isn't the year.)
    if (pages.length >= 200 && !left && failed < 5) await writeFile(file, gzipSync(JSON.stringify({ year, pages })));
    else console.warn(`! ${year}: not kept`);
    continue;
  }
  const urls = map.pages.filter((p) => isPlan(p.url, (p.links ?? []).filter(([href]) => isCourse(href)).length)).map((p) => p.url);
  const have = new Set(kept.map((p) => p.url));
  const todo = urls.filter((u) => !have.has(u) && allowed(u));
  let failed = 0;
  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    await Promise.all(
      todo.slice(i, i + CONCURRENCY).map(async (url) => {
        try {
          const html = await getText(url);
          if (html) kept.push({ url, html: mainPart(html) });
        } catch (err) {
          failed++;
          console.warn(`! ${url}: ${err.message}`);
        }
      }),
    );
    await new Promise((res) => setTimeout(res, 300));
  }
  kept.sort((a, b) => a.url.localeCompare(b.url));
  if (todo.length > failed || !have.size) await writeFile(file, gzipSync(JSON.stringify({ year, pages: kept })));
  console.log(`${year}: ${kept.length} program pages (${todo.length - failed} read now, ${failed} failed)`);
}
