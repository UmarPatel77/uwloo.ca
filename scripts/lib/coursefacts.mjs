// What people choosing a course want to know about it at a glance, for a term's list of courses (/2627w/): what it can
// count as (breadth, depth and the other lists a degree draws from), what it needs first, when it meets, how it's
// rated, and how often it runs. scripts/lib/termpages.mjs shows them; site/terms/ filters by them.
//
// What it can count as comes from the calendars' own rules, read by the same code Pathways checks plans with, and is
// said for the students it holds for: Computer Science's breadth and depth are one thing for someone who started in
// Fall 2025 or before, and another from Fall 2026.
import { cseListsFromSections } from './breadth.mjs';
import { deliveryOf } from './online.mjs';
import { compact } from './pathways.mjs';
import { fmtCode } from './requisites.mjs';
import { parseTerm, shiftTerm, termName } from './terms.mjs';

const subjectOf = (c) => /^[A-Z]+/.exec(c)?.[0] ?? '';
const numberOf = (c) => Number(/\d+/.exec(c)?.[0] ?? 0);

// ---------------- breadth, depth, and the other lists ----------------

const sectionsOf = (list, out = []) => {
  for (const s of list ?? []) {
    out.push(s);
    sectionsOf(s.l, out);
  }
  return out;
};
const nodesOf = (list, out = []) => {
  for (const n of list ?? []) {
    out.push(n);
    nodesOf(n.i, out);
  }
  return out;
};
/** Every course named in a program's sections whose heading (or one above it) matches. */
function namedUnder(program, heading) {
  const out = new Set();
  const walk = (list, on) => {
    for (const s of list ?? []) {
      const here = on || heading.test(s.h ?? '');
      if (here) for (const n of nodesOf(s.r)) for (const c of n.r && n.r !== 'not' ? (n.c ?? []) : []) out.add(c);
      walk(s.l, here);
    }
  };
  walk(program?.req, false);
  return out;
}

/**
 * The lists a course can count toward, by who they're for: [{id, name, who, items: [{id, label, about, set}]}], each
 * set the calendar's courses in it. Groups with nothing in them (a build without what they need) are left out.
 *   now: this calendar's plans (pathways data: compact), before: the one CS students who started by Fall 2025 follow;
 *   courses: pathways' courses; sf: subject → faculty; E: site/pathways/engine.js
 */
