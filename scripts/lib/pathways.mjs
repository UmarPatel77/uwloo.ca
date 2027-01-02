// uwloo.ca/pathways: map out a whole degree, term by term. This writes its data file and its page; the app
// itself is site/pathways/ (engine.js for the rules, app.js for the grid).
//
// /pathways/data.json: {cat, term, year, years, courses: {CODE: [title, units, prereq, coreq, antireq, seasons, equiv]},
//                       programs: [{s, n, t, f, fi, c, req, open, deg, lim, soft, notf, nd, paused, who, tu, tsub, tt,
//                       seq, co, re, cant}]}  (open: majors a specialization is for; deg: degrees an option is for;
//                       lim/soft/notf/nd/paused/who: who a plan is for, see eligibility) (the current
//                       calendar's; seq: a co-op major's study/work sequences; co/re: co-op, regular offered;
//                       ld: the usual courses a term, when a term-by-term program lists more than 5)
// /pathways/programs-{year}.json: {year, label, programs} for each other calendar year: someone follows the
//                       requirements of the year they started. 2019–20 to 2023–24 (scripts/lib/archiveprograms.mjs)
//                       add courses (the older courses their plans name) and each plan's src (its archived page).
//   prereq, coreq: compact requisite trees (engine.js describes the shape); antireq: the codes its list names
//     (they stop it once done or in the same term; it runs one way). A ninth entry holds the ones under
//     "Not completed any of the following", which stop it only once done (antireqCodes). A tenth holds who the
//     course is closed to ("Not open to students enrolled in …": ["Faculty of Mathematics programs"]); an eleventh,
//     antirequisites that are one group's alone ([[who, codes]]: ACTSC 221's "only for students in the Faculty of
//     Mathematics"). Those codes are in the list too, so they hold until the plans say otherwise.
//   ran: {from, n, c: {CODE: bits}}: which of the n terms from `from` each course ran in, for the ones that don't run
//     every year in each season they run (ranBits): every other Fall, new, stopped. engine.js's expected().
//   seasons: [Fall, Winter, Spring] terms with sections in the last 4 academic years, plus any published term
import { deliveryOf } from './online.mjs';
import { FACULTY } from './opendata.mjs';
import { giveNote, shell } from './render.mjs';
import { codesIn, esc, find, findAll, fmtCode, norm, parseHtml, textOf } from './requisites.mjs';
import { termName } from './terms.mjs';

// ---------------- trees ----------------

/** A requirement or requisite lead ("Complete 2 of the following:") → [kind, n]. */
// Every wording in the 2026–27 calendar is in the tests (27 for courses, 17 for programs). The ones that used to fall
// through to 'list', which nothing checks: "Completed or concurrently enrolled in:" (105 corequisites), "Must have
// completed:", "Must have completed 1 of the following:", "…one of the following:", "Complete 1 course from the
// following:", "Complete 2 additional courses from:".
export function kindOf(lead) {
  const l = norm(lead).toLowerCase();
  const num = (x) => NUMBER_WORDS[x] ?? Number(x);
  let m;
  if (/cannot be used|not completed|not open to/.test(l)) return ['not'];
  if ((m = /no more than (\d+(?:\.\d+)?)/.exec(l))) return ['max', Number(m[1])];
  if ((m = new RegExp(`(?:at least|completed?) (\\d+(?:\\.\\d+)?|${NUMBER}) of the following`).exec(l))) return ['n', num(m[1])];
  // "Complete 1 course from the following:", "Complete 2 additional courses from:", "Complete at least 1 course from:"
  if ((m = new RegExp(`^complete (?:at least )?(\\d+|${NUMBER}) (?:additional )?courses? from(?: the following)?:?$`).exec(l))) return ['n', num(m[1])];
  // "Complete of the following:" has lost its number in the calendar; both times it's a course and its online twin.
  if (/^complete of the following:?$/.test(l)) return ['n', 1];
  if (/choose any (?:courses? )?(?:of|from) the following/.test(l)) return ['any'];
  // "Must have completed or be concurrently enrolled in the following:" (a corequisite) is all of them too, as are
  // the short forms "Must have completed:" and "Completed or concurrently enrolled in:".
  if (/\b(all|each) (of )?the following|completed the following|complete the following|enrolled in the following|\bcompleted:?$|\benrolled in:?$/.test(l)) return ['all'];
  return ['list'];
}

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = 'one|two|three|four|five|six|seven|eight|nine|ten';
const SUBJ = '[A-Z]{2,8}';
// (A slash joins two codes that count as one: "BME/SYDE", "ME/MTE", "AMATH/PHYS electives".)
const SUBJ_LIST = `${SUBJ}(?:\\s*(?:,|/|or|and|, or|, and)\\s*${SUBJ})*`;
/** A level's worth of course numbers, "600- or 700-level" → [600, 799] each: [[600, 699], [700, 799]]. */
const levelRanges = (words) => [...String(words).matchAll(/(\d)00/g)].map((x) => [Number(x[1]) * 100, Number(x[1]) * 100 + 99]);
const NUM_RANGE = new RegExp(`(${SUBJ}) ?(\\d{3})\\s*[-–]\\s*(?:${SUBJ} ?)?(\\d{3})`, 'g');
const ANY_AT_LEVEL = new RegExp(`\\bany (${SUBJ}) courses? at the ((?:\\d00-?,?\\s*(?:or\\s+|and\\s+)?)*\\d00)[- ]level`, 'g');
/** The ranges of course numbers a rule names: "CS440-CS498, any CS course at the 600- or 700-level" → CS 440–498,
 *  600–699 and 700–799. levels: true when its level words were part of that list, so they limit nothing else. */
function rangesIn(t) {
  const ranges = [...t.matchAll(NUM_RANGE)].map((x) => [x[1], Number(x[2]), Number(x[3])]);
  let levels = false;
  if (ranges.length) {
    for (const x of t.matchAll(ANY_AT_LEVEL)) {
      for (const [lo, hi] of levelRanges(x[2])) ranges.push([x[1], lo, hi]);
      levels = true;
    }
  }
  return { ranges, levels };
}

/** A rule's sentence in the wording the rest of this file reads:
 *  - "at the 300- level", "ENVS and/or ERS courses", "HIST or RCS 300 - 499" (both subjects have the range);
 *  - "4.5 units of CHEM courses from the following list", "from the following list of CHEM courses": courses of the list,
 *    not any CHEM course;
 *  - "… or the 400-level BIOL courses listed above": that list's courses;
 *  - "the equivalent of 1.0 unit in Dutch language courses, … at one or more institutions other than the University of Waterloo":
 *    1.0 unit of the plan's total, which a student ticks. */
const plainer = (t) =>
  t
    .replace(/(\d00-) (?=level\b)/g, '$1')
    .replace(/\badditional (?=lecture or labs\b)/, 'additional Science ')
    .replace(/\bcomplete the equivalent of (?=\d)/i, 'Complete ')
    .replace(new RegExp(`\\b(${SUBJ}) and/or (?=${SUBJ}\\b)`, 'g'), '$1 or ')
    .replace(new RegExp(`\\b(${SUBJ}) or (${SUBJ}) (\\d{3})\\s*[-–]\\s*(\\d{3})\\b`, 'g'), '$1 $3-$4, $2 $3-$4')
    .replace(new RegExp(`\\bof ${SUBJ} (courses from the following lists?\\b(?!.*\\bor\\b))`), 'of $1')
    .replace(new RegExp(`\\b(from the following list of) ${SUBJ} (?=courses\\b)`), '$1 ')
    .replace(new RegExp(`\\bor the (?:\\d00-level )?${SUBJ} courses listed above\\b`), 'or the courses listed above');
/**
 * Words in a rule → what the planner can do with them: a level ("level 3A or higher"), a plan to be enrolled
 * in, or a number of units or courses, drawn from the section's lists, from subjects at a level, or from
 * ranges of course numbers. Words that ask for nothing ("See Additional Constraints") are marked info.
 */
