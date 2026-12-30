// Which past classes were online: Waterloo's Schedule of Classes (classes.uwaterloo.ca) still answers for terms long
// over, and its "Camp Loc" says (scripts/lib/online.mjs). Into data/online/{term}.json, for the classes on a course's
// page and the old terms' lists: a line a course, only the classes that weren't in person. A term that's over doesn't
// change, so each is read once; one that isn't read yet goes by its classes' numbers.
//
// Polite like scripts/classes.mjs: robots.txt first, one request at a time, a second apart, and a name of its own. Only
// subjects that had a class that term are asked for: about 180 pages, so three or four minutes a term. The daily run of
// .github/workflows/classes.yml reads a few until they're all in, then each term once, when it ends.
//
//   node scripts/online.mjs                     the newest terms not read yet, until the time's up
//   node scripts/online.mjs --terms 1209,1211   just these, again if they've been read
//   node scripts/online.mjs --minutes 40        how long (a term cut short isn't saved)
import { mkdir, readdir, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isEmpty, parseListing, socUrl } from './lib/classes.mjs';
import { ONLINE_DIR, deliveryOf, onlineBy } from './lib/online.mjs';
import { loadSchedules } from './lib/schedules.mjs';
import { termCode, termName } from './lib/terms.mjs';
import { fileText } from './classes.mjs';
import { decodeBody } from './grad-archive.mjs';
import { loadOdTerms } from './term-archive.mjs';
import { fetcher } from './topics.mjs';

const UA = 'uwloo.ca-classes/1.0 (+https://uwloo.ca)';
const GIVE_UP = 5; // failures in a row: the site is down or has shut uwloo out, so stop asking
const KEY = { online: 'o', part: 'p', distance: 'd', '': 'n' };

/** The pages to ask for, by term: Map term → ["CS/under", …], from the classes uwloo has for it. */
export function pagesOf(schedules, odTerms = new Map()) {
  const out = new Map();
  const add = (term, code) => {
    if (!out.has(term)) out.set(term, new Set());
    out.get(term).add(`${code.replace(/\d.*$/, '')}/${Number(/\d+/.exec(code)?.[0] ?? 0) >= 600 ? 'grad' : 'under'}`);
  };
  for (const [code, e] of schedules) for (const term of Object.keys(e.terms ?? {})) add(term, code);
  for (const [term, doc] of odTerms) for (const code of Object.keys(doc.courses)) add(term, code);
  return new Map([...out].map(([term, set]) => [term, [...set].sort()]));
}

/** One subject's page → {CODE: {o: ["LEC 041"], p: […], d: […], n: […]}}. n: in person, though its number says online. */
export function deliveries(html, term) {
  const out = {};
  for (const c of parseListing(html))
    for (const s of c.sections) {
      const kind = deliveryOf(s.loc);
      if (kind || onlineBy(s.sec, term)) ((out[c.code] ??= {})[KEY[kind]] ??= []).push(s.sec);
    }
  return out;
}

/** One term → {doc, pages, failed}; doc is null when a page didn't come (it's read again another time). */
export async function readOnline(term, pages, get, { late = () => false, now = new Date(), log = console } = {}) {
  const courses = {};
  let asked = 0;
  let row = 0;
  const again = [];
  const ask = async (key) => {
    const [subject, level] = key.split('/');
    const r = await get(socUrl(term, subject, { grad: level === 'grad' }));
    asked++;
    const list = r.status === 200 ? parseListing(r.html) : [];
    if (r.status !== 200 || (!list.length && !isEmpty(r.html) && !/Your selection was:/i.test(r.html))) return false;
    Object.assign(courses, deliveries(r.html, term));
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
  return { doc: failed.length ? null : { term, read: now.toISOString(), courses }, pages: asked, failed: failed.length };
}

export async function main(argv = process.argv.slice(2), { now = new Date(), dir = ONLINE_DIR, get = null, log = console, pagesFor = null } = {}) {
  const args = argv.join(' ');
  const want = /--terms[= ](\S+)/.exec(args)?.[1]?.split(',') ?? null;
  const deadline = Date.now() + Number(/--minutes[= ](\d+)/.exec(args)?.[1] ?? 40) * 60_000;
  get ??= fetcher({ log, ua: UA, pause: 1000, decode: decodeBody });
  pagesFor ??= pagesOf(await loadSchedules(), await loadOdTerms());
  const have = new Set((await readdir(dir).catch(() => [])).map((f) => f.replace('.json', '')));
  const over = [...pagesFor.keys()].filter((t) => Number(t) < Number(termCode(now))).sort().reverse();
  let saved = 0;
  for (const term of want ?? over.filter((t) => !have.has(t))) {
    const pages = pagesFor.get(term);
    if (!pages) continue;
    if (Date.now() + pages.length * 1100 > deadline) break; // not enough time left to finish it
    const r = await readOnline(term, pages, get, { late: () => Date.now() > deadline, now, log });
    if (r.late) break;
    if (!r.doc) {
      log.warn(`! ${termName(term)}: ${r.failed} of ${r.pages} pages failed; stopping`);
      process.exitCode = 1;
      break;
    }
    const n = (k) => Object.values(r.doc.courses).reduce((sum, c) => sum + (c[k]?.length ?? 0), 0);
    log.log(`${termName(term)} (${term}): ${r.pages} pages; ${n('o')} classes online, ${n('p')} part online, ${n('d')} by distance; ${n('n')} in person though numbered like an online one`);
    await mkdir(dir, { recursive: true });
    await writeFile(`${dir}/${term}.json.part`, fileText(r.doc));
    await rename(`${dir}/${term}.json.part`, `${dir}/${term}.json`);
    saved++;
  }
  log.log(`Saved ${saved} term${saved === 1 ? '' : 's'} to ${dir}/`);
  return { saved };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