export function categories({ now = [], before = [], courses = {}, sf = {}, E }) {
  const equiv = E.equivOf(courses);
  const plan = (list, slug) => list.find((p) => p.s === slug);
  const rules = (p) => (p ? E.pools(p, new Map(), { courses, equiv, faculty: sf }) : []);
  // (A course under two codes counts wherever either does: "PACS 203 / HIST 232 may receive credit for either".)
  const twins = (c) => [c, ...(courses[c]?.[6] ?? [])];
  const pick = (list, re) => new Set(list.filter((x) => re.test(x.label ?? '')).flatMap((x) => x.codes.flatMap(twins)));
  const all = Object.keys(courses).filter((c) => !courses[c][7]);
  const item = (id, label, set, about = '') => ({ id, label, about, set });

  const ba = rules(plan(now, 'degree-reqs-ba-arts')).filter((x) => /Breadth/i.test(x.where ?? ''));
  const arts = [
    ['fine', 'Fine, Performing, Communication', /^Fine, Performing/, '0.5 unit'],
    ['hum', 'Humanities', /^Humanities/, '1.0 unit'],
    ['lang', 'Languages and Cultures', /^Languages/, '1.0 unit'],
    ['soc', 'Social Sciences', /^Social Sciences/, '2.0 units'],
    ['trans', 'Transdisciplinary', /^Transdisciplinary/, '0.5 unit'],
  ].map(([id, label, re, about]) => item(`arts-${id}`, label, pick(ba, re), about));

  const old = rules(plan(before, 'h-computer-science-bcs'));
  const nonMath = (c) => !E.MATH_SUBJECTS.has(subjectOf(c)) && !['MTHEL', 'SE', 'PD', 'COOP', 'WKRPT', 'STAT'].includes(subjectOf(c));
  const csOld = [
    item('cs-hum', 'Humanities', pick(old, /^Humanities/), '1.0 unit'),
    item('cs-soc', 'Social Sciences', pick(old, /^Social Sciences/), '1.0 unit'),
    item('cs-pure', 'Pure Sciences', pick(old, /^Pure Sciences/), '0.5 unit'),
    item('cs-sci', 'Pure and Applied Sciences', pick(old, /^Pure and Applied/), '0.5 unit'),
  ];
  // Depth is about three courses together; the one that finishes it is at the 300-level or up.
  if (csOld.some((x) => x.set.size)) csOld.push(item('cs-depth', 'Depth: 300-level and up', new Set(all.filter((c) => nonMath(c) && numberOf(c) >= 300 && numberOf(c) < 500)), '1.5 units in one subject, one course of it at 300 or up; or a chain of three, each needing the last'));
  // From Fall 2026 it's by faculty ("chosen from the Faculty of Arts, or from … BET, BUS, COMM, STV").
  const fresh = nodesOf(sectionsOf(plan(now, 'h-computer-science-bcs')?.req).flatMap((s) => s.r ?? [])).filter((n) => n.fac && n.u === 1);
  const byFaculty = (f) => {
    const n = fresh.find((x) => x.fac.includes(f));
    return new Set(n ? all.filter((c) => !WORK.test(c) && (n.subj?.includes(subjectOf(c)) || n.fac.includes(sf[subjectOf(c)]))) : []);
  };
  const csNew = Object.keys(sf).length ? [item('cs27-arts', 'Arts, BET, BUS, COMM, STV', byFaculty('art'), '1.0 unit'), item('cs27-sci', 'Environment, Health, Science', byFaculty('env'), '1.0 unit')] : [];

  const basc = plan(now, 'degree-reqs-basc');
  const ucr = new Set([...namedUnder(plan(now, 'degree-reqs-bcs'), /Communication Requirement/i), ...namedUnder(plan(now, 'h-software-engineering'), /Communication Requirement/i)]);
  const lists = basc ? cseListsFromSections(basc.req) : null;
  const on = (L) => {
    const cs = new Set(L.cs);
    const no = new Set(L.no);
    const subj = new Set(L.subj);
    return new Set(all.filter((c) => cs.has(c) || (subj.has(subjectOf(c)) && !no.has(c) && (courses[c][1] ?? 0.5) >= 0.5 && !(L.nrg ?? []).some(([s, lo, hi]) => s === subjectOf(c) && numberOf(c) >= lo && numberOf(c) <= hi))));
  };
  const eng = lists
    ? [
        ['A', 'List A: Impact'],
        ['B', 'List B: Engineering Economics'],
        ['C', 'List C: Humanities and Social Sciences'],
        ['D', 'List D: Other'],
      ].map(([k, label]) => item(`eng-${k.toLowerCase()}`, label, lists[k] ? on(lists[k]) : new Set()))
    : [];
  const science = new Set(now.filter((p) => p.t === 'Major' && /Engineering/i.test(`${p.n} ${p.f}`)).flatMap((p) => [...namedUnder(p, /Natural Science List/i)]));
  eng.push(item('eng-sci', 'Natural Science', science, 'on at least one Engineering plan’s list; yours has its own'));

  const bcs = plan(now, 'degree-reqs-bmath') ?? plan(now, 'degree-reqs-bcs');
  const one = namedUnder(bcs, /^List 1$/i);
  const two = namedUnder(bcs, /^List 2$/i);
  const math = [
    item('math-non', 'Not a math course', new Set(all.filter((c) => nonMath(c) && !WORK.test(c))), 'for non-math units'),
  ];
  // One course, or two, that everyone in a faculty takes.
  const comm = [
    ['arts', 'Arts', 'degree-reqs-ba-arts'],
    ['env', 'Environment', 'degree-reqs-bes'],
    ['hea', 'Health', 'degree-reqs-ba-health'],
    ['sci', 'Science', 'degree-reqs-bsc-science'],
  ].map(([id, label, slug]) => item(`comm-${id}`, label, new Set([...namedUnder(plan(now, slug), /^Undergraduate Communication Requirement$/)].flatMap(twins))));
  comm.push(item('math-c1', 'Math and CS, List 1', one), item('math-c2', 'Math and CS, List 2', two));
  const ph = rules(plan(now, 'h-public-health'));
  const health = [item('ph-soc', 'Social sciences', pick(ph, /subject codes: ANTH, ECON/), '1 course'), item('ph-hum', 'Humanities', pick(ph, /subject codes: CLAS, ENGL/), '1 course')];
  const ki = [item('ki', 'Breadth courses', namedUnder(plan(now, 'h-knowledge-integration'), /Breadth Courses List/i))];

  return [
    { id: 'arts', name: 'Arts breadth', who: 'Honours Arts, and Arts and Business', items: arts },
    { id: 'cs', name: 'Computer Science breadth and depth', who: 'started Fall 2025 or before', items: csOld },
    { id: 'cs27', name: 'Computer Science electives', who: 'started Fall 2026 or after', items: csNew },
    { id: 'eng', name: 'Engineering complementary studies', who: 'each plan says how many from which list', items: eng },
    { id: 'health', name: 'Public Health breadth', who: '', items: health },
    { id: 'comm', name: 'Communication requirement', who: 'by faculty; Engineering’s is in each plan', items: comm },
    { id: 'math', name: 'Mathematics and Computer Science', who: 'BMath and BCS', items: math },
    { id: 'ki', name: 'Knowledge Integration', who: '', items: ki },
  ]
    .map((g) => ({ ...g, items: g.items.filter((x) => x.set.size) }))
    .filter((g) => g.items.length);
}
const WORK = /^(PD|WKRPT|COOP)\d/;

