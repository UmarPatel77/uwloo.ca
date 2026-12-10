// uwloo.ca/pathways: courses taken at another university (an exchange term, a Letter of Permission).
//
// A cell keeps the Waterloo course it counts as (CS 488, or an unspecified credit like CS 4XX), and where it is
// taken in the cell's override: o.x = "<school>:<the course's code there>", e.g.
// "national-university-of-singapore:CS3241". The rules read the Waterloo course, so it counts toward your plans
// and as a prerequisite like any other; the grid knows it isn't taken here, so it doesn't ask whether it runs
// that term or whether you have its prerequisites (the other university decides that), and keeps it out of your
// averages (a transfer credit has no grade).
//
// What has stood for a Waterloo course before comes from /pathways/elsewhere.json (scripts/lib/elsewhere.mjs), one
// row per answer a course there got:
//   [school, key, code, title, [Waterloo codes], words, list, 'YYYY-MM', [programs]]
// list is the letter of the list that says it (LISTS below): Mathematics' and Engineering's exchange lists,
// First-Year Engineering's courses for clearing a failed course, Pharmacy's PharmD prerequisites (words names the
// prerequisite), a college transfer guide, or Athabasca's own decision on Waterloo's course (the other way round).
// And cpa: CPA Ontario's fifteen courses (data/elsewhere/cpa.json). Nothing here promises credit: a line is what
// someone was given once, or what one office accepts for one purpose, and every screen that shows one says which.

/** The lists, by their letter: a name, and for the ones that aren't an exchange approval, what a line of it means. */
export const LISTS = {
  m: { name: 'Mathematics', what: '' },
  e: { name: 'Engineering', what: '' },
  f: { name: 'First-Year Engineering', what: 'clears a failed course, on a Letter of Permission' },
  p: { name: 'Pharmacy', what: 'the same PharmD prerequisite' },
  c: { name: 'College guide', what: 'a college transfer guide' },
  a: { name: 'Athabasca', what: 'its own decision, the other way round' },
};

/** What kind of route a line is, in the words /exchange/ uses. */
export const KINDS = { abroad: 'Abroad', lop: 'Letter of Permission', laurier: 'At Laurier', uw: 'At Waterloo', exam: 'Supplemental exam', college: 'College transfer', prereq: 'PharmD prerequisite', theirs: 'Athabasca’s decision' };
/** A row's kind. Engineering's rows at a Canadian school were taken online during an exchange somewhere else: the
 *  case its Letter of Permission page gives. row: {by, school}. */
export const kindOf = (idx, row) =>
  row.by === 'm' ? 'abroad' : row.by === 'e' ? (idx?.schools.get(row.school)?.country === 'Canada' ? 'lop' : 'abroad') : row.by === 'f' ? 'lop' : row.by === 'p' ? 'prereq' : row.by === 'c' ? 'college' : 'theirs';

/**
 * Where a second try at a failed course goes: the first term after it with room. rows: [{k: 's' study | 'c' work
 * term | 'o' off, room, past}], one per term of the grid; from: the failed course's row. An online course, or one at
 * another university, usually goes on a work term (prefer 'c'); one in a classroom, in a study term (prefer 's').
 * Terms already behind you are a last resort. → the row's index, or -1 when no term has room.
 */
export function termFor(rows, from, { prefer = 'c' } = {}) {
  const open = rows.map((r, i) => ({ ...r, i })).filter((r) => r.i > from && r.room && (r.k === 's' || r.k === 'c'));
  for (const list of [open.filter((r) => !r.past), open]) {
    const hit = list.find((r) => r.k === prefer) ?? list[0];
    if (hit) return hit.i;
  }
  return -1;
}

/** A tag: a school's slug, a colon, the course's code there. */
export const TAG = /^[a-z0-9-]{1,80}:[A-Z0-9.-]{1,24}$/;

const plain = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
/** A school's slug from its name, as the site's own pages spell it: "Athabasca University" → "athabasca-university". */
export const slugOf = (name) =>
  plain(name)
    .replace(/\([^)]*\)/g, ' ')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
/** A course's code there, as a tag keeps it: "ACCT 352" → "ACCT352". */
export const keyOf = (text) =>
  plain(text)
    .toUpperCase()
    .replace(/[^A-Z0-9.-]/g, '')
    .replace(/^[.-]+/, '')
    .slice(0, 24);
