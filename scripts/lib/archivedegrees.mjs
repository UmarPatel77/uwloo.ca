// What a degree asks for beyond its plans, in the 2019–20 to 2023–24 calendars. From 2024–25 each degree has a program of its
// own ("Bachelor of Arts Degree Requirements"); before, these rules were on a faculty's pages beside its plans', and a plan's
// page only points at them:
//
//   Arts         "Bachelor of Arts Degree Requirements" (units at the 200-level or above, by kind of degree, and Liberal Studies'
//                own) and "Undergraduate Communication Requirement" (ARTS 130 and ARTS 140), beside its breadth table.
//   Environment  "Overview of Academic Plan Requirements": a table of units at or above the 200-level by degree, Planning's its
//                own, and the communication course of each plan.
//   Mathematics  "Degree Requirements for all Math Students": Table 1 (Table I to 2020–21) gives a degree's units and its least
//                units of non-math courses, and Table 2 the Faculty's core courses. A plan's page says which of them it's under
//                ("Students in this plan must fulfil all the requirements in Table I and Table II. This must include at least 26
//                math courses"), and the Plan Combinations page says it for two joint plans. Who takes which communication courses.
//
// Health's, Science's and Engineering's plans each name their communication course themselves, and ask for no breadth or units by
// level at their degree: nothing to add. → the same sections the later calendars' degree plans have (pathways.mjs's degreeProse).

import { communicationFor } from './pathways.mjs';
import { findAll, norm, parseHtml, textOf } from './requisites.mjs';

/** The pages besides its own (src) that a plan's rules were read from: plan → [url]. For the calendar's words of it. */
export const alsoRead = new WeakMap();
const from = (plan, ...urls) => alsoRead.set(plan, [...new Set([...(alsoRead.get(plan) ?? []), ...urls.filter((u) => u && u !== plan.src)])]);

