// The rules behind a term's filters (/2627w/): which courses match, in what order, and the filters as an address
// (/2627w/?easy&online&as=eng-c). No DOM here: site/terms/app.js draws, scripts/test.mjs tests.
//
// A course's row, as the page carries it (scripts/lib/termpages.mjs writes it, in the list's order):
//   [flags, easy, liked, useful, ratings, units × 100, lists, seats left, sections]
//   easy, liked, useful: UW Flow's percentages, or -1; lists: a bit for each list it's on (breadth and the rest);
//   sections: [[open, kind, days, start, end, …]], the main ones, alike ones once. kind: 0 meets, 1 online, 2 no set
//   time, 3 online at a set time.
export const FLAG = { ask: 1, noPre: 2, plans: 4, only: 8, rare: 16 };
export const EVENING = 17 * 60;
/** Ratings from fewer people than this don't make a course "easy": one person's 5 out of 5 isn't a pattern. */
export const ENOUGH = 10;
export const LINE = { easy: 70, liked: 75, useful: 75 };

export const EMPTY = { q: '', l: [], easy: 0, liked: 0, useful: 0, online: 0, open: 0, nopre: 0, noask: 0, as: [], off: 0, from: 0, to: 0, eve: 0, u: [], f: [], only: 0, rare: 0, ready: 0, counts: 0, fits: 0, fresh: 0, need: [], p: [], y: 0, sort: '' };
const SWITCHES = ['easy', 'liked', 'useful', 'online', 'open', 'nopre', 'noask', 'eve', 'only', 'rare', 'ready', 'counts', 'fits', 'fresh'];
const DAYS = ['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su'];
export const SORTS = ['easy', 'liked', 'useful', 'seats', 'early'];

/** Whether anything narrows or orders the list. (Which program someone is in, p and y, doesn't by itself.) */
export const active = (s) => Object.keys(EMPTY).some((k) => k !== 'p' && k !== 'y' && (Array.isArray(s[k]) ? s[k].length : s[k]));

// ---------------- matching ----------------

/** Whether one section suits the days and times asked for. Online suits any; one with no set time can't be promised. */
function timely(sec, s) {
  if (!s.off && !s.from && !s.to && !s.eve) return true;
  if (sec[1] === 1) return true;
  if (sec[1] === 2) return false;
  for (let i = 2; i < sec.length; i += 3) {
    if (s.off & sec[i]) return false;
    if (s.from && sec[i + 1] < s.from) return false;
    if (s.to && sec[i + 2] > s.to) return false;
    if (s.eve && sec[i + 1] < EVENING) return false;
  }
  return true;
}
/** One section that is all of what's asked at once: open, online, at those times. */
const suits = (secs, s) => secs.some((x) => (!s.open || x[0]) && (!s.online || x[1] === 1 || x[1] === 3) && timely(x, s));

/** Letters then a number ("cs 2", "math13") is the start of a code, and only a code; words match from their start. */
export function finder(q) {
  const raw = String(q ?? '').trim().toLowerCase();
  if (!raw) return null;
  const words = raw.replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
  const compact = raw.replace(/\s+/g, '');
  const codeOnly = /^[a-z]+\s*\d+[a-z]*$/.test(raw);
  return (r) => r.code.startsWith(compact) || (!codeOnly && words.length > 0 && words.every((w) => r.text.includes(` ${w}`)));
}

/**
 * Whether a course matches. r: {code: 'cs135', text: ' cs 135 designing …', l: '1', f: 'mat', d: its row}; mine:
 * {ready, counts, fits, taken: Set of codes} once they're worked out (site/terms/yours.js); asBits: the lists asked for;
 * needs: the codes that would meet the program's requirements asked for (site/terms/program.js), once those are read.
 */
export function matches(r, s, { find = null, asBits = 0, mine = null, needs = null } = {}) {
  const d = r.d;
  if (find && !find(r)) return false;
  if (s.l.length && !s.l.includes(r.l)) return false;
  if (s.f.length && !s.f.includes(r.f)) return false;
  if (s.u.length && !s.u.includes(d[5])) return false;
  for (const [k, i] of [['easy', 1], ['liked', 2], ['useful', 3]]) if (s[k] && !(d[4] >= ENOUGH && d[i] >= LINE[k])) return false;
  if (s.nopre && !(d[0] & FLAG.noPre)) return false;
  if (s.noask && d[0] & FLAG.ask) return false;
  if (s.only && !(d[0] & FLAG.only)) return false;
  if (s.rare && !(d[0] & FLAG.rare)) return false;
  if (asBits && !both(d[6], asBits)) return false;
  if (s.need.length && needs && !needs.has(r.key)) return false;
  if ((s.open || s.online || s.off || s.from || s.to || s.eve) && !suits(d[8], s)) return false;
  for (const k of ['ready', 'counts', 'fits']) if (s[k] && mine && !mine[k]?.has(r.key)) return false;
  if (s.fresh && mine?.taken?.has(r.key)) return false;
  return true;
}
/** Whether two bit sets (which can pass 31 bits, where & stops) share one. */
export function both(a, b) {
  const H = 2 ** 30;
  return ((a % H) & (b % H)) !== 0 || (Math.floor(a / H) & Math.floor(b / H)) !== 0;
}