/** The tag for a school and a course there, or '' when either is missing. */
export function tagFor(school, code) {
  const t = `${TAG.test(`${school}:X`) ? school : slugOf(school)}:${keyOf(code)}`;
  return TAG.test(t) ? t : '';
}
export const parseTag = (x) => (typeof x === 'string' && TAG.test(x) ? { school: x.slice(0, x.indexOf(':')), key: x.slice(x.indexOf(':') + 1) } : null);

const SMALL = new Set(['of', 'the', 'and', 'de', 'di', 'du', 'la', 'for', 'in', 'at']);
/** A school's name from its slug, when the lists don't have it: "athabasca-university" → "Athabasca University". */
export const nameOf = (slug) =>
  String(slug ?? '')
    .split('-')
    .filter(Boolean)
    .map((w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
/** A short name for a cell: "National University of Singapore (NUS)" → "NUS", "Lund University" → "Lund",
 *  "University of Leeds" → "Leeds". */
export function shortOf(name) {
  const n = String(name ?? '');
  const ac = /\(([^)]{2,12})\)\s*$/.exec(n)?.[1];
  if (ac) return ac;
  const bare = n
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/^The\s+/i, '')
    .trim();
  const cut = bare.replace(/^(?:University|Universit[éàa]t?|Universidad|Universit[àa]) (?:of|de|di|degli Studi di)\s+/i, '').replace(/\s+(?:University|Universitet|Universit[éà]|College)$/i, '');
  return (cut || bare).length <= 16 ? cut || bare : `${(cut || bare).slice(0, 15).trim()}…`;
}

/** Where a row goes in a course's list: what Waterloo approves for it outright first (a Letter of Permission course
 *  for a failed one), exchange approvals next, then a prerequisite or a college guide, then Athabasca's own view; a
 *  prerequisite that many Waterloo courses meet alike (Pharmacy's Calculus 1) last. Dates order the rest. */
export const rankOf = (row) => (row.by === 'p' && row.as.length > 2 ? 4 : ({ f: 0, m: 1, e: 1, p: 2, c: 2, a: 3 }[row.by] ?? 5));

/** "2026-05" → "May 2026". */
export const monthOf = (when) => {
  const m = /^(\d{4})-(\d\d)/.exec(String(when ?? ''));
  return m ? `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(m[2]) - 1]} ${m[1]}` : '';
};

/**
 * /pathways/elsewhere.json → what the page looks things up in:
 *   schools: Map slug → {slug, name, country, short, rows}   byCode: Map Waterloo code → rows
 *   byTag: Map tag → rows   cpa   read: {math, eng}
 * A row: {school, key, code, title, as: [Waterloo codes], words, by: a letter of LISTS, when, progs}.
 */
export function indexOf(data) {
  const schools = new Map();
  for (const [slug, [name, country]] of Object.entries(data?.schools ?? {})) schools.set(slug, { slug, name, country: country || '', short: shortOf(name), rows: [] });
  const byCode = new Map();
  const byTag = new Map();
  const push = (m, k, v) => (m.has(k) ? m.get(k).push(v) : m.set(k, [v]));
  for (const r of data?.rows ?? []) {
    if (!Array.isArray(r) || !schools.has(r[0])) continue;
    const row = { school: r[0], key: String(r[1] ?? ''), code: String(r[2] ?? ''), title: String(r[3] ?? ''), as: Array.isArray(r[4]) ? r[4] : [], words: String(r[5] ?? ''), by: LISTS[r[6]] ? r[6] : 'm', when: String(r[7] ?? ''), progs: Array.isArray(r[8]) ? r[8] : [] };
    schools.get(row.school).rows.push(row);
    for (const c of row.as) push(byCode, c, row);
    push(byTag, `${row.school}:${row.key}`, row);
  }
  // What clears a failed course at Waterloo itself (First-Year Engineering's table): the course → the courses, or
  // pairs of them, accepted in its place.
  const clears = new Map();
  for (const [code, list] of Object.entries(data?.clears ?? {})) {
    if (!Array.isArray(list)) continue;
    const options = list.filter(Array.isArray).map(([codes, both, online, note]) => ({ codes: Array.isArray(codes) ? codes.map(String) : [], both: Boolean(both), online: Boolean(online), note: String(note ?? '') }));
    clears.set(code, options.filter((o) => o.codes.length));
  }
  return { schools, byCode, byTag, clears, cpa: data?.cpa ?? null, read: data?.read ?? {} };
}

