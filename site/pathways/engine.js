// uwloo.ca/pathways: the rules, with no DOM, so the build's tests can run them too.
//
// Requirement trees (programs) and requisite trees (courses) share one compact shape, written by
// scripts/lib/pathways.mjs from the calendar's rules:
//   {g: 'all'|'n', n, i: [nodes]}                       a group ("Complete 1 of the following")
//   {r: 'all'|'n'|'any'|'max'|'not'|'list', n, c: [codes]} a rule over listed courses
//   {t: text, lv, en, u, nc, subj, rg, min, pl, fa}     words: a level ("3A"), a plan to be enrolled in, or units
//                                                        or courses from the section's lists, subjects or faculties
//     one (sg): the courses share one subject ("all from any one of the following subject codes"; sg: slashed pairs
//     that count as one); fac: the faculties named ('art', 'sci'); nm: non-math courses; ls: a list given as ranges
//     ("Choose any course from the following: CS440-CS498"); dp: Computer Science's depth requirement, 'level' (1.5
//     units in a subject, du of them at level min or above) or 'chain' (three courses, each a prerequisite of the next);
//     cs: courses named beside ranges ("CS440-CS489, CS499T"); al: {u | nc, min}, "at least 2.0 units of which are
//     at the 300-level"; pl with subj: the lists or any course of the subject ("the list below or any PHYS course")
//     nrg: ranges a rule leaves out ("All HIST, except HIST 400-level courses"); cse: the complementary studies
//     lists it draws on ("ACD"); at: for a rule Pathways put in its own words, the calendar's line it comes from
//   {g, bd: 1, i}: Computer Science's breadth and depth, which a plan can waive (wv: ['bd'], the Bioinformatics
//   Specialization's "Elective breadth and depth requirements for the Computer Science major are waived")
//   A plan can also carry mu and nmu: its minimum units of math and of non-math courses.
// A program's requirements are sections: {h: heading, u: units, r: [nodes], l: [sections]}.
// A course is [title, units, prereq, coreq, antireq codes, [Fall, Winter, Spring] terms run lately, cross-listed,
// gone, antireq codes that count only once completed]: gone is 1 when it isn't in the current calendar.

export const UNIT = 0.5; // a usual course, for turning units into a number of courses
/** Units as the calendar writes them: "13.0", "0.5", "14.25". */
export const unitsText = (u) => (Number.isInteger(Math.round(u * 100) / 10) ? u.toFixed(1) : u.toFixed(2));
// The calendar's "math courses", as its own rules list them ("from the following subject codes: ACTSC, AMATH, CO, CS,
// MATBUS, MATH, PMATH, STAT"). Anything else is a non-math course, COMM and MTHEL too.
export const MATH_SUBJECTS = new Set(['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT']);

// ---------------- placeholders ----------------

