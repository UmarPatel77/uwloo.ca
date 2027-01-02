// Counts in words, as the 2019–20 to 2023–24 calendars' program pages write them (scripts/lib/archiveprograms.mjs reads
// the pages; engine.js's words rules are {t, u, nc, subj, min, max, al, pl, any…}).
//
// The Faculty of Science counts everything in units, with a level, and puts conditions on lines of their own:
//   2.0 PSYCH elective units at the 300- or 400-level         1.5 Science elective units, 300-level or higher
//   7.0 BIOL elective units with the following conditions:    3.0 CHEM lecture units, with a minimum of 1.0 unit at the
//     3.0 units at a 100- or 200-level                          300-level or higher
//     3.5 units at a 300- or 400-level
//     0.5 unit at a 400-level

import { capsOf } from './pathways.mjs';
import { norm } from './requisites.mjs';

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = `(${Object.keys(NUM).join('|')}|\\d+)`;
const num = (x) => NUM[String(x).toLowerCase()] ?? Number(x);
/** "Science electives include BIOL, CHEM, EARTH, MNS, PHYS, or SCI courses." (the Faculty of Science's notes) */
export const SCIENCE = ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'];
/** "Math courses: Courses with one of these subject codes: ACTSC, AMATH, CO, CS, MATBUS, MATH, PMATH, and STAT." COMM and MTHEL
 *  courses are non-math (Degree Requirements for all Math Students). */
export const MATH = ['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT'];
// "Two courses in the same second language (e.g., FR 151 and FR 152 Basic French, …)" (Knowledge Integration, to 2021–22; the year after
// lists each language's courses).
export const SECOND_LANGUAGES = ['ARABIC', 'ASL', 'CHINA', 'CROAT', 'DUTCH', 'FR', 'GER', 'GRK', 'ITAL', 'JAPAN', 'KOREA', 'LAT', 'MOHAWK', 'PORT', 'RUSS', 'SPAN'];

const LEVEL = '([1-9])00(?:-level|-)?(?:(?:, [1-9]00(?:-level|-)?)*,? or ([1-9])00)?-? ?level\\b(?: (?:or|and) (higher|above)\\b)?';
/** The level a count is at: "at the 300- or 400-level" → {min: 3}, "100- or 200-level" → {min: 1, max: 2}, "200-level or
 *  higher" → {min: 2}, "at the 200-level" → {min: 2, max: 2}. */
export function levelOf(text) {
  const m = new RegExp(LEVEL).exec(text);
  if (!m) return {};
  const min = Number(m[1]);
  const top = m[3] ? 9 : Number(m[2] ?? m[1]);
  return { min, ...(top < 4 ? { max: top } : {}) };
}

// "…, with a minimum of 1.0 unit at the 300-level or higher", "… that must include at least 1.5 units at the 400-level",
// "…, including one at the 300-level", "…, one of which must be at the 400-level": some of the count, at a level.
const SOME = new RegExp(`(?:,? (?:(?:that|which) (?:must )?include|including|with) (?:at least |a minimum of )?(?:a )?(?:(\\d+\\.\\d+) (?:lecture )?units?|${NUMBER}),? (?:at |from )?(?:the )?([1-9])00-level(?: or (?:higher|above))?(?: courses)?)`, 'i');
const OF_WHICH = new RegExp(`,? ${NUMBER} of which must be at the ([1-9])00-level(?: or (?:higher|above))?`, 'i');

/** A count with the level its words give, where the reading hasn't one: min, max ("at the 200-level" is that level, as the
 *  later calendars' rules have it) and al, the part of it at a level. */
export function levelled(n) {
  if (!n || n.r || n.g || n.info || n.dp || n.ls || n.rg || !(n.u || n.nc) || !n.t) return n;
  let t = n.t;
  const out = { ...n };
  const some = SOME.exec(t);
  const which = some ? null : OF_WHICH.exec(t);
  if (some || which) {
    const m = some ?? which;
    if (!n.al) out.al = some ? { ...(some[1] ? { u: Number(some[1]) } : { nc: num(some[2]) }), min: Number(some[3]) } : { nc: num(which[1]), min: Number(which[2]) };
    t = t.slice(0, m.index) + t.slice(m.index + m[0].length);
  }
  if (n.al && !some && !which) return n;
  const lv = levelOf(t);
  // (That part's level isn't the whole count's: "four additional GRK and/or LAT courses, including one at the 300-level".)
  if ((some || which) && !lv.min) {
    delete out.min;
    delete out.max;
  }
  if (lv.min && !out.min) out.min = lv.min;
  if (lv.max && !out.max && out.min === lv.min) out.max = lv.max;
  return out;
}

