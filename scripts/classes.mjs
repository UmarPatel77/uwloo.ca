// Reads Waterloo's public Schedule of Classes (classes.uwaterloo.ca) for what only it says about a term's classes:
// class notes, "Held With", reserved seats, section topics, and which tutorial goes with which lecture. Into
// data/classes/{term}.json, a line a course; scripts/lib/classes.mjs parses it and says what it's for.
// .github/workflows/classes.yml runs it daily, before the site's own build.
//
// Polite: robots.txt first (the site has none), one request at a time with a pause, a name of its own. One page lists
// a whole subject, so a term is about 330 pages the first time; after that a subject with no classes is asked again
// once a week, not daily, and so is a term whose add period is over. The listing has no instructors or rooms.
//
//   node scripts/classes.mjs                   this term, the next and the one after, as far as they're listed
//   node scripts/classes.mjs --terms 1271      just these
//   node scripts/classes.mjs --all             every subject again, empty ones too
//   node scripts/classes.mjs --minutes 40      stop after this long; what wasn't reached keeps its last copy
//   node scripts/classes.mjs --from dir        read pages saved as {term}-{under|grad}-{SUBJ}.html instead of the web
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CLASSES_DIR, isEmpty, parseForm, parseListing, socUrl, toSaved } from './lib/classes.mjs';
import { contactsToCheck } from './lib/consent.mjs';
import { ageDays, spreadOf } from './lib/http.mjs';
import * as opendata from './lib/opendata.mjs';
import { shiftTerm, termCode, termName } from './lib/terms.mjs';
import { decodeBody } from './grad-archive.mjs';
import { fetcher } from './topics.mjs';

const UA = 'uwloo.ca-classes/1.0 (+https://uwloo.ca)';
const FORM = 'https://classes.uwaterloo.ca/under.html';
const PAUSE_MS = 1000;
const GIVE_UP = 8; // failures in a row: the site is down or has shut uwloo out, so stop asking
const LEVELS = ['under', 'grad'];

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}
/** A line a course, in order, so a day's change is a few lines of git history. */
export function fileText(doc) {
  const { courses, ...head } = doc;
  const byCode = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  const lines = Object.keys(courses)
    .sort(byCode)
    .map((k) => `${JSON.stringify(k)}:${JSON.stringify(courses[k])}`);
  return `${JSON.stringify(head).slice(0, -1)},"courses":{\n${lines.join(',\n')}\n}}\n`;
}
async function save(path, body) {
  await mkdir(path.replace(/\/[^/]+$/, ''), { recursive: true });
  await writeFile(`${path}.part`, body);
  await rename(`${path}.part`, path);
}

/** Pages from a folder of saved ones (seeding, and the tests). */
export const fromDir = (dir) => async (url) => {
  const u = new URL(url);
  const name = u.searchParams.has('sess') ? `${u.searchParams.get('sess')}-${u.searchParams.get('level')}-${u.searchParams.get('subject')}.html` : u.pathname.split('/').pop();
  const body = await readFile(`${dir}/${name}`).catch(() => null);
  return body ? { status: 200, url, html: decodeBody(body) } : { status: 'missing', url, html: '' };
};

const gradCode = (code) => Number(/\d+/.exec(code)?.[0] ?? 0) >= 600;

/**
 * One term, on top of its last copy. full: keep seats and times too (a term Open Data doesn't have yet).
 * → {doc, pages, failed, stopped} ; doc is null when what came back isn't a term worth keeping.
 */
export async function readTerm(term, subjects, get, { old = null, full = false, all = false, now = new Date(), late = () => false, log = console } = {}) {
  const courses = { ...(old?.courses ?? {}) };
  const none = new Set(old?.none ?? []);
  const day = Math.floor(now.getTime() / 86_400_000);
  const fresh = Boolean(old) && !all && Boolean(old.full) === full;
  let pages = 0;
  let failed = 0;
  let row = 0;
  let stopped = false;
  for (const level of LEVELS) {
    for (const subject of subjects) {
      const key = `${subject}/${level}`;
      if (fresh && none.has(key) && day % 7 !== spreadOf(key) % 7) continue;
      if (stopped || late()) {
        stopped = true;
        break;
      }
      const r = await get(socUrl(term, subject, { grad: level === 'grad' }));
      pages++;
      // (A page that isn't an answer to the search is a page gone wrong, whatever its status. One that lists only test
      // slots, TPM's "1X000", has no courses and is fine.)
      const list = r.status === 200 ? parseListing(r.html) : [];
      if (r.status !== 200 || (!list.length && !isEmpty(r.html) && !/Your selection was:/i.test(r.html))) {
        failed++;
        if (failed <= 5) log.warn(`  ! ${term} ${key}: ${r.status}`);
        if (++row >= GIVE_UP) {
          log.warn(`! ${term}: ${row} pages in a row didn't come; stopping there. The rest keep their last copy.`);
          stopped = true;
        }
        continue;
      }
      row = 0;
      // The whole subject at this level, replaced: a course that's gone from it isn't running.
      for (const code of Object.keys(courses)) if (code.replace(/\d.*$/, '') === subject && gradCode(code) === (level === 'grad')) delete courses[code];
      for (const c of list) if (c.sections.length) courses[c.code] = toSaved(c, { full });
      if (list.length) none.delete(key);
      else none.add(key);
    }
  }
  const n = Object.keys(courses).length;
  const before = Object.keys(old?.courses ?? {}).length;
  if (!n || n < before * 0.6) {
    log.warn(`! ${term}: ${n} courses, where the last copy has ${before}; not saved.`);
    return { doc: null, pages, failed, stopped };
  }
  return { doc: { term, read: now.toISOString(), ...(full ? { full: true } : {}), none: [...none].sort(), courses }, pages, failed, stopped };
}