export function hints(text) {
  const t = norm(text);
  // What the calendar writes more than one way, as it's read below (the rule keeps the calendar's own words).
  const plain = plainer(t);
  if (plain !== t) return { ...hints(plain), t };
  const h = { t };
  let m;
  if ((m = /\blevel (\d[AB]) or (?:higher|above)\b/i.exec(t) ?? /\bat least level (\d[AB])\b/i.exec(t))) h.lv = m[1].toUpperCase();
  // "Students must be in level 1A": that level and no other (201 first-year and cohort courses).
  else if ((m = /^Students must be in level (\d[AB])\.?$/i.exec(t))) h.lx = m[1].toUpperCase();
  // "Enrolled in H-Planning", and "Enrolled in: Make-up Psychology" (PSYCH 391, 492, 493)
  if ((m = /^(?:Students must be )?Enrolled in:? (.+?)\.?$/i.exec(t))) h.en = m[1];
  // "Corequisite is for H-Kinesiology students only", "…for students enrolled in Chemical Engineering only:": the
  // rules beside it apply to those students alone (compact puts it on their group).
  // "The following prerequisites are applicable to students enrolled in a Faculty of Mathematics program"
  // (COMMST 225, 227, 228) says the same of the rules after it.
  if ((m = /^(?:Co|Pre)requisites? (?:is|are) (?:only )?for (?:students (?:enrolled )?in )?(.+?)(?: students)? only:?$/i.exec(t) ?? /^The following (?:co|pre)requisites? (?:is|are) (?:only )?(?:applicable to|for) students (?:enrolled )?in (.+?)[.:]?$/i.exec(t))) {
    h.only = m[1];
    h.info = 1;
    return h;
  }
  const num = (x) => (NUMBER_WORDS[x.toLowerCase()] ?? Number(x));
  // Computer Science's depth requirement, either way of meeting it: "1.5 units with the same subject, including at
  // least 0.5 unit at 300-level or higher", "1.5 units with the same subject forming a prerequisite chain of length
  // three". Both look at courses other rules use too (ov), and only at non-math ones.
  // (The BMath plan words them in one sentence: "Complete 1.5 units with the same subject, including a minimum of 0.5
  // unit at 300-level or above; or complete 1.5 units with the same subject forming a prerequisite chain…".)
  if ((m = /^(?:or )?(?:complete )?(\d+(?:\.\d+)?) units? with the same subject,? including (?:at least|a minimum of) (\d+(?:\.\d+)?) units? at (?:the )?(\d)00-level or (?:higher|above)[.;,]?$/i.exec(t))) return { t, u: Number(m[1]), dp: 'level', du: Number(m[2]), min: Number(m[3]), ov: 1 };
  if ((m = /^(?:or )?(?:complete )?(\d+(?:\.\d+)?) units? with the same subject,? forming a prerequisite chain of length (?:three|3)[.;,]?$/i.exec(t))) return { t, u: Number(m[1]), dp: 'chain', ov: 1 };
  // "Complete a total of seven courses according to the requirements below": a summary of the rules after it. So are
  // "The following are the requirements to complete in Year One." and "Complete the List 1 requirement below".
  if (/according to the requirements|as described below|as follows\b|^the following are the requirements\b|^complete the list \d+(?: and list \d+)? requirements? below\.?$/i.test(t)) {
    h.info = 1;
    return h;
  }
  // "Complete 1.5 units…", and "Complete a 0.5 unit math course from…"
  // Also the calendar's two odd ones: "Complete 0.5 additional BIOL courses at the 200-level" (half a unit, not half
  // a course) and "Complete one additional BIOL 0.5 unit, any level".
  if ((m = /\bcomplete (?:a (?:total|minimum) of |at least |an additional )?(\d+(?:\.\d+)?) (?:additional )?units?\b/i.exec(t) ?? /\bcomplete an? (\d+(?:\.\d+)?)[- ]unit\b/i.exec(t) ?? /\b[Cc]omplete (\d+\.\d+) (?:additional )?(?=[A-Z]{2,8} courses?\b)/.exec(t) ?? new RegExp(`\\b[Cc]omplete (?:one|an?) additional ${SUBJ} (\\d+(?:\\.\\d+)?) units?\\b`).exec(t))) h.u = Number(m[1]);
  // "3 additional 0.5-unit math courses": words between the number and "courses" may carry a size.
  else if ((m = /\bcomplete (?:a (?:total|minimum) of |at least )?(\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:(?:[A-Za-z/-]+|\d+(?:\.\d+)?-units?) ){0,6}?(?:courses?|electives?|seminars?)\b/i.exec(t))) h.nc = num(m[1]);
  // "Complete 2 from this list or any additional AFM course at the 300-level or above": a count with no "courses".
  else if ((m = /^complete (\d+|one|two|three|four|five|six|seven|eight|nine|ten) from (?:this|the following|the) lists?\b/i.exec(t))) h.nc = num(m[1]);
  // "Complete 2 PHARM electives for a total of 0.5 unit.": the units are the rule (quarter-unit courses, two of them).
  if (h.nc && (m = /\bfor a total of (\d+(?:\.\d+)?) units?\b/i.exec(t))) {
    delete h.nc;
    h.u = Number(m[1]);
  }
  // "Complete 5.0 BIOL and CHEM courses: 4.0 units must be from List 1, the remaining 1.0 unit can be from List 1 or List 2",
  // over those lists, which ask for as much themselves: a summary of them.
  if (/^Complete \d+\.\d+ [A-Z]{2,8}(?:,? and [A-Z]{2,8})* courses: \d+\.\d+ units must be from List \d, the remaining\b/.test(t)) return { t, info: 1 };
  // "Complete additional units of PSCI courses at any level to a total of 8.0 units": the total, over every course of the
  // subject the rules above count too.
  if ((m = new RegExp(`^Complete additional units of (${SUBJ_LIST}) courses at any level to a total of (\\d+(?:\\.\\d+)?) units\\.?$`).exec(t))) return { t, u: Number(m[2]), subj: m[1].split(/[^A-Z]+/).filter((x) => x.length >= 2), ov: 1 };
  // "Complete 0.5 unit of CHEM laboratory courses, at the 200-level or above.": the subject's labs (lb), whose numbers
  // end in L.
  if ((m = new RegExp(`^[Cc]omplete (\\d+(?:\\.\\d+)?) units? (?:of|from) (${SUBJ}) laboratory courses,? at the (\\d)00-level or above\\.?$`).exec(t))) return { t, u: Number(m[1]), subj: [m[2]], min: Number(m[3]), lb: 1 };
  // "Complete 2 100- or 200-level BIOL courses with associated labs if … (exclusive of BIOL225, BIOL280, PHYS280)."
  if ((m = new RegExp(`^[Cc]omplete (\\d|one|two|three) (\\d)00-(?: or (\\d)00-)?level (${SUBJ}) courses?\\b`).exec(t))) {
    const no = codesIn(/\bexclusive of (.+)$/i.exec(t)?.[1] ?? '');
    return { t, nc: num(m[1]), subj: [m[4]], min: Number(m[2]), max: Number(m[3] ?? m[2]), ...(no.length ? { no } : {}) };
  }
  // "Complete 5.0 units of elective courses, with a maximum of 1.0 lab units", "Complete 1.0 unit of additional
  // lecture or labs", "Complete 3 additional courses": any course.
  // (ml: the most of it that can be labs.)
  if ((m = /^complete (?:(\d+(?:\.\d+)?) units? of|([1-9]|one|two|three|four|five)) (?:elective courses?|additional courses?|additional lecture or labs)(?:, with a maximum of (\d+(?:\.\d+)?) lab units?)?\.?$/i.exec(t))) return { t, ...(m[1] ? { u: Number(m[1]) } : { nc: num(m[2]) }), any: 1, ...(m[3] ? { ml: Number(m[3]) } : {}) };
  if (h.u || h.nc) {
    // "(excluding CS100 and MATH103)", "(exclusive of BIOL225 and BIOL280)": courses the rule leaves out.
    const out = /\b(?:excluding|exclusive of|except(?: for)?|other than)\b:?\s*(.+)$/i.exec(t);
    const no = out ? codesIn(out[1]) : [];
    if (no.length) h.no = no;
    const subj = new Set();
    const lists = [
      // (A clause can sit before the colon: "…subject codes (including any taken to satisfy the above requirements):
      // ACTSC, AMATH, …", "…subject codes, with at least 1.5 units at the 300-level or higher: BIOL, CHEM, …".)
      new RegExp(`subject codes?(?:\\s*\\([^)]*\\)|,[^:]*)?:?\\s*(${SUBJ_LIST})`),
      // "5.25 units of Science courses from the following subjects: BIOL, CHEM, …"
      new RegExp(`\\bfollowing subjects:?\\s*(${SUBJ_LIST})`),
      // "Three additional courses with ACTSC, AMATH, CO, PMATH, STAT subject codes"
      new RegExp(`\\bwith (${SUBJ_LIST}) subject codes?\\b`),
      // "nine additional courses from COMMST or DAC, three of which must be at the 400-level"
      new RegExp(`\\bcourses? from (${SUBJ}(?:\\s*(?:,|or|and|, or|, and)\\s*${SUBJ})+)(?=\\s*(?:,|\\.?$|at the\\b))`),
      // "all from the same subject code, from the following choices: AE, BIOL, BME, …"
      new RegExp(`\\bfollowing choices:?\\s*(${SUBJ_LIST})`),
      new RegExp(`\\bfrom:?\\s*(${SUBJ}(?:\\s*(?:,|/)\\s*(?:or\\s+|and\\s+)?${SUBJ})+)`),
      // "six courses from any of CROAT, REES, RUSS, or courses on the list of …"
      new RegExp(`\\bfrom any of (${SUBJ_LIST})`),
      // "two courses (1.0 unit) from EASIA (see Note)": one subject, where the sentence ends there.
      new RegExp(`\\bfrom (${SUBJ})(?=\\s*(?:\\(|\\.?$))`),
      // "1 course (at least 0.50 unit) of BIOL or KIN at the 200-level or above", "one additional BIOL 0.5 unit"
      new RegExp(`\\) of (${SUBJ_LIST}) at the\\b`),
      new RegExp(`\\badditional (${SUBJ}) \\d+(?:\\.\\d+)? units?\\b`),
      // "Complete at least 1 course from: SOC", "at least 2 courses from MUSIC"
      new RegExp(`\\bcourses? from:?\\s*(${SUBJ})\\s*[.,]?\\s*(?:\\(.*\\))?$`),
      new RegExp(`\\b(?:units?|courses?) (?:of|in|from) (?:additional )?(${SUBJ_LIST}) (?:courses?|electives?)\\b`),
      // "1.0 unit of additional BIOL or CHEM or approved courses", "8.0 units of HIST and approved courses"
      new RegExp(`\\b(?:of|in|from) (?:additional )?(${SUBJ_LIST}),? (?:or|and) (?:additional |other )?approved (?:elective )?courses\\b`),
      new RegExp(`\\b(?:additional |more |senior )?(${SUBJ_LIST}) (?:elective |lecture |seminar )?(?:courses?|seminars?|electives?)\\b`),
    ];
    let pairs = [];
    for (const re of lists) {
      const hit = re.exec(t);
      if (hit) {
        for (const x of hit[1].split(/[^A-Z]+/)) if (x.length >= 2) subj.add(x);
        // "BME/SYDE", "ME/MTE": two codes that are one subject, for a rule that wants a single one.
        pairs = hit[1].split(/\s*,\s*/).filter((x) => x.includes('/')).map((x) => x.split(/[^A-Z]+/).filter((y) => y.length >= 2));
        break;
      }
    }
    // "chosen from CS340-CS398, CS440-CS489", and "CS440-CS498, any CS course at the 600- or 700-level"
    const { ranges, levels } = rangesIn(t);
    if (ranges.length) {
      h.rg = ranges;
      // "CO487, CS251 or CS251E, CS340-CS398, CS440-CS498", "CS440-CS489, CS499T": the courses named beside the
      // ranges count as well (cs).
      const single = codesIn((out ? t.slice(0, out.index) : t).replace(/^[^:]*?(?:\bfrom\b|:)/i, '').replace(NUM_RANGE, ' '));
      if (single.length) h.cs = single;
    } else if (subj.size) h.subj = [...subj];
    // "all from any one (and only one) of the following subject codes", "all from the same subject code", "1.0 unit of
    // courses in the same subject": the courses that count share a subject (one), a slashed pair counting as one (sg).
    if (h.subj && /\b(?:all )?from (?:any )?one \(and only one\)|\ball from the same subject\b|\bin the same subject\b/i.test(t)) {
      h.one = 1;
      if (pairs.length) h.sg = pairs;
    }
    // "Complete 2 senior CLAS seminars": its 400-level ones.
    if (h.subj && /\bsenior [A-Z]{2,8} seminars?\b/.test(t)) h.min = 4;
    // "excluding courses cross-listed with a CO course": not one that's also a course of that subject (xl).
    if ((m = new RegExp(`\\bexcluding courses cross-listed with an? (${SUBJ}) course\\b`).exec(t))) h.xl = m[1];
    // "non-math courses": any subject but the Faculty of Mathematics' own (nm).
    if (!h.subj && !h.rg && /\bnon-math(?:ematics)? (?:courses?|units?)\b/i.test(t)) h.nm = 1;
    // "at the 300- or 400-level", "at the 200-, 300-, or 400-level", "at the 200-level or above". Not when the level
    // is part of a list of ranges, or is asked of only some of them ("at least 1.0 unit of which is at the 300-level").
    // Those become al: "at least 2.0 units of which are at the 300- or 400-level", "At least 2.0 units must be at
    // the 300- or 400-level", "at least one of which is at the 200-, 300-, or 400-level".
    // Also "three of which must be at the 400-level", "at least 3 courses must be at the 300- or 400-level", "2
    // courses must be at the 400-level", "with at least 1.5 units at the 300-level or higher".
    const LEVELS = '((?:\\d00-?,?\\s*(?:or\\s+|and\\s+)?)*\\d00)[- ]level';
    const al =
      new RegExp(`\\b(one|two|three|four|five|six|\\d+(?:\\.\\d+)?)( units?| courses?)? (?:of which )?(?:is|are|must be) at the ${LEVELS}`, 'i').exec(t) ??
      new RegExp(`(?:\\bwith|\\bincluding|\\bwhere|,) (?:at least|a minimum of) (one|two|three|four|five|six|\\d+(?:\\.\\d+)?)( units?| courses?)? (?:at|from) the ${LEVELS}`, 'i').exec(t);
    // "chosen from CS340-CS398, CS440-CS489, with at least two chosen from CS440-CS489": the last range is a condition too.
    const inRange = h.rg && new RegExp(`\\bwith at least (${NUMBER}|\\d+) chosen from (${SUBJ}) ?(\\d)\\d\\d\\s*[-–]`).exec(t);
    if (inRange) {
      h.al = { nc: num(inRange[1]), min: Number(inRange[3]) };
      h.rg = h.rg.filter((x, i, all) => all.findIndex((y) => y.join() === x.join()) === i);
    }
    if (al) h.al = { ...(/unit/i.test(al[2] ?? '') || al[1].includes('.') ? { u: Number(al[1]) } : { nc: num(al[1]) }), min: Number(/(\d)00/.exec(al[3])[1]) };
    // The level asked of all of them is read from the rest of the sentence: "3.0 units of ANTH courses at the
    // 300-level or above, 0.5 unit of which must be at the 400-level" is 300 and up, with 0.5 unit from 400.
    const rest = al ? t.replace(al[0], ' ').replace(/^\s*(?:or|and) (?:above|higher)\b/i, ' ') : t;
    const some = !al && /\bat least (?:one|\d+(?:\.\d+)?(?: units?)?) of which\b/i.test(t);
    if (!levels && !some && (m = /\b((?:\d00-?,?\s*(?:or\s+|and\s+)?)*\d00)[- ]level\b(\s+(?:or|and) (?:above|higher))?/i.exec(rest))) {
      const levels = [...m[1].matchAll(/(\d)00/g)].map((x) => Number(x[1]));
      h.min = Math.min(...levels);
      // "at the 100-level", "at the 100- or 200-level": those levels and none above. Only "…or above" is open-ended
      // (47 rules in 37 plans name a level below 400 this way: 1.0 unit of ENGL at the 100-level isn't ENGL 309).
      if (!m[2] && Math.max(...levels) < 4) h.max = Math.max(...levels);
    }
    // "from the Faculty of Arts", "the following Faculties: Environment, Health, Science", "offered by the Faculties
    // of Arts, Environment, Health, Science": fa, and which ones (fac), for where the build knows a subject's faculty.
    if (/\bFacult(?:y|ies)\b/.test(t)) {
      h.fa = 1;
      const fac = new Set();
      for (const x of t.matchAll(/\bFacult(?:y|ies)(?: of|:)\s*((?:(?:and |or )?(?:Arts|Engineering|Environment|Health|Mathematics|Science)\b,?\s*)+)/g)) {
        for (const w of x[1].matchAll(/Arts|Engineering|Environment|Health|Mathematics|Science/g)) fac.add(FACULTY_WORDS[w[0].toLowerCase()]);
      }
      if (fac.size) h.fac = [...fac];
    }
    // "1.0 unit of additional Science lecture or labs, any level", "2.0 units of Science electives": the Faculty of
    // Science's courses (not "Science courses from the following subject codes", which names them).
    if (!h.subj && !h.rg && !h.fac && /\bunits? of (?:additional )?Science (?:lectures?|courses?|electives?|or approved courses)\b/.test(t)) {
      h.fa = 1;
      h.fac = ['sci'];
    }
    if (!h.subj && !h.rg && !h.fac && !h.nm && (/\b(list|lists|following|below|approved|technical electives?)\b/i.test(t) || /^complete (?:a total|a minimum) of (?:\d+|[a-z]+) (?:lecture )?courses\b(?! (?:from|of|in)\b)/i.test(t))) h.pl = 1;
    // A subject, or a list as well: "4.0 units of additional PACS courses or from the following list of courses",
    // "1.0 unit from additional BIOL courses or additional approved courses", "of HIST and approved courses".
    if ((h.subj || h.rg || h.fac) && /\bor (?:from |any (?:courses? )?(?:from|on) |courses? (?:from|on) )?the (?:following )?lists?\b|\b(?:or|and) (?:additional |other )?approved (?:elective )?courses\b|\bor (?:from )?the (?:following )?courses(?: listed)? below\b/i.test(t)) h.pl = 1;
    // "GER courses or from the Approved Courses List below"; "from the courses listed below or from the following subject codes:
    // CROAT, REES, RUSS", "from the list of courses below or an additional course from the following subject codes: AFM, ECON".
    else if (h.subj && /\bor from the [A-Z][\w ]*? Lists?\b|\bfrom the (?:courses listed|lists? of courses) below or\b/.test(t)) h.pl = 1;
    // "With no more than two in the same subject", "a maximum of two courses from the same subject field", "no more
    // than 1.0 unit in the same discipline": at most that many units from one subject (ms).
    const cap =
      /\b(?:a maximum of|no more than|at most) (one|two|three|four|\d+) (?:courses? )?(?:from|in) (?:the same|any one|a single) (?:subject|discipline)\b/i.exec(t) ??
      /\b(?:a maximum of|no more than|at most) (\d+\.\d+) units? (?:from|in) (?:the same|any one|a single) (?:subject|discipline)\b/i.exec(t);
    if (cap) h.ms = cap[1].includes('.') ? Number(cap[1]) : num(cap[1]) * 0.5;
    // "Complete 8 courses from List 1 and List 2, with no more than 1 course from List 2", "…, including no more than 2 from List
    // 3" (lim); "a total of 8 Technical Electives, with a minimum of 4 taken from List 1" (lo); "from the list of courses below or
    // an additional course from the following subject codes" (lim, of what isn't on the list).
    if ((m = new RegExp(`\\b(?:with|including) no more than (${NUMBER}|\\d+) (?:courses? )?from List (\\w+)`, 'i').exec(t))) h.lim = { n: num(m[1]), l: m[2] };
    else if (/\blist of courses below or an additional course from the following subject codes\b/i.test(t)) h.lim = { n: 1, out: 1 };
    if ((m = new RegExp(`\\bwith a minimum of (${NUMBER}|\\d+) taken from List (\\w+)`, 'i').exec(t))) h.lo = { n: num(m[1]), l: m[2] };
    // "3.0 units, including at least one 1.0 unit course, from the following course list": one that size among them (big).
    if ((m = /\bincluding at least one (\d\.\d+) unit(?: course)?,/i.exec(t))) h.big = Number(m[1]);
    // "choices must be in at least two different subject codes": how many subjects they're spread over (ds).
    if ((m = new RegExp(`\\bin at least (${NUMBER}) different subject codes\\b`, 'i').exec(t))) h.ds = num(m[1]);
    // "10 math courses at the 300- or 400-level … (including any taken to satisfy the above requirements)": a total
    // over courses the other rules count too.
    if (/\(including (?:any|those|courses) (?:taken|used|counted) (?:to satisfy|towards?)\b/i.test(t)) h.ov = 1;
    // "From the list of courses below or any PHYS course": the lists (pl) and every course of the subject as well.
    const anyToo = new RegExp(`\\blists?\\b[^.]*?\\bor any (?:additional )?(${SUBJ}) courses?\\b`).exec(t);
    if (anyToo && !h.rg) {
      h.subj = [anyToo[1]];
      h.pl = 1;
    }
  } else {
    // "Choose any course from the following: CS440-CS498, any CS course at the 600- or 700-level": a list given as
    // ranges (ls), for the rule that draws on it ("1 additional course from the options in List 1").
    const { ranges } = rangesIn(t);
    if (ranges.length && /^choose any (?:courses? )?(?:of|from) the following\b/i.test(t)) {
      h.rg = ranges;
      h.ls = 1;
    } else if (!h.lv && !h.en && !/\b(complete|earn|take|must|required?)\b/i.test(t)) h.info = 1;
  }
  // "Earned a minimum cumulative average of 80%", "… Psychology major average of 75.0%": an average the grid
  // can't see (still a note), named for the planner's "go deep" routes, which show it.
  if ((m = AVERAGE_RULE.exec(t)) && !h.u && !h.nc) {
    h.av = Number(m[2]);
    h.of = averageWhose(m[1]);
  }
  return h;
}
const AVERAGE_RULE = /\bminimum (cumulative |overall |(?:[A-Z][\w&-]*(?: [A-Z][\w&-]*)* )?(?:major |cumulative major )?)?average(?: of)? (\d+(?:\.\d+)?)\s*%?/i;
const averageWhose = (w) => {
  const x = String(w ?? '').trim().toLowerCase();
  const rest = x.replace(/\b(?:cumulative|overall|major)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return rest || (/\bmajor\b/.test(x) ? 'major' : 'cumulative');
};

const byCode = (a, b) => a.localeCompare(b, 'en', { numeric: true });
/**
 * The courses a rule in words takes (hints: {subj, min} or {rg}; no and nos, courses and subjects a breadth rule
 * leaves out), from codes, by subject and number: "2.0 units of ECON courses at the 200-level or above" → ECON 201…
 */
export function fittingCodes(h, codes) {
  const out = [];
  for (const c of codes) {
    const m = /^([A-Z]{2,8})(\d{3})/.exec(c);
    if (!m || (h.no ?? []).includes(c) || (h.nos ?? []).includes(m[1])) continue;
    const num = Number(m[2]);
    // (cs: the courses a rule names beside its ranges, "CS440-CS489, CS499T".)
    if (h.nrg?.some(([s, lo, hi]) => s === m[1] && num >= lo && num <= hi) && !h.cs?.includes(c)) continue;
    if (h.cs?.includes(c) || (h.rg ? h.rg.some(([s, lo, hi]) => s === m[1] && num >= lo && num <= hi) : h.subj?.includes(m[1]) && (!h.min || num >= h.min * 100) && (!h.max || num < (h.max + 1) * 100))) out.push(c);
  }
  return out.sort(byCode);
}
/** Every rule in words (with a number of courses or units, from subjects or ranges) in compact sections. */
function eachWordsRule(sections, fn) {
  const node = (n) => {
    if (n.g) return n.i.forEach(node);
    if (!n.r && !n.info && (n.u || n.nc) && (n.subj || n.rg)) fn(n);
  };
  const sec = (x) => {
    (x.r ?? []).forEach(node);
    (x.l ?? []).forEach(sec);
  };
  (sections ?? []).forEach(sec);
}
/**
 * For course pages: the plans whose rules in words a course fits, beyond the ones that name it. programs:
 * pathwaysPrograms' list; codes: the calendar's courses. → Map code → [{s, t: [rule texts]}]
 */
export function wordsFits(programs, codes) {
  const all = [...codes];
  const out = new Map();
  for (const p of programs) {
    const mine = new Map();
    eachWordsRule(p.req, (n) => {
      for (const c of fittingCodes(n, all)) {
        if (!mine.has(c)) mine.set(c, new Set());
        mine.get(c).add(n.t);
      }
    });
    for (const [c, t] of mine) {
      if (!out.has(c)) out.set(c, []);
      out.get(c).push({ s: p.s, t: [...t] });
    }
  }
  return out;
}
/**
 * For subject pages: the plans built on a subject's courses: the ones naming two or more of them, and the ones
 * whose rules in words take them. Degree requirements name too much to say. → Map subject → [{s, named, words}]
 * (named: how many of its courses the plan names; words: the rules), the ones naming the most first.
 */
export function subjectPlans(programs) {
  const out = new Map();
  const entry = (subj, s) => {
    if (!out.has(subj)) out.set(subj, new Map());
    const m = out.get(subj);
    if (!m.has(s)) m.set(s, { s, named: new Set(), words: new Set() });
    return m.get(s);
  };
  for (const p of programs) {
    if (p.t === 'Degree Requirements') continue;
    const node = (n) => {
      if (n.g) return n.i.forEach(node);
      if (n.r === 'not' || n.r === 'max') return;
      for (const c of n.c ?? []) {
        const subj = /^[A-Z]{2,8}(?=\d)/.exec(c)?.[0];
        if (subj) entry(subj, p.s).named.add(c);
      }
    };
    const sec = (x) => {
      (x.r ?? []).forEach(node);
      (x.l ?? []).forEach(sec);
    };
    (p.req ?? []).forEach(sec);
    eachWordsRule(p.req, (n) => {
      for (const subj of n.subj ?? n.rg.map((r) => r[0])) entry(subj, p.s).words.add(n.t);
    });
  }
  return new Map(
    [...out].map(([subj, m]) => [
      subj,
      [...m.values()]
        .filter((x) => x.named.size >= 2 || x.words.size)
        .map((x) => ({ s: x.s, named: x.named.size, words: [...x.words] }))
        .sort((a, b) => b.named - a.named || b.words.length - a.words.length || a.s.localeCompare(b.s)),
    ]),
  );
}

/**
 * The courses an antirequisite tree names, and how each stops the course: "Not completed nor concurrently enrolled
 * in any of the following" (done, or in the same term) or "Not completed any of the following" (done only).
 * → {all: every code, done: the ones named only under a completed-only rule, closed, only}. A lead the calendar
 * words some other way counts as the stricter kind.
 *
 * Antirequisites also say who a course isn't for, in words (95 courses in 2026–27, 44 wordings):
 *   closed: what follows "Not open to students enrolled in" (BIOL 461: "Faculty of Mathematics programs"; ACTSC 221:
 *     "H-Actuarial Science, or JH-Actuarial Science"). Not the ones about ability ("Not open to students with
 *     native, near-native, or similar advanced ability", "… fluent writers of English"), which no plan answers.
 *   only: [[who, codes]] for a list under "The following antirequisites are only for students in the Faculty of
 *     Mathematics." (ACTSC 221, of CIVE 392): the codes that are nowhere else in the tree.
 */
const NOT_OPEN = /^Not open to students (?:(?:who are )?enrolled )?in (.+?)\.?$/i;
const ANTI_ONLY = /^(?:The following )?antirequisites? (?:is|are) (?:only )?(?:applicable to|for) (?:students (?:enrolled )?in )?(.+?)(?: students)?(?: only)?[.:]?$/i;
export function antireqCodes(tree) {
  const strict = new Set();
  const lax = new Set();
  const closed = new Set();
  const forAll = new Set();
  const forSome = new Map();
  const walk = (nodes, who) => {
    // A sentence beside a list says whose it is; so do the lists inside it.
    const here = (nodes ?? []).map((n) => (n.type === 'text' ? ANTI_ONLY.exec(norm(n.text))?.[1] : null)).find(Boolean) ?? who;
    for (const n of nodes ?? []) {
      if (n.type === 'group') walk(n.items, here);
      else if (n.type === 'rule') {
        // "…nor concurrently enrolled in", "…nor currently enrolled in", "…or currently enrolled in" all take in the
        // same term; only a lead with no enrolment in it is completed-only.
        const onlyDone = /\bnot completed\b/i.test(n.lead ?? '') && !/enrol/i.test(n.lead ?? '');
        for (const x of n.courses ?? []) {
          if (!x.code) continue;
          (onlyDone ? lax : strict).add(x.code);
          if (here) forSome.set(here, [...(forSome.get(here) ?? []), x.code]);
          else forAll.add(x.code);
        }
      } else if (n.type === 'text') {
        const m = NOT_OPEN.exec(norm(n.text));
        if (m) closed.add(m[1]);
      }
    }
  };
  walk(tree, null);
  const only = [...forSome].map(([who, codes]) => [who, [...new Set(codes)].filter((x) => !forAll.has(x))]).filter(([, codes]) => codes.length);
  return { all: [...new Set([...strict, ...lax])], done: [...lax].filter((x) => !strict.has(x)), closed: [...closed], only };
}

/**
 * How the calendar's antirequisites run, for the build log: {listings, mutual, oneWay, gone, courses}. oneWay: the
 * other course is in the calendar and doesn't list it back (FR 152 lists FR 192A); gone: it isn't in the calendar;
 * courses: how many courses are in a one-way pair. The grid reads each listing one way (engine.js). closed: courses
 * "not open to students enrolled in" some programs ([9]); only: courses with antirequisites for one group alone ([10]).
 */
export function antireqStats(courses) {
  const out = { listings: 0, mutual: 0, oneWay: 0, gone: 0, courses: 0, closed: 0, only: 0 };
  const inPair = new Set();
  for (const [a, c] of Object.entries(courses)) {
    if (c[7]) continue;
    if (c[9]?.length) out.closed++;
    if (c[10]?.length) out.only++;
    for (const b of c[4] || []) {
      out.listings++;
      const other = courses[b];
      if (!other || other[7]) out.gone++;
      else if ((other[4] || []).includes(a)) out.mutual++;
      else {
        out.oneWay++;
        inPair.add(a).add(b);
      }
    }
  }
  out.courses = inPair.size;
  return out;
}

/**
 * A rule in words that asks for lecture courses, marked (lec), so a lab isn't one of them: "3 additional PHYS lecture courses",
 * "a total of 2 lecture courses" (from a list with BIOL130 and BIOL130L on it: "the pair together count as one course"), "0.50
 * unit from the following lists of science courses; if a course offers a laboratory course …, it must also be taken".
 */
export function lectures(n) {
  if (!n || n.r || n.g || n.info || !(n.u || n.nc)) return n;
  const t = n.t ?? '';
  // ("3.0 CHEM units from the list of program electives with a minimum of 2.0 lecture units from 400-level courses": only the
  // 2.0 have to be: lec 'al'.)
  if (n.al && /^(?:(?!\blecture\b).)*\b(?:minimum of|at least) (?:\d+(?:\.\d+)?|\w+) lecture (?:courses?|units?)\b/i.test(t)) return { ...n, lec: 'al' };
  return (/\blecture (?:courses?|units?)\b/i.test(t) && !/\blabs?\b/i.test(t)) || /\bif a course offers a laboratory course\b/i.test(t) ? { ...n, lec: 1 } : n;
}
/**
 * A sentence that asks for more than one amount, a rule an amount: "Complete 1.5 units from List 1, 1.5 units from List 2,
 * and 0.5 unit from List 3.", "Complete 2 courses from List 3; complete 2 additional courses from List 1, List 2, or List 3.".
 * → the rules' words, or null for a sentence that's one rule.
 */
export function amountsIn(text) {
  const t = norm(text);
  const several = /^Complete ((?:\d+(?:\.\d+)? units? from List \w+(?:,? and |, )?){2,})\.?$/.exec(t);
  if (several) return several[1].split(/(?:,? and |, )(?=\d)/).map((x) => `Complete ${x}`);
  const parts = t.split(/[.;]\s+(?=[Cc]omplete \d)/);
  return parts.length > 1 && parts.every((x) => /^complete \d+(?:\.\d+)? (?:units?|(?:additional )?courses?)\b.*\bfrom List\b/i.test(x)) ? parts.map((x) => x.replace(/^c/, 'C').replace(/\.$/, '')) : null;
}

/** kualiToTree's nodes → the compact shape engine.js reads. */
export function compact(nodes) {
  return (nodes ?? [])
    .flatMap((n) => {
      if (n.type === 'group') {
        const [k, num] = kindOf(n.lead);
        const i = compact(n.items);
        // "Complete a total of 2 lecture courses (see Additional Constraints)" with the list right after it: from
        // that list.
        i.forEach((x, j) => {
          if (!x.r && !x.g && (x.u || x.nc) && !x.info && !x.subj && !x.rg && !x.pl && !x.fa && i[j + 1]?.r === 'any') x.pl = 1;
        });
        // "Corequisite is for H-Kinesiology students only" beside a rule: the group is theirs alone.
        // (Its own sentence, not one inside a group within it: COMMST 228's is on the second of two choices.)
        const only = i.find((x) => x.only && !x.g)?.only;
        // "Honours seminar in any department", beside "Complete 1 of the following: PHIL447, PSYCH447" (the Cognitive Science Minor):
        // a choice like the others, to tick by hand, not a note on them.
        if (k === 'n') for (const x of i) if (x.info && !x.only) delete x.info;
        // "If CO255 is taken, the following courses can be used towards this requirement:": an option for who has it (wh).
        const wh = /^If ([A-Z]{2,8}) ?(\d{3}[A-Z]?) is taken, the following (?:courses )?can be (?:used towards? this requirement|taken):?$/.exec(i[0]?.t ?? '');
        return { g: k === 'n' ? 'n' : 'all', ...(k === 'n' ? { n: num } : {}), ...(only ? { only } : {}), ...(wh && k !== 'n' ? { wh: [wh[1] + wh[2]] } : {}), i };
      }
      if (n.type === 'rule') {
        const [k, num] = kindOf(n.lead);
        const c = [...new Set(n.courses.map((x) => x.code).filter(Boolean))];
        if (!c.length) return n.lead ? hints(n.lead) : null;
        // "Complete at least 2 courses from MUSIC , excluding:" and a list: the list is what's left out.
        if (/\bexclud\w*:?\s*$/i.test(n.lead ?? '')) {
          const h = hints(norm(n.lead).replace(/[\s,]*\bexclud\w*:?\s*$/i, ''));
          h.t = `${norm(n.lead).replace(/\s+,/g, ',')} ${c.map(fmtCode).join(', ')}`;
          if (h.u || h.nc) h.no = c;
          return h;
        }
        // "Earned a minimum grade of 60% in each of the following": mg, checked against grades someone enters.
        const mg = /minimum grade of (\d+(?:\.\d+)?)\s*%/i.exec(n.lead ?? '')?.[1];
        // "Completed or concurrently enrolled in": the same term counts, wherever the rule sits (cc).
        const cc = k !== 'not' && /concurrently enrolled/i.test(n.lead ?? '');
        return { r: k, ...(num != null ? { n: num } : {}), c, ...(mg ? { mg: Number(mg) } : {}), ...(cc ? { cc: 1 } : {}) };
      }
      const t = norm(n.text);
      const open = openList(t);
      if (open) return open;
      const beside = unlessTaken(t);
      if (beside) return { g: 'all', i: [{ ...lectures(hints(beside.own)), t }, beside.rule] };
      const several = amountsIn(t);
      if (several) return several.map((x) => ({ ...lectures(hints(x)), at: t }));
      return t ? lectures(hints(t)) : null;
    })
    .filter(Boolean);
}

/**
 * A line of a list that gives some of its courses by subject, and asks for none itself: "Choose any additional SDS or SOCWK courses
 * at the 200-level or above", "Choose courses from any of the following subject codes: AFM, BUS, COMM, ECON, HRM, MSE, STV",
 * "Choose any DAC course, to a maximum of 0.5 unit" → {t, ls: 1, subj, min?, max?, mx?: the most units of them that count}. What
 * draws on the list ("Complete 4.0 additional units of approved courses") takes those too. (A list given as a range is hints'.)
 */
export function openList(t) {
  const m = new RegExp(`^Choose (?:courses )?(?:from )?any (?:additional )?(?:(?:of|courses? from) the following subject codes: )?(${SUBJ}(?:(?:, (?:and/or |and |or )?| and/or | and | or )${SUBJ})*)(?: (?:studio )?courses?)?(?: at the (\\d)00-level( or (?:above|higher))?)?(?:, to a maximum of (\\d+(?:\\.\\d+)?) units?)?\\.?$`).exec(norm(t));
  if (!m) return null;
  const subj = m[1].match(/[A-Z]{2,8}/g);
  return { t, ls: 1, subj, ...(m[2] ? { min: Number(m[2]), ...(m[3] || m[2] === '4' ? {} : { max: Number(m[2]) }) } : {}), ...(m[4] ? { mx: Number(m[4]) } : {}) };
}

/** A program's sections (programs.mjs) → compact sections. */
// "All Bachelor of Mathematics students, with the exceptions of Mathematical Studies and Mathematics/Chartered
// Professional Accountancy, must complete the following List A courses.": the section and its lists don't apply
// to those majors. ex keeps the names as written; the app checks them against the majors someone picked.
const EXCEPT = /\bwith the exceptions? of (.+?),\s*(?:must|are|is|will|who)\b/i;
export const compactSections = (sections) =>
  (sections ?? [])
    .map((s) => {
      const r = compact(s.tree);
      let ex = null;
      for (const n of r) {
        const m = n.t && EXCEPT.exec(n.t);
        if (m) {
          ex = m[1];
          n.info = 1;
        }
      }
      return { h: s.heading, ...(s.units != null ? { u: s.units } : {}), ...(ex ? { ex } : {}), r, l: compactSections(s.lists) };
    })
    .filter((s) => s.r.length || s.l.length);

/**
 * A plan's total, from its Graduation Requirements.
 * "Complete a total of 4.0 units." → {u: 4}; "…a total of 8.0 units of ECON courses." → {u: 8, subj: ['ECON']};
 * "…of CLAS, GRK, or LAT courses" → three subjects; "…in PACS and approved courses", "…of GSJ courses and approved
 * courses" → pl: 1 (the courses the plan lists count too); "…of Classical Studies courses" → the subjects of that name;
 * "…in the Faculty of Arts" → fac: ['art']; "Students may use no more than 2.0 units of ENVS courses.", or "A maximum of 2.0
 * units of ENVS courses can be used towards this Minor.", right after it → cap: {ENVS: 2}.
 * "Complete an additional 2.5 units, as described below, for a total of 10.5 units in Economics courses" (a
 * specialization on top of its major) → {u: 2.5}: the plan's own size is what it adds.
 * Every total in the text with all: true (a degree's "15.0 units" and "20.0 units").
 */
const TOTAL_NAMES = { 'classical studies': ['CLAS', 'GRK', 'LAT'] };
export function totalUnits(html, { all = false } = {}) {
  const text = norm(String(html ?? '').replace(/<[^>]*>/g, ' '));
  if (all) {
    // A degree's total can also be "Complete a minimum of 20.0 units" (BMath, BCS).
    const re = /(?:total of|[Cc]omplete a minimum of)\s*(\d+(?:\.\d+)?)\s*units(?: of ((?:[A-Z]{2,8})(?:\s*(?:,|or|and)\s*[A-Z]{2,8})*) courses)?/g;
    return [...new Set([...text.matchAll(re)].filter((m) => !m[2]).map((m) => Number(m[1])))].sort((a, b) => a - b);
  }
  const more = /\b[Cc]omplete an additional (\d+(?:\.\d+)?) units?\b[^.]*?\bfor a total of \d/.exec(text);
  if (more) {
    // "Complete an additional 2.0 units of ENGL courses at the 300-level or above, for a total of 10.0 units in
    // English courses": what it adds is a rule as well.
    const sentence = `${text.slice(more.index).split(/\.(?:\s|$)/)[0]}.`;
    const h = hints(sentence.replace(/,? for a total of .*$/, ''));
    return { u: Number(more[1]), ...(h.u && h.subj ? { rule: { ...h, t: sentence } } : {}) };
  }
  const m = /total of\s*(\d+(?:\.\d+)?)\s*units\b/.exec(text);
  if (!m) return null;
  // "Theme 1: Complete a total of 6.0 units. Theme 2: Complete a total of 5.0 units. Theme 3: Complete a total of 4.5 units.": each theme's
  // courses come to its own; the plan's is the least of them.
  const themes = [...text.matchAll(/\bTheme \d+: Complete a total of (\d+(?:\.\d+)?)/g)].map((x) => Number(x[1]));
  if (themes.length > 1) return { u: Math.min(...themes) };
  const out = { u: Number(m[1]) };
  // The rest of its sentence, and the one after it.
  const tail = text.slice(m.index + m[0].length);
  const end = /[.:](?:\s|$)/.exec(tail)?.index ?? tail.length;
  const rest = tail.slice(0, end);
  const LIST = `${SUBJ}(?:\\s*(?:,\\s*(?:and\\s+|or\\s+)?|and\\s+|or\\s+)${SUBJ})*`;
  let hit;
  if ((hit = new RegExp(`^\\s+(?:of|in)\\s+(${LIST})(?:\\s+courses)?(\\s+(?:and|or)\\s+approved\\s+courses)?(?=\\s*(?:,|$))`).exec(rest)) && (/\bcourses\b/.test(hit[0]))) {
    out.subj = hit[1].split(/[^A-Z]+/).filter((x) => x.length >= 2);
    if (hit[2]) out.pl = 1;
  } else if ((hit = /^\s+(?:of|in)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)*)\s+courses\s*$/.exec(rest)) && TOTAL_NAMES[hit[1].toLowerCase()]) out.subj = TOTAL_NAMES[hit[1].toLowerCase()];
  else if ((hit = /^\s+in the Faculty of (Arts|Engineering|Environment|Health|Mathematics|Science)\s*$/.exec(rest))) out.fac = [FACULTY_WORDS[hit[1].toLowerCase()]];
  if (out.subj) {
    const next = tail.slice(end + 1);
    const cap = {};
    for (const c of next.split(/\.(?:\s|$)/)[0].matchAll(new RegExp(`\\b(?:no more than|[Aa] maximum of) (\\d+(?:\\.\\d+)?) units? of (${SUBJ}) courses`, 'g'))) if (out.subj.includes(c[2])) cap[c[2]] = Number(c[1]);
    if (Object.keys(cap).length) out.cap = cap;
  }
  return out;
}

