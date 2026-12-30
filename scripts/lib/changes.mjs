// What changed between one calendar and the next, course by course: the changelog (/changes/), the notes in a
// course page's list of calendar versions, and what Pathways flags for someone following an older calendar.
//
// Calendars come in three kinds, and only some things compare across them:
//   kuali      2024–25 on: units, cross-listings, requisite trees, whose consent it takes, and an ID of its own for each listing (pid)
//   calendar   2019–20 and before (each year's course PDF), 2022–23 and 2023–24 (ucalendar): units, cross-listings
//              (notes, and the registrar's course ID), consent and requisites as the calendar's notes. (2007–08 and
//              2008–09 are the printed book, which has no course IDs: there a title says where a course went.)
//   opendata   2020–21 and 2021–22 (UW Open Data's course catalog standing in; 2019–20 has it beside the calendar):
//              no units, cross-listings by course ID, requisites as Open Data's text; it lists courses the calendar
//              didn't print
// Units, titles and cross-listings compare across all of them (units only where both years give them). Requisites
// compare only like with like. Which courses are new or gone compares only between two real calendars, or two
// Open Data years: across the two, the lists differ for reasons that aren't changes.
import { notesConsent } from './consent.mjs';
import { CODE_RE, norm } from './requisites.mjs';

const REQ_NOTE = /^[([]?\s*(pre|co|anti)[-\s]?req/i;
const PARTS = ['pre', 'co', 'anti'];
const byCode = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const uniq = (list) => [...new Set(list)];
const sortCodes = (list) => uniq(list).sort(byCode);

/** How a calendar's course records were made, for what compares with what. */
export const kindOf = (cat) => (cat.kind === 'oldug' || cat.kind === 'old' ? (cat.source === 'opendata' ? 'opendata' : 'calendar') : 'kuali');

/** The two calendars read from the printed book: they have no course IDs. */
const printsNoIds = (cat) => kindOf(cat) === 'calendar' && cat.courses.size > 0 && ![...cat.courses.values()].some((c) => c.cid);

/** Whose consent a course takes to enrol, in any kind of calendar that says: 'D', 'I', '' (none), or null (it can't say). */
export const consentOf = (c, kind) => (kind === 'opendata' ? null : ((kind === 'kuali' ? c.consent : notesConsent(c.notes))?.add ?? null));

/** A title as it compares: case, punctuation and "&" aside. */
export const titleKey = (t) =>
  norm(t)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** "AVIA/GEOG 315", "MSCI 211 and 311", "CS 134, CS 136" → codes. */
export function codesAfter(text) {
  const out = [];
  let subjects = [];
  for (const m of String(text).matchAll(/([A-Z]{2,8}(?:\s*\/\s*[A-Z]{2,8})*)?\s*(\d{3}[A-Z]{0,2})\b/g)) {
    if (m[1]) subjects = m[1].split('/').map((s) => s.trim());
    for (const s of subjects) out.push(s + m[2]);
  }
  return uniq(out);
}

/** The codes a course's notes say it used to go by: "[Note: Formerly AVIA/GEOG 315]", "Formerly MSCI 211." */
export function formerCodes(c) {
  const text = `${Array.isArray(c.notes) ? c.notes.join(' ') : String(c.notesHtml ?? '').replace(/<[^>]*>/g, ' ')} ${c.description ?? ''}`;
  const out = [];
  for (const m of norm(text).matchAll(/\b[Ff]ormerly\s+(?:known as\s+|numbered\s+|offered as\s+)?((?:[A-Z]{2,8}(?:\s*\/\s*[A-Z]{2,8})*\s*)?\d{3}[A-Z]{0,2}(?:\s*(?:,|\/|and|or|&)\s*(?:[A-Z]{2,8}(?:\s*\/\s*[A-Z]{2,8})*\s*)?\d{3}[A-Z]{0,2})*)/g)) {
    out.push(...codesAfter(m[1]));
  }
  return uniq(out).filter((x) => x !== c.code);
}

/** A requisite tree's fingerprint, its codes passed through `map` (a renumbered course isn't a change). */
function treeSig(tree, map) {
  const text = (s) => norm(s).replace(CODE_RE, (_, a, b) => map(a + b)).toLowerCase();
  const walk = (ns) =>
    (ns ?? [])
      .map((n) => (n.type === 'group' ? `${text(n.lead)}(${walk(n.items)})` : n.type === 'rule' ? `${text(n.lead)}[${n.courses.map((x) => map(x.code)).sort()}]` : text(n.text)))
      .join(';');
  return walk(tree);
}

/** An old calendar's notes of one kind ("Prereq: …"), as they compare. ("MATH 237/247" is "MATH 237 or 247".) */
const noteSig = (notes, part, map) =>
  (notes ?? [])
    .filter((n) => REQ_NOTE.exec(n)?.[1].toLowerCase() === part)
    .map((n) =>
      norm(n)
        .replace(CODE_RE, (_, a, b) => map(a + b))
        .replace(/\//g, ' or ')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim(),
    )
    .join('|');

/** A course's requisites in three parts, as they compare within one kind of calendar. */
export function reqSigs(c, kind, map = (x) => x) {
  if (kind === 'kuali') return { pre: treeSig(c.prereq, map), co: treeSig(c.coreq, map), anti: treeSig(c.antireq, map) };
  return { pre: noteSig(c.notes, 'pre', map), co: noteSig(c.notes, 'co', map), anti: noteSig(c.notes, 'anti', map) };
}

/**
 * The other codes each course goes by in one calendar: Map code → [codes]. Kuali says (crossListedCourses); an
 * older calendar says in a note ("(Cross-listed with GEOG 416)") and by the registrar's course ID, which every
 * listing of a course shares. Read as groups, so a listing one side forgot to name still counts both ways.
 * ids: false goes by the notes alone, to compare with a calendar that prints no course IDs.
 */
export function crossLists(cat, { ids = true } = {}) {
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const join = (x, y) => parent.set(find(x), find(y));
  for (const code of cat.courses.keys()) parent.set(code, code);
  const byId = new Map();
  for (const c of cat.courses.values()) {
    const named = [...(Array.isArray(c.crossListed) ? c.crossListed : [])];
    for (const n of c.notes ?? []) if (/cross-?listed/i.test(n)) named.push(...codesAfter(n.replace(/^.*?cross-?listed\s*(?:with)?/i, '')));
    for (const x of named) if (x !== c.code && cat.courses.has(x)) join(c.code, x);
    if (ids && c.cid) {
      if (byId.has(c.cid)) join(c.code, byId.get(c.cid));
      else byId.set(c.cid, c.code);
    }
  }
  const groups = new Map();
  for (const code of cat.courses.keys()) {
    const root = find(code);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(code);
  }
  const out = new Map();
  for (const list of groups.values()) for (const code of list) out.set(code, sortCodes(list.filter((x) => x !== code)));
  return out;
}

/** course ID → the codes that share it, in one older calendar. */
function idGroups(cat) {
  const out = new Map();
  for (const c of cat.courses.values()) {
    if (!c.cid) continue;
    if (!out.has(c.cid)) out.set(c.cid, []);
    out.get(c.cid).push(c.code);
  }
  return out;
}

/** Whether two titles share half the words of the shorter one: "Introduction to Middle East Politics", "… to the Modern Middle East". */
const alike = (a, b) => {
  const [x, y] = [a, b].map((t) => new Set(titleKey(t).split(' ').filter((w) => w.length > 2)));
  return [...x].filter((w) => y.has(w)).length >= Math.min(x.size, y.size) / 2;
};

/**
 * The codes a calendar gave to another course: RS 203 was "Jewish Responses to the Holocaust" (RS 211 now) and is
 * "Hinduism" (it was RS 213), in the year Religious Studies renumbered nearly all its courses. The registrar's course
 * ID says so; where a calendar prints none, the title does, when it went to one other code of the subject, or came
 * from one.
 */
function takenOver(prev, next) {
  const [A, B] = [prev.courses, next.courses];
  const ids = [prev, next].map((cat) => new Set([...cat.courses.values()].map((c) => c.cid).filter(Boolean)));
  const printed = [prev, next].some(printsNoIds);
  const only = (courses) => {
    const out = new Map();
    for (const c of courses.values()) {
      const k = `${c.subject} ${titleKey(c.title)}`;
      out.set(k, out.has(k) ? null : c.code);
    }
    return out;
  };
  const [titlesA, titlesB] = printed ? [only(A), only(B)] : [];
  const same = (x, y) => Boolean(x && y) && titleKey(x.title) === titleKey(y.title);
  return [...A.keys()].filter((code) => {
    const [a, b] = [A.get(code), B.get(code)];
    if (!b || same(a, b) || !titleKey(a.title) || !titleKey(b.title)) return false;
    if (a.cid && b.cid) return a.cid !== b.cid && (ids[1].has(a.cid) || ids[0].has(b.cid) || !alike(a.title, b.title));
    if (!printed) return false;
    const went = titlesB.get(`${a.subject} ${titleKey(a.title)}`);
    const came = titlesA.get(`${b.subject} ${titleKey(b.title)}`);
    return Boolean((went && !same(A.get(went), a)) || (came && !same(B.get(came), b)));
  });
}

/**
 * One calendar against the one before it. prev, next: {label, start, kind, source, courses: Map code → course}.
 * → {from, to, listing, reqs, items: Map code → entry, renamed: Map old code → new code, stats, skipped}
 *   listing: whether "new" and "gone" mean anything between these two (see the top); reqs: whether requisites do.
 *   skipped: [{kind, n}] kinds of change left out because there were implausibly many (the data didn't line up).
 *   entry: {code, subject, title, state: 'new' | 'gone' | 'same',
 *     was: [codes]     new: the codes it had before (renumbered, or moved to another subject)
 *     before: {title, to: [codes], how}   the course that had this code last year, when it's another one (takenOver)
 *     of: [codes]      new: the course it's another listing of (a cross-listing added)
 *     to: [codes]      gone: the codes it carries on under; how: 'renumbered' | 'listing' (its other listing stays)
 *     units: [a, b], gained: [codes], lost: [codes] (cross-listings), named: [old title, new title],
 *     consent: ['D' | 'I' | '', …] (whose consent it took to enrol, and takes),
 *     reqs: ['pre', 'co', 'anti'] (the parts that changed)}
 * had, has: whether a code either list lacks was there all the same (in Waterloo's catalog, which the calendar
 *   doesn't print whole), so it's neither new nor gone.
 */
export function diffCatalogs(prev, next, { had = () => false, has = () => false } = {}) {
  const kp = kindOf(prev);
  const kn = kindOf(next);
  const listing = (kp === 'opendata') === (kn === 'opendata');
  const reqs = kp === kn;
  const A = prev.courses;
  const B = next.courses;
  const idsB = idGroups(next);
  const ids = ![prev, next].some(printsNoIds);
  const xA = crossLists(prev, { ids });
  const xB = crossLists(next, { ids });
  // A code another course took over is a course gone and a new one at once.
  const taken = new Set(takenOver(prev, next));
  const gone = [...A.keys()].filter((c) => taken.has(c) || (!B.has(c) && !has(c)));
  const fresh = [...B.keys()].filter((c) => taken.has(c) || (!A.has(c) && !had(c)));
  const freshSet = new Set(fresh);

  // Where a code that's gone carries on. A course ID that turns up under a new code is certain (the registrar's
  // in the older calendars, shared by every listing of a course; Kuali's own for one listing, its pid, between two
  // Kuali years); so is the new course saying "Formerly X". Failing those, a new course with the same title and
  // the same number (another subject took it over: GEOG 281, GDS 281) or the same subject (renumbered: BIOL 120,
  // BIOL 220), when that points one way only.
  const pidsB = new Map(kp === 'kuali' && kn === 'kuali' ? [...B.values()].filter((c) => c.pid).map((c) => [c.pid, c.code]) : []);
  const former = new Map(); // old code → new codes that say they were it
  for (const code of B.keys()) for (const old of formerCodes(B.get(code))) if ((!B.has(old) || taken.has(old)) && A.has(old)) former.set(old, [...(former.get(old) ?? []), code]);
  const byTitle = (list, of) => {
    const out = new Map();
    for (const code of list) {
      const k = titleKey(of.get(code).title);
      if (k) out.set(k, [...(out.get(k) ?? []), code]);
    }
    return out;
  };
  const goneBy = byTitle(gone, A);
  const freshBy = byTitle(fresh, B);
  const to = new Map(); // old code → {codes, how}
  for (const code of gone) {
    const a = A.get(code);
    let next_ = [];
    // The same course ID under a code that wasn't there before (one that was is its other listing, below).
    if (a.cid && idsB.has(a.cid)) next_ = idsB.get(a.cid).filter((n) => freshSet.has(n));
    if (!next_.length && a.pid && freshSet.has(pidsB.get(a.pid))) next_ = [pidsB.get(a.pid)];
    if (!next_.length && former.has(code)) next_ = former.get(code);
    if (!next_.length && listing) {
      const k = titleKey(a.title);
      // Its other listings don't count against it: GEOG 281 and PLAN 281 share a title, and only one moved.
      const cands = (freshBy.get(k) ?? []).filter((n) => B.get(n).number === a.number || B.get(n).subject === a.subject);
      const rivals = (goneBy.get(k) ?? []).filter((g) => g !== code && !xA.get(code).includes(g) && cands.some((n) => B.get(n).number === A.get(g).number || B.get(n).subject === A.get(g).subject));
      const mine = cands.filter((n) => B.get(n).number === a.number).length === 1 ? cands.filter((n) => B.get(n).number === a.number) : cands;
      if (mine.length === 1 && !rivals.length) next_ = mine;
    }
    next_ = sortCodes(next_.filter((n) => n !== code && B.has(n)));
    // A new code for it. (A course that was already there and says "Formerly" of this code is a listing that
    // stayed, below.)
    const moved = next_.filter((n) => freshSet.has(n));
    if (moved.length) {
      to.set(code, { codes: moved, how: 'renumbered' });
      continue;
    }
    // Not renumbered: one of its listings went, and the course carries on under the others.
    const stays = sortCodes([...xA.get(code).filter((x) => B.has(x)), ...next_]);
    if (stays.length) to.set(code, { codes: stays, how: 'listing' });
  }
  // The code to read an old one as, in requisites and cross-listings: the new one in its own subject, else the one
  // that kept its number, else the first (ENGL 244 became ENGL 328, also listed as BLKST 244).
  const renamed = new Map();
  for (const [old, t] of to) {
    if (t.how !== 'renumbered') continue;
    const a = A.get(old);
    const fresh_ = t.codes.filter((n) => freshSet.has(n));
    const pick = fresh_.find((n) => B.get(n).subject === a.subject) ?? fresh_.find((n) => B.get(n).number === a.number) ?? fresh_[0];
    if (pick) renamed.set(old, pick);
  }
  const map = (c) => renamed.get(c) ?? c;
  const was = new Map(); // new code → the codes it had
  for (const [old, t] of to) if (t.how === 'renumbered') for (const n of t.codes) was.set(n, sortCodes([...(was.get(n) ?? []), old]));

  const items = new Map();
  const put = (code, c, state, more) => items.set(code, { code, subject: c.subject, title: c.title, state, ...more });
  // Between an Open Data year and a calendar, only a renumbering is sure (the course ID says so).
  for (const code of gone) {
    const t = to.get(code);
    if (!taken.has(code) && (listing || t?.how === 'renumbered')) put(code, A.get(code), 'gone', t ? { to: t.codes, how: t.how } : {});
  }
  // (A course whose units vary, "0.5 to 2.5", has no one number to compare; nor one a calendar prints as 0.00,
  // which Kuali leaves blank.)
  const unitsOf = (a, b) => (a.units > 0 && b.units > 0 && !a.unitsVary && !b.unitsVary && Math.abs(a.units - b.units) > 1e-9 ? [a.units, b.units] : null);
  const consentsOf = (a, b) => {
    const x = consentOf(a, kp);
    const y = consentOf(b, kn);
    return x != null && y != null && x !== y ? [x, y] : null;
  };
  const titlesOf = (a, b) => (titleKey(a.title) && titleKey(b.title) && titleKey(a.title) !== titleKey(b.title) ? [a.title, b.title] : null);
  for (const code of fresh) {
    const more = {};
    if (was.has(code)) {
      more.was = was.get(code);
      // Renumbered and changed at once: against the code that reads as this one.
      const a = A.get(more.was.find((old) => renamed.get(old) === code));
      const b = B.get(code);
      if (a && !a.detailMissing && !b.detailMissing) {
        if (unitsOf(a, b)) more.units = unitsOf(a, b);
        if (consentsOf(a, b)) more.consent = consentsOf(a, b);
        if (titlesOf(a, b)) more.named = titlesOf(a, b);
      }
    } else if (!listing) continue;
    else {
      // A new listing of a course that was already there (STAT 374 added to AFM 323).
      const of = xB.get(code).filter((x) => A.has(x) && !taken.has(x));
      if (of.length) more.of = of;
    }
    if (taken.has(code)) more.before = { title: A.get(code).title, to: to.get(code)?.codes ?? [], ...(to.has(code) && { how: to.get(code).how }) };
    put(code, B.get(code), 'new', more);
  }
  for (const [code, b] of B) {
    const a = A.get(code);
    if (!a || taken.has(code)) continue;
    const more = {};
    if (titlesOf(a, b)) more.named = titlesOf(a, b);
    // A record whose details didn't load on this build has a title and nothing else to compare.
    if (a.detailMissing || b.detailMissing) {
      if (more.named) put(code, b, 'same', more);
      continue;
    }
    if (unitsOf(a, b)) more.units = unitsOf(a, b);
    if (consentsOf(a, b)) more.consent = consentsOf(a, b);
    // Cross-listings, a renumbered partner read as the same partner. Without a full list on both sides (an Open
    // Data year against a calendar), a partner missing from the other list isn't one that left.
    const before = sortCodes(xA.get(code).map(map));
    const after = xB.get(code);
    const gained = after.filter((x) => !before.includes(x) && (listing || A.has(x)) && !A.get(x)?.detailMissing);
    const lost = before.filter((x) => !after.includes(x) && (listing || B.has(x)) && !B.get(x)?.detailMissing);
    if (gained.length) more.gained = gained;
    if (lost.length) more.lost = lost;
    if (reqs) {
      const ra = reqSigs(a, kp, map);
      const rb = reqSigs(b, kn);
      const parts = PARTS.filter((p) => ra[p] !== rb[p]);
      if (parts.length) more.reqs = parts;
    }
    if (Object.keys(more).length) put(code, b, 'same', more);
  }

  // Two years of one calendar differ in a few courses in a hundred. A kind of change on far more than that is the
  // two years' data not lining up (a calendar read another way, a load that half failed), not the calendar: that
  // kind is left out, and said so (skipped), rather than printed as news.
  const both = [...B.keys()].filter((c) => A.has(c)).length;
  const count = (test) => [...items.values()].filter(test).length;
  const skipped = [];
  const drop = (kind, n, most, strip) => {
    if (n <= most) return;
    skipped.push({ kind, n });
    for (const [code, e] of [...items]) {
      strip(e);
      if (e.state === 'same' && !e.units && !e.gained && !e.lost && !e.named && !e.reqs && !e.consent) items.delete(code);
    }
  };
  drop('units', count((e) => e.units), Math.max(25, both * 0.02), (e) => delete e.units);
  drop('listings', count((e) => e.state === 'same' && (e.gained || e.lost)), Math.max(60, both * 0.06), (e) => (delete e.gained, delete e.lost));
  drop('consent', count((e) => e.consent), Math.max(60, both * 0.03), (e) => delete e.consent);
  drop('titles', count((e) => e.named), Math.max(150, both * 0.12), (e) => delete e.named);
  drop('requisites', count((e) => e.reqs), Math.max(300, both * 0.35), (e) => delete e.reqs);
  // Courses new and gone: then only a code that changed (the course ID says so) is news.
  const goneN = count((e) => e.state === 'gone' && e.how !== 'renumbered');
  const newN = count((e) => e.state === 'new' && !e.was);
  if (goneN > Math.max(200, A.size * 0.25) || newN > Math.max(300, B.size * 0.25)) {
    skipped.push({ kind: 'courses', n: goneN + newN });
    for (const [code, e] of [...items]) if ((e.state === 'gone' && e.how !== 'renumbered') || (e.state === 'new' && !e.was)) items.delete(code);
  }

  const all = [...items.values()];
  // new: courses that weren't there (a new listing of one that was counts under listings); renumbered: codes that
  // changed; gone: courses that left, every listing of them; listings: a cross-listing added or dropped.
  const stats = {
    new: all.filter((x) => x.state === 'new' && !x.was && !x.of).length,
    renumbered: all.filter((x) => (x.state === 'gone' ? x.how : x.before?.how) === 'renumbered').length,
    gone: all.filter((x) => (x.state === 'gone' && !x.how) || (x.before && !x.before.how)).length,
    units: all.filter((x) => x.units).length,
    listings: all.filter((x) => x.gained || x.lost || x.of || x.how === 'listing').length,
    named: all.filter((x) => x.named).length,
    consent: all.filter((x) => x.consent).length,
    reqs: all.filter((x) => x.reqs).length,
    courses: all.length,
  };
  return { from: prev, to: next, listing, reqs, items, renamed, stats, skipped };
}

const printed = (cat) => ([...cat.courses.values()].some((c) => c.unprinted) ? { ...cat, courses: new Map([...cat.courses].filter(([, c]) => !c.unprinted)) } : cat);
/**
 * Every calendar against the one before it, oldest first. Like with like where a year has both: 2019–20 is a
 * calendar against 2018–19, and Open Data's list of the same year (its `catalog`) against 2020–21's, so which
 * courses are new or gone shows on both sides of it. from, to: the two years; like: what was compared for each.
 */
export const diffAll = (catalogs) =>
  catalogs.slice(1).map((to, i) => {
    const from = catalogs[i];
    const like = [kindOf(to) === 'opendata' && from.catalog ? from.catalog : printed(from), kindOf(from) === 'opendata' && to.catalog ? to.catalog : printed(to)];
    return { ...diffCatalogs(...like, { had: (c) => from.courses.has(c), has: (c) => to.courses.has(c) }), from, to, like };
  });

// ---------------- in words ----------------

const units = (u) => Number(u).toFixed(2);
const CONSENT_WORD = { D: 'department', I: 'instructor' };
const REQ_WORD = { pre: 'prerequisites', co: 'corequisites', anti: 'antirequisites' };
const and = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/**
 * An entry as short phrases, the ones that matter most first: ["0.50 units (was 1.00)", "no longer also GEOG 416",
 * "prerequisites changed"]. fmt: how a code is written (linked on a page, plain in a title attribute).
 */
export function phrases(e, fmt = (c) => c) {
  const out = [];
  if (e.state === 'gone') {
    if (e.how === 'renumbered') out.push(`now ${and(e.to.map(fmt))}`);
    else if (e.how === 'listing') out.push(`this listing dropped; the course carries on as ${and(e.to.map(fmt))}`);
    else out.push('no longer in the calendar');
    return out;
  }
  if (e.state === 'new') out.push(e.was ? `was ${and(e.was.map(fmt))}` : e.of ? `a new listing of ${and(e.of.map(fmt))}` : 'new');
  if (e.before) out.push(`the ${fmt(e.code)} before it, “${e.before.title}”, ${!e.before.how ? 'left the calendar' : `${e.before.how === 'renumbered' ? 'is' : 'carries on as'} ${and(e.before.to.map(fmt))}${e.before.how === 'renumbered' ? ' now' : ''}`}`);
  if (e.units) out.push(`${units(e.units[1])} units (was ${units(e.units[0])})`);
  if (e.consent) out.push(e.consent[1] ? `now takes ${CONSENT_WORD[e.consent[1]]} consent${e.consent[0] ? ` (was ${CONSENT_WORD[e.consent[0]]})` : ''}` : `no longer takes ${CONSENT_WORD[e.consent[0]]} consent`);
  if (e.lost) out.push(`no longer also ${and(e.lost.map(fmt))}`);
  if (e.gained) out.push(`now also ${and(e.gained.map(fmt))}`);
  if (e.named) out.push(`renamed from “${e.named[0]}”`);
  if (e.reqs) out.push(`${and(e.reqs.map((p) => REQ_WORD[p]))} changed`);
  return out;
}

/**
 * A calendar's changes as data for anyone to use: /changes/2627.json. One entry per course that changed, in words a
 * program can read without knowing this file:
 *   change: 'new' | 'gone' | 'changed'
 *   was, listing_of                 new: the codes it had before; the course it's another listing of
 *   code_was                        new: the course that had this code the year before, when it was another one: {title, now, how}
 *   now, how, basis                 gone: the codes it carries on under; 'renumbered' or 'listing' (its other listing
 *                                   stays); and how uwloo knows it's the same course: 'course id' (the registrar's
 *                                   or the calendar's own ID), 'formerly' (the new course says "Formerly …") or
 *                                   'title' (same title, and the same number or subject: an inference)
 *   units: [before, after], consent: [before, after] ('department', 'instructor' or null), title_was, listings_gained, listings_lost, requisites_changed: ['pre', 'co', 'anti']
 */
export function exportChanges(d, { site = 'https://uwloo.ca', built = '' } = {}) {
  const A = d.from.courses;
  const B = d.to.courses;
  const basis = (old, now) => {
    const a = A.get(old);
    const b = B.get(now);
    if (!a || !b) return null;
    if ((a.cid && a.cid === b.cid) || (a.pid && a.pid === b.pid)) return 'course id';
    return formerCodes(b).includes(old) ? 'formerly' : 'title';
  };
  const side = (cat, i) => ({ calendar: cat.label, year: cat.yearCode ?? null, records: kindOf(d.like?.[i] ?? cat) });
  const courses = [...d.items.values()]
    .sort((x, y) => byCode(x.code, y.code))
    .map((e) => {
      const out = { code: e.code, subject: e.subject, title: e.title, change: e.state === 'same' ? 'changed' : e.state };
      if (e.was) out.was = e.was;
      if (e.of) out.listing_of = e.of;
      if (e.before) out.code_was = { title: e.before.title, now: e.before.to, ...(e.before.how && { how: e.before.how }) };
      if (e.state === 'gone') {
        out.now = e.to ?? [];
        if (e.how) out.how = e.how;
        const how = e.how === 'renumbered' ? uniq((e.to ?? []).map((n) => basis(e.code, n)).filter(Boolean)) : [];
        if (how.length) out.basis = how.includes('title') ? 'title' : how.includes('formerly') ? 'formerly' : 'course id';
      }
      if (e.units) out.units = e.units;
      if (e.consent) out.consent = e.consent.map((x) => CONSENT_WORD[x] ?? null);
      if (e.named) out.title_was = e.named[0];
      if (e.gained) out.listings_gained = e.gained;
      if (e.lost) out.listings_lost = e.lost;
      if (e.reqs) out.requisites_changed = e.reqs;
      out.page = `${site}/${e.code.toLowerCase()}/`;
      return out;
    });
  return {
    about: 'What changed between two University of Waterloo Undergraduate Calendars, worked out by uwloo.ca by comparing them. Unofficial: the calendar is the authority.',
    fields: `${site}/changes/#data-h`,
    page: `${site}/changes/${d.to.yearCode}/`,
    built,
    from: side(d.from, 0),
    to: side(d.to, 1),
    // Whether new and gone courses, and requisites, compare between these two calendars at all.
    compares: { new_and_gone: d.listing, requisites: d.reqs },
    left_out: d.skipped,
    counts: d.stats,
    courses,
  };
}

/** A calendar's changes for Pathways (data.json's `ch`): only what bears on a plan, as small as it goes.
 *  {CODE: {u: [a, b], l: [lost listings], g: [gained], t: [codes it carries on as], r: 1 (renumbered), w: [was]}} */
export function compactChanges(diff) {
  const out = {};
  for (const e of diff.items.values()) {
    const x = {};
    if (e.units) x.u = e.units;
    if (e.lost) x.l = e.lost;
    if (e.gained) x.g = e.gained;
    if (e.state === 'gone') {
      x.t = e.to ?? [];
      if (e.how === 'renumbered') x.r = 1;
    }
    if (e.was) x.w = e.was;
    if (Object.keys(x).length) out[e.code] = x;
  }
  return out;
}
