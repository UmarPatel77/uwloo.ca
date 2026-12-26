// Breadth that reaches across plans, which Pathways' per-plan readers (pathways.mjs, archiveprograms.mjs) can't see
// from one page alone:
//
//   Computer Science's breadth and depth as one group (bd: 1), so a plan that waives it can: the Bioinformatics
//   Specialization says "Elective breadth and depth requirements for the Computer Science major are waived" (wv),
//   2019–20 to 2025–26. In 2019–20 to 2023–24 the Joint BCS and the BMath in Computer Science don't repeat the
//   rules: their 5.0 non-math units "must satisfy the same restrictions as specified for the Bachelor of Computer
//   Science", so they get the BCS's.
//
//   Engineering's Complementary Studies Electives, its breadth: Lists A–D are on one page (the BASc degree
//   requirements from 2024–25; their own page before), and each major says how many to take from which ("One
//   course from List A.", "Two courses from List A, C, or D."). A rule over lists is checked like any rule with
//   subjects: subj, the courses the lists name one by one (cs), and what they leave out (no; nrg for ranges, "HIST
//   400-level courses"). A course counts toward one of the rules only, as the calendar says.

import { fromNotes } from './archivecounts.mjs';
import { norm } from './requisites.mjs';

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (w) => NUM[String(w).toLowerCase()] ?? Number(w);
const subjectOf = (c) => /^[A-Z]+/.exec(c)?.[0];
const uniq = (xs) => [...new Set(xs)];

/** Course codes in text, spaced or not, cross-listed ones apart: "AE 392/CIVE 392, GENE 22B" → AE392, CIVE392, GENE22B. */
export const codesOf = (t) => uniq([...String(t ?? '').matchAll(/\b([A-Z]{2,8})\s?(\d{2,3}[A-Z]{0,2})\b/g)].map((m) => m[1] + m[2]));
/** Ranges a list leaves out: "HIST 400-level courses" → [HIST, 400, 499]; "PACS 39x-level" → [PACS, 390, 399];
 *  "PHIL 40x-level" → [PHIL, 400, 409]. */
export function levelRangesOf(t) {
  const out = [];
  for (const m of String(t ?? '').matchAll(/\b([A-Z]{2,8})\s+(\d)(\d|x)(\d|x)-level\b/gi)) {
    const h = Number(m[2]) * 100;
    if (m[3].toLowerCase() === 'x' || (m[3] === '0' && m[4] === '0')) out.push([m[1], h, h + 99]);
    else if (m[4].toLowerCase() === 'x') out.push([m[1], h + Number(m[3]) * 10, h + Number(m[3]) * 10 + 9]);
  }
  return out;
}

// ---- Computer Science: breadth and depth as one group, shared and waived ----

/** Words that say a plan waives Computer Science's breadth and depth (the Bioinformatics Specialization). */
export const WAIVES_BD = /\b(?:elective )?breadth and depth requirements\b[^.]*?\bare waived\b/i;
const BREADTH_LINE = /^\d+(?:\.\d+)? units? (?:of |from the )?(?:humanities|social sciences|pure sciences|pure and applied sciences)\b/i;
// "5.0 non-math units, which must satisfy the same restrictions as specified for the Bachelor of Computer Science",
// "The 5.0 non-math units must satisfy the same …", "Ten non-math courses satisfying the same restrictions …".
const SAME_AS_BCS = /\bnon-math (?:units?|courses)\b[^.]*?\bsame restrictions as specified for the Bachelor of Computer Science\b/i;

/**
 * The older calendars' (2019–24) Computer Science plans: the BCS's breadth lines and depth group gathered into one
 * group with the 5.0 non-math units they're part of (bd), and the same group for the plans that refer to it.
 *   list: one year's plans (archiveprograms.mjs); textOf(plan): its page's lines → the list, changed in place
 */
export function shareCsBreadth(list, textOf) {
  const bcs = list.find((p) => p.s === 'h-computer-science-bcs');
  if (!bcs) return list;
  let group = null;
  for (const sec of bcs.req) {
    const isBd = (n) => (n.t && BREADTH_LINE.test(n.t)) || n.dp || (n.g && n.i.length && n.i.every(isBd));
    const at = sec.r.findIndex(isBd);
    if (at < 0) continue;
    const parts = sec.r.filter(isBd);
    const head = { t: '5.0 non-math units, which must satisfy the following elective breadth and depth requirements', u: 5, nm: 1, ov: 1 };
    group = { g: 'all', bd: 1, i: [head, ...parts] };
    sec.r = [...sec.r.slice(0, at), group, ...sec.r.slice(at).filter((n) => !isBd(n))];
    break;
  }
  if (!group) return list;
  for (const p of list) {
    if (p === bcs || p.t !== 'Major' || !SAME_AS_BCS.test(textOf(p))) continue;
    // The plan's own sentence ("The 5.0 non-math units must satisfy …"), from its start: a full stop in a number
    // isn't the end of one.
    const said = textOf(p).match(new RegExp(`(?:[^.\\n]|\\.(?=\\d))*${SAME_AS_BCS.source}(?:[^.\\n]|\\.(?=\\d))*\\.?`, 'i'))?.[0]?.trim();
    // The BCS's lines are said on its page; on this plan's, they're that sentence (at: where the calendar view puts them).
    const at = (n) => (n.g ? { ...n, i: n.i.map(at) } : n.t && !n.r ? { ...n, at: said } : n);
    p.req.push({ h: 'Elective breadth and depth', r: [{ ...group, i: [{ ...group.i[0], t: said ?? group.i[0].t }, ...group.i.slice(1).map((n) => (said ? at(n) : n))] }], l: [] });
  }
  return list;
}