/** Code → a number with a bit for each list it's on, and the lists in bit order. */
export function categoryBits(groups) {
  const items = groups.flatMap((g) => g.items);
  const bits = new Map();
  items.forEach((x, k) => {
    for (const c of x.set) bits.set(c, (bits.get(c) ?? 0) + 2 ** k);
  });
  return { items, bits };
}

// ---------------- what it needs first ----------------

const list = (xs, word) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${word} ${xs.at(-1)}`);
const cap = (t) => t.replace(/^[a-z]/, (c) => c.toUpperCase());
const SHORT = 72;
const KINDS = ['courses', 'words', 'plans', 'level', 'none'];

/**
 * One node of a compact tree in a few words: {k, t, any?}. k: 'courses', 'level' (a year of study), 'plans' (who it's
 * open to), 'words' (anything else the calendar asks: "4U Calculus and Vectors"), 'none', or null for what isn't a
 * prerequisite at all. any: the courses, where one of them is enough.
 */
function part(n) {
  if (n.info || n.r === 'not') return null;
  if (n.c && n.r) {
    const c = n.c.map(fmtCode);
    const grade = n.mg ? ` at ${n.mg}%` : '';
    const same = n.cc ? ' (same term is fine)' : '';
    const need = n.r === 'all' ? c.length : (n.n ?? 1);
    if (need >= c.length) return { k: 'courses', t: `${c.length > 3 ? `${c.length} courses` : list(c, 'and')}${grade}${same}`, ...(c.length === 1 && !grade && !same ? { any: n.c } : {}) };
    if (need > 1) return { k: 'courses', t: `${need} of ${c.length} courses${grade}${same}` };
    return { k: 'courses', t: `${c.length > 3 ? `one of ${c.length} courses` : list(c, 'or')}${grade}${same}`, ...(!grade && !same ? { any: n.c } : {}) };
  }
  // (COMMST 225's are for Mathematics students alone.)
  if (n.i && n.only) return { k: 'words', t: 'see its prerequisites' };
  if (n.i) return n.g === 'n' ? either(n) : both(n.i);
  if (n.lx) return { k: 'level', t: `${n.lx} only` };
  if (n.lv) return { k: 'level', t: `${n.lv} and up` };
  if (n.en) return { k: 'plans', t: n.t.length <= SHORT ? n.t.replace(/^Students must be e/, 'E') : 'some programs only' };
  const t = n.t.replace(/^Must have completed (?:the following|all of the following)?:?\s*/i, 'needs ').replace(/^Must have completed (?:at least )?(?:1|one) of the following:?\s*/i, 'needs one of ').replace(/\.$/, '');
  return { k: 'words', t: t.length <= SHORT ? t.replace(/^Must have completed:? /i, 'needs ') : 'see its prerequisites' };
}
const parts = (nodes) => nodes.map(part).filter(Boolean);
const said = (p) => (p.k === 'courses' && !p.whole ? `needs ${p.t}` : p.t);
/** Any of these will do (or n.n of them). */
function either(n) {
  const all = parts(n.i);
  if (!all.length) return null;
  if ((n.n ?? 1) > 1 && all.length > 1) return all.every((x) => x.any?.length === 1) ? { k: 'courses', t: `${n.n} of ${all.length} courses` } : { k: 'courses', t: 'see its prerequisites', whole: 1 };
  if (all.length === 1) return all[0];
  // Nothing to have taken, one way in, is nothing to have taken.
  const kind = all.some((x) => x.k === 'none') ? 'none' : all.some((x) => x.k === 'level') ? 'level' : KINDS.find((k) => all.some((x) => x.k === k));
  if (kind === 'none') return { k: 'none', t: '' };
  const any = [...new Set(all.flatMap((x) => x.any ?? []))];
  const simple = any.length ? (any.length > 3 ? `one of ${any.length} courses` : list(any.map(fmtCode), 'or')) : '';
  const rest = all.filter((x) => !x.any);
  if (!rest.length) return { k: kind, t: simple, any };
  // (Only plans: who it's open to. "Enrolled in H-Planning or enrolled in H-Geomatics" where it fits.)
  if (rest.every((x) => x.k === 'plans') && !simple) {
    const t = list([...new Set(rest.map((x) => x.t))].map((x, i) => (i ? x.replace(/^Enrolled in /, '') : x)), 'or');
    return { k: kind, t: t.length <= SHORT && !/some programs/.test(t) ? t : 'some programs only' };
  }
  if (kind === 'level') {
    // A year of study is enough by itself; the rest are other ways in.
    const level = all.find((x) => x.k === 'level').t;
    const ways = [simple, ...rest.filter((x) => x.k !== 'level' && x.k !== 'plans').map((x) => said(x).replace(/^needs /, '')), rest.some((x) => x.k === 'plans') && 'some programs'].filter(Boolean);
    const t = `${level}, or ${list(ways, 'or')}`;
    return { k: kind, whole: 1, t: !ways.length ? level : t.length <= SHORT ? t : `${level}, or another way in` };
  }
  const bits = [simple && `needs ${simple}`, ...new Set(rest.map((x) => (x.k === 'plans' ? 'some programs' : said(x).replace(/^needs /, simple ? '' : 'needs '))))].filter(Boolean);
  const t = `${bits[0]}, or ${list(bits.slice(1).map((x) => x.replace(/^needs /, '')), 'or')}`;
  return { k: kind, whole: 1, t: bits.length < 2 ? bits[0] : t.length <= SHORT + 16 && !/see its/.test(t) ? t : simple ? `needs ${simple}, or another way in` : 'see its prerequisites' };
}
/** All of these. */
function both(nodes) {
  const all = parts(nodes).filter((x) => x.k !== 'none');
  if (!all.length) return parts(nodes).length ? { k: 'none', t: '' } : null;
  if (all.length === 1) return all[0];
  // What to have taken first ("Needs MATH 235 or MATH 245; STAT 231", as many as fit), then the year, then who for.
  const takes = all.filter((x) => (x.k === 'courses' || x.k === 'words' || x.whole) && /^needs /.test(said(x))).map((x) => said(x).replace(/^needs /, ''));
  let fit = takes.length;
  while (fit > 1 && takes.slice(0, fit).join('; ').length > SHORT) fit--;
  const more = takes.length - fit;
  const needs = !takes.length ? '' : `needs ${takes.every((t) => !/[ ,](?:or|and) /.test(t)) && !more ? list(takes, 'and') : [...takes.slice(0, fit), ...(more ? [`and ${more} more`] : [])].join('; ')}`;
  const others = [...new Set(all.filter((x) => !/^needs /.test(said(x))).sort((x, y) => KINDS.indexOf(y.k) - KINDS.indexOf(x.k)).map((x) => (x.k === 'plans' && x.t.length > 48 ? 'some programs only' : x.t)))];
  return { k: KINDS.find((k) => all.some((x) => x.k === k)), whole: 1, t: [needs, ...others].filter(Boolean).join(' · ') };
}

/**
 * A course's prerequisites in a few words, and their kind: 'none', 'level' (a year of study, nothing to have taken),
 * 'plans' (open to some students, nothing else), 'words' or 'courses'. tree: the calendar's (requisites.mjs).
 *   "No prerequisites" · "2A and up" · "Enrolled in H-Planning" · "Some programs only" · "Needs 4U Calculus and Vectors" ·
 *   "Needs MATH 235 or MATH 245; STAT 231 · 3A and up" · "Needs one of 4 courses, or some programs"
 * together: its corequisites, "with BIOL 130" (taken before it, or in the same term).
 */
export function needsOf(tree, together = null) {
  const x = both(compact(tree));
  const co = both(compact(together));
  const beside = co && co.k !== 'none' ? (co.k === 'courses' && !co.whole ? `with ${co.t.replace(/ \(same term is fine\)$/, '')}` : /^needs /.test(co.t) ? co.t.replace(/^needs /, 'with ').replace(/ \(same term is fine\)/g, '') : '') : '';
  if (!x || x.k === 'none') return beside ? { kind: 'courses', text: cap(beside) } : { kind: 'none', text: 'No prerequisites' };
  return { kind: beside ? 'courses' : x.k, text: [cap(x.k === 'courses' && !x.whole ? `needs ${x.t}` : x.t), beside].filter(Boolean).join(' · ') };
}

// ---------------- when it meets ----------------

const BIT = { M: 1, T: 2, W: 4, Th: 8, F: 16, Sa: 32, Su: 64 };
export const maskOf = (days) => (String(days ?? '').match(/Th|Sa|Su|[MTWF]/g) ?? []).reduce((m, d) => m | BIT[d], 0);
const DAYS = Object.keys(BIT);
export const daysText = (mask) => DAYS.filter((d) => mask & BIT[d]).join('');
const mins = (t) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const t12 = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')}`;
/** "TTh 1:30–2:50 pm", "MWF 11:30 am–12:20 pm". */
export function slotText([mask, s, e]) {
  const half = (m) => (m < 720 ? 'am' : 'pm');
  return `${daysText(mask)} ${t12(s)}${half(s) === half(e) ? '' : ` ${half(s)}`}–${t12(e)} ${half(e)}`;
}