const SUBJECTS = '((?:[A-Z]{2,8}, )*[A-Z]{2,8}(?:,? (?:or|and|and\\/or) [A-Z]{2,8})?)';
const codesOf = (x) => x.match(/[A-Z]{2,8}/g);
// What can stand after a count of units: its level, a part of it at a level, where a note is, and "that include:".
const AFTER = new RegExp(`^(?:,? any level\\b| at any level\\b| \\(see notes? [^)]*\\)| \\(BIOL, CHEM, EARTH, MNS, PHYS, or SCI\\)|,? \\(?(?:at |from )?(?:an? |the )?${LEVEL}(?: courses)?\\)?|,? exclusive of SCI units| \\(excluding SCI units\\)|${SOME.source.slice(3, -1)}|,? (?:that|which) (?:must )?include$|,? (?:chosen )?with the following (?:additional )?(?:conditions?|restrictions?)$|, inclusive of lab units completed with [^,;]*$| \\(Note: [^)]*\\)$)`, 'i');
const nothingElse = (rest) => {
  let t = rest.replace(/[.:]$/, '');
  for (let m; t && (m = AFTER.exec(t)) && m[0]; ) t = t.slice(m[0].length);
  return !t;
};

/** A count in units or courses that these pages word their own way → its rule, or null. */
export function countWords(text) {
  const t = norm(text);
  let m;
  // "3.0 CHEM units from the list of program electives with a minimum of 2.0 lecture units at the 400-level", "3.5 units of CHEM
  // from the list of program electives with the following additional restrictions:"
  if ((m = /^(\d+\.\d+) (?:[A-Z]{2,8} units?|units? of [A-Z]{2,8}|units?) from the list of program electives(.*)$/.exec(t)) && nothingElse(m[2])) return levelled({ t, u: Number(m[1]), pl: 1 });
  // "1.0 Science elective or program elective unit", "1.0 BIOL (300-level or higher) elective or any program elective unit", "1.0
  // BIOL or program elective unit"
  if ((m = new RegExp(`^(\\d+\\.\\d+) (Science|[A-Z]{2,8})(?: \\(([^)]*level[^)]*)\\))?(?: electives?)? or (?:any )?program electives? units?$`).exec(t))) return { t, u: Number(m[1]), subj: m[2] === 'Science' ? SCIENCE : [m[2]], ...levelOf(m[3] ?? ''), pl: 1, near: 1 };
  // "1.0 additional elective unit from the BIOL, CHEM, and/or program elective lists": from the counts over them.
  if ((m = /^(\d+\.\d+) additional elective units? from the [A-Z][^.]* lists$/.exec(t))) return { t, u: Number(m[1]), pl: 1, near: 1 };
  // "1.5 PHYS or AMATH lecture units at the 300-level or higher", "0.5 Science elective unit, any level (see Note 1)", "0.5 CHEM
  // lab unit, 200-level or higher"
  if ((m = new RegExp(`^(\\d+\\.\\d+) (Science|${SUBJECTS}) ((?:elective |lecture or lab |lab or lecture |lecture |lab )*)units?(.*)$`).exec(t)) && nothingElse(m[5])) {
    return levelled({ t, u: Number(m[1]), subj: m[2] === 'Science' ? SCIENCE : codesOf(m[2]), ...(/\blab\b/.test(m[4]) && !/lecture/.test(m[4]) ? { lb: 1 } : {}) });
  }
  // "1.0 program elective unit, 300-level or higher", "1.0 program elective unit at any level, at least 0.5 unit from Chemistry"
  if ((m = /^(\d+\.\d+) program electives? units?(.*?)(?:, at least \d+\.\d+ units? from [A-Z][a-z]+)?$/.exec(t)) && nothingElse(m[2])) return levelled({ t, u: Number(m[1]), pl: 1 });
  // "5.5 elective units", "0.5 elective unit, any subject", "3.5 elective lecture course units", "1.5 units of any 0.25 or 0.5 unit
  // courses", "1.5 elective units: must be 0.5 unit lecture courses", "Seven electives (3.5 units) to fulfil degree requirements":
  // any course.
  if ((m = /^(\d+\.\d+) (?:elective (?:lecture )?(?:course )?units?(?:, any subject)?|(?:elective )?units? (?:chosen from |from |of )any (?:0\.25 or )?0\.5 (?:unit courses|(?:unit )?lecture or lab courses?)|elective units?[;:] must be 0\.5 unit lecture courses)\.?$/.exec(t))) return { t, u: Number(m[1]), any: 1 };
  if ((m = new RegExp(`^${NUMBER} (?:free )?electives?(?: \\(\\d+(?:\\.\\d+)? units?\\))?(?: to fulfil degree requirements)?\\.?$`, 'i').exec(t))) return { t, nc: num(m[1]), any: 1 };
  if ((m = new RegExp(`^${NUMBER} additional courses? \\(\\d+(?:\\.\\d+)? units?\\)\\.?$`, 'i').exec(t))) return { t, nc: num(m[1]), any: 1 };
  // "4.5 units: Elective at the 300- or 400-level", "Students must complete any five elective courses (2.5 units) at the 300- or
  // 400-level." (Planning)
  if ((m = /^(\d+\.\d+) units?: Electives? at the .*level\.?$/.exec(t))) return levelled({ t, u: Number(m[1]), any: 1 });
  if ((m = new RegExp(`^(?:students must complete any )?${NUMBER} elective courses? \\(\\d+(?:\\.\\d+)? units?\\) at the .*level\\.?$`, 'i').exec(t))) return levelled({ t, nc: num(m[1]), any: 1 });
  // "1.0 unit chosen from lecture courses offered in the faculties of Arts or Environment" (Chemistry)
  if ((m = /^(\d+\.\d+) units? chosen from lecture courses offered in the faculties of Arts or Environment$/.exec(t))) return { t, u: Number(m[1]), fac: ['art', 'env'] };
  // "Three additional math courses which qualify for Bachelor of Mathematics (BMath) degree credit.", "one additional mathematics
  // course"
  // ("Four additional math courses that qualify for Bachelor of Mathematics (BMath), Honours degree credit.": Joint Honours
  // Mathematics. "Two mathematics courses (1.0 unit).": Knowledge Integration, 2020–21.)
  if ((m = new RegExp(`^${NUMBER} (?:additional )?math(?:ematics)? courses?(?: \\(\\d+(?:\\.\\d+)? units?\\))?(?: (?:which|that) qualify for Bachelor of Mathematics \\(BMath\\)(?:, Honours)? degree credit)?\\.?$`, 'i').exec(t))) return { t, nc: num(m[1]), subj: [...MATH] };
  if ((m = new RegExp(`^${NUMBER} computer science courses?(?: \\(\\d+(?:\\.\\d+)? units?\\))?\\.?$`, 'i').exec(t))) return { t, nc: num(m[1]), subj: ['CS'] };
  // "2.0 units from 400-level lecture courses", "a minimum of 2.0 units chosen from 400-level lecture courses": of the list the
  // line over it names.
  if ((m = /^(?:a minimum of )?(\d+\.\d+) (?:lecture )?units? (?:chosen )?from 400-level (?:lecture )?courses$/.exec(t))) return { t, u: Number(m[1]), pl: 1, min: 4 };
  // "A minimum of 2.5 units must be 400-level, of which 1.0 unit must be a BIOL unit." (Biomedical Sciences, 2019–20): of all the
  // plan's courses.
  if ((m = /^A minimum of (\d+\.\d+) units must be ([1-4])00-level(?:, of which [^.]*)?\.?$/.exec(t))) return { t, u: Number(m[1]), any: 1, min: Number(m[2]), ov: 1 };
  // ("A minimum of 1.5 BIOL or CHEM elective units must be 400-level", "A minimum of 2.5 units must be at the 400-level")
  if ((m = /^A minimum of (\d+\.\d+) (?:((?:[A-Z]{2,8}(?: or )?)+) )?(?:elective )?units must be (?:at the )?([1-4])00-level(?:, (?:of which|including) [^.]*)?\.?$/.exec(t))) return { t, u: Number(m[1]), ...(m[2] ? { subj: codesOf(m[2]) } : { any: 1 }), min: Number(m[3]), ov: 1 };
  // "A minimum of 20.0 units in total.", "Four Breadth Course requirements totaling 2.0 units" (Knowledge Integration's Year One: the
  // breadth requirements are listed by themselves)
  if (/^A minimum of \d+(?:\.\d+)? units in total\.?$|^[A-Z][a-z]+ Breadth (?:Course )?requirements\b/.test(t)) return { t, info: 1 };
  // "3.5 units: ERS and/or ENVS courses of which 2.5 units must be ERS courses"
  if ((m = /^(\d+\.\d+) units?: ([A-Z]{2,8}) and\/or ([A-Z]{2,8}) courses of which (\d+\.\d+) units must be \2 courses$/.exec(t))) return { t, u: Number(m[1]), subj: [m[2], m[3]], of2: { u: Number(m[4]), subj: [m[2]] } };
  return null;
}