/** Study/work sequence charts in a program's co-op section → [{label, start: 'F', terms: ['1A', '1B', 'off', 'WT', …]}]. */
/**
 * A co-op chart's study/work sequences: [{label, plans, start, terms}]. Charts are tables of terms under F/W/S
 * headers ("1A", "WT", "off"), sometimes after a Plan column (names, spanning several rows) and a Sequence or
 * S/S column ("1", "8X"). A chart that stops being specific ("†") ends there, marked cut.
 */
export function sequences(html) {
  if (!html || !/<table/i.test(html)) return [];
  const out = [];
  for (const table of findAll(parseHtml(html), (n) => n.tag === 'table')) {
    // The table as a grid, with cells that span rows repeated down.
    const grid = [];
    const spans = [];
    for (const tr of findAll(table, (n) => n.tag === 'tr')) {
      const row = [];
      let col = 0;
      const carry = () => {
        while (spans[col]?.left > 0) {
          row[col] = spans[col].text;
          spans[col].left--;
          col++;
        }
      };
      for (const c of tr.children.filter((x) => x.tag === 'td' || x.tag === 'th')) {
        carry();
        const text = norm(textOf(c));
        const rows = Number(c.attrs.rowspan) || 1;
        for (let k = 0; k < (Number(c.attrs.colspan) || 1); k++) {
          row[col] = text;
          if (rows > 1) spans[col] = { text, left: rows - 1 };
          col++;
        }
      }
      carry();
      grid.push(row);
    }
    const head = grid[0] ?? [];
    const first = head.findIndex((h) => /^[FWS]$/.test(h));
    if (first < 0 || head.length - first < 4 || !head.slice(first).every((h) => /^[FWS]$/.test(h))) continue;
    const before = head.slice(0, first);
    const planCol = before.findIndex((h) => /^plan/i.test(h));
    const labelCol = before.findIndex((h) => /^(s\/s|sequence|stream)/i.test(h));
    for (const row of grid.slice(1)) {
      const cells = row.slice(first).map((c) => (c ?? '').trim());
      const terms = [];
      for (const c of cells) {
        if (/^\d[AB]$/i.test(c)) terms.push(c.toUpperCase());
        else if (/^wt/i.test(c)) terms.push('WT');
        else if (/^off$/i.test(c)) terms.push('off');
        else break;
      }
      if (!terms.some((t) => /^\d[AB]$/.test(t))) continue;
      const plans = planCol >= 0 ? (row[planCol] ?? '').replace(/^[*#†\s]+|[*#†\s]+$/g, '') : null;
      out.push({ label: labelCol >= 0 ? row[labelCol] ?? '' : '', ...(plans ? { plans } : {}), start: head[first], terms, ...(cells[terms.length] === '†' ? { cut: 1 } : {}) });
    }
  }
  return out;
}

/** How many courses a term's rules list: all of a list, n of a choice, the number in words. */
export const termLoad = (nodes) => (nodes ?? []).reduce((t, n) => t + (n.g === 'all' ? termLoad(n.i) : n.g === 'n' ? n.n ?? 1 : n.r === 'all' ? n.c.length : n.r === 'n' ? n.n ?? 1 : n.nc ?? (n.u ? Math.round(n.u / 0.5) : 0)), 0);

/** The subjects that Course Subjects Offered, the calendar's list of subjects and their owners, gives to no faculty. */
const NO_FACULTY = ['AVIA', 'BUS', 'CFM', 'COOP', 'PD', 'SE', 'SFM', 'STV', 'UCR', 'UNIV', 'WKRPT'];
/** "Faculty of Arts" → 'art'. */
export const facultyKey = (f) => FACULTY_WORDS[String(f ?? '').replace(/^Facult(?:y|ies) of /, '').split(/ and | with /)[0].trim().toLowerCase()] ?? null;

const nameKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9/&]+/g, ' ').trim();
/** The names a chart's Plan cell lists: "Management, Mechanical, Mechatronics", "Computer Science; Data Science",
 *  "Honours Arts co-op majors of Economics, English, Fine Arts". */
const chartNames = (cell) =>
  (cell.includes(';') ? cell.split(';') : cell.split(','))
    .flatMap((x) => {
      const m = /\bmajors? (?:of|in) (.+)$/i.exec(x);
      return m ? m[1].split(/,\s*(?:and\s+)?|\s+and\s+/) : [x];
    })
    .map(nameKey)
    .filter(Boolean);
/** The names a major goes by in a chart, most specific first: its name, then "Mechanical" for Mechanical
 *  Engineering, then its field ("Computer Science" for the BBA and BCS double degree). */