/** A tag in words: {school (slug), name, short, key, code, title, rows (what the lists say of it), listed}. */
export function describe(idx, tag) {
  const t = parseTag(tag);
  if (!t) return null;
  const s = idx?.schools.get(t.school);
  const rows = idx?.byTag.get(tag) ?? [];
  const name = s?.name ?? nameOf(t.school);
  return { school: t.school, name, short: s?.short ?? shortOf(name), key: t.key, code: rows[0]?.code || t.key, title: rows[0]?.title ?? '', rows, listed: Boolean(s) };
}

const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });

/**
 * One school's courses for the finder, a host course once with every answer it got:
 *   → [{key, code, title, options: [{as, ph, words, by, bys, when, progs, fills, have, others}], fills, have}]
 * as: the Waterloo course to put in the grid ('' when the lists give only words: an Engineering elective);
 * bys: every list that says so (by: the latest); fills: how many still-open requirements it would count toward
 * (needed: Map code → [...]); have: already in the grid. A line that stands for many Waterloo courses at once
 * (Pharmacy's Calculus 1: any of eight) offers the ones your plans still need or your grid has, or failing those
 * the first, and says how many others there are. The ones that fill something come first, then the rest by code.
 *   q: words to find in the codes and titles; by: a list's letter, or '' for all; isPlaceholder(code)
 */
/** Text as the search reads it: lower case, accents dropped, punctuation as spaces. */
const plainText = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * What someone typed, as words to find: every word has to be there. A subject and a number typed apart ("afm 101",
 * "MATH 117") are one code, found with or without the space.
 */
export function queryOf(q) {
  const raw = plainText(q).split(' ').filter(Boolean);
  const words = [];
  for (let i = 0; i < raw.length; i++) {
    if (/^[a-z]{2,8}$/.test(raw[i]) && /^\d{2,4}[a-z]{0,2}$/.test(raw[i + 1] ?? '')) words.push(raw[i] + raw[++i]);
    else words.push(raw[i]);
  }
  return words;
}
/** Whether every word of a query (queryOf) is in a text: as written, or with its spaces closed up ("AFM 101" for
 *  "afm101", "CS3241" for "cs 3241"). */
export function found(words, text) {
  const hay = plainText(text);
  const tight = hay.replace(/ /g, '');
  return words.every((w) => hay.includes(w) || tight.includes(w));
}
/** Lists the search knows by name, for a query: "CPA" (or "chartered professional accountant") is CPA Ontario's. */
export const topicsOf = (q) => (/\bcpa\b|chartered professional accountan/i.test(String(q ?? '')) ? ['cpa'] : []);

/**
 * One school's courses for the finder, the ones that would fill something first.
 *   q: what was typed (codes there or here, titles there or here, what a line says); about: more text every one of
 *   its courses is found by (the school's name, when every school is searched); titleOf: a Waterloo course's title
 */
export function finderRows(idx, slug, { q = '', by = '', needed = new Map(), have = new Set(), isPlaceholder = () => false, titleOf = () => '', about = '' } = {}) {
  const s = idx?.schools.get(slug);
  if (!s) return [];
  const words = queryOf(q);
  const byKey = new Map();
  for (const row of s.rows) {
    if (by && row.by !== by) continue;
    if (!byKey.has(row.key)) byKey.set(row.key, { key: row.key, code: row.code, title: row.title, options: [], fills: 0, have: false });
    const item = byKey.get(row.key);
    const add = (as, others = 0) => {
      // (The same answer from two lists, or twice in one, is shown once: the latest, with every list that says it.)
      const was = item.options.find((o) => o.as === as && (as || o.words === row.words));
      if (was) {
        if (row.when > was.when) Object.assign(was, { when: row.when, by: row.by });
        if (!was.bys.includes(row.by)) was.bys.push(row.by);
        if (!was.words) was.words = row.words;
        for (const p of row.progs) if (!was.progs.includes(p)) was.progs.push(p);
        return;
      }
      const ph = Boolean(as) && isPlaceholder(as);
      // (One CS 4XX in the grid doesn't make the next one a repeat: an unspecified credit can come more than once.)
      item.options.push({ as, ph, words: row.words, by: row.by, bys: [row.by], when: row.when, progs: [...row.progs], fills: as ? (needed.get(as)?.length ?? 0) : 0, have: Boolean(as) && !ph && have.has(as), others });
    };
    if (!row.as.length) add('');
    else if (row.as.length <= 3) for (const as of row.as) add(as);
    else {
      const mine = row.as.filter((c) => needed.has(c) || have.has(c)).slice(0, 3);
      const list = mine.length ? mine : row.as.slice(0, 1);
      for (const as of list) add(as, row.as.length - list.length);
    }
  }
  const list = [...byKey.values()].filter((item) => {
    if (!words.length) return true;
    return found(words, `${item.code} ${item.title} ${about} ${item.options.map((o) => `${o.as} ${titleOf(o.as) ?? ''} ${o.words} ${o.bys.map((k) => LISTS[k]?.name ?? '').join(' ')}`).join(' ')}`);
  });
  for (const item of list) {
    item.options.sort((a, b) => b.fills - a.fills || natural(a.as || '~', b.as || '~'));
    item.fills = Math.max(0, ...item.options.map((o) => (o.have ? 0 : o.fills)));
    item.have = item.options.some((o) => o.have);
  }
  return list.sort((a, b) => b.fills - a.fills || natural(a.code || '~', b.code || '~') || natural(a.title, b.title));
}

