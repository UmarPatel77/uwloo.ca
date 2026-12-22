// Reads departments' term-by-term offerings (scripts/lib/topics.mjs's SOURCES) for what each topics course is
// about, into data/topics/{term}.json. .github/workflows/topics.yml runs it weekly.
//
// Polite: robots.txt on each host, one request at a time per host with a pause, a page cap per source, and a
// generic client name. A past term's page that's already in (a CS term page from 2019) isn't read again.
//
//   node scripts/topics.mjs                 every source
//   node scripts/topics.mjs --only cs-grad  just these (comma-separated ids)
//   node scripts/topics.mjs --dry           read and report, write nothing
//   node scripts/topics.mjs --all           read past terms' pages again too (after a change to how pages are read)
//   node scripts/topics.mjs --from pages.json   read pages from a file ({url: html | {html}}) instead of the web
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseRobots, robotsAllows, robotsDelay } from './lib/links.mjs';
import { termCode } from './lib/terms.mjs';
import { mergeTerm, readPage, SOURCES, termLinks, toKept } from './lib/topics.mjs';

export const DIR = 'data/topics';
const UA = 'uwloo.ca-topics/1.0 (+https://uwloo.ca)';
const MAX_PAGES = 80; // per source
const PAUSE_MS = 1500; // between requests to one host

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

/**
 * Fetching: robots.txt per host, a pause between requests to one host. → get(url) → {status, url, html}
 * ua: the reader's own name; decode: (bytes, content type) → text, for a site that isn't UTF-8 (scripts/classes.mjs).
 */
