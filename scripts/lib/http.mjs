import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const UA = 'uwloo.ca-builder/1.0 (+https://uwloo.ca; static site rebuilt daily)';

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

/** A request not made at all: the build is out of network time, or its host is down (the breaker below). */
export class SkipError extends Error {
  constructor(reason, url) {
    super(`${reason}: ${url}`);
    this.reason = reason;
    this.url = url;
  }
}

// The whole build's network time: NET_BUDGET_MIN minutes from when the build starts (unset or 0: no limit).
// Past it, getJson asks nothing more and fails at once, so every caller's fallback, the cached copy, takes over:
// a slow night publishes yesterday's data rather than running into the job's timeout and publishing nothing.
const BUDGET_MIN = Math.max(0, Number(process.env.NET_BUDGET_MIN ?? 0) || 0);
let deadline = BUDGET_MIN ? Date.now() + BUDGET_MIN * 60_000 : Infinity;
/** Milliseconds of network time left (Infinity with no budget). */
export const netLeft = () => deadline - Date.now();
/** Tests: a budget of `ms` from now, or none (Infinity). */
export function setNetBudget(ms) {
  deadline = Number.isFinite(ms) ? Date.now() + ms : Infinity;
  warnedBudget = false;
}

// A host that keeps failing is given up on for the rest of the build: NET_BREAKER failures in a row (each after
// its own retries). With Kuali or Open Data down, thousands of requests would otherwise each wait out their
// timeouts. Any answer (a 404 too) shows the host is up; a 429 asks to slow down, which isn't down.
const BREAKER = Math.max(1, Number(process.env.NET_BREAKER ?? 10) || 10);
const streak = new Map();
const down = new Set();
/** The hosts given up on so far. */
export const hostsDown = () => [...down];
/** Tests: forget every host's failures. */
export function resetHosts() {
  streak.clear();
  down.clear();
}
function failure(host) {
  const n = (streak.get(host) ?? 0) + 1;
  streak.set(host, n);
  if (n >= BREAKER && !down.has(host)) {
    down.add(host);
    console.warn(`! ${host}: ${n} failures in a row; not asking it again this build (cached copies stand in)`);
  }
}

let warnedBudget = false;
function outOfTime(url) {
  if (!warnedBudget) {
    warnedBudget = true;
    console.warn(`! Network time used up (NET_BUDGET_MIN=${BUDGET_MIN}); the rest comes from cached copies`);
  }
  return new SkipError('out of network time', url);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const backoff = (attempt) => Math.min(15_000, 1000 * 2 ** attempt) + Math.random() * 500;
/** A wait that never runs past the build's network time. */
const pause = (ms) => sleep(Math.max(0, Math.min(ms, netLeft())));

/**
 * GET JSON. Retries network errors, 429 and 5xx (honouring Retry-After), all within the build's network time;
 * throws HttpError for any other status, SkipError when out of time or the host is down. Kuali and Open Data
 * answer in well under a second, so 30 seconds is already a stuck request.
 */
export async function getJson(url, { headers = {}, retries = 3, timeout = 30_000 } = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    const left = netLeft();
    if (left <= 0) throw outOfTime(url);
    if (down.has(host)) throw new SkipError(`${host} is down`, url);
    let res;
    try {
      res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(Math.min(timeout, left)),
      });
    } catch (err) {
      if (netLeft() <= 0) throw outOfTime(url); // cut short by the budget, not the host's fault
      if (attempt >= retries) {
        failure(host);
        throw err;
      }
      await pause(backoff(attempt));
      continue;
    }
    if (res.ok) {
      streak.delete(host);
      return res.json();
    }
    await res.arrayBuffer().catch(() => {});
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const ra = Number(res.headers.get('retry-after'));
      await pause(Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff(attempt));
      continue;
    }
    if (res.status >= 500) failure(host);
    else if (res.status !== 429) streak.delete(host);
    throw new HttpError(res.status, url);
  }
}

/** Run `fn` over `items` with at most `n` in flight. Logs progress every `every` items. */
export async function pool(items, n, fn, label = '', every = 500) {
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
      done++;
      if (label && (done % every === 0 || done === items.length)) {
        console.log(`  ${label}: ${done}/${items.length}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

export async function readCache(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

export async function writeCache(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}

export const ageDays = (iso, now = Date.now()) => (now - Date.parse(iso ?? 0)) / 86_400_000;

/** A stable number from a string (FNV-1a), to give each key its own day. */
export function spreadOf(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Whether a copy fetched at `fetchedAt` should be fetched again: always past `maxDays`, and before that on its
 * own day of each `maxDays`-day cycle (from its key), at least a day after the last fetch. So a daily build
 * refreshes about one `maxDays`-th of a calendar, instead of all of it at once every `maxDays` days, and nothing
 * goes longer unchecked than before. A cycle of 1000 days or more (KUALI_MAX_AGE_DAYS=100000 in local builds)
 * goes by age alone.
 */
export function refreshDue(key, fetchedAt, maxDays, now = Date.now()) {
  const age = (now - Date.parse(fetchedAt ?? 0)) / 86_400_000;
  if (!(age <= maxDays)) return true; // too old, or no date
  const cycle = Math.round(maxDays);
  if (cycle < 2 || cycle >= 1000 || age < 1) return false;
  return Math.floor(now / 86_400_000) % cycle === spreadOf(String(key)) % cycle;
}