const MAIN = ['LEC', 'SEM', 'LAB', 'STU', 'CLN', 'PRJ', 'RDG', 'TST'];
/** A course's main sections: its lectures, or its seminars where it has none, and so on. */
export const mainOf = (list, comp = (s) => s.comp) => {
  const kind = MAIN.find((k) => list.some((s) => comp(s) === k)) ?? (list[0] && comp(list[0]));
  return list.filter((s) => comp(s) === kind);
};
/**
 * Each main section as the filters read it: {slots: [[days, start, end]], on, room, held?}. on: 'online', 'part' (part
 * of it is), 'distance' or '' (online.mjs); room: seats left (null when there's no telling); held: every one of them is held for some group (from the Schedule of Classes). A class that meets on given dates only counts by its weekday, once.
 *   sections: opendata.toSection's shape (with loc, from the listing); or rows: data/schedules' [sec, cap, tot, time, …],
 *   with onlineOf('LEC 041') for what each was
 */
export function meetings(sections) {
  return mainOf(sections).map((s) => {
    const slots = [];
    for (const m of s.meets ?? []) {
      const st = mins(m.start);
      const en = mins(m.end);
      const mask = maskOf(m.days) || (m.date ? 1 << ((new Date(`${m.date}T12:00:00Z`).getUTCDay() + 6) % 7) : 0);
      if (st == null || en == null || !mask) continue;
      const same = slots.find((x) => x[1] === st && x[2] === en);
      if (same) same[0] |= mask;
      else slots.push([mask, st, en]);
    }
    return { slots, on: deliveryOf(s.loc), room: Number.isFinite(s.cap) ? Math.max(0, s.cap - (s.enrl ?? 0)) : null, held: s.free === 0 };
  });
}
export function meetingsOfRows(rows, onlineOf = () => '') {
  const by = new Map();
  for (const row of rows) {
    const [sec, cap, tot, time] = row;
    const key = `${sec}${row[6] ?? ''}`; // (one on campus and one by distance can share a number)
    const x = by.get(key) ?? { slots: [], on: onlineOf(sec, row), room: Number.isFinite(cap) ? Math.max(0, cap - (tot ?? 0)) : null };
    by.set(key, x);
    for (const one of (time ?? '').split(', ')) {
      const m = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})\s+(\S+)$/.exec(one);
      const mask = m ? maskOf(m[3]) : 0;
      if (mask && !x.slots.some((y) => y[0] === mask && y[1] === mins(m[1]))) x.slots.push([mask, mins(m[1]), mins(m[2])]);
    }
  }
  return [...by.values()];
}
/**
 * When a course can be taken: "TTh 10:00–11:20 am or MWF 1:30–2:20 pm", "MW 2:30–3:50 pm, TTh 4:00–5:20 pm, 3 other
 * times or online". One class's two meetings are joined by a plus: "MW 10:00–11:20 am + F 1:00–1:50 pm". An online
 * class with a set time says so after it: "W 6:00–8:50 pm online"; when they all are, it's said once, at the end:
 * "T 10:00–11:50 am or T 2:00–3:50 pm, all online".
 */