export function fetcher({ fetchImpl = fetch, pause = PAUSE_MS, log = console, ua = UA, decode = null } = {}) {
  const robots = new Map();
  const last = new Map();
  const allowed = async (url) => {
    const { origin, pathname, search } = new URL(url);
    if (!robots.has(origin)) {
      let groups = [];
      try {
        const r = await fetchImpl(`${origin}/robots.txt`, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(30_000) });
        // No robots.txt (a 404) allows everything; any other failure allows nothing, to be safe.
        if (r.ok) groups = parseRobots(await r.text());
        else if (r.status !== 404 && r.status !== 410) groups = [{ agents: ['*'], rules: [{ path: '/', allow: false }], delay: null }];
      } catch (err) {
        log.warn(`! ${origin}/robots.txt: ${err.message}; skipping the host`);
        groups = [{ agents: ['*'], rules: [{ path: '/', allow: false }], delay: null }];
      }
      robots.set(origin, groups);
    }
    const groups = robots.get(origin);
    return { ok: robotsAllows(groups, pathname + search, ua), delay: (robotsDelay(groups, ua) ?? 0) * 1000 };
  };
  return async (url) => {
    const rule = await allowed(url);
    if (!rule.ok) return { status: 'robots', url, html: '' };
    const origin = new URL(url).origin;
    const wait = (last.get(origin) ?? 0) + Math.max(pause, rule.delay) - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last.set(origin, Date.now());
    try {
      const r = await fetchImpl(url, { headers: { 'user-agent': ua, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(45_000) });
      const body = !r.ok ? '' : decode ? decode(Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') ?? '') : await r.text();
      return { status: r.status, url: r.url || url, html: body };
    } catch (err) {
      return { status: `error: ${err.message}`, url, html: '' };
    }
  };
}

/** Pages read from a file instead (the tests, and seeding from a browser's copy). */
export function fromFile(pages) {
  // Also by where each page ended up (a page saved under the address that redirected to it).
  const byFinal = new Map(Object.values(pages).filter((p) => typeof p === 'object' && p.final).map((p) => [p.final, p]));
  return async (url) => {
    const p = pages[url] ?? pages[url.replace(/\/$/, '')] ?? pages[`${url}/`] ?? byFinal.get(url);
    if (p == null) return { status: 404, url, html: '' };
    const html = typeof p === 'string' ? p : p.html;
    return { status: 200, url: (typeof p === 'object' && p.final) || url, html: /<main\b/i.test(html) ? html : `<main>${html}</main>` };
  };
}

/**
 * Reads one source: its pages, and the term pages its index pages link to. → {rows: [{term, …}], pages, failed}
 * done(url, term): whether a term page is already in and finished (not read again).
 */
export async function readSource(source, get, { now = new Date(), done = () => false, log = console } = {}) {
  const urls = new Map(); // url → term it's for (from the link), or null
  for (const u of typeof source.pages === 'function' ? source.pages(now) : (source.pages ?? [])) urls.set(u, null);
  const rows = [];
  let pages = 0;
  let failed = 0;
  let closed = 0;
  const read = async (url, term) => {
    const r = await get(url);
    pages++;
    if (r.status !== 200) {
      // A page that isn't there (a year's page not made yet) isn't a failure of the source; nor is one the site
      // has closed to everyone ("Access denied"), which is counted apart.
      if (r.status === 401 || r.status === 403) closed++;
      else if (r.status !== 404) failed++;
      if (r.status !== 404) log.warn(`! ${source.id}: ${url}: ${r.status}`);
      return null;
    }
    for (const row of readPage(r.html, { url: r.url, term, bare: source.bare, loose: source.loose, under: source.under, first: source.first })) rows.push(row);
    return r;
  };
  for (const index of source.index ?? []) {
    const r = await read(index, null);
    if (!r) continue;
    for (const { url, term } of termLinks(r.html, r.url)) if (!urls.has(url)) urls.set(url, term);
  }
  for (const [url, term] of urls) {
    if (pages >= MAX_PAGES) {
      log.warn(`! ${source.id}: stopped at ${MAX_PAGES} pages`);
      break;
    }
    if (term && done(url, term)) continue;
    await read(url, term);
  }
  return { rows, pages, failed, closed };
}

export async function main(argv = process.argv.slice(2), { now = new Date(), dir = DIR, get = null, log = console } = {}) {
  const args = argv.join(' ');
  const only = /--only[= ](\S+)/.exec(args)?.[1]?.split(',') ?? null;
  const dry = /--dry\b/.test(args);
  const all = /--all\b/.test(args);
  const from = /--from[= ](\S+)/.exec(args)?.[1] ?? null;
  get ??= from ? fromFile(JSON.parse(await readFile(from, 'utf8'))) : fetcher({ log });
  const cur = termCode(now);
  const read = now.toISOString().slice(0, 10);
  const sources = SOURCES.filter((s) => !only || only.includes(s.id));
  const meta = await readJson(`${dir}/sources.json`, {});
  // What's in already: term → sources with rows for it.
  const have = new Map();
  for (const f of (await readdir(dir).catch(() => [])).filter((f) => /^\d{4}\.json$/.test(f))) {
    const file = await readJson(`${dir}/${f}`, null);
    have.set(f.slice(0, 4), new Set((file?.rows ?? []).map((r) => r.s)));
  }
  // A term two or more before this one is over; its page won't change.
  const finished = (term) => !all && Number(term) < Number(cur) - 4;
  const byTerm = new Map(); // term → Map src → kept rows
  for (const source of sources) {
    const done = (url, term) => finished(term) && have.get(term)?.has(source.id);
    const { rows, pages, failed, closed } = await readSource(source, get, { now, done, log });
    const terms = new Set();
    for (const r of rows) {
      terms.add(r.term);
      if (!byTerm.has(r.term)) byTerm.set(r.term, new Map());
      const m = byTerm.get(r.term);
      if (!m.has(source.id)) m.set(source.id, []);
      m.get(source.id).push(toKept(r, source.id));
    }
    log.log(`${source.id}: ${pages} page${pages === 1 ? '' : 's'}, ${rows.length} offerings in ${terms.size} terms${failed ? `, ${failed} failed` : ''}${closed ? `, ${closed} closed to everyone` : ''}`);
    // A source that read nothing at all keeps what it had (a site down, a page moved).
    if (!rows.length) for (const m of byTerm.values()) m.delete(source.id);
    meta[source.id] = { name: source.name, home: source.home, read, pages, offerings: rows.length, ...(failed && { failed }), ...(closed && { closed }) };
  }
  if (dry) return { terms: byTerm.size };
  let written = 0;
  for (const [term, fresh] of byTerm) {
    const path = `${dir}/${term}.json`;
    const old = await readJson(path, null);
    const next = mergeTerm(old, term, fresh, read);
    if (JSON.stringify(next) !== JSON.stringify(old)) {
      await writeJson(path, next);
      written++;
    }
  }
  await writeJson(`${dir}/sources.json`, Object.fromEntries(Object.entries(meta).sort()));
  log.log(`Wrote ${written} term file${written === 1 ? '' : 's'} to ${dir}/`);
  return { terms: byTerm.size, written };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