/** Which of the offices' addresses (lib/consent.mjs) are gone from the pages that gave them. null: couldn't tell. */
export async function checkContacts(get, { log = console } = {}) {
  const pages = new Map();
  const gone = [];
  for (const [address, url] of contactsToCheck()) {
    if (!pages.has(url)) pages.set(url, await get(url));
    const r = pages.get(url);
    if (r.status !== 200) continue; // a page that didn't load says nothing about its addresses
    if (!r.html.toLowerCase().includes(address)) gone.push(address);
  }
  const read = [...pages.values()].filter((r) => r.status === 200).length;
  log.log(`Contacts: ${contactsToCheck().length - gone.length} of ${contactsToCheck().length} addresses still on their pages${gone.length ? `; gone: ${gone.join(', ')}` : ''}`);
  return read ? gone : null;
}

export async function main(argv = process.argv.slice(2), { now = new Date(), dir = CLASSES_DIR, get = null, log = console, published = null } = {}) {
  const args = argv.join(' ');
  const want = /--terms[= ](\S+)/.exec(args)?.[1]?.split(',') ?? null;
  const all = /--all\b/.test(args);
  const from = /--from[= ](\S+)/.exec(args)?.[1] ?? null;
  const minutes = Number(/--minutes[= ](\d+)/.exec(args)?.[1] ?? 45);
  const deadline = Date.now() + minutes * 60_000;
  get ??= from ? fromDir(from) : fetcher({ log, ua: UA, pause: PAUSE_MS, decode: decodeBody });
  // A term is saved with seats and times only while Open Data has no classes for it.
  published ??= opendata.enabled() ? async (term) => ((await opendata.od(`ClassSchedules/${term}`)) ?? []).length > 0 : async (term) => Number(term) <= Number(shiftTerm(termCode(now), 1));

  const form = await get(FORM);
  const { terms: listed, subjects } = parseForm(form.html);
  if (!subjects.length) {
    log.warn(`! The Schedule of Classes' form didn't load (${form.status}); nothing read.`);
    process.exitCode = 1;
    return { saved: 0 };
  }
  const cur = termCode(now);
  const terms = (want ?? [shiftTerm(cur, 1), cur, shiftTerm(cur, 2)]).filter((t) => listed.includes(t));
  let saved = 0;
  for (const term of terms) {
    const path = `${dir}/${term}.json`;
    const old = await readJson(path, null);
    // Once a term's add period is over its notes hardly move: weekly.
    if (!want && !all && old && !opendata.enrolling(term, now) && ageDays(old.read, now.getTime()) < 6.5) {
      log.log(`${termName(term)}: read ${old.read.slice(0, 10)}, and its add period is over`);
      continue;
    }
    const full = !(await published(term).catch(() => !old?.full));
    const { doc, pages, failed, stopped } = await readTerm(term, subjects, get, { old, full, all, now, late: () => Date.now() > deadline, log });
    if (!doc) continue;
    const notes = Object.values(doc.courses).filter((c) => c.n).length;
    log.log(`${termName(term)}: ${pages} pages, ${Object.keys(doc.courses).length} courses, ${notes} with a note${failed ? `, ${failed} pages failed` : ''}${stopped ? ' (stopped early)' : ''}${full ? '; seats and times too, until Open Data has them' : ''}`);
    await save(path, fileText(doc));
    saved++;
  }
  // The offices' addresses, weekly.
  const contacts = await readJson(`${dir}/contacts.json`, null);
  if (!from && ageDays(contacts?.read, now.getTime()) > 6.5) {
    const gone = await checkContacts(fetcher({ log, ua: UA }), { log });
    if (gone) await save(`${dir}/contacts.json`, `${JSON.stringify({ read: now.toISOString(), gone })}\n`);
  }
  log.log(`Saved ${saved} term${saved === 1 ? '' : 's'} to ${dir}/`);
  return { saved };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
