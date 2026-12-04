// The numbered topic lists the Graduate Calendar printed until 2024 ("Topic titles: 1 Probabilistic Methods in
// Discrete Math …"), from the last archived calendar (Winter 2024) on academic-calendar-archive.uwaterloo.ca,
// into data/grad-topics.json. Each course's list holds every topic it has had, numbered the way Quest numbers
// them ("ECE 750 Topic 29"). The archive doesn't change, so this is run once, by hand:
//
//   node scripts/grad-topics.mjs
//
// The host has no robots.txt (checked again here: one that turns up is followed). One request at a time.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseRobots, robotsAllows } from './lib/links.mjs';

export const ARCHIVE = 'https://academic-calendar-archive.uwaterloo.ca/graduate-studies/archive-winter-2024/';
const UA = 'uwloo.ca-topics/1.0 (+https://uwloo.ca)';
const OUT = 'data/grad-topics.json';

/** A subject's page → [{num, path, title}]: each course's number and its node page. */
export function subjectCourses(html, subject) {
  const out = [];
  // Each course: a header "Combinatorics & Optimization (CO) 739 …" and a link to ../../node/NNNN.html.
  const blocks = String(html ?? '').split(new RegExp(`(?=\\(${subject}\\)\\s*\\d{3})`));
  for (const b of blocks) {
    const num = new RegExp(`^\\(${subject}\\)\\s*(\\d{3}[A-Z]?)`).exec(b)?.[1];
    const link = /href="([^"]*node\/\d+\.html)"[^>]*>([^<]*)</.exec(b);
    if (num && link) out.push({ num, path: new URL(link[1], `${ARCHIVE}graduate-course/subject/`).pathname, title: link[2].trim() });
  }
  return out;
}

/** A course's node page → its topic list as the page has it (HTML), or null; and its catalog number and ID. */
export function nodeTopics(html) {
  const field = (name) => new RegExp(`field-name-${name}[\\s\\S]*?<div class="field-items">([\\s\\S]*?)</div>\\s*</div>`).exec(html ?? '')?.[1] ?? null;
  const text = (s) => s?.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() ?? null;
  const topics = field('field-course-topic-titles');
  if (!topics || !text(topics) || /^N\/?A$/i.test(text(topics))) return null;
  return { topics: topics.replace(/\s*class="[^"]*"/g, '').replace(/\r?\n\s*/g, '\n'), cat: text(field('field-course-catalog-number')), id: text(field('field-course-id')) };
}

export async function main({ subjects = null, fetchImpl = fetch, log = console } = {}) {
  const get = async (url) => {
    const r = await fetchImpl(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(45_000) });
    return { status: r.status, text: r.ok ? await r.text() : '' };
  };
  const robots = await get(new URL('/robots.txt', ARCHIVE).href);
  const groups = robots.status === 200 ? parseRobots(robots.text) : [];
  const ok = (url) => robotsAllows(groups, new URL(url).pathname, UA);
  if (!subjects) {
    const entries = JSON.parse(await readFile('data/grad-archive/entries.json', 'utf8'));
    subjects = [...new Set(Object.keys(entries).map((k) => /^[A-Z]+/.exec(k)[0]))].sort();
  }
  const nodes = {};
  for (const s of subjects) {
    const url = `${ARCHIVE}graduate-course/subject/${s}.html`;
    if (!ok(url)) continue;
    const page = await get(url);
    if (page.status !== 200) continue;
    for (const c of subjectCourses(page.text, s)) {
      const nodeUrl = new URL(c.path, ARCHIVE).href;
      if (!ok(nodeUrl) || nodes[c.path]) continue;
      const n = await get(nodeUrl);
      const t = n.status === 200 ? nodeTopics(n.text) : null;
      if (t) nodes[c.path] = { s, num: c.num, title: c.title, cat: t.cat ?? c.num, id: t.id, topics: t.topics };
    }
    log.log(`${s}: ${Object.values(nodes).filter((x) => x.s === s).length} courses with topics`);
  }
  await mkdir('data', { recursive: true });
  await writeFile(OUT, `${JSON.stringify({ archive: 'archive-winter-2024', read: new Date().toISOString().slice(0, 10), nodes })}\n`);
  log.log(`Wrote ${Object.keys(nodes).length} courses' topic lists to ${OUT}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