// A cell can hold a placeholder for a course not picked yet: "PMATH4XX" is a PMATH course at the 400 level,
// "ECONXXX" an ECON course at any level, "ELECTIVE" any course. They count toward requirements in words
// ("3 PMATH courses at the 400-level"; an elective toward ones the grid can't check by subject, like "from the
// Faculty of Arts"), never toward a course named by its code. In a Map of planned courses the second and
// later copies of one are keyed "PMATH4XX#2", "PMATH4XX#3"…
export const isPlaceholder = (code) => /^[A-Z]{2,8}(?:\dXX|XXX)$/.test(code) || code === 'ELECTIVE';
export const baseCode = (key) => String(key).replace(/#\d+$/, '');
/** Whether a placeholder could be this course: an ELECTIVE any course, "MUSIC2XX" a MUSIC course at the 200
 *  level, "MUSICXXX" any MUSIC course. */
export function standsFor(ph, code) {
  if (!isPlaceholder(ph) || isPlaceholder(code)) return false;
  if (ph === 'ELECTIVE') return true;
  const c = /^([A-Z]{2,8})(\d)\d\d[A-Z]?$/.exec(code);
  return Boolean(c) && ph.slice(0, -3) === c[1] && (ph.at(-3) === 'X' || ph.at(-3) === c[2]);
}
/**
 * Whether an Elective placeholder can stand in for a rule in words: one the grid can't pin to a subject. A faculty's
 * courses, a list, any course at all, or an area that takes more than three subjects (a breadth requirement). The
 * checklist counts Electives toward these, and Fill in courses puts an Elective in for them, so the two agree.
 */
export const electiveFits = (n) => Boolean(n.fa) || !(n.subj?.length || n.rg?.length) || n.subj?.length > 3;
/** Adds a placeholder (or a course) to a Map of planned courses under a free key. */
export function addPlanned(map, code, value = { units: UNIT }) {
  let key = code;
  for (let n = 2; isPlaceholder(code) && map.has(key); n++) key = `${code}#${n}`;
  map.set(key, value);
  return key;
}
/** Subject and number: ECON101 → [ECON, 101]; PMATH4XX → [PMATH, 450] (some 400-level course); ECONXXX → [ECON, null]. */
function numbered(key) {
  const c = baseCode(key);
  const m = /^([A-Z]+)(\d)(\d\d|XX)/.exec(c) ?? /^([A-Z]+)(X)(XX)$/.exec(c);
  if (!m) return null;
  if (m[2] === 'X') return [m[1], null];
  return [m[1], m[3] === 'XX' ? Number(m[2]) * 100 + 50 : Number(m[2] + m[3])];
}
/** A course's (or placeholder's) year: 1 for 100-level…; electives and any-level placeholders fit any year. */
export const yearOf = (code) => {
  const n = numbered(code);
  return n?.[1] != null ? Math.floor(n[1] / 100) : 1;
};

// ---------------- terms and levels ----------------

const SEASON = { 1: 'Winter', 5: 'Spring', 9: 'Fall' };
export const seasonOf = (term) => ({ 1: 'W', 5: 'S', 9: 'F' })[String(term).slice(-1)];
export const termName = (term) => `${SEASON[String(term).slice(-1)]} ${1900 + Number(String(term).slice(0, 3))}`;
export const nextTerm = (term) => {
  const y = Number(String(term).slice(0, 3));
  const s = Number(String(term).slice(-1));
  return s === 9 ? `${y + 1}1` : `${y}${s + 4}`;
};

/** Rows [{kind: 'study'|'coop'|'off'}] → each study row's level: 1A, 1B, 2A, … 4B, 5A… */
export function levels(rows) {
  let n = 0;
  return rows.map((r) => {
    if (r.kind !== 'study') return null;
    const l = `${Math.floor(n / 2) + 1}${n % 2 ? 'B' : 'A'}`;
    n++;
    return l;
  });
}
const levelRank = (l) => (l ? (Number(l.slice(0, -1)) - 1) * 2 + (l.endsWith('B') ? 1 : 0) : -1);

/**
 * The grid with a new pattern of terms. rows: its rows ({k, c, g?, o?, lo?, stash?}); kinds: each term's new kind
 * ('s' study, 'c' co-op work term, 'o' off), one per term the grid is to have; start: the first row's term.
 * Terms before `fixed` (done) keep their own courses: one that stops being a study term sets them aside in its
 * stash, and gets them back when it's one again. From `fixed` on, study terms keep their courses in order (what was
 * planned for the k-th study term goes to the k-th) and work terms theirs (the second work term's PD course stays
 * with the second), with study terms added at the end so nothing planned is lost. same: as many study terms as
 * before (a study term made a work term adds one at the end, a work term made a study term takes an empty one off
 * it, never row `keep`). Added terms follow the pattern: no Spring study term when the terms to come have none.
 * → {rows, left, moved, aside}: left, courses with no term of their kind (work-term courses when there are fewer
 * work terms, ones an older grid had set aside) for the grid to place; moved, [{from, to}] for each study term's
 * courses that changed rows; aside, the done terms that set theirs aside.
 */
export function relayout(rows, kinds, { fixed = 0, same = false, start = null, keep = -1 } = {}) {
  const take = (r) => ({ c: [...(r?.c ?? [])], ...(r?.g ? { g: { ...r.g } } : {}), ...(r?.o ? { o: { ...r.o } } : {}), ...(r?.lo ? { lo: 1 } : {}) });
  const planned = (x) => Boolean(x?.c?.some(Boolean));
  const left = [];
  const out = (x) => x.c.forEach((code, j) => code && left.push({ code, ...(x.g?.[j] != null ? { g: x.g[j] } : {}), ...(x.o?.[j] ? { o: x.o[j] } : {}) }));
  const aside = [];
  const head = rows.slice(0, fixed).map((r, i) => {
    const k = kinds[i] ?? r.k;
    const stash = { ...(r.stash ?? {}) };
    if (k !== r.k) {
      if (planned(r)) {
        const { lo: _lo, ...kept } = take(r);
        stash[r.k] = kept;
        aside.push(i);
      }
      const back = stash[k];
      delete stash[k];
      return { k, ...(back ? take(back) : { c: [] }), ...(Object.keys(stash).length ? { stash } : {}) };
    }
    return { k, ...take(r), ...(Object.keys(stash).length ? { stash } : {}) };
  });
  const rest = rows.slice(fixed);
  const from = rest.flatMap((r, i) => (r.k === 's' ? [fixed + i] : []));
  const studies = rest.filter((r) => r.k === 's').map(take);
  const works = rest.filter((r) => r.k === 'c').map(take);
  // Courses an older grid set aside on a term still to come would stay hidden: they go back into the plan.
  for (const r of rest) for (const x of Object.values(r.stash ?? {})) if (planned(x)) out(x);
  let last = studies.length;
  while (last && !planned(studies[last - 1])) last--;
  const want = same ? Math.max(last, studies.length) : last;
  const K = kinds.slice(fixed);
  let n = K.filter((k) => k === 's').length;
  const termAt = (i) => {
    let t = start;
    for (let k = 0; k < i; k++) t = nextTerm(t);
    return t;
  };
  const noSpring = start != null && K.includes('s') && !K.some((k, i) => k === 's' && seasonOf(termAt(fixed + i)) === 'S');
  while (n < want) {
    if (noSpring && seasonOf(termAt(fixed + K.length)) === 'S') K.push('o');
    else {
      K.push('s');
      n++;
    }
  }
  if (same) {
    let cut = false;
    while (K.length && fixed + K.length - 1 > keep && ((K.at(-1) === 's' && n > want) || (K.at(-1) === 'o' && cut))) {
      if (K.pop() === 's') {
        n--;
        cut = true;
      }
    }
  }
  let s = 0;
  let w = 0;
  const moved = [];
  const made = K.map((k, i) => {
    if (k === 's') {
      const x = studies[s];
      if (planned(x) && from[s] !== fixed + i) moved.push({ from: from[s], to: fixed + i });
      s++;
      return x ? { k, ...x } : { k, c: [] };
    }
    if (k === 'c' && works[w]) {
      const { lo: _lo, ...x } = works[w++];
      return { k, ...x };
    }
    if (k === 'c') w++;
    return { k, c: [] };
  });
  works.slice(w).forEach(out);
  return { rows: [...head, ...made], left, moved, aside };
}

// ---------------- requisites ----------------

/**
 * Does a requisite tree hold? → true, false, or null (can't tell: "Enrolled in…" with no matching plan, or words).
 * have: codes counted as done (earlier terms; for corequisites, this term too). ctx: {level, plans, equiv, grades,
 * same}: same is the course's own term, for a prerequisite worded "Completed or concurrently enrolled in" (cc).
 */
export function holds(nodes, have, ctx = {}) {
  if (!nodes?.length) return true;
  return all(nodes.map((n) => holdsNode(n, have, ctx)));
}
const all = (vals) => (vals.includes(false) ? false : vals.includes(null) ? null : true);
const atLeast = (vals, n) => {
  const yes = vals.filter((v) => v === true).length;
  if (yes >= n) return true;
  return yes + vals.filter((v) => v === null).length >= n ? null : false;
};
const has = (have, code, ctx) => have.has(code) || (ctx.equiv?.get(code) ?? []).some((c) => have.has(c));
const lowGrade = (n, code, ctx) => Boolean(n.mg && ctx.grades?.has(code) && ctx.grades.get(code) < n.mg);

/**
 * "Corequisite is for H-Kinesiology students only", "The following prerequisites are applicable to students enrolled
 * in a Faculty of Mathematics program": are these plans the ones meant? → true, false, or null (no telling).
 */
const onlyFor = (text, plans) => (plans.length ? enrolled(text, plans) : null);

/** One program's rules offered as one of the choices: a way through for its students only. mine: are these plans theirs? */
const asChoice = (mine, value) => {
  if (mine === false) return false;
  const v = value();
  return mine ? v : v === false ? false : null;
};

function holdsNode(n, have, ctx) {
  if (n.g) {
    // A group for one program's students alone: it asks nothing of anyone else. With no plans picked, there's no
    // telling whose it is.
    if (n.only) {
      const mine = onlyFor(n.only, ctx.plans ?? []);
      if (mine === false) return true;
      const v = all(n.i.filter((c) => !c.only).map((c) => holdsNode(c, have, ctx)));
      return mine ? v : v === true ? true : null;
    }
    // Among choices, another program's rules aren't a way through (COMMST 228: COMMST 101, or for Mathematics
    // students one of COMMST 100, ENGL 109…): elsewhere they ask nothing of you.
    const vals = n.i.map((c) => (n.g === 'n' && c.g && c.only ? asChoice(onlyFor(c.only, ctx.plans ?? []), () => all(c.i.filter((x) => !x.only).map((x) => holdsNode(x, have, ctx)))) : holdsNode(c, have, ctx)));
    return n.g === 'n' ? atLeast(vals, n.n ?? 1) : all(vals);
  }
  if (n.r) {
    const got = (c) => has(have, c, ctx) || Boolean(n.cc && ctx.same && has(ctx.same, c, ctx));
    // "Earned a minimum grade of 60% in CS136": a grade below that doesn't count (no grade yet: assume it will).
    const hits = n.c.filter((c) => got(c) && !lowGrade(n, c, ctx)).length;
    if (n.r === 'all') return hits === n.c.length;
    if (n.r === 'n') return hits >= (n.n ?? 1);
    if (n.r === 'not') return hits === 0;
    return true; // any, max, list: nothing to fail
  }
  if (n.lv) return ctx.level ? levelRank(ctx.level) >= levelRank(n.lv) : null;
  // "Students must be in level 1A": that level exactly.
  if (n.lx) return ctx.level ? ctx.level === n.lx : null;
  if (n.en) {
    // A course the plans' own program names outright is theirs to take, whatever list it gives (ownCtx).
    const v = enrolled(n.en, ctx.plans ?? []);
    return v === false && ctx.own ? null : v;
  }
  return null;
}

// ---------------- who a course is for ----------------

// "Enrolled in …" on a prerequisite, and "Not open to students enrolled in …" on an antirequisite, against the plans
// someone picked. A census of the 2026–27 calendar (Nov 2026): 293 wordings on 1,966 prerequisites, 44 on 95
// antirequisites. Five in six are plain lists of plans ("H-Actuarial Science, JH-Actuarial Science, or Actuarial
// Science Minor"); the rest name a kind of program: "an Honours Mathematics program", "a program offered by the
// Faculties of Arts, Environment, or Health", "a BASc program", "an Honours program".
//
// A kind of program is about the degree someone is in, so only a major answers it. A Mathematics Minor doesn't make
// an Accounting student "enrolled in an Honours Mathematics program" (which is what STAT 231 asks), though it does
// answer a list that names the minor (ECON 372: "… or Actuarial Science Minor").
const FACULTIES = ['arts', 'engineering', 'environment', 'health', 'mathematics', 'science'];
const FACULTY = FACULTIES.join('|');
/** data.sf's keys, as the calendar words them. */
const FACULTY_OF_KEY = { art: 'arts', eng: 'engineering', env: 'environment', hea: 'health', mat: 'mathematics', sci: 'science' };
const DEGREE = { basc: 'bachelor of applied science', bmath: 'bachelor of mathematics', bcs: 'bachelor of computer science', bsc: 'bachelor of science', ba: 'bachelor of arts', bes: 'bachelor of environmental studies', bse: 'bachelor of software engineering' };
// A plan two faculties offer together says "Faculties of Arts and Mathematics". Its degree says which one its
// students sit in: Mathematical Economics comes as a BA and as a BMath. Computing and Financial Management's
// students are Mathematics students (the plan requires MATH 135, STAT 231 and CS 245, each for "an Honours
// Mathematics program"). The other faculty is left as "can't tell": MATH 135 lists Software Engineering beside
// "an Honours Mathematics program", so the calendar doesn't count it as one.
const DEGREE_FACULTY = {
  'bachelor of applied science': 'engineering',
  'bachelor of software engineering': 'engineering',
  'bachelor of mathematics': 'mathematics',
  'bachelor of computer science': 'mathematics',
  'bachelor of computing and financial management': 'mathematics',
  'bachelor of arts': 'arts',
  'bachelor of science': 'science',
  'bachelor of environmental studies': 'environment',
};
const DEG = `bachelor of [a-z]+(?: [a-z]+){0,3}?|${Object.keys(DEGREE).join('|')}`;
// A list's items stand between commas, semicolons and "or".
const LEAD = '(^|[,;]\\s*|\\bor\\s+)';
const AFTER = '(?=\\s*(?:[,;]|$|\\bor\\b))';
const SEP = '(?:\\s*,\\s*(?:or\\s+|and\\s+)?|\\s+(?:or|and)\\s+)';
const PREFIX = /^(?:jh|h|3g|4g)-/i;

const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const or3 = (vals) => (vals.includes(true) ? true : vals.includes(null) ? null : false);
const and3 = (a, b) => (a === false || b === false ? false : a === null || b === null ? null : true);
/** A plan that is someone's degree program: a major (Honours, Joint Honours, General, or one with no prefix). */
const isProgram = (p) => (p.type ? p.type === 'Major' : PREFIX.test(p.code ?? ''));
/** Honours? null for a major that doesn't say (Arts and Business goes with an Honours major). */
const isHonours = (p) => (/^(?:h|jh)-/i.test(p.code ?? '') || /\bHonours\b/.test(p.name ?? '') ? true : /^(?:3g|4g)-/i.test(p.code ?? '') || /\bGeneral\b|\bDoctor of\b/.test(p.name ?? '') ? false : null);
/** The degrees in a plan's name: "Computer Science (Bachelor of Computer Science - Honours)" → ['bachelor of computer science']. */
const degreesOf = (p) => [...String(p.name ?? '').matchAll(/\b((?:Bachelor|Doctor) of [A-Za-z ]+?)(?=\s*(?:[-,)]|$| and Bachelor\b))/g)].map((m) => m[1].toLowerCase());
/** Do these majors lead to one of the degrees? A major with none in its name ("Actuarial Science (Joint Honours)", Arts and Business) takes the other major's; alone, there's no telling. */
const haveDegree = (majors, wanted) => {
  const named = majors.map(degreesOf).filter((d) => d.length);
  return named.length ? named.some((mine) => mine.some((d) => wanted.includes(d))) : null;
};
/** Is a plan in one of these faculties? null when its faculty isn't named, or it's shared and the degree doesn't settle it. */
const inFaculty = (p, wanted) => {
  const named = FACULTIES.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(p.faculty ?? ''));
  if (!named.length) return null;
  if (named.length === 1 || named.every((w) => wanted.includes(w))) return wanted.includes(named[0]);
  if (!named.some((w) => wanted.includes(w))) return false;
  return degreesOf(p).some((d) => wanted.includes(DEGREE_FACULTY[d])) ? true : null;
};
const wordsIn = (text, re) => [...text.matchAll(new RegExp(`\\b(${re})\\b`, 'gi'))].map((m) => m[1].toLowerCase());
const degreesIn = (text) => text.split(new RegExp(SEP, 'i')).map((x) => x.trim().toLowerCase()).filter(Boolean).map((x) => DEGREE[x] ?? x);
/** A plan's name without its prefix, degree or punctuation: "H-Chemical Engineering" → "chemical engineering". */
const bareName = (x) => String(x ?? '').toLowerCase().replace(/\s*\([^()]*\)\s*$/, '').replace(/^(?:jh|h|3g|4g)-|^(?:joint )?honours /, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const bareCode = (x) => String(x ?? '').toLowerCase().replace(/^(?:jh|h|3g|4g)-|^(?:joint )?honours /, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const firstWord = (x) => bareName(x).split(' ')[0] ?? '';
const kindOfPlan = (x) => /\b(minor|option|specialization|diploma|certificate)\s*$/i.exec(String(x ?? '').replace(/\s*\([^()]*\)\s*$/, ''))?.[1].toLowerCase() ?? 'major';

// The kinds of program, each with how to answer it from someone's majors: true, false, or null (can't tell).
const some3 = (majors, test) => or3(majors.map(test));
const KINDS = [
  // "a Bachelor of Science program in the Faculty of Science"
  [`(?:an?\\s+)?(${DEG})\\s+programs?\\s+in\\s+(?:the\\s+)?faculty\\s+of\\s+(${FACULTY})`, (m, majors) => and3(haveDegree(majors, degreesIn(m[0])), some3(majors, (p) => inFaculty(p, [m[1].toLowerCase()])))],
  // "a program offered by Faculty of Engineering", "… the Faculties of Arts, Environment, or Health", "a program in
  // Faculties of Mathematics or Science", "a Faculty of Science program", "Faculty of Mathematics programs",
  // "Faculty of Arts or Faculty of Environment programs", "the Faculty of Mathematics", "an Honours Faculty of
  // Mathematics" (the last, Honours ones only)
  [`(?:an?\\s+)?(honours\\s+)?(?:programs?\\s+(?:offered\\s+by|in)\\s+)?(?:the\\s+)?facult(?:y|ies)\\s+of\\s+((?:${FACULTY})(?:${SEP}(?:(?:the\\s+)?faculty\\s+of\\s+)?(?:${FACULTY}))*)(?:\\s+programs?)?`, (m, majors) => some3(majors, (p) => and3(m[0] ? isHonours(p) : true, inFaculty(p, wordsIn(m[1], FACULTY))))],
  // "an Honours Mathematics program", "an Honours Science plan", "Honours Mathematics"
  [`(?:an?\\s+)?honours\\s+(${FACULTY})(?:\\s+(?:programs?|plans?))?`, (m, majors) => some3(majors, (p) => and3(isHonours(p), inFaculty(p, [m[0].toLowerCase()])))],
  // "an Honours program"
  ['an?\\s+honours\\s+(?:programs?|plans?)', (m, majors) => some3(majors, isHonours)],
  // "an Engineering program"
  [`an?\\s+(${FACULTY})\\s+programs?`, (m, majors) => some3(majors, (p) => inFaculty(p, [m[0].toLowerCase()]))],
  // "a BASc program", "Bachelor of Applied Science or Bachelor of Software Engineering", "Bachelor of Computer
  // Science or Bachelor of Mathematics programs"
  [`(?:an?\\s+)?((?:${DEG})(?:${SEP}(?:${DEG}))*)(?:\\s+programs?)?`, (m, majors) => haveDegree(majors, degreesIn(m[0]))],
  // "an undergraduate degree program"
  ['an?\\s+undergraduate\\s+degree\\s+programs?', () => true],
].map(([re, test]) => [new RegExp(`${LEAD}${re}${AFTER}`, 'gi'), test]);

const enrolMemo = new WeakMap();

/**
 * Is someone with these plans "enrolled in <text>"? → true, false, or null when there's no telling.
 *   plans: [{code, faculty, name, type}], with plans.codes (or codes): every plan in the calendar, by code and by
 *   name, which is how a list is read as plans and nothing else.
 * false needs a major among the plans: with only a minor picked, the degree isn't known yet. null is for what the
 * grid can't see ("a co-operative program", "Math/Business plans") and for a plan that may be one of yours under
 * another name (the calendar renames plans; someone following an older year has the old name).
 */
export function enrolled(text, plans, codes = plans?.codes) {
  if (!plans?.length || !text) return null;
  let memo = enrolMemo.get(plans);
  if (!memo) enrolMemo.set(plans, (memo = new Map()));
  if (memo.has(text)) return memo.get(text);
  const majors = plans.filter(isProgram);
  const plain = (x) => String(x ?? '').replace(/\s*\([^()]*\)\s*$/, '').toLowerCase();
  const mine = new Set(plans.flatMap((p) => [String(p.code ?? '').toLowerCase(), plain(p.name)]).filter(Boolean));
  const current = new Set((codes ?? []).map((c) => String(c).toLowerCase()));
  let rest = String(text).replace(/\s+/g, ' ').trim().replace(/^(?:students? (?:(?:who are )?enrolled )?in|enrolled in):? /i, '').replace(/\.$/, '');
  let yes = false;
  let unsure = false;
  // A listed plan that isn't one of yours may still be: when the two aren't both in this calendar and share a kind
  // and a first word ("Health Studies" is Health Sciences now).
  const maybeMine = (name, known) => plans.some((p) => !(known && current.has(String(p.code ?? '').toLowerCase())) && kindOfPlan(p.code) === kindOfPlan(name) && firstWord(p.code) && firstWord(p.code) === firstWord(name));
  // Kinds of program first, from the majors: a plan can be named "Mathematics" or "Science", and "the Faculties of
  // Engineering, Mathematics, or Science" isn't a list of those.
  for (const [re, test] of KINDS) {
    rest = rest.replace(re, (all, lead, ...m) => {
      const v = majors.length ? test(m, majors) : null;
      if (v === true) yes = true;
      else if (v === null) unsure = true;
      return `${lead}§`;
    });
  }
  // Plans by name, longest first, each only where it stands as a whole item of the list ("H-Applied Mathematics"
  // isn't in "H-Applied Mathematics with Scientific Computing"). "Honours X" and "Joint Honours X" are H-X and JH-X.
  const low = rest.toLowerCase();
  // ("Honours Mathematics" is the kind of program, never the plan H-Mathematics.)
  const kind = new RegExp(`^honours (?:${FACULTY})$`);
  const spelt = (c) => [c, c.replace(/^h-/, 'honours '), c.replace(/^jh-/, 'joint honours ')].filter((x, k, a) => a.indexOf(x) === k && !kind.test(x));
  const known = [...new Set([...current, ...mine])].flatMap((c) => spelt(c).map((w) => [w, c])).filter(([w]) => low.includes(w)).sort((a, b) => b[0].length - a[0].length);
  for (const [word, code] of known) {
    rest = rest.replace(new RegExp(`${LEAD}${escapeRe(word)}${AFTER}`, 'gi'), (all, lead) => {
      if (mine.has(code)) yes = true;
      else if (maybeMine(code, true)) unsure = true;
      return `${lead}§`;
    });
  }
  // What's left: names that aren't plans in this calendar (retired, renamed, or not a degree plan: "Make-up
  // Psychology", "Mathematics/BASE"), and wordings nothing above reads.
  for (const part of rest.split(/\s*[,;]\s*(?:or\s+)?|\s+or\s+/).map((x) => x.replace(/§/g, '').trim()).filter(Boolean)) {
    // A plan by its bare name: "Chemical Engineering" for H-Chemical Engineering. A code keeps its degree:
    // H-Psychology (BA) isn't "H-Psychology (BSc)".
    if (plans.some((p) => bareCode(p.code) === bareCode(part) || bareName(p.name) === bareCode(part))) yes = true;
    else if (/^(?:an?|the|any|all)\s|\b(?:programs?|plans?|students?|degrees?)\b/i.test(part) || maybeMine(part, false)) unsure = true;
  }
  const out = yes ? true : unsure || !majors.length ? null : false;
  memo.set(text, out);
  return out;
}

// A requisite tree, read for who it lets in and nothing else: courses, levels and words all count as met.
const whoNode = (n, plans) => {
  if (n.g) {
    const mine = n.only ? onlyFor(n.only, plans) : true;
    if (mine === false) return true;
    const vals = n.i.filter((c) => !c.only).map((c) => (n.g === 'n' && c.g && c.only ? asChoice(onlyFor(c.only, plans), () => all(c.i.filter((x) => !x.only).map((x) => whoNode(x, plans)))) : whoNode(c, plans)));
    const v = n.g === 'n' ? atLeast(vals, n.n ?? 1) : all(vals);
    return mine ? v : v === true ? true : null;
  }
  return n.en ? enrolled(n.en, plans) : true;
};
// The calendar's program pages and course pages are written apart, and now and then disagree: of the 2,413 courses
// 2026–27's 197 majors require by name (counted per major), 10 list other programs under "Enrolled in" (Biomedical Engineering requires
// MATH 117, which is for "H-Computer Engineering, H-Electrical Engineering, H-Nanotechnology Engineering, or
// H-Software Engineering"; Joint Honours Chemistry requires CHEM 121, which names the Honours plans). A program's
// students take what it requires, so for those courses a "no" becomes "can't tell" (plans.own: the courses the
// plans name outright; the page sets it). Specializations and minors have a few too: the Digital Hardware
// Specialization in Computer Science requires ECE 423, which is for Software Engineering or "a BASc program".
const isOwn = (code, plans) => Boolean(plans?.own?.has(code));
/** The ctx to read one course's requisites with. */
export const ownCtx = (code, ctx) => (isOwn(code, ctx.plans) ? { ...ctx, own: true } : ctx);
/**
 * The courses a program's requirements name outright: on a list that asks for all of it, not as one of a choice.
 * With courses and plans, also the options of a choice when every one of them is closed to these plans (the
 * Combinatorics and Optimization Minor's "MATH 135 or MATH 145", for an Accounting student): the program asks
 * for one, so one of them has to be open to its students.
 */
export function namedOutright(program, courses = null, plans = null) {
  const out = new Set();
  const shut = (c) => barred(c, courses, plans) || closedTo(c, courses, plans).length > 0;
  const choice = (codes) => {
    const real = codes.filter((c) => courses[c] && !courses[c][7]);
    if (real.length && real.every(shut)) for (const c of real) out.add(c);
  };
  const node = (n) => {
    if (n.g === 'all') n.i.forEach(node);
    else if (n.r === 'all') for (const c of n.c) out.add(c);
    else if (courses && plans?.length && n.r === 'n') choice(n.c);
    else if (courses && plans?.length && n.g === 'n') choice(n.i.flatMap(nodeCodes));
  };
  const section = (x) => {
    if (x.skip) return;
    (x.r ?? []).forEach(node);
    (x.l ?? []).forEach(section);
  };
  (program?.req ?? []).forEach(section);
  return out;
}
/**
 * Do a course's requisites keep these plans out whatever else is planned: is it for other programs' students?
 * (STAT 231, for someone in Accounting with a Mathematics Minor: "Enrolled in an Honours Mathematics program".)
 */
export const barred = (code, courses, plans) => Boolean(plans?.length) && !isOwn(code, plans) && all((Array.isArray(courses[code]?.[2]) ? courses[code][2] : []).map((n) => whoNode(n, plans))) === false;
/** The programs a requisite tree keeps a course for, as the calendar words them, when these plans aren't among them. */
export function barredFor(nodes, plans) {
  const out = new Set();
  const walk = (list) => {
    for (const n of list ?? []) {
      if (whoNode(n, plans) !== false) continue;
      if (n.g) walk(n.i.filter((c) => !c.only));
      else if (n.en) out.add(n.en);
    }
  };
  walk(Array.isArray(nodes) ? nodes : []);
  return [...out];
}

/** The "Not open to students enrolled in …" notes on a course ([9]) that these plans fall under. */
export function closedTo(code, courses, plans) {
  const notes = courses[code]?.[9];
  return notes?.length && plans?.length && !isOwn(code, plans) ? notes.filter((t) => enrolled(t, plans) === true) : [];
}

/**
 * Antirequisites the calendar gives to one group of students alone ([10]: [[who, codes]]; ACTSC 221's "The following
 * antirequisites are only for students in the Faculty of Mathematics"). Puts them on each course's list ([4]) for
 * the plans picked, and takes them off for plans they don't apply to. With no plans, or no telling, they stay.
 * → true when a list changed.
 */
const antiBase = new WeakMap();
export function antiFor(courses, plans) {
  let changed = false;
  for (const row of Object.values(courses)) {
    if (!row?.[10]?.length) continue;
    // The list without them, once: the data has them in it.
    if (!antiBase.has(row)) antiBase.set(row, (row[4] || []).filter((x) => !row[10].some(([, list]) => list.includes(x))));
    const extra = row[10].filter(([who]) => enrolled(who, plans ?? []) !== false).flatMap(([, list]) => list);
    const next = [...new Set([...antiBase.get(row), ...extra])];
    if (next.length !== (row[4] || []).length || next.some((x) => !(row[4] || []).includes(x))) {
      row[4] = next.length ? next : 0;
      changed = true;
    }
  }
  if (changed) overlapIndex.delete(courses);
  return changed;
}

/** Courses a requisite tree asks for (not the ones a "Not completed…" rule inside it rules out). */
export const needCodes = (nodes) => (Array.isArray(nodes) ? nodes : []).flatMap((n) => (n.g ? needCodes(n.i) : n.r && n.r !== 'not' ? n.c : []));

/** Courses an antirequisite tree rules out. */
export const antiCodes = (nodes) => (Array.isArray(nodes) ? nodes : []).flatMap((n) => (n.g ? antiCodes(n.i) : n.r ? n.c : []));

/** Courses a requisite tree names that aren't done: what to add first. */
export const missing = (nodes, have, ctx = {}) => why(nodes, have, ctx).codes;

/** Why a requisite tree fails: {codes: courses to add, level: 'nX' or higher needed, exact: levels it must be in,
 *  plans: ["H-Software Engineering"…]}. */
export function why(nodes, have, ctx = {}) {
  const codes = new Set();
  const groups = [];
  const low = [];
  let level = null;
  const exact = new Set();
  const plans = new Set();
  // "1 of: STAT 241; STAT 231 with 60%; SYDE 212 with 70%" is one choice, not three courses to take. The calendar
  // writes a choice one line per course to give each its own grade: 338 choices on 289 courses in 2026–27 (MATH
  // 136, STAT 230, STAT 331…), which used to read "needs STAT 241; STAT 231; SYDE 212".
  const oneEach = (n) => n.g === 'n' && (n.n ?? 1) === 1 && n.i.length > 1 && n.i.every((c) => c.r && ((c.r === 'all' && c.c.length === 1) || (c.r === 'n' && (c.n ?? 1) === 1)));
  const walk = (list) => {
    for (const n of list ?? []) {
      if (holdsNode(n, have, ctx) !== false) continue;
      if (oneEach(n)) {
        const miss = [...new Set(n.i.flatMap((c) => c.c))];
        for (const c of miss) codes.add(c);
        groups.push([miss]);
        for (const r of n.i) for (const c of r.c) if (lowGrade(r, c, ctx)) low.push({ code: c, need: r.mg, got: ctx.grades.get(c) });
      } else if (n.g) walk(n.only ? n.i.filter((c) => !c.only) : n.i);
      else if (n.r && n.r !== 'not') {
        // Each unmet list on its own: "one of MATH 128, 138, 148" and "one of MATH 136, 146" are both needed.
        const got = (c) => has(have, c, ctx) || Boolean(n.cc && ctx.same && has(ctx.same, c, ctx));
        const miss = n.c.filter((c) => !got(c) || lowGrade(n, c, ctx));
        for (const c of miss) codes.add(c);
        if (miss.length) groups.push(n.r === 'all' ? miss.map((c) => [c]) : [miss]);
        for (const c of miss) if (lowGrade(n, c, ctx)) low.push({ code: c, need: n.mg, got: ctx.grades.get(c) });
      }
      if (n.lv && (!level || levelRank(n.lv) > levelRank(level))) level = n.lv;
      if (n.lx) exact.add(n.lx);
      if (n.en) plans.add(n.en);
    }
  };
  walk(nodes);
  return { codes: [...codes], groups: groups.flat(), level, plans: [...plans], ...(exact.size ? { exact: [...exact] } : {}), ...(low.length ? { low } : {}) };
}

// ---------------- overrides ----------------
// A planner can't know what an advisor or instructor has agreed to, so a course can be marked as an override (shown
// yellow): its requisites stop counting as problems, and it can count as another course, toward plans and as a
// prerequisite ("MATH 117 counts as MATH 137"). What follows is what the university's own pages say about them:
// what each kind is called, who decides, and where each faculty says to ask. Only the stable parts are here (the
// pages change their contacts and dates), each with its page.

export const OVERRIDE_SRC = 'https://uwaterloo.ca/registrar/registering-courses/enrolment-error-messages';
export const OVERRIDE_FORM = 'https://uwaterloo.ca/the-centre/forms-and-official-documents/forms-undergraduate-students/course-override-form';
export const OVERRIDE_SELECTION_FORM = 'https://uwaterloo.ca/forms/undergraduate-studies/course-selection-override';
/** Where each faculty says to ask about overrides into its courses (linked from the Registrar's page), by data.sf's keys. */
export const FACULTY_OVERRIDES = {
  art: { name: 'Arts', url: 'https://uwaterloo.ca/arts/undergraduate/student-support/course-selection/enrolment-problems-and-course-overrides' },
  eng: { name: 'Engineering', url: 'https://uwaterloo.ca/engineering/undergraduate-students/getting-support/course-selection-enrolment' },
  env: { name: 'Environment', url: 'https://uwaterloo.ca/environment/undergraduate/current-students/env-academic-advising' },
  hea: { name: 'Health', url: OVERRIDE_SRC },
  mat: { name: 'Mathematics', url: 'https://uwaterloo.ca/math/undergraduate-studies/academics/course-selection-enrolment' },
  sci: { name: 'Science', url: 'https://uwaterloo.ca/science-undergraduate-office/academic-information/course-enrolment-resources/enrolment-problems-and-course-overrides' },
};
/**
 * The Registrar's enrolment errors a degree plan can run into, by the kind of problem a cell (or a term) has:
 * what Quest says, and who can override it. (Class limits, reserved seats and time conflicts are a term's business, not
 * a degree plan's; a course that takes consent to enrol says so on its card.)
 */
export const OVERRIDE_KINDS = {
  pre: { error: 'Requisites have not been met', how: 'the Course Override Form’s “Override Requisites” (the Course Selection Override Form during course selection), approved by the department or instructor offering the course' },
  anti: { error: 'Requisites have not been met', how: 'your academic advisor: an antirequisite has no box on the form' },
  load: { error: 'Term maximum exceeded', how: 'your academic advisor or faculty, who can override the unit load' },
  wt: { error: '', how: 'your academic advisor, who can say what your faculty allows on a work term' },
};
/**
 * Who to ask about overriding a problem with a course: {error, how, faculty: {name, url}, note}. kind: 'pre' (its
 * prerequisites, corequisites, level or program), 'anti', 'load' or 'wt'; fac: its subject's faculty (data.sf).
 */
export function overrideHelp(kind, code = '', fac = '') {
  const k = OVERRIDE_KINDS[kind] ?? OVERRIDE_KINDS.pre;
  const subject = /^[A-Z]+/.exec(code)?.[0] ?? '';
  // "Normally, requisite and capacity overrides for math courses are not permitted" (the Math faculty's page).
  const note = subject === 'MATH' && kind === 'pre' ? 'The Faculty of Mathematics says requisite overrides for MATH courses aren’t normally given.' : '';
  return { ...k, faculty: FACULTY_OVERRIDES[fac] ?? null, note, src: OVERRIDE_SRC };
}

/**
 * Courses as the engine sees them with "counts as" overrides: each pair [x, y] (x counts as y) makes the two one
 * course under either code, the way a cross-listing does (courses[code][6]), so x meets a requirement or a
 * prerequisite that names y. A code that isn't in the calendar (a transfer credit, another university's course) gets
 * a bare entry, marked gone so nothing offers it. The same object back when there are no pairs.
 */
export function aliasCourses(courses, pairs) {
  if (!pairs?.length) return courses;
  const out = { ...courses };
  const add = (a, b) => {
    const c = out[a] ? [...out[a]] : ['', UNIT, 0, 0, 0, [0, 0, 0], [], 1];
    c[6] = [...new Set([...(c[6] || []), b])];
    out[a] = c;
  };
  for (const [x, y] of pairs) {
    if (!x || !y || x === y) continue;
    add(baseCode(x), y);
    add(y, x); // under its own key in the grid ("MATH1XX#2", a second placeholder)
  }
  return out;
}
// ---------------- a saved or shared plan ----------------

// A link is something people send each other, and what it carries ends up in the page. Every field is checked for
// shape before it's used, whether it came from a link or from the browser's storage; anything the grid itself
// wouldn't have written is dropped (a course code is letters and digits, a plan is a slug, a grade is 0–100 or one
// of the transcript's marks…).
const CODE_OK = /^[A-Z][A-Z0-9]{1,11}$/;
const SLUG_OK = /^[a-z0-9][a-z0-9-]{0,119}$/;
const TICK_OK = /^[a-z0-9-]{1,120}:[\w.:|-]{1,80}$/; // "french-minor:0.2.1": a plan and a rule's place in it
const GRADE_MARKS = new Set(['CR', 'NCR', 'WD', 'WF', 'INC', 'AEG', 'DNW', 'FTC', 'IP', 'NMR', 'MM', 'UR']);
const isObj = (x) => x != null && typeof x === 'object' && !Array.isArray(x);
export const cleanCode = (x) => (typeof x === 'string' && CODE_OK.test(x) ? x : '');
const cleanGrade = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) || GRADE_MARKS.has(v);

/** Where a course is taken when it isn't at Waterloo, in a cell's override (away.js): "<school>:<its code there>". */
export const AWAY_OK = /^[a-z0-9-]{1,80}:[A-Z0-9.-]{1,24}$/;

/** One term's cells as the grid keeps them: {k, c, g?, o?, lo?, stash?}. A cell's o: {a: the course it counts as,
 *  w: 1 an override of its requisites, x: where it's taken when that isn't Waterloo, s: 1 a failed course cleared by a
 *  supplemental exam}. */
function cleanRow(r, slots, kind = null) {
  const k = kind ?? (['s', 'c', 'o'].includes(r?.k) ? r.k : 's');
  const c = (Array.isArray(r?.c) ? r.c : []).slice(0, slots).map(cleanCode);
  while (c.length && !c.at(-1)) c.pop();
  const out = { k, c };
  const g = {};
  for (const [j, v] of Object.entries(isObj(r?.g) ? r.g : {})) if (/^\d$/.test(j) && c[j] && cleanGrade(v)) g[j] = v;
  if (Object.keys(g).length) out.g = g;
  const o = {};
  for (const [j, v] of Object.entries(isObj(r?.o) ? r.o : {})) {
    if (!/^\d$/.test(j) || !c[j] || !isObj(v)) continue;
    const a = cleanCode(v.a);
    const x = typeof v.x === 'string' && AWAY_OK.test(v.x) ? v.x : '';
    // Cleared by a supplemental exam (s): only a failing mark can be, and it stays the mark.
    const sup = Boolean(v.s) && typeof g[j] === 'number' && g[j] < 50;
    if (v.w || a || x || sup) o[j] = { ...(a ? { a } : {}), ...(v.w ? { w: 1 } : {}), ...(x ? { x } : {}), ...(sup ? { s: 1 } : {}) };
  }
  if (Object.keys(o).length) out.o = o;
  if (r?.lo) out.lo = 1;
  // Courses set aside while the term is of another kind.
  if (kind == null && isObj(r?.stash)) {
    const stash = {};
    for (const key of ['s', 'c', 'o']) {
      if (!isObj(r.stash[key])) continue;
      const { k: _k, ...kept } = cleanRow(r.stash[key], slots, key);
      if (kept.c.length) stash[key] = kept;
    }
    if (Object.keys(stash).length) out.stash = stash;
  }
  return out;
}

/**
 * A saved or shared plan, checked field by field → the plan, or null when it isn't one. start is null when the
 * plan's isn't a term, and rows may be empty: the page fills those in. types: the kinds of plan a view can name.
 */
export function cleanState(s, { slots = 7, types = [] } = {}) {
  if (!isObj(s) || s.v !== 1 || !Array.isArray(s.rows)) return null;
  const text = (x, max = 120) => (typeof x === 'string' ? x.replace(/[<>"`]/g, '').slice(0, max) : '');
  const out = {
    v: 1,
    ...(s.wt ? { wt: 1 } : {}),
    ...(s.rv ? { rv: 1 } : {}),
    start: /^\d{3}[159]$/.test(String(s.start)) ? String(s.start) : null,
    rows: s.rows.slice(0, 60).map((r) => cleanRow(r, slots)),
    plans: [...new Set((Array.isArray(s.plans) ? s.plans : []).filter((x) => typeof x === 'string' && SLUG_OK.test(x)))].slice(0, 24),
    ticked: (Array.isArray(s.ticked) ? s.ticked : []).filter((x) => typeof x === 'string' && TICK_OK.test(x)).slice(0, 2000),
    cut: Number.isInteger(s.cut) && s.cut >= -1 && s.cut < 60 ? s.cut : -1,
    dir: types.includes(s.dir) ? s.dir : 'Minor',
  };
  if (s.exview === 'all' || s.exview === 'grad' || s.exview === 'deep' || types.includes(s.exview)) out.exview = s.exview;
  // Routes kept from Go deep: the goal in words, the courses it goes to (d) and all of them (c).
  const codes = (x, max) => [...new Set((Array.isArray(x) ? x : []).filter((c) => typeof c === 'string' && CODE_OK.test(c)))].slice(0, max);
  const routes = (Array.isArray(s.deep) ? s.deep : [])
    .filter(isObj)
    .map((x) => ({ q: text(x.q, 200), d: codes(x.d, 30), c: codes(x.c, 60) }))
    .filter((x) => x.q && x.c.length)
    .slice(-4);
  if (routes.length) out.deep = routes;
  // A later calendar than the start year's that the plans follow (the app checks it's one it has).
  if (Number.isInteger(s.cal) && s.cal >= 2000 && s.cal < 2200) out.cal = s.cal;
  if (s.exorder === 'fac' || s.exorder === 'near') out.exorder = s.exorder;
  if (text(s.exfac)) out.exfac = text(s.exfac);
  if (text(s.goal, 200)) out.goal = text(s.goal, 200);
  if (s.live === 0) out.live = 0;
  // Credits coming in, held before 1A: a result Waterloo gives credit for ({x: 'AP:calculus-bc'}, read by
  // credits.js as the program takes it) or a course ({c: 'MATH137'}, credit from another school).
  const seen = new Set();
  const pre = (Array.isArray(s.pre) ? s.pre : [])
    .filter(isObj)
    .map((e) => (typeof e.x === 'string' && /^[A-Z]{2,4}:[a-z0-9-]{1,60}$/.test(e.x) ? { x: e.x } : cleanCode(e.c) ? { c: e.c } : null))
    .filter((e) => e && !seen.has(e.x ?? e.c) && seen.add(e.x ?? e.c))
    .slice(0, 40);
  if (pre.length) out.pre = pre;
  // Streams switched on (an AFM student's Analytics Stream).
  const streams = [...new Set((Array.isArray(s.streams) ? s.streams : []).filter((x) => typeof x === 'string' && /^[a-z0-9-]{1,40}$/.test(x)))].slice(0, 8);
  if (streams.length) out.streams = streams;
  return out;
}

// ---------------- antirequisites ----------------

// An antirequisite runs one way. FR 152's "Not completed nor concurrently enrolled in FR 192A" stops FR 152 once
// FR 192A is done or in the same term. It says nothing about taking FR 192A afterwards: only FR 192A's own list
// could rule that out, and it doesn't (FR 152 is its prerequisite). About a third of the calendar's antirequisite
// listings aren't returned by the other course. A course's [4] is every course its list names; [8] the ones under
// "Not completed any of the following", which stop it only once they're done (the same term is allowed).

/** Does a's antirequisite list name b, or a course cross-listed with b? */
export function antiLists(a, b, courses) {
  const list = courses[a]?.[4];
  if (!list || !list.length || a === b) return false;
  return list.includes(b) || (courses[b]?.[6] ?? []).some((x) => x !== a && list.includes(x));
}

/** Does `later` build on `earlier`: do its prerequisites name it, directly or through a course or two between? */
export function buildsOn(later, earlier, courses, depth = 3) {
  const seen = new Set();
  const go = (code, d) => {
    if (seen.has(code)) return false;
    seen.add(code);
    const names = needCodes(courses[code]?.[2]); // every course its prerequisites ask for
    if (names.some((x) => x === earlier || (courses[x]?.[6] ?? []).includes(earlier))) return true;
    return d > 1 && names.some((x) => go(x, d - 1));
  };
  return later !== earlier && go(later, depth);
}

/**
 * Taking `second` in a later term than `first`:
 *   'bad'    second lists first, so it can't be taken once first is done;
 *   'check'  only first lists second, and second doesn't build on first: the calendar allows this order, but the
 *            two overlap (AE 104 then CIVE 104), so whether both count is worth asking;
 *   ''       nothing to say, which includes the usual sequence (FR 152 then FR 192A, CS 116 then CS 136).
 */
export function antiAfter(first, second, courses) {
  if (antiLists(second, first, courses)) return 'bad';
  if (antiLists(first, second, courses) && !buildsOn(second, first, courses)) return 'check';
  return '';
}

/** In the same term: does a's list stop it alongside b? ("Not completed any of the following" doesn't.) */
export function antiWith(a, b, courses) {
  if (!antiLists(a, b, courses)) return false;
  const done = courses[a]?.[8];
  if (!done?.length) return true;
  const strict = courses[a][4].filter((x) => !done.includes(x));
  return strict.includes(b) || (courses[b]?.[6] ?? []).some((x) => x !== a && strict.includes(x));
}

/**
 * What antirequisites say about a course where it sits. before: the courses in earlier terms; same: its own term's.
 * → {after: the ones that stop it because they're done, with: the ones that stop it in the same term,
 *    check: earlier ones that list it without being listed back or built on}.
 */
export function antiIssues(code, before, same, courses) {
  const out = { after: [], with: [], check: [] };
  for (const x of before) {
    if (x === code) continue;
    const v = antiAfter(x, code, courses);
    if (v === 'bad') out.after.push(x);
    else if (v === 'check') out.check.push(x);
  }
  for (const x of same) if (x !== code && !before.has(x) && antiWith(code, x, courses)) out.with.push(x);
  return out;
}

/**
 * Would putting `code` in a term clash with a course already in the grid, either way round? where: -1 when the
 * other course is in an earlier term, 0 the same term, 1 a later one. The next course of a sequence doesn't.
 */
export function antiClash(code, other, where, courses) {
  if (where < 0) return antiAfter(other, code, courses) !== '';
  if (where > 0) return antiAfter(code, other, courses) !== '';
  return antiLists(code, other, courses) || antiLists(other, code, courses);
}

/** courses → Map code → the codes that stand for it (cross-listings, and "counts as" pairs from aliasCourses). */
export const equivOf = (courses) => new Map(Object.entries(courses).filter(([, c]) => c[6]?.length).map(([k, c]) => [k, c[6]]));

// ---------------- what changed in the calendars ----------------

// data.json's `ch` (scripts/lib/changes.mjs): what changed in each calendar that a plan can feel, by the year the
// calendar took effect: {2026: {AVIA416: {u: [1, 0.5], l: ['GEOG416']}, GEOG416: {t: ['AVIA416']},
// GEOG281: {t: ['GDS281'], r: 1}, GDS281: {w: ['GEOG281']}, HIST299: {t: []}}}.
//   u: units [before, after]; l, g: cross-listed codes lost and gained;
//   t: the code left the calendar, for the codes its course carries on under (none: the course is gone), with
//      r: 1 when those are new codes for it (renumbered) and not listings it already had;
//   w: the codes a new code had before.
// A calendar takes effect in the Fall of its year, so a course taken before then is what the calendar before says.

/** The first term of the calendar that starts in a year, as a number: 2026 → 1269 (Fall 2026). */
export const fallOf = (year) => (Number(year) - 1900) * 10 + 9;
const changeYears = (ch) =>
  Object.keys(ch ?? {})
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

/**
 * One code's changes after the calendar of the year `since`, added up to today. null when nothing changed.
 * → {code,
 *    left: the year the code itself left the calendar, with
 *      now: [codes] what its course goes by today ([]: it's gone) and
 *      how: 'renumbered' (a new code) | 'listing' (one of its codes dropped, the others stay) | 'gone';
 *    units: [then, now]; lost, gained: [codes] cross-listings, of the course as it is today;
 *    when: {units, lost, gained}: the year of each}
 */
export function changesSince(ch, since, code) {
  const out = { code, when: {} };
  let cur = [code];
  let u = null;
  let any = false;
  const lost = new Set();
  const gained = new Set();
  for (const y of changeYears(ch)) {
    if (y <= since) continue;
    const step = ch[y];
    const next = new Set();
    const seen = new Set();
    const visit = (c) => {
      if (seen.has(c)) return;
      seen.add(c);
      const x = step[c];
      if (!x) {
        next.add(c);
        return;
      }
      any = true;
      if (x.t) {
        if (c === code) Object.assign(out, { left: y, how: x.t.length ? (x.r ? 'renumbered' : 'listing') : 'gone' });
        // What it carries on as, with whatever changed for that code in the same calendar.
        x.t.forEach(visit);
        return;
      }
      next.add(c);
      if (x.u) {
        u = [u?.[0] ?? x.u[0], x.u[1]];
        out.when.units = y;
      }
      for (const l of x.l ?? []) {
        if (!gained.delete(l)) lost.add(l);
        out.when.lost = y;
      }
      for (const g of x.g ?? []) {
        if (!lost.delete(g)) gained.add(g);
        out.when.gained = y;
      }
    };
    cur.forEach(visit);
    cur = [...next];
  }
  if (!any) return null;
  if (out.left != null) {
    out.now = cur.sort();
    if (!cur.length) out.how = 'gone';
  }
  if (u && Math.abs(u[0] - u[1]) > 1e-9) out.units = u;
  // Not news: the code asked about, and the codes it goes by now.
  for (const c of [code, ...cur]) {
    lost.delete(c);
    gained.delete(c);
  }
  if (lost.size) out.lost = [...lost].sort();
  if (gained.size) out.gained = [...gained].sort();
  return out.left != null || out.units || out.lost || out.gained ? out : null;
}

/**
 * Every code that left the calendars → {left: the year, now: [codes its course goes by today], how}. live(code):
 * whether a code is in today's calendar (a number given to another course later isn't the one that left).
 */
export function leavers(ch, live = () => false) {
  const out = new Map();
  for (const y of changeYears(ch)) {
    for (const [code, x] of Object.entries(ch[y])) {
      if (!x.t || out.has(code) || live(code)) continue;
      const r = changesSince(ch, y - 1, code);
      out.set(code, { left: r.left, now: r.now.filter((c) => c !== code), how: r.how });
    }
  }
  return out;
}

/**
 * A plan read with today's codes, in place: a course it names by a code that has left since is named by what it
 * goes by now (MSCI 211 in a 2023–24 plan is MSE 211; "AVIA 416 or GEOG 416" is AVIA 416), in its lists, in the
 * courses its rules in words leave out, and in its substitutions. Of a course that carries on under two codes, the
 * one in the old code's subject, else the first. gone: leavers(); courses: today's rows.
 * → {today's code: the code the plan's calendar wrote (the first, of two)}
 */
export function codesToday(program, gone, courses = {}) {
  const was = {};
  const subject = (c) => /^[A-Z]+/.exec(c)?.[0];
  const pick = (old) => {
    const now = (gone.get(old)?.now ?? []).filter((x) => courses[x] && !courses[x][7]);
    return now.find((x) => subject(x) === subject(old)) ?? now[0] ?? old;
  };
  const read = (codes) => {
    if (!Array.isArray(codes) || !codes.some((c) => gone.has(c))) return codes;
    return [
      ...new Set(
        codes.map((c) => {
          const to = pick(c);
          if (to !== c) was[to] ??= c;
          return to;
        }),
      ),
    ];
  };
  const walk = (ns) => {
    for (const n of ns ?? []) {
      if (n.i) walk(n.i);
      if (n.c) n.c = read(n.c);
      if (n.no) n.no = read(n.no);
      if (n.cs) n.cs = read(n.cs);
    }
  };
  const section = (x) => {
    walk(x.r);
    (x.l ?? []).forEach(section);
  };
  (program?.req ?? []).forEach(section);
  for (const s of program?.sub ?? []) {
    if (s.a) s.a = read(s.a);
    if (s.b) s.b = read(s.b);
  }
  return was;
}

/** What a course was worth in a term: `now` unless a later calendar changed its units. */
export function unitsAt(ch, code, term, now) {
  let u = now;
  for (const y of changeYears(ch).reverse()) {
    if (Number(term) >= fallOf(y)) break;
    if (ch[y][code]?.u) u = ch[y][code].u[0];
  }
  return u;
}

/** The codes a course also went by in a term and has lost since: taken then, it was those courses too. */
export function listedAt(ch, code, term) {
  const out = new Set();
  for (const y of changeYears(ch).reverse()) {
    if (Number(term) >= fallOf(y)) break;
    const x = ch[y][code];
    for (const l of x?.l ?? []) out.add(l);
    for (const g of x?.g ?? []) out.delete(g);
  }
  return [...out].sort();
}

/**
 * A change in words, the part that costs most first: ["worth 0.50 units from Fall 2026 (1.00 before)",
 * "no longer also GEOG 416"]. fmt: how a code is written; units: how a number of units is.
 */
export function changeWords(x, fmt = (c) => c, units = (n) => Number(n).toFixed(2)) {
  const names = (codes) => (codes.length <= 1 ? codes.map(fmt).join('') : `${codes.slice(0, -1).map(fmt).join(', ')} and ${fmt(codes.at(-1))}`);
  const out = [];
  if (x.how === 'gone') out.push(`left the calendar in Fall ${x.left}`);
  else if (x.how === 'renumbered') out.push(`now ${names(x.now)}, from Fall ${x.left}`);
  else if (x.how === 'listing') out.push(`dropped as a code from Fall ${x.left}: the course carries on as ${names(x.now)}`);
  if (x.units) out.push(`${x.now?.length ? 'now ' : ''}worth ${units(x.units[1])} units${x.now?.length ? '' : ` from Fall ${x.when.units}`} (${units(x.units[0])} before)`);
  if (x.lost) out.push(`no longer also ${names(x.lost)}`);
  if (x.gained) out.push(`now also ${names(x.gained)}`);
  return out;
}

// Courses the calendar treats as overlapping: antirequisites, either way round ("MATH 117, antirequisite of MATH
// 137"). Where one is asked for and you have the other is where overrides and substitutions are usually sought.
// A sequence isn't an overlap: FR 152 lists FR 192A only because you can't go back down a level.
const overlapIndex = new WeakMap();
function overlapMap(courses) {
  if (!overlapIndex.has(courses)) {
    const m = new Map();
    const add = (a, b) => {
      if (!m.has(a)) m.set(a, new Set());
      m.get(a).add(b);
    };
    for (const [k, c] of Object.entries(courses)) {
      for (const x of c[4] || []) {
        if (!(courses[x]?.[4] || []).includes(k) && (buildsOn(x, k, courses) || buildsOn(k, x, courses))) continue;
        add(k, x);
        add(x, k);
      }
    }
    overlapIndex.set(courses, m);
  }
  return overlapIndex.get(courses);
}
export const overlapsOf = (code, courses) => [...(overlapMap(courses).get(code) ?? [])];
export const overlap = (a, b, courses) => Boolean(overlapMap(courses).get(a)?.has(b));

/**
 * Where an override is usually sought: a course asked for (a prerequisite, a plan's requirement) that you don't have,
 * next to one you do have that overlaps it. wanted: codes asked for; have: codes you have (a Set or Map's keys).
 * → [{have, for}], each pair once.
 */
export function typicalFor(wanted, have, courses) {
  const mine = have instanceof Map ? [...have.keys()] : [...have];
  const out = [];
  for (const y of new Set(wanted)) {
    for (const x of overlapsOf(y, courses)) if (mine.includes(x) && !mine.includes(y)) out.push({ have: x, for: y });
  }
  return out;
}

// ---------------- what can go next ----------------

/**
 * What could go in a term, like the open nodes of a skill tree: courses not in the grid yet whose prerequisites the
 * terms before it meet, that run in its season, the most useful first. They come from what your plans still need
 * (need: Map code → [{k, kind, label}], kind 'required', 'choice' or 'words') and from what the courses before it
 * lead to (leads: code → codes that name it as a prerequisite).
 *   before: Set of codes in earlier terms; planned: Map of everything in the grid; season: 'F' | 'W' | 'S';
 *   year: the term's year (1 for 1A and 1B); fresh: codes from the study term just before, or just added.
 * → [{code, kind, k, label, opens: [needed courses it's a prerequisite of], by: [earlier courses it builds on],
 *     sure: false when a prerequisite names a plan the grid can't confirm}], best first.
 * Order: what a plan requires by name, then its choices, then courses that fit one of its rules in words, then
 * what the terms before have opened that no plan asks for; within each, the ones the term before just opened and
 * the ones that open the most of what's still needed, at the term's level.
 */
export function readyNow({ courses, planned, before, season, year = 1, level = null, plans = [], equiv, grades, faculty = {}, need = new Map(), leads = () => [], fresh = new Set(), limit = 24, row = null }) {
  const idx = 'FWS'.indexOf(season);
  const ctx = { level, plans, equiv, grades };
  const inGrid = (c) => planned.has(c) || (equiv?.get(c) ?? []).some((x) => planned.has(x));
  const by = new Map();
  for (const b of before) {
    if (isPlaceholder(baseCode(b))) continue;
    for (const k of leads(b)) by.set(k, [...(by.get(k) ?? []), b]);
  }
  // Antirequisites, by order (row: this term's place in the grid): not a course that one before it stops, that
  // would stop a later one, or that merely overlaps one. The next course of a sequence stays (FR 192A after FR 152).
  const clashes = (code) => {
    for (const [x, at] of planned) {
      const where = before.has(x) ? -1 : row == null || at?.row == null ? 0 : Math.sign(at.row - row);
      if (antiClash(code, x, where, courses)) return true;
    }
    return false;
  };
  const KIND = { required: 3, choice: 2, words: 1 };
  // The regular version before the advanced one, the one meant for your faculty before another's ("Calculus 2
  // for Honours Mathematics" before "… for the Sciences"), and arranged courses (a thesis, a reading course) last.
  const homes = homeFaculties(plans.map((p) => ({ faculty: p.faculty, type: p.type, code: p.code })));
  const fit = (title) => {
    const m = AUDIENCE.exec(title);
    return m && homes.size ? (homes.has(AUDIENCE_FACULTY[m[1].toLowerCase()]) ? 1 : -1) : 0;
  };
  const out = [];
  for (const code of new Set([...need.keys(), ...by.keys()])) {
    const c = courses[code];
    if (!c || c[7] || inGrid(code) || WORK_COURSE.test(code) || isPlaceholder(code)) continue;
    const sn = c[5] ?? [0, 0, 0];
    if (!(sn[0] + sn[1] + sn[2]) || (idx >= 0 && !sn[idx])) continue;
    if (clashes(code) || closedTo(code, courses, plans).length) continue;
    const ok = holds(c[2], before, ownCtx(code, ctx));
    if (ok === false) continue;
    const wants = need.get(code) ?? [];
    const top = [...wants].sort((a, b) => (KIND[b.kind] ?? 0) - (KIND[a.kind] ?? 0))[0];
    const kind = top?.kind ?? '';
    const cy = yearOf(code);
    // A course well past the term's year with nothing asking for it by name isn't "next".
    if (kind !== 'required' && cy > year + 1) continue;
    const built = (by.get(code) ?? []).filter((b) => !isPlaceholder(b));
    const opens = leads(code).filter((k) => need.has(k) && !inGrid(k) && courses[k] && !courses[k][7]);
    const score =
      (kind === 'required' ? 100 : kind === 'choice' ? 60 : kind === 'words' ? 35 : 0) +
      (built.some((b) => fresh.has(b)) ? 18 : built.length ? 8 : 0) +
      8 * Math.min(opens.length, 5) -
      14 * Math.max(0, cy - year) -
      5 * Math.max(0, year - cy) -
      (ok === null ? 6 : 0) -
      (secondChoice(code, courses, plans, faculty) ? 30 : 0) -
      (ARRANGED.test(c[0] ?? '') ? 40 : byConsent(courses, code) && kind !== 'required' ? 20 : 0) +
      10 * fit(c[0] ?? '');
    out.push({ code, kind, k: top?.k ?? null, label: top?.label ?? '', opens, by: built, sure: ok === true, score });
  }
  out.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code, 'en', { numeric: true }));
  return out.slice(0, limit);
}

// ---------------- programs ----------------

/**
 * How far a set of courses gets through a program. planned: Map code → {units}. ticked: Set of keys the person
 * marked done by hand (for requirements in words). → {need, have, rows: [...], used: Set, unknown}
 * need and have count courses (units ÷ 0.5); rows describe every requirement for the checklist; unknown is
 * true while a requirement in words isn't ticked (those aren't in need: they may not be a course).
 */
export function evaluate(program, planned, { ticked = new Set(), courses = {}, faculty = {}, waive = new Map() } = {}) {
  const used = new Set();
  const rows = [];
  // Trying a group's children one by one mustn't write rows: quiet > 0 while trying.
  let quiet = 0;
  const emit = (row) => {
    if (quiet) return -1;
    rows.push(row);
    return rows.length - 1;
  };
  const set = (at, need, have) => {
    if (at >= 0) Object.assign(rows[at], { need, have });
  };
  const unitsOf = (c) => courses[c]?.[1] ?? planned.get(c)?.units ?? UNIT;
  // A cross-listed course is one course under each of its codes (courses[code][6]): SOC 327 in the grid meets
  // "LS 327" and counts as an LS course. keyOf: the code it's planned under.
  const aliases = (c) => courses[baseCode(c)]?.[6] ?? [];
  const keyOf = (c) => (planned.has(c) ? c : aliases(c).find((a) => planned.has(a)) ?? null);
  // A course a rule requires by name is kept for that rule (held: its key → the list it's for), so a rule in
  // words that comes first (an elective list in an earlier section, "6.0 units of BIOL, CHEM… courses" ahead of the
  // required first-year pairs) doesn't take it. Inside a "one of" choice, a list is held only when what's planned
  // already meets it ("one of CO 351, CO 353", with CO 351 planned), and let go once the choice is made.
  const held = new Map();
  const free = (k, list = null) => !used.has(k) && (!held.has(k) || held.get(k) === list);
  const take = (codes, limit = Infinity, { overlay = false, perSubject = null, list = null } = {}) => {
    const got = [];
    const keys = new Set();
    const bySubj = new Map();
    for (const c of codes) {
      if (got.length >= limit) break;
      const k = keyOf(c);
      // "No more than two in the same subject": a course past that is left for another rule.
      // (An Elective placeholder has no subject to be capped by.)
      const subj = numbered(c)?.[0];
      if (perSubject && k && subj && (bySubj.get(subj) ?? 0) + unitsOf(k) > perSubject + 1e-9) continue;
      if (k && (overlay || free(k, list)) && !keys.has(k)) {
        bySubj.set(subj, (bySubj.get(subj) ?? 0) + unitsOf(k));
        got.push(c);
        keys.add(k);
      }
    }
    return got;
  };
  const markUsed = (got) => {
    for (const c of got) used.add(keyOf(c) ?? c);
  };
  // overlay: a rule that only checks a total ("8.0 units at the 200-level or above") counts courses other rules
  // use, and uses none. perSubject: at most that many units from one subject ("no more than 1.0 unit in the
  // same discipline").
  const takeUnits = (codes, units, { overlay = false, perSubject = null } = {}) => {
    const got = [];
    let sum = 0;
    const bySubj = new Map();
    for (const c of codes) {
      if (sum >= units - 1e-9) break;
      if (!planned.has(c) || (!overlay && !free(c))) continue;
      const subj = numbered(c)?.[0];
      if (perSubject && subj && (bySubj.get(subj) ?? 0) + unitsOf(c) > perSubject + 1e-9) continue;
      bySubj.set(subj, (bySubj.get(subj) ?? 0) + unitsOf(c));
      got.push(c);
      sum += unitsOf(c);
    }
    return { got, sum };
  };
  // Any subject at a level, or courses from outside a faculty ("also any course taken in another faculty"). PD
  // courses, work-term reports and work terms give no academic credit, so they're in neither.
  const anyPool = (n) =>
    [...planned.keys()].filter((c) => {
      const num = numbered(c)?.[1];
      return !WORK_COURSE.test(c) && (!n.min || (num != null && num >= n.min * 100)) && (!n.max || (num != null && num < (n.max + 1) * 100));
    });
  const otherFaculty = (fac) => [...planned.keys()].filter((c) => {
    const f = faculty[numbered(c)?.[0]];
    return f && f !== fac && !WORK_COURSE.test(c);
  });
  // A math course, or one cross-listed with one (which the calendar counts as math too).
  const isMath = (c) => [c, ...aliases(c)].some((x) => MATH_SUBJECTS.has(numbered(x)?.[0]));
  // A placeholder with a subject is a course of that subject (ENGL 1XX, a transfer credit, is a non-math course and
  // CS 4XX a math one); an Elective has none, so it's in neither.
  const nonMath = () => [...planned.keys()].filter((c) => numbered(c) && !WORK_COURSE.test(c) && !isMath(c));
  const math = () => [...planned.keys()].filter((c) => numbered(c) && !WORK_COURSE.test(c) && isMath(c));
  // "chosen from the Faculty of Arts", "from the following Faculties: Environment, Health, Science": the courses
  // whose subject is one of theirs, where the build knows each subject's faculty (it does when it has Open Data).
  const knowsFaculties = Object.keys(faculty).length > 0;
  const facultyPool = (facs) => [...planned.keys()].filter((c) => facs.includes(faculty[numbered(c)?.[0]]) && !WORK_COURSE.test(c) && !isMath(c));
  // Lowest levels first, so a rule that takes any level ("1.0 unit of CS") leaves the 300- and 400-level courses
  // for one that needs them ("0.5 unit of CS at the 300-level"), whatever terms they're in.
  const subjectPool = (n) => {
    const fits = (x) => {
      // "CS440-CS489, CS499T": a course named beside the ranges.
      if (n.cs?.includes(baseCode(x))) return true;
      const m = numbered(x);
      if (!m) return false;
      const [subj, num] = m;
      if (n.rg) return num != null && n.rg.some(([s, lo, hi]) => s === subj && num >= lo && num <= hi);
      if (!n.subj) return false;
      if (n.nrg?.some(([s, lo, hi]) => s === subj && num != null && num >= lo && num <= hi)) return false;
      // ("CHEM laboratory courses": those whose number ends in L.)
      if (n.lb && !isPlaceholder(baseCode(x)) && !/\dL$/.test(baseCode(x))) return false;
      // min: "at the 300-level or above"; max: "at the 100-level" names a level and none above it
      return n.subj.includes(subj) && (!n.min || (num != null && num >= n.min * 100)) && (!n.max || (num != null && num < (n.max + 1) * 100));
    };
    // (A placeholder of no level, ECON XXX, fits only a rule that takes any level: first of all.)
    const level = (c) => {
      const m = numbered(c);
      return m ? m[1] ?? -1 : 999;
    };
    const all = [...planned.keys()].filter((c) => [c, ...aliases(c)].some(fits)).sort((a, b) => level(a) - level(b));
    if (!n.one) return all;
    // "All from any one (and only one) of the following subject codes": the one subject with the most still free
    // to count, a slashed pair (BME/SYDE) being one subject.
    const groupOf = (s) => (n.sg ?? []).find((g) => g.includes(s))?.[0] ?? s;
    const by = new Map();
    for (const c of all) {
      if (!free(keyOf(c) ?? c)) continue;
      const g = groupOf(numbered([c, ...aliases(c)].find(fits))[0]);
      by.set(g, [...(by.get(g) ?? []), c]);
    }
    // How far a subject's courses get the rule, in its own measure (units or courses), short by what an "at least
    // one of which is at the 200-level" still misses.
    const amount = (c) => (n.u ? unitsOf(c) : 1);
    const size = (list) => list.reduce((s, c) => s + amount(c), 0);
    const reach = (list) => Math.min(n.u ?? n.nc, size(list)) - (n.al ? Math.max(0, atLevelWant(n) - size(list.filter((c) => atLevel(n, c)))) : 0);
    return [...by.values()].sort((a, b) => reach(b) - reach(a) || size(b) - size(a))[0] ?? [];
  };
  // "At least 2.0 units of which are at the 300- or 400-level", "at least one of which is at the 200-level": what
  // a rule wants from that level up, in its own measure, and whether a course is there.
  // (An Elective placeholder stands for a course that fits the rule, its level included.)
  const atLevel = (n, c) => baseCode(c) === 'ELECTIVE' || (numbered(c)?.[1] ?? 0) >= n.al.min * 100;
  const atLevelWant = (n) => (n.u ? n.al.u ?? n.al.nc * UNIT : n.al.nc ?? Math.round(n.al.u / UNIT));
  /** A rule's courses with enough of that level first, so the rest of the rule is filled around them. */
  const levelFirst = (n, codes) => {
    const lead = [];
    let sum = 0;
    for (const c of codes) {
      if (sum >= atLevelWant(n) - 1e-9) break;
      const k = keyOf(c);
      if (!k || (!n.ov && !free(k)) || !atLevel(n, c) || lead.includes(c)) continue;
      lead.push(c);
      sum += n.u ? unitsOf(c) : 1;
    }
    return [...lead, ...codes.filter((c) => !lead.includes(c))];
  };
  // Computer Science's depth requirement, either way: 1.5 units in one non-math subject with 0.5 unit of it at the
  // 300-level or higher, or three courses in one subject where each is a prerequisite of the next. Both look at
  // courses other rules count too, so they add nothing to the number of courses a plan names; an unmet one shows
  // in its own line, and as the "+" beside that number.
  const prereqOf = (c) => new Set(needCodes(courses[baseCode(c)]?.[2]).flatMap((p) => [p, ...aliases(p)]));
  const chainFrom = (c, list, seen = new Set([c])) => {
    let best = [c];
    for (const next of list) {
      if (seen.has(next) || ![c, ...aliases(c)].some((x) => prereqOf(next).has(baseCode(x)))) continue;
      const rest = chainFrom(next, list, new Set([...seen, next]));
      if (rest.length + 1 > best.length) best = [c, ...rest];
    }
    return best;
  };
  const depthNode = (n, key, depth) => {
    const bySubj = new Map();
    for (const c of nonMath()) bySubj.set(numbered(c)[0], [...(bySubj.get(numbered(c)[0]) ?? []), c]);
    let best = { got: [], sum: 0 };
    for (const list of bySubj.values()) {
      let got = [];
      let sum = 0;
      if (n.dp === 'chain') {
        got = list.map((c) => chainFrom(c, list)).sort((a, b) => b.length - a.length)[0].slice(0, Math.round(n.u / UNIT));
        sum = Math.min(n.u, got.reduce((s, c) => s + unitsOf(c), 0));
      } else {
        // The courses at the level first; without enough of those the rest can't finish it.
        const senior = list.filter((c) => numbered(c)[1] >= n.min * 100).sort((a, b) => numbered(a)[1] - numbered(b)[1]);
        const others = list.filter((c) => !senior.includes(c)).sort((a, b) => numbered(b)[1] - numbered(a)[1]);
        let high = 0;
        for (const c of [...senior, ...others]) {
          if (sum >= n.u - 1e-9) break;
          got.push(c);
          sum += unitsOf(c);
          if (senior.includes(c)) high += unitsOf(c);
        }
        sum = Math.min(n.u, sum, n.u - Math.max(0, (n.du ?? 0) - high));
      }
      if (sum > best.sum + 1e-9) best = { got, sum };
    }
    emit({ key, depth, kind: 'units', text: n.t, units: n.u, sum: best.sum, got: best.got, ra: readAs(n), ...(n.at ? { at: n.at } : {}) });
    return { need: 0, have: 0, unknown: best.sum < n.u - 1e-9 };
  };
  const electives = () => [...planned.keys()].filter((c) => baseCode(c) === 'ELECTIVE');
  // For a plan's stated total ("Complete a total of 4.0 units"): how far the courses its rules require by name are
  // from half a unit each (a 1.0-unit course is two, a 0.25-unit lab half of one), and how many courses its rules to
  // tick by hand ask for. Counted while rows are being written, not while a group's choices are being tried.
  let offHalf = 0;
  let byHand = 0;

  // One requirement node → {need, have, got, unknown}. Groups take their best children.
  const node = (n, key, depth, pool) => {
    // Waived by another plan the student has: said, and asking for nothing.
    if (n.bd && waive.has('bd')) {
      emit({ key, depth, kind: 'info', text: `Elective breadth and depth: waived, as ${waive.get('bd')} says` });
      return { need: 0, have: 0, unknown: false };
    }
    if (n.g) {
      const kids = n.i.map((c, j) => ({ c, j }));
      if (n.g === 'n') {
        // Try each child on a copy, keep the n that are furthest along.
        quiet++;
        const trial = kids.map(({ c, j }) => {
          const saved = new Set(used);
          const r = node(c, `${key}.${j}`, depth + 1, pool);
          used.clear();
          for (const u of saved) used.add(u);
          return { c, j, r, gap: r.need - r.have };
        });
        quiet--;
        const pick = trial.sort((a, b) => a.gap - b.gap || b.r.have - a.r.have).slice(0, n.n ?? 1);
        let need = 0;
        let have = 0;
        let unknown = false;
        const at = emit({ key, depth, kind: 'group', text: `${n.n ?? 1} of the following` });
        for (const { c, j } of pick.sort((a, b) => a.j - b.j)) {
          const r = node(c, `${key}.${j}`, depth + 1, pool);
          need += r.need;
          have += r.have;
          unknown ||= r.unknown;
        }
        if (!quiet) for (const [k, v] of held) if (n.i.includes(v)) held.delete(k);
        set(at, need, have);
        return { need, have, unknown };
      }
      const at = emit({ key, depth, kind: 'group', text: 'All of the following' });
      let need = 0;
      let have = 0;
      let unknown = false;
      // A choice among courses named by code ("2 of: CHEM 120 with its lab and CHEM 123 with its; PHYS 111 …") is
      // settled before the rules in words beside it, so "6.0 units of BIOL, CHEM, PHYS courses" on the line above
      // doesn't take its courses first. The rows stay in the calendar's order.
      const parts = new Map();
      for (const { c, j } of [...kids].sort((a, b) => Number(!namesCourses(a.c)) - Number(!namesCourses(b.c)))) {
        const from = rows.length;
        const r = node(c, `${key}.${j}`, depth + 1, pool);
        if (!quiet) parts.set(j, rows.splice(from));
        need += r.need;
        have += r.have;
        unknown ||= r.unknown;
      }
      if (!quiet) for (const { j } of kids) rows.push(...(parts.get(j) ?? []));
      set(at, need, have);
      return { need, have, unknown };
    }
    if (n.r) {
      if (n.r === 'all' || n.r === 'n') {
        const want = n.r === 'all' ? n.c.length : Math.max(1, Math.round(n.n ?? 1));
        const got = take(n.c, want, { list: n });
        markUsed(got);
        if (!quiet) for (const [k, v] of held) if (v === n) held.delete(k);
        emit({ key, depth, kind: n.r, want, got, codes: n.c, n: n.n });
        if (!quiet && n.r === 'all') for (const c of n.c) offHalf += (courses[c]?.[1] ?? UNIT) / UNIT - 1;
        return { need: want, have: got.length, unknown: false };
      }
      if (n.r === 'not') {
        const bad = n.c.filter((c) => keyOf(c));
        emit({ key, depth, kind: 'not', codes: n.c, bad });
        return { need: 0, have: 0, unknown: false };
      }
      if (n.r === 'max') {
        const in_ = n.c.filter((c) => keyOf(c));
        emit({ key, depth, kind: 'max', codes: n.c, n: n.n, got: in_, over: in_.length > (n.n ?? Infinity) });
        return { need: 0, have: 0, unknown: false };
      }
      // any / list: the codes others draw on (a quantity in words picks from them).
      emit({ key, depth, kind: 'list', codes: n.c, got: n.c.filter((c) => keyOf(c)) });
      return { need: 0, have: 0, unknown: false };
    }
    // Words.
    if (n.info || n.ls) {
      emit({ key, depth, kind: 'info', text: n.t });
      return { need: 0, have: 0, unknown: false };
    }
    if (n.dp) return depthNode(n, key, depth);
    if (n.u || n.nc) {
      let codes = n.any ? anyPool(n) : n.subj || n.rg ? subjectPool(n) : n.pl ? pool(n) : n.nm ? nonMath() : null;
      // "From the list of courses below or any PHYS course": the lists, and the subject.
      if (n.pl && (n.subj || n.rg)) codes = [...new Set([...pool(n), ...codes])];
      // "2 additional approved courses at the 300-level or above": the listed courses at that level.
      else if (n.pl && codes && (n.min || n.max)) {
        codes = codes.filter((c) => {
          const num = numbered(c)?.[1];
          return num != null && (!n.min || num >= n.min * 100) && (!n.max || num < (n.max + 1) * 100);
        });
      }
      if (n.fac && knowsFaculties) codes = [...new Set([...(codes ?? []), ...facultyPool(n.fac)])];
      if (n.of) codes = [...new Set([...(codes ?? []), ...otherFaculty(n.of)])];
      if (codes && (n.no || n.nos)) codes = codes.filter((c) => !(n.no ?? []).includes(baseCode(c)) && !(n.nos ?? []).includes(numbered(c)?.[0]));
      // Elective placeholders stand in for what the grid can't check by subject: "from the Faculty of Arts",
      // "approved electives", "from List 1", a breadth area of many subjects. They go last, after real courses.
      if (electiveFits(n)) {
        const w = electives();
        if (w.length) codes = [...(codes ?? []), ...w];
      }
      // A rule that points at a list with its own count: the courses that list has, and no ask of its own.
      if (n.pl && codes?.length && pool.ref?.(n)) {
        const want = n.nc ?? Math.round(n.u / UNIT);
        const got = take(codes, want, { overlay: true });
        emit({ key, depth, kind: 'count', text: n.t, want, got, ref: true, ra: readAs(n, { faculties: knowsFaculties }) });
        return { need: 0, have: 0, unknown: false };
      }
      if (codes?.length || n.subj || n.rg || n.any || n.nm || (n.fac && knowsFaculties)) {
        if (n.al) codes = levelFirst(n, codes ?? []);
        if (n.u) {
          const taken = takeUnits(codes ?? [], n.u, { overlay: n.ov, perSubject: n.ms });
          const { got } = taken;
          // Short of the level it asks some of them to be at, the rule is short by as much.
          const sum = n.al ? Math.max(0, Math.min(taken.sum, n.u - Math.max(0, atLevelWant(n) - got.filter((c) => atLevel(n, c)).reduce((s, c) => s + unitsOf(c), 0)))) : taken.sum;
          if (!n.ov) for (const c of got) used.add(c);
          emit({ key, depth, kind: 'units', text: n.t, units: n.u, sum, got, ra: readAs(n, { faculties: knowsFaculties }), ...(n.at ? { at: n.at } : {}) });
          // "A total of 5.0 units of non-math courses satisfying the Breadth and Depth Requirement": a total over
          // courses the lines under it count one by one, so it adds none of its own.
          // (Any total over other rules' courses: "a minimum of 8.0 units at the 200-level or above".)
          if (n.ov) return { need: 0, have: 0, unknown: sum < n.u - 1e-9 };
          return { need: Math.round(n.u / UNIT), have: Math.min(Math.round(n.u / UNIT), Math.round(sum / UNIT)), unknown: false };
        }
        let got = take(codes, n.nc, { overlay: n.ov, perSubject: n.ms });
        // (As above: room is left for the courses at the level that are still missing.)
        if (n.al) got = got.slice(0, Math.max(0, n.nc - Math.max(0, atLevelWant(n) - got.filter((c) => atLevel(n, c)).length)));
        emit({ key, depth, kind: 'count', text: n.t, want: n.nc, got, ra: readAs(n, { faculties: knowsFaculties }), ...(n.at ? { at: n.at } : {}) });
        // "10 math courses … (including any taken to satisfy the above requirements)": a total over courses the
        // rules above count, so it uses none and adds none.
        if (n.ov) return { need: 0, have: 0, unknown: got.length < n.nc };
        markUsed(got);
        return { need: n.nc, have: got.length, unknown: false };
      }
    }
    // Words the grid can't check: ticked by hand, and not counted as courses.
    const done = ticked.has(`${program.s}:${key}`);
    emit({ key, depth, kind: 'text', text: n.t, done, tick: `${program.s}:${key}` });
    if (!quiet && !n.ov && (n.u || n.nc)) byHand += n.nc ?? Math.round(n.u / UNIT);
    return { need: 0, have: 0, unknown: !done };
  };

  {
    const lists = [];
    const isList = (n) => n.r === 'all' || n.r === 'n';
    const walk = (ns) => {
      for (const n of ns ?? []) {
        if (n.g === 'all') walk(n.i);
        else if (n.g === 'n') for (const c of n.i) isList(c) && lists.push({ n: c, group: n });
        else if (isList(n)) lists.push({ n, group: null });
      }
    };
    const within = (x) => {
      if (x.skip) return;
      walk(x.r);
      (x.l ?? []).forEach(within);
    };
    (program.req ?? []).forEach(within);
    // Courses a list requires outright first, then the narrowest choices ("1 of these 2" before "4 of these 12"),
    // so what's still short is the choice with the most left to pick from.
    const want = (n) => (n.r === 'all' ? n.c.length : Math.max(1, Math.round(n.n ?? 1)));
    const slack = (n) => (n.r === 'all' ? -1 : n.c.length - want(n));
    const chosen = new Map();
    for (const { n, group } of lists.map((x, i) => ({ ...x, i, k: slack(x.n) })).sort((a, b) => a.k - b.k || a.i - b.i)) {
      const mine = [];
      for (const c of n.c) {
        if (mine.length >= want(n)) break;
        const key = keyOf(c);
        if (key && !held.has(key) && !mine.includes(key)) mine.push(key);
      }
      if (group) {
        // One of a choice's lists: only if it's met as things stand, and only as many lists as the choice takes.
        if (mine.length < want(n) || (chosen.get(group) ?? 0) >= (group.n ?? 1)) continue;
        chosen.set(group, (chosen.get(group) ?? 0) + 1);
      }
      for (const key of mine) held.set(key, n);
    }
  }
  let need = 0;
  let have = 0;
  let unknown = false;
  const section = (s, key, depth) => {
    if (s.skip) return { need: 0, have: 0, unknown: false };
    const at = emit({ key, depth, kind: 'heading', text: s.h, units: s.u });
    // What a rule in words draws from: the lists its words name, or its section's ("Choose any of the following",
    // List 1, List 2…); with a list given as a range ("CS440-CS498"), the planned courses in it.
    const lists = (n) => {
      const { codes, ranges } = listFrom(program, s, n.t);
      if (!ranges.length) return codes;
      return [...codes, ...[...planned.keys()].filter((c) => {
        const [subj, num] = numbered(c) ?? [];
        return num != null && ranges.some(([sj, lo, hi]) => sj === subj && num >= lo && num <= hi);
      })];
    };
    let sNeed = 0;
    let sHave = 0;
    // Required courses first, so a course counts where it must before it fills an elective.
    const order = (s.r ?? []).map((n, j) => ({ n, j })).sort((a, b) => rank(a.n) - rank(b.n));
    // Of a subject's rules by level, the narrowest first: "2.5 units of 400-level GEOG" before "1.0 unit of 300- or
    // 400-level GEOG", whichever the calendar lists first, so the second doesn't take what only the first can't
    // do without.
    const levelRule = (n) => (!n.g && !n.r && n.min && n.subj?.length && !n.ov && !n.pl && !n.al ? n.subj.join(' ') : null);
    const span = (n) => (n.max ?? 9) - n.min;
    for (const k of new Set(order.map((x) => levelRule(x.n)).filter(Boolean))) {
      const at = order.flatMap((x, i) => (levelRule(x.n) === k ? [i] : []));
      const by = at.map((i) => order[i]).sort((a, b) => span(a.n) - span(b.n) || a.j - b.j);
      at.forEach((i, x) => (order[i] = by[x]));
    }
    // "1.0 unit Mathematics from:" and the list right after it: that rule draws on its own list, not on the other
    // lists of the section ("0.5 unit Computer Science from:" and its list).
    // (Its list can be in runs, around a pair of cross-listed courses: "CS 360, CS 365", "CS 371/AMATH 242", "CS 442 …".)
    const own = (j) => {
      const n = s.r[j];
      if (!n || n.g || n.r || !n.t || !n.pl || !(s.r[j + 1]?.r === 'list' || s.r[j + 1]?.r === 'any')) return null;
      const c = [];
      for (let k = j + 1; k < s.r.length && s.r[k].r && s.r[k].r !== 'not'; k++) if (s.r[k].r === 'list' || s.r[k].r === 'any') c.push(...s.r[k].c);
      return c;
    };
    lists.ref = (n) => listFrom(program, s, n.t).ref;
    // "Complete a total of 6 Technical Electives." over List 1 ("Complete 4 of the following") and List 2: a total
    // over the section's lists. What the lists ask for is part of it; only the rest is more to take, from any of them.
    const sums = (n) => !n.g && !n.r && n.pl && !n.subj && !n.rg && !n.ov && !n.info && (n.nc || n.u) && (s.l ?? []).some((l) => !listOnly(l));
    const totals = [];
    for (const { n, j } of order) {
      if (sums(n)) {
        totals.push({ n, at: emit({ key: `${key}.${j}`, depth: depth + 1, kind: 'count', text: n.t, want: n.nc ?? Math.round(n.u / UNIT), got: [], sum: true, more: 0, ra: readAs(n, { faculties: knowsFaculties }) }) });
        continue;
      }
      const mine = own(j);
      const r = node(n, `${key}.${j}`, depth + 1, mine ? Object.assign(() => mine, { ref: () => false }) : lists);
      sNeed += r.need;
      sHave += r.have;
      unknown ||= r.unknown;
    }
    const before = new Set(used);
    let inLists = 0;
    for (const [j, l] of (s.l ?? []).entries()) {
      const r = section(l, `${key}.l${j}`, depth + 1);
      sNeed += r.need;
      sHave += r.have;
      inLists += r.need;
    }
    for (const { n, at: row } of totals) {
      const want = n.nc ?? Math.round(n.u / UNIT);
      const extra = Math.max(0, want - inLists);
      const got = take([...lists(n), ...electives()], extra);
      markUsed(got);
      sNeed += extra;
      sHave += got.length;
      if (row >= 0) Object.assign(rows[row], { got: [...[...used].filter((c) => !before.has(c) && !got.includes(c)), ...got].slice(0, want), more: extra - got.length });
    }
    set(at, sNeed, sHave);
    return { need: sNeed, have: sHave };
  };
  for (const [j, s] of (program.req ?? []).entries()) {
    const r = section(s, `s${j}`, 0);
    need += r.need;
    have += r.have;
  }
  // A Mathematics plan's minimums, from its graduation requirements: "a minimum of 13.0 units of math courses",
  // "a minimum of 5.0 units of non-math courses". Totals over courses the rules above count, so they add none.
  for (const [key, min, list, what] of [
    ['math', program.mu, math(), 'math courses'],
    ['nonmath', program.nmu, nonMath(), 'non-math courses'],
  ]) {
    if (!min) continue;
    const { got, sum } = takeUnits(list, min, { overlay: true });
    emit({ key, depth: 0, kind: 'units', text: `A minimum of ${unitsText(min)} units of ${what}`, units: min, sum, got });
    if (sum < min - 1e-9) unknown = true;
  }
  // The program's total. "4.0 units of GSJ courses" is counted by subject: {u, subj}, with pl for "…and approved
  // courses" (any course the plan lists), fac for "in the Faculty of Arts", cap for "no more than 2.0 units of ENVS
  // courses". A cross-listed course counts under any of its codes.
  const named = () => new Set((program.req ?? []).flatMap(sectionCodes));
  const forms = (c) => [baseCode(c), ...aliases(c)];
  if (program.tsub && (program.tsub.subj?.length || (program.tsub.fac && knowsFaculties))) {
    const { u, subj = [], pl, fac, cap } = program.tsub;
    const listed = pl ? named() : null;
    // (An Elective stands in for a course of a faculty, as it does for a rule that names one.)
    const fits = (c) => !WORK_COURSE.test(c) && ((fac && baseCode(c) === 'ELECTIVE') || forms(c).some((x) => subj.includes(numbered(x)?.[0]) || listed?.has(x) || (fac && knowsFaculties && fac.includes(faculty[numbered(x)?.[0]]))));
    const capped = new Map();
    const got = [...planned.keys()].filter(fits).filter((c) => {
      const lim = cap?.[numbered(c)?.[0]];
      if (lim == null) return true;
      const so = capped.get(numbered(c)[0]) ?? 0;
      if (so + unitsOf(c) > lim + 1e-9) return false;
      capped.set(numbered(c)[0], so + unitsOf(c));
      return true;
    });
    const sum = got.reduce((t, c) => t + unitsOf(c), 0);
    const what = [subj.length ? `${subj.join(', ')} courses` : '', fac ? `courses in the ${fac.map((f) => `Faculty of ${FACULTY_NAMES[f]}`).join(' or ')}` : '', pl ? 'the courses it lists' : ''].filter(Boolean).join(' and ');
    emit({ key: 'total', depth: 0, kind: 'units', text: `A total of ${unitsText(u)} units of ${what}`, units: u, sum, got, total: 1, ...(program.tsub.at ? { at: program.tsub.at } : {}) });
    const tn = Math.round(u / UNIT);
    if (tn > need) {
      have = Math.max(have, Math.min(tn, Math.round(sum / UNIT)));
      need = tn;
    }
  } else if (program.tu >= DEGREE_UNITS) {
    // A total of 15.0 units or more is the whole degree's ("Complete a total of 20.0 units"): any other planned
    // course counts toward what the named requirements leave, as an elective. It isn't a use of the course.
    // (Measured in half units: a required 0.25-unit lab leaves the other 0.25 to electives, and a 1.0-unit course takes
    // the place of two.)
    const left = Math.round(program.tu / UNIT - need - offHalf);
    if (left > 0) {
      const got = [...planned.keys()].filter((c) => !used.has(c)).slice(0, left);
      emit({ key: 'total', depth: 0, kind: 'count', text: `Electives and other courses, for ${program.tu.toFixed(1)} units in all`, want: left, got, free: true });
      have += got.length;
      need += left;
    }
  } else if (program.tu ?? program.tsub?.u) {
    // "Complete a total of 4.0 units", and rules that ask for less: the rest is more of the plan's own courses, the
    // ones it lists or in the subjects its rules name. (Measured in half units, so a 1.0-unit required course isn't
    // a course short; less what a rule to tick by hand already asks for.)
    const tu = program.tu ?? program.tsub.u;
    const gap = Math.round(tu / UNIT - need - offHalf - byHand);
    if (gap > 0) {
      const listed = named();
      const home = homeSubjects(program);
      if (listed.size || home.size) {
        const fits = (c) => !WORK_COURSE.test(c) && !used.has(c) && (baseCode(c) === 'ELECTIVE' || forms(c).some((x) => listed.has(x) || home.has(numbered(x)?.[0])));
        const got = [...planned.keys()].filter(fits).slice(0, gap);
        emit({ key: 'total', depth: 0, kind: 'count', text: `${gap} more of its courses, for ${unitsText(tu)} units in all`, want: gap, got, rest: true });
        have += got.length;
        need += gap;
      } else {
        const done = ticked.has(`${program.s}:total`);
        emit({ key: 'total', depth: 0, kind: 'text', text: `${gap} more courses, for ${unitsText(tu)} units in all`, done, tick: `${program.s}:total` });
        if (!done) unknown = true;
      }
    }
  }
  return { need, have, rows, used, unknown };
}
/**
 * A program as it applies next to the plans someone picked: a section that names exceptions ("with the
 * exceptions of Mathematical Studies and Mathematics/Chartered Professional Accountancy") becomes a note for
 * students in one of those majors. Sections keep their places, so ticked keys stay put.
 */
export function forPlans(program, plans) {
  const has = (secs) => (secs ?? []).some((s) => s.ex || s.only || has(s.l));
  if (!has(program.req)) return program;
  const majors = plans.filter((p) => p.t === 'Major');
  const key = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const sameMajor = (p, name) => [p.fi, p.n.replace(/\s*\(.*$/, '')].some((x) => key(x) === key(name));
  // A section for some majors only: by kind of degree, by major, or for "all other" majors.
  const fits = (only) =>
    majors.some((p) => (!only.type || degreeType(p.n) === only.type) && (!only.major || sameMajor(p, only.major)) && !(only.other ?? []).some((nm) => sameMajor(p, nm)));
  const names = plans.filter((p) => p.t === 'Major').flatMap((p) => [p.fi, p.n.replace(/\s*\(.*$/, '')]).filter(Boolean);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const exempt = (ex) => names.find((nm) => new RegExp(`(?:^|,\\s*|\\s+and\\s+|\\s+or\\s+)${esc(nm)}(?=$|,|\\s+and\\s+|\\s+or\\s+)`, 'i').test(ex));
  let changed = false;
  const keep = (secs) =>
    (secs ?? []).map((s) => {
      if (s.only) {
        changed = true;
        if (!fits(s.only)) return { ...s, skip: 1 };
      }
      const who = s.ex && exempt(s.ex);
      if (who) changed = true;
      return who ? { h: s.h, r: [{ t: `Not required for ${who} students.`, info: 1 }], l: [] } : { ...s, l: keep(s.l) };
    });
  const req = keep(program.req);
  return changed ? { ...program, req } : program;
}

/** "Mathematics (Bachelor of Mathematics, Three-Year General)" → 'Three-Year General'; honours otherwise. */
export const degreeType = (name) => (/Three-Year General/i.test(name) ? 'Three-Year General' : /Four-Year General/i.test(name) ? 'Four-Year General' : 'Honours');

const DEGREE_UNITS = 15; // a three-year degree; a program total this big is the degree's
const rank = (n) => (n.r === 'all' ? 0 : n.g ? 1 : n.r === 'n' ? 2 : n.r === 'not' || n.r === 'max' ? 4 : n.t ? (n.any && !n.ov ? 3.5 : 3) : 5);
/** A rule that only names courses by code: a list, or a group of them (notes and lines to tick aside). */
const namesCourses = (n) => (n.g ? n.i.some((x) => x.r === 'all' || x.r === 'n' || x.g) && n.i.every(namesCourses) : n.r ? n.r === 'all' || n.r === 'n' : !(n.u || n.nc));

const PRIORITY = { Major: 0, Specialization: 1, Option: 2, Minor: 3, Diploma: 4, Certificate: 5 };

/**
 * Every plan's progress under the calendar's Counting of Courses rule: "A course used to meet the requirements
 * of an academic plan … may be counted toward a maximum of two academic plans", and one required by both a
 * major and a specialization is a single use. Plans take courses in order: majors, specializations, options,
 * minors, diplomas, certificates, then the order they were picked. Degree requirements aren't an academic plan,
 * so they always count. → {evals (in the plans' order), avail: the Map each plan was counted with,
 * capped: Map course → names of the plans it couldn't count toward}
 */
/** What a set of plans waives: Map(what → the plan that says so), 'bd' for Computer Science's breadth and depth. */
export function waiversOf(plans) {
  const out = new Map();
  for (const p of plans ?? []) for (const w of p.wv ?? []) if (!out.has(w)) out.set(w, `the ${p.n}`);
  return out;
}
export function evaluateAll(plans, planned, opts = {}) {
  opts = { waive: waiversOf(plans), ...opts };
  const evals = new Array(plans.length);
  const avail = new Array(plans.length);
  const uses = new Map();
  const capped = new Map();
  const order = plans.map((p, k) => ({ p, k })).sort((a, b) => (PRIORITY[a.p.t] ?? 9) - (PRIORITY[b.p.t] ?? 9) || a.k - b.k);
  for (const { p, k } of order) {
    const counted = p.t !== 'Degree Requirements';
    const spec = p.t === 'Specialization';
    const free = (c) => {
      const u = uses.get(c);
      return !u || u.n - (spec && u.major ? 1 : 0) < 2;
    };
    const mine = counted ? new Map([...planned].filter(([c]) => free(c))) : planned;
    const ev = evaluate(p, mine, opts);
    evals[k] = ev;
    avail[k] = mine;
    if (!counted) continue;
    for (const c of ev.used) {
      const u = uses.get(c) ?? { n: 0, major: false };
      if (!(spec && u.major)) u.n++;
      if (p.t === 'Major') u.major = true;
      uses.set(c, u);
    }
    if (mine.size < planned.size) {
      for (const c of evaluate(p, planned, opts).used) if (!mine.has(c)) capped.set(c, [...(capped.get(c) ?? []), p.n]);
    }
  }
  return { evals, avail, capped };
}

// ---------------- what a requirement draws from ----------------

const nodeCodes = (n) => (n.r && n.r !== 'not' ? n.c : n.i ? n.i.flatMap(nodeCodes) : []);
const sectionCodes = (s) => [...(s.r ?? []).flatMap(nodeCodes), ...(s.l ?? []).flatMap(sectionCodes)];
/** A section's lists given as ranges ("Choose any course from the following: CS440-CS498"): the ranges. */
const sectionRanges = (s) => {
  const of = (n) => (n.ls && n.rg ? n.rg : n.g ? n.i.flatMap(of) : []);
  return [...(s.r ?? []).flatMap(of), ...(s.l ?? []).flatMap(sectionRanges)];
};
// A section's own lists ("Choose any of the following", "At most 2 of"), not the courses it requires.
const listy = (n) => (n.r === 'any' || n.r === 'list' || n.r === 'max' ? n.c : n.g ? n.i.flatMap(listy) : []);
const everySection = (program) => {
  const out = [];
  const walk = (secs) => {
    for (const x of secs ?? []) {
      out.push(x);
      walk(x.l);
    }
  };
  walk(program.req);
  return out;
};
// Words made comparable: "Approved Courses List" and "the list of approved courses" say the same thing.
const plainWords = (x) => String(x ?? '').toLowerCase().replace(/\b(elective|course|list|option)s\b/g, '$1').replace(/\s+/g, ' ').trim();
const LIST_SEP = /,\s*(?:(?:and|or)\s+)?(?:Lists?\s+)?|\s+(?:and|or)\s+(?:Lists?\s+)?/;
const LIST_NAMES = new RegExp(`\\bLists?\\s+([A-Z0-9]{1,3}(?:(?:${LIST_SEP.source})[A-Z0-9]{1,3}\\b)*)`, 'g');
const fromCache = new WeakMap();
/**
 * Where a requirement in words gets its courses, as sections and codes:
 *   - "from List 1", "Lists 1 and 2", "List 1, 2, 3, or 4": those lists, wherever they are in the plan (not a list
 *     the words only cap: "…, including no more than 2 from List 3");
 *   - "from the Approved Courses list", "2 additional approved courses", "from the Natural Science list": the
 *     section of that name (Approved Courses List, Natural Science List), and with "the list of courses above or…"
 *     the lists of its own section too;
 *   - otherwise its own section's lists ("Choose any of the following", List 1, List 2…); with none of those,
 *     "from any of the above course lists" is the section's counted lists, and "from the course lists below" the
 *     plan's sections that are only lists.
 * → {codes, ranges}: ranges are lists given as ranges ("CS440-CS498").
 */
function listFrom(program, sec, text) {
  let memo = fromCache.get(sec);
  if (!memo) fromCache.set(sec, (memo = new Map()));
  const key = String(text ?? '');
  if (memo.has(key)) return memo.get(key);
  // A list the words only cap or set a floor for isn't where the courses come from: "…, including no more than 2
  // from List 3", "with a minimum of 4 taken from List 1". ("At least three TEs must be from TE List A" is all of it.)
  const t = key.replace(/,?\s*(?:and\s+|with\s+|including\s+)?(?:no more than|at most|(?:to )?a maximum of|up to|a minimum of|at least)\s+[^,;.]*?\bLists?\s+[A-Z0-9]{1,3}\b/gi, (m, at) => (/^(?:RULE \d\.)?$/.test(key.slice(0, at)) && /^\s*(?:at least|a minimum of)\b/i.test(m) ? m : ''));
  const names = [...t.matchAll(LIST_NAMES)].flatMap((m) => m[1].split(LIST_SEP)).map((x) => `list ${x.toLowerCase()}`);
  const every = everySection(program);
  // ("TE List A - Architectural Engineering Technical Electives": List A of the technical electives.)
  const heading = (x) => String(x.h ?? '').toLowerCase().trim().replace(/^te (?=list )/, '');
  let src = names.length ? every.filter((x) => names.some((nm) => heading(x) === nm || heading(x).startsWith(`${nm}:`) || heading(x).startsWith(`${nm} `))) : [];
  // A list named inside a list of the same name is one list.
  src = src.filter((x) => !src.some((y) => y !== x && everySection({ req: y.l ?? [] }).includes(x)));
  if (!src.length) {
    const words = plainWords(t);
    src = every.filter((x) => {
      const base = plainWords(/^(.*?)\s+lists?$/i.exec(String(x.h ?? '').trim())?.[1] ?? '');
      if (!base || base === 'list') return false;
      return words.includes(`${base} list`) || words.includes(`list of ${base}`) || (base === 'approved course' && /\bapproved course\b/.test(words));
    });
  }
  // A list under a heading the words name: "At least one introductory programming course" and a list headed
  // "Introductory Programming" (the older calendars' engineering options). Headings of two words or more.
  if (!src.length) {
    const words = plainWords(t).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ');
    src = every.filter((x) => {
      const h = plainWords(x.h).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
      return x !== sec && h.split(' ').length >= 2 && listOnly(x) && words.includes(`${h} course`);
    });
  }
  const above = /\b(?:courses?|lists?) above\b|\babove (?:courses? )?lists?\b|\bfrom the above\b/i.test(key);
  // The lists ahead of a rule: its own section's, and for a list inside a section (List 5 after Lists 1 to 4) the
  // lists before it there.
  const ownAll = () => {
    const parent = every.find((x) => (x.l ?? []).includes(sec));
    return [...(sec.r ?? []).flatMap(nodeCodes), ...(parent ? parent.l.slice(0, parent.l.indexOf(sec)).flatMap(sectionCodes) : [])];
  };
  const ownLists = () => [...(sec.r ?? []).flatMap(listy), ...(sec.l ?? []).flatMap(sectionCodes)];
  let codes;
  let ranges;
  if (src.length) {
    // ("One course from this list or an additional course from List 1": its own list too.)
    codes = [...src.flatMap(sectionCodes), ...(above ? ownAll() : []), ...(/\bthis list\b/i.test(key) ? ownLists() : [])];
    ranges = src.flatMap(sectionRanges);
  } else {
    // "Complete 1 approved elective" in a term's section isn't one of that term's required courses.
    codes = ownLists();
    ranges = sectionRanges(sec);
    if (!codes.length && !ranges.length && above) codes = ownAll();
    if (!codes.length && !ranges.length && /\blists?\b/i.test(key) && !above) {
      const only = (program.req ?? []).filter((x) => x !== sec && listOnly(x));
      codes = only.flatMap(sectionCodes);
      ranges = only.flatMap(sectionRanges);
    }
  }
  // ref: the words point at a list that asks for its own courses, from outside it and without "additional" ("3B
  // Term: Complete 2 Technical Electives from List 1", where List 1 says "Complete 2 of the following"): the same
  // courses, so the rule shows them and asks for none of its own.
  const asks = (x) => (x.r ?? []).some(function ask(n) { return n.g ? n.i.some(ask) : n.r ? n.r === 'all' || n.r === 'n' : Boolean((n.u || n.nc) && !n.info && !n.ov); }) || (x.l ?? []).some(asks);
  const within = (x) => x === sec || everySection({ req: x.l ?? [] }).includes(sec);
  const ref = src.length > 0 && !src.some(within) && !src.some((x) => everySection({ req: sec.l ?? [] }).includes(x)) && src.some(asks) && !/\b(?:additional|another|more|remaining)\b/i.test(key);
  const out = { codes: [...new Set(codes)], ranges, ref };
  memo.set(key, out);
  return out;
}
// A section that is only lists to choose from: nothing in it asks for a number of courses.
const listOnly = (x) => {
  const plain = (n) => (n.g ? n.g === 'all' && n.i.every(plain) : n.r ? n.r === 'any' || n.r === 'list' : Boolean(n.info || n.ls));
  return (x.r ?? []).length + (x.l ?? []).length > 0 && (x.r ?? []).every(plain) && (x.l ?? []).every(listOnly);
};
/** The courses a requirement in words draws from (listFrom), with the catalog's courses in any ranges. */
function listPool(program, sec, text, courses = null) {
  const { codes, ranges } = listFrom(program, sec, text);
  return ranges.length && courses ? [...new Set([...codes, ...fitting({ rg: ranges }, courses)])] : codes;
}
/** Catalog courses a requirement in words fits: subjects ("ECON courses at the 300-level"), or ranges. */
function fitting(n, courses) {
  return Object.keys(courses)
    .filter((c) => {
      if (courses[c][7]) return false;
      if (n.cs?.includes(c)) return true;
      const [subj, num] = numbered(c) ?? [];
      if (n.rg) return n.rg.some(([s, lo, hi]) => s === subj && num >= lo && num <= hi);
      if (n.nrg?.some(([s, lo, hi]) => s === subj && num >= lo && num <= hi)) return false;
      if (n.lb && !/\dL$/.test(c)) return false;
      return Boolean(n.subj?.includes(subj)) && (!n.min || num >= n.min * 100) && (!n.max || num < (n.max + 1) * 100);
    })
    .sort((a, b) => numbered(a)[1] - numbered(b)[1] || a.localeCompare(b));
}
const recent = (x) => Boolean(x && !x[7] && x[5]?.[0] + x[5]?.[1] + x[5]?.[2]);
// ---- Showing the work: how a rule was read, what a plan left uncounted, and the calendar's words beside it ----

const FACULTY_NAMES = { art: 'Arts', mat: 'Mathematics', sci: 'Science', eng: 'Engineering', env: 'Environment', hea: 'Health' };
const spaced = (code) => String(code).replace(/^([A-Z]+)(\d)/, '$1 $2');
const unitWords = (u) => `${u.toFixed(1)} unit${u <= 1 ? "" : "s"}`;
const levelWords = (min, max) => (min && max && min === max ? ` at the ${min}00 level` : min && max ? ` from the ${min}00 to the ${max}00 level` : min ? ` at the ${min}00 level or above` : max ? ` at the ${max}00 level or below` : '');
/** Ranges in words, neighbours joined: CS 440–498, 600–699 and 700–799 → "CS 440 to 498 or CS 600 to 799". */
function rangeWords(rg) {
  const joined = [];
  for (const [s, lo, hi] of [...rg].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))) {
    const last = joined.at(-1);
    if (last && last[0] === s && lo <= last[2] + 1) last[2] = Math.max(last[2], hi);
    else joined.push([s, lo, hi]);
  }
  return joined.map(([s, lo, hi]) => (lo === hi ? `${s} ${lo}` : `${s} ${lo} to ${hi}`)).join(' or ');
}
/** Subjects in words: a slashed pair as the calendar writes it (BME/SYDE), a long list by its size and ends. */
function subjectWords(subj, sg = []) {
  const names = [];
  for (const s of subj) {
    const pair = sg.find((g) => g.includes(s));
    if (!pair) names.push(s);
    else if (pair[0] === s) names.push(pair.join('/'));
  }
  return names.length > 8 ? `${names.length} subjects (${names.slice(0, 3).join(', ')} … ${names.at(-1)})` : names.join(', ');
}
/**
 * How Pathways read a rule in words, to set beside the calendar's sentence: "1 course from CS 440 to 498 or CS 600
 * to 799", "4 courses all in one subject, from 17 subjects (AE, BIOL, BME/SYDE … PHYS)". null for what it doesn't
 * count (a level, a plan to be in, a line to tick). faculties: whether the build knew each subject's faculty.
 */
export function readAs(n, { faculties = true } = {}) {
  if (!n || n.r || n.g || n.info || n.ls) return null;
  if (n.dp === 'level') return `${unitWords(n.u)} in one subject that isn’t math, ${unitWords(n.du)} of it at the ${n.min}00 level or above`;
  if (n.dp === 'chain') return `${Math.round(n.u / UNIT)} courses in one subject that isn’t math, each a prerequisite of the next`;
  if (!(n.u || n.nc)) return null;
  const amount = n.u ? unitWords(n.u) : `${n.nc} course${n.nc === 1 ? '' : 's'}`;
  const level = n.rg ? '' : levelWords(n.min, n.max);
  const from = [];
  if (n.rg) from.push(`${rangeWords(n.rg)}${n.cs?.length ? ` or ${n.cs.map(spaced).join(', ')}` : ''}`);
  else if (n.subj) {
    // (Lists that name courses one by one as well as subjects: Engineering's complementary studies lists.)
    const listed = n.cs?.length ? (n.cs.length > 6 ? `${n.cs.length} courses listed one by one` : n.cs.map(spaced).join(', ')) : '';
    from.push([n.subj.length ? `${subjectWords(n.subj, n.sg)}${n.lb ? ' lab courses' : ''}${level}` : '', listed].filter(Boolean).join(' or '));
  }
  if (n.fac && faculties) from.push(`any subject of ${n.fac.map((f) => FACULTY_NAMES[f] ?? f).join(', ')}`);
  let words;
  if (n.any) words = `${amount} of any course${level}`;
  else if (n.pl && from.length) words = `${amount} from the lists it names, or ${n.subj ? `any ${from.join(' or ')} course` : from.join(' or ')}`;
  else if (from.length) words = `${amount}${n.one ? ' all in one subject,' : ''} from ${from.join(', or ')}`;
  else if (n.pl) words = `${amount} from the lists it names${level}`;
  else if (n.nm) words = `${amount} of any course that isn’t math`;
  else return null;
  if (n.al) words += `, at least ${n.al.u ? unitWords(n.al.u) : n.al.nc} of ${n.u ? 'it' : 'them'} at the ${n.al.min}00 level or above`;
  if (n.ms) words += `, at most ${unitWords(n.ms)} from one subject`;
  if (n.no?.length || n.nrg?.length) {
    const left = [...(n.no ?? []).map(spaced), ...(n.nrg ?? []).map(([s, lo, hi]) => `${s} ${lo}–${hi}`)];
    words += `, not ${left.slice(0, 6).join(', ')}${left.length > 6 ? ` or ${left.length - 6} more` : ''}`;
  }
  if (n.cse) words += ` (Engineering’s List${n.cse.length > 1 ? 's' : ''} ${n.cse.split('').join(', ')})`;
  if (n.nos?.length) words += `, none from ${n.nos.join(', ')}`;
  if (n.fa && !(n.fac && faculties)) words += ' (its faculties aren’t checked here)';
  if (n.ov) words += ' (a total: courses other rules count are counted here too)';
  return words;
}

/** The subjects a plan is about: those of the courses it names, and of its rules that take one to three subjects
 *  or a range (not a breadth rule's thirty). */
export function homeSubjects(program) {
  const out = new Set();
  const subjectOf = (c) => /^[A-Z]+/.exec(c)?.[0];
  const walk = (ns) => {
    for (const n of ns ?? []) {
      if (n.g) walk(n.i);
      else if (n.r) for (const c of n.c ?? []) out.add(subjectOf(c));
      else {
        for (const [s] of n.rg ?? []) out.add(s);
        for (const c of n.cs ?? []) out.add(subjectOf(c));
        if (n.subj?.length <= 3) for (const s of n.subj) out.add(s);
      }
    }
  };
  const sec = (s) => (walk(s.r), (s.l ?? []).forEach(sec));
  (program.req ?? []).forEach(sec);
  for (const s of program.tsub?.subj ?? []) out.add(s);
  out.delete(undefined);
  return out;
}
/**
 * Courses in the grid that are in a plan's own subjects and count toward none of its rules (the degree's "electives
 * and other courses" aside): where to look when a course you expected to count doesn't.
 *   rows: evaluate(program, planned).rows
 */
export function leftovers(program, planned, rows, courses = {}) {
  const home = homeSubjects(program);
  const counted = new Set(rows.filter((r) => !r.free).flatMap((r) => r.got ?? []).map(baseCode));
  const forms = (c) => [baseCode(c), ...(courses[baseCode(c)]?.[6] ?? [])];
  return [...planned.keys()].filter((c) => !isPlaceholder(c) && !WORK_COURSE.test(c) && home.has(/^[A-Z]+/.exec(c)?.[0]) && !forms(c).some((x) => counted.has(x)));
}

/** The course codes a line of the calendar names: "CS115 - …", "CS 115", "PSYCH 212R/PSYCH 212". */
export const codesInLine = (t) => [...new Set([...String(t ?? '').matchAll(/\b(?:(PD|COOP|WKRPT)\s?(\d{1,3}[A-Z]?)|([A-Z]{2,8})\s?(\d{3}[A-Z]{0,2}))\b/g)].map((m) => (m[1] ?? m[3]) + (m[2] ?? m[4])))];
/**
 * A plan's checked rules set against the calendar's own lines, so each rule's courses can be shown under the words
 * it came from.
 *   lines: [[depth, text, heading?], …] in the calendar's order; rows: evaluate().rows; forms(code): the codes a
 *   course has gone by (a plan read with today's codes names MSE 211 where its calendar wrote MSCI 211)
 * → {at: Map(line → [row index…]), got: Map(line → Set of the codes on that line its rule counted),
 *    unplaced: [row index…] (rules that ask for something and weren't found in the text)}
 * A rule in words is found by its sentence; a rule over a list of courses by the run of lines that name them.
 */
export function alignCalendar(lines, rows, { forms = (c) => [c] } = {}) {
  const squash = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const tokens = (t) => new Set(String(t ?? '').toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean));
  const L = lines.map(([d, t, h], i) => ({ i, d, t, h: Boolean(h), k: squash(t), codes: codesInLine(t) }));
  const at = new Map();
  const got = new Map();
  const unplaced = [];
  const sentence = new Set();
  const named = new Set();
  const put = (i, r) => at.set(i, [...(at.get(i) ?? []), r]);
  let cursor = 0;
  const nearest = (list) => list.find((i) => i >= cursor) ?? list[0];
  rows.forEach((row, r) => {
    if (row.kind === 'heading' || row.kind === 'group' || row.free) return;
    if (Array.isArray(row.codes)) {
      if (!row.codes.length) return;
      const want = new Set(row.codes.flatMap((c) => forms(baseCode(c))));
      let best = null;
      for (let a = 0; a < L.length && !(best && best.cover === row.codes.length); a++) {
        if (named.has(a) || !L[a].codes.length || !L[a].codes.every((c) => want.has(c))) continue;
        const seen = new Set();
        let end = a;
        let gap = 0;
        for (let b = a; b < L.length && gap < 3; b++) {
          const cs = L[b].codes;
          if (!cs.length) {
            gap++;
            continue;
          }
          if (named.has(b) || !cs.every((c) => want.has(c))) break;
          gap = 0;
          for (const c of cs) seen.add(c);
          end = b;
        }
        const cover = row.codes.filter((c) => forms(baseCode(c)).some((x) => seen.has(x))).length;
        if (cover >= Math.max(1, Math.ceil(0.8 * row.codes.length)) && (!best || cover > best.cover)) best = { a, end, cover };
      }
      const mine = new Set((row.got ?? []).flatMap((c) => forms(baseCode(c))));
      if (!best) {
        // An older calendar's line can hold more than one rule ("PHYS 111 or PHYS 121; PHYS 112 or PHYS 122"): the
        // line that names all of this one's courses, among others.
        const holds = (l) => row.codes.every((c) => forms(baseCode(c)).some((x) => l.codes.includes(x)));
        const line = nearest(L.filter((l) => l.codes.length && holds(l)).map((l) => l.i));
        if (line === undefined) return void unplaced.push(r);
        got.set(line, new Set([...(got.get(line) ?? []), ...L[line].codes.filter((c) => mine.has(c))]));
        put(line, r);
        return;
      }
      for (let i = best.a; i <= best.end; i++) {
        if (!L[i].codes.length) continue;
        named.add(i);
        got.set(i, new Set(L[i].codes.filter((c) => mine.has(c))));
      }
      // Its lead, when the line above is one ("Complete 1 of the following:").
      const lead = best.a > 0 && !L[best.a - 1].codes.length && !L[best.a - 1].h && L[best.a - 1].d < L[best.a].d && !sentence.has(best.a - 1) ? best.a - 1 : best.a;
      if (lead !== best.a) sentence.add(lead);
      put(lead, r);
      cursor = best.end;
      return;
    }
    if (!row.text) return;
    // A rule Pathways worded itself carries the calendar's line it comes from (at), and shares it with the others
    // read from that line ("One course must be chosen from List A, one from List C, and …").
    const k = squash(row.at ?? row.text);
    const free = L.filter((l) => (row.at || !sentence.has(l.i)) && !l.h);
    let hit = nearest(free.filter((l) => l.k === k).map((l) => l.i));
    if (hit === undefined && k.length >= 12) hit = nearest(free.filter((l) => l.k.includes(k) || (l.k.length >= 24 && k.startsWith(l.k))).map((l) => l.i));
    if (hit === undefined) {
      // A rule built from a table's row ("Humanities | 1.0 unit | CHINA, CLAS, …"): nearly all of its words.
      const mine = tokens(row.text);
      if (mine.size >= 4) {
        const scored = free.map((l) => ({ i: l.i, n: [...mine].filter((w) => tokens(l.t).has(w)).length })).filter((x) => x.n >= 0.85 * mine.size);
        hit = scored.sort((p, q) => q.n - p.n || p.i - q.i)[0]?.i;
      }
    }
    if (hit === undefined) {
      if (row.kind !== 'info') unplaced.push(r);
      return;
    }
    sentence.add(hit);
    put(hit, r);
    if (row.kind !== 'info') cursor = hit;
  });
  return { at, got, unplaced };
}

/** For a rule that takes one subject only ("all from any one of the following subject codes"): once some of its
 *  courses count, what could still fill it is more of that subject (or its slashed partner, BME/SYDE). */
const sameSubject = (n, row, codes) => {
  const have = n.one && row?.got?.length ? numbered(row.got[0])?.[0] : null;
  if (!have) return codes;
  const group = (n.sg ?? []).find((g) => g.includes(have)) ?? [have];
  return codes.filter((c) => group.includes(numbered(c)?.[0]));
};

/**
 * What could still meet each of a program's open requirements, for finding electives: [{key, where, label,
 * left, codes, kind}]. where: the headings it's under ("Technical Electives List › List 1"); left: courses
 * still needed; codes: courses not planned yet that would count, from the list itself or, for words, every
 * course that fits ("2 ECON courses at the 300-level") or the lists it names ("from List 1"). Courses the
 * program says can't count are left out. kind: 'required', 'choice' or 'words'. full: the subjects that have given
 * all they can to a rule that takes only so much from one. parts: where the options are rules in words, each one's
 * {label, codes}.
 */
export function pools(program, planned, { courses = {}, equiv, avail = planned, faculty = {}, waive = new Map() } = {}) {
  const ev = evaluate(program, avail, { courses, faculty, waive });
  const row = new Map(ev.rows.map((r) => [r.key, r]));
  const inPlan = (c) => planned.has(c) || (equiv?.get(c) ?? []).some((x) => planned.has(x));
  const never = new Set();
  const nots = (ns) => {
    for (const n of ns ?? []) {
      if (n.r === 'not') for (const c of n.c) never.add(c);
      if (n.i) nots(n.i);
    }
  };
  const notSec = (x) => {
    nots(x.r);
    for (const l of x.l ?? []) notSec(l);
  };
  for (const x of program.req ?? []) notSec(x);
  const out = [];
  const push = (key, where, label, left, codes, kind, full = [], parts = []) => {
    const list = [...new Set(codes)].filter((c) => !inPlan(c) && !never.has(c));
    if (list.length && left > 0) out.push({ key, where, label, left, codes: list, kind, ...(full.length ? { full } : {}), ...(parts.length ? { parts } : {}) });
  };
  const leftOf = (r, n) => {
    if (!r) return n.nc ?? Math.round((n.u ?? 0) / UNIT);
    if (r.kind === 'count') return r.want - r.got.length;
    if (r.kind === 'units') return Math.ceil((r.units - r.sum) / UNIT - 1e-9);
    return r.done ? 0 : n.nc ?? Math.round((n.u ?? 0) / UNIT);
  };
  const node = (n, key, where, sec) => {
    // (Waived by another plan: nothing to suggest.)
    if (n.bd && waive.has('bd')) return;
    if (n.g === 'all') return n.i.forEach((c, j) => node(c, `${key}.${j}`, where, sec));
    if (n.g === 'n') {
      const r = row.get(key);
      if (r && r.need && r.have >= r.need) return;
      // Options in words ("4 of: 1 course from ANTH, ECON …; 1 course from BIOL, CHEM …"): every course that fits one,
      // and which fit which (parts).
      const parts = n.i.filter((c) => !c.r && !c.g && !c.info && (c.subj || c.rg)).map((c) => ({ label: c.t, codes: fitting(c, courses).filter((x) => !(c.no ?? []).includes(x) && !(c.nos ?? []).includes(numbered(x)?.[0]) && !inPlan(x) && !never.has(x)) }));
      push(key, where, `${n.n ?? 1} of these options`, n.n ?? 1, [...n.i.flatMap(nodeCodes), ...parts.flatMap((x) => x.codes)], 'choice', [], parts);
      return;
    }
    if (n.r === 'all') {
      const got = row.get(key)?.got ?? [];
      const missing = n.c.filter((c) => !got.includes(c));
      return push(key, where, n.c.length > 1 ? 'All of these' : 'Required', missing.length, missing, 'required');
    }
    if (n.r === 'n') {
      const want = Math.max(1, Math.round(n.n ?? 1));
      const r = row.get(key);
      return push(key, where, `${want} of these`, want - (r ? r.got.length : n.c.filter(inPlan).length), n.c, 'choice');
    }
    if (n.r || n.info || n.ov || !(n.u || n.nc)) return;
    const k = leftOf(row.get(key), n);
    // (Its subjects or ranges, and for "the list below or any PHYS course" its lists as well.)
    // (And every course of a faculty it names, as evaluate counts them: CS's "chosen from the Faculty of Arts".)
    const facs = n.fac && Object.keys(faculty).length ? Object.keys(courses).filter((c) => !courses[c][7] && n.fac.includes(faculty[numbered(c)?.[0]]) && !WORK_COURSE.test(c) && !MATH_SUBJECTS.has(numbered(c)[0])) : [];
    // ("Also any course taken in another University of Waterloo faculty".)
    const away = n.of && Object.keys(faculty).length ? Object.keys(courses).filter((c) => !courses[c][7] && faculty[numbered(c)?.[0]] && faculty[numbered(c)[0]] !== n.of && !WORK_COURSE.test(c)) : [];
    const fits = sameSubject(n, row.get(key), [...new Set([...(n.pl ? listPool(program, sec, n.t, courses) : []), ...(n.subj || n.rg ? fitting(n, courses) : []), ...facs, ...away])]);
    // "No more than 1.0 unit in the same discipline": a subject that's had its share can't add more, so an Economics
    // major's Social Sciences are the ones that aren't ECON.
    const share = new Map();
    if (n.ms) for (const c of row.get(key)?.got ?? []) share.set(numbered(c)?.[0], (share.get(numbered(c)?.[0]) ?? 0) + (avail.get(c)?.units ?? courses[c]?.[1] ?? UNIT));
    const full = [...share].filter(([x, u]) => x && u + UNIT > n.ms + 1e-9).map(([x]) => x);
    if (n.subj || n.rg || n.pl || facs.length || away.length) push(key, where, n.t, k, fits.filter((c) => !(n.no ?? []).includes(c) && !(n.nos ?? []).includes(numbered(c)?.[0]) && !full.includes(numbered(c)?.[0])), 'words', full);
  };
  const section = (x, key, path) => {
    if (x.skip) return;
    const where = [...path, x.h].filter(Boolean);
    (x.r ?? []).forEach((n, j) => node(n, `${key}.${j}`, where.join(' › '), x));
    (x.l ?? []).forEach((l, j) => section(l, `${key}.l${j}`, where));
  };
  (program.req ?? []).forEach((x, j) => section(x, `s${j}`, []));
  return out;
}

// ---------------- filling in a plan ----------------

/**
 * What filling in a program would add, given what's planned (and avail: the courses that can still count
 * toward it, from evaluateAll). Requirements already met are left out.
 * → {must: [{code, at}], picks: [{key, n, options, at}], words: [{key, count, ph, text, at, cands}]}
 *   must: a course it requires by name; at: '2B' when a term-by-term program gives the term.
 *   picks: n of the options, each {codes: [...]} (one course, or a few that go together) or {ph, count, text}.
 *   words: courses described in words, as placeholders (ph) until picked from cands, the courses that fit.
 */
export function fillItems(program, planned, { courses = {}, equiv, avail = planned, faculty = {}, waive = new Map() } = {}) {
  const ev = evaluate(program, avail, { courses, faculty, waive });
  const row = new Map(ev.rows.map((r) => [r.key, r]));
  const out = { must: [], picks: [], words: [] };
  const inPlan = (c) => planned.has(c) || (equiv?.get(c) ?? []).some((x) => planned.has(x));
  const seen = new Set();
  // The subject a placeholder uses when words allow several: the one the program names most.
  const named = new Map();
  const count = (ns) => {
    for (const n of ns ?? []) {
      if (n.c) for (const c of n.c) named.set(numbered(c)?.[0], (named.get(numbered(c)?.[0]) ?? 0) + 1);
      if (n.i) count(n.i);
    }
  };
  const countSec = (s) => {
    count(s.r);
    for (const l of s.l ?? []) countSec(l);
  };
  for (const s of program.req ?? []) countSec(s);
  const phFor = (n) => {
    // Many subjects to choose from (a breadth requirement): an elective, not the first subject's placeholder.
    if (n.fa || !(n.subj?.length || n.rg?.length) || (n.subj?.length > 3 && !n.subj.some((x) => named.get(x)))) return 'ELECTIVE';
    if (n.rg?.length) {
      // "CS 251, CS 340-CS 398, CS 440-CS 498, CO 487": a level the ranges take in (CS 3XX, not CS 2XX for CS 251
      // alone), the first of them; else the lowest one.
      const mid = (r) => Math.floor(r[1] / 100) * 100 + 50;
      const r = n.rg.find((x) => mid(x) >= x[1] && mid(x) <= x[2]);
      return r ? `${r[0]}${Math.floor(r[1] / 100)}XX` : `${n.rg[0][0]}${Math.floor(Math.min(...n.rg.map((x) => x[1])) / 100)}XX`;
    }
    const subj = [...n.subj].sort((a, b) => (named.get(b) ?? 0) - (named.get(a) ?? 0) || n.subj.indexOf(a) - n.subj.indexOf(b))[0];
    return `${subj}${n.min ? `${n.min}XX` : 'XXX'}`;
  };
  // Courses to pick from instead of a placeholder: those that fit its subjects, or the lists it draws from.
  const cands = (n, sec) => {
    if (n.fa && !n.pl) return [];
    const from = [...new Set([...(n.pl ? listPool(program, sec, n.t, courses) : []), ...(n.subj || n.rg ? fitting(n, courses) : [])])];
    return from.filter((c) => recent(courses[c]) && !inPlan(c));
  };
  const left = (r, n) => {
    if (!r) return n.nc ?? Math.round((n.u ?? 0) / UNIT);
    if (r.kind === 'count') return r.want - r.got.length;
    if (r.kind === 'units') return Math.ceil((r.units - r.sum) / UNIT - 1e-9);
    return r.done ? 0 : n.nc ?? Math.round((n.u ?? 0) / UNIT);
  };
  // One choice's options.
  const optionsOf = (n) => {
    if (n.r === 'all') return [{ codes: n.c }];
    if (n.r === 'n' && (n.n ?? 1) === 1) return n.c.map((c) => ({ codes: [c] }));
    if (n.r === 'list' || n.r === 'any') return n.c.map((c) => ({ codes: [c] }));
    if (n.g === 'n' && (n.n ?? 1) === 1) return n.i.flatMap(optionsOf);
    if (n.g === 'all' && n.i.every((x) => x.r === 'all')) return [{ codes: n.i.flatMap((x) => x.c) }];
    // (Not a total over other rules' courses, like Computer Science's depth: that adds no course of its own.)
    if (!n.r && !n.g && (n.u || n.nc) && !n.info && !n.ov) return [{ ph: phFor(n), count: n.nc ?? Math.round(n.u / UNIT), text: n.t }];
    return [];
  };
  const must = (c, at) => {
    if (inPlan(c) || seen.has(c)) return;
    seen.add(c);
    out.must.push({ code: c, at });
  };
  const node = (n, key, at, sec) => {
    if (n.bd && waive.has('bd')) return;
    if (n.g === 'all') return n.i.forEach((c, j) => node(c, `${key}.${j}`, at, sec));
    if (n.g === 'n') {
      const r = row.get(key);
      if (r && r.need && r.have >= r.need) return;
      const options = optionsOf({ ...n, n: 1 });
      // "Three of: one of these, one of those, …" or "one of: (this and 2.0 units from the list) or (…)": the choices
      // are rules themselves, so the ones the checklist took (the furthest along) are each asked in turn.
      const whole = (n.n ?? 1) === 1 ? options.length > 0 : n.i.every((x) => optionsOf(x).length === 1);
      if (!whole) return n.i.forEach((c, j) => row.has(`${key}.${j}`) && node(c, `${key}.${j}`, at, sec));
      if (!options.length) return;
      const done = options.filter((o) => o.codes?.every(inPlan)).length;
      if (done >= (n.n ?? 1)) return;
      out.picks.push({ key, n: (n.n ?? 1) - done, options: options.filter((o) => !o.codes?.every(inPlan)), at });
      return;
    }
    if (n.r === 'all') return n.c.forEach((c) => must(c, at));
    if (n.r === 'n') {
      const want = Math.max(1, Math.round(n.n ?? 1));
      // Counted from what can still count toward this program (a course already counted toward two other
      // plans doesn't), so another course from the list can take its place.
      const r = row.get(key);
      const got = r ? r.got.length : n.c.filter(inPlan).length;
      if (got >= want) return;
      if (want >= n.c.length) return n.c.forEach((c) => must(c, at));
      // (Every course of it in the grid already, counted elsewhere: nothing here to pick; the rule that took them
      // has more to choose from.)
      const options = n.c.filter((c) => !inPlan(c)).map((c) => ({ codes: [c] }));
      if (options.length) out.picks.push({ key, n: Math.min(want - got, options.length), options, at });
      return;
    }
    // A total over other courses ("8.0 units at the 200-level or above") isn't more courses to add.
    if (n.r || n.info || n.ov || !(n.u || n.nc)) return;
    const mine = row.get(key);
    // A rule that points at a list with its own count adds none ("3B Term: 2 Technical Electives from List 1"); in
    // a term-by-term plan it's that term's slots, for what the list asks for.
    if (mine?.ref) {
      if (at && mine.want > mine.got.length) out.words.push({ key, count: mine.want - mine.got.length, ph: 'ELECTIVE', text: n.t, at, cands: [] });
      return;
    }
    // (A section's total over its lists: what the lists themselves don't ask for.)
    let k = mine?.sum ? mine.more : left(mine, n);
    // "No more than 1.0 unit in the same discipline": placeholders take turns among its subjects.
    let phs = n.ms && n.subj?.length > 1 && n.subj.length <= 6 ? Array.from({ length: k }, (_, i) => `${n.subj[Math.floor((i * UNIT) / n.ms) % n.subj.length]}${n.min ? `${n.min}XX` : 'XXX'}`) : null;
    // "Five ECON courses at the 200-level or above, two of which must be at the 400-level": the ones still missing at
    // that level are placeholders at it (ECON 4XX), ahead of the rest (ECON 2XX).
    const ph = phFor(n);
    if (!phs && n.al && k > 0 && ph !== 'ELECTIVE' && /\dXX$|XXX$/.test(ph)) {
      const r = row.get(key);
      const lvl = (c) => (numbered(c)?.[1] ?? 0) >= n.al.min * 100;
      const want = n.u ? Math.round((n.al.u ?? n.al.nc * UNIT) / UNIT) : n.al.nc ?? Math.round(n.al.u / UNIT);
      const high = Math.min(k, Math.max(0, want - (r?.got ?? []).filter(lvl).length));
      if (high > 0) phs = Array.from({ length: k }, (_, i) => (i < high ? `${ph.slice(0, -3)}${n.al.min}XX` : ph));
    }
    if (k > 0) out.words.push({ key, count: k, ph, ...(phs ? { phs } : {}), text: n.t, at, cands: sameSubject(n, row.get(key), cands(n, sec)).filter((c) => !(n.no ?? []).includes(c) && !(n.nos ?? []).includes(numbered(c)?.[0])) });
  };
  const section = (s, key, at) => {
    if (s.skip) return;
    const here = /^(\d[AB])\s+Term\b/i.exec(s.h ?? '')?.[1]?.toUpperCase() ?? at;
    (s.r ?? []).forEach((n, j) => node(n, `${key}.${j}`, here, s));
    (s.l ?? []).forEach((l, j) => section(l, `${key}.l${j}`, here));
  };
  (program.req ?? []).forEach((s, j) => section(s, `s${j}`, null));
  const total = row.get('total');
  if (total?.free && total.want > total.got.length) out.words.push({ key: 'total', count: total.want - total.got.length, ph: 'ELECTIVE', text: total.text, at: null, cands: [] });
  // "A total of 8.0 units of ENGL courses", past what the rules above ask for: more of that subject (ENGL XXX), less
  // what this fill already adds of it. And the rest of a plain total ("4.0 units"): more of the plan's own courses.
  const mine = [...new Set([...(program.tsub?.subj ?? []), ...(total?.rest ? homeSubjects(program) : [])])];
  const ofMine = (c) => [c, ...(courses[c]?.[6] ?? [])].some((x) => mine.includes(numbered(x)?.[0]));
  if (total?.total && program.tsub?.subj?.length && total.sum < total.units - 1e-9) {
    const adding = out.must.filter((m) => ofMine(m.code)).length + out.picks.reduce((t, pk) => t + (pk.options[0]?.codes?.every(ofMine) || (pk.options[0]?.ph && ofMine(pk.options[0].ph)) ? pk.n : 0), 0) + out.words.reduce((t, w) => t + (ofMine(w.ph) ? w.count : 0), 0);
    const count = Math.ceil((total.units - total.sum) / UNIT - 1e-9) - adding;
    if (count > 0) out.words.push({ key: 'total', count, ph: `${program.tsub.subj[0]}XXX`, text: total.text, at: null, cands: fitting({ subj: program.tsub.subj }, courses).filter((c) => recent(courses[c]) && !inPlan(c)) });
  }
  // "A total of 12.5 units in the Faculty of Arts": Electives stand in for the rest.
  if (total?.total && !program.tsub?.subj?.length && program.tsub?.fac && total.sum < total.units - 1e-9) {
    const adding = out.must.length + out.picks.reduce((t, pk) => t + pk.n, 0) + out.words.reduce((t, w) => t + w.count, 0);
    const count = Math.ceil((total.units - total.sum) / UNIT - 1e-9) - adding;
    if (count > 0) out.words.push({ key: 'total', count, ph: 'ELECTIVE', text: total.text, at: null, cands: [] });
  }
  if (total?.rest && total.want > total.got.length) {
    const listed = [...new Set((program.req ?? []).flatMap(sectionCodes))].filter((c) => recent(courses[c]) && !inPlan(c));
    const subj = [...homeSubjects(program)].sort((a, b) => (named.get(b) ?? 0) - (named.get(a) ?? 0))[0];
    out.words.push({ key: 'total', count: total.want - total.got.length, ph: listed.length || !subj ? 'ELECTIVE' : `${subj}XXX`, text: total.text, at: null, cands: listed });
  }
  return out;
}

export const WORK_COURSE = /^(PD|WKRPT|COOP)\d/;
export const WT_SLOTS = 2;

/**
 * Puts courses in a grid. Each goes in the earliest study term in its year or later (a 300-level course in
 * third year) that comes after its prerequisites, is in a season it has run in lately, and has fewer than
 * `load` courses; or in the term a term-by-term program names (up to `max`). Courses whose prerequisites
 * nothing planned can meet still go in their year, for the grid to flag.
 * rows: [{kind: 'study'|'coop'|'off', season: 'F'|'W'|'S', codes: [...]}]; want: [{code, at}]; from: the first
 * row to put courses in (earlier ones are done). → {placed: [{code, row}], left: [codes with no room]}
 * A term's load is its courses of half a unit or more: a lab or a quarter course rides along with them ("five
 * lecture courses and their labs"), up to `max` cells. caps: Map row → the most such courses that term, whatever
 * `load` says (no overload in 1A). had: codes held before the first row (credits coming in).
 */
export function arrange(rows, want, { courses = {}, load = 5, max = 7, from = 0, equiv, plans = [], early = false, had = [], caps = null } = {}) {
  const lv = levels(rows);
  const study = rows.map((r, i) => (r.kind === 'study' && i >= from ? i : -1)).filter((i) => i >= 0);
  // PD courses and work-term reports are taken on work terms (two courses there at most).
  const work = rows.map((r, i) => (r.kind === 'coop' && i >= from ? i : -1)).filter((i) => i >= 0);
  const cells = rows.map((r) => (r.kind !== 'off' ? (r.codes ?? []).filter(Boolean).map(baseCode) : []));
  const year = (i) => Number(lv[i]?.slice(0, -1));
  const last = Math.max(0, ...study.map(year));
  const target = (w) => {
    if (w.at) {
      const i = study.find((x) => lv[x] === w.at);
      if (i != null) return { i, exact: true };
    }
    const y = Math.min(Math.max(yearOf(w.code), 1), last);
    return { i: study.find((x) => year(x) >= y) ?? study.at(-1), exact: false };
  };
  const runs = (code, i) => {
    const s = courses[code]?.[5];
    if (!s || !(s[0] + s[1] + s[2])) return true;
    return s['FWS'.indexOf(rows[i].season)] > 0;
  };
  const held = [...had].map(baseCode);
  const before = (i) => new Set([...held, ...cells.slice(0, i).flat()]);
  const full = (c) => isPlaceholder(c) || (courses[c]?.[1] ?? UNIT) >= UNIT;
  const room = (i, code) => cells[i].length < max && (!full(code) || cells[i].filter(full).length < Math.min(load, caps?.get(i) ?? Infinity));
  // Requisites nothing in the plan can meet (a prerequisite not picked yet) don't hold a course back: it
  // goes in its year, at the level its requisites name, and the grid flags it.
  const wanted = new Set(want.map((w) => w.code));
  const everything = new Set([...held, ...cells.flat(), ...wanted]);
  const meetable = (tree, code) => !tree?.length || holds(tree, everything, ownCtx(code, { plans, equiv })) !== false;
  const levelNeeded = (tree) => {
    let best = null;
    // "Students must be in level 1A" (or 1A or 1B): the first of the levels it names.
    let exact = null;
    const walk = (ns) => {
      for (const n of Array.isArray(ns) ? ns : []) {
        if (n.g) walk(n.i);
        if (n.lv && levelRank(n.lv) > levelRank(best)) best = n.lv;
        if (n.lx && (!exact || levelRank(n.lx) < levelRank(exact))) exact = n.lx;
      }
    };
    walk(tree);
    if (exact && levelRank(exact) > levelRank(best)) best = exact;
    return best;
  };
  const ok = (code, i) => {
    const c = courses[code];
    if (!runs(code, i)) return false;
    const ctx = ownCtx(code, { level: lv[i], plans, equiv });
    for (const [tree, have] of [
      [c?.[2], () => before(i)],
      [c?.[3], () => new Set([...before(i), ...cells[i]])],
    ]) {
      if (!tree?.length) continue;
      if (meetable(tree, code)) {
        if (holds(tree, have(), ctx) === false) return false;
      } else {
        const need = levelNeeded(tree);
        if (need && levelRank(lv[i]) < levelRank(need)) return false;
      }
    }
    return true;
  };
  // Prerequisites first (depth: how many of the wanted courses lead up to a course; a corequisite can be in
  // the same term), and among equals the ones more courses build on (height), so a long chain starts early.
  const pre = (code) => antiCodes(courses[code]?.[2]).filter((c) => wanted.has(c) && c !== code);
  const co = (code) => antiCodes(courses[code]?.[3]).filter((c) => wanted.has(c) && c !== code);
  const memo = (fn) => {
    const m = new Map();
    const go = (code, seen = new Set()) => {
      if (m.has(code)) return m.get(code);
      if (seen.has(code)) return 0;
      seen.add(code);
      const v = fn(code, (c) => go(c, seen));
      m.set(code, v);
      return v;
    };
    return go;
  };
  const depth = memo((code, d) => Math.max(0, ...pre(code).map((c) => 1 + d(c)), ...co(code).map(d)));
  const after = new Map();
  for (const c of wanted) for (const x of pre(c)) after.set(x, [...(after.get(x) ?? []), c]);
  const height = memo((code, h) => Math.max(0, ...(after.get(code) ?? []).map((c) => 1 + h(c))));
  const all = want.map((w, j) => ({ ...w, j, t: target(w) }));
  const sorted = all.filter((w) => w.t.i != null).sort((a, b) => a.t.i - b.t.i || depth(a.code) - depth(b.code) || height(b.code) - height(a.code) || a.j - b.j);
  const placed = [];
  const left = all.filter((w) => w.t.i == null).map((w) => w.code);
  const put = (w, i) => {
    cells[i].push(w.code);
    placed.push({ code: w.code, row: i });
  };
  // Terms a program names first, then real courses by year and prerequisites, then placeholders for a level
  // ("PMATH 4XX"), then electives in the room that's left. Each gets two strict passes (requisites, seasons,
  // load), then one that only keeps to the load; with early, what still has no room can go in an earlier year's
  // term when its requisites and season allow (a 200-level course in 1B rather than an extra term).
  const generic = (c) => c === 'ELECTIVE' || /XXX$/.test(c);
  const loose = sorted.filter((w) => !w.t.exact);
  const phases = [sorted.filter((w) => w.t.exact), loose.filter((w) => !isPlaceholder(w.code)), loose.filter((w) => isPlaceholder(w.code) && !generic(w.code)), loose.filter((w) => generic(w.code))];
  for (let queue of phases) {
    for (const strict of early ? [true, true, false, 'early'] : [true, true, false]) {
      const next = [];
      for (const w of queue) {
        if (strict === 'early') {
          // At most a year early, and only where its prerequisites are already in the terms before.
          const y = yearOf(w.code);
          const pre = courses[w.code]?.[2];
          const i = WORK_COURSE.test(w.code) ? null : study.find((x) => year(x) >= y - 1 && room(x, w.code) && ok(w.code, x) && (!pre?.length || holds(pre, before(x), ownCtx(w.code, { level: lv[x], plans, equiv })) !== false));
          if (i != null) put(w, i);
          else next.push(w);
          continue;
        }
        if (w.t.exact) {
          if (cells[w.t.i].length < max) put(w, w.t.i);
          else next.push({ ...w, t: { i: w.t.i, exact: false } });
          continue;
        }
        // One PD course (and one work-term report) a work term, in order.
        const kin = numbered(w.code)?.[0];
        const onWork = WORK_COURSE.test(w.code) && work.length;
        const i = onWork
          ? work.find((x) => cells[x].length < WT_SLOTS && !cells[x].some((c) => numbered(c)?.[0] === kin)) ?? work.find((x) => cells[x].length < WT_SLOTS)
          : study.find((x) => x >= w.t.i && room(x, w.code) && (!strict || ok(w.code, x)));
        if (i != null) put(w, i);
        else next.push(w);
      }
      queue = next;
    }
    left.push(...queue.map((w) => w.code));
  }
  return { placed, left };
}

// ---------------- the fewest courses ----------------

/**
 * Courses to add so a set of plans takes as few courses as it can. Each step takes the course that counts toward
 * the most plans still open (two academic plans at most, under Counting of Courses; one a major and its
 * specialization share is a single use; degree requirements always count), for what it costs: itself and the
 * prerequisites it still needs, picked the same way. Ties go to courses that have run lately, then to lower levels.
 * Requirements nothing in particular fits ("any course", "approved electives") are left for placeholders.
 * plans: programs as picked (forPlans); planned: Map code → {units}; ctx: {plans: [{code, faculty, name}]} for
 * "Enrolled in…" prerequisites; exclude: courses not to pick. Courses that aren't in this calendar, haven't run
 * lately (when others have) or clash with planned antirequisites aren't picked.
 * → [{code, plans: [indexes of the plans it counts toward], for: code it's a prerequisite of (if it is one)}]
 */
// Courses that need a supervisor or a placement first: picked only when nothing else will do.
const ARRANGED = /\b(independent stud|directed stud|special stud|reading course|honours (?:essay|thesis)|senior (?:honours|essay|thesis)|thesis|research project|practicum|internship|field (?:placement|course|work)|exchange)/i;

// A course that takes the department's or the instructor's consent ([11]) isn't one to pick for someone when another
// would do: they can't add it themselves.
const byConsent = (courses, c) => Boolean(courses[c]?.[11]);

// Subjects a program keeps for its own students (engineering, pharmacy, optometry, architecture): not picked as
// electives for anyone whose plans don't name them.
const OWN_SUBJECTS = new Set(['AE', 'ARCH', 'BME', 'CHE', 'CIVE', 'ECE', 'ENVE', 'GENE', 'GEOE', 'ME', 'MSE', 'MTE', 'NE', 'SE', 'SYDE', 'TRON', 'PHARM', 'OPTOM']);
// Advanced and enriched versions need high marks or permission: the regular one first, when both would do.
const ADVANCED = /\(Advanced Level\)|\bEnriched\b/i;
// "(Non-Specialist Level)", "for Non-Majors": the version for students outside the faculty that teaches it, so second
// choice only for that faculty's own students (STAT 221 for an Accounting student, STAT 231 for a Statistics one).
const NON_SPECIALIST = /\bNon-?Specialist\b|\bfor Non-(?:Majors|Math)/i;
/** Is this the version to pick second? faculty: subject → 'mat', 'art'… (data.sf); without it, or without a major, a non-specialist course counts as second choice, as it would for most of its subject's students. */
function secondChoice(code, courses, plans, faculty) {
  const title = courses[code]?.[0] ?? '';
  if (ADVANCED.test(title)) return true;
  if (!NON_SPECIALIST.test(title)) return false;
  const home = FACULTY_OF_KEY[faculty?.[numbered(code)?.[0]]];
  const majors = (plans ?? []).filter(isProgram);
  return !home || !majors.length || majors.some((p) => inFaculty(p, [home]) !== false);
}
/**
 * The faculties a course "for …" is weighed against ("Arts", "Mathematics"): the majors', when there is one. A minor
 * doesn't make someone a student of its faculty: Calculus 2 for Honours Mathematics isn't the Accounting student's
 * with a Mathematics Minor.
 */
function homeFaculties(plans) {
  const majors = plans.filter(isProgram);
  const from = majors.length ? majors : plans;
  return new Set(from.flatMap((p) => FACULTIES.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(p.faculty ?? '')).map((w) => w[0].toUpperCase() + w.slice(1))));
}
// "Calculus 1 for Honours Mathematics", "… for the Sciences": who a course is for, against the plans' faculties.
const AUDIENCE = /\bfor (?:the )?(?:honours |life |physical )?(mathematics|math|sciences?|engineering|engineers|arts|environment|health)\b/i;
const AUDIENCE_FACULTY = { mathematics: 'Mathematics', math: 'Mathematics', sciences: 'Science', science: 'Science', engineering: 'Engineering', engineers: 'Engineering', arts: 'Arts', environment: 'Environment', health: 'Health' };