// ---- Data Science: another major's requirements, and its own on top ----

// "This plan has the same requirements as the BCS with the following additional requirements:", "Students in this plan must
// satisfy all requirements for Honours Statistics and must satisfy the following additional constraints on course selection:"
const ON_TOP_OF = /\b(?:has the same (?:course )?requirements as (?:the )?|must satisfy all requirements for (?:the )?)(BCS|Honours Statistics) (?:with the following additional requirements|and must satisfy the following additional constraints)\b/;
const BASES = { BCS: 'h-computer-science-bcs', 'Honours Statistics': 'h-statistics' };
const MATHS = new Set(['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT']);
/** Whether a rule in words takes a course: its subjects or ranges, and its levels. */
function takes(n, code) {
  const [, subj, no] = /^([A-Z]+)(\d+)/.exec(code) ?? [];
  if (!subj || n.no?.includes(code)) return false;
  if (n.rg) return n.rg.some(([s, lo, hi]) => s === subj && Number(no) >= lo && Number(no) <= hi);
  const level = Math.floor(Number(no) / 100);
  return (n.subj ? n.subj.includes(subj) : Boolean(n.fac?.includes('mat')) && MATHS.has(subj)) && level >= (n.min ?? 0) && level <= (n.max ?? 9);
}
/**
 * The two Data Science majors of the older calendars are another major's requirements with their own on top, so their
 * checklists are both. What their own rules ask for already isn't asked twice: a course required in both, a choice their own
 * settles, and as many of "Three additional CS courses chosen from CS 340-CS 398, CS 440-CS 489" as theirs are (which is how
 * the calendars since 2024–25 write them out).
 *   list: one year's plans, changed in place; textOf(plan): its page's lines → how many plans it did
 */
export function onTopOf(list, textOf) {
  let done = 0;
  for (const p of list) {
    if (p.t !== 'Major') continue;
    const line = textOf(p).split('\n').find((x) => ON_TOP_OF.test(x));
    const base = line && list.find((x) => x.s === BASES[ON_TOP_OF.exec(line)[1]]);
    if (!base || base === p) continue;
    const own = p.req.flatMap((x) => x.r).filter((n) => n.r === 'all' || n.r === 'n');
    const required = new Set(own.flatMap((n) => (n.r === 'all' ? n.c : [])));
    const settles = (n) => own.some((x) => x.r === 'n' && (x.n ?? 1) >= (n.n ?? 1) && x.c.every((c) => n.c.includes(c)));
    // Every course its own rules ask for: the codes it can be.
    const picks = own.flatMap((n) => (n.r === 'all' ? n.c.map((c) => [c]) : Array(n.n ?? 1).fill(n.c)));
    const counts = base.req.flatMap((x) => x.r).filter((n) => !n.r && !n.g && n.nc && !n.ov && !n.info);
    const met = new Map();
    // (The rule that fewest of them fit first: "CS 440-CS 489" before "CS 340-CS 398, CS 440-CS 489".)
    const fit = (n) => picks.filter((x) => x.every((c) => takes(n, c)));
    for (const n of [...counts].sort((a, b) => fit(a).length - fit(b).length)) {
      const mine = fit(n).slice(0, n.nc);
      for (const x of mine) picks.splice(picks.indexOf(x), 1);
      met.set(n, mine.length);
    }
    const rules = (n) => {
      if (n.r === 'all') {
        const c = n.c.filter((x) => !required.has(x));
        return c.length ? [{ ...n, c }] : [];
      }
      if (n.r === 'n') return settles(n) || n.c.filter((c) => required.has(c)).length >= (n.n ?? 1) ? [] : [n];
      if (!met.has(n)) return [n.t && !n.r && !n.g ? { ...n, at: line } : n];
      const left = n.nc - met.get(n);
      if (left <= 0) return [];
      // ("Two 400-level STAT courses", beside its own "Two of" CS and STAT courses: met by those that are.)
      const partly = picks.filter((x) => x.some((c) => takes(n, c))).length >= left;
      const t = n.t.replace(/\.$/, '');
      return [{ ...n, nc: left, ...(partly ? { ov: 1 } : {}), t: met.get(n) ? `${t} (${Object.keys(NUM).find((k) => NUM[k] === met.get(n))} of them ${met.get(n) === 1 ? 'is' : 'are'} in the rules above)` : t, at: line }];
    };
    const more = base.req.map((x) => ({ h: x.h, r: x.r.flatMap(rules), l: x.l ?? [] })).filter((x) => x.r.length || x.l.length);
    p.req.push(...more);
    done++;
  }
  return done;
}