function majorNames(p) {
  const base = p.n.replace(/\s*\(.*$/, '');
  const tiers = [[base], [base.replace(/ Engineering$/, '')], [p.fi, String(p.fi ?? '').replace(/ Engineering$/, '')]];
  return tiers.map((t) => [...new Set(t.filter(Boolean).map(nameKey))]);
}
// Engineering's charts list streams ("4", "8X"); the others number sequences.
const yearsLabel = (label, eng) => (eng && /^\d[A-Z]?$/.test(label) ? `Stream ${label}` : /^\d+$/.test(label) ? `Sequence ${label}` : label);

/**
 * Each co-op major's study/work sequences: its own chart, else the rows of its degree's chart that name it
 * (or that are for "all other majors"), else a row of another degree's chart that names it (double degrees).
 * → Map slug → [{label, start, terms, cut}]
 */
export function coopSequences(list) {
  const degrees = list.filter((p) => p.t === 'Degree Requirements' && p.seq?.length);
  const out = new Map();
  for (const p of list) {
    if (p.t !== 'Major') continue;
    if (p.seq?.length) {
      out.set(p.s, p.seq.map((q, i, all) => ({ label: q.label ? yearsLabel(q.label, /Engineering/.test(p.f)) : all.length > 1 ? `Sequence ${i + 1}` : 'Co-op', start: q.start, terms: q.terms, ...(q.cut ? { cut: 1 } : {}) })));
      continue;
    }
    if (p.co !== 1) continue;
    const deg = /\((Bachelor of [A-Za-z ]+?)\s*[-,)]/.exec(p.n)?.[1];
    const own = degrees.filter((d) => deg && d.n.startsWith(deg));
    const fac = String(p.f).replace(/^Facult(?:y|ies) of /, '').split(/ and | with /)[0];
    const isDefault = (q) => q.plans && /^all other|excluding/i.test(q.plans);
    const ownDeg = own.find((d) => d.n.includes(`(${fac})`)) ?? own[0];
    const named = (d) => {
      for (const names of majorNames(p)) {
        const hit = d.seq.filter((q) => q.plans && !isDefault(q) && chartNames(q.plans).some((x) => names.includes(x)));
        if (hit.length) return hit;
      }
      return [];
    };
    const sameFaculty = degrees.filter((d) => d.f === p.f && d !== ownDeg);
    // Its own degree's rows that name it; then its faculty's other charts (a double degree's row is in the BCS
    // or BMath chart); then "all other majors" (joint honours name no degree); then any chart that names it.
    let rows = ownDeg ? named(ownDeg) : [];
    for (const d of sameFaculty) if (!rows.length) rows = named(d);
    const fallback = ownDeg ?? sameFaculty.find((d) => d.seq.some(isDefault));
    if (!rows.length && fallback) rows = fallback.seq.filter(isDefault);
    for (const d of degrees) if (!rows.length) rows = named(d);
    if (!rows.length) continue;
    const eng = /Engineering/.test(p.f);
    out.set(p.s, rows.map((q, i) => ({ label: q.label ? yearsLabel(q.label, eng) : rows.length > 1 ? `Sequence ${i + 1}` : 'Co-op', start: q.start, terms: q.terms, ...(q.cut ? { cut: 1 } : {}) })));
  }
  return out;
}

// ---------------- the data file ----------------

/** What a course adds to a plan's units: the calendar's number (a rule tree writes it as text, "0.25"), nothing for one it
 *  gives no credit (an engineering seminar's "0.00"), else a usual course's half unit. */
export const creditOf = (c) => {
  if (c?.noCredit) return 0;
  const u = c?.units == null || c.units === '' ? NaN : Number(c.units);
  return Number.isFinite(u) ? u : 0.5;
};
/**
 * The courses another year's plans name that today's calendar doesn't have (SYDE 113, 0.25 unit, in the 2024–25 plans), as
 * that year had them: {code: [title, units, 0, 0, 0, [0, 0, 0], [], 1]}, data.json's rows marked gone. Without them the grid
 * takes each for a usual half unit. read(code): that year's {title, units}, or null.
 */
export function coursesNamed(list, today, read) {
  const out = {};
  const add = (codes) => {
    for (const c of codes ?? []) {
      if (today[c] || out[c]) continue;
      const was = read(c);
      if (was) out[c] = [was.title ?? '', creditOf(was), 0, 0, 0, [0, 0, 0], [], 1];
    }
  };
  const walk = (ns) => {
    for (const n of ns ?? []) {
      add(n.c);
      add(n.cs);
      walk(n.i);
    }
  };
  const section = (x) => {
    walk(x.r);
    (x.l ?? []).forEach(section);
  };
  for (const p of list) (p.req ?? []).forEach(section);
  return out;
}

/**
 * What a plan's required courses were worth in its own calendar, where that has changed since (un: {CIVE105: 0.75}): its stated
 * total ("21.30 units") was added up with those. Set on the plans that state one. then(code): the units in that year, or null;
 * now(code): today's. → how many plans
 */
export function unitsThen(list, then, now) {
  let done = 0;
  const WORK = /^(?:PD|WKRPT|COOP)\d/;
  for (const p of list) {
    if (!p.tu) continue;
    const un = {};
    const walk = (ns) => {
      for (const n of ns ?? []) {
        if (n.g) walk(n.i);
        else if (n.r === 'all') {
          for (const c of n.c) {
            const was = WORK.test(c) ? null : then(c);
            if (was != null && now(c) != null && Math.abs(was - now(c)) > 1e-9) un[c] = was;
          }
        }
      }
    };
    const section = (x) => {
      walk(x.r);
      (x.l ?? []).forEach(section);
    };
    (p.req ?? []).forEach(section);
    if (!Object.keys(un).length) continue;
    p.un = un;
    done++;
  }
  return done;
}

const SEASONS = { 9: 0, 1: 1, 5: 2 };
const nextTermOf = (t) => {
  const y = Number(String(t).slice(0, 3));
  const s = Number(String(t).slice(-1));
  return s === 9 ? `${y + 1}1` : `${y}${s + 4}`;
};
/**
 * Which of the window's terms a course ran in, as bits (the first term is bit 0), for a course that doesn't run
 * every year in each season it runs (data.ran.c; engine.js's expected() reads it: AMATH 343 in odd Falls, a new
 * course, one that stopped). null for one that does, or that didn't run at all.
 */
export function ranBits(seen, window) {
  if (!seen.size) return null;
  const regular = ['9', '1', '5'].every((s) => {
    const terms = window.filter((t) => t.endsWith(s));
    const hit = terms.filter((t) => seen.has(t)).length;
    return hit === 0 || hit === terms.length;
  });
  if (regular) return null;
  let bits = 0;
  window.forEach((t, k) => {
    if (seen.has(t)) bits |= 1 << k;
  });
  return bits;
}
const oldTitle = (r) => r?.od?.title ?? r?.ug?.latest.title ?? r?.arch?.latest.title ?? r?.ga?.latest.title ?? '';

/**
 * Everything the app needs. programs: programs.mjs's {list, byId}; combos: its byProgram; catalog: the current
 * undergraduate catalog (its courses); schedules: code → {terms}; published: {term: Set of codes} (this term
 * and next, from Open Data); curTerm: e.g. '1269'; years: [{year, label, file}] for every calendar with programs.
 */
export function pathwaysData({ programs, combos, catalog, schedules, published = {}, curTerm, retired = new Map(), years = [], faculty = new Map(), listings = new Map() }) {
  const from = String(Number(curTerm) - 40); // four academic years back
  const courses = {};
  // The terms of the window, oldest first: four years back to the last term with a published schedule.
  const lastTerm = [String(curTerm), ...Object.entries(published).filter(([, set]) => set?.size).map(([t]) => t)].sort().at(-1);
  let window = [];
  for (let t = from; t <= lastTerm && window.length < 30; t = nextTermOf(t)) window.push(t);
  const seenOf = new Map();
  for (const [code] of catalog.courses) {
    const seen = new Set();
    for (const [term, rows] of Object.entries(schedules.get(code)?.terms ?? {})) if (rows?.length && term >= from) seen.add(term);
    for (const [term, set] of Object.entries(published)) if (set.has(code)) seen.add(term);
    seenOf.set(code, seen);
  }
  // A term the record has less than half of (a gap in the archive, a schedule not fetched; WClasses has about a
  // quarter of Fall 2024) says nothing about any course: at the end of the window it's left out; inside it, a course
  // is taken to have run there if it ran the years either side (unless it skipped the years two either side: every
  // other year, the other years), or two years either side (every other year, these years). New or stopped: no.
  const count = new Map(window.map((t) => [t, 0]));
  for (const seen of seenOf.values()) for (const t of seen) if (count.has(t)) count.set(t, count.get(t) + 1);
  const typical = (t) => {
    const same = window.filter((x) => x.endsWith(t.slice(-1))).map((x) => count.get(x)).sort((a, b) => a - b);
    return same[Math.floor(same.length / 2)] ?? 0;
  };
  const thin = (t) => count.get(t) < 0.5 * typical(t);
  while (window.length && thin(window.at(-1))) window = window.slice(0, -1);
  const gaps = window.filter(thin);
  const ran = {};
  for (const [code, c] of catalog.courses) {
    const seasons = [0, 0, 0];
    const seen = new Set();
    for (const [term, rows] of Object.entries(schedules.get(code)?.terms ?? {})) if (rows?.length && term >= from) seen.add(term);
    for (const [term, set] of Object.entries(published)) if (set.has(code)) seen.add(term);
    for (const term of seen) seasons[SEASONS[term.slice(-1)]]++;
    const filled = new Set(seenOf.get(code));
    for (const t of gaps) {
      const y = Number(t.slice(0, 3));
      // true, false, or null where the record can't say (outside the window, or a gap itself).
      const at = (k) => {
        const x = `${y + k}${t.slice(-1)}`;
        return window.includes(x) && !gaps.includes(x) ? seen.has(x) : null;
      };
      if ((at(-1) && at(1) && !(at(-2) === false && at(2) === false)) || (at(-2) && at(2))) filled.add(t);
    }
    const bits = ranBits(filled, window);
    if (bits != null) ran[code] = bits;
    const pre = compact(c.prereq);
    const co = compact(c.coreq);
    const { all: anti, done, closed, only } = antireqCodes(c.antireq);
    const row = [c.title, creditOf(c), pre.length ? pre : 0, co.length ? co : 0, anti.length ? anti : 0, seasons];
    // [6] cross-listed, [7] retired, [8] done-only antirequisites, [9] closed to, [10] one group's antirequisites,
    // [11] whose consent it takes to enrol ('D' department, 'I' instructor): as far as the last one that has something.
    const more = [c.crossListed ?? [], 0, done.length ? done : 0, closed.length ? closed : 0, only.length ? only : 0, c.consent?.add || 0];
    while (more.length && (more.at(-1) === 0 || more.at(-1).length === 0)) more.pop();
    courses[code] = [...row, ...more];
  }
  // Courses programs name that aren't in this calendar: a title, so the grid can say what they were.
  const walk = (nodes) => {
    for (const n of nodes ?? []) {
      if (n.type === 'group') walk(n.items);
      else if (n.type === 'rule') for (const x of n.courses) if (x.code && !courses[x.code]) courses[x.code] = [x.title || oldTitle(retired.get(x.code)), creditOf(x), 0, 0, 0, [0, 0, 0], [], 1];
    }
  };
  const walkSection = (s) => {
    walk(s.tree);
    for (const l of s.lists ?? []) walkSection(l);
  };
  for (const p of programs.list) for (const s of p.sections) walkSection(s);
  const list = pathwaysPrograms({ programs, combos });
  // Each subject's faculty ('art', 'mat'…), from Open Data's course groups: for "any course from another
  // faculty" and averages over a faculty's courses.
  const votes = new Map();
  for (const [code, group] of faculty) {
    const f = FACULTY[group];
    const subj = /^[A-Z]+/.exec(code)?.[0];
    if (!f || !subj) continue;
    const v = votes.get(subj) ?? new Map();
    v.set(f, (v.get(f) ?? 0) + 1);
    votes.set(subj, v);
  }
  // Without Open Data there's no map: the app checks faculty averages by hand then.
  const sf = Object.fromEntries([...votes].map(([subj, v]) => [subj, [...v].sort((a, b) => b[1] - a[1])[0][0]]));
  // (A subject the calendar gives to no faculty has none here either: AVIA, CFM, SE, SFM, STV and WKRPT are "Interdisciplinary
  // Studies (Vice-President, Academic)" in its Course Subjects Offered, and BUS is Wilfrid Laurier's. Open Data has BUS and
  // WKRPT under Mathematics.)
  for (const s of NO_FACULTY) delete sf[s];
  return { cat: catalog.label, term: curTerm, year: catalog.start ?? null, years, courses, programs: list, sf, ran: { from, n: window.length, c: ran }, on: onlineTerms(listings, courses) };
}

/**
 * How a course can be taken online in each term whose listing is out: {term: {code: 1 only online, 2 online or in
 * person}}. One that isn't there runs in person, if it runs.
 */
export function onlineTerms(listings, courses) {
  const out = {};
  for (const [term, doc] of listings) {
    const at = {};
    for (const [code, x] of Object.entries(doc.courses ?? {})) {
      if (!courses[code]) continue;
      const kind = (x.s ?? []).some((s) => s[0].startsWith('LEC ')) ? 'LEC ' : (x.s?.[0]?.[0] ?? '').slice(0, 4);
      const main = (x.s ?? []).filter((s) => s[0].startsWith(kind));
      const on = main.filter((s) => deliveryOf(s[2]) === 'online').length;
      if (on) at[code] = on === main.length ? 1 : 2;
    }
    if (Object.keys(at).length) out[term] = at;
  }
  return out;
}

// ---------------- averages, breadth, and units by level ----------------

const plainText = (html) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim();
const SUBJECT_NAMES = { physics: ['PHYS'], biology: ['BIOL'], chemistry: ['CHEM'], 'earth sciences': ['EARTH'], psychology: ['PSYCH'], economics: ['ECON'], 'computer science': ['CS'], statistics: ['STAT'], 'actuarial science': ['ACTSC'] };
const CODE = /^[A-Z]{2,8}\d{3}[A-Z]?$/;
const RANGE = /^([A-Z]{2,8})(\d{3})-(\d{3})$/;
const FACULTY_WORDS = { math: 'mat', mathematics: 'mat', arts: 'art', science: 'sci', engineering: 'eng', environment: 'env', health: 'hea' };

/**
 * A program's minimum averages (its "Minimum Average(s) Required"): [{k, min, ...}], k one of
 *   overall  "A minimum cumulative overall average of 60.0%"
 *   term     "A minimum term average of 60.0%"
 *   plan     "major/minor/option/diploma/specialization average of 65.0%" (the courses that count toward it)
 *   subj     "…average of 70.0% in all AVIA, ENVS, GDS, and GEOG courses", "a Physics average" (subj: [...])
 *   fac      "…: all math courses", "in Faculty of Arts courses", "a Science average" (fac: 'mat')
 *   codes    "a combined average of 65.0% in CHEM264 and CHEM265", "…in two or more of the following courses:
 *            CS136, CS138, CS240-299…" (c: codes, rg: [[subject, from, to]], n: how many before it applies)
 *   hand     anything else, kept as written (t) to check by hand
 */
export function averages(html) {
  const text = plainText(html);
  const out = [];
  for (const m of text.matchAll(/(?:^|[.;]\s+|:\s*)([^.;]*?)\baverage of (\d+(?:\.\d+)?)%([^.]*(?:\.\d[^.]*)*)/g)) {
    const [, before, num, after] = m;
    const min = Number(num);
    const t = `${before} average of ${num}%${after}`.replace(/\s+/g, ' ').trim();
    const head = `${before.trim()} average`;
    const what = before.toLowerCase();
    const label = /\b(special major|major|minor|option|diploma|specialization|certificate)\b/.exec(what)?.[1] ?? /^\s*in the (major|minor|option|diploma|specialization|certificate) courses/i.exec(after)?.[1]?.toLowerCase() ?? null;
    // A list of courses: every piece a code or a range.
    const listed = /following courses:\s*(.+)$/i.exec(after)?.[1] ?? /^\s*in\s+(.+)$/i.exec(after)?.[1] ?? '';
    const parts = listed.split(/[,;]\s*|\s+and\s+|\s+/).map((x) => x.trim()).filter(Boolean);
    if (parts.length && parts.every((x) => CODE.test(x) || RANGE.test(x))) {
      const n = /\b(two|three|four) or more of the following/i.exec(after)?.[1];
      out.push({ k: 'codes', min, c: parts.filter((x) => CODE.test(x)), rg: parts.filter((x) => RANGE.test(x)).map((x) => RANGE.exec(x).slice(1).map((v, i) => (i ? Number(v) : v))), ...(n ? { n: { two: 2, three: 3, four: 4 }[n.toLowerCase()] } : {}), ...(label ? { label } : {}), t });
      continue;
    }
    const subj = /\bin all ([A-Z]{2,8}(?:,?\s*(?:and\s+)?[A-Z]{2,8})*) courses/.exec(after)?.[1]?.split(/[^A-Z]+/).filter(Boolean);
    const fac = /all (math|mathematics) courses/i.exec(after)?.[1] ?? /Faculty of (\w+) courses/i.exec(after)?.[1] ?? /\bcumulative (Science|Math|Mathematics|Arts|Engineering|Health|Environment) average/i.exec(head)?.[1];
    const namedRaw = /\bcumulative ([A-Z][A-Za-z]+(?: [A-Z][a-z]+)?) average/.exec(head)?.[1];
    const named = namedRaw?.toLowerCase();
    const codeNamed = namedRaw && /^[A-Z]{2,8}$/.test(namedRaw) ? [namedRaw] : null;
    if (/^if\b/i.test(before.trim()) || /\b(two or more|home department)\b/i.test(t)) out.push({ k: 'hand', min, t });
    else if (subj?.length) out.push({ k: 'subj', min, subj, ...(label ? { label } : {}), t });
    else if (fac) out.push({ k: 'fac', min, fac: FACULTY_WORDS[fac.toLowerCase()], ...(label ? { label } : {}), t });
    else if (named && SUBJECT_NAMES[named]) out.push({ k: 'subj', min, subj: SUBJECT_NAMES[named], t });
    else if (codeNamed) out.push({ k: 'subj', min, subj: codeNamed, t });
    else if (/\bterm\s*$/i.test(before)) out.push({ k: 'term', min, t });
    else if (label) out.push({ k: 'plan', min, label, t });
    else if (/\boverall\b|^\s*a minimum cumulative\s*$/i.test(before)) out.push({ k: 'overall', min, t });
    else out.push({ k: 'hand', min, t });
  }
  return out;
}

/**
 * Who a degree's communication requirement is different for, in its own words:
 *   "Mathematics/Chartered Professional Accountancy: Complete COMMST111 and AFM111." (to 2023–24: "Students in
 *   Mathematics/Chartered Professional Accountancy (CPA) must take SPCOM 111 … and AFM 111.") → nothing from the lists
 *   "Business Administration and Mathematics double degree students: Complete one course from List 1 below. Complete
 *   BUS362W before enrolling in 4A." → the first course from List 1, and none from List 2
 *   "Actuarial Science, Biostatistics, Data Science, Statistics: … Complete ENGL378/MTHEL300." → both: that's on List 2
 * Those majors' own plans name the other courses. lines: [[depth, text, heading?]]; second: List 2's courses.
 * → {none: [names], first: [names]}
 */
export function communicationFor(lines, second = []) {
  const named = ([, t]) => /^(?:Undergraduate )?Communications? (?:Skills )?Requirement$/i.test(t);
  // (Its heading, where the lines say which are: a page can list its parts first.)
  const at = Math.max(lines.findIndex((l) => l[2] && named(l)), lines.some((l) => l[2] && named(l)) ? -1 : lines.findIndex(named));
  const out = { none: [], first: [] };
  if (at < 0) return out;
  const say = (who, body) => {
    const codes = [...body.matchAll(/\b([A-Z]{2,8})\s?(\d{2,3}[A-Z]{0,2})\b/g)].map((m) => m[1] + m[2]);
    if (!codes.length || /^all\b/i.test(who)) return;
    const names = who.replace(/\s*\([A-Z]+\)/g, '').split(/ or (?:the )?/).map((x) => x.replace(/^(?:the|any) /, '').replace(/(?: academic)? plans?$/, '').replace(/^Math\//, 'Mathematics/').trim()).filter(Boolean);
    if (!/\bList 1\b/.test(body)) out.none.push(...names);
    else if (!/\bList 2\b|\btwo courses from List 1\b/i.test(body) && !codes.some((c) => second.includes(c))) out.first.push(...names);
  };
  for (let i = at + 1; i < lines.length; i++) {
    const [d, t, head] = lines[i];
    if (head || /^List 1\b/.test(t)) break;
    let m = /^Students in (.+?) must (?:take|complete) (.+)$/.exec(t);
    if (!m && (m = /^([A-Z][^:.]*?)(?: students| academic plans?)?:(?: (.+))?$/.exec(t))) {
      const under = [];
      for (let j = i + 1; j < lines.length && lines[j][0] > d; j++) under.push(lines[j][1]);
      m = [m[0], m[1], [m[2] ?? '', ...under].join(' ')];
    }
    if (m) say(m[1], m[2]);
  }
  return out;
}
/** A communication requirement's sections with who each list isn't for (communicationFor): List 1 and the whole section, or List 2
 *  alone. Lists by themselves (2019–24) or under one section (2024–25 on). */
function communicationBut(req, says) {
  const but = (x, names) => (names.length ? { ...x, ex: [...new Set([...(x.ex ? [x.ex] : []), ...names])].join(', ') } : x);
  return req.map((x) => {
    if (!/^Undergraduate Communication Requirement\b/i.test(x.h ?? '') || !(x.l ?? []).some((l) => /^List 2\b/.test(l.h ?? ''))) return x;
    return but({ ...x, l: x.l.map((l) => (/^List 2\b/.test(l.h ?? '') ? but(l, says.first) : l)) }, says.none);
  });
}

/**
 * Rules a degree states in prose rather than as course lists:
 *   "Three-Year General degrees: … a minimum of 8.0 units at the 200-level or above", "Liberal Studies major: A
 *   minimum of 12.5 units must be at the 200-level or above", "All other Arts majors: …" → one section each,
 *   for the majors it's about (only: {type, major, other}), checked over every course (ov: overlay).
 *   The BA's breadth table (Requirement | Units Required | Subject Codes) and its notes: no more than 1.0 unit
 *   from one discipline (ms), ARTS160 and PD courses don't count (no, nos), "also any course taken in another
 *   University of Waterloo faculty" (of).
 *   The communication requirement, for the faculties that name it in a sentence.
 * fac: the degree's own faculty ('art').
 */
export function degreeProse(html, fac) {
  const out = [];
  const text = plainText(html);
  // Units at a level, by kind of degree and major.
  let type = null;
  let named = [];
  for (const m of text.matchAll(/(Three-Year General|Four-Year General|Honours) degrees?:|([A-Z][A-Za-z ,'’-]*?) majors?:\s*A minimum of (\d+(?:\.\d+)?) units must be at the (\d)00-level or above|with a minimum of (\d+(?:\.\d+)?) units at the (\d)00-level or above/g)) {
    if (m[1]) {
      type = m[1];
      named = [];
      continue;
    }
    const u = Number(m[3] ?? m[5]);
    const min = Number(m[4] ?? m[6]);
    const rule = { t: `A minimum of ${u.toFixed(1)} units at the ${min}00-level or above`, u, min, any: 1, ov: 1 };
    let only = { ...(type ? { type } : {}) };
    if (m[2]) {
      const who = m[2].trim();
      if (/^all other\b/i.test(who)) only = { ...only, other: [...named] };
      else {
        only = { ...only, major: who };
        named.push(who);
      }
    }
    out.push({ h: 'Units at the 200-level or above'.replace('200', `${min}00`), only, r: [rule], l: [] });
  }
  // The communication requirement, where it's one sentence and not a list of courses:
  //   "must meet the Undergraduate Communication Requirement by successfully completing an Arts First course, either
  //   ARTS160 or ARTS160E" (2024–25: "… Arts First courses, ARTS130 and ARTS140"); "are required to complete one course
  //   to meet the Undergraduate Communication Requirement: HEALTH107" ("… COMMST193/ENGL193"); "Students working toward
  //   a Bachelor of Environmental Studies are required to complete ENVS131, with a grade of 60%".
  const says =
    /must meet the Undergraduate Communication Requirement by (?:successfully )?completing ([^.]*)/i.exec(text)?.[1] ??
    /complete one course to meet the Undergraduate Communication Requirement:?\s*((?:[A-Z]{2,8}\s?\d{3}[A-Z]?(?:\s*\/\s*|,? or )?)+)/.exec(text)?.[1] ??
    /Undergraduate Communication Requirement\s+Students working towards? an? [A-Za-z ]+? are required to complete ([^.,]*)/.exec(text)?.[1];
  const taught = [...new Set([...String(says ?? '').matchAll(/\b([A-Z]{2,8})\s?(\d{3}[A-Z]?)\b/g)].map((m) => m[1] + m[2]))];
  // ("Students are required to complete the first-year course identified below to meet the Undergraduate Communication Requirement
  // (UCR): Environment and Business: ENVS131. Environment, Resources and Sustainability: ERS101. Geography and Aviation, Geography
  // and Environmental Management, and Geomatics: EMLS129R/ENGL129R or ENGL109 …", Environment, 2024–25: one for each major.)
  if (!taught.length && /complete the first-year course identified below to meet the Undergraduate Communication Requirement/i.test(text)) {
    for (const [, t] of nestedLines(html)) {
      const m = /^([A-Z][A-Za-z, ]+?): ((?:[A-Z]{2,8}\s?\d{3}[A-Z]?)(?:(?:\s*\/\s*| or )[A-Z]{2,8}\s?\d{3}[A-Z]?)*)\.?$/.exec(t);
      if (!m) continue;
      const c = [...m[2].matchAll(/\b([A-Z]{2,8})\s?(\d{3}[A-Z]?)\b/g)].map((x) => x[1] + x[2]);
      for (const major of / and [A-Z]/.test(m[1]) && /, and /.test(m[1]) ? m[1].split(/, (?:and )?/) : [m[1]]) out.push({ h: 'Undergraduate Communication Requirement', only: { major }, r: [c.length > 1 ? { r: 'n', n: 1, c } : { r: 'all', c }], l: [] });
    }
  }
  if (taught.length) out.push({ h: 'Undergraduate Communication Requirement', r: [taught.length === 1 || (/ and /.test(says) && !/\bor\b|\//.test(says)) ? { r: 'all', c: taught } : { r: 'n', n: 1, c: taught }], l: [] });
  // Breadth: a table of requirement, units and subject codes.
  for (const table of findAll(parseHtml(String(html ?? '')), (n) => n.tag === 'table')) {
    const rows = findAll(table, (n) => n.tag === 'tr').map((tr) => tr.children.filter((x) => x.tag === 'td' || x.tag === 'th').map((x) => norm(textOf(x))));
    const head = rows[0]?.map((x) => x.toLowerCase()) ?? [];
    const iName = head.findIndex((x) => /requirement/.test(x));
    const iUnits = head.findIndex((x) => /units/.test(x));
    const iSubj = head.findIndex((x) => /subject/.test(x));
    if (iName < 0 || iUnits < 0 || iSubj < 0) continue;
    const rules = [];
    for (const row of rows.slice(1)) {
      const name = row[iName];
      const u = Number(/(\d+(?:\.\d+)?)\s*units?/i.exec(row[iUnits] ?? '')?.[1]);
      const cell = row[iSubj] ?? '';
      const subj = cell.split('.')[0].split(/,\s*/).map((x) => x.trim()).filter((x) => /^[A-Z]{2,8}$/.test(x));
      if (!name || !u || !subj.length) continue;
      const other = /any course taken in another University of Waterloo faculty/i.test(cell);
      rules.push({ t: `${name}: ${u.toFixed(1)} ${u === 1 ? 'unit' : 'units'} of ${subj.join(', ')}${other ? ', or any course from another faculty' : ''}`, u, subj, ...(other && fac ? { of: fac } : {}), name });
    }
    if (!rules.length) continue;
    // Notes under the table: "No more than 1.0 unit in the same discipline may count towards the Social Sciences
    // requirement" (2021–24: "No more than one academic course unit (two courses) in the same discipline …").
    for (const m of text.matchAll(/No more than (\d+(?:\.\d+)?|one|two) (?:academic course )?units?(?: \([^)]*\))? in the same discipline may count towards the ([A-Za-z ,]+?) requirement/gi)) {
      const r = rules.find((x) => x.name.toLowerCase() === m[2].trim().toLowerCase());
      if (r) r.ms = NUMBER_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
    }
    // What counts toward none of them: "The Arts Undergraduate Communication Requirement courses (ARTS130 and
    // ARTS140) do not fulfil any of the breadth requirements"; "Because Professional Development (PD) and Work-Term
    // Report (WKRPT) courses are not regular academic courses, they do not fulfil any of the breadth requirements."
    const none = text.split(/(?<=\.)\s+/).filter((x) => /\bdo not fulfill? any of the breadth requirements\b/i.test(x));
    const no = [...new Set(none.flatMap((x) => [...x.matchAll(/\b([A-Z]{2,8})\s?(\d{3}[A-Z]?)\b/g)].map((m) => m[1] + m[2])))];
    const nos = [...new Set(none.flatMap((x) => [...x.matchAll(/\(([A-Z]{2,8})\)(?=[^.]*\bcourses\b)/g)].map((m) => m[1])))];
    // "Language courses accepted as transfer credits (e.g., LANG) may be counted towards the Languages and Cultures requirement.":
    // LANG 1XX is what Waterloo gives for a high-school language it doesn't teach.
    for (const m of text.matchAll(/\bLanguage courses accepted as transfer credits \(e\.g\., ([A-Z]{2,8})\) may be counted towards the ([A-Za-z ,]+?) requirement\b/g)) {
      const r = rules.find((x) => x.name.toLowerCase() === m[2].trim().toLowerCase());
      if (r && !r.subj.includes(m[1])) r.subj = [...r.subj, m[1]];
    }
    for (const r of rules) {
      delete r.name;
      if (no.length) r.no = no;
      if (nos.length) r.nos = nos;
    }
    out.push({ h: 'Breadth Requirements', r: rules, l: [] });
  }
  return out;
}

// Faculty words the calendar uses for its students ("non-math students").
const FACULTY_WORD = { math: 'Mathematics', mathematics: 'Mathematics', arts: 'Arts', science: 'Science', engineering: 'Engineering', environment: 'Environment', health: 'Health' };
/**
 * Who a plan is for, beyond the invalid combinations, from what the calendar says when declaring it: lim, a faculty
 * whose students alone can take it ("only open to students enrolled in a Faculty of Mathematics academic plan",
 * "open to students enrolled in any degree program in the Faculty of Mathematics"); soft, one it's mostly for
 * ("generally not available to students outside the Faculty of Mathematics"); notf, a faculty whose students
 * can't ("only open to non-math students"); nd, only students outside a degree program (its audience); paused, a
 * notice that it takes no new students. who: the calendar's sentence.
 */
export function eligibility(p) {
  const out = {};
  const sentences = (html) => plainText(html).split(/(?<=\.)\s+/);
  for (const s of sentences(p.text?.specialNotice))
    if (/\bpaused\b|not open to new (?:entrants|students|applicants|admissions)/i.test(s)) {
      out.paused = 1;
      out.who = s;
    }
  for (const s of [...sentences(p.text?.declarationRequirements), ...sentences(p.text?.admissionRequirements)]) {
    let m;
    if ((m = /\bonly (?:open|available) to students (?:enrolled )?(?:in|within) (?:an? |the )?Faculty of (\w+)/i.exec(s) ?? /\bopen to students enrolled in any degree program in the Faculty of (\w+)/i.exec(s))) out.lim = m[1];
    else if ((m = /\bgenerally not available to students outside (?:of )?the Faculty of (\w+)/i.exec(s))) out.soft = m[1];
    else if ((m = /\bonly open to non-(\w+) students/i.exec(s)) && FACULTY_WORD[m[1].toLowerCase()]) out.notf = FACULTY_WORD[m[1].toLowerCase()];
    else continue;
    out.who ??= s;
  }
  const audience = p.audience ?? [];
  if (audience.length && audience.every((a) => /open to students enrolled in any non- or post-degree academic plan/i.test(a) && !/degree programs? or/i.test(a))) {
    out.nd = 1;
    out.who ??= audience[0];
  }
  return out;
}

/** One calendar's programs, in the shape the app reads. */
/**
 * The substitutions a plan's own text allows or rules out, for overrides in Pathways: "Students currently or
 * previously enrolled in the Business Administration and Mathematics double degree academic plan may substitute:
 * BUS121W for MTHEL131", "St. Jerome's University students may take PHIL 218J instead of PHIL 221", "STAT334 is not
 * an acceptable substitute for STAT330 or STAT333", "may replace COMMST204 by completing both COMMST100 and
 * COMMST227". From every prose field (most are under Additional Constraints), one list item or paragraph at a time,
 * a list's lead-in kept with each of its items.
 * → [{t: the calendar's sentence, a: [courses taken], b: [courses they stand for], no: 1 when it's ruled out,
 *     all: 1 when every course in a is needed}]. a or b is empty when the calendar names no course there ("the
 * statistics requirement", "an acceptable 300-/400-level AFM elective"): the sentence is still shown.
 */
export function substitutions(text) {
  const out = [];
  const seen = new Set();
  const codes = (x) => [...new Set(codesIn(String(x ?? '').replace(/([A-Z]{2,8}\s?\d{3}[A-Z]?)\s*\/\s*(?=[A-Z]{2,8}\s?\d{3})/g, '$1, ')))];
  const read = (sentence) => {
    const t = norm(sentence).replace(/\s+([.,;:])/g, '$1');
    if (!/\bsubstitut|\binstead of\b|\bin place of\b|\bmay replace\b|\bin lieu of\b/i.test(t) || !codes(t).length || seen.has(t)) return;
    seen.add(t);
    const no = /\bnot (?:an? )?acceptable\b|\bmay not\b|\bcannot\b|\bnot be (?:used|substituted)\b/i.test(t) ? { no: 1 } : {};
    const item = (a, b, more = {}) => out.push({ t: t.length > 420 ? `${t.slice(0, 417)}…` : t, a: codes(a), b: codes(b), ...no, ...more });
    let m;
    // "A is not an acceptable substitute for B", "A may be substituted for B", "may substitute[:] A for B".
    if ((m = /^(.*?)\b(?:is|are) not (?:an? )?acceptable substitutes? for\b(.*)$/i.exec(t))) return item(m[1], m[2]);
    if ((m = /^(.*?)\b(?:may|can) be substituted for\b(.*)$/i.exec(t))) return item(m[1], m[2]);
    if ((m = /\b(?:substitute|substitutions?):?\s+(?:the following:?\s*)?(.*?)\bfor\b(.*)$/i.exec(t)) && (codes(m[1]).length || (codes(m[2]).length && !/\bwith\b/i.test(m[1])))) return item(m[1], m[2]);
    // "may take A instead of B", "wishing to take A in place of B".
    if ((m = /^(.*?)\b(?:instead of|in place of|in lieu of)\b(.*)$/i.exec(t))) return item(m[1].replace(/^.*\btake\b/i, ''), m[2].replace(/\bmust\b.*$/i, ''));
    // "may replace B by completing both A and A", "B may be substituted with A", "may substitute B with A".
    if ((m = /\bmay replace\b(.*?)\b(?:by completing|with)\b(.*)$/i.exec(t))) return item(m[2], m[1], /\bboth\b/i.test(m[2]) ? { all: 1 } : {});
    if ((m = /^(.*?)\b(?:substituted|substitute\b.*?)\s+with\b(.*)$/i.exec(t))) return item(m[2], `${m[1]} ${/\bsubstitute\b(.*?)\s+with\b/i.exec(t)?.[1] ?? ''}`);
    return item('', '');
  };
  // Each list item or paragraph, with the lead-ins of the lists it's in ("…may substitute:" + "STAT371 for STAT331.").
  const own = (n) => norm(n.children.filter((c) => !['ol', 'ul'].includes(c.tag)).map(textOf).join(' '));
  const walk = (n, lead) => {
    for (const c of n.children ?? []) {
      if (!c.tag) continue;
      if (c.tag === 'li' || c.tag === 'p') {
        const mine = own(c);
        const lists = c.children.filter((x) => ['ol', 'ul'].includes(x.tag));
        if (lists.length && /:\s*$/.test(mine)) for (const l of lists) walk(l, `${lead} ${mine}`.trim());
        else {
          if (mine) read(`${lead} ${mine}`);
          for (const l of lists) walk(l, lead);
        }
      } else walk(c, lead);
    }
  };
  walk(parseHtml(String(text ?? '')), '');
  return out;
}

/**
 * Computer Science's Breadth and Depth Requirement. The 2024–25 and 2025–26 calendars keep it under Graduation
 * Requirements, as a table, and the course rules only point there ("Complete a total of 5.0 units of non-math
 * courses satisfying the Breadth and Depth Requirement listed under Graduation Requirements") → the rules the table
 * stands for, or null: a line for each breadth requirement with its units and subjects, "1 of" the two ways to meet
 * depth, and the calendar's own conditions as notes (the grid can't tell which courses have "substantial math or
 * computer science content").
 */
export const FIRST_COURSE = /(?:\bList 1\b|\bFirst Course\b)[^.]*\bdo not satisfy the humanities\b/i;
export function breadthDepth(html, list1 = []) {
  const part = /Breadth and Depth Requirement[\s\S]*$/i.exec(String(html ?? ''))?.[0];
  if (!part) return null;
  const rows = [...part.matchAll(/<tr[^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi)]
    .map((m) => ({ name: norm(plainText(m[1])), u: Number(/(\d+(?:\.\d+)?)/.exec(plainText(m[2]))?.[1]), subj: plainText(m[3]).split(/[^A-Z]+/).filter((x) => x.length >= 2) }))
    .filter((r) => r.name && r.u && r.subj.length);
  if (!rows.length) return null;
  const under = (heading) => new RegExp(`<h\\d[^>]*>\\s*${heading}\\s*</h\\d>([\\s\\S]*?)(?=<h\\d|$)`, 'i').exec(part)?.[1] ?? '';
  // (The innermost items: "Complete 1 of the following:" wraps the two ways to meet depth.)
  const items = (h) => [...h.matchAll(/<li[^>]*>((?:(?!<li\b)[\s\S])*?)<\/li>/gi)].map((m) => norm(plainText(m[1]))).filter(Boolean);
  // The depth requirement's two ways, as list items (BCS) or in one sentence (BMath).
  const sentence = (t) => t.charAt(0).toUpperCase() + t.slice(1).replace(/[;,]$/, '');
  const depthHtml = under('Depth Requirement');
  const depth = [...items(depthHtml), ...norm(plainText(depthHtml)).split(/;\s*(?=or\b)/i).map((t) => t.replace(/^or\s+/i, ''))]
    .map((t) => hints(sentence(t)))
    .filter((h) => h.dp)
    .filter((h, i, all) => all.findIndex((x) => x.dp === h.dp) === i);
  const notes = items(under('Additional Constraints'));
  // "Undergraduate Communication Requirement's List 1 courses do not satisfy the Humanities breadth requirement."
  // ("Courses from the "List 1: First Course" for the Undergraduate Communication Requirement do not satisfy the humanities breadth
  // requirement.": Data Science.)
  const noList1 = list1.length && notes.some((t) => FIRST_COURSE.test(t));
  return [
    ...rows.map((r) => ({
      t: `${r.name}: ${r.u.toFixed(1)} unit${r.u <= 1 ? '' : 's'} from ${r.subj.join(', ')}`,
      u: r.u,
      subj: r.subj,
      ...(noList1 && /^Humanities$/i.test(r.name) ? { no: list1.filter((c) => r.subj.includes(/^[A-Z]+/.exec(c)?.[0])) } : {}),
    })),
    ...(depth.length ? [{ g: 'n', n: 1, i: depth }] : []),
    ...notes.map((t) => ({ t, info: 1 })),
  ];
}
/** A program's sections with the breadth and depth lines put under the rule that points at them. */
function withBreadthDepth(sections, lines) {
  let done = false;
  const fix = (nodes) =>
    nodes.map((n) => {
      if (n.g) return { ...n, i: fix(n.i) };
      if (done || n.r || !n.t || !/\bBreadth and Depth Requirements?\b/i.test(n.t)) return n;
      done = true;
      // The rule itself becomes the total over the lines ("5.0 units of non-math courses"), or just their heading.
      const { pl: _, ...head } = n;
      return { g: 'all', bd: 1, i: [n.u ? { ...head, nm: 1, ov: 1 } : { t: n.t, info: 1 }, ...lines] };
    });
  return sections.map((s) => ({ ...s, r: fix(s.r ?? []), l: withBreadthDepth(s.l ?? [], lines) }));
}

/**
 * A prose field as its lines of plain text: list items, paragraphs and the lines that lead them, in order, once each.
 * For showing what the calendar says where the grid can't check it.
 */
export function proseItems(html, max = 480) {
  const seen = new Set();
  return String(html ?? '')
    .replace(/<(?:li|p|br|h\d|tr|div)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:li|p|h\d|tr|ul|ol|div|table)>/gi, '\n')
    .split('\n')
    .map((t) => norm(plainText(t)))
    .filter((t) => t.length > 8 && !seen.has(t) && seen.add(t))
    .map((t) => (t.length > max ? `${t.slice(0, max - 1)}…` : t));
}
/**
 * Rules a plan states only in a sentence of its Graduation Requirements, which the calendar's rule tree doesn't carry.
 * "Complete a total of 4.0 units, from the list of courses below or any PHYS course. At least 2.0 units must be at the
 * 300- or 400-level." (Applied Mathematics' Biology, Economics and Physics specializations) → that rule, to put
 * before the list it draws on.
 */
export function proseRules(html) {
  const text = norm(plainText(html));
  const m = /\bComplete a total of \d+(?:\.\d+)? units,? from the lists? of courses below or any [A-Z]{2,8} courses?\.(?:\s*At least \d+(?:\.\d+)? units? must be at the [^.]*?level(?: or (?:above|higher))?\.)?/.exec(text);
  return m ? [hints(m[0])] : [];
}
/**
 * A Mathematics plan's unit minimums, from its Graduation Requirements: "Complete a minimum of 13.0 units of math
 * courses", "Complete a minimum of 5.0 units of non-math courses" → {mu: 13, nmu: 5}.
 */
export function mathUnits(html) {
  const out = {};
  for (const m of norm(plainText(html)).matchAll(/\b(?:Complete a|A) minimum of (\d+(?:\.\d+)?) units of (non-)?math courses\b/gi)) out[m[2] ? 'nmu' : 'mu'] ??= Number(m[1]);
  return out;
}
/** A prose field's lines with how deep in its lists each one sits: [[depth, text]]. */
function nestedLines(html) {
  const out = [];
  const walk = (node, d) => {
    let buf = '';
    const flush = () => {
      const t = norm(buf);
      if (t) out.push([d, t]);
      buf = '';
    };
    for (const c of node.children ?? []) {
      if (c.text !== undefined) buf += c.text;
      else if (c.tag === 'ul' || c.tag === 'ol') {
        flush();
        walk(c, d + 1);
      } else if (c.tag === 'li' || c.tag === 'p' || c.tag === 'div' || /^h\d$/.test(c.tag ?? '')) {
        flush();
        walk(c, d);
      } else if (c.tag === 'br') flush();
      else buf += textOf(c);
    }
    flush();
  };
  walk(parseHtml(String(html ?? '')), 0);
  return out;
}
/**
 * What a plan asks for only in the breakdown of its total, which the calendar's rule tree doesn't carry:
 *   Complete a total of 21.0 units:
 *     11.5 units of required courses.
 *     3.5 units of additional KIN courses.
 *     6.0 units of elective courses.
 * → {total, required, elective, asks}. An ask is {kind: 'subject', u, rules} ("3.5 units of additional KIN courses";
 * levels under it, or in the Additional Constraints it points at, each become a rule: "2.0 units must be at the
 * 400-level"), {kind: 'approved', u, rule} ("2.5 units of approved courses") or {kind: 'science', u, rules} ("A total
 * of 12.0 units of Science courses from the following subject codes: …, including:", less the part its own lines
 * say is listed below). A rule made from a line under another carries that line as at (where the calendar view
 * puts it). null when a line gives units some other way: nothing is guessed.
 */
export function gradBreakdown(html, constraints = '') {
  const lines = nestedLines(html);
  const at = lines.findIndex(([, t]) => /^Complete (?:a|at) (?:minimum )?total of \d+(?:\.\d+)? units\s*(?:\([^)]*\))?:$/.test(t));
  if (at < 0) return null;
  const base = lines[at][0];
  let kids = [];
  for (const [d, t] of lines.slice(at + 1)) {
    if (d <= base) break;
    if (d === base + 1) kids.push({ t, sub: [] });
    else if (d === base + 2 && kids.length) kids.at(-1).sub.push(t);
  }
  const U = '(\\d+(?:\\.\\d+)?) units?';
  const LEVEL = '((?:\\d00-?,?\\s*(?:or\\s+|and\\s+)?)*\\d00)[- ]level( or above)?';
  // ("Complete a total of 12.0 units of Science courses from …, including:", 2024–25)
  const bare = (t) => t.replace(/^Complete (?:a total of (?=\d))?/, '');
  // "8.0 units of electives:" and "2.0 units from other requirements:" are their own lines' sum.
  kids = kids.flatMap((k) => (k.sub.length && new RegExp(`^${U} (?:of electives|from other requirements)\\b`).test(bare(k.t)) ? k.sub.map((t) => ({ t, sub: [] })) : [k]));
  const out = { total: Number(/(\d+(?:\.\d+)?) units/.exec(lines[at][1])[1]), required: 0, elective: 0, asks: [] };
  const order = (rules) => rules.sort((a, b) => (b.min ?? 0) - (a.min ?? 0) || (a.max ?? 9) - (b.max ?? 9));
  // A rule in plain words ("2.0 units of BIOL courses at the 400-level"), read the way the tree's own are.
  const rule = (words, over = {}) => ({ ...hints(`Complete ${words}`), t: words, ...over });
  const amount = (u) => `${u} ${Number(u) <= 1 ? 'unit' : 'units'}`;
  const extra = nestedLines(constraints).map(([, t]) => t);
  const firstLabs = extra.some((t) => /^Laboratory courses taken as part of Year One sciences will count towards?\b/.test(t));
  for (const k of kids) {
    const t = bare(k.t);
    let m;
    if (!/^\d/.test(t) && !/^A total of \d/.test(t)) continue;
    if ((m = new RegExp(`^${U} of (?:non-Science )?required\\b`).exec(t))) out.required += Number(m[1]);
    // "1.0 unit of Undergraduate Communication Requirement courses (see below).", and a paragraph on it that names them: "by
    // successfully completing Arts First courses, ARTS130 and ARTS140.", "by successfully completing ARTS 160 or 160E".
    else if ((m = new RegExp(`^${U} of Undergraduate Communication Requirement courses\\b`).exec(t))) {
      const said = /\bby successfully completing (?:Arts First courses, )?([A-Z]{2,8}) ?(\d{3}[A-Z]?) (and|or) (?:\1 ?)?(\d{3}[A-Z]?)\b/.exec(norm(plainText(html)));
      if (!said) continue;
      const c = [`${said[1]}${said[2]}`, `${said[1]}${said[4]}`];
      out.asks.push({ kind: 'required', u: Number(m[1]), rules: [said[3] === 'and' ? { r: 'all', c } : { r: 'n', n: 1, c }] });
    }
    else if ((m = new RegExp(`^${U} of elective(?:s| (?:lecture )?courses?)\\b`).exec(t))) {
      out.elective += Number(m[1]);
      // "7.5 units of elective courses:" over "0.5 unit must be PLAN at the 200-level.", "1.0 unit must be at the 100-level.", …
      // (Planning): so much at each level, when that's all of them.
      const each = k.sub.map((line) => [line, new RegExp(`^${U} must be (?:(${SUBJ}) )?(?:courses )?at the ${LEVEL}\\.?$`).exec(line)]);
      const u = Number(m[1]);
      if (each.length && each.every(([, x]) => x) && Math.abs(each.reduce((a, [, x]) => a + Number(x[1]), 0) - u) < 1e-9) {
        // (The ones in a subject first, then the highest level.)
        const made = each.map(([line, x]) => ({ t: `${amount(x[1])} of ${x[2] ? `${x[2]} courses` : 'electives'} at the ${x[3]}-level${x[4] ?? ''}`, u: Number(x[1]), ...(x[2] ? { subj: [x[2]] } : { any: 1 }), min: Number(x[3][0]), ...(x[4] || /^4/.test(x[3]) ? {} : { max: Number(/(\d)00$/.exec(x[3])[1]) }), at: line }));
        out.asks.push({ kind: 'electives', u, rules: made.sort((a, b) => Number(!b.any) - Number(!a.any) || b.min - a.min) });
      }
      // "3.5 units of elective courses; 2.0 units must be at the 300-level or above." (Climate and Environmental Change)
      const some = new RegExp(`^${U} of elective courses; ${U} must be at the (\\d)00-level or above\\.?$`).exec(t);
      if (some) out.asks.push({ kind: 'electives', u, rules: [{ t: k.t, u, any: 1, al: { u: Number(some[2]), min: Number(some[3]) } }] });
    }
    // "8.0 units of Science courses, with the following constraints:" over "2.0 units of lecture and lab courses (see below for
    // options).", "1.5 units must be at the 200-level.", … (Science and Business, 2024–25): what the levels split is in the tree,
    // "Complete a total of 6.0 units from the following subject codes: BIOL, CHEM, EARTH, PHYS."
    else if ((m = new RegExp(`^${U} of Science courses, with the following constraints:$`).exec(t))) {
      const at2 = k.sub.map((line) => [line, new RegExp(`^${U} must be at the ${LEVEL}\\.?$`).exec(line)]);
      const listed = k.sub.map((line) => new RegExp(`^${U} of lecture and lab courses\\b`).exec(line)).filter(Boolean).reduce((a, x) => a + Number(x[1]), 0);
      const levels = at2.filter(([, x]) => x).map(([line, x]) => ({ u: Number(x[1]), min: Number(x[2][0]), ...(x[3] || x[2][0] === '4' ? {} : { max: Number(x[2][0]) }), level: `at the ${x[2]}-level${x[3] ?? ''}`, at: line }));
      const u = levels.reduce((a, x) => a + x.u, 0);
      if (!levels.length || Math.abs(u + listed - Number(m[1])) > 1e-9) return null;
      out.asks.push({ kind: 'levels', u, levels: levels.sort((a, b) => b.min - a.min) });
      out.required += listed;
    }
    else if ((m = new RegExp(`^${U} (?:of|from) (?:the list of )?approved (?:elective )?courses\\b`).exec(t))) out.asks.push({ kind: 'approved', u: Number(m[1]), rule: { ...hints(`Complete ${t}`), t: k.t } });
    else if ((m = new RegExp(`^(?:A total of )?${U} of Science courses,? from the following subject codes: (${SUBJ_LIST}),? including:$`).exec(t))) {
      // Its lines: what's listed below (in the tree already), and so much at each level.
      const subj = m[2].split(/[^A-Z]+/).filter((x) => x.length >= 2);
      const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list.at(-1)}` : list[0]);
      const rules = [];
      let listed = 0;
      let split = 0;
      const odd = [];
      for (const line of k.sub) {
        let x;
        if ((x = new RegExp(`^${U} of (?:required\\b.*|lecture and lab courses listed below)`).exec(line))) listed += Number(x[1]);
        else if ((x = new RegExp(`^${U}(?: of courses)?,? any level\\b`).exec(line)) || (x = new RegExp(`^${U} (?:must be (?:lecture courses )?|of courses )?at (?:the )?${LEVEL}( \\(excluding SCI courses\\))?\\.?$`).exec(line))) {
          const mine = x[4] ? subj.filter((c) => c !== 'SCI') : subj;
          const u = Number(x[1]);
          // (Of the units at any level, the labs of its required first-year courses are some: "Laboratory courses taken as part of
          // Year One sciences will count towards 2.0 units of Science courses at any level.")
          rules.push(rule(`${amount(x[1])} of ${names(mine)} courses${x[2] ? ` at the ${x[2]}-level${x[3] ?? ''}` : ''}`, { at: line, ...(/\bmust be lecture courses\b/.test(line) ? { lec: 1 } : {}), ...(!x[2] && (firstLabs || /\binclusive of required 100-level laboratory courses\b/.test(line)) ? { lab: 1 } : {}) }));
          split += u;
        } else odd.push(line);
      }
      const u = Number(m[1]) - listed;
      if (!odd.length && Math.abs(split - u) < 1e-9) out.asks.push({ kind: 'science', u, rules: order(rules) });
      else {
        // Not so much at each level, but limits within the whole ("6.5 units must be lecture courses"): one rule.
        const lvl = k.sub.map((line) => new RegExp(`^${U} must be (?:lecture courses )?at the ${LEVEL}`).exec(line)).find(Boolean);
        // ("6.5 units must be lecture courses" of 7.5: 1.0 unit of labs at most, its first-year ones included.)
        const lectureUnits = odd.map((line) => new RegExp(`^${U} must be lecture courses\\.?$`).exec(line)).find(Boolean);
        out.asks.push({ kind: 'science', u, rules: [rule(`${amount(u.toFixed(1))} of ${names(subj)} courses${lvl ? `, with at least ${amount(lvl[1])} at the ${lvl[2]}-level${lvl[3] ?? ''}` : ''}`, { at: k.t, ...(lectureUnits ? { lab: 1, ml: Number(m[1]) - Number(lectureUnits[1]) } : {}) })] });
      }
      out.required += listed;
    } else {
      // "7.0 additional BIOL units (see Additional Constraints)", "2.0 units additional PHYS courses"
      const said = t.replace(new RegExp(`^(\\d+(?:\\.\\d+)?) additional (${SUBJ}) units\\b`), '$1 units of additional $2 courses').replace(/^(\d+(?:\.\d+)?) (units?) additional\b/, '$1 $2 of additional');
      const h = hints(`Complete ${said}`);
      if (!h.u || !(h.subj || h.fac) || h.rg) return null;
      h.t = k.t;
      const words = h.subj ? (h.subj.length > 1 ? `${h.subj.slice(0, -1).join(', ')} or ${h.subj.at(-1)}` : h.subj[0]) : null;
      // So much of it at each level: the lines under it, or the Additional Constraints it points at.
      const parts = [];
      if (words) {
        for (const line of k.sub) {
          const x = new RegExp(`^${U} (?:must be )?at the ${LEVEL}\\.?$`).exec(line);
          if (x) parts.push(rule(`${amount(x[1])} of ${words} courses at the ${x[2]}-level${x[3] ?? ''}`, { at: line }));
        }
        if (!k.sub.length && h.subj.length === 1) {
          for (const line of extra) {
            const x = new RegExp(`^${U} must be additional ${h.subj[0]} courses (at the .+)$`).exec(line);
            if (x) parts.push({ ...hints(`Complete ${x[1]} units of ${h.subj[0]} courses ${x[2]}`), t: line });
          }
        }
      }
      const sum = parts.reduce((a, r) => a + r.u, 0);
      if (parts.length && (k.sub.length ? parts.length === k.sub.length : true) && sum <= h.u + 1e-9) {
        const left = h.u - sum;
        out.asks.push({ kind: 'subject', u: h.u, rules: [...order(parts), ...(left > 1e-9 ? [{ ...h, u: left, t: `${amount(left.toFixed(1))} more of ${words} courses`, at: k.t }] : [])] });
      } else out.asks.push({ kind: 'subject', u: h.u, rules: [h] });
    }
  }
  return out;
}
/** "Complete 1.0 unit of additional AFM courses at the 300-level or above, and CFM401 if not taken to fulfil a requirement above." → its
 *  own words before that, and the course, which another of the plan's rules can have (sh) → {own, rule}, or null */
export const unlessTaken = (sentence) => {
  const m = /^(.+?),? and ([A-Z]{2,8}) ?(\d{3}[A-Z]?) if not (?:already )?taken to fulfill? a requirement above\.?$/.exec(sentence);
  return m && { own: m[1], rule: { r: 'all', c: [m[2] + m[3]], sh: 1 } };
};
/**
 * The most of something that counts toward a plan, as a sentence of its constraints or notes puts it → [{u | n: the most units or
 * courses, subj, min and max (the level), lb: labs only, lec: no labs, cs: of these courses, no: but these, free: past that, a
 * course still fills a degree's electives}], or null for a sentence with any other condition in it ("Normally, …", "For Data
 * Science majors, …"), which stays for a student to check:
 *   "Students may use no more than 1.0 unit of HIST 100-level courses.", "… no more than two HIST courses at the 100-level to fulfil
 *   History plan requirements.", "… no more than two ENGL courses at the 100-level; additional 100-level ENGL courses may count as
 *   degree electives."
 *   "A maximum of 3.0 units of SCI courses may be counted.", "A maximum of 3.0 SCI units may be counted toward this program.", "… is
 *   permitted to count towards the Science units requirement."
 *   "No more than 1.0 PHYS lab unit can count toward this minor.", "A maximum of 1.0 Science lab unit, exclusive of CHEM120L and
 *   CHEM123L, is permitted."
 *   "A maximum of two of the following courses may be used to fulfil English Minor requirements: ENGL 210E, ENGL 210F, …"
 *   "Students may complete a maximum of one course from GEOG316/PLAN351 and GEOG318/PLAN353.", "Only one of CS431 or CS451 may be
 *   taken.", "No more than one of AFM415, AFM416, AFM417 can be taken.", "For Theme 3, no more than one of CHEM262, CHEM266, or NE 222
 *   can be used.", "EARTH458 and EARTH458L must be taken together and count as one course towards the specialization requirements."
 *   "Students may use only two English courses at the 100-level to fulfil English plan requirements; …"
 *   "Science labs taken beyond 1.0 unit will not count toward unit requirements, but will be included in both cumulative averages."
 * part: it's said of one rule, where a count of labs or of lectures needs no subject ("no more than 1.25 lab units", "no more than 1.5
 * lecture units at the first-year level (i.e., courses other than the Year One BIOL and CHEM)").
 */
export function capsOf(sentence, { part = false } = {}) {
  const Q = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`;
  const num = (x) => NUMBER_WORDS[x.toLowerCase()] ?? Number(x);
  const named = (x) => [...new Set(codesIn(x.replace(/([A-Z]{2,8} ?\d{3}[A-Z]?)\/(?=[A-Z]{2,8} ?\d{3})/g, '$1, ')))];
  let t = norm(sentence).replace(/\s*\(see Notes? \d+\)/, '').replace(/[.;]$/, '');
  let m = new RegExp(`^A maximum of ${Q} of the following courses may be used to fulfil [^:]* requirements: (.+)$`, 'i').exec(t);
  if (m) return [{ n: num(m[1]), cs: named(m[2]), free: 1 }];
  const CODE = '[A-Z]{2,8} ?\\d{3}[A-Z]?';
  // (A list or a theme it's said of, and what the courses would count as.)
  const WHERE = '(?:In List \\w+, |For Theme \\d+[:,] )?';
  const TAKEN = '(?:may|can) be (?:taken|used(?: towards? this (?:Minor|Specialization|Option|Diploma))?)';
  if ((m = new RegExp(`^${WHERE}(?:Students may take )?only one of (${CODE}) (?:or|and) (${CODE})(?: ${TAKEN})?$`, 'i').exec(t))) return [{ n: 1, cs: named(`${m[1]}, ${m[2]}`) }];
  if ((m = new RegExp(`^${WHERE}no more than ${Q} of (${CODE}(?:(?:, | and | or |, and |, or )${CODE})+) ${TAKEN}$`, 'i').exec(t))) return [{ n: num(m[1]), cs: named(m[2]) }];
  if ((m = new RegExp(`^(${CODE}) and (${CODE}) must be taken together and count as one course\\b`).exec(t))) return [{ n: 1, cs: named(`${m[1]}, ${m[2]}`) }];
  if ((m = /^(?:Note: )?(Science )?(?:labs|laboratory courses) taken beyond (\d+(?:\.\d+)?) units? will not count towards? unit requirements\b/i.exec(t))) return [{ u: Number(m[2]), ...(m[1] ? { subj: SCIENCE_SUBJECTS } : {}), lb: 1 }];
  // ("A maximum of 1.5 units can be taken from the same subject code.", "A maximum of 1.5 CHEM lecture units can be from the same theme area.")
  if ((m = new RegExp(`^A maximum of ${Q} units? can be taken from the same subject(?: code)?$`, 'i').exec(t))) return [{ u: num(m[1]), each: 'subj' }];
  if ((m = new RegExp(`^A maximum of ${Q} ([A-Z]{2,8}) lecture units can be from the same theme area$`).exec(t))) return [{ u: num(m[1]), subj: [m[2]], min: 2, lec: 1, each: 'theme' }];
  t = t.replace(/ towards (?:the )?Honours [A-Z][A-Za-z ]+$/, ' towards this program').replace(/\bscience lab unit/, 'Science lab unit');
  t = t.replace(/^Students may use only (\w+) English courses at the 100-level\b/, 'Students may use no more than $1 ENGL courses at the 100-level').replace(/; additional 100-level English courses may count\b/, '; additional 100-level ENGL courses may count');
  if ((m = new RegExp(`^(?:Students may complete )?a maximum of ${Q} courses? from (${CODE}(?:(?:\\/| and | or |, )${CODE})+)$`, 'i').exec(t))) return [{ n: num(m[1]), cs: named(m[2]) }];
  t = t.replace(/; additional \d00-level [A-Z]{2,8} courses may count as degree electives$/, '').replace(/\bSCI counts may be counted\b/, 'SCI courses may be counted').replace(/^Total: \d+(?:\.\d+)? units, of which up to (\d+(?:\.\d+)?) may be (lab) units?$/, 'no more than $1 $2 units');
  // ("A maximum of 1.0 lab unit counts towards the total units.": General Science, to 2022–23.)
  t = t.replace(/^a maximum of (\S+ lab units?) counts? towards the total units$/i, 'no more than $1');
  const whole = /^no more than \S+ lab units?$/.test(t) && !/^no more/i.test(norm(sentence));
  // What the courses are left out of: the plan's requirements, its degree's electives aside, or all of it.
  const ROLE = '(?: (?:to fulfil (?:the )?(?:[A-Z][A-Za-z]+ )?plan requirements|(?:(?:may|can|is permitted to) )?count(?:s|ed)? towards? the Science units?(?: requirement)?|(?:(?:may|can) (?:be (?:counted|used)|count)|is permitted|counts?)?(?: ?towards? (?:this|the) (?:program|degree|minor|diploma))?))?';
  const YEAR = '(?: at the (?:(\\d)00|first-year)-?(?: |-)?level)';
  const FIRST = '(?: \\(i\\.e\\., courses other than the (?:required )?Year One [A-Z]+ and [A-Z]+(?: courses)?\\))?';
  m = new RegExp(`^(?:Students may use )?(?:no more than|a maximum of|at most) ${Q} (.+?)(,? exclusive of ${CODE}(?:(?: and |, )${CODE})*,)?(${ROLE})$`, 'i').exec(t);
  if (!m) return null;
  const [, q, what, but, role] = m;
  // "units of HIST 100-level courses", "SCI course units", "PHYS lab unit", "100-level courses", "Science lab unit", "lecture units at
  // the first-year level"
  const parts = new RegExp(`^(?:(units?) of )?(?:(\\d)00-level )?(?:([A-Z]{2,8}|Science)(?:-labelled)? )?(?:(\\d)00-level )?(?:(lab|laboratory|lecture) )?(?:course )?(units?|courses?)?${YEAR}?${FIRST}$`).exec(what);
  if (!parts) return null;
  const [, of, a, subj, b, kind, noun, c] = parts;
  const units = Boolean(of) || /^unit/.test(noun ?? '');
  const level = a ?? b ?? c ?? (/first-year level/.test(what) ? '1' : null);
  if (!noun || (!subj && !level && !kind) || (!units && !Number.isInteger(num(q)))) return null;
  // (So many labs, or lectures, whatever their subject: of one rule's courses, unless it's said of the plan's total.)
  if (!subj && kind && !part && !whole) return null;
  return [{
    ...(units ? { u: num(q) } : { n: num(q) }),
    ...(subj === 'Science' ? { subj: SCIENCE_SUBJECTS } : subj ? { subj: [subj] } : {}),
    ...(level ? { min: Number(level), max: Number(level) } : {}),
    ...(/^lab/.test(kind ?? '') ? { lb: 1 } : kind ? { lec: 1 } : {}),
    ...(but ? { no: named(but) } : {}),
    // (A level, or the Science units, is a limit on what the plan's requirements take.)
    ...(!part && (level || /Science units?/.test(role ?? '')) ? { free: 1 } : {}),
  }];
}
const SCIENCE_SUBJECTS = ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'];
/** The subjects two faculties offer, for "one course must be from the Faculty of Mathematics and one … Engineering". */
export const FACULTY_SUBJECTS = {
  mathematics: ['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT'],
  engineering: ['AE', 'BME', 'CHE', 'CIVE', 'ECE', 'ENVE', 'GENE', 'GEOE', 'ME', 'MSCI', 'MSE', 'MTE', 'NE', 'SE', 'SYDE'],
};
/** A section's rules, those in its groups and its lists among them; the sections that are a plan's approved courses; and whether a
 *  rule asks for some of the courses it may take, so a limit or a floor can be put on it. */
const rulesUnder = (x) => [...(x.r ?? []).flatMap(function every(n) { return n.g ? n.i.flatMap(every) : [n]; }), ...(x.l ?? []).flatMap(rulesUnder)];
const approvedIn = (secs) => (secs ?? []).flatMap((x) => (/\bapproved\b/i.test(x.h ?? '') ? [x] : approvedIn(x.l)));
const choosesSome = (n) => !n.info && !n.ov && (n.r === 'n' || (!n.r && !n.g && Boolean(n.u || n.nc)));
/** The line a nested line is under. */
const lineOver = (lines, i) => {
  for (let j = i - 1; j >= 0; j--) if (lines[j][0] < lines[i][0]) return lines[j][1];
  return '';
};
/** What some of a plan's rules name, at a level: its courses, and the subjects of its rules in words. */
function namedBy(rules, min = 0, max = null) {
  const level = (c) => Number(/\d/.exec(c)?.[0]);
  const cs = [...new Set(rules.flatMap((n) => (n.r && n.r !== 'not' && n.r !== 'max' ? n.c : n.cs ?? [])))].filter((c) => level(c) >= min && level(c) <= (max ?? 9));
  const subj = [...new Set(rules.flatMap((n) => (!n.r && !n.info && !n.ov && (n.u || n.nc || n.ls) ? n.subj ?? [] : [])))];
  return { subj, cs: cs.filter((c) => !subj.includes(/^[A-Z]+/.exec(c)[0])) };
}
/** The caps on a plan's electives: "For the 5.5 units of elective courses, students may use a maximum of 1.5 units of laboratory
 *  courses and a maximum of 3.0 units of SCI courses.", "Complete 8.0 units of elective courses, a maximum of 1.0 LAB unit may be
 *  counted.", "A maximum of 1.5 SCI units may be counted as electives.", "The elective courses must be 0.5-unit lecture or laboratory
 *  courses." (none of the smaller labs: sm) → [cap], or null. */
export function electiveCaps(sentence) {
  const t = norm(sentence).replace(/\bLAB units?\b/, 'lab unit').replace(/\.$/, '');
  if (/^The elective courses must be 0\.5-unit lecture or laboratory courses$|^(?:Complete )?\d+(?:\.\d+)? units? of elective courses \(must be 0\.5[ -]unit lecture or laboratory courses\)$/.test(t)) return [{ u: 0, sm: 1 }];
  const m = /^For the \d+(?:\.\d+)? units? of elective courses, students may use (.+)$/.exec(t) ?? /^Complete \d+(?:\.\d+)? units? of elective courses, (a maximum of .+)$/.exec(t) ?? /^(A maximum of \d+(?:\.\d+)? [A-Z]{2,8} units? may be counted) as electives$/.exec(t);
  if (!m) return null;
  const caps = m[1].split(/ and (?=a maximum of )/).map((x) => capsOf(x, { part: true })?.[0]);
  return caps.every(Boolean) ? caps : null;
}
/** What makes one of a major's specializations part of it: "Students must complete one of the two available specializations.", "In
 *  addition to the above, students must complete the requirements for one of the specializations below." */
export const NEEDS_SPECIALIZATION = /\bstudents must complete (?:one of (?:the )?(?:\w+ available |three science )|the requirements for one of the )specializations\b/i;
/** "100-level BIOL courses (taken, but not required towards the Year One lecture unit requirement, | units not required towards Year One
 *  Science lecture units) count as 200-level courses (if they are not used to satisfy Year One sequences)." → the subject: a rule from
 *  the 200-level up counts them too (up), past the ones its first-year choices take. */
export const levelUp = (sentence) => /^100-level ([A-Z]{2,8}) (?:courses|units)\b(?=.*\bYear One\b).*\bcount as 200-level (?:courses|units)\b/.exec(norm(sentence))?.[1] ?? null;
/** That said of a plan's rules, in place. → whether any takes it */
export function countUp(req, subject) {
  const mine = req.flatMap(rulesUnder).filter((n) => !n.r && !n.info && (n.u || n.nc) && n.min === 2 && !n.max && (n.any || n.subj?.includes(subject)));
  for (const n of mine) n.up = [subject];
  return mine.length > 0;
}
/** "If CHEM494A is taken, CHEM494B must also be taken.", "If AFM326 is taken, it must be paired with AFM426.", "If BIOL235 is taken,
 *  BIOL335L must also be taken in a subsequent term.": the second, for who has the first (wh), whichever rule counts it. → rule, or null */
export function pairOf(sentence) {
  const C = '([A-Z]{2,8} ?\\d{3}[A-Z]?)';
  const m = new RegExp(`^If ${C} is taken, (?:it must be paired with ${C}|${C} must also be taken(?: in a subsequent term)?)\\.?$`).exec(norm(sentence));
  return m ? { r: 'n', n: 1, c: [(m[2] ?? m[3]).replace(' ', '')], ov: 1, wh: [m[1].replace(' ', '')] } : null;
}
/**
 * What a plan's constraints limit of one of its rules, put on that rule (ms: the most units of one subject; cp: capsOf's) → the
 * lines read:
 *   "For the 5.25 units of Science courses requirement:" over "Students may use no more than 2.0 units of SCI courses.", "… no more than
 *   1.25 units of laboratory courses." and "Students must take a minimum of 2.0 units at the 300-level or above, exclusive of SCI courses."
 *   "For the Required Courses list, a maximum of 1.5 units can be from PSYCH."
 *   "For the approved courses requirement, a maximum of 1.5 units can be from the same subject.", "To complete the approved courses
 *   requirement of 2.0 units from List 2 (or additional courses from List 1), no more than two courses can be taken from the same
 *   subject code.", "In the "complete at least 4 of" list, a maximum of 1.0 unit can be taken from the same subject code."
 *   "For the approved courses requirement:" over "A maximum of 0.5 unit can be taken from the same grouping."
 *   "Only one of PHYS267 or STAT202 may be used to fulfil the PHYS electives requirement."
 *   "Up to 1.0 unit of courses from the list of Approved Courses can be used towards the ITALST unit requirement."
 */
export function partLimits(lines, req) {
  const read = [];
  const num = (x) => NUMBER_WORDS[String(x).toLowerCase()] ?? Number(x);
  const all = req.flatMap(rulesUnder);
  const counts = choosesSome;
  const approved = approvedIn(req).flatMap(rulesUnder);
  const cap = (rules, caps) => {
    for (const n of rules) n.cp = [...(n.cp ?? []), ...caps.map((x) => ({ ...x }))];
    return rules.length > 0;
  };
  lines.forEach(([, line], i) => {
    const t = line.replace(/\.$/, '');
    const parent = lineOver(lines, i);
    let m;
    let did = false;
    if ((m = /^For the (\d+(?:\.\d+)?) units of .+ requirement:$/.exec(parent))) {
      const rule = all.filter((n) => counts(n) && !n.r && n.u === Number(m[1]));
      const level = /^Students must take a minimum of (\d+(?:\.\d+)?) units? at the (\d)00-level or above(?:, exclusive of ([A-Z]{2,8}) courses)?$/.exec(t);
      const caps = capsOf(t, { part: true });
      if (rule.length === 1 && caps) did = cap(rule, caps);
      else if (rule.length === 1 && level && !rule[0].al) did = Boolean((rule[0].al = { u: Number(level[1]), min: Number(level[2]), ...(level[3] ? { nos: [level[3]] } : {}) }));
    } else if (/^For the approved courses requirement:$/.test(parent) && (m = /^A maximum of (\d+(?:\.\d+)?) units? can be taken from the same grouping$/.exec(t))) {
      const gr = approved.filter((n) => n.r === 'any' || n.r === 'list').map((n) => n.c);
      const rule = approved.filter((n) => counts(n) && n.pl);
      if (gr.length > 1 && rule.length === 1) did = cap(rule, [{ u: Number(m[1]), gr }]);
    } else if ((m = /^For the (.+?) list, a maximum of (\d+(?:\.\d+)?) units? can be from ([A-Z]{2,8})$/.exec(t))) {
      const rule = req.filter((x) => x.h === m[1]).flatMap(rulesUnder).filter((n) => counts(n) && (n.c ?? []).some((c) => c.startsWith(m[3])));
      if (rule.length === 1) did = cap(rule, [{ u: Number(m[2]), subj: [m[3]] }]);
    } else if ((m = /^(?:For|To complete) the approved courses requirement(?: of (\d+(?:\.\d+)?) units\b.*)?, (?:a maximum|no more than)(?: of)? (\S+) (units?|courses) can be (?:taken )?from the (?:same|subject) subject(?: code)?$/.exec(t))) {
      const rule = approved.filter((n) => counts(n) && n.pl && (!m[1] || n.u === Number(m[1])));
      if (rule.length === 1 && !rule[0].ms) did = Boolean((rule[0].ms = /^unit/.test(m[3]) ? Number(m[2]) : num(m[2]) / 2));
    } else if ((m = /^In the "complete at least (\d+) of" list, a maximum of (\d+(?:\.\d+)?) units? can be taken from the same subject code$/i.exec(t.replace(/[“”]/g, '"')))) {
      const rule = all.filter((n) => n.r === 'n' && n.n === Number(m[1]));
      if (rule.length === 1 && !rule[0].ms) did = Boolean((rule[0].ms = Number(m[2])));
    } else if ((m = /^Only (one of .+?) (?:can|may) be used (?:to (?:fulfil|satisfy)|towards?) the .+ requirement\b.*$/.exec(t))) {
      const pairs = m[1].split(/ and (?=one of )/).map((x) => codesIn(x));
      const choosing = all.filter((n) => counts(n) && (n.r === 'n' || n.pl || n.cs || n.subj));
      const drawn = (n) => new Set([...(n.c ?? []), ...(n.cs ?? [])]);
      const rules = choosing.filter((n) => pairs.every((p) => p.every((c) => drawn(n).has(c) || n.pl || n.subj?.includes(/^[A-Z]+/.exec(c)[0]))));
      if (pairs.every((p) => p.length === 2)) did = cap(rules, pairs.map((cs) => ({ n: 1, cs })));
    } else if ((m = /^Up to (\d+(?:\.\d+)?) units? of courses from the list of Approved Courses can be used towards the ([A-Z]{2,8}) units? requirement$/.exec(t))) {
      const cs = [...new Set(approved.flatMap((n) => (n.r === 'any' || n.r === 'list' ? n.c : [])))];
      const rule = all.filter((n) => counts(n) && !n.r && n.subj?.length === 1 && n.subj[0] === m[2]);
      if (cs.length && rule.length === 1) {
        rule[0].cs = [...new Set([...(rule[0].cs ?? []), ...cs])];
        did = cap(rule, [{ u: Number(m[1]), cs }]);
      }
    }
    if (did) read.push(line);
  });
  return read;
}

/**
 * What a plan's constraints ask of some of the courses one of its rules takes, put on that rule (fl: at least so much of it; ds: in so
 * many subjects, as: a course that's one of another subject there; dm: in so many theme areas), or asked of the courses several of
 * them name (rules that only check, ov) → {read: the lines, rules}:
 *   "For the 4.0 additional units of approved courses:" over "1.5 units must be SDS courses."; "Of the 2.5 units of approved courses, at
 *   least 1.0 unit must be in CHEM courses."; "For the approved courses: Students must complete 1.0 unit of CHEM courses." and, on the
 *   next line, "Students must complete 2.0 units at the 400-level."; "Approved courses: 2.0 units must be courses at the 400-level,
 *   excluding CHEM 494A and CHEM 494B."; "Students must complete one approved course at the 300-level or above."
 *   'For the "Complete 4 of" requirement, one course must be from the Faculty of Mathematics and one course must be from the Faculty of
 *   Engineering.', "For List 1, at least one course must be at the 400-level.", "In List 1, the two courses must be in different subject
 *   codes.", "Students must take courses offered by at least three different disciplines (subject codes)."
 *   "The courses counted towards the 3.0 CHEM lecture units requirement must span a minimum of three theme areas. …"
 *   "At least three courses must be MSE-labelled courses.", "… students must take a minimum of four courses in each of COMMST, DAC, and
 *   THPERF.", "At least 1.0 units of the selected courses in the above list must be at the 400-level.": of all the plan names
 *   "… students must choose to take ACTSC372 or ECON371, as well as STAT331 or ECON 421."
 *   "All four language courses must be in one language that is not the student's first language, or two in each of two languages …"
 */
export function partFloors(lines, req) {
  const read = [];
  const rules = [];
  const Q = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`;
  const num = (x) => NUMBER_WORDS[x.toLowerCase()] ?? Number(x);
  const all = req.flatMap(rulesUnder);
  const size = (q, noun) => (/^unit/i.test(noun ?? '') ? { u: num(q) } : { n: num(q) });
  // A sentence's conditions, a clause each ("At least 1.5 units must be in BIOL courses and 1.0 unit must be in CHEM courses") →
  // [{say: the clause, x: {u | n, subj, min, max, no}}], or null for any other.
  const clauses = (sentence) => {
    let m = new RegExp(`\\bstudents must take (a minimum of ${Q} courses) in each of ((?:[A-Z]{2,8}, )+and [A-Z]{2,8})$`, 'i').exec(sentence);
    if (m) return m[3].match(/\b[A-Z]{2,8}\b/g).map((s) => ({ say: `${m[1]} in ${s}`, x: { n: num(m[2]), subj: [s] } }));
    const out = sentence.split(new RegExp(` and (?=(?:at least |a minimum of )?${Q} (?:units?|courses?)\\b)`, 'i')).filter((x, i) => i % 2 === 0);
    const each = out.map((say) => {
      const x = say.replace(/^students must (?:complete|take|select) /i, '').replace(/^(?:at least|a minimum of) /i, '').replace(/ of the selected courses in the above list\b/, '').replace(/^(\w+) approved course\b/, '$1 course');
      if ((m = new RegExp(`^${Q}(?: (units?|courses?))?(?: must be)?(?: in| of)? ([A-Z]{2,8})(?:-labelled)? courses$`, 'i').exec(x)) && m[3] === m[3].toUpperCase()) return { say, x: { ...size(m[1], m[2]), subj: [m[3]] } };
      if ((m = new RegExp(`^${Q} courses? must be from the Faculty of (Mathematics|Engineering)$`, 'i').exec(x))) return { say, x: { n: num(m[1]), subj: FACULTY_SUBJECTS[m[2].toLowerCase()] } };
      m = new RegExp(`^${Q} (units?|courses?)(?: must be)?(?: courses)? at the ([1-4])00-level( or (?:above|higher))?(?:, excluding (.+))?$`, 'i').exec(x);
      if (!m) return null;
      const min = Number(m[3]);
      const no = m[5] ? [...new Set(codesIn(m[5]))] : [];
      return { say, x: { ...size(m[1], m[2]), min, ...(m[4] || min === 4 ? {} : { max: min }), ...(no.length ? { no } : {}) } };
    });
    return each.every(Boolean) ? each : null;
  };
  // The rules a lead names ("For the approved courses"): null for the whole plan's, undefined for what it isn't clear about.
  const aimed = (lead) => {
    if (!lead) return null;
    let m;
    if (/\bapproved courses\b/i.test(lead)) {
      const there = approvedIn(req).flatMap(rulesUnder).filter(choosesSome);
      const to = there.length ? there : all.filter((n) => choosesSome(n) && !n.r && /\bapproved courses\b/i.test(n.t ?? ''));
      return to.length ? to : undefined;
    }
    if ((m = /^(?:For|In) (List \w+)$/.exec(lead))) {
      const find = (secs) => secs.flatMap((s) => (s.h === m[1] ? [s] : find(s.l ?? [])));
      const [one, more] = find(req);
      return one && !more && one.r.length === 1 ? [one.r[0]] : undefined;
    }
    if ((m = /^For the "Complete (\d+) of" requirement$/.exec(lead))) {
      const to = all.filter((n) => n.r === 'n' && n.n === Number(m[1]));
      return to.length === 1 ? to : undefined;
    }
    return undefined;
  };
  // (What the courses a few rules name, at least so many of them, are to be.)
  const check = (from, { say, x }, sentence, several) => {
    const { subj, cs } = namedBy(from, x.min, x.max);
    const fits = (s) => !x.subj || x.subj.includes(s);
    const mine = { subj: subj.filter(fits), cs: cs.filter((c) => fits(/^[A-Z]+/.exec(c)[0]) && !x.no?.includes(c)) };
    if (!mine.subj.length && !mine.cs.length) return false;
    rules.push({ t: several ? say[0].toUpperCase() + say.slice(1) : sentence, ...(x.u != null ? { u: x.u } : { nc: x.n }), ...mine, ...(x.min ? { min: x.min } : {}), ...(x.max ? { max: x.max } : {}), ...(x.no ? { no: x.no } : {}), ov: 1, ...(several ? { at: sentence } : {}) });
    return true;
  };
  let carried = '';
  lines.forEach(([, line], i) => {
    const parent = lineOver(lines, i).replace(/:$/, '');
    let t = line.replace(/\.$/, '').replace(/\. Exceptions to this rule may be granted by .*$/, '');
    const own = /^(Approved courses|For the approved courses|(?:For|Of) the (?:additional )?\d+(?:\.\d+)? (?:additional )?units of approved courses|(?:For|In) List \w+|For the "Complete \d+ of" requirement)[:,] (?=\S)(.+)$/.exec(t);
    if (own) t = own[2];
    const lead = own?.[1] ?? (parent || (/^Students must complete\b/.test(t) ? carried : ''));
    carried = own && /^Students must complete\b/.test(t) ? own[1] : '';
    const sentence = !own && lead ? `${lead}: ${line}` : line;
    let m;
    let did = false;
    if ((m = new RegExp(`^The courses counted towards the (\\d+\\.\\d+) ([A-Z]{2,8}) lecture units requirement must span a minimum of ${Q} theme areas\\b`).exec(t))) {
      const to = all.filter((n) => choosesSome(n) && n.u === Number(m[1]) && n.subj?.length === 1 && n.subj[0] === m[2] && n.lec);
      if (to.length !== 1) return;
      to[0].dm = num(m[3]);
      const areas = lines.slice(i + 1).map(([, x]) => x).filter((x) => /^X\dX /.test(x));
      rules.push({ t: [line, areas.join('; ')].filter(Boolean).join(' '), info: 1 });
      read.push(line, ...areas);
      return;
    }
    if ((m = new RegExp(`^(?:Students must take courses offered by at least ${Q} different disciplines \\(subject codes\\)|the ${Q} courses must be in different subject codes)$`, 'i').exec(t))) {
      const to = aimed(lead);
      if (to?.length === 1 && !to[0].ds) did = Boolean((to[0].ds = num(m[1] ?? m[2])));
    } else if ((m = /^(?:In List \w+, )?([A-Z]{2,8} ?\d{3}) counts as an? ([A-Z]{2,8}) course for the purpose of the ["“]at least two different subject codes["”] requirement$/.exec(line.replace(/\.$/, '')))) {
      for (const n of all) if (n.ds) did = Boolean((n.as = { ...(n.as ?? {}), [m[1].replace(' ', '')]: m[2] }));
    } else if (/^All four language courses must be in one language that is not the student's first language, or two in each of two languages\b/.test(t.replace(/’/g, "'"))) {
      // (Two in one language, twice: four in one are that too.)
      const to = approvedIn(req).flatMap(rulesUnder);
      const lists = to.filter((n) => n.r === 'any' || n.r === 'list').map((n) => n.c);
      const where = req.map((s) => [s, allOf([s]).find((ns) => ns.some((n) => !n.r && n.pl && n.u === 2 && /\blanguage courses from the Approved Courses List\b/.test(n.t ?? '')))]).find((x) => x[1])?.[1];
      const k = where?.findIndex((n) => n.pl && n.u === 2);
      if (!where || lists.length < 2) return;
      const half = { t: 'Complete 2 courses in one language', nc: 2, pl: 1, one: 1, gr: lists, at: where[k].t };
      where.splice(k, 1, half, { ...half, t: 'Complete 2 courses in one language, the same one or another' });
      did = true;
    } else if ((m = /^At? least one course from the approved course list must be an? ([A-Z]{2,8}) (\d)00-level\b/.exec(t))) {
      // (Its topic, "with a synthetic organic chemistry topic", is for an advisor.)
      const to = aimed('approved courses');
      if (to?.length === 1) did = Boolean((to[0].fl = [...(to[0].fl ?? []), { n: 1, subj: [m[1]], min: Number(m[2]) }]));
    } else if ((m = /\bstudents must choose to take ([A-Z]{2,8} ?\d{3} or [A-Z]{2,8} ?\d{3}), as well as ([A-Z]{2,8} ?\d{3} or [A-Z]{2,8} ?\d{3})\./.exec(line))) {
      rules.push({ t: sentence, info: 1 }, ...[m[1], m[2]].map((x) => ({ r: 'n', n: 1, c: [...new Set(codesIn(x))], ov: 1 })));
      read.push(line);
      return;
    } else {
      const each = clauses(t);
      if (!each) return;
      const to = aimed(lead || (/\bapproved course\b/.test(t) ? 'approved courses' : ''));
      if (to === undefined) return;
      if (to?.length === 1 && !to[0].g) {
        // (Its level's already there: "… at the 400-level", of a rule that says so itself.)
        to[0].fl = [...(to[0].fl ?? []), ...each.map(({ x }) => x)];
        did = true;
      } else {
        const from = to ? [...to, ...(/\bapproved\b/i.test(lead) ? approvedIn(req).flatMap(rulesUnder) : [])] : all;
        if (each.filter((x) => check(from, x, sentence, each.length > 1)).length) read.push(line);
        return;
      }
    }
    if (!did) return;
    rules.push({ t: sentence, info: 1 });
    read.push(line);
  });
  return { read, rules };
}
/** "The following courses must be taken in pairs, but not more than one of the following pairs can be taken:" over "AFM328 and AFM329.",
 *  "AFM328 and AFM428." …: each with one it's paired with, and two of them at most → {read, rules} */
export function coursePairs(lines) {
  const at = lines.findIndex(([, t]) => /^The following courses must be taken in pairs, but not more than one of the following pairs can be taken:$/.test(t));
  const under = at < 0 ? [] : lines.slice(at + 1).slice(0, Math.max(0, lines.slice(at + 1).findIndex(([d]) => d <= lines[at][0])) || undefined);
  const pairs = under.map(([, t]) => /^([A-Z]{2,8} ?\d{3}[A-Z]?) and ([A-Z]{2,8} ?\d{3}[A-Z]?)\.?$/.exec(t)?.slice(1).map((c) => c.replace(' ', '')));
  if (!pairs.length || !pairs.every(Boolean)) return { read: [], rules: [] };
  const codes = [...new Set(pairs.flat())];
  const with1 = (c) => pairs.filter((p) => p.includes(c)).map((p) => p.find((x) => x !== c));
  return {
    read: [lines[at][1], ...under.map(([, t]) => t)],
    rules: [{ t: `${lines[at][1]} ${under.map(([, t]) => t.replace(/\.$/, '')).join('; ')}.`, info: 1, cp: [{ n: 2, cs: codes }] }, ...codes.map((c) => ({ r: 'n', n: 1, c: with1(c), ov: 1, wh: [c] }))],
  };
}

/**
 * So many units or courses at a level, which a plan states over the courses its other rules count (ov), from the lines of its
 * Graduation Requirements or Additional Constraints:
 *   "At least 13.5 units must be at the 200-level or above." (Knowledge Integration): of all its courses; of the ones it lists, for
 *   a minor, a diploma or a specialization ("1.0 unit must be at the 400-level.")
 *   "A minimum of 2.0 units of HIST courses must be at the 300-level.", "At least 1.5 PHYS lecture units must be at the 300-level or
 *   above.", "4.0 units of Science lecture courses must be taken at the 200-level or above.": of a subject's
 *   "A minimum of 3.0 units must be at the 300-level or above, of which a minimum of 2.0 units must be courses offered by the
 *   Faculty of Arts." (Liberal Studies): both
 *   "A minimum of two courses from the approved courses lists must be at the 300-level or above.", and "1.0 unit must be at the
 *   400-level." under "For the approved courses:": of its approved courses
 * A sentence with any other word in it ("including the 2.0 units of BIOL courses listed above", "excluding CHEM494A") isn't read: it
 * stays among the constraints a student checks by hand. lines: [[depth, text]]; req: the plan's sections so far; plan: {t, tu}.
 * → rules, each with the line it's from (said)
 */
export function levelMinimums(lines, req, plan = {}) {
  const Q = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`;
  const num = (x) => NUMBER_WORDS[x.toLowerCase()] ?? Number(x);
  const KNOWN = /\b(?:units?|courses?|of|the|must|be|taken|in|from|at|a|lecture|elective|chosen|selected|approved|lists?|above|and|or|science|Faculty|Arts|by|offered)\b|[.,()]/gi;
  const all = (req ?? []).flatMap(rulesUnder);
  const subjectOf = (c) => /^[A-Z]+/.exec(c)[0];
  const required = [...new Set((req ?? []).flatMap((x) => x.r ?? []).flatMap(function of(n) { return n.g === 'all' ? n.i.flatMap(of) : n.r === 'all' ? n.c : []; }))];
  const out = [];
  lines.forEach(([d, line], i) => {
    const parent = lineOver(lines, i);
    const ofApproved = /^(?:For|Of) the (?:(?:additional )?\d+(?:\.\d+)? (?:additional )?units of )?approved courses(?: requirement)?:$/.test(parent);
    if (parent && !ofApproved && !/^Complete a (?:total|minimum) of\b|^Unit Requirements$|^Complete all the required courses listed below\.?$/.test(parent)) return;
    let t = line.replace(/^At lest\b/, 'At least').replace(/\bthe the\b/, 'the').replace(/\.$/, '').replace(/^Students must take (a minimum of|at least) (\S+ units?) (of .+? courses) (?=at the \d00-level)/i, '$1 $2 $3 must be ');
    // ("A minimum of 19.0 units must be lecture courses.": Honours Science's 21.0.)
    const lectures = plan.t === 'Major' && !ofApproved ? /^a minimum of (\d+(?:\.\d+)?) units must be lecture courses$/i.exec(t) : null;
    if (lectures) {
      out.push({ t: line, u: Number(lectures[1]), any: 1, lec: 1, ov: 1, said: line });
      return;
    }
    // ("A minimum of 1.5 units of CFM courses.": Computing and Financial Management's, beside its units of math courses.)
    const ofSubject = plan.t === 'Major' && !ofApproved ? /^(?:Complete )?(?:a|A) minimum of (\d+(?:\.\d+)?) units of ([A-Z]{2,8}) courses$/.exec(t) : null;
    if (ofSubject) {
      out.push({ t: line, u: Number(ofSubject[1]), subj: [ofSubject[2]], ov: 1, said: line });
      return;
    }
    // The part of it that a faculty or a subject offers.
    let more = null;
    const also = new RegExp(`^(.+?\\blevel(?: or (?:above|higher))?), of which a minimum of ${Q} units must be courses offered by the Faculty of (\\w+)$`, 'i').exec(t);
    if (also) [t, more] = [also[1], { u: num(also[2]), fac: FACULTY_WORDS[also[3].toLowerCase()] }];
    const m = new RegExp(`^(?:a minimum of |at least )?${Q} (.*?)\\bat (?:the )?([1-4])00-(?: or ([1-4])00-)?level( or (?:above|higher))?$`, 'i').exec(t) ?? (/^(?:a minimum of |at least )/i.test(t) ? null : new RegExp(`^${Q} (units? must be )()([1-4])00-level( or (?:above|higher))$`, 'i').exec(t));
    if (!m || !/\bmust be\b/.test(m[2])) return;
    const mid = m[2];
    const codes = [...new Set(mid.match(/\b[A-Z]{2,8}\b/g) ?? [])];
    if (mid.replace(KNOWN, ' ').replace(/\b[A-Z]{2,8}\b/g, ' ').trim()) return;
    const q = num(m[1]);
    const min = Number(m[3]);
    const max = m[5] || min === 4 ? null : Number(m[4] ?? m[3]);
    const size = /\bunits?\b/i.test(mid) ? { u: q } : { nc: q };
    if (!q || (size.nc && !Number.isInteger(q))) return;
    const level = { min, ...(max ? { max } : {}) };
    let text = ofApproved ? `${parent} ${line}` : line;
    const fac = /\bFaculty of Arts\b/i.test(mid) ? 'art' : null;
    const lec = /\blecture\b/i.test(mid) ? { lec: 1 } : {};
    // "1.0 unit must be at the 300-level or above. 1.0 unit must be at the 400-level. The remaining 0.5 unit can be at any level.":
    // parts of one whole, so the ones at a higher level are over and above these.
    const sibs = lines.filter(([x], j) => x === d && lines.slice(Math.min(i, j), Math.max(i, j)).every(([y]) => y >= d)).map(([, x]) => x);
    if (size.u && sibs.some((x) => /^The remaining\b/.test(x))) for (const x of sibs) { const up = /^(\d+(?:\.\d+)?) units? must be at the (\d)00-level/.exec(x); if (up && Number(up[2]) > min) size.u += Number(up[1]); }
    if (size.u > q) text = `${ofApproved ? `${parent} ` : ''}${size.u.toFixed(1)} units at the ${min}00-level${m[5] ?? ''}, higher levels' included`;
    let scope;
    if (fac) scope = { fa: 1, fac: [fac] };
    else if (/\bscience\b/i.test(mid)) scope = { subj: ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'] };
    else if (codes.length) scope = { subj: codes, ...(/\b(?:elective|chosen)\b/i.test(mid) && required.length ? { no: required.filter((c) => codes.includes(subjectOf(c))) } : {}) };
    else if (ofApproved || /\bapproved\b/i.test(mid)) scope = namedBy(approvedIn(req).flatMap(rulesUnder), min, max);
    // ("A minimum of 2.5 elective units must be 400-level", of Biomedical Sciences' 22.0, to 2023–24: besides what's required.)
    else if (plan.older && plan.t === 'Major' && /^elective units? must be $/.test(mid)) scope = { any: 1, no: required };
    else if (/\b(?:elective|chosen|selected|lists?)\b/i.test(mid)) return;
    else if (plan.t === 'Major' && !ofApproved) scope = { any: 1 };
    else scope = namedBy(all, min, max);
    if (scope.cs && !scope.cs.length && !scope.subj.length) return;
    if (scope.no && !scope.no.length) delete scope.no;
    const same = (n) => !n.info && !n.r && !n.g && (n.min === min ? (size.u ? n.u === size.u || n.nc === size.u * 2 : n.nc === size.nc || n.u === size.nc / 2) : n.al?.min === min && (size.u ? n.al.u === size.u || n.al.nc === size.u * 2 : n.al.nc === size.nc || n.al.u === size.nc / 2));
    if (all.some((n) => same(n) && (!codes.length || codes.every((c) => n.subj?.includes(c))))) return;
    out.push({ t: text, ...size, ...scope, ...level, ...lec, ov: 1, said: line });
    if (more?.fac) out.push({ t: `${more.u.toFixed(1)} units of them in the Faculty of ${also[3]}`, u: more.u, fa: 1, fac: [more.fac], ...level, ov: 1, at: line, said: line });
  });
  return out;
}
/** Every list of rules in a plan's sections: a section's own, and what stands in each of its groups. */
function allOf(secs) {
  const within = (nodes) => [nodes, ...nodes.flatMap((n) => (n.g ? within(n.i) : []))];
  const sec = (s) => [...within(s.r ?? []), ...(s.l ?? []).flatMap(sec)];
  return (secs ?? []).flatMap(sec);
}
/** The units a calendar's page gives these courses, together. */
function worthOf(sections, codes) {
  const by = new Map();
  const walk = (ns) => (ns ?? []).forEach((n) => (n.type === 'group' ? walk(n.items) : (n.courses ?? []).forEach((c) => c.code && by.set(c.code, creditOf(c)))));
  const sec = (s) => (walk(s.tree), (s.lists ?? []).forEach(sec));
  (sections ?? []).forEach(sec);
  return codes.reduce((t, c) => t + (by.get(c) ?? 0.5), 0);
}
/** So many of a list, where the plan says how many units that is, and not all of the list is half a unit: those units (u). */
function inUnits(n, u, sections) {
  if (n.r === 'n' && Math.abs(n.n * 0.5 - u) < 1e-9 && n.c.some((c) => Math.abs(worthOf(sections, [c]) - 0.5) > 1e-9)) n.u = u;
}
/** "Complete a total of 6.0 units from the following subject codes: BIOL, CHEM, EARTH, PHYS." in a plan whose breakdown says how
 *  much of it is at each level: a rule a level, in its place. → whether there was one. */
function splitByLevel(secs, { u, levels }) {
  const within = (nodes) => {
    for (const [k, n] of (nodes ?? []).entries()) {
      if (n.g && within(n.i)) return true;
      if (n.g || n.r || n.u !== u || !n.subj || n.min || n.al || n.pl) continue;
      const names = n.subj.length > 1 ? `${n.subj.slice(0, -1).join(', ')} or ${n.subj.at(-1)}` : n.subj[0];
      nodes.splice(k, 1, ...levels.map((x) => ({ t: `${x.u.toFixed(1)} ${x.u <= 1 ? 'unit' : 'units'} of ${names} courses ${x.level}`, u: x.u, subj: n.subj, min: x.min, ...(x.max ? { max: x.max } : {}), at: x.at })));
      return true;
    }
    return false;
  };
  const sec = (s) => within(s.r) || (s.l ?? []).some(sec);
  return (secs ?? []).some(sec);
}
/** The units a plan's rule tree (as the calendar gives it) asks for, as near as a tree says: for checking it against the plan's own sums. */
export function treeUnits(sections) {
  const of = (n) => {
    if (n.type === 'group') {
      const [k, num] = kindOf(n.lead);
      const each = (n.items ?? []).map(of);
      return k === 'n' ? each.sort((a, b) => a - b).slice(0, num ?? 1).reduce((a, b) => a + b, 0) : each.reduce((a, b) => a + b, 0);
    }
    if (n.type === 'rule') {
      const [k, num] = kindOf(n.lead);
      const us = (n.courses ?? []).filter((c) => c.code).map(creditOf);
      if (!us.length) return wordsUnits(n.lead);
      if (k === 'all') return us.reduce((a, b) => a + b, 0);
      if (k === 'n') {
        // "Complete 1.5 units from the following" over a list is so many units; "Complete 2 of" is two of its courses.
        const h = hints(n.lead ?? '');
        return h.u ?? us.sort((a, b) => a - b).slice(0, num ?? 1).reduce((a, b) => a + b, 0);
      }
      return 0;
    }
    return wordsUnits(n.text);
  };
  const wordsUnits = (t) => {
    const h = hints(norm(t ?? ''));
    if (h.info || h.ov || /\belective courses\b/i.test(h.t)) return 0;
    return h.u ?? (h.nc ?? 0) * 0.5;
  };
  const sec = (s) => (s.tree ?? []).map(of).reduce((a, b) => a + b, 0) + (s.lists ?? []).map(sec).reduce((a, b) => a + b, 0);
  return (sections ?? []).map(sec).reduce((a, b) => a + b, 0);
}
/** The courses of a list under a heading: codesUnder(sections, /Communication Requirement/, /^List 1\b/). */
function codesUnder(sections, heading, list) {
  const codes = (nodes) => (nodes ?? []).flatMap((n) => (n.g ? codes(n.i) : n.c ?? []));
  const all = (s) => [...codes(s.r), ...(s.l ?? []).flatMap(all)];
  const find = (secs, inside) =>
    (secs ?? []).flatMap((s) => (inside && list.test(s.h ?? '') ? all(s) : find(s.l, inside || heading.test(s.h ?? ''))));
  return [...new Set(find(sections, false))];
}

/**
 * Sections with each "complete all of" list of three courses or more asked for once: a later copy becomes a plain
 * list. Not inside a choice ("complete 1 of the following" groups can share courses and still be alternatives).
 */
export function onceEach(sections) {
  const seen = new Set();
  const node = (n) => {
    if (n.g) return n.g === 'all' ? { ...n, i: n.i.map(node) } : n;
    if (n.r !== 'all' || n.c.length < 3) return n;
    const k = [...n.c].sort().join(' ');
    if (!seen.has(k)) return void seen.add(k) ?? n;
    return { r: 'list', c: n.c };
  };
  const sec = (x) => (x.only ? x : { ...x, r: (x.r ?? []).map(node), l: (x.l ?? []).map(sec) });
  return (sections ?? []).map(sec);
}
/**
 * A choice whose options are lists to choose from: "Complete 2 of the following" over "Choose any of the following:" CS454, CS480, … and
 * "Complete no more than 1 from the following:" CS445, ECE451, SE463; "Complete 1 of the following" over "Choose any course from the
 * following: CS440-CS498, …" and "Choose any of the following:" CO487, CS499T, STAT440. So many courses of them all, and of each list no
 * more than it says: as an option, a list that asks for nothing itself would be met with no course at all. (Not in a list that other
 * rules draw on, "List 1".)
 */
function countedChoices(x) {
  const open = (n) => n.r === 'any' || n.r === 'max' || n.ls;
  const one = (n) => open(n) || (n.r === 'n' && (n.n ?? 1) === 1 && !n.cp && !n.fl) || (n.r === 'all' && n.c.length === 1);
  const count = (n) => {
    if (!n.g) return n;
    const words = n.i.filter((y) => y.ls);
    if (n.g !== 'n' || !n.i.some(open) || !n.i.every(one) || words.length > 1) return { ...n, i: n.i.map(count) };
    const k = n.n ?? 1;
    const c = [...new Set(n.i.filter((y) => y.r).flatMap((y) => y.c))];
    const most = n.i.filter((y) => (y.r === 'max' || y.r === 'n') && (y.n ?? 1) < Math.min(k, y.c.length));
    const cp = [...most.map((y) => ({ n: y.n ?? 1, cs: y.c })), ...words.filter((y) => y.mx).map((y) => ({ u: y.mx, subj: y.subj }))];
    const limits = cp.length ? { cp } : {};
    const { t, ls, mx, ...of } = words[0] ?? {};
    const rule = words.length ? { t: `Complete ${k} of the following: ${[t.replace(/^Choose any courses? from the following: /i, ''), c.map(fmtCode).join(', ')].filter(Boolean).join('; ')}`, nc: k, ...of, cs: c, ...limits, at: t } : { r: 'n', n: k, c, ...limits };
    const notes = most.map((y) => ({ t: `${y.r === 'max' ? 'Complete no more than' : 'Complete'} ${y.n ?? 1} ${y.r === 'max' ? 'from' : 'of'} the following: ${y.c.map(fmtCode).join(', ')}`, info: 1 }));
    return notes.length ? { g: 'all', i: [rule, ...notes] } : rule;
  };
  return { ...x, r: /^(?:List|Approved)\b/i.test(x.h ?? '') ? x.r : (x.r ?? []).map(count), l: (x.l ?? []).map(countedChoices) };
}
/**
 * "The remaining 3 courses can be from List 1 or 2.", beside lists of which one asks for two, under "Complete a minimum of five courses …
 * according to the requirements below": so many more, from those lists. (Of "Complete a total of 7 Technical Electives." the remaining
 * ones are what that total leaves.)
 */
function remainingCourses(secs, counted = false) {
  for (const x of secs) {
    const here = counted || (x.r ?? []).some((n) => !n.r && !n.g && !n.info && n.pl && /\btotal of\b/i.test(n.t ?? ''));
    for (const n of here ? [] : allOf([{ r: x.r }]).flat()) {
      const m = n.info && /^The remaining (?:(\d+|one|two|three|four|five) )?courses? can be (?:taken )?from List \w/.exec(n.t ?? '');
      if (!m) continue;
      delete n.info;
      Object.assign(n, { nc: m[1] ? NUMBER_WORDS[m[1]] ?? Number(m[1]) : 1, pl: 1 });
    }
    remainingCourses(x.l ?? [], here);
  }
}
export function pathwaysPrograms({ programs, combos }) {
  // The Faculty of Mathematics' Communication Requirement, List 1: Computer Science's breadth rules leave it out.
  const list1 = [...new Set(programs.list.filter((p) => p.type === 'Degree Requirements').flatMap((p) => codesUnder(compactSections(p.sections), /Undergraduate Communication Requirement/i, /^List 1\b/i)))];
  const list2 = [...new Set(programs.list.filter((p) => p.type === 'Degree Requirements').flatMap((p) => codesUnder(compactSections(p.sections), /Undergraduate Communication Requirement/i, /^List 2\b/i)))];
  const list = programs.list.map((p) => {
    const out = {
      s: p.slug,
      n: p.name,
      t: p.type,
      f: p.faculty,
      fi: p.field,
      c: p.code,
      req: compactSections(p.sections),
    };
    // The same courses required a second time (Pharmacy's fourth year lists its six courses under Winter and again
    // under Spring: a class takes them in one or the other) are asked for once; the repeat stays as a list.
    out.req = onceEach(out.req);
    // "Complete the required courses for one theme described below" over a tree that says all of its themes (the
    // Physical Sciences Option): one of them, as the sentence says and the Life Sciences Option's tree does.
    if (/\brequired courses for one theme\b/i.test(plainText(p.text.graduationRequirements))) {
      out.req = out.req.map((sec) => (sec.r.length === 1 && sec.r[0].g === 'all' && sec.r[0].i.length > 1 && sec.r[0].i.every((x) => x.g === 'all') ? { ...sec, r: [{ ...sec.r[0], g: 'n', n: 1 }] } : sec));
    }
    out.req = out.req.map(countedChoices);
    remainingCourses(out.req);
    const bd = breadthDepth(p.text.graduationRequirements, list1);
    if (bd) out.req = withBreadthDepth(out.req, bd);
    // A rule its Graduation Requirements give in a sentence goes before the list it draws on.
    const inWords = proseRules(p.text.graduationRequirements);
    if (inWords.length && out.req.length) out.req = [{ ...out.req[0], r: [...inWords, ...(out.req[0].r ?? [])] }, ...out.req.slice(1)];
    // Minimum units of math and of non-math courses (unless a rule above already totals them).
    const totals = mathUnits(p.text.graduationRequirements);
    const has = (nodes, test) => (nodes ?? []).some((n) => (n.g ? has(n.i, test) : test(n)));
    const secHas = (secs, test) => (secs ?? []).some((s) => has(s.r, test) || secHas(s.l, test));
    if (totals.mu) out.mu = totals.mu;
    if (totals.nmu && !secHas(out.req, (n) => n.nm && n.ov && n.u === totals.nmu)) out.nmu = totals.nmu;
    const open = p.availableTo.map((r) => programs.byId.get(r.id)?.slug).filter(Boolean);
    if (open.length) out.open = open;
    // An option's degrees ("Bachelor of Applied Science", "Bachelor of Science (Science)"), and who a plan is for.
    if (p.degrees?.length) out.deg = p.degrees;
    Object.assign(out, eligibility(p));
    const tu = totalUnits(p.text.graduationRequirements);
    if (tu?.subj?.length || tu?.fac) out.tsub = tu;
    else if (tu) out.tu = tu.u;
    // "Complete 1.5 additional units at any level", in a plan whose total is "8.0 units of HIST and approved courses": of those.
    if (tu?.subj?.length) {
      const all = (nodes) => (nodes ?? []).flatMap((n) => (n.g ? all(n.i) : [n]));
      const every = (x) => [...all(x.r), ...(x.l ?? []).flatMap(every)];
      const rules = out.req.flatMap(every);
      for (const n of rules) {
        if (!/^Complete \d+(?:\.\d+)? additional units? at any level(?: \(see Additional Constraints\))?\.?$/i.test(n.t ?? '')) continue;
        n.subj = tu.subj;
        if (tu.pl) n.cs = [...new Set(rules.flatMap((x) => (x.r && x.r !== 'not' ? x.c : [])))].filter((c) => !tu.subj.includes(/^[A-Z]+/.exec(c)[0]));
      }
    }
    // What its Graduation Requirements ask for only in the breakdown of the total ("3.5 units of additional KIN
    // courses"), where the tree holds the required courses and no more: checked by adding the tree up.
    const inSums = [];
    if (tu?.rule && !out.req.length) inSums.push(tu.rule);
    const sums = gradBreakdown(p.text.graduationRequirements, p.text.additionalConstraints);
    // "Complete 1.0 unit at the 300-level or above from … CLAS, GRK, LAT" beside "Complete 4.0 additional units at any level from …
    // CLAS, GRK, LAT", in a major of 6.0 units that the two and its other courses take to 7.0 (Classical Studies, Three-Year
    // General): the first is a condition on the second's courses.
    if (tu?.subj?.length) {
      const over = treeUnits(p.sections) - tu.u;
      const same = (n) => !n.g && !n.r && n.subj?.length === tu.subj.length && n.subj.every((c) => tu.subj.includes(c));
      for (const rules of over > 1e-9 ? allOf(out.req) : []) {
        const any = rules.find((n) => same(n) && !n.min && /\badditional units? at any level\b/.test(n.t ?? ''));
        const level = any && rules.find((n) => same(n) && n.min && !n.ov && Math.abs((n.u ?? 0) - over) < 1e-9 && n.u < any.u);
        if (level) level.ov = 1;
      }
    }
    if (sums?.asks.length) {
      const counted = (nodes) => (nodes ?? []).some((n) => (n.g ? n.g === 'n' || counted(n.i) : n.r ? n.r === 'all' || n.r === 'n' : Boolean(n.u || n.nc) && !n.info));
      const asksItself = (sec) => counted(sec.r) || (sec.l ?? []).some(asksItself);
      const approved = out.req.find((x) => /\bapproved\b/i.test(x.h ?? ''));
      const inTree = treeUnits(p.sections);
      let base = sums.required;
      const missing = [];
      for (const a of sums.asks) {
        if (a.kind === 'levels') {
          if (splitByLevel(out.req, a)) base += a.u;
          continue;
        }
        // (A plan's electives aren't in its tree: what's said of them stands by itself.)
        if (a.kind === 'electives') {
          inSums.push(...a.rules);
          continue;
        }
        // "2.5 units of approved courses" is in the tree when its Approved Courses List counts for itself; with no
        // such list, when the tree adds up better with it than without.
        const there = a.kind === 'approved' && (approved ? asksItself(approved) : Math.abs(inTree - base - a.u) < Math.abs(inTree - base));
        if (there) base += a.u;
        else missing.push(a);
        // ("4.0 units of approved courses", over "Complete 8 of the following" with labs of a quarter unit among them: 4.0 units.)
        if (there && approved?.r.length === 1 && !approved.l?.length) inUnits(approved.r[0], a.u, p.sections);
      }
      // "Complete all of the following" over PHYS112 with PHYS112L and PHYS122 with PHYS122L (Earth Sciences, Hydrogeology), in a
      // plan whose "18.25 units of required courses" its rules come to with one of the two: one of them.
      const over = inTree - base;
      for (const rules of over > 1e-9 ? allOf(out.req) : []) {
        for (const n of rules) {
          if (n.g !== 'all' || n.i.length < 2 || !n.i.every((x) => x.r === 'all')) continue;
          const each = n.i.map((x) => worthOf(p.sections, x.c));
          if (each.every((u) => Math.abs(u - each[0]) < 1e-9) && Math.abs(each[0] * (each.length - 1) - over) < 1e-9) Object.assign(n, { g: 'n', n: 1 });
        }
      }
      if (Math.abs(inTree - base) <= 0.75) {
        for (const a of missing) {
          if (a.kind === 'approved' && approved) approved.r = [a.rule, ...approved.r];
          else inSums.push(...(a.rules ?? [a.rule]));
        }
      }
    }
    // "4.0 units must be from List 1, the remaining 1.0 unit can be from List 1 or List 2", over that list's "Complete 8 of the
    // following" with labs of a quarter unit among them (Biochemistry, 2024–26).
    for (const rules of allOf(out.req)) {
      for (const n of rules) {
        const from = n.info ? /\b(\d+(?:\.\d+)?) units must be from List (\w+)\b/.exec(n.t ?? '') : null;
        const list = from && out.req.flatMap((x) => x.l ?? []).find((l) => new RegExp(`^List ${from[2]}\\b`).test(l.h ?? ''));
        if (list?.r.length === 1) inUnits(list.r[0], Number(from[1]), p.sections);
      }
    }
    // Computer Science's Elective Requirement (from 2026–27, in place of breadth and depth): "Any course counted towards the
    // degree-level Undergraduate Communication Requirement cannot also be counted towards the Elective Requirement. Of the total 4.0
    // units, a minimum of 1.0 unit must be taken at the 200-level or higher."
    const limits = norm(plainText(p.text.additionalConstraints));
    if (list1.length && /\bAny course counted towards the degree-level Undergraduate Communication Requirement cannot also be counted towards the Elective Requirement\b/i.test(limits)) {
      const group = allOf(out.req).find((rules) => rules.filter((n) => n.fac && n.u).length > 1);
      const mine = (group ?? []).filter((n) => n.fac && n.u);
      for (const n of mine) n.hb = 1;
      if (mine.length) out.hd = [list1, [...new Set([...list1, ...list2])]];
      const some = /\bOf the total (\d+(?:\.\d+)?) units, a minimum of (\d+(?:\.\d+)?) units? must be taken at the (\d)00-level or higher\./.exec(limits);
      if (some && mine.length && Math.abs(mine.reduce((t, n) => t + n.u, 0) - Number(some[1])) < 1e-9) group.push({ t: some[0], u: Number(some[2]), subj: [...new Set(mine.flatMap((n) => n.subj ?? []))], fa: 1, fac: [...new Set(mine.flatMap((n) => n.fac))], min: Number(some[3]), ov: 1, hb: 1 });
    }
    // So much at a level, over what its other rules count ("At least 13.5 units must be at the 200-level or above.").
    const least = [...levelMinimums(nestedLines(p.text.graduationRequirements), [...out.req, { r: inSums }], out), ...levelMinimums(nestedLines(p.text.additionalConstraints), [...out.req, { r: inSums }], out)];
    inSums.push(...least.map(({ said, ...n }) => n));
    // The most of something that counts ("Students may use no more than 1.0 unit of HIST 100-level courses."): a note the count keeps to.
    const limited = nestedLines(p.text.additionalConstraints);
    const partly = partLimits(limited, out.req);
    // (In the calendar's words beside the checks that keep to them.)
    for (const [at, [, t]] of limited.entries()) if (partly.includes(t)) inSums.push({ t: [lineOver(limited, at), t].filter(Boolean).join(' '), info: 1 });
    for (const x of [partFloors(limited.filter(([, t]) => !partly.includes(t) && !least.some((n) => n.said === t)), out.req), coursePairs(limited)]) {
      partly.push(...x.read);
      inSums.push(...x.rules);
    }
    for (const [at, [, t]] of limited.entries()) {
      if (partly.includes(t)) continue;
      const cp = capsOf(t);
      // (One under another line is about what that line names, unless it names the courses itself.)
      if (!cp || (lineOver(limited, at) && !cp.every((x) => x.cs))) continue;
      if (!(out.tsub?.cap && cp[0].subj?.every((s) => out.tsub.cap[s] === cp[0].u))) inSums.push({ t, info: 1, cp });
    }
    // "Students must complete one of the two available specializations.": a plan of its own, so a line to tick here.
    const spec = nestedLines(p.text.specializationDetails).flatMap(([, t]) => t.split(/(?<=\.)\s+(?=[A-Z])/)).find((t) => p.type === 'Major' && NEEDS_SPECIALIZATION.test(t));
    if (spec) inSums.push({ t: spec });
    const first = limited.map(([, t]) => levelUp(t)).find(Boolean);
    if (first && countUp([...out.req, { r: inSums }], first)) {
      const t = limited.find(([, x]) => levelUp(x))[1];
      partly.push(t);
      inSums.push({ t, info: 1 });
    }
    for (const [, t] of limited) {
      const pair = pairOf(t);
      if (!pair || inSums.some((n) => n.t === t)) continue;
      inSums.push({ t, info: 1 }, pair);
    }
    for (const [, t] of [...nestedLines(p.text.graduationRequirements), ...limited]) {
      const caps = electiveCaps(t);
      if (!caps) continue;
      out.ecp = caps;
      partly.push(t);
      if (!inSums.some((n) => n.t === t)) inSums.push({ t, info: 1 });
    }
    // "PHYS121 is a requirement for the Honours Applied Mathematics academic plan and cannot be used towards this Specialization."
    // "SCBUS-labelled courses do not count as Science units and are not included in any Science average calculations.": of the Faculty
    // of Science's, in the rules that take any of them.
    for (const [, t] of limited) {
      const notScience = /^([A-Z]{2,8})-labelled courses do not count as Science units\b/.exec(t)?.[1];
      const ofScience = notScience ? [...out.req, { r: inSums }].flatMap(rulesUnder).filter((n) => n.fac?.includes('sci')) : [];
      for (const n of ofScience) n.nos = [...new Set([...(n.nos ?? []), notScience])];
      if (ofScience.length) inSums.push({ t, info: 1 });
      const theirs = /^([A-Z]{2,8} ?\d{3}[A-Z]?) is a requirement for .+ and cannot be used towards? this (?:Specialization|Minor|Option)\.?$/.exec(t)?.[1];
      if (theirs) inSums.push({ t, info: 1 }, { r: 'not', c: [theirs.replace(' ', '')] });
    }
    if (inSums.length) out.req = [...out.req, { h: 'Graduation Requirements', r: inSums, l: [] }];
    if (p.type === 'Degree Requirements') {
      const tt = totalUnits(p.text.degreeRequirements, { all: true });
      if (tt.length) out.tt = tt;
      // Breadth and units by level, from the degree's prose, as sections of their own.
      out.req.push(...degreeProse(p.text.degreeRequirements, facultyKey(p.faculty)));
      const lines = nestedLines(p.text.degreeRequirements);
      // ("Health Sciences: Complete a total of 20.25 units.", "Students in Mathematics/Chartered Professional Accountancy plan: Minimum
      // of 20.5 units.", "Students in the double degree academic plan: Minimum of 26.0 units.": a major's own total.)
      const tm = lines.map(([, t]) => /^(?:Students in (?:the )?)?([A-Z][A-Za-z/ ]+?|double degree)(?: academic)?(?: plan)?: (?:Complete a total|Minimum) of (\d+(?:\.\d+)?) units\.?$/.exec(t)).filter((m) => m && !/\b(?:General|Honours) degrees?$/.test(m[1])).map((m) => [m[1], Number(m[2])]);
      if (tm.length) out.tm = tm;
      out.req = communicationBut(out.req, communicationFor(lines, codesUnder(out.req, /Undergraduate Communication Requirement/i, /^List 2\b/i)));
    }
    // ("See Bachelor of Mathematics (BMath) degree-level requirements.", on a joint honours plan's page, whose name has no degree.)
    const points = p.type === 'Major' && !/\((?:Bachelor|Doctor) of\b/.test(p.name) && /\bSee (Bachelor of [A-Z][A-Za-z ]+?)(?: \([A-Za-z]+\))? degree-level requirements\b/.exec(plainText(p.text.graduationRequirements))?.[1];
    if (points) out.dr = points;
    const avg = averages(p.text.minimumAverageSRequired);
    if (avg.length) out.avg = avg;
    // "Maximum failed or excluded course units (excluding COOP, PD): 2.0", "Maximum of unusable attempts: 5.0 units".
    const all = plainText(Object.values(p.text).join(' '));
    const fx = /Maximum failed or excluded course units \(excluding COOP, PD\): (\d+(?:\.\d+)?)/i.exec(all)?.[1] ?? /maximum of (\d+(?:\.\d+)?) units of failed or excluded courses/i.exec(all)?.[1];
    const ua = /Maximum of unusable attempts: (\d+(?:\.\d+)?) units/i.exec(all)?.[1] ?? /maximum of (\d+(?:\.\d+)?) units of unusable course attempts/i.exec(all)?.[1];
    if (fx) out.fx = Number(fx);
    if (ua) out.ua = Number(ua);
    const seq = sequences(p.text.coOperativeRequirementsUndergraduate);
    if (seq.length) out.seq = seq;
    // Systems of study: co: 1 when there's co-op, re: 1 when there's a regular (no co-op) way through.
    if (p.coop) out.co = 1;
    if (p.regular) out.re = 1;
    // A term-by-term program's usual load (engineering puts 6 or 7 in a term): the most its terms list.
    const ld = Math.max(0, ...out.req.filter((x) => /^\d[AB]\s+Term\b/i.test(x.h ?? '')).map((x) => termLoad(x.r)));
    if (ld > 5) out.ld = Math.min(7, ld);
    // Each pair once is enough (Pathways checks both ways round): not the line every major gets from a group rule.
    const cant = (combos?.get(p.pid) ?? []).filter((o) => !o.back && !o.general).flatMap((o) => o.to.map((q) => q.slug)).filter((s) => s !== p.slug);
    if (cant.length) out.cant = [...new Set(cant)];
    // "Accounting and Financial Management, Bachelor of: Any stand-alone major": why so many, in the calendar's words.
    const solo = (combos?.get(p.pid) ?? []).find((o) => o.group);
    if (solo) out.solo = solo.text;
    // What the table says in words rather than programs ("Students who have completed a Diploma in HRM…", "Any plan
    // similar to one appearing on the student's Laurier academic record transcript", "Honours Arts Co-op"), for its
    // panel. Not names of programs that have gone (marked * or not in the calendar any more): no one can pick those.
    const said = (combos?.get(p.pid) ?? [])
      .filter((o) => !o.to.length && !/\*/.test(o.text) && !/\b(?:majors?|minors?|options?|specializations?|diplomas?|certificates?)$/i.test(o.text.trim()))
      .map((o) => o.text.replace(/,?\s*including:?$/i, '').trim());
    if (said.length) out.cn = [...new Set(said)];
    // Substitutions its own text allows or rules out ("may substitute: STAT371 for STAT331"), for overrides.
    const sub = substitutions(Object.values(p.text).join(' '));
    if (sub.length) out.sub = sub;
    // Its Additional Constraints in the calendar's words, a line each: conditions the checks can't apply by
    // themselves ("a set of four courses from another academic unit may be eligible, subject to approval…").
    const applied = (t) => inSums.some((x) => x.t === t) || least.some((x) => x.said === t) || partly.includes(t) || allOf(out.req).some((rules) => rules.some((n) => n.hb && n.t === t));
    // (Nor a line that only leads the ones under it, when each of those is applied.)
    const leads = (t) => {
      const at = /:$/.test(t) ? limited.findIndex((x) => x[1] === t) : -1;
      const end = at < 0 ? 0 : limited.slice(at + 1).findIndex(([d]) => d <= limited[at][0]);
      const under = at < 0 ? [] : limited.slice(at + 1, end < 0 ? undefined : at + 1 + end);
      return under.length > 0 && under.every((x) => applied(x[1]));
    };
    const adds = proseItems(p.text.additionalConstraints).filter((t) => !sub.some((x) => x.t === t) && !applied(t) && !leads(t));
    if (adds.length) out.ac = adds;
    return out;
  });
  // Co-op sequences end up on the majors they're for; the degree charts they came from aren't needed after.
  const coop = coopSequences(list);
  for (const p of list) {
    if (p.t === 'Major') {
      if (coop.has(p.s)) p.seq = coop.get(p.s);
      else delete p.seq;
    } else delete p.seq;
  }
  return list;
}

// ---------------- the page ----------------

export function pathwaysPage({ cat, builtAt, version, curTerm }) {
  const body = `<div class="pw" id="pathways" data-v="${esc(version)}" data-term="${esc(curTerm)}">
<header class="pw-head">
  <h1>Pathways</h1>
  <p class="lede">Plan your whole degree, term by term, and see what’s left.</p>
  ${giveNote('You’re a Genius')}
</header>
<noscript><p class="pl-msg">Pathways needs JavaScript. Every program’s requirements are on its page under <a href="/programs/">Programs</a>.</p></noscript>
<div class="pw-app" id="pw-app"><p class="pl-msg">Loading the ${esc(cat.label)} calendar…</p></div>
</div>
<script type="module" src="/pathways/app.js?v=${esc(version)}"></script>`;
  return shell({
    title: 'Pathways: plan your degree | uwloo',
    description: 'Plan a University of Waterloo degree term by term, by the calendar of the year you started, and see what’s left.',
    path: '/pathways/',
    body,
    builtAt,
    version,
    head: `<link rel="stylesheet" href="/pathways/app.css?v=${esc(version)}">`,
  });
}

export { termName };