// ---------------- order ----------------

/** A percentage weighed by how many people it's from: a few ratings pull toward the middle. -1 for none. */
export const weighed = (pct, n) => (pct < 0 || !n ? -1 : (pct * n + 60 * 12) / (n + 12));
const earliest = (secs) => Math.min(...secs.filter((x) => x[1] === 0).map((x) => Math.min(...x.filter((_, i) => i > 2 && i % 3 === 0))), 9999);
/** Courses in the order asked for; ties, and no order, by code. */
export function ordered(list, sort) {
  const key = {
    easy: (r) => -weighed(r.d[1], r.d[4]),
    liked: (r) => -weighed(r.d[2], r.d[4]),
    useful: (r) => -weighed(r.d[3], r.d[4]),
    seats: (r) => -r.d[7],
    early: (r) => earliest(r.d[8]),
  }[sort];
  return key ? list.map((r) => [key(r), r]).sort((a, b) => a[0] - b[0] || a[1].at - b[1].at).map((x) => x[1]) : list;
}

// ---------------- as an address ----------------

const clock = (m) => `${Math.floor(m / 60)}${String(m % 60).padStart(2, '0')}`;
const unclock = (v) => {
  const m = /^(\d{1,2})(\d{2})$/.exec(v ?? '');
  const n = m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  return n > 0 && n < 1440 ? n : 0;
};
/** The filters as "?easy&online&l=1,2&as=eng-c&off=MF&from=1000&sort=easy", or '' for none. */
export function toQuery(s) {
  const out = [];
  if (s.q) out.push(`q=${encodeURIComponent(s.q).replace(/%20/g, '+')}`);
  for (const k of SWITCHES) if (s[k]) out.push(k);
  if (s.l.length) out.push(`l=${s.l.join(',')}`);
  if (s.as.length) out.push(`as=${s.as.join(',')}`);
  // (A requirement only means something with the program and the calendar it's from.)
  if (s.need.length && s.p.length) out.push(`p=${s.p.join(',')}`, ...(s.y ? [`y=${s.y}`] : []), `need=${s.need.join(',')}`);
  if (s.off) out.push(`off=${DAYS.filter((_, i) => s.off & (1 << i)).join('')}`);
  if (s.from) out.push(`from=${clock(s.from)}`);
  if (s.to) out.push(`to=${clock(s.to)}`);
  if (s.u.length) out.push(`u=${s.u.map((x) => x / 100).join(',')}`);
  if (s.f.length) out.push(`f=${s.f.join(',')}`);
  if (s.sort) out.push(`sort=${s.sort}`);
  return out.length ? `?${out.join('&')}` : '';
}
/** The filters an address asks for; anything it can't read is left out. lists: the ids of the lists there are. */
export function fromQuery(search, lists = []) {
  const p = new URLSearchParams(search);
  const many = (k, ok) => [...new Set((p.get(k) ?? '').split(',').filter(ok))];
  const s = { ...EMPTY, q: (p.get('q') ?? '').slice(0, 80) };
  for (const k of SWITCHES) if (p.has(k) && p.get(k) !== '0') s[k] = 1;
  s.l = many('l', (x) => /^[1-5]$/.test(x));
  s.as = many('as', (x) => lists.includes(x));
  s.p = many('p', (x) => /^[a-z0-9][a-z0-9-]{0,99}$/.test(x)).slice(0, 4);
  s.y = /^20\d\d$/.test(p.get('y') ?? '') ? Number(p.get('y')) : 0;
  s.need = s.p.length ? many('need', (x) => x === 'named' || /^\d+\.s\d+[a-z0-9.]*$/.test(x)) : [];
  s.f = many('f', (x) => /^[a-z]{3,5}$/.test(x));
  s.u = many('u', (x) => /^\d(?:\.\d+)?$/.test(x)).map((x) => Math.round(Number(x) * 100));
  s.off = (p.get('off')?.match(/Th|Sa|Su|[MTWF]/g) ?? []).reduce((m, d) => m | (1 << DAYS.indexOf(d)), 0);
  s.from = unclock(p.get('from'));
  s.to = unclock(p.get('to'));
  s.sort = SORTS.includes(p.get('sort')) ? p.get('sort') : '';
  return s;
}
/**
 * Of the filters an address asks for, the ones this page has: a term's links to the others carry its filters, and the
 * next may have no ratings yet, or no seats left to count. has(k, v): whether the page has that chip (k 'sort': that order).
 */
export function kept(s, has) {
  const out = { ...s };
  for (const k of [...SWITCHES, 'off', 'from', 'to']) if (s[k] && !has(k)) out[k] = 0;
  for (const k of ['l', 'as', 'u', 'f']) out[k] = s[k].filter((v) => has(k, String(v)));
  if (s.sort && !has('sort', s.sort)) out.sort = '';
  return out;
}
