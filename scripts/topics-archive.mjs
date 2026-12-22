// Backfills what each topics course is about from the Wayback Machine, for the department pages whose live
// copies have lost history: Religion, Culture and Spirituality's term pages (now "Access denied"), ARTS 160's
// past terms, Systems Design's old term pages, and the Registrar's new-courses page. It reads saved copies of
// those same pages (scripts/lib/topics.mjs's SOURCES) through the same reader as the live run, and merges the
// results into data/topics/{term}.json. .github/workflows/topics-archive.yml runs it by hand or monthly.
//
// This never reads a page the live run can't: it asks web.archive.org for saved copies of the SOURCES' own
// pages, nothing else, and skips the off-limits hosts the live run skips. It fills only the gaps — a term a
// source has no live rows for — so a live reading always wins over a saved copy.
//
//   node scripts/topics-archive.mjs                 the default set (arts160, rcs-ug, syde-grad, centre-new)
//   node scripts/topics-archive.mjs --only cs-grad  just these (comma-separated source ids)
//   node scripts/topics-archive.mjs --all           every source
//   node scripts/topics-archive.mjs --since 2015    only snapshots from this year on
//   node scripts/topics-archive.mjs --dry           read and report, write nothing
//   node scripts/topics-archive.mjs --from pages.json   read from a file ({url: html | cdxRows}) not the web
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fetcher } from './topics.mjs';
import { mergeTerm, readPage, SOURCES, sourceById, termLinks, toKept } from './lib/topics.mjs';

export const DIR = 'data/topics';
// The live sources whose own pages no longer show their older terms.
export const DEFAULT_ARCHIVE = ['arts160', 'rcs-ug', 'syde-grad', 'centre-new'];
// Hosts with nothing for this run: classes.uwaterloo.ca has its own reader (scripts/classes.mjs), outline.uwaterloo.ca
// needs a login, and ucalendar's robots.txt leaves only some years open.
const OFF_LIMITS = /classes\.uwaterloo|outline\.uwaterloo|ucalendar\.uwaterloo/i;
const MAX_SNAPSHOTS = 24; // distinct saved copies read per page
const MAX_PAGES = 400; // total requests to the Wayback Machine per run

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

/** The Wayback Machine's raw saved copy (id_ leaves out its rewriting and toolbar), so the reader sees the page. */
export const snapshotUrl = (timestamp, original) => `https://web.archive.org/web/${timestamp}id_/${original}`;

/** The CDX query for every saved copy of a page: timestamp, address, status, content digest and type. */
export function cdxUrl(original, { from = '', to = '', limit = 400 } = {}) {
  const q = new URLSearchParams({ url: original, output: 'json', fl: 'timestamp,original,statuscode,digest,mimetype', filter: 'statuscode:200', collapse: 'digest', limit: String(limit) });
  if (from) q.set('from', String(from));
  if (to) q.set('to', String(to));
  return `https://web.archive.org/cdx/search/cdx?${q}`;
}

/** The CDX JSON (a header row, then a row per snapshot) → [{timestamp, original, status, digest, mime}]. */
export function parseCdx(text) {
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const head = rows[0].map((h) => String(h));
  const at = (name) => head.indexOf(name);
  const [t, o, s, d, m] = ['timestamp', 'original', 'statuscode', 'digest', 'mimetype'].map(at);
  return rows.slice(1).map((r) => ({ timestamp: r[t], original: r[o], status: r[s], digest: r[d], mime: r[m] ?? '' }));
}

/** HTML snapshots, one per distinct content (digest), oldest first, capped and spread evenly across time. */
export function pickSnapshots(rows, { max = MAX_SNAPSHOTS } = {}) {
  const html = rows.filter((r) => String(r.status) === '200' && (!r.mime || /html/i.test(r.mime)));
  const seen = new Set();
  const uniq = html.filter((r) => r.digest && !seen.has(r.digest) && seen.add(r.digest)).sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  if (uniq.length <= max) return uniq;
  // Keep the newest, and spread the rest evenly over the range so every era is sampled.
  const step = (uniq.length - 1) / (max - 1);
  const out = [];
  for (let i = 0; i < max; i++) out.push(uniq[Math.round(i * step)]);
  return [...new Map(out.map((r) => [r.timestamp, r])).values()];
}

/** Pages read from a file instead of the web (tests, and seeding from saved copies). */
export function fromFile(pages) {
  return async (url) => {
    const p = pages[url] ?? pages[url.replace(/\/$/, '')] ?? pages[`${url}/`];
    if (p == null) return { status: 404, url, html: '' };
    const body = typeof p === 'string' ? p : JSON.stringify(p);
    const html = /cdx\/search/.test(url) || /<main\b/i.test(body) ? body : `<main>${body}</main>`;
    return { status: 200, url, html };
  };
}

const pagesOf = (source, now) => (typeof source.pages === 'function' ? source.pages(now) : (source.pages ?? [])).filter((u) => !OFF_LIMITS.test(u));

/**
 * One source, from the Wayback Machine. For each of its pages (and, for an index source, the term pages the
 * index linked to at the time), it reads a spread of saved copies and runs the live reader over each.
 *   → {rows: [{term, …}], snapshots, urls, failed, closed}
 */