const codesIn = (t) => [...new Set([...String(t ?? '').matchAll(/\b([A-Z]{2,8}) ?(\d{2,3}[A-Z]{0,2})\b/g)].map((m) => m[1] + m[2]))];
const plain = (n) => String(n ?? '').replace(/\s*\(.*$/, '');
/** "A minimum of 8.0 units at the 200-level or above": a total over every course, whichever rule counts it. */
const atLevel = (u, min) => ({ t: `A minimum of ${u.toFixed(1)} units at the ${min}00-level or above`, u, min, any: 1, ov: 1 });
const levelSection = (u, min, only = null) => ({ h: `Units at the ${min}00-level or above`, ...(only ? { only } : {}), r: [atLevel(u, min)], l: [] });
const every = (ns) => (ns ?? []).flatMap((n) => (n.g ? every(n.i) : [n]));
const rulesOf = (p) => p.req.flatMap((x) => [...every(x.r), ...(x.l ?? []).flatMap((l) => every(l.r))]);

/** The BA's units by level, from its lines: "Four-Year General Academic Program", "minimum academic course units at the 200-level
 *  or above:", "Liberal Studies: 12.5,", "all other Arts major plans: 8.0." → sections for the majors each is about. */
export function artsLevels(lines) {
  const out = [];
  let type = null;
  let level = null;
  let named = [];
  for (const [, t] of lines) {
    let m;
    if ((m = /^(Three-Year General|Four-Year General|Honours) Academic Program$/.exec(t))) [type, level, named] = [m[1], null, []];
    else if (type && (m = /^minimum academic course units at the (\d)00-level or above:(?: (\d+(?:\.\d+)?)[.,;]?)?$/i.exec(t))) {
      level = Number(m[1]);
      if (m[2]) out.push(levelSection(Number(m[2]), level, { type }));
    } else if (level && (m = /^(.+?): (\d+(?:\.\d+)?)[.,;]?$/.exec(t)) && !/^minimum\b/i.test(t)) {
      const all = /^all (?:other )?(?:Arts )?majors?\b/i.test(m[1]);
      out.push(levelSection(Number(m[2]), level, { type, ...(all ? (named.length ? { other: [...named] } : {}) : { major: m[1] }) }));
      if (!all) named.push(m[1]);
    } else if (/^for co-op\b|^Plan-Level\b/i.test(t)) level = null;
  }
  return out;
}

/** "… normally by successfully completing ARTS 130 and ARTS 140": both, or what takes the place of one that's failed ("In the
 *  event a student fails ARTS 130, they must successfully complete ARTS 102.", to 2021–22). */
export function artsCommunication(lines) {
  const text = lines.map(([, t]) => t).join(' ');
  const asked = codesIn(/\bsuccessfully completing ([^.(]*)/.exec(text)?.[1]);
  if (!asked.length) return null;
  const instead = new Map([...text.matchAll(/\bfails ([A-Z]+ \d{3}[A-Z]?), they must successfully complete ([A-Z]+ \d{3}[A-Z]?)/g)].map((m) => [codesIn(m[1])[0], codesIn(m[2])[0]]));
  const r = asked.some((c) => instead.has(c)) ? asked.map((c) => ({ r: 'n', n: 1, c: [c, instead.get(c)].filter(Boolean) })) : [{ r: 'all', c: asked }];
  return { h: 'Undergraduate Communication Requirement', r, l: [] };
}

/** Environment's table: {bes: [sections by major], ki, bsc} (units at or above the 200-level), from the page's HTML: two numbers in
 *  the honours BES's cell are the other plans' and Planning's, as the table's legend says. */
export function environmentLevels(html) {
  const out = { bes: [], ki: null, bsc: null };
  for (const table of findAll(parseHtml(String(html ?? '').replace(/<sup\b[\s\S]*?<\/sup>/gi, ' ')), (n) => n.tag === 'table')) {
    const rows = findAll(table, (n) => n.tag === 'tr').map((tr) => (tr.children ?? []).filter((x) => x.tag === 'td' || x.tag === 'th').map((x) => norm(textOf(x))));
    const head = rows.find((r) => r.filter((x) => /\bBachelor of\b/.test(x)).length > 1);
    const row = rows.find((r) => /^Minimum units at or above 200-level\b/.test(r[0] ?? ''));
    if (!head || !row || head.length !== row.length) continue;
    head.forEach((name, i) => {
      const [u, planning] = [...String(row[i]).matchAll(/\d+\.\d/g)].map((m) => Number(m[0]));
      if (!u) return;
      if (/Knowledge Integration/.test(name)) out.ki = u;
      else if (/Bachelor of Science/.test(name)) out.bsc = u;
      else if (!/Environmental Studies/.test(name)) return;
      else if (/General/.test(name)) out.bes.push(levelSection(u, 2, { type: 'Three-Year General' }));
      else if (planning) out.bes.push(levelSection(planning, 2, { type: 'Honours', major: 'Planning' }), levelSection(u, 2, { type: 'Honours', other: ['Planning'] }));
    });
    if (out.bes.length) break; // (The table, not the one that lays the page out around it.)
  }
  return out;
}

/** What a Mathematics plan's page says of Table 1 and Table 2: {one, two, least: the courses of math it must include}. */
export function mathTables(text) {
  return {
    one: /\brequirements (?:in|of) Table (?:I|1)\b/.test(text),
    two: /\bTable (?:I|1)\b[ ,;]*(?:and )?Table (?:II|2)\b/.test(text),
    least: Number(/\bmust include (?:[^.]*?\b)?at least (\d+) math courses\b/.exec(text.replace(/\((?:MAV|SMAV)\)/g, ''))?.[1] ?? 0) || null,
  };
}

/**
 * One archived year's degree requirements, added to its plans in place: see above. list: the year's plans (archivePrograms);
 * pages: [{url, html}]; linesOf(url): a page's lines; known: the later calendars' plans, for a degree's name and slug. → what it
 * did, for the build's log.
 */
export function degreePlans(list, { pages, linesOf, known = [] }) {
  const did = { added: [], totals: 0 };
  const page = (re) => pages.find((p) => re.test(p.url)) ?? null;
  const textOfPlan = (p) => linesOf(p.src).map(([, t]) => t).join('\n');
  const degree = (s, src, req) => {
    const k = known.find((p) => p.s === s);
    const plan = list.find((p) => p.s === s);
    if (plan) return plan;
    if (!k || !req.length) return null;
    const fresh = { s, n: k.n, t: k.t, f: k.f, fi: k.fi, c: k.c, req: [], ...(k.tt ? { tt: k.tt } : {}), src };
    list.push(fresh);
    did.added.push(s);
    return fresh;
  };

  // ---- Arts ----
  const ba = list.find((p) => p.s === 'degree-reqs-ba-arts');
  const baPage = page(/\/ARTS-BA-Degree-Requirements\.html$/);
  const artsComm = page(/\/ARTS-Undergraduate-Communication-Requirement\.html$/);
  const comm = artsComm && artsCommunication(linesOf(artsComm.url));
  if (ba) {
    const levels = baPage ? artsLevels(linesOf(baPage.url)) : [];
    ba.req = [...levels, ...(comm ? [comm] : []), ...ba.req];
    from(ba, levels.length && baPage.url, comm && artsComm.url);
  }
  // (A degree of its own that asks for the same: "Undergraduate Communication Requirement", one of the lines of the Bachelor of
  // Global Business and Digital Arts.)
  if (comm) {
    for (const p of list) {
      if (p.t !== 'Major' || p.f !== 'Faculty of Arts' || !linesOf(p.src).some(([, t]) => /^Undergraduate Communication Requirement$/.test(t))) continue;
      if (codesIn(JSON.stringify(p.req)).some((c) => comm.r.some((n) => n.c.includes(c)))) continue;
      p.req = [...p.req, { ...comm, r: comm.r.map((n) => ({ ...n })) }];
      from(p, artsComm.url);
    }
  }

  // ---- Environment ----
  const env = page(/\/ENV-Overview-of-Academic-Plan-Requirements\.html$/);
  if (env) {
    const levels = environmentLevels(env.html);
    // "Geography and Environmental Management (all programs): ENGL 109 or ENGL 129R".
    const lines = linesOf(env.url);
    const at = lines.findIndex(([, t]) => /^Undergraduate Communication Requirement$/.test(t));
    const taught = [];
    const majors = [...new Set(list.filter((p) => p.t === 'Major' && p.f === 'Faculty of Environment').map((p) => plain(p.n)))];
    for (const [, t] of at < 0 ? [] : lines.slice(at + 1)) {
      const m = /^([A-Z][A-Za-z, ]+?)(?: \(all programs\))?: ((?:[A-Z]{2,8} \d{3}[A-Z]?)(?:(?:\/| or )[A-Z]{2,8} \d{3}[A-Z]?)*)$/.exec(t);
      if (!m) continue;
      const c = codesIn(m[2]);
      for (const name of majors) {
        if (!new RegExp(`(?:^|, (?:and )?)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|,)`).test(m[1])) continue;
        if (!list.some((p) => p.t === 'Major' && plain(p.n) === name && /Bachelor of Environmental Studies/.test(p.n))) continue;
        taught.push({ h: 'Undergraduate Communication Requirement', only: { major: name }, r: [c.length > 1 ? { r: 'n', n: 1, c } : { r: 'all', c }], l: [] });
      }
    }
    const bes = degree('degree-reqs-bes', env.url, [...levels.bes, ...taught]);
    if (bes) bes.req = [...levels.bes, ...taught, ...bes.req];
    for (const p of list) {
      const u = p.t !== 'Major' || p.f !== 'Faculty of Environment' ? null : /Bachelor of Knowledge Integration/.test(p.n) ? levels.ki : /Bachelor of Science/.test(p.n) ? levels.bsc : null;
      if (!u) continue;
      p.req = [...p.req, levelSection(u, 2)];
      from(p, env.url);
      did.totals++;
    }
  }

  // ---- A plan's own total by level ----
  // "… the student must successfully complete 20.0 units of which at least 10.0 total units are at or above the 200-level"
  // (Health Studies, Health Sciences, Public Health).
  for (const p of list) {
    const m = /\bat least (\d+(?:\.\d+)?) total units are at or above the (\d)00-level\b/.exec(textOfPlan(p));
    if (!m || p.t !== 'Major' || rulesOf(p).some((n) => n.any && n.ov && n.u === Number(m[1]))) continue;
    p.req = [...p.req, levelSection(Number(m[1]), Number(m[2]))];
    did.totals++;
  }

  // ---- Mathematics ----
  const maths = page(/\/MATH-Degree-Requirements-for-Math-students\.html$/i);
  const bmath = list.find((p) => p.s === 'degree-reqs-bmath');
  if (maths && bmath) {
    const lines = linesOf(maths.url);
    const row = (re) => lines.map(([, t]) => t).find((t) => re.test(t))?.split(' | ').slice(1).map(Number) ?? [];
    const units = row(/^Minimum course units\b/);
    const nonMath = row(/^Minimum non-math units\b/);
    const both = page(/\/MATH-BCS-and-BMath-Academic-Plan-Combinations\.html$/);
    const joint = /for a minimum of (\d+) mathematics courses, and at least (\d+) non-math courses/.exec(both ? linesOf(both.url).map(([, t]) => t).join(' ') : '');
    const twice = (p) => /double degree/i.test(p.n);
    if (units.at(-1) > units[0]) bmath.tm = [['double degree', units.at(-1)]];
    const inMath = list.filter((p) => /Mathematics/.test(p.f ?? '') && (p.t === 'Major' || p.t === 'Specialization'));
    const noCore = [];
    for (const p of inMath) {
      const text = textOfPlan(p);
      // "Students in this plan must satisfy all requirements for Honours Statistics": its totals are that plan's.
      const same = /\b(?:all requirements for|the same requirements as) Honours ([A-Z][A-Za-z ]+?)(?= and\b| with\b|[.,:]|$)/m.exec(text)?.[1];
      const table = mathTables(same ? textOfPlan(list.find((q) => q.t === 'Major' && plain(q.n) === same && !/Joint/.test(q.n)) ?? p) : text);
      const pair = joint && /\bAcademic Plan Combinations\b[^.]*\bjoint (?:[a-z]+ )?plan requirements\b/.test(text) && !/Bachelor of Computer Science/.test(p.n);
      const mu = pair ? Number(joint[1]) / 2 : table.least ? table.least / 2 : null;
      const nmu = pair ? Number(joint[2]) / 2 : table.one ? nonMath[twice(p) ? 2 : 0] : null;
      // (Not where the plan gives its non-math units as a rule of its own: "Ten non-math courses satisfying the same
      // restrictions as specified for the Bachelor of Computer Science.")
      const own = (rule) => rulesOf(p).some((n) => n.ov && (rule === 'nm' ? n.nm : n.subj?.includes('PMATH') && n.subj.includes('STAT') && !n.min));
      if (mu && !own('m')) p.mu = mu;
      if (nmu && !own('nm')) p.nmu = nmu;
      if (p.mu || p.nmu) did.totals++;
      if (pair && !/Bachelor of/.test(p.n)) p.dr = 'Bachelor of Mathematics';
      if (pair) from(p, both.url);
      if (p.t === 'Major' && table.one && !table.two && !pair && /Bachelor of Mathematics/.test(p.n)) noCore.push(plain(p.n));
      // ("… who complete a minor or joint honours plan in a discipline outside the Faculty of Mathematics are only required to
      // complete 24 math courses.")
      const less = mu && linesOf(p.src).map(([, t]) => t).find((t) => /\bare only required to complete \d+ math courses\.$/.test(t));
      if (less) p.req = p.req.map((x, i) => (i ? x : { ...x, r: [...x.r, { t: less, info: 1 }] }));
    }
    // "Some plans do not require all the courses in Table II. Please check your particular plan requirements to see if Table II
    // applies.": not the ones whose page asks for Table I alone (Mathematical Studies, Mathematics/Chartered Professional
    // Accountancy), as the later calendars say outright.
    const list2 = bmath.req.find((x) => /^List 2\b/.test(x.h ?? ''));
    const says = communicationFor(lines, every(list2?.r).flatMap((n) => n.c ?? []));
    // (A plan's variants too: "Mathematics/Chartered Professional Accountancy, Finance", 2019–20.)
    const named = (names, of) => [...new Set(names.flatMap((n) => inMath.filter((p) => p.t === 'Major' && p.n.includes(of) && (plain(p.n).toLowerCase() === n.toLowerCase() || plain(p.n).startsWith(`${n}, `))).map((p) => plain(p.n))))];
    const but = (x, names) => (names.length ? { ...x, ex: [...new Set(names)].join(', ') } : x);
    const lists = (of) => bmath.req.map((x) => (/^List 1\b/.test(x.h ?? '') ? but(x, named(says.none, of)) : /^List 2\b/.test(x.h ?? '') ? but(x, named([...says.none, ...says.first], of)) : x));
    const second = lists('Bachelor of Computer Science').filter((x) => /^List [12]\b/.test(x.h ?? ''));
    bmath.req = lists('Bachelor of Mathematics').map((x) => (/^Faculty Core Courses\b/i.test(x.h ?? '') ? but(x, noCore) : x));
    // "With the exception of students in Software Engineering (SE), all students must successfully complete two communications
    // courses": the Bachelor of Computer Science's students too, whose plans ask for the rest of their core themselves.
    const bcs = degree('degree-reqs-bcs', maths.url, second);
    if (bcs && !bcs.req.length) {
      bcs.req = second.map((x) => ({ ...x, r: x.r.map((n) => ({ ...n })) }));
      if (bmath.tm) bcs.tm = bmath.tm;
    }
  }
  return did;
}

/**
 * Plans whose page only says they're another's: "The joint requirements for Joint Computer Science (Bachelor of Mathematics) are
 * identical to those for the Joint Bachelor of Computer Science." → that plan's rules under this one's name (the later calendars'
 * name and slug for it). Added to the year's plans.
 */
export function identicalPlans(list, { pages, linesOf, known = [] }) {
  const added = [];
  for (const pg of pages) {
    if (!/are identical to those for/.test(pg.html)) continue;
    const text = linesOf(pg.url).map(([, t]) => t).join(' ');
    const m = /\brequirements for Joint ([A-Z][A-Za-z ]+?) \(Bachelor of Mathematics\) are identical to those for the Joint Bachelor of ([A-Z][A-Za-z ]+?)\./.exec(text);
    if (!m) continue;
    const k = known.find((p) => p.t === 'Major' && plain(p.n) === m[1] && /Bachelor of Mathematics/.test(p.n) && /Joint/.test(p.n));
    const as = list.find((p) => p.t === 'Major' && plain(p.n) === m[2] && /Bachelor of Computer Science/.test(p.n) && /Joint/.test(p.n));
    if (!k || !as || list.some((p) => p.s === k.s)) continue;
    const plan = { ...structuredClone(as), s: k.s, n: k.n, f: k.f, fi: k.fi, c: k.c, src: pg.url };
    for (const x of ['cant', 'seq', 'co', 're', 'solo', 'cn']) delete plan[x];
    const slugs = new Set([...list.map((p) => p.s), k.s]);
    if (k.cant?.some((x) => slugs.has(x))) plan.cant = k.cant.filter((x) => slugs.has(x));
    if (k.co) plan.co = 1;
    list.push(plan);
    from(plan, as.src);
    added.push(k.s);
  }
  return added;
}