// ---- Engineering: the Complementary Studies lists, and rules over them ----

/** A list: {subj, cs, no, nrg}. Lists A and B name courses; C and D name subjects too, and what they leave out. */
const emptyList = () => ({ subj: [], cs: [], no: [], nrg: [] });

/**
 * Lists A–D from the BASc degree requirements as Pathways holds them (2024–25 on): its "Complementary Studies
 * Electives List" section, with a section a list and one for the exclusions.
 *   req: that plan's sections (compact form); ucr: courses that are a major's Communication Requirement (never a CSE)
 */
export function cseListsFromSections(req, ucr = []) {
  const top = (req ?? []).find((s) => /Complementary Studies/i.test(s.h ?? ''));
  if (!top) return null;
  const flat = (ns, out = []) => {
    for (const n of ns ?? []) n.g ? flat(n.i, out) : out.push(n);
    return out;
  };
  const lists = {};
  let excluded = [];
  for (const s of top.l ?? []) {
    const nodes = flat(s.r);
    const letter = /^List ([A-D])\b/.exec(s.h ?? '')?.[1];
    if (/^Exclusions?\b/i.test(s.h ?? '')) excluded = nodes.flatMap((n) => n.c ?? []);
    if (!letter) continue;
    const L = emptyList();
    for (const n of nodes) {
      if (n.c && (n.r === 'any' || n.r === 'list' || n.r === 'all' || n.r === 'n')) L.cs.push(...n.c);
      const subj = /^Eligible subject codes for List [A-D]:\s*(.*)$/i.exec(n.t ?? '')?.[1];
      if (subj) L.subj.push(...subj.split(/[^A-Z]+/).filter((x) => x.length >= 2));
    }
    lists[letter] = L;
  }
  if (!lists.A && !lists.C) return null;
  // List C: "Courses that appear on List D or the Exclusions list are ineligible", as is a major's Communication
  // Requirement course.
  if (lists.C) lists.C.no.push(...excluded, ...(lists.D?.cs ?? []), ...ucr);
  if (lists.D) lists.D.no.push(...ucr);
  for (const L of Object.values(lists)) for (const k of Object.keys(L)) L[k] = Array.isArray(L[k][0]) ? L[k] : uniq(L[k]);
  return lists;
}

/**
 * Lists A–D from the older calendars' own page (2019–24), as lines [[depth, text, heading?]]:
 * "List C – Humanities and Social Sciences Courses", then a line a subject or a few courses: "Economics: All ECON,
 * except ECON 211, …", "Accounting and Financial Management: AFM 131/ARBUS 101", "BET 420 | Entrepreneurship…".
 */