export function whenText(meets, most = 2) {
  const seen = [];
  const all = new Set(meets.map((s) => s.on)).size === 1 ? meets[0].on : '';
  for (const s of [...meets].sort((a, b) => (a.slots[0]?.[1] ?? 9999) - (b.slots[0]?.[1] ?? 9999))) {
    if (!s.slots.length) continue;
    const t = s.slots.slice(0, 2).map(slotText).join(' + ') + (s.slots.length > 2 ? ' + more' : '') + (s.on && !all ? ` ${SAID[s.on]}` : '');
    if (!seen.includes(t)) seen.push(t);
  }
  const more = seen.length - most;
  const times = [...seen.slice(0, most), more > 0 ? `${more} other time${more === 1 ? '' : 's'}` : ''].filter(Boolean);
  if (all && times.length) {
    if (meets.some((s) => !s.slots.length)) times.push('no set time');
    return `${list(times, 'or')}${times.length > 1 ? ', all' : ''} ${SAID[all]}`;
  }
  const free = ['online', 'part', 'distance'].filter((k) => meets.some((s) => !s.slots.length && s.on === k)).map((k) => SAID[k]);
  const said = list([...times, ...free], 'or');
  return seen.length ? said : said.replace(/^./, (x) => x.toUpperCase());
}
const SAID = { online: 'online', part: 'part online', distance: 'by distance' };

