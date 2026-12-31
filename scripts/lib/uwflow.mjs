// UW Flow's ratings and reviews on course pages (uwloo.ca/cs135): how many students liked a course and found it easy
// and useful, and what the newest few of them wrote. The page asks UW Flow for the rest itself, when someone wants
// them (site/reviews.js, whose markup this uses).
//
// From UW Flow's public GraphQL API, the one its own site uses (uwflow.com/graphql; its robots.txt allows
// everything; schema from github.com/UWFlow/uwflow). The build fetches it at most once a week, in pages,
// and keeps it in .cache/uwflow/. If UW Flow can't be reached, the last copy is used; with no copy, the
// section is left out. UWFLOW=off skips it.
//
// Reviews are quoted without their authors' names, and only what's said of a course is kept: what's said of a prof is
// read from UW Flow by the reader's own browser. data/uwflow/removed.txt lists reviews (their ids) people asked to take
// down; neither the build nor the page shows them.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { esc, fmtCode } from './requisites.mjs';
import { dateFmt, num } from './fmt.mjs';
import { courseUrl, itemHtml, newest, rateHtml, readWords, reviewOf, statsHtml, statsWords, writeUrl } from '../../site/reviews.js';

const ENDPOINT = process.env.UWFLOW_GRAPHQL ?? 'https://uwflow.com/graphql';
export const CACHE = '.cache/uwflow/flow.json';
const SHAPE = 2; // of the copy kept: one of another shape is fetched again
const MAX_AGE_DAYS = Number(process.env.UWFLOW_MAX_AGE_DAYS ?? 7);
const PAGE = 1000;
const MAX_PAGES = 400; // a ceiling, far above UW Flow's size, so a misbehaving API can't loop forever
const SHOWN = 5; // reviews on a page before anyone asks for the rest
const KEEP = 8; // and kept per course, in case one is taken down
const CLIP = 420; // characters of a long one there before "the rest"
const UA = 'uwloo (+https://uwloo.ca)';
const DAY = 86_400_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ratings: every course, `liked` is the share who liked it; `easy` and `useful` are averages on 0 to 1.
const RATINGS = `query ($limit: Int, $offset: Int) {
  course(order_by: { id: asc }, limit: $limit, offset: $offset) {
    code
    rating { liked easy useful filled_count comment_count }
  }
}`;
// Every review with something written about the course, with its upvotes ("helpful").
const REVIEWS = `query ($limit: Int, $offset: Int) {
  review(order_by: { id: asc }, limit: $limit, offset: $offset, where: { course_comment: { _is_null: false } }) {
    id
    created_at
    liked
    course_easy
    course_useful
    course_comment
    course { code }
    prof { code name }
    course_review_rating { upvote_count }
  }
}`;
// Those that say something about the prof: which course, and when. (Not what.)
const OF_PROFS = `query ($limit: Int, $offset: Int) {
  review(order_by: { id: asc }, limit: $limit, offset: $offset, where: { prof_comment: { _neq: "" } }) {
    id
    created_at
    course { code }
  }
}`;
// Courses renamed since: UW Flow keeps MSCI 211's reviews as MSE 211's.
const RENAMED = `query ($limit: Int, $offset: Int) {
  course_alias(order_by: { code: asc }, limit: $limit, offset: $offset) {
    code
    course { code }
  }
}`;

async function gql(query, variables, fetchImpl) {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': UA },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  if (body.errors?.length) throw new Error(body.errors[0].message ?? 'GraphQL error');
  return body.data;
}

async function pages(query, key, fetchImpl, pause) {
  const out = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const rows = (await gql(query, { limit: PAGE, offset: i * PAGE }, fetchImpl))?.[key] ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
    await sleep(pause);
  }
  return out;
}

const code = (c) => String(c ?? '').replace(/\s+/g, '').toUpperCase();

/**
 * API rows → {CS135: {liked, easy, useful, ratings, comments, reviews, newest, top}}: reviews is how many have something
 * written (of the course or its prof), newest the last one's date, top the newest KEEP that say something of the course.
 */