export function cseListsFromLines(lines, ucr = []) {
  const lists = {};
  let cur = null;
  for (const [, t, h] of lines ?? []) {
    const head = /^List ([A-D])\s*[-–:]/.exec(t);
    if (head && (h || t.length < 140)) {
      cur = lists[head[1]] ??= emptyList();
      continue;
    }
    if (h) {
      cur = null;
      continue;
    }
    if (!cur || /^Course \| Title$/.test(t) || t.length > 600) continue;
    const body = t.replace(/^[A-Z][A-Za-z ,'’&()-]{1,80}:\s*/, '');
    // (Before 2021–22: "Anthropology (ANTH): All" and "Economics: All except ECON 211, …", the subject in its name or
    // in what's left out.)
    const bare = /^[A-Z][^:(]*?(?: \(([A-Z]{2,8})\))?:\s*All\b(?! [A-Z]{2,8}\b)(.*)$/.exec(t);
    const code = bare?.[1] ?? /\b([A-Z]{2,8}) \d{3}/.exec(bare?.[2] ?? '')?.[1];
    const all = code ? [t, code, bare[2]] : /^All ([A-Z]{2,8}(?:(?:,\s*|\s+and\s+|\s*\/\s*)[A-Z]{2,8})*)\b(.*)$/.exec(body);
    if (all) {
      cur.subj.push(...all[1].split(/[^A-Z]+/).filter((x) => x.length >= 2));
      const except = /\bexcept\b(.*)$/i.exec(all[2])?.[1] ?? '';
      // ("ECON 100/COMM 103" leaves out both; "(may be acceptable at the discretion of …)" changes nothing.)
      const said = except.replace(/\([^)]*\)/g, ' ');
      cur.no.push(...codesOf(said.replace(/\b[A-Z]{2,8}\s+\d[\dx]{2}-level\b/gi, ' ')));
      cur.nrg.push(...levelRangesOf(said));
      continue;
    }
    // A sentence about the list, not a line of it.
    if (/^(?:The|While|In |Course|Students|For |Note|These|Any )/.test(body) && body.split(' ').length > 8) continue;
    cur.cs.push(...codesOf(body.split(' | ')[0]));
  }
  if (!lists.A && !lists.C) return null;
  if (lists.C) lists.C.no.push(...(lists.D?.cs ?? []), ...ucr);
  if (lists.D) lists.D.no.push(...ucr);
  for (const L of Object.values(lists)) for (const k of ['subj', 'cs', 'no']) L[k] = uniq(L[k]);
  return lists;
}

/** "One course from List A.", "Two courses from List A, C, or D", "One course from List C - Humanities and Social
 *  Sciences Courses", "The two CSE courses must be chosen from List C-Humanities…" → {n, letters} or null. */
export function cseAsk(text) {
  const full = norm(text);
  // The lists are "List A" to "List D", capital L ("two courses from list A (anatomy and physiology …)" is a
  // specialization's own list); their names in brackets go ("Two from List C (Humanities and Social Sciences Courses)").
  if (!/\bLists? ?[A-D]\b/.test(full)) return null;
  const t = full.replace(/\s*\([^)]*\)/g, '');
  const m =
    /^(?:complete\s+)?(one|two|three|four|five|\d+)\s+(?:(?:additional|more)\s+)?(?:CSE\s+)?(courses?\s+)?(?:must be chosen\s+)?from\s+(?:any\s+of\s+|either\s+)?Lists?\s*([A-D])\b((?:\s*,?\s*(?:or|and)?\s*(?:Lists?\s*)?[A-D]\b(?![a-z]))*)/i.exec(t) ??
    /^The\s+(one|two|three|four|\d+)\s+CSE (courses?)\s+must be chosen from\s+List\s*([A-D])\b((?:\s*,?\s*(?:or|and)?\s*(?:List\s*)?[A-D]\b(?![a-z]))*)/i.exec(t);
  if (!m) return null;
  // "Two from List C" with no "courses" only when the lists are named as Engineering's.
  if (!m[2] && !/\((?:Impact|Humanities|Other Permissible|Engineering Economics)|complementary|\bCSEs?\b/i.test(full)) return null;
  return { n: num(m[1]), letters: uniq([m[3], ...(m[4].match(/\b[A-D]\b/g) ?? [])]) };
}

/**
 * A rule over one or more lists: a course that's on any of them. A course one list leaves out still counts when
 * another of the lists takes it (List C leaves out List D's courses; "List A, C, or D" doesn't).
 */
export function cseRule(text, lists) {
  const ask = cseAsk(text);
  if (!ask || !lists) return null;
  const named = ask.letters.map((l) => lists[l]).filter(Boolean);
  if (!named.length) return null;
  const subj = uniq(named.flatMap((L) => L.subj));
  const cs = uniq(named.flatMap((L) => L.cs));
  const takes = (c) =>
    cs.includes(c) ||
    named.some((L) => {
      const s = subjectOf(c);
      const n = Number(/\d+/.exec(c)?.[0]);
      return L.subj.includes(s) && !L.no.includes(c) && !L.nrg.some(([x, lo, hi]) => x === s && n >= lo && n <= hi);
    });
  const no = uniq(named.flatMap((L) => L.no)).filter((c) => !takes(c));
  const nrg = named.flatMap((L) => L.nrg).filter(([s]) => !named.some((L) => L.subj.includes(s) && !L.nrg.some((r) => r[0] === s)));
  return { t: norm(text).replace(/\.$/, ''), nc: ask.n, subj, ...(cs.length ? { cs } : {}), ...(no.length ? { no } : {}), ...(nrg.length ? { nrg } : {}), cse: ask.letters.join('') };
}

/**
 * The older calendars' sentences (2019–24), where a major says it in prose: "Beyond the core courses, mechanical
 * engineering students must take four additional complementary studies elective courses. … One course must be
 * chosen from List A, one from List C, and each of the remaining two courses from any of Lists A, C, or D.";
 * "a minimum of three complementary studies elective courses must be chosen. Only courses noted in Lists A, B, C,
 * and D … Students must take at least one course from List C."; "Four of the five complementary studies electives
 * (CSEs) are to be chosen to include at least one from List A and at least two from List C"; "Two of the CSEs are NE
 * 109 and MSCI 261, which are taken as core courses"; "One of the nine electives must be from List A of the
 * Complementary Studies Course Lists". → a section of rules, or null when no sentence says how many.
 */
export function cseFromProse(lines, lists) {
  if (!lists) return null;
  const W = '([Oo]ne|[Tt]wo|[Tt]hree|[Ff]our|[Ff]ive|[Ss]ix|\\d+)';
  const L = (lines ?? []).map(([, t]) => norm(t));
  // How many in all: "four of the five complementary studies electives", "must take four additional complementary
  // studies elective courses", "Four complementary studies electives (CSEs) are to be chosen".
  const totalIn = (x) =>
    new RegExp(`\\b${W} of the (?:one|two|three|four|five|six|\\d+) complementary studies electives\\b`, 'i').exec(x)?.[1] ??
    new RegExp(`\\b(?:at least|a minimum of|must take|must complete|required to take|required to complete|take|complete|total of|plus)\\s+${W}\\s+(?:additional\\s+)?(?:approved\\s+)?(?:complementary studies elective|elective courses must be chosen to satisfy the Complementary Studies)`, 'i').exec(x)?.[1] ??
    new RegExp(`^${W}\\s+(?:additional\\s+)?complementary studies electives?\\b[^.]*?\\b(?:are to be chosen|must be (?:taken|chosen))`, 'i').exec(x)?.[1];
  // "One course must be chosen from List A", "one from List C", "at least two from List C", "One CSE must be from
  // List C", "Two from List C (Humanities and Social Sciences Courses)", "One from any of List A (Impact Courses), List C
  // (…), or List D (…)", "the remaining two courses from any of Lists A, C, or D".
  const subsIn = (x) =>
    [...x.replace(/\s*\([^)]*\)/g, '').matchAll(new RegExp(`\\b(?:at least\\s+)?${W}\\s+(?:courses?\\s+|CSEs?\\s+)?(?:must be (?:chosen\\s+)?|is to be chosen\\s+|selected\\s+|of the \\w+ electives must be\\s+)?from\\s+(?:any\\s+of\\s+|either\\s+)?Lists?\\s*([A-D]\\b(?:\\s*,?\\s*(?:or\\s+|and\\s+)?(?:List\\s*)?[A-D]\\b)*)`, 'g'))].map((m) => ({ n: num(m[1]), letters: uniq(m[2].match(/[A-D]/g)) }));
  for (let i = 0; i < L.length; i++) {
    const t = L[i];
    if (!/complementary studies|\bCSEs?\b/i.test(t)) continue;
    // A heading ("Complementary Studies Electives") or a sentence that counts them or names a list; then the next few
    // lines that name a list too.
    const heading = /^Complementary Studies(?: Electives?| Requirements?)?(?: \(CSEs?\))?:?$/i.test(t);
    if (!heading && !totalIn(t) && !subsIn(t).length) continue;
    const next = L.slice(i + 1, i + (heading ? 5 : 4)).filter((x) => /\bLists? [A-D]\b|\bCSEs?\b/.test(x) && !/^(?:Technical Electives?|Natural Science|TE List|Term \d)/i.test(x));
    const used = heading ? next : [t, ...next];
    const para = used.join(' ');
    let total = used.map(totalIn).find(Boolean);
    const subs = subsIn(para);
    if (!total && !subs.length) continue;
    // Which lists the rest may come from: "Only courses noted in Lists A, B, C, and D …", here or anywhere on the page.
    const ONLY = /\bOnly courses (?:that are )?(?:noted |listed )?(?:in|on) Lists ([A-D](?:(?:,\s*|\s+)(?:and\s+|or\s+)?[A-D])*)/i;
    const allowed = (ONLY.exec(para) ?? ONLY.exec(L.join(' ')))?.[1]?.match(/[A-D]/g) ?? ['A', 'C', 'D'];
    // Chemical Engineering's five, the first of them its communication course (a list of its own on the page): "The first of
    // these courses must satisfy the Communication Skills Milestone", "One communication course (CSE)".
    const comm = /\bThe first of these courses must satisfy the (?:Undergraduate )?Communication\b|\bOne communication course \(CSE\)/.test(para);
    const fixed = num(new RegExp(`\\b${W} of the CSE(?:s| choices) (?:are|must be)\\b`, 'i').exec(para)?.[1] ?? 0) + (comm ? 1 : 0);
    total = total ? num(total) : null;
    const asked = subs.reduce((n, s) => n + s.n, 0);
    const rest = total ? total - asked - fixed : 0;
    const word = (n) => ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][n] ?? String(n);
    const ask = (n, letters, more) => cseRule(`${word(n)} ${more ? 'more ' : ''}course${n === 1 ? '' : 's'} from List ${letters.length > 1 ? `${letters.slice(0, -1).join(', ')}, or ${letters.at(-1)}` : letters[0]}`, lists);
    // Each rule is said in a line of the calendar's (at: where the calendar view puts it).
    const lineOf = (s) => used.find((x) => subsIn(x).some((y) => y.n === s.n && y.letters.join('') === s.letters.join(''))) ?? used[0];
    const restLine = used.find((x) => /\bremaining\b/i.test(x)) ?? used.find(totalIn) ?? used[0];
    const at = (r, line) => r && { ...r, at: line };
    const rules = [...subs.map((s) => at(ask(s.n, s.letters), lineOf(s))), ...(rest > 0 ? [at(ask(rest, allowed, subs.length > 0 || comm), restLine)] : [])].filter(Boolean);
    if (!rules.length) continue;
    return { h: 'Complementary Studies Electives', r: [{ t: para.length > 600 ? `${para.slice(0, 599)}…` : para, info: 1 }, ...rules], l: [] };
  }
  return null;
}