/**
 * The same search over every school at once, for a finder with no school picked: [{school, items}] for the schools
 * with a match, those with something that fills first, then by name. A school's own name or country finds all of
 * its courses ("leeds", "singapore calculus").
 */
export function finderAll(idx, opts = {}) {
  if (!queryOf(opts.q).length) return [];
  const out = [];
  for (const s of idx?.schools.values() ?? []) {
    if (!s.rows.length) continue;
    const items = finderRows(idx, s.slug, { ...opts, about: `${s.name} ${s.short ?? ''} ${s.country}` });
    if (items.length) out.push({ school: s, items, fills: items.filter((x) => x.fills > 0).length });
  }
  return out.sort((a, b) => b.fills - a.fills || a.school.name.localeCompare(b.school.name, 'en'));
}

/** Countries with their schools, for the finder's list: [[country, [school…]]], schools by name. */
export function byCountry(idx) {
  const m = new Map();
  for (const s of idx?.schools.values() ?? []) {
    if (!s.rows.length) continue;
    const k = s.country || 'Elsewhere';
    m.set(k, [...(m.get(k) ?? []), s]);
  }
  return [...m].sort((a, b) => (a[0] === 'Elsewhere') - (b[0] === 'Elsewhere') || a[0].localeCompare(b[0], 'en')).map(([c, list]) => [c, list.sort((a, b) => a.name.localeCompare(b.name, 'en'))]);
}

/**
 * CPA Ontario's fifteen courses against a grid.
 *   cpa: data/elsewhere/cpa.json; planned: the Waterloo codes in the grid; tags: its cells' tags;
 *   ticked: the plan's ticks ("cpa:ACCT352": taking that Athabasca course, outside the Waterloo degree)
 * → {seven: [{k, n, uw, here (those in the grid), au: [{c, t, p, listed, key, on, how}], away, done}], got,
 *    business: {n, have: [codes], subjects}, done}
 * A named course is met by a Waterloo course in its area (by title: see /cpa/), or by Athabasca's course(s) for it.
 * The eight others are counted by subject (Waterloo's business-named ones), past the ones the seven use.
 */
export function cpaStatus(cpa, { planned = [], tags = [], ticked = new Set() } = {}) {
  if (!cpa) return null;
  const have = new Set(planned);
  const mine = new Set([...tags].map(parseTag).filter((t) => t?.school === cpa.school.slug).map((t) => t.key));
  const seven = cpa.courses.map((c) => {
    const here = c.uw.filter((x) => have.has(x));
    const au = c.au.map((x) => {
      const key = keyOf(x.c);
      const how = mine.has(key) ? 'grid' : ticked.has(`cpa:${key}`) ? 'tick' : '';
      return { ...x, key, on: Boolean(how), how };
    });
    const away = au.length > 0 && (c.both ? au.every((x) => x.on) : au.some((x) => x.on));
    return { ...c, here, au, away, done: here.length > 0 || away };
  });
  const used = new Set(seven.map((c) => c.here[0]).filter(Boolean));
  const subjects = new Set(cpa.business.subjects);
  const business = [...have].filter((code) => subjects.has(/^[A-Z]+/.exec(code)?.[0] ?? '') && !used.has(code) && !/^[A-Z]+\dXX$/.test(code)).sort(natural);
  const got = seven.filter((c) => c.done).length;
  return { seven, got, business: { n: cpa.business.n, have: business, subjects: cpa.business.subjects }, done: got === seven.length && business.length >= cpa.business.n };
}