// A line under a count that says how much of it is at which level: "1.5 units must be 300-level or higher", "3.0 units at a 100- or
// 200-level", "0.5 unit, 200-level or higher", "A minimum of 2.5 units at a 300-level or higher", "1.0 unit: at or above 200-level".
const AT_LEVEL = new RegExp(`^(?:a minimum of |at least )?(\\d+\\.\\d+) (?:of the )?(?:(?:[A-Z]{2,8}|lecture) )*units?[:,]? ?(?:must be )?(?:at |from )?(?:an? |the )?${LEVEL}(?: courses)?(?:,? exclusive of SCI units| \\(excluding SCI units\\))?\\.?$`, 'i');
/** "1.0 unit: at or above 200-level" as the rest of the lines put it. */
const plainLevel = (x) => x.replace(/\bat or above (?:the )?([1-9]00-level)\b/, 'at $1 or above');

/** What a count's conditions say of the courses it's chosen from, beside how many: "A minimum of 1.5 units from List A and B must be at
 *  the 400-level", "1.0 unit must be CHEM", "A minimum of 1.5 BIOL units and 1.0 CHEM unit must be chosen from List A and B" → rules
 *  over those courses (ov: whichever rule counts them), or null for a line that says something else. */
export function amongThem(line, codes) {
  const t = norm(line).replace(/[.;]$/, '');
  const rule = (u, cs, at = t) => (cs.length ? [{ t: at, u: Number(u), subj: [], cs, ov: 1 }] : []);
  const of = (s) => codes.filter((c) => /^[A-Z]+/.exec(c)[0] === s);
  let m = /^(?:a minimum of |at least )?(\d+\.\d+) units?(?: from Lists? [A-Z](?: and [A-Z])*)? must be (?:at (?:the )?)?([1-4])00-level(?: courses)?(?: or (?:higher|above))?$/i.exec(t);
  if (m) return rule(m[1], codes.filter((c) => Number(/\d/.exec(c)[0]) >= Number(m[2])));
  if ((m = /^(?:a minimum of |at least )?(\d+\.\d+) units? must be ([A-Z]{2,8})$/.exec(t))) return rule(m[1], of(m[2]));
  if ((m = /^A minimum of (\d+\.\d+) ([A-Z]{2,8}) units? and (\d+\.\d+) ([A-Z]{2,8}) units? must be chosen from Lists? [A-Z] and [A-Z]$/.exec(t))) return [...rule(m[1], of(m[2]), `A minimum of ${m[1]} ${m[2]} units from List A and B`), ...rule(m[3], of(m[4]), `A minimum of ${m[3]} ${m[4]} unit${m[3] === '1.0' ? '' : 's'} from List A and B`)];
  return null;
}