/**
 * Software Engineering's way (2019–24): a lead ("One course on Societal Issues:") over an item that names a list
 * ("CS 492, Complementary Studies Elective List A"). The plan's rule in words with that lead asks for that list (and
 * the courses named with it). → how many rules were given their list
 */
export function cseItems(plan, lines, lists) {
  const L = lines ?? [];
  const asks = new Map();
  for (let i = 1; i < L.length; i++) {
    const m = /^(?:(.+?),\s*)?Complementary Studies Elective List ([A-D])\.?$/.exec(norm(L[i][1]));
    if (!m) continue;
    let j = i - 1;
    while (j > 0 && L[j][0] === 1) j--;
    const lead = norm(L[j][1]).replace(/:$/, '');
    const k = /^(one|two|three|four|\d+)\b/i.exec(lead);
    const r = k && cseRule(`${k[1]} course${num(k[1]) === 1 ? '' : 's'} from List ${m[2]}`, lists);
    if (!r) continue;
    const cs = uniq([...(r.cs ?? []), ...codesOf(m[1] ?? '')]);
    asks.set(lead, { ...r, t: lead, ...(cs.length ? { cs } : {}) });
  }
  if (!asks.size) return 0;
  let n = 0;
  const fix = (ns) =>
    ns.map((x) => {
      if (x.g) return { ...x, i: fix(x.i) };
      const r = !x.r && x.t ? asks.get(norm(x.t).replace(/:$/, '')) : null;
      if (!r) return x;
      n++;
      return r;
    });
  const walk = (secs) => secs.map((sec) => ({ ...sec, r: fix(sec.r ?? []), l: walk(sec.l ?? []) }));
  plan.req = walk(plan.req ?? []);
  return n;
}

