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

/**
 * Words in a rule → what the planner can do with them: a level ("level 3A or higher"), a plan to be enrolled
 * in, or a number of units or courses, drawn from the section's lists, from subjects at a level, or from
 * ranges of course numbers. Words that ask for nothing ("See Additional Constraints") are marked info.
 */
export function hints(text) {
  const t = norm(text);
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
  if ((m = /^complete (?:(\d+(?:\.\d+)?) units? of|([1-9]|one|two|three|four|five)) (?:elective courses?|additional courses?|additional lecture or labs)(?:, with a maximum of \d+(?:\.\d+)? lab units?)?\.?$/i.exec(t))) return { t, ...(m[1] ? { u: Number(m[1]) } : { nc: num(m[2]) }), any: 1 };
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
    if (!h.subj && !h.rg && !h.fac && !h.nm && /\b(list|lists|following|below|approved|technical electives?)\b/i.test(t)) h.pl = 1;
    // A subject, or a list as well: "4.0 units of additional PACS courses or from the following list of courses",
    // "1.0 unit from additional BIOL courses or additional approved courses", "of HIST and approved courses".
    if ((h.subj || h.rg || h.fac) && /\bor (?:from |any (?:courses? )?(?:from|on) |courses? (?:from|on) )?the (?:following )?lists?\b|\b(?:or|and) (?:additional |other )?approved (?:elective )?courses\b|\bor (?:from )?the (?:following )?courses(?: listed)? below\b/i.test(t)) h.pl = 1;
    // "With no more than two in the same subject", "a maximum of two courses from the same subject field", "no more
    // than 1.0 unit in the same discipline": at most that many units from one subject (ms).
    const cap =
      /\b(?:a maximum of|no more than|at most) (one|two|three|four|\d+) (?:courses? )?(?:from|in) (?:the same|any one|a single) (?:subject|discipline)\b/i.exec(t) ??
      /\b(?:a maximum of|no more than|at most) (\d+\.\d+) units? (?:from|in) (?:the same|any one|a single) (?:subject|discipline)\b/i.exec(t);
    if (cap) h.ms = cap[1].includes('.') ? Number(cap[1]) : num(cap[1]) * 0.5;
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

/** kualiToTree's nodes → the compact shape engine.js reads. */
export function compact(nodes) {
  return (nodes ?? [])
    .map((n) => {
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
        return { g: k === 'n' ? 'n' : 'all', ...(k === 'n' ? { n: num } : {}), ...(only ? { only } : {}), i };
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
      return t ? hints(t) : null;
    })
    .filter(Boolean);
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
 * "…in the Faculty of Arts" → fac: ['art']; "Students may use no more than 2.0 units of ENVS courses." right after
 * it → cap: {ENVS: 2}.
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
    for (const c of next.split(/\.(?:\s|$)/)[0].matchAll(new RegExp(`\\bno more than (\\d+(?:\\.\\d+)?) units? of (${SUBJ}) courses`, 'g'))) if (out.subj.includes(c[2])) cap[c[2]] = Number(c[1]);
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
    const row = [c.title, c.units ?? 0.5, pre.length ? pre : 0, co.length ? co : 0, anti.length ? anti : 0, seasons];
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
      else if (n.type === 'rule') for (const x of n.courses) if (x.code && !courses[x.code]) courses[x.code] = [x.title || oldTitle(retired.get(x.code)), x.units ?? 0.5, 0, 0, 0, [0, 0, 0], [], 1];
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

const plainText = (html) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim();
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
  const noList1 = list1.length && notes.some((t) => /\bList 1 courses do not satisfy the Humanities\b/i.test(t));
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
  const bare = (t) => t.replace(/^Complete /, '');
  // "8.0 units of electives:" and "2.0 units from other requirements:" are their own lines' sum.
  kids = kids.flatMap((k) => (k.sub.length && new RegExp(`^${U} (?:of electives|from other requirements)\\b`).test(bare(k.t)) ? k.sub.map((t) => ({ t, sub: [] })) : [k]));
  const out = { total: Number(/(\d+(?:\.\d+)?) units/.exec(lines[at][1])[1]), required: 0, elective: 0, asks: [] };
  const order = (rules) => rules.sort((a, b) => (b.min ?? 0) - (a.min ?? 0) || (a.max ?? 9) - (b.max ?? 9));
  // A rule in plain words ("2.0 units of BIOL courses at the 400-level"), read the way the tree's own are.
  const rule = (words, over = {}) => ({ ...hints(`Complete ${words}`), t: words, ...over });
  const amount = (u) => `${u} ${Number(u) <= 1 ? 'unit' : 'units'}`;
  const extra = nestedLines(constraints).map(([, t]) => t);
  for (const k of kids) {
    const t = bare(k.t);
    let m;
    if (!/^\d/.test(t) && !/^A total of \d/.test(t)) continue;
    if ((m = new RegExp(`^${U} of required\\b`).exec(t))) out.required += Number(m[1]);
    else if ((m = new RegExp(`^${U} of elective(?:s| (?:lecture )?courses?)\\b`).exec(t))) out.elective += Number(m[1]);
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
        else if ((x = new RegExp(`^${U}(?: of courses)?,? any level\\b`).exec(line)) || (x = new RegExp(`^${U} (?:must be |of courses )?at (?:the )?${LEVEL}( \\(excluding SCI courses\\))?\\.?$`).exec(line))) {
          const mine = x[4] ? subj.filter((c) => c !== 'SCI') : subj;
          const u = Number(x[1]);
          rules.push(rule(`${amount(x[1])} of ${names(mine)} courses${x[2] ? ` at the ${x[2]}-level${x[3] ?? ''}` : ''}`, { at: line }));
          split += u;
        } else odd.push(line);
      }
      const u = Number(m[1]) - listed;
      if (!odd.length && Math.abs(split - u) < 1e-9) out.asks.push({ kind: 'science', u, rules: order(rules) });
      else {
        // Not so much at each level, but limits within the whole ("6.5 units must be lecture courses"): one rule.
        const lvl = odd.map((line) => new RegExp(`^${U} must be (?:lecture courses )?at the ${LEVEL}`).exec(line)).find(Boolean);
        out.asks.push({ kind: 'science', u, rules: [rule(`${amount(u.toFixed(1))} of ${names(subj)} courses${lvl ? `, with at least ${amount(lvl[1])} at the ${lvl[2]}-level${lvl[3] ?? ''}` : ''}`, { at: k.t })] });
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
      const us = (n.courses ?? []).filter((c) => c.code).map((c) => (Number(c.units) > 0 ? Number(c.units) : 0.5));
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
export function pathwaysPrograms({ programs, combos }) {
  // The Faculty of Mathematics' Communication Requirement, List 1: Computer Science's breadth rules leave it out.
  const list1 = [...new Set(programs.list.filter((p) => p.type === 'Degree Requirements').flatMap((p) => codesUnder(compactSections(p.sections), /Undergraduate Communication Requirement/i, /^List 1\b/i)))];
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
    // What its Graduation Requirements ask for only in the breakdown of the total ("3.5 units of additional KIN
    // courses"), where the tree holds the required courses and no more: checked by adding the tree up.
    const inSums = [];
    if (tu?.rule && !out.req.length) inSums.push(tu.rule);
    const sums = gradBreakdown(p.text.graduationRequirements, p.text.additionalConstraints);
    if (sums?.asks.length) {
      const counted = (nodes) => (nodes ?? []).some((n) => (n.g ? n.g === 'n' || counted(n.i) : n.r ? n.r === 'all' || n.r === 'n' : Boolean(n.u || n.nc) && !n.info));
      const asksItself = (sec) => counted(sec.r) || (sec.l ?? []).some(asksItself);
      const approved = out.req.find((x) => /\bapproved\b/i.test(x.h ?? ''));
      const inTree = treeUnits(p.sections);
      let base = sums.required;
      const missing = [];
      for (const a of sums.asks) {
        // "2.5 units of approved courses" is in the tree when its Approved Courses List counts for itself; with no
        // such list, when the tree adds up better with it than without.
        const there = a.kind === 'approved' && (approved ? asksItself(approved) : Math.abs(inTree - base - a.u) < Math.abs(inTree - base));
        if (there) base += a.u;
        else missing.push(a);
      }
      if (Math.abs(inTree - base) <= 0.75) {
        for (const a of missing) {
          if (a.kind === 'approved' && approved) approved.r = [a.rule, ...approved.r];
          else inSums.push(...(a.rules ?? [a.rule]));
        }
      }
    }
    if (inSums.length) out.req = [...out.req, { h: 'Graduation Requirements', r: inSums, l: [] }];
    if (p.type === 'Degree Requirements') {
      const tt = totalUnits(p.text.degreeRequirements, { all: true });
      if (tt.length) out.tt = tt;
      // Breadth and units by level, from the degree's prose, as sections of their own.
      out.req.push(...degreeProse(p.text.degreeRequirements, facultyKey(p.faculty)));
    }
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
    const adds = proseItems(p.text.additionalConstraints).filter((t) => !sub.some((x) => x.t === t) && !inSums.some((x) => x.t === t));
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