export function shape(courses, reviews, ofProfs = []) {
  const out = {};
  for (const c of courses ?? []) {
    const r = c.rating;
    if (!c.code || !r) continue;
    out[code(c.code)] = { liked: r.liked ?? null, easy: r.easy ?? null, useful: r.useful ?? null, ratings: r.filled_count ?? 0, comments: r.comment_count ?? 0, reviews: 0, newest: '', top: [] };
  }
  const seen = new Set(); // most say something of both
  const count = (f, id, date) => {
    if (seen.has(id)) return;
    seen.add(id);
    f.reviews++;
    if (date > f.newest) f.newest = date;
  };
  for (const r of reviews ?? []) {
    const k = code(r.course?.code);
    const one = reviewOf(r, k);
    if (!out[k] || !one.text) continue;
    count(out[k], one.id, one.date);
    // (A word or two isn't worth one of the few places.)
    if (one.text.replace(/https?:\S+/g, '').trim().length > 3) out[k].top.push(one);
  }
  for (const r of ofProfs ?? []) {
    const f = out[code(r.course?.code)];
    if (f) count(f, r.id, String(r.created_at ?? '').slice(0, 10));
  }
  for (const [k, f] of Object.entries(out)) {
    if (!f.ratings && !f.reviews) delete out[k];
    else f.top = f.top.sort(newest).slice(0, KEEP);
  }
  return out;
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null;
  }
}

/** Review ids people asked to take down (data/uwflow/removed.txt, one per line, # comments). */
export async function loadRemovals(path = 'data/uwflow/removed.txt') {
  const text = await readFile(path, 'utf8').catch(() => '');
  return new Set(text.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter((l) => /^\d+$/.test(l)).map(Number));
}

/**
 * {courses: {CS135: …}, renamed: {MSCI211: 'MSE211'}, removed: [ids], fetchedAt} or null. Fresh enough (a week) → the
 * cache; else fetch, falling back to the cache if UW Flow fails.
 */
export async function loadFlow({ fetchImpl = fetch, path = CACHE, now = Date.now(), pause = 400, log = console, enabled = process.env.UWFLOW !== 'off', removedPath } = {}) {
  if (!enabled) return null;
  const hit = await readJson(path);
  let data = hit;
  if (!hit || hit.shape !== SHAPE || now - Date.parse(hit.fetchedAt) > MAX_AGE_DAYS * DAY) {
    try {
      const courses = await pages(RATINGS, 'course', fetchImpl, pause);
      const reviews = await pages(REVIEWS, 'review', fetchImpl, pause);
      const ofProfs = await pages(OF_PROFS, 'review', fetchImpl, pause);
      const renamed = await pages(RENAMED, 'course_alias', fetchImpl, pause);
      data = { shape: SHAPE, fetchedAt: new Date(now).toISOString(), renamed: Object.fromEntries(renamed.filter((r) => r.course?.code).map((r) => [code(r.code), code(r.course.code)])), courses: shape(courses, reviews, ofProfs) };
      await mkdir(path.replace(/\/[^/]+$/, ''), { recursive: true });
      await writeFile(`${path}.part`, JSON.stringify(data));
      await rename(`${path}.part`, path);
      log.log(`UW Flow: ${Object.keys(data.courses).length} courses rated, ${Object.values(data.courses).reduce((n, f) => n + f.reviews, 0)} reviews`);
    } catch (err) {
      log.warn(`! UW Flow: ${err.message}${hit ? `; using the copy from ${hit.fetchedAt.slice(0, 10)}` : '; leaving it out'}`);
    }
  } else {
    log.log(`UW Flow: ${Object.keys(hit.courses).length} courses rated (cached ${hit.fetchedAt.slice(0, 10)})`);
  }
  if (!data) return null;
  // (A copy from before reviews were counted: its ratings still stand.)
  if (data.shape !== SHAPE) for (const f of Object.values(data.courses)) Object.assign(f, { reviews: 0, newest: '', top: [] });
  const removed = await loadRemovals(removedPath);
  if (removed.size) {
    for (const f of Object.values(data.courses)) {
      const left = f.top.filter((t) => !removed.has(t.id));
      f.reviews -= f.top.length - left.length;
      f.top = left;
    }
  }
  return { ...data, removed: [...removed] };
}

// ---------------- on a course's page ----------------

const n = (k, w) => `${num(k)} ${w}${k === 1 ? '' : 's'}`;
const longMonth = dateFmt({ month: 'long', year: 'numeric', timeZone: 'UTC' });
const month = (d) => longMonth(new Date(`${d}T12:00:00Z`));
const times = (k) => (k === 1 ? 'once' : k === 2 ? 'twice' : `${num(k)} times`);

/**
 * What UW Flow has for one course's page, its other codes' reviews with it: SCI 252 and PHIL 252 are one course with two
 * lists of reviews. {code (UW Flow's), own (its entry, or null), also: [[code, entry]], reviews, newest, top}, or null.
 */