/**
 * A count over lines that say how it's made up → its rules, or null when the lines ask for courses of their own.
 *   own: the count ("2.0 EARTH elective units with the following conditions:"); lines: the text of each line under it
 *   (with what's under that, joined); courses: the courses the count itself lists ("2.0 BIOL units chosen from: BIOL 321, …")
 * - Levels that add up to the count are a rule each: "0.5 unit must be 200-level or higher", "1.5 units must be 300-level or
 *   higher" (as the 2024–25 calendar has it).
 * - One level for part of it goes with the count (al).
 * - The most of something in it ("no more than 2.0 SCI units") goes with the count too (cp), and is shown under it, as anything else is.
 * at: the calendar's own line, where the rule's words put two of them together.
 */
export function conditioned(own, lines, courses = []) {
  const at = lines.map((x) => AT_LEVEL.exec(plainLevel(x)));
  const stem = own.replace(/[:,]?\s*$/, '').replace(/,? (?:(?:that|which) (?:must )?include|(?:chosen )?with the following (?:additional )?(?:conditions?|restrictions?))$/, '');
  const list = [...new Set(courses)];
  let base = null;
  if (list.length > 1) {
    const m = /^(\d+\.\d+) ((?:[A-Z]{2,8}|program electives?|elective|or) )*units?\b/.exec(own);
    if (m && list.length > Math.round(Number(m[1]) / 0.5)) base = { t: m[0], u: Number(m[1]), pl: 1 };
  } else {
    // ("2.0 Science elective units from: BIOL, CHEM, EARTH, PHYS, SCI, with the following conditions:", Biomedical Sciences)
    const from = /^((\d+\.\d+) Science elective units?) from: ([A-Z]{2,8}(?:, (?:or )?[A-Z]{2,8})+), with the following conditions:?$/.exec(own);
    base = from ? { t: from[1], u: Number(from[2]), subj: from[3].match(/[A-Z]{2,8}/g) } : countWords(own);
    if (base && !(base.u && (base.subj || base.pl))) base = null;
  }
  if (!base || !lines.length) return null;
  const { t: _t, ...what } = base;
  const said = list.length > 1 ? base.t : stem;
  const caps = lines.flatMap((x, i) => (at[i] ? [] : capsOf(x, { part: true }) ?? []));
  const most = caps.length ? { cp: caps } : {};
  // ("… at the 300- or 400-level, exclusive of SCI units")
  const but = (x) => (/\b(?:exclusive of|excluding) SCI units\b/.test(x) ? { nos: ['SCI'] } : {});
  // ("1.0 unit must be CHEM", of the courses the count lists)
  const said2 = (t) => (list.length > 1 ? amongThem(t, list) : null) ?? [{ t: t.replace(/:$/, ''), info: 1 }];
  const sum = at.reduce((t, x) => t + (x ? Number(x[1]) : 0), 0);
  const more = list.length > 1 ? [{ r: 'list', c: list }] : [];
  if (at.length > 1 && at.every(Boolean) && Math.abs(sum - base.u) < 1e-9) {
    return [...at.map((x, i) => {
      const { min: _a, max: _b, ...rest } = what;
      return { ...rest, t: `${said}: ${x[0].replace(/^[A-Z]/, (c) => c.toLowerCase())}`, u: Number(x[1]), ...levelOf(x[0]), ...but(x[0]), at: lines[i] };
    }), ...more];
  }
  const parts = at.filter(Boolean);
  if (parts.length === 1 && !what.al && Number(parts[0][1]) <= base.u) {
    const others = lines.filter((x, i) => !at[i]);
    return [{ ...what, t: `${said}: ${parts[0][0].replace(/^[A-Z]/, (c) => c.toLowerCase())}`, al: { u: Number(parts[0][1]), min: levelOf(parts[0][0]).min, ...but(parts[0][0]) }, ...most, at: own }, ...more, ...others.flatMap(said2)];
  }
  return [{ ...what, ...most, t: said, at: own }, ...more, ...lines.flatMap(said2)];
}