export function optimize(plans, planned, { courses = {}, equiv, faculty = {}, ctx = {}, exclude = new Set(), limit = 80, complete = [], goal = null, total = null } = {}) {
  const have = new Map(planned);
  const odd = (c) => ARRANGED.test(courses[c]?.[0] ?? '');
  const advanced = (c) => secondChoice(c, courses, ctx.plans, faculty);
  // Against all of someone's plans (ctx.plans), not just the ones being filled in: filling in a minor alone, the
  // major still decides.
  const homes = homeFaculties(ctx.plans?.length ? ctx.plans : plans.map((p) => ({ faculty: p.f, type: p.t, code: p.c })));
  // 1 for a course meant for the plans' faculty, -1 for one meant for another, 0 for one that doesn't say.
  const fit = (c) => {
    const m = AUDIENCE.exec(courses[c]?.[0] ?? '');
    return m ? (homes.has(AUDIENCE_FACULTY[m[1].toLowerCase()]) ? 1 : -1) : 0;
  };
  // How well a course fits the goal, 0 to 1 (a cross-listed course, its best code); 0 without one.
  const rel = (c) => (goal ? Math.max(goal.get(c) ?? 0, ...(courses[c]?.[6] ?? []).map((x) => goal.get(x) ?? 0)) : 0);
  // With a goal, a course is worth what it counts toward times how well it fits: one that fits well and counts
  // once beats one that fits poorly and counts twice.
  const worth = (g, c) => (goal ? g * (0.25 + rel(c)) : g);
  const hctx = { ...ctx, equiv };
  const runs = (c) => {
    const s = courses[c]?.[5];
    return s ? s[0] + s[1] + s[2] : 0;
  };
  const anyRuns = Object.values(courses).some((x) => x?.[5] && x[5][0] + x[5][1] + x[5][2] > 0);
  const shutMemo = new Map();
  const shut = (c) => {
    if (!shutMemo.has(c)) shutMemo.set(c, barred(c, courses, ctx.plans) || closedTo(c, courses, ctx.plans).length > 0);
    return shutMemo.get(c);
  };
  const usable = (c, h) => {
    const x = courses[c];
    if (!x || x[7] || exclude.has(c) || isPlaceholder(c) || WORK_COURSE.test(c) || has(h, c, hctx)) return false;
    // Not a course for another program's students ("Enrolled in an Honours Mathematics program"), nor one closed
    // to these plans ("Not open to students enrolled in Faculty of Mathematics programs").
    if (shut(c)) return false;
    // Antirequisites: nothing a held course stops or overlaps. The next course of a sequence is fine (FR 192A when
    // FR 152 is held: only FR 152 lists the other, and FR 192A builds on it, so it lands after).
    for (const o of h.keys()) if (antiLists(c, o, courses) || (antiLists(o, c, courses) && !buildsOn(c, o, courses))) return false;
    return true;
  };
  // What a course still needs for its prerequisites, one course from each list it misses (the one that costs
  // least, counting its own prerequisites, two deep); null when nothing can meet them.
  const prereqs = (c, base, needed, depth = 0) => {
    const tree = courses[c]?.[2];
    const cx = ownCtx(c, hctx);
    if (!tree?.length || holds(tree, base, cx) !== false) return [];
    if (depth > 2) return null;
    const h = new Map(base);
    const out = [];
    for (let round = 0; round < 3 && holds(tree, h, cx) === false; round++) {
      const groups = why(tree, h, cx).groups.filter((g) => !g.some((x) => has(h, x, hctx)));
      if (!groups.length) return null;
      for (const g of groups) {
        if (g.some((x) => has(h, x, hctx))) continue;
        let best = null;
        for (const x of g) {
          if (!usable(x, h)) continue;
          const sub = prereqs(x, h, needed, depth + 1);
          if (!sub) continue;
          // Its own prerequisites cost less when the plans ask for them anyway.
          const cost = sub.reduce((t, y) => t + (needed.has(y) ? 0.25 : 1), 0) + (needed.has(x) ? 0.5 : 1) + (runs(x) || !anyRuns ? 0 : 1) + (odd(x) ? 1.5 : 0) + (advanced(x) ? 0.5 : 0) + (byConsent(courses, x) ? 0.5 : 0) - 0.2 * fit(x);
          if (!best || cost < best.cost) best = { cost, list: [...sub, x] };
        }
        if (!best) return null;
        for (const x of best.list) {
          if (h.has(x)) continue;
          addPlanned(h, x, { units: courses[x]?.[1] ?? UNIT });
          out.push(x);
        }
      }
    }
    return holds(tree, h, cx) === false ? null : out;
  };
  const out = [];
  // Each course that would count toward something still open, and the plans it would count toward; a cross-listed
  // course meets what each of its codes would (SOC 327 is LS 327 too).
  const openNeeds = () => {
    const { avail } = evaluateAll(plans, have, { courses, faculty });
    const needed = new Map();
    plans.forEach((p, k) => {
      for (const pl of pools(p, have, { courses, equiv, avail: avail[k], faculty })) {
        for (const c of pl.codes) {
          for (const x of [c, ...(courses[c]?.[6] ?? [])]) {
            const ks = needed.get(x) ?? [];
            if (!ks.includes(k)) ks.push(k);
            needed.set(x, ks);
          }
        }
      }
    });
    return needed;
  };
  // The prerequisites of courses going in anyway (complete: a plan's required courses), picked as above.
  if (complete.length) {
    const needed = openNeeds();
    for (const c of complete) {
      const pre = prereqs(c, have, needed) ?? [];
      for (const p of pre) {
        addPlanned(have, p, { units: courses[p]?.[1] ?? UNIT });
        out.push({ code: p, plans: needed.get(p) ?? [], for: c });
      }
    }
  }
  for (let step = 0; step < limit; step++) {
    const needed = openNeeds();
    // Courses the planned ones build on (MATH 137 before MATH 138): among equals, the one the plans lead from.
    const leads = new Map();
    for (const c of have.keys()) for (const x of antiCodes(courses[baseCode(c)]?.[2])) leads.set(x, (leads.get(x) ?? 0) + 1);
    const gainOf = (ks) => {
      const deg = ks.filter((k) => plans[k].t === 'Degree Requirements').length;
      const pair = ks.some((k) => plans[k].t === 'Major') && ks.some((k) => plans[k].t === 'Specialization');
      return Math.min(ks.length - deg, pair ? 3 : 2) + deg;
    };
    const cands = [...needed]
      .map(([c, ks]) => ({ c, ks, gain: gainOf(ks), runs: Math.min(runs(c), 4), odd: odd(c) }))
      .filter((x) => x.gain > 0)
      .map((x) => ({ ...x, top: worth(x.gain, x.c) }))
      .sort((a, b) => b.top - a.top || a.odd - b.odd || yearOf(a.c) - yearOf(b.c) || b.runs - a.runs || (a.c < b.c ? -1 : 1));
    let best = null;
    let looked = 0;
    for (const x of cands) {
      // A course scores its gain at most, unless prerequisites that count too come with it: stop once nothing
      // left could beat the best by itself.
      if (best && x.top + 0.05 <= best.score && looked > 60) break;
      if (++looked > 600) break;
      if (!usable(x.c, have)) continue;
      const pre = prereqs(x.c, have, needed);
      if (!pre) continue;
      // The course and the prerequisites it brings, together: what they count toward for each course they cost.
      const gain = worth(x.gain, x.c) + pre.reduce((t, p) => t + (needed.has(p) ? worth(gainOf(needed.get(p)), p) : 0), 0);
      const cost = 1 + pre.length + (x.runs || !anyRuns ? 0 : 0.75) + (x.odd ? 1.5 : 0) + (advanced(x.c) ? 0.5 : 0) + (byConsent(courses, x.c) ? 0.5 : 0);
      // Among equals: one meant for the plans' faculty, what the plans build on, then lower levels (fewer
      // prerequisites to come), then ones that run in more terms.
      const score = gain / cost + 0.02 * fit(x.c) + 0.01 * Math.min(leads.get(x.c) ?? 0, 4) - 0.003 * (yearOf(x.c) - 1) + 0.002 * x.runs;
      if (!best || score > best.score) best = { ...x, pre, score };
    }
    if (!best) break;
    for (const p of best.pre) {
      addPlanned(have, p, { units: courses[p]?.[1] ?? UNIT });
      out.push({ code: p, plans: needed.get(p) ?? [], for: best.c });
    }
    addPlanned(have, best.c, { units: courses[best.c]?.[1] ?? UNIT });
    out.push({ code: best.c, plans: best.ks });
  }
  // With a goal and the degree's total units: its free electives, from the courses that fit the goal best (with
  // up to two prerequisites each, which count as electives too), until the degree's units are reached.
  if (goal && total) {
    // The subjects the plans themselves name: a program's own courses are electives only for its students.
    const named = new Set();
    const walk = (nodes) => nodes.forEach((n) => (n.c?.forEach((c) => named.add(numbered(c)?.[0])), n.subj?.forEach((x) => named.add(x)), n.i && walk(n.i)));
    const sec = (x) => (walk(x.r), (x.l ?? []).forEach(sec));
    plans.forEach((p) => p.req.forEach(sec));
    const open = (c) => !OWN_SUBJECTS.has(numbered(c)?.[0]) || named.has(numbered(c)?.[0]);
    const unitsNow = () => [...have].reduce((t, [k, x]) => t + (WORK_COURSE.test(k) || isPlaceholder(k) ? 0 : (x.units ?? UNIT)), 0);
    const pool = [...goal].filter(([c, r]) => r >= 0.12 && courses[c]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 500).map(([c]) => c);
    const none = new Map();
    for (let step = 0; step < limit && unitsNow() < total - 1e-6; step++) {
      let best = null;
      for (const c of pool) {
        const r = rel(c);
        if (best && r + 0.02 <= best.score) break;
        if (!open(c) || !usable(c, have) || odd(c)) continue;
        const pre = prereqs(c, have, none);
        if (!pre || pre.length > 2) continue;
        const cost = 1 + pre.length + (runs(c) || !anyRuns ? 0 : 0.75) + (advanced(c) ? 0.5 : 0) + (byConsent(courses, c) ? 0.5 : 0);
        const score = (r + pre.reduce((t, p) => t + rel(p), 0)) / cost;
        if (!best || score > best.score) best = { c, pre, score };
      }
      if (!best) break;
      for (const p of best.pre) {
        addPlanned(have, p, { units: courses[p]?.[1] ?? UNIT });
        out.push({ code: p, plans: [], for: best.c, goal: rel(p) });
      }
      addPlanned(have, best.c, { units: courses[best.c]?.[1] ?? UNIT });
      out.push({ code: best.c, plans: [], goal: rel(best.c) });
    }
  }
  if (goal) for (const x of out) x.goal ??= rel(x.code);
  return out;
}