export async function readArchived(source, get, { now = new Date(), max = MAX_SNAPSHOTS, from = '', budget = { n: MAX_PAGES }, log = console } = {}) {
  const rows = [];
  let snapshots = 0;
  let failed = 0;
  let closed = 0;
  const copies = async (original) => {
    if (budget.n <= 0) return [];
    const r = await get(cdxUrl(original, { from }));
    budget.n--;
    if (r.status !== 200) {
      if (r.status === 'robots') log.warn(`! ${source.id}: web.archive.org/robots.txt keeps the reader out`);
      else if (r.status !== 404) failed++;
      return [];
    }
    return pickSnapshots(parseCdx(r.html), { max });
  };
  const fetchSnap = async (snap, original) => {
    if (budget.n <= 0) return null;
    const r = await get(snapshotUrl(snap.timestamp, original));
    budget.n--;
    snapshots++;
    if (r.status !== 200) {
      if (r.status === 401 || r.status === 403) closed++;
      else if (r.status !== 404) failed++;
      return null;
    }
    return r;
  };
  const urls = new Set(pagesOf(source, now));
  // An index source (CS, Psychology, …): read saved copies of the index and follow the term links it had then.
  for (const index of source.index ?? []) {
    if (OFF_LIMITS.test(index)) continue;
    for (const snap of await copies(index)) {
      const r = await fetchSnap(snap, index);
      if (!r) continue;
      for (const { url } of termLinks(r.html, index)) if (!OFF_LIMITS.test(url)) urls.add(url);
    }
  }
  for (const url of urls) {
    if (budget.n <= 0) {
      log.warn(`! ${source.id}: stopped at the ${MAX_PAGES}-request budget`);
      break;
    }
    for (const snap of await copies(url)) {
      const r = await fetchSnap(snap, url);
      if (!r) continue;
      for (const row of readPage(r.html, { url, term: null, bare: source.bare, loose: source.loose, under: source.under, first: source.first })) {
        if (/^\d{4}$/.test(String(row.term))) rows.push(row);
      }
    }
  }
  return { rows, snapshots, urls: urls.size, failed, closed };
}

export async function main(argv = process.argv.slice(2), { now = new Date(), dir = DIR, get = null, log = console } = {}) {
  const args = argv.join(' ');
  const only = /--only[= ](\S+)/.exec(args)?.[1]?.split(',') ?? null;
  const all = /--all\b/.test(args);
  const dry = /--dry\b/.test(args);
  const from = /--from[= ](\S+)/.exec(args)?.[1] ?? null;
  const since = /--since[= ](\d{4})/.exec(args)?.[1] ?? '';
  get ??= from ? fromFile(JSON.parse(await readFile(from, 'utf8'))) : fetcher({ log });
  const ids = all ? SOURCES.map((s) => s.id) : (only ?? DEFAULT_ARCHIVE);
  const sources = ids.map((id) => sourceById.get(id)).filter(Boolean);
  const read = now.toISOString().slice(0, 10);
  const budget = { n: MAX_PAGES };
  const report = { at: now.toISOString(), since: since || null, sources: {} };
  const byTerm = new Map(); // term → Map src → kept rows
  for (const source of sources) {
    const { rows, snapshots, urls, failed, closed } = await readArchived(source, get, { now, from: since, budget, log });
    const terms = new Set();
    for (const r of rows) {
      terms.add(r.term);
      if (!byTerm.has(r.term)) byTerm.set(r.term, new Map());
      const m = byTerm.get(r.term);
      if (!m.has(source.id)) m.set(source.id, []);
      m.get(source.id).push(toKept(r, source.id));
    }
    report.sources[source.id] = { name: source.name, snapshots, urls, offerings: rows.length, terms: [...terms].sort(), ...(failed && { failed }), ...(closed && { closed }) };
    log.log(`${source.id}: ${snapshots} saved cop${snapshots === 1 ? 'y' : 'ies'}, ${rows.length} offerings in ${terms.size} terms${failed ? `, ${failed} failed` : ''}${closed ? `, ${closed} closed` : ''}`);
  }
  if (dry) {
    log.log(`Archive (dry): ${byTerm.size} terms touched`);
    return { terms: byTerm.size, report };
  }
  let written = 0;
  let added = 0;
  for (const [term, bySrc] of [...byTerm].sort()) {
    const path = `${dir}/${term}.json`;
    const old = await readJson(path, null);
    const have = new Set((old?.rows ?? []).map((r) => r.s)); // a source with live rows for this term wins
    const fresh = new Map();
    for (const [src, list] of bySrc) if (!have.has(src)) fresh.set(src, list);
    if (!fresh.size) continue;
    const next = mergeTerm(old, term, fresh, read);
    if (JSON.stringify(next) !== JSON.stringify(old)) {
      await writeJson(path, next);
      written++;
      added += [...fresh.values()].reduce((n, l) => n + l.length, 0);
    }
  }
  // The report sits beside the term files; its own change never triggers a rebuild (the workflow checks 1*.json).
  await writeJson(`${dir}/archive.json`, report);
  log.log(`Archive: wrote ${written} term file${written === 1 ? '' : 's'}, ${added} offering${added === 1 ? '' : 's'} from the Wayback Machine`);
  return { terms: byTerm.size, written, added };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