/**
 * What a plan's terms leave to the page's notes, or say again:
 * - "4.5 units to fulfil degree requirements (see Note 1)", and Note 1's "Year Three and Year Four Requirements": "Minimum of 4.5
 *   units of GEOG courses:" over its levels (Honours Geography and Environmental Management, to 2022–23)
 * - "Two language courses (see Note 1)" of the "participating subject codes" there (Global Business and Digital Arts)
 * - "Three Electives" in 4A and "Four Electives" in 4B, where the lists and the note give all ten: "For their remaining two
 *   electives, students may choose to take additional courses from the elective lists above or any other 0.5 credit course(s)"
 *   (Software Engineering)
 * - "Two electives" of a term, where the page says what all nine are: "At least six of the nine electives must be from List I."
 *   (Management Engineering). The lists and the complementary studies section ask for them; what's left of the nine is any course.
 * - "Three of those courses are required, and three are electives.", and under "Electives": "Any other BET courses", "Up to two
 *   technical courses in an area related to the milestone requirement, …" (the Entrepreneurship Option)
 * → whether any of it was there
 */
export function fromNotes(plan, lines) {
  const L = (lines ?? []).map(([, t]) => norm(t).replace(/\s*\(see Notes?[^)]*\)/gi, ''));
  let did = false;
  const over = (re, fn) => {
    const go = (ns) => ns.map((n) => {
      if (n.g) return { ...n, i: go(n.i) };
      if (n.r || n.info || !n.t || !re.test(n.t)) return n;
      did = true;
      return fn(n);
    });
    const walk = (xs) => xs.map((x) => ({ ...x, r: go(x.r ?? []), ...(x.l ? { l: walk(x.l) } : {}) }));
    plan.req = walk(plan.req);
  };
  const said = (n) => ({ t: n.t, info: 1 });
  const at = L.findIndex((t) => /^Minimum of \d+(?:\.\d+)? units of [A-Z]{2,8}(?:-labelled)? courses:?$/.test(t));
  if (at >= 0) {
    const [, u, subj] = /^Minimum of (\d+(?:\.\d+)?) units of ([A-Z]{2,8})/.exec(L[at]);
    const parts = [];
    for (const t of L.slice(at + 1)) {
      const m = /^(\d+\.\d+) units? (at (or above )?(?:the )?([1-9])00-level)$/.exec(t);
      if (!m) break;
      parts.push({ t: `${m[1]} ${Number(m[1]) === 1 ? 'unit' : 'units'} of ${subj} courses ${m[2]}`, u: Number(m[1]), subj: [subj], min: Number(m[4]), ...(m[3] || m[4] === '4' ? {} : { max: Number(m[4]) }), at: t });
    }
    if (parts.length && Math.abs(parts.reduce((t, x) => t + x.u, 0) - Number(u)) < 1e-9) {
      over(/\bto fulfil degree requirements$/, said);
      if (did) plan.req.push({ h: /^Year [A-Z]/.test(L[at - 1]) ? L[at - 1] : 'Year Three and Year Four Requirements', r: parts });
    }
  }
  // "Core Electives: 3.5 units of ERS- and/or ENVS-labelled courses. Of these 3.5 units, 2.5 units must be ERS-labelled.", in the notes of
  // a major whose years have only "plus electives for a total of five units", or "Electives totaling 2.0 units" (ERS, to 2022–23; a rule of
  // 2023–24's): some of its electives, the rest of them what its total leaves.
  const core = L.map((t) => /^Core electives: (\d+(?:\.\d+)?) units of ([A-Z]{2,8})(?:-(?:labelled)?)? and\/or ([A-Z]{2,8})(?:-labelled)? courses\. Of these \1 units, (\d+(?:\.\d+)?) units must be ([A-Z]{2,8})(?:-labelled)?\.?$/i.exec(t)).find(Boolean);
  if (core) {
    over(/^Electives totaling \d+(?:\.\d+)? units?$/i, said);
    plan.req.push({ h: 'Core Electives', r: [{ t: `${core[1]} units of ${core[2]} and/or ${core[3]} courses, of which ${core[4]} units must be ${core[5]}`, u: Number(core[1]), subj: [core[2], core[3]], fl: [{ u: Number(core[4]), subj: [core[5]] }], at: core[0] }] });
    did = true;
  }
  // "Courses in the “three of” category above can also be counted as electives if they are not counted toward the “three of” requirement."
  const again = L.map((t) => new RegExp(`^Courses in the [“"']${NUMBER} of[”"'] category above can also be counted as electives if they are not counted towards? the [“"']\\1 of[”"'] requirement`, 'i').exec(t)).find(Boolean);
  if (again) {
    for (const x of plan.req) {
      const from2 = x.r.find((n) => n.r === 'n' && n.n === num(again[1]));
      const list = x.r.find((n, i) => n.r === 'list' && x.r.slice(0, i).some((y) => !y.r && !y.info && y.pl && /\belectives\b/.test(y.t ?? '')));
      if (!from2 || !list) continue;
      list.c = [...new Set([...list.c, ...from2.c])];
      did = true;
    }
  }
  const codes = L.map((t) => /participating subject(?: code)?s: ([A-Z][A-Z, and]+)\./.exec(t)?.[1]).find(Boolean);
  if (codes) over(/^Two language courses$/, (n) => ({ ...n, subj: codesOf(codes) }));
  const ent = L.map((t) => /^The Option requires students to complete \w+ courses\. \w+ of those courses are required, and (\w+) are electives\.$/.exec(t)).find(Boolean);
  const from = ent ? (lines ?? []).findIndex(([, t, h]) => h && /^Electives$/i.test(norm(t))) : -1;
  if (from >= 0) {
    const under = [];
    for (const [, t, h] of lines.slice(from + 1)) {
      if (h) break;
      under.push(norm(t));
    }
    const any = under.map((t) => /^Any other ([A-Z]{2,8}) courses$/.exec(t)?.[1]).find(Boolean);
    if (any) {
      const [lead, ...others] = /^Choose\b.*:$/.test(under[0]) ? under : ['Electives', ...under];
      plan.req = plan.req.filter((x) => !/^Electives$/i.test(x.h ?? ''));
      plan.req.push({ h: 'Electives', r: [{ t: lead === 'Electives' ? `${ent[1].replace(/^./, (c) => c.toUpperCase())} electives` : lead.replace(/:$/, ''), nc: num(ent[1]), subj: [any], at: lead === 'Electives' ? ent[0] : lead }, ...others.map((t) => ({ t: t.replace(/:.*$/, ''), info: 1 }))] });
      did = true;
    }
  }
  // "†Breadth Course Requirements" with a heading an area, "Conflict Management:" over "One conflict management course (0.5
  // unit)." (Knowledge Integration, to 2020–21): counts to tick by hand, as what they can be is a list on another site.
  const areas = (lines ?? []).findIndex(([, t, h]) => h && /^†?Breadth Course Requirements$/.test(norm(t)));
  if (areas >= 0) {
    const secs = [];
    for (const [, t0, h] of lines.slice(areas + 1)) {
      const t = norm(t0);
      if (h && /^Year /.test(t)) break;
      if (h) secs.push({ h: t.replace(/:$/, ''), r: [] });
      const m = /^((?:Students must (?:take|successfully complete) (?:at least |a minimum of )?)?(one|two) (?:[^.(]|\([^)]*\))*\bcourses?\b(?:[^.(]|\([^)]*\))*)/i.exec(t);
      if (h || !m || !secs.length || (secs.at(-1).r.length && !/^Languages$/.test(secs.at(-1).h))) continue;
      const rule = { t: m[1].trim(), nc: num(m[2]) };
      secs.at(-1).r.push(/\bENGL course\b/.test(rule.t) ? levelled({ ...rule, subj: ['ENGL'] }) : /^one computer science course\b/i.test(rule.t) ? { ...rule, subj: ['CS'] } : /\bsame second language\b/i.test(rule.t) ? { ...rule, subj: [...SECOND_LANGUAGES], one: 1 } : rule);
    }
    const full = secs.filter((x) => x.r.length);
    if (full.length > 3) {
      const mine = new Set(full.map((x) => x.h));
      const others = plan.req.filter((x) => !mine.has(String(x.h ?? '').replace(/:$/, '')));
      plan.req = [...full, ...others];
      did = true;
    }
  }
  const rest = L.map((t) => /^There are \w+ electives\..* For their remaining (\w+) electives, (students may choose to take [^.]*0\.5 credit course\(s\)[^.]*)\./.exec(t)).find(Boolean);
  const NINE = /^(?:RULE \d\. )?(?:At least )?(\w+) of the (\w+) electives must be from (.+)/;
  const nine = L.map((t) => NINE.exec(t)).filter(Boolean);
  if (rest || nine.length) over(new RegExp(`^(?:${NUMBER} )?electives?$`, 'i'), said);
  if (nine.length) {
    over(NINE, (n) => (/^List I\b/.test(NINE.exec(n.t)[3]) ? n : said(n)));
    const left = num(nine[0][2]) - nine.reduce((t, m) => t + num(m[1]), 0);
    const word = Object.keys(NUM).find((k) => NUM[k] === left);
    const sec = plan.req.find((x) => /^Rules Restricting Choice\b/i.test(x.h ?? ''));
    if (left > 0 && word && sec) sec.r = [...sec.r, { t: `${word.replace(/^./, (c) => c.toUpperCase())} more electives, for ${nine[0][2]} in all: any course`, nc: left, any: 1 }];
  }
  if (rest && did) plan.req.push({ h: 'Electives', r: [{ t: `${rest[1].replace(/^./, (c) => c.toUpperCase())} more electives: ${rest[2]}`, nc: num(rest[1]), any: 1, at: rest[2] }] });
  return did;
}