/**
 * Programs still within reach: each one's courses still needed, given what's planned. programs: the data
 * file's list; chosen: slugs already picked; cant: slug → Set of slugs it can't go with.
 */
export function directions(programs, planned, { chosen = [], cant = new Map(), clash = null, courses = {}, types = null } = {}) {
  const out = [];
  for (const p of programs) {
    if (chosen.includes(p.s) || (types && !types.includes(p.t))) continue;
    const r = evaluate(p, planned, { courses });
    if (!r.need) continue;
    const blocked = chosen.filter((c) => (clash ? clash(p.s, c) : cant.get(p.s)?.has(c) || cant.get(c)?.has(p.s)));
    out.push({ p, need: r.need, have: r.have, left: r.need - r.have, unknown: r.unknown, blocked });
  }
  return out.sort((a, b) => a.blocked.length - b.blocked.length || a.left - b.left || b.have - a.have || a.p.n.localeCompare(b.p.n));
}

/** Units total a program states ("Complete a total of 20.0 units"), if any. */
export const totalUnits = (p) => p.tu ?? null;

// The usual short forms of the degrees majors lead to ("Computer Science" is a BCS or a BMath; Psychology a BA or a
// BSc). Ones without a well-known short form keep the name alone.
const DEGREES = {
  'Bachelor of Arts': 'BA',
  'Bachelor of Science': 'BSc',
  'Bachelor of Mathematics': 'BMath',
  'Bachelor of Applied Science': 'BASc',
  'Bachelor of Environmental Studies': 'BES',
  'Bachelor of Computer Science': 'BCS',
  'Bachelor of Accounting and Financial Management': 'BAFM',
  'Bachelor of Computing and Financial Management': 'BCFM',
  'Bachelor of Software Engineering': 'BSE',
  'Bachelor of Knowledge Integration': 'BKI',
  'Bachelor of Global Business and Digital Arts': 'BGBDA',
  'Bachelor of Architectural Studies': 'BAS',
  'Bachelor of Public Health': 'BPH',
  'Bachelor of Social Work': 'BSW',
  'Bachelor of Business Administration': 'BBA',
  'Doctor of Optometry': 'OD',
  'Doctor of Pharmacy': 'PharmD',
};
/**
 * A plan's short name and kind, for chips and lists, and what the calendar's name says it's of: "Computer Science"
 * · BCS Honours (of Bachelor of Computer Science), "Financial Markets" · Specialization (of Accounting and Financial
 * Management), "Economics" · Minor, "Business and Entrepreneurship" · Diploma. The calendar's whole name stays the
 * title.
 */