/** The lead of a major's complementary studies rules: "Complete four Complementary Studies Electives (CSEs) from
 *  the Complementary Studies Course Lists for Engineering:". */
export const CSE_LEAD = /\bComplementary Studies Electives? \(CSEs?\)|\bcomplementary studies elective \(CSE\) courses\b/i;

/**
 * A major's complementary studies rules from its calendar's lines (its Graduation Requirements, or its page):
 * the lead and the rules after it → a section, or null.
 */
export function cseSection(lines, lists) {
  const L = lines ?? [];
  const at = L.findIndex(([, t]) => CSE_LEAD.test(t));
  if (at < 0 || !lists) return null;
  const rules = [];
  for (const [, t] of L.slice(at + 1, at + 8)) {
    const r = cseRule(t, lists);
    if (r) rules.push(r);
    else if (rules.length) break;
  }
  if (!rules.length) return null;
  return { h: 'Complementary Studies Electives', r: [{ t: norm(L[at][1]), info: 1 }, ...rules], l: [] };
}

/**
 * Give a plan's complementary studies rules their lists: a rule in words that asks for courses from lists ("One
 * course from List A - Impact Courses") gets them; with none, the rules are read from its lines (a major only, as
 * a specialization on the same page shares the major's). → whether anything changed
 */