export function flowOf(flow, c, others = []) {
  if (!flow) return null;
  const at = (x) => (flow.courses[x] ? x : flow.renamed?.[x] ?? x);
  const its = at(c);
  const own = flow.courses[its] ?? null;
  const also = [...new Set(others.map(at))].filter((x) => x !== its && flow.courses[x]).map((x) => [x, flow.courses[x]]);
  const all = [own, ...also.map(([, f]) => f)].filter(Boolean);
  if (!all.length) return null;
  return {
    code: its,
    own,
    also,
    reviews: all.reduce((k, f) => k + f.reviews, 0),
    newest: all.map((f) => f.newest).sort().at(-1),
    top: all.flatMap((f) => f.top).sort(newest).slice(0, SHOWN),
    removed: flow.removed ?? [],
  };
}

/** What people look for first, under a course's name: "86% liked  67% easy  84% useful, Read 410 reviews". */
export function flowLine(f) {
  if (!f) return '';
  if (f.own?.ratings) return `<p class="rate" data-own>${rateHtml(f.own, f.reviews, f.reviews ? '#flow-h' : courseUrl(f.code), f.also.map(([x, r]) => [x, r.reviews]))}</p>`;
  if (!f.reviews) return '';
  const as = f.also.filter(([, x]) => x.reviews).map(([x]) => esc(fmtCode(x))).join(' and ');
  return `<p class="rate"><a class="rate-go" href="#flow-h">${readWords(f.reviews)}</a> <span class="t">${as ? `of ${as}, the same course, ` : ''}on UW Flow</span></p>`;
}

/**
 * "Reviews on UW Flow": the newest few, the way to the rest, and the way to write one. Folds like the r/uwaterloo
 * section. stats: with the numbers, for a page that doesn't have them under its name. ran: how many terms it has run
 * since the newest (a date) was written.
 */
export function flowSection(f, { stats = false, ran = () => 0, now = Date.now(), version = '' } = {}) {
  if (!f || !(f.reviews || (stats && f.own?.ratings))) return '';
  const url = courseUrl(f.code);
  const its = esc(fmtCode(f.code));
  const total = f.reviews;
  const shown = f.top.length;
  const say = !total ? 'Nothing written yet.' : !shown ? `${total === 1 ? 'One, about the prof' : `${num(total)}, about its profs`}.` : shown >= total ? (total === 1 ? 'One review, as written.' : `All ${num(total)}, as written.`) : `The newest of ${num(total)}, as written.`;
  const as = ([x, r]) => `<p class="t flow-as">${esc(fmtCode(x))} is the same course: ${statsWords(r)} there, from ${n(r.ratings, 'rating')}.</p>`;
  // Somebody could have written one since: said when the newest is a year and a half old.
  const old = f.newest && now - Date.parse(f.newest) > 548 * DAY ? ran(f.newest) : 0;
  return `<section class="uwflow" aria-labelledby="flow-h"${total ? ` data-codes="${[f.code, ...f.also.map(([x]) => x)].join(' ')}" data-newest="${f.newest}"${f.removed.length ? ` data-out="${f.removed.join(' ')}"` : ''}` : ''}><details class="rd-fold" data-fold="uwflow" open>
  <summary><h2 id="flow-h">Reviews on UW Flow</h2></summary>
  ${stats && f.own?.ratings ? `<p class="flow-stats">${statsHtml(f.own)}</p><p class="t">From ${n(f.own.ratings, 'rating')}.</p>` : ''}
  <p class="t flow-say" role="status">${say}</p>
  ${f.also.filter(([, r]) => r.ratings).map(as).join('')}
  <div class="flow-tools" hidden></div>
  <p class="flow-who" hidden></p>
  <div class="flow-list">${f.top.map((r) => itemHtml(r, { page: f.code, clip: CLIP })).join('')}</div>
  ${shown < total ? `<p class="flow-all"><a class="more" href="${url}">${total === 1 ? 'Read it' : `Read all ${num(total)}`}</a>${total >= 8 ? ' <span class="t">Search them, or pick a prof or a topic.</span>' : ''}</p>` : ''}
  <p class="flow-add"><span>${old ? `<span class="flow-since">Nobody’s written one since ${month(f.newest)}, and it has run ${times(old)} since. </span>` : ''}Taken it?</span> <a class="more" href="${esc(writeUrl(f.code))}" target="_blank" rel="noopener">Review ${its} on UW Flow</a></p>
  <p class="t flow-ask">You sign in there, and it takes reviews only of courses on the transcript or schedule you’ve given it.</p>
</details>${total ? `<script type="module" src="/reviews.js?v=${version}"></script>` : ''}</section>`;
}