export function planParts(p) {
  if (!p) return { name: '', kind: '', of: '' };
  const n = String(p.n ?? '');
  const par = /\s*\(([^()]*)\)\s*$/.exec(n);
  const bare = par ? n.slice(0, par.index) : n;
  if (p.t === 'Major') {
    // "(Bachelor of Arts - Honours)", "(Joint Honours)", or two degrees: "(Bachelor of Arts - Three-Year General and
    // Bachelor of Social Work - Honours)", "(Bachelor of Business Administration and Bachelor of Mathematics - Honours)".
    const parts = (par?.[1] ?? '').split(/ and (?=Bachelor of |Doctor of )/).filter(Boolean);
    const degrees = [];
    const kind = parts
      .map((x) => {
        const m = /^(?:(.*?)\s*[-–,]\s*)?(Joint Honours.*|Honours|Four-Year General|Three-Year General)$/.exec(x);
        const degree = m ? (m[1] ?? '') : x;
        if (degree) degrees.push(degree);
        return [DEGREES[degree] ?? (parts.length > 1 ? degree : ''), m?.[2]].filter(Boolean).join(' ');
      })
      .filter(Boolean)
      .join(' and ');
    return { name: bare || n, kind: kind || 'Major', of: degrees.join(' and ') };
  }
  if (p.t === 'Degree Requirements') return { name: bare.replace(/\s*Degree Requirements$/, '') || n, kind: 'Degree requirements', of: par?.[1] ?? '' };
  if (p.t === 'Specialization') return { name: bare.replace(/\s+Specialization$/, '') || n, kind: 'Specialization', of: par?.[1] ?? '' };
  const name = n.replace(/^(?:Diploma|Certificate) in /, '').replace(/\s+(?:Minor|Option|Diploma|Certificate)$/, '');
  return { name: name || n, kind: p.t, of: '' };
}