const ENG_LISTS = /\((?:Impact|Humanities|Other Permissible|Engineering Economics)|\bList [A-D]\s?-\s?(?:Impact|Humanities|Other|Engineering Economics)\b|complementary|\bCSEs?\b/i;

export function withCse(plan, lists, lines) {
  if (!lists) return false;
  let found = false;
  // Only Engineering's lists: named as theirs, or in a section about them ("One additional course from either List A
  // or List B" in the Neural Engineering Specialization is its own lists').
  const fix = (ns, inCse) =>
    ns.map((n) => {
      if (n.g) return { ...n, i: fix(n.i, inCse) };
      if (n.r || !n.t || !(inCse || ENG_LISTS.test(n.t))) return n;
      const r = cseRule(n.t, lists);
      if (!r) return n;
      found = true;
      return r;
    });
  const walk = (secs, inCse = false) =>
    secs.map((s) => {
      const c = inCse || /Complementary Studies|\bCSEs?\b/i.test(s.h ?? '');
      return { ...s, r: fix(s.r ?? [], c), l: walk(s.l ?? [], c) };
    });
  plan.req = walk(plan.req ?? []);
  if (found || plan.t !== 'Major') return found;
  if (cseItems(plan, lines, lists)) return true;
  const sec = cseSection(lines, lists) ?? cseFromProse(lines, lists);
  if (!sec) return false;
  // (The same rules in a list without their courses go: "At least one CSE selected from List A", Chemical Engineering 2023–24.)
  plan.req = plan.req.filter((s) => s.h !== sec.h || s.l?.length || s.r.some((n) => n.r || n.g || n.subj || n.cs));
  plan.req.push(sec);
  return true;
}

// ---- Engineering: technical electives, counted in one place ----

const HOW_MANY = '(one|two|three|four|five|six|seven|eight|nine|ten|\\d+)';
// "Students are required to complete seven technical elective (TE) courses with the following restrictions:", "…to complete a
// total of eight technical electives (TEs), subject to the following conditions:", "… consists of a set of core courses
// complemented by eight technical elective courses" (Nanotechnology), "Note that CHE 425 must be completed in addition to a total
// of five approved Complementary Studies Electives (…) and four approved Technical Electives (TE)" (Chemical, to 2020–21).
const TE_TOTAL = new RegExp(`\\b(?:(?:are required to|must) complete (?:a (?:total|minimum) of |at least )?|complemented by |must be completed in addition to a total of [^.]* and )(${HOW_MANY} (?:department-)?(?:approved )?technical electives?(?: \\(TEs?\\))?(?: courses?)?(?: \\(TEs?\\))?)`, 'i');
// Lines of a term, or of a summary: "Three Technical Electives", "Three or four Technical Electives", "Two TE Technical
// Electives"; "One CSE"; "One Technical Elective or One Complementary Studies Elective"; "Four approved electives".
const TE_ROW = new RegExp(`^(?:[a-z]+ or )?${HOW_MANY} (?:TE )?(?:approved )?technical electives?$`, 'i');
const CSE_ROW = new RegExp(`^${HOW_MANY} (?:approved )?(?:CSEs?|complementary studies electives?(?: \\(CSE ?\\d?\\))?)$`, 'i');
const EITHER_ROW = new RegExp(`^${HOW_MANY} (?:TE )?(?:approved )?technical (?:electives? )?or (?:one )?(?:CSE )?complementary studies electives?$`, 'i');
const NSE_ROW = new RegExp(`^${HOW_MANY} natural science electives?$`, 'i');
const ANY_ROW = new RegExp(`^${HOW_MANY} approved electives?$`, 'i');
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/**
 * The older calendars' engineering majors say how many technical electives in a sentence, over floors ("At least four TEs must
 * be from List A") and lists, and again term by term ("Three Technical Electives"). The sentence is the rule, over all of the
 * lists: the floors are conditions on it (ov), and the terms' lines, and those of the complementary studies electives that a
 * section of the plan counts, only say when (info).
 * → whether the plan's technical electives are counted in one place
 */
export function withTe(plan, lines) {
  if (plan.t !== 'Major') return false;
  const L = (lines ?? []).map(([, t]) => norm(t));
  const words = (n) => !n.r && !n.g && n.t && !n.info;
  const floor = (n) => words(n) && (n.nc || n.u) && /\bTEs?\b.*\bmust be (?!taken\b)/.test(n.t);
  const lists = (x) => (x.r ?? []).some((n) => n.r === 'list') || (x.l ?? []).some(lists);
  const only = (x) => (x.r ?? []).every((n) => n.r === 'list') && (x.l ?? []).every(only);
  // "Technical Electives", on its own or under "Electives"; its lists beside it are part of it ("List A - Engineering Design
  // Intensive Technical Electives (choose at least four)", "3A Technical Elective List").
  const isTe = (x) => /^(?:approved )?technical electives?(?: lists?)?$/i.test(x.h ?? '');
  const home = [plan.req, ...plan.req.map((x) => x.l ?? [])].find((xs) => xs.some(isTe)) ?? plan.req;
  const mine = home.filter((x) => !isTe(x) && only(x) && lists(x) && /^(?:(?:TE )?List [A-Z\d]\b.*\bTechnical Electives?\b|\d[AB] Technical Electives?(?: List)?$)/i.test(x.h ?? ''));
  let te = home.find(isTe);
  if (!te && mine.length) home.splice(home.indexOf(mine[0]), 0, (te = { h: 'Technical Electives', r: [], l: [] }));
  let counted = false;
  if (te) {
    for (const x of mine) home.splice(home.indexOf(x), 1);
    te.l = [...(te.l ?? []), ...mine];
    counted = te.r.some((n) => words(n) && n.nc && !n.ov && !floor(n) && /\btechnical electives?\b/i.test(n.t)) || te.r.some((n) => n.r === 'n' && n.n > 2);
    const line = L.find((t) => TE_TOTAL.test(t));
    if (!counted && line && lists(te)) {
      const [, said, count] = TE_TOTAL.exec(line);
      // (Computer and Electrical Engineering's eight are three of 3B's courses, asked for there, and five more.)
      const there = L.some((t) => /\bAt least three of these courses must be taken in the 3B term\b/.test(t)) ? 3 : 0;
      const word = (n) => Object.keys(NUM).find((k) => NUM[k] === n) ?? String(n);
      const n = num(count) - there;
      const t = there ? `${cap(word(n))} more technical electives, for ${word(num(count))} in all with the three of 3B` : cap(said);
      te.r = [{ t, nc: n, pl: 1, at: line }, ...te.r.map((x) => (floor(x) ? { ...x, ov: 1 } : x))];
      counted = true;
    }
  }
  const every = (xs) => xs.flatMap((x) => [x, ...every(x.l ?? [])]);
  const cses = every(plan.req).filter((x) => /Complementary Studies/i.test(x.h ?? '')).flatMap((x) => (x.r ?? []).filter((n) => n.cse));
  const cse = cses.length > 0;
  const nse = every(plan.req).some((x) => /^Natural Science Electives?$/i.test(x.h ?? '') && (x.r ?? []).some((n) => n.nc || n.r === 'n' || n.g === 'n'));
  // "One Technical Elective or One Complementary Studies Elective": one that those counts leave room for ("a minimum of four
  // complementary studies elective courses", with three in the terms), or one more.
  const rows = every(plan.req.filter((x) => x !== te)).filter((x) => x !== te).flatMap((x) => (x.r ?? []).filter(words).map((n) => n.t));
  const sum = (re) => rows.reduce((t, x) => t + num(re.exec(x)?.[1] ?? 0), 0);
  const room = (cse ? cses.reduce((t, n) => t + n.nc, 0) - sum(CSE_ROW) : 0) + (counted ? Math.max(0, ...te.r.map((n) => (words(n) && !n.ov && n.nc) || 0)) - sum(TE_ROW) : 0);
  const either = room >= sum(EITHER_ROW);
  const when = (n) => words(n) && ((counted && TE_ROW.test(n.t)) || (either && EITHER_ROW.test(n.t)) || (nse && NSE_ROW.test(n.t)) || (counted && cse && ANY_ROW.test(n.t)) || (cse && CSE_ROW.test(n.t)) || (counted && cse && nse && /\bCSE, NSE, or TE\b/.test(n.t)));
  const walk = (xs) => xs.map((x) => (x === te ? x : { ...x, r: (x.r ?? []).map((n) => (when(n) ? { t: n.t, info: 1 } : n)), l: walk(x.l ?? []) }));
  plan.req = walk(plan.req);
  return counted;
}

/** A major's Communication Requirement courses, from the BASc page's list ("Architectural Engineering:
 *  COMMST191/ENGL191"): none of them is a complementary studies elective. */
export function ucrCodes(lines) {
  const out = [];
  let on = false;
  for (const [, t, h] of lines ?? []) {
    if (/Undergraduate Communication Requirement/i.test(t)) on = true;
    else if (h) on = false;
    if (on) out.push(...codesOf(t).filter((c) => /^(?:COMMST|ENGL|SPCOM|EMLS)\d/.test(c)));
  }
  return uniq(out);
}

/**
 * One calendar year's plans, finished: Computer Science's breadth and depth grouped (and shared, in 2019–24), the
 * plans that waive it marked (wv), and Engineering's complementary studies rules given their lists. Changes the
 * plans in place; → what it did, for the build's log.
 *   linesOf(plan): the calendar's lines for a plan, as the calendar view has them (calendarview.mjs)
 *   cseLines: the older calendars' complementary studies page, as lines (2019–24); later, Lists A–D are in the
 *   BASc degree requirements plan
 */
export function finishYear(list, { linesOf, cseLines = null }) {
  const did = { waives: 0, shared: 0, cse: 0, te: 0 };
  const textOf = (p) => (linesOf(p) ?? []).map((l) => l[1]).join('\n');
  if (cseLines) {
    const before = list.filter((p) => p.req.some((s) => s.h === 'Elective breadth and depth')).length;
    shareCsBreadth(list, textOf);
    did.shared = list.filter((p) => p.req.some((s) => s.h === 'Elective breadth and depth')).length - before;
    did.onTop = onTopOf(list, textOf);
  }
  for (const p of list) {
    if (WAIVES_BD.test(textOf(p))) {
      p.wv = ['bd'];
      did.waives++;
    }
  }
  const basc = list.find((p) => p.t === 'Degree Requirements' && /Bachelor of Applied Science/i.test(p.n));
  const lists = cseLines ? cseListsFromLines(cseLines, ucrCodes(cseLines)) : basc ? cseListsFromSections(basc.req, ucrCodes(linesOf(basc))) : null;
  if (lists) {
    for (const p of list) {
      if (p.t === 'Degree Requirements') continue;
      const lines = linesOf(p);
      if (!(lines ?? []).some(([, t]) => /Complementary Studies|\bCSEs?\b/.test(t))) continue;
      if (withCse(p, lists, lines)) did.cse++;
    }
  }
  if (cseLines) {
    for (const p of list) if (/Engineering/.test(p.f ?? '') && withTe(p, linesOf(p))) did.te++;
    did.notes = list.filter((p) => fromNotes(p, linesOf(p))).length;
    // "One CSE" of a term that nothing else counts (Nanotechnology, to 2021–22): a course of any of the lists.
    if (lists) for (const p of list) if (p.t === 'Major' && /Engineering/.test(p.f ?? '')) p.req = p.req.map((s) => ({ ...s, r: (s.r ?? []).map((n) => (!n.r && !n.g && !n.info && !n.subj && /^One CSE$/.test(n.t ?? '') ? { ...cseRule('One course from List A, C, or D', lists), t: n.t } : n)) }));
  }
  return did;
}