// ---------------- how often it runs ----------------

/**
 * How a course's running this term compares with the four years before it, from every term's record: 'only' (this
 * season and no other, at least twice before), 'rare' (its first time in two years or more; since: the last one), or
 * null. ran: Set of terms it ran; known: the terms there's a good record for; floor: the first of them; was: whether
 * it had another code before (then there's no telling).
 */
export function rarity(term, ran, known, { was = false } = {}) {
  const past = known.filter((t) => Number(t) < Number(term));
  const window = past.slice(-12);
  if (window.length < 9 || was) return null;
  const season = parseTerm(term).season;
  const before = window.filter((t) => ran.has(t));
  const last = past.filter((t) => ran.has(t)).at(-1) ?? null;
  if (!last) return { kind: 'rare', since: null, text: 'First time on record' };
  if (Number(last) < Number(shiftTerm(term, -6))) return { kind: 'rare', since: last, text: `First time since ${termName(last)}` };
  const inSeason = before.filter((t) => parseTerm(t).season === season).length;
  if (inSeason >= 2 && inSeason === before.length) return { kind: 'only', text: `Only in ${season} lately` };
  return null;
}

/**
 * Courses a season usually has that this term doesn't: ones that ran in three or more of its last four, and are in
 * the term's own calendar still. ranIn: Map code → Set of terms; known: the terms with a good record; still(code):
 * whether the calendar has it (under this code). here: every code with any class this term, one student's arrangement
 * included: that's running too. → codes in order; [] without four years to go by.
 */
export function missing(term, ranIn, known, still, here = new Set()) {
  const season = parseTerm(term).season;
  const past = known.filter((t) => Number(t) < Number(term) && parseTerm(t).season === season).slice(-4);
  if (past.length < 4) return [];
  return [...ranIn].filter(([code, ran]) => !ran.has(term) && !here.has(code) && past.filter((t) => ran.has(t)).length >= 3 && still(code)).map(([code]) => code).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