const COLLEGES = /(Renison|Conrad Grebel|St\. Jerome's|United)/;
/**
 * Where a plan sits, the way the calendar listed academic plans: "Faculty of Arts with Renison University College"
 * is Arts, at Renison; "Faculties of Engineering and Mathematics" a group of its own; none (EDGE) no group ('').
 */
export function facultyOf(p) {
  const f = String(p?.f ?? '');
  const college = new RegExp(`(?:with |^)${COLLEGES.source}`).exec(f)?.[1] ?? null;
  const one = /^Faculty of ([A-Za-z]+)/.exec(f)?.[1];
  if (one) return { group: one, college };
  const joint = /^Faculties of (.+)$/.exec(f)?.[1];
  if (joint) return { group: joint.replace(/,? and /g, ' and '), college: null };
  return { group: college ? 'Arts' : '', college };
}
/** The one faculty whose regulations a major's students go by: a joint program's is the one that runs it (Software
 *  Engineering: Engineering; Computing and Financial Management and BMath plans: Mathematics; else the first). */
export function homeFaculty(p) {
  if (!p) return '';
  const g = facultyOf(p).group;
  if (FACULTY_ORDER.includes(g)) return g;
  const n = String(p.n ?? '');
  if (/Software Engineering/.test(n)) return 'Engineering';
  if (g.includes('Mathematics') && /Computing and Financial Management|Bachelor of (?:Mathematics|Computer Science)/.test(n)) return 'Mathematics';
  return FACULTY_ORDER.find((f) => g.includes(f)) ?? '';
}
/** Faculties in the calendar's order, then joint ones A to Z, then plans in none. */
export const FACULTY_ORDER = ['Arts', 'Engineering', 'Environment', 'Health', 'Mathematics', 'Science'];
export const facultyRank = (g) => (FACULTY_ORDER.includes(g) ? FACULTY_ORDER.indexOf(g) : g ? 50 : 99);

// ---------------- loads and overloads ----------------

// What a term holds before it's an overload, and who may take one, faculty by faculty: each faculty's regulations
// in the 2023–24 calendar (academic-calendar-archive.uwaterloo.ca: ARTS-Course-Load, SCI-Term-Unit-Load,
// MATH-Math-Faculty-Policies, ENV-Courses-Enrolment-and-Grades, HEA-Course-Load) and Engineering's advising pages
// (an extra course from 2A; none in 1A). No faculty gives one in 1A: each rule rests on an average or on courses
// already completed. In 1B only Mathematics and Science do, on an 80% average from 1A; Engineering leaves 1B to its
// First-Year Office. from: the first level its own rule can apply; avg: the average it asks for; units: the most
// units a term before permission, where the calendar counts in units.
export const LOAD_RULES = {
  Arts: { say: 'a sixth course takes your advisor’s permission and an overall average of 75% on at least 10 completed courses', from: '2A', avg: 75 },
  Engineering: { say: 'an extra course is for 2A and up, with 75% in your last study term and your advisor’s approval (3.5 units at most); in 1B it’s the First-Year Engineering Office’s call', from: '2A', avg: 75 },
  Environment: { say: 'more than 2.5 units takes your advisor’s approval for exceptional circumstances (3.0 or 3.25 units; 3.5 by petition)', from: null },
  Health: { say: 'five courses (2.5 units) is the load its calendar gives; more is your advisor’s call', from: null },
  Mathematics: { say: 'up to 2.75 units without asking; Excellent standing (a cumulative average of 80% or more) raises that to 3.25', from: '1B', avg: 80, units: 2.75 },
  Science: { say: 'five lecture courses and their labs, 3.25 units at most; a sixth lecture course normally takes a cumulative average above 80% (a seventh, 90% and a petition)', from: '1B', avg: 80, units: 3.25 },
};
/** The faculty a rule goes by: "Mathematics and Arts" → Mathematics (the first the calendar's order names). */
const loadFaculty = (faculty) => FACULTY_ORDER.find((f) => String(faculty ?? '').includes(f)) ?? '';
/** A term's load: its courses (n), the ones of half a unit or more (lec: a lab or a quarter course rides along with
 *  them), and its units. PD courses and work-term reports aren't in it. */
export function termLoad(codes, courses = {}) {
  let n = 0;
  let lec = 0;
  let units = 0;
  for (const raw of codes ?? []) {
    const c = baseCode(raw ?? '');
    if (!c || WORK_COURSE.test(c)) continue;
    const u = isPlaceholder(c) ? UNIT : courses[c]?.[1] ?? UNIT;
    n++;
    units += u;
    if (u >= UNIT) lec++;
  }
  return { n, lec, units };
}
/** How far over a usual load a term is: 0 not, 1 an overload, 2 two courses or more over. normal: courses a term
 *  (5); fixed: it's a term-by-term program's own number, which counts every course, labs too. Mathematics and
 *  Science also count in units (2.75 and 3.25). */
export function overload(load, { normal = 5, faculty = '', fixed = false } = {}) {
  if (fixed) return load.n > normal + 1 ? 2 : load.n > normal ? 1 : 0;
  const cap = LOAD_RULES[loadFaculty(faculty)]?.units;
  return load.lec > normal + 1 ? 2 : load.lec > normal || (cap != null && load.units > cap + 1e-9) ? 1 : 0;
}
/** Whether a faculty gives an overload at a level. → {can: false | 'avg' | 'ask', avg, text}: no; yes with an
 *  average (avg); or only by asking (no rule of its own to plan on). */
export function overloadRule(faculty, level) {
  const f = loadFaculty(faculty);
  const r = LOAD_RULES[f];
  const first = level === '1A' || level === '1B';
  if (!r) return { can: level === '1A' ? false : 'ask', avg: null, text: level === '1A' ? 'No faculty gives a first-term student an overload: each one’s rule rests on an average or on courses already completed.' : 'An overload takes your faculty’s permission, usually on an average of 75 or 80%.' };
  const rule = `${f}: ${r.say}.`;
  if (level === '1A') return { can: false, avg: null, text: `No overload in 1A. ${rule}` };
  if (level === '1B') {
    if (r.from === '1B') return { can: 'avg', avg: r.avg, text: `In 1B it takes an average of ${r.avg}% in 1A. ${rule}` };
    if (r.from === '2A' && f === 'Arts') return { can: false, avg: null, text: `No overload in first year. ${rule}` };
    return { can: 'ask', avg: null, text: `Not in 1B without asking. ${rule}` };
  }
  return { can: r.avg && !first ? 'avg' : 'ask', avg: r.avg ?? null, text: `${rule[0].toUpperCase()}${rule.slice(1)}` };
}

// ---------------- going deep in a field ----------------

// Someone in any program names a field ("astrophysics", "music", "optimization") and wants the real way into it
// from where they stand: the deep courses they can reach, and what those take first. A course is in a route
// because it's a destination or because a destination needs it, and for no other reason: an elective that leads
// nowhere isn't in it. What can't be reached is reported with the rule that closes it (walls), and which single
// override would open the most (keys). The page scores courses against the goal (fit) and lays the result out in
// terms (arrange); this picks. (handoff notes: the user's "batch export" plan is the bar.)

// When a course runs. A course's [5] counts its terms by season over the last four years; data.ran (built in
// scripts/lib/pathways.mjs) has which terms, for the courses that don't run every year in each season they run:
// {from: the first term of the window, c: {CODE: bits, the window's terms oldest first}}. AMATH 343 runs in odd
// Falls; AMATH 446 first ran in Winter 2027; a course that stopped two years ago is unlikely to come back.
const termYear = (t) => 1900 + Number(String(t).slice(0, 3));
const termSeason = (t) => ({ 1: 'W', 5: 'S', 9: 'F' })[String(t).slice(-1)];
const SEASON_NAME = { F: 'Fall', W: 'Winter', S: 'Spring' };
const ranWindow = (ran) => {
  if (!ran?.from) return [];
  if (!ran.terms) {
    const out = [];
    for (let t = String(ran.from), k = 0; k < (ran.n ?? 14); k++, t = nextTerm(t)) out.push(t);
    Object.defineProperty(ran, 'terms', { value: out, enumerable: false });
  }
  return ran.terms;
};
/**
 * Will a course run in a term? → {v: 'yes' | 'no' | 'maybe', why}. why, for the ones that aren't plain: "every
 * other Fall (2023, 2025)", "new: first ran Winter 2027", "ran in some Falls lately (2022, 2025)", "hasn't run
 * since Fall 2023". Within the window (the terms already published) it's what happened.
 */
export function expected(code, term, courses, ran = null) {
  const s = courses[code]?.[5];
  const any = Boolean(s && s[0] + s[1] + s[2]);
  const season = termSeason(term);
  if (!any) return { v: s ? 'no' : 'yes', why: s ? 'hasn’t run in the last four years' : '' };
  if (!s['FWS'.indexOf(season)]) return { v: 'no', why: `doesn’t run in ${SEASON_NAME[season]}` };
  const bits = ran?.c?.[code];
  if (bits == null) return { v: 'yes', why: '' };
  const terms = ranWindow(ran);
  const k = terms.indexOf(String(term));
  if (k >= 0) return (bits >> k) & 1 ? { v: 'yes', why: '' } : { v: 'no', why: `not in the ${SEASON_NAME[season]} ${termYear(term)} schedule` };
  // Past the window: this season's history in it, oldest first. The record has gaps (a term whose sections weren't
  // saved), so one missing year in a run of them is a gap, not a pattern.
  const mine = terms.map((t, i) => [t, (bits >> i) & 1]).filter(([t]) => termSeason(t) === season);
  const hits = mine.filter(([, b]) => b).map(([t]) => termYear(t));
  const years = mine.map(([t]) => termYear(t));
  const name = SEASON_NAME[season];
  const y = termYear(term);
  if (!hits.length) return { v: 'no', why: `doesn’t run in ${name}` };
  const since = years.filter((x) => x > hits.at(-1)).length; // this season's terms since it last ran
  const odd = hits[0] % 2;
  if (hits.length >= 2 && hits.every((h) => h % 2 === odd) && years.filter((x) => x >= hits[0] && x % 2 === odd).every((x) => hits.includes(x)) && since <= 1) {
    return y % 2 === odd ? { v: 'yes', why: `every other ${name} (${hits.join(', ')})` } : { v: 'no', why: `every other ${name} (${hits.join(', ')}): not ${y}` };
  }
  if ((hits.length >= 2 && mine.slice(-2).every(([, b]) => b)) || (hits.length >= years.length - 1 && since === 0)) return { v: 'yes', why: '' };
  if (hits.length === 1 && since === 0) return { v: 'maybe', why: `new: first ran ${name} ${hits[0]}` };
  if (since >= 2) return { v: 'no', why: `hasn’t run since ${name} ${hits.at(-1)}` };
  return { v: 'maybe', why: `ran in some ${name}s lately (${hits.join(', ')})` };
}

/** Average gates in a tree: "Earned a minimum cumulative average of 80%" → [{av: 80, of: 'cumulative', text}]. */
export function gatesOf(tree) {
  const out = [];
  const walk = (ns) => {
    for (const n of Array.isArray(ns) ? ns : []) {
      if (n.g) walk(n.i);
      else if (n.av) out.push({ av: n.av, of: n.of ?? 'cumulative', text: n.t });
      else if (n.t) {
        const m = AVERAGE.exec(n.t);
        if (m) out.push({ av: Number(m[2]), of: averageOf(m[1]), text: n.t });
      }
    }
  };
  walk(tree);
  return out;
}
// "Earned a minimum cumulative average of 80%", "… major average of 75.0%", "… Psychology major average of 75%",
// "… overall average of 70%" (scripts/lib/pathways.mjs reads the same into av and of).
export const AVERAGE = /\bminimum (cumulative |overall |(?:[A-Z][\w&-]*(?: [A-Z][\w&-]*)* )?(?:major |cumulative major )?)?average(?: of)? (\d+(?:\.\d+)?)\s*%?/i;
// Whose average: 'cumulative', 'major', or the subject's words ("psychology", "political science", "hrm").
export const averageOf = (w) => {
  const x = String(w ?? '').trim().toLowerCase();
  const rest = x.replace(/\b(?:cumulative|overall|major)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return rest || (/\bmajor\b/.test(x) ? 'major' : 'cumulative');
};

/**
 * Lays courses out in terms: each in the first term where its prerequisites are in earlier terms (corequisites
 * the same term or earlier) and it's expected to run. When a term has more ready than room, the one with the
 * earliest deadline goes first: the last term it can take and still leave room for what waits on it (a Fall-only
 * course has the last Fall; AMATH 250, which AMATH 445 needs and AMATH 445 runs only in Winter, has the term
 * before the last Winter). Then the ones more of the rest wait on, then the better destination.
 *   rows: [{kind: 'study'|'coop'|'off', term, codes}]; want: codes, prerequisites first; per: the most of them a
 *   term; max: the most courses a term in all (what's there counts, a course under half a unit, a lab, riding
 *   along with its lecture); slots: the cells a term has; from: the first row to use; ran: data.ran;
 *   weight: Map code → how much it matters, for two that want the same last seat (the better destination wins);
 *   had: codes held before the first row (credits coming in); swap: a course may take the place of a course the
 *   plan left open in a term (standsFor: an Elective, or a placeholder of its own subject and level).
 * → {placed: [{code, row, last, maybe, takes}], left: [codes], late: [codes], free, open}. last: its last chance in
 *   these terms; maybe: the term isn't confirmed (a new course); takes: the placeholder it took the place of; late:
 *   ones that can't fit these terms however they're laid out; free, open: Map row → seats left afterwards (empty
 *   ones; and those plus the open placeholders).
 */
export function schedule(rows, want, { courses = {}, per = 5, max = 6, from = 0, equiv, plans = [], ran = null, weight = null, had = [], swap = false, slots = 7 } = {}) {
  const lv = levels(rows);
  const cells = rows.map((r) => (r.kind !== 'off' ? (r.codes ?? []).filter(Boolean).map(baseCode) : []));
  // A load counts courses of half a unit or more (a lab rides along with its lecture), as arrange does.
  const weighs = (c) => isPlaceholder(c) || (courses[c]?.[1] ?? UNIT) >= UNIT;
  // swap: an open placeholder in these terms is a seat too, for a course it could be (standsFor): an Elective for
  // any of them, "MUSIC 2XX" for a MUSIC course at that level. What takes one is placed with {takes}, and the
  // placeholder is gone from the term, so the term holds as many courses as it did.
  const openAt = rows.map((r, i) => (swap && r.kind === 'study' && i >= from ? cells[i].filter(isPlaceholder) : []));
  const held = [...had].map(baseCode);
  const study = rows.map((r, i) => (r.kind === 'study' && i >= from ? i : -1)).filter((i) => i >= 0);
  const wanted = [...new Set(want)].filter((c) => !held.includes(c) && !cells.some((x) => x.includes(c)));
  const set = new Set(wanted);
  const idx = new Map(wanted.map((c, k) => [c, k]));
  const exp = new Map();
  const runsIn = (c, i) => {
    const key = `${c}|${i}`;
    if (!exp.has(key)) exp.set(key, expected(c, rows[i].term, courses, ran).v);
    return exp.get(key);
  };
  // What waits on what, among the courses being placed: as a prerequisite (an earlier term) or a corequisite.
  const waits = new Map();
  const coWaits = new Map();
  for (const c of wanted) {
    for (const x of new Set(needCodes(courses[c]?.[2]))) if (set.has(x) && x !== c) waits.set(x, [...(waits.get(x) ?? []), c]);
    for (const x of new Set(needCodes(courses[c]?.[3]))) if (set.has(x) && x !== c) coWaits.set(x, [...(coWaits.get(x) ?? []), c]);
  }
  const hmemo = new Map();
  const height = (c, seen = new Set()) => {
    if (hmemo.has(c)) return hmemo.get(c);
    if (seen.has(c)) return 0;
    seen.add(c);
    const h = Math.max(0, ...(waits.get(c) ?? []).map((x) => 1 + height(x, seen)));
    hmemo.set(c, h);
    return h;
  };
  // The earliest term each could go in (its prerequisites as early as they can), and the latest it can and still
  // leave room for what waits on it. A course whose earliest is after its latest can't fit these terms: it neither
  // holds a seat nor pulls its prerequisites forward (CO 466, Fall-only, wanting CS 370 a term before it's ready).
  // (Worked out by repeating until nothing changes: a lab and its lecture name each other.)
  const pre = new Map(wanted.map((c) => [c, [...new Set(needCodes(courses[c]?.[2]))].filter((x) => set.has(x) && x !== c)]));
  const co = new Map(wanted.map((c) => [c, [...new Set(needCodes(courses[c]?.[3]))].filter((x) => set.has(x) && x !== c)]));
  const back = [...study].reverse();
  const rel = new Map(wanted.map((c) => [c, study.find((i) => runsIn(c, i) !== 'no') ?? Infinity]));
  for (let k = 0, changed = true; changed && k < wanted.length + 2; k++) {
    changed = false;
    for (const c of wanted) {
      const after = Math.max(-1, ...pre.get(c).map((x) => rel.get(x)));
      const along = Math.max(-1, ...co.get(c).map((x) => rel.get(x)));
      const v = study.find((i) => i > after && i >= along && runsIn(c, i) !== 'no') ?? Infinity;
      if (v !== rel.get(c)) (rel.set(c, v), (changed = true));
    }
  }
  let ok = new Set(wanted);
  let dl = new Map();
  for (let pass = 0; pass < 4; pass++) {
    dl = new Map(wanted.map((c) => [c, back.find((i) => runsIn(c, i) !== 'no') ?? -1]));
    for (let k = 0, changed = true; changed && k < wanted.length + 2; k++) {
      changed = false;
      for (const c of wanted) {
        const before = Math.min(Infinity, ...(waits.get(c) ?? []).filter((x) => ok.has(x)).map((x) => dl.get(x)));
        const by = Math.min(Infinity, ...(coWaits.get(c) ?? []).filter((x) => ok.has(x)).map((x) => dl.get(x)));
        const v = back.find((i) => i < before && i <= by && runsIn(c, i) !== 'no') ?? -1;
        if (v !== dl.get(c)) (dl.set(c, v), (changed = true));
      }
    }
    const next = new Set(wanted.filter((c) => rel.get(c) <= dl.get(c)));
    if (next.size === ok.size && [...next].every((c) => ok.has(c))) break;
    ok = next;
  }
  const deadline = (c) => dl.get(c) ?? -1;
  const fits = (c) => rel.get(c) <= deadline(c);
  const done = (i) => new Set([...held, ...cells.slice(0, i).flat()]);
  const ctxAt = (c, i) => ownCtx(c, { level: lv[i], plans, equiv });
  const placed = [];
  const pending = new Set(wanted);
  for (const i of study) {
    if (!pending.size) break;
    const before = done(i);
    const mine = placed.filter((p) => p.row === i).length;
    const empty = Math.max(0, Math.min(max - cells[i].filter(weighs).length, slots - cells[i].length));
    if (per - mine <= 0 || (empty <= 0 && !openAt[i].length)) continue;
    const ready = [...pending].filter((c) => runsIn(c, i) !== 'no' && holds(courses[c]?.[2], before, ctxAt(c, i)) !== false);
    // Scarcity: how many of the terms left it could still go in.
    const chances = (c) => study.filter((x) => x >= i && runsIn(c, x) === 'yes').length;
    // Past its deadline, or never able to make it: after the rest.
    const rank = (c) => [runsIn(c, i) === 'maybe' ? 1 : 0, !fits(c) || deadline(c) < i ? Infinity : deadline(c), -height(c), -(weight?.get(c) ?? 0), chances(c), idx.get(c)];
    const cmp = (a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      for (let k = 0; k < ra.length; k++) if (ra[k] !== rb[k]) return ra[k] - rb[k];
      return 0;
    };
    ready.sort(cmp);
    let pick = [];
    let took = new Map();
    for (let round = 0; round < 4; round++) {
      pick = [];
      took = new Map();
      const open = [...openAt[i]];
      let free = empty;
      let room = slots - cells[i].length;
      for (const c of ready) {
        if (pick.length >= per - mine) break;
        // Its own kind of seat first (a MUSIC 2XX for MUSIC 270), then an elective's, then an empty one.
        let k = open.findIndex((ph) => ph !== 'ELECTIVE' && standsFor(ph, c));
        if (k < 0) k = open.findIndex((ph) => standsFor(ph, c));
        if (k >= 0) took.set(c, open.splice(k, 1)[0]);
        else if (room > 0 && (free > 0 || !weighs(c))) {
          room--;
          if (weighs(c)) free--;
        } else continue;
        pick.push(c);
      }
      // A corequisite has to be in this term or before: drop what's missing one, and fill again.
      const here = new Set([...before, ...cells[i], ...pick]);
      const bad = pick.filter((c) => courses[c]?.[3]?.length && holds(courses[c][3], here, ctxAt(c, i)) === false);
      if (!bad.length) break;
      for (const c of bad) ready.splice(ready.indexOf(c), 1);
    }
    for (const c of pick) {
      const takes = took.get(c);
      if (takes) {
        cells[i].splice(cells[i].indexOf(takes), 1);
        openAt[i].splice(openAt[i].indexOf(takes), 1);
      }
      cells[i].push(c);
      pending.delete(c);
      placed.push({ code: c, row: i, last: runsIn(c, i) !== 'maybe' && chances(c) <= 1 && study.filter((x) => x > i).length > 0, maybe: runsIn(c, i) === 'maybe', ...(takes ? { takes } : {}) });
    }
  }
  // The seats each term still has: free: empty ones; open: those and, with swap, its open placeholders.
  const free = new Map(study.map((i) => [i, Math.max(0, Math.min(max - cells[i].filter(weighs).length, slots - cells[i].length))]));
  const open = new Map(study.map((i) => [i, free.get(i) + openAt[i].length]));
  return { placed, left: wanted.filter((c) => pending.has(c)), late: wanted.filter((c) => !fits(c)), open, free };
}

/** The lowest grade a tree asks of one course it names (0: none). */
function gradeAsked(tree, code) {
  let best = null;
  const walk = (ns) => {
    for (const n of ns ?? []) {
      if (n.g) walk(n.i);
      else if (n.r && n.r !== 'not' && n.c.includes(code)) best = Math.min(best ?? Infinity, n.mg ?? 0);
    }
  };
  walk(tree);
  return best ?? 0;
}
/** The words of a tree's rules that the grid can't confirm ("Must have completed: 4U Calculus and Vectors"). */
function plainRules(tree) {
  const out = [];
  const walk = (ns) => {
    for (const n of ns ?? []) {
      if (n.g) walk(n.i);
      else if (n.t && !n.en && !n.lv && !n.lx && !n.info && !n.only) out.push(n.t);
    }
  };
  walk(tree);
  return out;
}

/**
 * The courses that take someone deep into a field, from what they have.
 *   courses; plans (as for holds: plans.own must not come from a route); have: Map of what's in the grid;
 *   fit: Map code → 0..1, how well a course fits the goal; topics: the same for each of the goal's topics, so one
 *   topic doesn't take every pick ("optimization, numerical computation, machine learning": the calendar has far
 *   more optimization courses open to most students than machine learning ones); anchors: codes the field's own
 *   plan requires; home: subjects the person's own plans name (an engineering subject that isn't one of them comes
 *   after the rest: those courses are kept for their programs' students, even where the calendar doesn't say so);
 *   budget: the most courses to add; most: the most destinations; exclude: codes the person took out;
 *   open: codes to take as open whatever their pages say (an override being tried).
 * → {summits: [{code, score, fit, adds}], spine: [{code, for}], order, walls: [{code, kind, text, blocks}],
 *    keys: [{code, opens}], assume: [{code, mg, for}], check: [{code, text}]}
 *   summits: the destinations, in the order picked; adds: what each one added. order: every course to add,
 *   prerequisites first. walls: what stops the destinations left out, by the course that stops them: kind
 *   'other' (for other programs' students; text: who), 'closed' (not open to these plans), 'anti' (text: the
 *   course held that rules it out) or 'gone' (not offered). keys: a wall an override could open, with the
 *   destinations that would follow. assume: a minimum grade the route counts on. check: a rule the grid can't
 *   confirm, taken as met.
 */
export function route({ courses = {}, plans = [], have = new Map(), fit = new Map(), topics = [], anchors = new Set(), home = new Set(), faculty = {}, equiv, budget = Infinity, most = 12, minFit = 0.3, exclude = new Set(), open = new Set() } = {}) {
  const ctx = { plans, equiv };
  const ran = (c) => {
    const s = courses[c]?.[5];
    return s ? s[0] + s[1] + s[2] : 0;
  };
  const anyRan = Object.values(courses).some((x) => x?.[5] && x[5][0] + x[5][1] + x[5][2] > 0);
  const fitOf = (c) => Math.max(fit.get(c) ?? 0, anchors.has(c) ? 0.6 : 0, ...(courses[c]?.[6] ?? []).map((x) => fit.get(x) ?? 0));
  const homes = homeFaculties(plans);
  const meantFor = (c) => {
    const m = AUDIENCE.exec(courses[c]?.[0] ?? '');
    return m && homes.size ? (homes.has(AUDIENCE_FACULTY[m[1].toLowerCase()]) ? 1 : -1) : 0;
  };
  // How many courses accept each one as a prerequisite: of two versions, the one more of the calendar builds on.
  const accepted = new Map();
  for (const x of Object.values(courses)) if (x && !x[7]) for (const c of new Set(needCodes(x[2]))) accepted.set(c, (accepted.get(c) ?? 0) + 1);
  // And how many of the destinations in view name it: of PHYS 112 and PHYS 122, the one the astrophysics courses
  // ask for (taking the other would rule it out: they're antirequisites).
  const wanted = new Map();

  /** Closures against one set of held courses, with `opened` taken as open. */
  const solve = (held, opened = open) => {
    const memo = new Map();
    const path = new Set();
    const fail = (code, kind, text = '') => ({ list: null, walls: [{ code, kind, text }], assume: [] });
    // Ruled out by a held course, either way round (the next course of a sequence isn't).
    const clash = (c, h) => {
      for (const o of h.keys()) if (o !== c && (antiLists(c, o, courses) || (antiLists(o, c, courses) && !buildsOn(c, o, courses)))) return o;
      return null;
    };
    // Why these plans can't take a course whatever is planned.
    const shut = (c) => {
      const x = courses[c];
      if (!x || x[7] || (anyRan && !ran(c))) return ['gone', ''];
      if (opened.has(c)) return null;
      const no = closedTo(c, courses, plans);
      if (no.length) return ['closed', no.join('; ')];
      return barred(c, courses, plans) ? ['other', barredFor(x[2], plans).join(', or ')] : null;
    };
    /** What taking c adds: {list: prerequisites first, then c, then its corequisites; assume} or {list: null, walls}. */
    const cl = (c, depth = 0) => {
      if (has(held, c, ctx)) return { list: [], walls: [], assume: [] };
      if (memo.has(c)) return memo.get(c);
      const keep = (r) => (memo.set(c, r), r);
      if (exclude.has(c) || isPlaceholder(c) || WORK_COURSE.test(c)) return keep(fail(c, 'gone'));
      const no = shut(c);
      if (no) return keep(fail(c, ...no));
      const stop = clash(c, held);
      if (stop) return keep(fail(c, 'anti', stop));
      if (depth > 10 || path.has(c)) return fail(c, 'gone'); // a loop: not this way, and not remembered
      path.add(c);
      const h = new Map(held);
      const before = [];
      const after = [];
      const walls = [];
      const assume = [];
      const cx = opened.has(c) ? { ...ctx, own: true } : ownCtx(c, ctx);
      const meet = (tree, same) => {
        if (!tree?.length) return true;
        // A corequisite is met in the course's own term, so the course counts as held for it.
        const view = () => (same ? new Map([...h, [c, { units: UNIT }]]) : h);
        for (let round = 0; round < 8 && holds(tree, view(), cx) === false; round++) {
          const groups = why(tree, view(), cx).groups.filter((g) => !g.some((x) => has(view(), x, ctx)));
          if (!groups.length) return false;
          for (const g of groups) {
            if (g.some((x) => has(view(), x, ctx))) continue;
            let best = null;
            const tried = [];
            for (const x of g) {
              if (x === c) continue;
              let sub = cl(x, depth + 1);
              // A lab and its lecture name each other: the pair goes in together.
              if (!sub.list && same && !shut(x) && !clash(x, h) && holds(courses[x]?.[2], view(), ownCtx(x, ctx)) !== false) sub = { list: [x], walls: [], assume: [] };
              if (!sub.list) {
                tried.push(...sub.walls);
                continue;
              }
              const add = sub.list.filter((y) => !h.has(y));
              const stopped = add.map((y) => clash(y, h)).find(Boolean);
              if (stopped) {
                tried.push({ code: x, kind: 'anti', text: stopped });
                continue;
              }
              const mg = gradeAsked(tree, x);
              // Fewest new courses; then the regular version, one meant for their faculty, the lower grade asked,
              // the one more courses accept, and the one that runs.
              const cost = add.length + (secondChoice(x, courses, plans, faculty) ? 0.5 : 0) + (ARRANGED.test(courses[x]?.[0] ?? '') ? 1.5 : 0) + (byConsent(courses, x) ? 0.5 : 0) + (ran(x) || !anyRan ? 0 : 1) - 0.2 * meantFor(x) + mg / 400 - 0.01 * Math.min(accepted.get(x) ?? 0, 20) - 0.15 * Math.min(wanted.get(x) ?? 0, 6);
              if (!best || cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) <= 1e-9 && x < best.x)) best = { cost, add, x, mg, assume: sub.assume };
            }
            if (!best) {
              walls.push(...tried);
              return false;
            }
            for (const y of best.add) {
              h.set(y, { units: courses[y]?.[1] ?? UNIT });
              (same ? after : before).push(y);
            }
            assume.push(...best.assume);
            if (best.mg) assume.push({ code: best.x, mg: best.mg, for: c });
          }
        }
        return holds(tree, view(), cx) !== false;
      };
      const ok = meet(courses[c][2], false) && meet(courses[c][3], true);
      path.delete(c);
      if (ok) return keep({ list: [...before, c, ...after], walls: [], assume });
      // Nothing to add would do it: a course named under "Not completed" is held, or the rule isn't about courses.
      const barredBy = [];
      (function walk(ns) {
        for (const n of ns ?? []) {
          if (n.g) walk(n.i);
          else if (n.r === 'not') barredBy.push(...n.c);
        }
      })(Array.isArray(courses[c][2]) ? courses[c][2] : []);
      const not = barredBy.find((x) => has(h, x, ctx));
      const r = { list: null, walls: walls.length ? walls : [{ code: c, kind: not ? 'anti' : 'gone', text: not ?? '' }], assume: [] };
      // A failure met while another course was being worked out may be that course's doing: not remembered.
      return path.size ? r : keep(r);
    };
    return { cl };
  };

  // The destinations worth reaching: upper-year courses that fit the goal, real ones (not a thesis or a reading
  // course), and not the version of a course that's for students outside the subject. When the field has plans
  // (anchors), its subjects: a course from another subject has to fit the goal well to count (the search finds
  // "music" in a mechatronics course about sound).
  const fieldSubjects = new Set([...anchors].map((c) => numbered(c)?.[0]).filter(Boolean));
  const cands = Object.keys(courses)
    .filter((c) => {
      const x = courses[c];
      if (!x || x[7] || isPlaceholder(c) || WORK_COURSE.test(c) || exclude.has(c) || has(have, c, ctx)) return false;
      if ((anyRan && !ran(c)) || ARRANGED.test(x[0] ?? '')) return false;
      const named = anchors.has(c);
      if (yearOf(c) < (named ? 2 : 3) || (!named && NON_SPECIALIST.test(x[0] ?? ''))) return false;
      if (fieldSubjects.size && !named && !fieldSubjects.has(numbered(c)?.[0]) && (fit.get(c) ?? 0) < 0.6) return false;
      return fitOf(c) >= minFit;
    })
    .map((code) => ({ code, fit: fitOf(code), score: fitOf(code) * (0.7 + 0.3 * Math.min(1, (yearOf(code) - 2) / 2)) * (OWN_SUBJECTS.has(numbered(code)?.[0]) && !home.has(numbered(code)?.[0]) ? 0.75 : 1) }))
    .sort((a, b) => b.score - a.score || (a.code < b.code ? -1 : 1));
  // A course listed under two or three subjects is one course (MUSIC 363 is CMW 363 and RCS 357): it goes in once,
  // under the subject the field names, else the student's own, else the one its description fits best.
  const pref = (c) => [anchors.has(c), fieldSubjects.has(numbered(c)?.[0]), home.has(numbered(c)?.[0]), fit.get(c) ?? 0];
  const better = (a, b) => {
    const [x, y] = [pref(a), pref(b)];
    for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] > y[k];
    return a < b;
  };
  const inCands = new Set(cands.map((s) => s.code));
  cands.splice(0, cands.length, ...cands.filter((s) => !(courses[s.code][6] ?? []).some((t) => inCands.has(t) && better(t, s.code))).slice(0, 120));
  const isCand = new Map(cands.map((s) => [s.code, s]));
  for (const s of cands) for (const c of new Set(needCodes(courses[s.code][2]))) wanted.set(c, (wanted.get(c) ?? 0) + 1);
  // Each candidate's topic: the one it fits best, when there are several.
  const topicOf = new Map(topics.length > 1 ? cands.map((s) => [s.code, topics.reduce((b, m, k) => ((m.get(s.code) ?? 0) > (topics[b].get(s.code) ?? 0) ? k : b), 0)]) : []);
  const perTopic = new Map();

  const held = new Map(have);
  const order = [];
  const summits = [];
  const assume = [];
  let left = budget;
  while (summits.length < most && left > 0) {
    const { cl } = solve(held);
    let best = null;
    for (const s of cands) {
      if (has(held, s.code, ctx)) continue;
      const r = cl(s.code);
      if (!r.list || r.list.length > left) continue;
      // What a destination is worth for what it costs: the courses it adds (the ones it shares with those already
      // picked, or that you have, cost nothing: CO 372 is one course for an Accounting student with CO 250 planned).
      // Within a budget, worth per course; without one, a gentler price, so a deep course a few steps away still
      // beats a shallow one next door.
      const value = s.score + 0.25 * r.list.reduce((t, x) => t + (x === s.code ? 0 : fitOf(x)), 0);
      const spread = topicOf.has(s.code) ? 1 / (1 + 0.4 * (perTopic.get(topicOf.get(s.code)) ?? 0)) : 1;
      const rank = (spread * value) / (Number.isFinite(budget) ? Math.max(1, r.list.length) : 0.75 + 0.25 * r.list.length);
      if (!best || rank > best.rank + 1e-9) best = { s, r, rank };
    }
    if (!best) break;
    for (const x of best.r.list) {
      held.set(x, { units: courses[x]?.[1] ?? UNIT });
      order.push(x);
    }
    assume.push(...best.r.assume);
    summits.push({ code: best.s.code, score: best.s.score, fit: best.s.fit, adds: best.r.list });
    if (topicOf.has(best.s.code)) perTopic.set(topicOf.get(best.s.code), (perTopic.get(topicOf.get(best.s.code)) ?? 0) + 1);
    left -= best.r.list.length;
  }
  // A destination that came in under another one is a destination too; the rest is what they take first.
  const top = new Set(summits.map((s) => s.code));
  for (const x of order) if (!top.has(x) && isCand.has(x)) (top.add(x), summits.push({ code: x, score: isCand.get(x).score, fit: isCand.get(x).fit, adds: [] }));
  const fromStart = solve(have);
  const needs = new Map(summits.map((s) => [s.code, new Set(fromStart.cl(s.code).list ?? [])]));
  const spine = order.filter((x) => !top.has(x)).map((code) => ({ code, for: summits.filter((s) => needs.get(s.code).has(code)).map((s) => s.code) }));

  // What's left out, by what stops it; and the walls one override would open.
  const last = solve(held);
  const walls = new Map();
  const stuck = [];
  for (const s of cands) {
    if (has(held, s.code, ctx)) continue;
    const r = last.cl(s.code);
    if (r.list) continue;
    stuck.push(s.code);
    for (const w of r.walls) {
      const key = `${w.code}|${w.kind}|${w.text}`;
      if (!walls.has(key)) walls.set(key, { ...w, blocks: [] });
      if (!walls.get(key).blocks.includes(s.code)) walls.get(key).blocks.push(s.code);
    }
  }
  // A wall that only keeps you from courses on the edge of the goal isn't one (a mechatronics seminar, for music);
  // nor is an antirequisite of a course the route doesn't take (one way it tried and left).
  const bar = cands[Math.min(cands.length - 1, 11)]?.score ?? 0;
  const wallList = [...walls.values()]
    .filter((w) => w.blocks.some((c) => (isCand.get(c)?.score ?? 0) >= bar) && (w.kind !== 'anti' || has(held, w.text, ctx)))
    .sort((a, b) => b.blocks.length - a.blocks.length || (a.code < b.code ? -1 : 1));
  const keys = [];
  for (const w of wallList.filter((x) => x.kind === 'other' || x.kind === 'closed').slice(0, 8)) {
    if (keys.some((k) => k.code === w.code)) continue;
    const tryIt = solve(held, new Set([...open, w.code]));
    const opens = stuck.filter((c) => tryIt.cl(c).list);
    if (opens.length) keys.push({ code: w.code, opens });
  }
  // When no single override opens anything (STAT 330 needs STAT 230 and MATH 237), the best pair of them.
  if (!keys.length) {
    const top6 = [...new Set(wallList.filter((x) => x.kind === 'other' || x.kind === 'closed').map((w) => w.code))].slice(0, 6);
    let best = null;
    for (let a = 0; a < top6.length; a++) {
      for (let b = a + 1; b < top6.length; b++) {
        const tryIt = solve(held, new Set([...open, top6[a], top6[b]]));
        const opens = stuck.filter((c) => tryIt.cl(c).list);
        if (opens.length && (!best || opens.length > best.opens.length)) best = { code: top6[a], with: top6[b], opens };
      }
    }
    if (best) keys.push(best);
  }
  // A key is worth what it opens; one that opens only courses on the edge of the goal isn't shown.
  const worth = (k) => k.opens.reduce((t, c) => t + (isCand.get(c)?.score ?? 0), 0);
  for (let i = keys.length - 1; i >= 0; i--) if (!keys[i].opens.some((c) => (isCand.get(c)?.score ?? 0) >= bar)) keys.splice(i, 1);
  keys.sort((a, b) => worth(b) - worth(a) || (a.code < b.code ? -1 : 1));

  const seenGrade = new Set();
  const check = order.filter((x) => holds(courses[x][2], held, ownCtx(x, ctx)) === null && plainRules(courses[x][2]).length).map((code) => ({ code, text: plainRules(courses[code][2]).slice(0, 2).join('; ') }));
  // Averages the route counts on ("a minimum cumulative average of 80%"), and for a destination behind one, the
  // best one that isn't, needs nothing more, and runs in the same seasons: what to take if the average falls short.
  const gates = [];
  for (const code of order) {
    const g = gatesOf(courses[code][2]).sort((a, b) => b.av - a.av)[0];
    if (!g) continue;
    const s = summits.find((x) => x.code === code);
    let alt = null;
    if (s) {
      const seasons = courses[code][5] ?? [1, 1, 1];
      const subject = numbered(code)?.[0];
      const fits = cands.filter((c) => !has(held, c.code, ctx) && !gatesOf(courses[c.code][2]).length && (courses[c.code][5] ?? [1, 1, 1]).some((n, k) => n && seasons[k]) && last.cl(c.code).list?.length === 1);
      alt = (fits.find((c) => numbered(c.code)?.[0] === subject) ?? fits[0])?.code ?? null;
    }
    gates.push({ code, av: g.av, of: g.of, ...(alt ? { alt } : {}) });
  }
  const scoreOf = new Map(cands.map((c) => [c.code, c.score]));
  const out = { summits, spine, order, walls: wallList, keys: keys.slice(0, 5), assume: assume.filter((a) => !seenGrade.has(`${a.code}|${a.for}`) && seenGrade.add(`${a.code}|${a.for}`)), check, gates, scoreOf };
  // What one more destination would add, on top of everything picked (deepPlan fills spare seats with it).
  Object.defineProperty(out, 'close', { value: (code) => last.cl(code), enumerable: false });
  Object.defineProperty(out, 'fitOf', { value: fitOf, enumerable: false });
  // Every wall, the ones on the edge of the goal too (what the explorer counts as closed to you).
  Object.defineProperty(out, 'allWalls', { value: [...walls.values()], enumerable: false });
  return out;
}

/**
 * A route that fits in the terms given: route() picks, schedule() lays out, and a destination that doesn't fit
 * (its chain is too long for the terms, or it doesn't run in them) is set aside and the room goes to others.
 * Nothing stays in that isn't a destination placed or needed by one. opts: route()'s, and rows, from, per, max,
 * slots, ran, had, swap for schedule(); pack: fill the empty seats left with more destinations (false: just the
 * route); packTo: only seats before this row (not terms added only for room). → route()'s result for what's
 * placed, plus placed (schedule()'s), later: destinations that didn't fit (for a term or two more).
 */
export function deepPlan(opts) {
  const { rows, from = 0, per = 5, max = 6, ran = null, courses = {}, plans = [], equiv, pack = true, packTo = rows.length, had = [], swap = false, slots = 7 } = opts;
  const exclude = new Set(opts.exclude ?? []);
  const later = [];
  const scores = new Map();
  let r = null;
  let s = null;
  for (let round = 0; round < 8; round++) {
    r = route({ ...opts, exclude });
    for (const [c, v] of r.scoreOf) if (!scores.has(c)) scores.set(c, v);
    // A destination weighs its score; what it takes first, the most of the destinations it's for.
    const weight = new Map(r.summits.map((x) => [x.code, x.score]));
    for (const x of r.spine) weight.set(x.code, Math.max(0, ...x.for.map((c) => weight.get(c) ?? 0)));
    s = schedule(rows, r.order, { courses, per, max, from, equiv, plans, ran, weight, had, swap, slots });
    const placed = new Set(s.placed.map((p) => p.code));
    const lost = r.summits.filter((x) => !placed.has(x.code));
    if (!lost.length) break;
    // The ones that can't fit these terms at all go; otherwise the least of the ones that didn't get a seat, so
    // the others get another try with the room it leaves.
    const late = new Set(s.late);
    const drop = lost.filter((x) => late.has(x.code));
    if (!drop.length) drop.push(lost.reduce((a, b) => (b.score < a.score ? b : a)));
    for (const x of drop) {
      exclude.add(x.code);
      if (!later.includes(x.code)) later.push(x.code);
    }
  }
  // Seats left (a chain that has to wait for MATH 137 leaves the first terms light): more destinations that fit in
  // them without moving anything already placed, the best first.
  // (Extra destinations go only as far as the empty seats: an open elective isn't theirs to take unasked.)
  const seatsAt = (i) => Math.max(0, Math.min(per - s.placed.filter((p) => p.row === i).length, s.free.get(i) ?? 0));
  const seats = () => rows.reduce((t, row, i) => (row.kind !== 'study' || i < from || i >= packTo ? t : t + seatsAt(i)), 0);
  let tries = 0;
  const close = r.close;
  const fitOf = r.fitOf;
  // Only the terms with a seat matter: a candidate that runs in none of their seasons isn't worth a try.
  const openSeasons = () => new Set(rows.flatMap((row, i) => (row.kind !== 'study' || i < from || i >= packTo || seatsAt(i) <= 0 ? [] : ['FWS'.indexOf(termSeason(row.term))])));
  for (const [cand] of pack ? [...scores].sort((a, b) => b[1] - a[1]) : []) {
    if (seats() <= 0 || tries >= 40) break;
    const now = new Set(s.placed.map((p) => p.code));
    if (now.has(cand) || exclude.has(cand) || later.includes(cand)) continue;
    const sn = courses[cand]?.[5];
    if (sn && sn[0] + sn[1] + sn[2] && ![...openSeasons()].some((k) => sn[k])) continue;
    const add = (close?.(cand)?.list ?? []).filter((x) => !r.order.includes(x));
    if (!add.length || add.length > seats()) continue;
    if (add.some((x) => r.order.some((o) => antiLists(x, o, courses) || antiLists(o, x, courses)))) continue;
    tries++;
    const order = [...r.order, ...add];
    const weight = new Map([...r.summits.map((x) => [x.code, x.score]), [cand, scores.get(cand) ?? 0]]);
    const s2 = schedule(rows, order, { courses, per, max, from, equiv, plans, ran, weight, had, swap, slots });
    const p2 = new Set(s2.placed.map((p) => p.code));
    if (![...now].every((x) => p2.has(x)) || !add.every((x) => p2.has(x)) || s2.placed.some((p) => add.includes(p.code) && p.row >= packTo)) continue;
    s = s2;
    r = { ...r, order, summits: [...r.summits, { code: cand, score: scores.get(cand) ?? 0, fit: fitOf?.(cand) ?? 0, adds: add }], spine: [...r.spine, ...add.filter((x) => x !== cand).map((code) => ({ code, for: [cand] }))] };
  }
  // What's left in the layout serves a destination in it.
  const placed = new Set(s.placed.map((p) => p.code));
  const summits = r.summits.filter((x) => placed.has(x.code));
  const top = new Set(summits.map((x) => x.code));
  const spine = r.spine.map((x) => ({ ...x, for: x.for.filter((c) => top.has(c)) })).filter((x) => placed.has(x.code) && x.for.length);
  const keep = new Set([...top, ...spine.map((x) => x.code)]);
  // A corequisite partner (a lab) stays with its course.
  for (const p of s.placed) if (!keep.has(p.code) && needCodes(courses[p.code]?.[3]).some((c) => keep.has(c))) keep.add(p.code);
  return {
    ...r,
    summits,
    spine,
    order: r.order.filter((c) => keep.has(c)),
    placed: s.placed.filter((p) => keep.has(p.code)),
    later: later.filter((c) => !placed.has(c)).sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0)),
    walls: r.walls.filter((w) => w.kind !== 'anti' || keep.has(w.text) || opts.have?.has?.(w.text)),
    gates: r.gates.filter((g) => keep.has(g.code)),
    assume: r.assume.filter((a) => keep.has(a.code)),
    check: r.check.filter((c) => keep.has(c.code)),
  };
}

/**
 * Moving courses up to earlier terms, one term at a time. Each move keeps a course's prerequisites before it, its
 * corequisites with or before it, its season, and clear of antirequisites; a course that has to be taken with
 * another in its term (a lab and its lecture) moves with it or not at all. Order is kept: the earliest courses
 * move first, real courses before placeholders. had: codes held before the first row (credits coming in).
 * → {cells, moves, fill(i, free, first)}: fill puts up to `free` courses into row i from the study rows `first` on.
 */
function mover(rows, { courses = {}, plans = [], equiv, ran = null, skip = new Set(), had = [] } = {}) {
  const lv = levels(rows);
  const cells = rows.map((r) => (r.kind !== 'off' ? (r.codes ?? []).filter(Boolean).map(baseCode) : []));
  const held = [...had].map(baseCode);
  const moves = [];
  // c, from row j up to row i; group: what moves with it.
  const can = (c, i, j, group = []) => {
    if (isPlaceholder(c)) return true;
    const x = courses[c];
    if (!x || expected(c, rows[i].term, courses, ran).v === 'no') return false;
    const before = new Set([...held, ...cells.slice(0, i).flat()]);
    const ctx = ownCtx(c, { level: lv[i], plans, equiv });
    if (holds(x[2], before, ctx) === false) return false;
    if (x[3]?.length && holds(x[3], new Set([...before, ...cells[i], ...group]), ctx) === false) return false;
    if (cells[i].some((o) => antiLists(c, o, courses) || antiLists(o, c, courses))) return false;
    if ([...before].some((o) => antiLists(c, o, courses))) return false;
    // A course it passes on the way up mustn't be one that can't follow it (one listing it as an antirequisite).
    if (cells.slice(i + 1, j).flat().some((o) => antiLists(o, c, courses))) return false;
    return true;
  };
  // hold: terms that keep at least one of their courses whatever is taken from them.
  const hold = new Set();
  const fill = (i, free, first) => {
    for (let j = Math.max(first, i + 1); j < rows.length && free > 0; j++) {
      if (rows[j].kind !== 'study') continue;
      const list = [...cells[j]].sort((a, b) => isPlaceholder(a) - isPlaceholder(b));
      for (const c of list) {
        if (free <= 0) break;
        if (!cells[j].includes(c) || skip.has(c) || WORK_COURSE.test(c)) continue;
        let group = [c];
        if (!can(c, i, j)) {
          const with_ = isPlaceholder(c) ? [] : [...new Set(needCodes(courses[c]?.[3]))].filter((p) => p !== c && cells[j].includes(p) && !skip.has(p));
          if (!with_.length || with_.length + 1 > free) continue;
          group = [c, ...with_];
          if (!group.every((g) => can(g, i, j, group))) continue;
        }
        if (hold.has(j) && cells[j].length - group.length < 1) continue;
        for (const g of group) {
          cells[j].splice(cells[j].indexOf(g), 1);
          cells[i].push(g);
          moves.push({ code: g, from: j, to: i });
          free--;
        }
      }
    }
  };
  return { cells, moves, fill, hold };
}

/**
 * Pausing a program for a route: the courses of the program that can move up into the terms put in, where the
 * route leaves seats (its chains wait on a prerequisite, so it can't fill every seat at once).
 *   rows: [{kind, term, codes}] with the route already in; into: the rows put in; room: Map row → seats to fill.
 * → [{code, from, to}]
 */
export function pullForward(rows, { into = [], room = new Map(), ...opts } = {}) {
  const m = mover(rows, opts);
  const end = Math.max(-1, ...into);
  for (const i of [...into].sort((a, b) => a - b)) m.fill(i, room.get(i) ?? 0, end + 1);
  return m.moves;
}

/**
 * A pause, whole. Your program's next courses move up into the terms put in (pullForward); then the program
 * closes up behind them: each of its study terms, in order, takes courses from the terms after it, so the seats
 * that emptied end up at the end of the plan and no term in the middle is left empty or half empty (a term that
 * was light stays light, and a course that can't move up, for a prerequisite or its season, stays where it is).
 *   drop: placeholders the route's courses stand in for (an open Elective each, say): they come out first.
 *   spare: the plan was whole without its empty last terms, so those come off too (not only ones this emptied).
 * How far a term fills depends on what follows it. Where no work term comes after, each takes as many as it held
 * and the terms left empty at the end come off. A study term with a work term after it can't come off (nor the
 * one the last work term leads into: a degree ends on a study term). When there are such terms, what's left of
 * the program is shared evenly over them and the seats of the terms put in, so none of them stands empty while
 * another is full; nothing dropped empties one, and one that would still end up empty (nothing left runs in its
 * season) keeps the last of its own courses.
 * → {moves: [{code, from, to}], cells: each row's codes afterwards, dropped: [{code, row}], keep: how many rows
 *    are left once the empty study terms at the very end come off}
 */
export function pause(rows, { into = [], room = new Map(), drop = [], spare = false, ...opts } = {}) {
  const end = Math.max(-1, ...into);
  const after = rows.map((r, i) => (r.kind === 'study' && i > end ? i : -1)).filter((i) => i >= 0);
  const lastCoop = rows.findLastIndex((r) => r.kind === 'coop');
  // The last study term that has to stay whatever it holds: the one the last work term leads into.
  const stay = lastCoop > end ? after.find((i) => i > lastCoop) ?? lastCoop : -1;
  const seats = [...into].sort((x, y) => x - y);
  // held: terms that keep the last of their courses, whatever else is taken from them.
  const lay = (held) => {
    const m = mover(rows, opts);
    for (const i of held) m.hold.add(i);
    const size = m.cells.map((c) => c.length);
    const share = after.filter((i) => i <= stay && size[i] > 0);
    // What's dropped comes from a term that can come off once it's empty (the latest of them); failing that,
    // from the fullest of the terms that stay (the latest of those), and never the last course of one.
    const dropped = [];
    for (const ph of drop) {
      const has = after.filter((i) => m.cells[i].includes(ph));
      const tail = has.filter((i) => i > stay);
      const full = has.filter((i) => i <= stay && m.cells[i].length > 1);
      const i = tail.length ? tail.at(-1) : full.length ? full.reduce((x, y) => (m.cells[y].length >= m.cells[x].length ? y : x)) : -1;
      if (i < 0) continue;
      m.cells[i].splice(m.cells[i].lastIndexOf(ph), 1);
      dropped.push({ code: ph, row: i });
    }
    const left = (from) => after.reduce((t, j) => (j >= from ? t + m.cells[j].length : t), 0);
    if (!share.length) {
      for (const i of seats) m.fill(i, room.get(i) ?? 0, end + 1);
      for (const i of after) m.fill(i, size[i] - m.cells[i].length, i + 1);
    } else {
      // An even share: what's still after the terms put in, over their seats and the terms that stay.
      const open = seats.filter((i) => (room.get(i) ?? 0) > 0);
      open.forEach((i, k) => m.fill(i, Math.min(room.get(i), Math.ceil(left(end + 1) / (open.length - k + share.length))), end + 1));
      for (const i of after) {
        const k = share.indexOf(i);
        const target = k < 0 ? size[i] : Math.min(size[i], Math.ceil(left(i) / (share.length - k)));
        m.fill(i, target - m.cells[i].length, i + 1);
      }
    }
    return { m, size, share, dropped };
  };
  // A term that stays and still ends up empty (what was left for it doesn't run in its season) keeps the last of
  // its own courses instead: laid out again with that one held back.
  const held = new Set();
  let out = lay(held);
  for (let n = 0; n < 4; n++) {
    const empty = out.share.filter((i) => !out.m.cells[i].length && !held.has(i));
    if (!empty.length) break;
    for (const i of empty) held.add(i);
    out = lay(held);
  }
  const { m, size, dropped } = out;
  let keep = rows.length;
  let cut = 0;
  while (keep > end + 1) {
    const r = rows[keep - 1];
    if (r.kind === 'off') {
      keep--;
      continue;
    }
    if (r.kind !== 'study' || m.cells[keep - 1].length || keep - 1 <= stay || (!size[keep - 1] && !spare)) break;
    keep--;
    cut++;
  }
  if (!cut) keep = rows.length;
  return { moves: m.moves, cells: m.cells, dropped, keep };
}

/** A plan's field, in plain words: "Astrophysics Minor" → "astrophysics"; "H-Physics & Astronomy" → "physics and astronomy". */
export const fieldName = (p) =>
  String(p?.n ?? p?.c ?? '')
    .replace(/\s*\([^()]*\)\s*$/, '')
    .replace(/\s+(?:minor|option|specialization|diploma|certificate|degree requirements)$/i, '')
    .replace(/^(?:[A-Z]{1,6}(?:\/[A-Z]+)?-)/, '')
    .replace(/&/g, 'and')
    .trim();
const FIELD_WORDS = { math: 'mathematics', maths: 'mathematics', stats: 'statistics', stat: 'statistics', cs: 'computer science', econ: 'economics', bio: 'biology', chem: 'chemistry', psych: 'psychology', neuro: 'neuroscience', astro: 'astrophysics', astronomy: 'astrophysics', physio: 'physiology', ml: 'artificial intelligence', ai: 'artificial intelligence', 'machine learning': 'artificial intelligence', poli: 'political science', 'poli sci': 'political science', 'comp sci': 'computer science', philo: 'philosophy', env: 'environment' };
const plain = (x) => ` ${String(x ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()} `;
/**
 * The plans whose field a goal names ("astrophysics" → the Astrophysics Minor; "organic chemistry" → Chemistry;
 * "pure math" → Pure Mathematics), best first: the field named whole before one it's part of, then a minor (made
 * for students from elsewhere) before a major, before the rest. → [{p, score}]
 */
export function fieldPlans(text, programs = []) {
  const q = plain(text);
  let wide = q;
  for (const [w, x] of Object.entries(FIELD_WORDS)) wide = wide.replace(new RegExp(` ${w} `, 'g'), ` ${x} `);
  if (q.trim().length < 2) return [];
  const asked = [...new Set([q, wide])].filter((x) => x.trim().length >= 3);
  const KIND = { Minor: 3, Major: 2, Specialization: 1, Option: 1, Diploma: 0, Certificate: 0 };
  const out = [];
  for (const p of programs) {
    if (!(p.t in KIND)) continue;
    const f = plain(fieldName(p));
    if (f.trim().length < 3) continue;
    const whole = asked.some((x) => x === f);
    const has = asked.some((x) => x.includes(f) || (f.includes(x) && x.trim().length >= 5));
    if (!whole && !has) continue;
    out.push({ p, score: (whole ? 10 : 5) + KIND[p.t] + (p.t === 'Major' && /^H-/.test(p.c) ? 0.5 : 0) });
  }
  return out.sort((a, b) => b.score - a.score || (a.p.c < b.p.c ? -1 : 1));
}
/** The courses a field's plans name, second year and up: what going deep in it means to the people who teach it. */
export function fieldAnchors(plans, courses) {
  const out = new Set();
  const walk = (ns) => (ns ?? []).forEach((n) => (n.i ? walk(n.i) : n.r && n.r !== 'not' && n.c.forEach((c) => yearOf(c) >= 2 && courses[c] && !courses[c][7] && out.add(c))));
  const section = (x) => (walk(x.r), (x.l ?? []).forEach(section));
  for (const p of plans) (p.req ?? []).forEach(section);
  return out;
}

// ---------------- every plan, laid out ----------------

/** The row a plan sits in: its field ("Economics"), its faculty's options ("Options"), or its own name. */
export const fieldOf = (p) => (/^Options\b/.test(p?.fi ?? '') ? 'Options' : p?.fi || planParts(p).name);

const KIND_ORDER = { Major: 0, Minor: 1, Diploma: 2, Certificate: 3, Option: 4, Specialization: 5 };
const majorRank = (kind) => (/Joint/.test(kind) ? 1 : /Four-Year/.test(kind) ? 2 : /Three-Year/.test(kind) ? 3 : 0);
/**
 * Every plan laid out the way the calendar's lists of academic plans had them: by faculty, then field, A to Z. A
 * field's row has its majors (honours, joint, general), minor, diplomas and the specializations for its majors
 * ("Economics": two majors, a minor, four specializations); a faculty's options share a row. Degree requirements
 * aren't plans to pick. → [{group, rows: [{field, college, plans}]}]
 */
export function byField(programs) {
  // A plan an earlier calendar gave no faculty goes with its field's (Sustainability, AFM's specialization, in Arts).
  const fieldFaculty = new Map();
  for (const p of programs) if (p.f && p.fi && !fieldFaculty.has(p.fi)) fieldFaculty.set(p.fi, p.f);
  const groups = new Map();
  for (const p of programs) {
    if (p.t === 'Degree Requirements') continue;
    const { group } = facultyOf(p.f ? p : { ...p, f: fieldFaculty.get(p.fi) ?? '' });
    const field = fieldOf(p);
    if (!groups.has(group)) groups.set(group, new Map());
    const rows = groups.get(group);
    if (!rows.has(field)) rows.set(field, []);
    rows.get(field).push(p);
  }
  // The field's own majors first (honours, joint, general), then double degrees; minors, diplomas, specializations.
  const order = (field) => (a, b) => {
    const [pa, pb] = [planParts(a), planParts(b)];
    const majors = a.t === 'Major' && b.t === 'Major' ? (pa.name !== field) - (pb.name !== field) || majorRank(pa.kind) - majorRank(pb.kind) : 0;
    return (KIND_ORDER[a.t] ?? 9) - (KIND_ORDER[b.t] ?? 9) || majors || pa.name.localeCompare(pb.name) || a.n.localeCompare(b.n);
  };
  return [...groups]
    .sort((a, b) => facultyRank(a[0]) - facultyRank(b[0]) || a[0].localeCompare(b[0]))
    .map(([group, rows]) => ({
      group,
      rows: [...rows]
        .sort((a, b) => (a[0] === 'Options') - (b[0] === 'Options') || a[0].localeCompare(b[0]))
        .map(([field, plans]) => {
          const colleges = new Set(plans.map((p) => facultyOf(p).college));
          return { field, college: colleges.size === 1 ? [...colleges][0] : null, plans: plans.sort(order(field)) };
        }),
    }));
}

/**
 * What a plan is taken with, as its rules say, and the plans that fit. Arts and Business: "Complete the
 * requirements for a Faculty of Arts honours major or Honours Liberal Studies" (any not in the invalid
 * combinations). A plan open only to some majors (a specialization, most options): one of those. A joint major
 * goes with another major too, but which ones differ by department (its page says), so it names none.
 * → {text, plans} or null.
 */
export function takenWith(p, programs) {
  if (!p) return null;
  const fits = (q) => q.s !== p.s && !(p.cant ?? []).includes(q.s) && !(q.cant ?? []).includes(p.s);
  if (p.t === 'Major' && p.fi === 'Arts and Business') {
    const plans = programs.filter((q) => q.t === 'Major' && fits(q) && facultyOf(q).group === 'Arts' && planParts(q).kind === 'BA Honours');
    return { text: 'Taken with a Faculty of Arts honours major or Honours Liberal Studies', plans };
  }
  if (p.t === 'Major' && /Joint Honours/.test(planParts(p).kind)) return { text: 'A joint major, taken with another major; its page says which', plans: [] };
  const plans = (p.open ?? []).map((s) => programs.find((q) => q.s === s)).filter(Boolean);
  return plans.length ? { text: plans.length === 1 ? 'For students in' : 'For students in one of', plans } : null;
}

/**
 * Graduate programs (grad.json's list) for what's typed into the plan box: "master", "phd", "doctor", "mmath cs",
 * "ma economics", "graduate diploma". Every word typed starts one of the program's words (its name, degree, subject,
 * field, unit, faculty, and what its kind is called: master's, masters, doctoral, doctorate, graduate, grad), best
 * first: the subject or field first, then master's, PhDs, diplomas. grad: whether what's typed asks for graduate
 * programs at all ("master", "phd", an MMath), so they can come before undergraduate plans.
 */
const GRAD_KIND_WORDS = {
  "Master's": ['master', 'masters', 'graduate', 'grad', 'postgraduate'],
  PhD: ['phd', 'doctor', 'doctoral', 'doctorate', 'graduate', 'grad', 'postgraduate'],
  'Graduate Diploma': ['diploma', 'graduate', 'grad', 'gdip', 'postgraduate'],
};
const gradIndex = new WeakMap();
const gradTokens = (text) => planTokens(String(text ?? '').replace(/[’']/g, ''));
function gradWords(g) {
  if (!gradIndex.has(g)) {
    // Like a plan's: the subjects most of its named courses are in ("cs" finds the MMath in Computer Science).
    const count = new Map();
    let n = 0;
    for (const r of g.req ?? []) {
      for (const c of r.c ?? []) {
        const sj = /^[A-Z]+/.exec(c)?.[0];
        if (!sj) continue;
        count.set(sj, (count.get(sj) ?? 0) + 1);
        n++;
      }
    }
    gradIndex.set(g, {
      subject: gradTokens(g.su || g.fi),
      name: gradTokens(g.n),
      other: [...new Set([...gradTokens(`${g.fi ?? ''} ${g.v ?? ''} ${g.u ?? ''} ${g.f ?? ''} ${g.d}`), ...(GRAD_KIND_WORDS[g.t] ?? []), ...(/accelerated/i.test(g.d) ? GRAD_KIND_WORDS["Master's"] : [])])],
      codes: [...count].filter(([, k]) => k >= 2 && k / n >= 0.25).map(([sj]) => sj.toLowerCase()),
    });
  }
  return gradIndex.get(g);
}
const GRAD_ASK = ['master', 'masters', 'phd', 'doctor', 'doctoral', 'doctorate', 'graduate', 'postgraduate', 'gdip', 'accelerated', 'grad'];
export function gradHits(list, text) {
  const words = gradTokens(text).filter((w) => !['program', 'programs', 'degree', 's'].includes(w));
  if (!words.length || !list?.length) return { hits: [], grad: false };
  // Asking for graduate programs: one of the words for them (or the start of one: "mast", "doc"), or a graduate
  // degree's letters ("mmath", "masc"; "ma" only with more words, since it starts "math" too).
  const degrees = new Set(list.map((g) => g.d.toLowerCase()));
  const grad = words.some((w) => GRAD_ASK.some((a) => a === w || (w.length >= 3 && a.startsWith(w))) || (degrees.has(w) && (w.length >= 3 || words.length > 1)));
  const KIND = ["Master's", 'PhD', 'Graduate Diploma'];
  const hits = list
    .map((g) => {
      const x = gradWords(g);
      let score = 0;
      for (const w of words) {
        const sub = wordMatch(w, x.subject).s;
        const oth = wordMatch(w, x.other).s;
        const best = Math.max(sub ? sub + 1 : 0, wordMatch(w, x.name).s, oth ? oth - 0.5 : 0, x.codes.includes(w) ? 3.5 : 0);
        if (best <= 0) return null;
        score += best;
      }
      return { g, score: score + (words.includes(g.d.toLowerCase()) ? 1 : 0) };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || KIND.indexOf(a.g.t) - KIND.indexOf(b.g.t) || /ccelerated/.test(a.g.d) - /ccelerated/.test(b.g.d) || a.g.n.localeCompare(b.g.n))
    .map((x) => x.g);
  return { hits, grad };
}

/**
 * The undergraduate plans that lead to a graduate program, from where Pathways starts: majors (then minors and
 * specializations) in its field, or named for its subject ("Economics" for an MA in Economics; "Statistics" for an
 * MMath in Statistics - Biostatistics). Its own field's honours majors first.
 */
export function gradLeads(g, programs) {
  const stem = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const keys = new Set([stem(g.fi), stem(g.su)].filter(Boolean));
  const hit = (p) => keys.has(stem(fieldOf(p))) || keys.has(stem(planParts(p).name));
  const order = ['Major', 'Specialization', 'Minor'];
  const rank = (p) => order.indexOf(p.t) * 10 + (/Joint Honours/.test(p.n) ? 1 : /General/.test(p.n) ? 2 : 0);
  return programs.filter((p) => order.includes(p.t) && hit(p)).sort((a, b) => rank(a) - rank(b) || a.n.localeCompare(b.n));
}

/** Plans open only to some majors that are open to this one: its specializations (the only plans that list majors). */
export const openTo = (major, programs) => programs.filter((q) => q.s !== major.s && q.open?.includes(major.s));

/**
 * What keeps two majors apart beyond the calendar's table (which data.json's cant has): two versions of one major
 * (Economics' BA Honours and its Four-Year General; Computer Science's BCS and BMath; English's Literature and its
 * Rhetoric), and two of the calendar's general rules: in a BA a general major with any other ("When pursuing a
 * Bachelor of Arts, students may combine two honours major academic plans only"), and "A stand-alone Bachelor of
 * Computer Science (BCS) academic plan with any Bachelor of Mathematics (BMath) academic plan (including Joint
 * Honours academic plans)". → why, in a few words, or ''. Majors from two faculties can still pair, as joint honours
 * plans or a concurrent degree, so a different degree alone isn't a reason.
 */
export function majorsClash(a, b, ctx = {}) {
  if (!a || !b || a.s === b.s || a.t !== 'Major' || b.t !== 'Major') return '';
  if (fieldOf(a) === fieldOf(b)) return `two versions of ${fieldOf(a)}`;
  const pa = planParts(a);
  const pb = planParts(b);
  const ba = (x) => x.of === 'Bachelor of Arts';
  if (ba(pa) && ba(pb) && (/General/.test(pa.kind) || /General/.test(pb.kind))) return 'a BA combines two honours majors only, not a general one';
  const bcs = (x) => x.of === 'Bachelor of Computer Science' && !/Joint/.test(x.kind);
  const bmath = (p, x) => x.of === 'Bachelor of Mathematics' || (!x.of && /Joint Honours/.test(p.n) && /Mathematics/.test(p.f ?? ''));
  if ((bcs(pa) && bmath(b, pb)) || (bcs(pb) && bmath(a, pa))) return 'a stand-alone BCS doesn’t combine with any BMath plan';
  // "A stand-alone BMath Joint Honours academic plan with any non-Mathematics Joint Honours academic plan."
  const jh = (p) => /Joint Honours/.test(p.n);
  const mathJH = (p, x) => jh(p) && bmath(p, x);
  const otherJH = (p) => jh(p) && !/Mathematics/.test(p.f ?? '');
  if ((mathJH(a, pa) && otherJH(b)) || (mathJH(b, pb) && otherJH(a))) return 'a BMath joint honours plan doesn’t combine with another faculty’s joint honours plan';
  // "Data Science (BMath or BCS) with any other Faculty of Mathematics Honours or Joint Honours academic plan, except
  // that the BCS (Data Science) can make up the BCS component of the Business Administration and Computer Science
  // double degree program."
  const ds = (p) => fieldOf(p) === 'Data Science';
  const mathHonours = (p, x) => /Mathematics/.test(p.f ?? '') && /Honours/.test(x.kind || p.n);
  for (const [p, x, q, y] of [
    [a, pa, b, pb],
    [b, pb, a, pa],
  ]) {
    if (ds(p) && mathHonours(q, y) && !(x.of === 'Bachelor of Computer Science' && /Business Administration and Computer Science/.test(q.n))) return 'Data Science doesn’t combine with another Faculty of Mathematics honours plan';
  }
  // "A stand-alone BCS Honours co-operative academic plan or BMath Honours co-operative academic plan with any
  // stand-alone regular Honours academic plan (including Joint Honours academic plans)": with work terms in the grid,
  // not with an honours plan that has no co-op.
  if (ctx.coop) {
    const coopMath = (x) => (x.of === 'Bachelor of Computer Science' || x.of === 'Bachelor of Mathematics') && /Honours/.test(x.kind) && !/Joint/.test(x.kind);
    const regularOnly = (p, x) => p.re && !p.co && /Honours/.test(x.kind || p.n);
    if ((coopMath(pa) && regularOnly(b, pb)) || (coopMath(pb) && regularOnly(a, pa))) return 'in co-op, a BCS or BMath honours plan doesn’t combine with an honours plan that has no co-op';
  }
  return '';
}

const OTHER_KINDS = ['Minor', 'Option', 'Diploma', 'Certificate'];
const subjectStem = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The subject a plan is in: a major's or minor's field, an option's name ("Software Engineering Option": software engineering). */
const subjectOf = (p) => subjectStem(p.t === 'Option' || /^Options\b/.test(p.fi ?? '') ? planParts(p).name : p.fi || planParts(p).name);

/**
 * The calendar's general rules on combining credentials (above the table on its Invalid Credential Combinations
 * page; data.json's cant has the table): why two plans can't be taken together, or ''. Two majors as in
 * majorsClash; "two credentials with significant overlapping content": a minor, option, diploma or certificate in the
 * same subject as a major, a minor and a diploma in the same subject, two diplomas in the same language; a BAS
 * student and a Faculty of Engineering option that doesn't say it's for them; a BMSc student and a Faculty of Science
 * minor or option. ctx.coop: the grid has work terms.
 */
export function planClash(a, b, ctx = {}) {
  if (!a || !b || a.s === b.s) return '';
  const two = majorsClash(a, b, ctx);
  if (two) return two;
  for (const [x, y] of [
    [a, b],
    [b, a],
  ]) {
    const px = planParts(x);
    if (x.t === 'Major' && OTHER_KINDS.includes(y.t) && [subjectStem(fieldOf(x)), subjectStem(px.name)].includes(subjectOf(y))) return `${y.t === 'Option' ? 'an option' : `a ${y.t.toLowerCase()}`} in the same subject as a major`;
    if (x.t === 'Minor' && y.t === 'Diploma' && subjectOf(x) === subjectOf(y)) return 'a minor and a diploma in the same subject';
    if (x.t === 'Major' && px.of === 'Bachelor of Architectural Studies' && y.t === 'Option' && /Engineering/.test(y.f ?? '') && !(y.deg ?? []).includes('Bachelor of Architectural Studies')) return 'a BAS student takes only the Faculty of Engineering options that allow it';
    if (x.t === 'Major' && px.of === 'Bachelor of Medical Sciences' && (y.t === 'Minor' || y.t === 'Option') && /\bScience\b/.test(y.f ?? '')) return 'a BMSc student takes no Faculty of Science minor or option';
  }
  const language = (p) => (p.t === 'Diploma' ? /^(.+?) Language(?: (?:I{1,3}|[1-3]))?$/.exec(planParts(p).name)?.[1] : null);
  if (language(a) && language(a) === language(b)) return 'two diplomas in the same language';
  return '';
}

/**
 * A major's degrees the way an option's "available to" list names them: "Bachelor of Applied Science", and for a
 * degree more than one faculty gives, with the faculty too ("Bachelor of Science (Science)", "(Health)").
 */
export function degreeNames(major) {
  if (major?.t !== 'Major') return [];
  const g = facultyOf(major).group;
  return planParts(major)
    .of.split(/ and (?=Bachelor of |Doctor of )/)
    .filter(Boolean)
    .flatMap((d) => [d, `${d} (${g})`]);
}
/**
 * The degree requirements a chosen major belongs to (the faculty's own rules: breadth, units at the 200-level
 * and up, the communication requirement), when none is picked already. A major usually names its degree
 * ("Economics (Bachelor of Arts - Honours)", and the comma form "… , Three-Year General"); a double degree
 * names two, and the first with a set of its own wins. A major that names no degree at all (Arts and Business,
 * a joint honours) takes its faculty's, but only where that faculty has one set, so Arts gives the BA and
 * Science the BSc while Mathematics (BMath or BCS) and Health (BA or BSc) stay undecided. A professional
 * degree (Doctor of Optometry) names its own and has no set, so it lands on nothing rather than on a BSc.
 */
export function degreeReqsFor(plans, programs) {
  if (plans.some((p) => p.t === 'Degree Requirements')) return null;
  const majors = plans.filter((p) => p.t === 'Major');
  const reqs = programs.filter((p) => p.t === 'Degree Requirements');
  // "Bachelor of Science Degree Requirements (Health)" and "(Science)": the one with the major's own faculty in its
  // brackets. (Looking for "Science" anywhere in the name gave every Science major Health's.) A degree whose sets are
  // all other faculties' has none for it: Environment's one BSc.
  const pick = (hits, major) => {
    const own = facultyOf(major).group.split(/, | and /);
    const of = (p) => /\((Arts|Engineering|Environment|Health|Mathematics|Science)\)/.exec(p.n)?.[1] ?? null;
    return hits.find((p) => own.includes(of(p))) ?? hits.find((p) => !of(p)) ?? null;
  };
  for (const major of majors) {
    for (const deg of planParts(major).of.split(/ and (?=Bachelor of |Doctor of )/).filter(Boolean)) {
      const hit = pick(reqs.filter((p) => p.n.startsWith(deg)), major);
      if (hit) return hit;
    }
  }
  for (const major of majors) {
    if (planParts(major).of) continue;
    const hits = reqs.filter((p) => p.f === major.f);
    if (hits.length === 1) return hits[0];
  }
  return null;
}
/** The options open to a major's degree: an engineering major's thirteen, a BSc in Science's five. */
export function optionsFor(major, programs) {
  const names = new Set(degreeNames(major));
  return names.size ? programs.filter((q) => q.t === 'Option' && q.deg?.some((d) => names.has(d))) : [];
}

const FACULTY_SHORT = { Mathematics: 'Math' };
/**
 * Whether a plan is open to someone with these majors, from what the calendar says (scripts/lib/pathways.mjs's
 * eligibility): {ok, tag, why}. Paused, or only for students outside a degree: not ok. Only for one faculty's
 * students: not ok once a major in another is picked; with none picked, tagged. → tag: a few words for a chip.
 */
export function whoFor(p, majors = []) {
  const faculties = new Set(majors.map((m) => facultyOf(m).group));
  const short = (f) => FACULTY_SHORT[f] ?? f;
  if (p.paused) return { ok: false, tag: 'paused', why: p.who };
  if (p.nd) return { ok: false, tag: 'not for degree students', why: p.who };
  if (p.lim) return { ok: !faculties.size || faculties.has(p.lim), tag: `${short(p.lim)} students only`, why: p.who };
  if (p.notf) return { ok: !faculties.has(p.notf), tag: `not for ${short(p.notf)} students`, why: p.who };
  if (p.soft) return { ok: true, tag: `mostly ${short(p.soft)} students`, why: p.who };
  return { ok: true, tag: '', why: '' };
}

// ---------------- entry programs ----------------
// What first-years apply to before they choose a major (uwaterloo.ca/future-students/programs/majors-and-entry-
// programs, as of November 2026; the calendar has majors, not these). Honours Arts leads to any Faculty of Arts BA
// major; Honours Arts and Business to the honours ones it's taken with (takenWith). The rest are fields, with the
// degree when a field has majors in two (Psychology's BSc is Life Sciences', its BA Honours Arts').
// plan: an entry program that is also a plan of its own, whose requirements are kept alongside the major chosen.
// Honours Arts and Business is the one: 7.0 units of ARBUS, AFM, COMMST and ECON courses on top of an Arts major.
export const ENTRY_PROGRAMS = [
  { name: 'Honours Arts', arts: 'all' },
  { name: 'Honours Arts and Business', arts: 'arbus', plan: 'arts-and-business' },
  { name: 'Mathematics', fields: ['Actuarial Science', 'Applied Mathematics', 'Biostatistics', 'Combinatorics and Optimization', 'Computational Mathematics', ['Data Science', 'BMath'], 'Information Technology Management', ['Mathematical Economics', 'BMath'], 'Mathematical Finance', 'Mathematical Optimization', ['Mathematical Physics', 'BMath'], 'Mathematical Studies', 'Mathematics', 'Mathematics and Teaching', 'Pure Mathematics', 'Statistics'] },
  { name: 'Computer Science', fields: [['Computer Science', 'BCS'], ['Data Science', 'BCS']] },
  { name: 'Life Sciences', fields: ['Biochemistry', 'Biology', 'Biomedical Sciences', ['Psychology', 'BSc']] },
  { name: 'Physical Sciences', fields: ['Biological and Medical Physics', 'Chemistry', 'Earth Sciences', 'Materials and Nanosciences', ['Mathematical Physics', 'BSc'], 'Medicinal Chemistry', 'Physics', 'Physics and Astronomy'] },
  { name: 'Recreation and Leisure Studies', fields: ['Recreation, Leadership, and Health', 'Sport and Recreation Management', 'Therapeutic Recreation'] },
];
/**
 * The majors an entry program leads to, and a test for the plans in their fields (their minors and
 * specializations too): {majors, has(plan)}.
 */
export function entryProgram(name, programs) {
  const e = ENTRY_PROGRAMS.find((x) => x.name === name);
  if (!e) return null;
  const isMajor = (p) => p.t === 'Major';
  let majors;
  if (e.arts === 'arbus') majors = takenWith(programs.find((p) => isMajor(p) && p.fi === 'Arts and Business'), programs)?.plans ?? [];
  else if (e.arts) majors = programs.filter((p) => isMajor(p) && p.fi !== 'Arts and Business' && facultyOf(p).group === 'Arts' && planParts(p).of === 'Bachelor of Arts');
  else {
    const want = new Map(e.fields.map((f) => (Array.isArray(f) ? f : [f, ''])));
    // A joint major is a second plan, not a first-year's choice; nor is a double degree.
    majors = programs.filter((p) => isMajor(p) && want.has(p.fi) && planParts(p).kind.startsWith(want.get(p.fi)) && !/Joint Honours|^BBA/.test(planParts(p).kind) && !/Double Degree$/.test(planParts(p).name));
  }
  const fields = new Set(majors.map((p) => p.fi));
  const chosen = new Set(majors.map((p) => p.s));
  return { majors, has: (p) => (isMajor(p) ? chosen.has(p.s) : fields.has(p.fi)) };
}

// ---------------- finding a plan by name ----------------
// Names stay the calendar's, but a search (app.js's plan box) finds a plan the way people say it: each word typed
// is the start of a word in the name ("math/cpa", "bio cpa"), the starts of a run of words in it ("cpa" =
// Chartered Professional Accountancy, "syde" = SYstems DEsign, "pmath"), a subject most of its courses are in
// ("cs" is Computer Science's, not Classical Studies'), or a word of its code ("bba", "farm").
const PSTOP = new Set(['and', 'of', 'the', 'in', 'for', 'with', 'a', 'an', 'to']);
// Short forms that aren't the start of anything in the name.
const PALIAS = { stats: ['statistics'], stat: ['statistics'], tron: ['mechatronics'], ece: ['electrical engineering', 'computer engineering'], bme: ['biomedical engineering'], mgmt: ['management'], biz: ['business'], intl: ['international'], hlth: ['health'], psci: ['political science'], polisci: ['political science'], compsci: ['computer science'] };
// Names the admissions site, a department's pages or an earlier calendar use for a plan the calendar names
// otherwise. Searched as well as what's typed, not instead (2021–23's calendars still have Financial Leadership).
const PLAN_PHRASES = [
  [/\bgeospatial data analysis\b|\bgeomatics\b/, 'geospatial data science'],
  [/\barchitecture\b/, 'architectural studies'],
  [/\bfinancial economics\b/, 'finance specialization economics'],
  [/\bfinancial leadership\b/, 'enterprise performance and risk'],
  [/\bhonours arts and business\b/, 'arts and business'],
  [/\bhonours science\b/, 'science bachelor of science honours'],
];
/** The searches for what's typed: itself, then each name it's known by (as planTokens). */
export function planQueries(text) {
  const t = String(text ?? '').toLowerCase();
  const out = [planTokens(t)];
  for (const [re, to] of PLAN_PHRASES) if (re.test(t)) out.push(planTokens(t.replace(re, to)));
  return out;
}
/** A plan's score for planQueries: the best of them, a name it's known by counting for more than words in common. */
export function planBest(p, queries) {
  return Math.max(0, ...queries.map((t, i) => {
    const sc = planScore(p, t);
    return sc && i ? sc + 5 : sc;
  }));
}
/** A plan search's words: lowercase, "&" as and, common words out; "c&o" as "co". */
export const planTokens = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/\bc\s*&\s*o\b/g, 'co')
    .replace(/&/g, ' and ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !PSTOP.has(w));
const planIndex = new WeakMap();
export function planWords(p) {
  let x = planIndex.get(p);
  if (!x) {
    // The subjects most of its named courses are in (CS for Computer Science, CLAS for Classical Studies), so a
    // subject code typed ("cs", "econ", "syde", "ece") finds the plans built on it.
    const count = new Map();
    let n = 0;
    const nodes = (list) => {
      for (const node of list ?? []) {
        for (const code of node.c ?? []) {
          const subj = /^[A-Z]+/.exec(code)?.[0];
          if (!subj) continue;
          count.set(subj, (count.get(subj) ?? 0) + 1);
          n++;
        }
        nodes(node.i);
      }
    };
    const walk = (sec) => {
      nodes(sec.r);
      for (const l of sec.l ?? []) walk(l);
    };
    for (const sec of p.req ?? []) walk(sec);
    const subjects = [...count].filter(([, k]) => k >= 3 && k / n >= 0.25).map(([sj]) => sj.toLowerCase());
    x = { name: planTokens(p.n), other: planTokens(`${p.t} ${p.fi ?? ''} ${p.c ?? ''}`), subjects };
    planIndex.set(p, x);
  }
  return x;
}
/** How a typed word matches a name's words: {s, at}. s: 4 a whole word, 3.5 the initials of a run of words
 *  ("cpa"), 3.2 a word's start ("mech"), 2.8 the starts of a run of words ("pmath", "syde"), 2.5 a word's
 *  first two letters, 0 none; at: the word it starts at. */
export function wordMatch(t, words) {
  let best = { s: 0, at: 99 };
  const keep = (s, at) => {
    if (s > best.s || (s === best.s && at < best.at)) best = { s, at };
  };
  const run = (pos, j, pieces, initials) => {
    if (pos === t.length) return pieces >= 2 ? (initials ? 3.5 : 2.8) : 0;
    if (j >= words.length) return 0;
    let b = 0;
    for (let len = Math.min(t.length - pos, words[j].length); len >= 1; len--) if (t.startsWith(words[j].slice(0, len), pos)) b = Math.max(b, run(pos + len, j + 1, pieces + 1, initials && len === 1));
    return b;
  };
  words.forEach((w, i) => {
    if (w === t) keep(4, i);
    else if (w.startsWith(t)) keep(t.length >= 3 ? 3.2 : 2.5, i);
    if (t.length >= 2) keep(run(0, i, 0, true), i);
  });
  return best;
}
/** A plan's score for the words typed: 0 unless every word matches. Better matches, and ones at the start of
 *  the name, score higher. */
export function planScore(p, tokens) {
  const w = planWords(p);
  let total = 0;
  let first = 99;
  for (const t of tokens) {
    const m = wordMatch(t, w.name);
    // Every way it matches the name or the plan's subjects: the best counts, the others a little ("co" is C&O's
    // initials and its subject). Its code and kind ("CPA-Finance Specialization", "Minor") only when nothing else does.
    const ways = [m.s, w.subjects.includes(t) ? 4 : 0, (PALIAS[t] ?? []).some((alt) => planTokens(alt).every((x) => w.name.some((y) => y.startsWith(x)))) ? 3 : 0].filter(Boolean);
    const code = w.other.includes(t) ? 3 : w.other.some((x) => x.startsWith(t)) ? 1.5 : 0;
    if (!ways.length && !code) return 0;
    const top = Math.max(code, ...ways);
    total += top + 0.1 * (ways.reduce((a, b) => a + b, 0) - Math.max(0, ...ways));
    first = Math.min(first, m.s ? m.at : 99);
  }
  return total + (first === 0 ? 1 : 0);
}
