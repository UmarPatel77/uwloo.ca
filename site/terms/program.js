// "Your program", on a term's list of courses (/2627w/): what one person's own major, minor or option still lets them
// choose, each as a filter: an Arts major's five breadth areas, Public Health's two, an engineer's List C, "3 from
// Technical Electives List 2". From the calendar of the year they started, by the code Pathways checks plans with, so
// a rule means the same thing in both. Read (a third of a megabyte) when someone first looks for their program.
const KEY = 'uwloo.program';
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
export const MOST = 4;

/** What was picked here last: {y: the calendar's year, p: [plans' slugs]}, or null. */
export function saved() {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const p = Array.isArray(x?.p) ? x.p.filter((q) => SLUG.test(q)).slice(0, MOST) : [];
    return p.length ? { y: Number.isInteger(x.y) ? x.y : 0, p } : null;
  } catch {
    return null;
  }
}
export function save(x) {
  try {
    if (x?.p?.length) localStorage.setItem(KEY, JSON.stringify({ y: x.y, p: x.p }));
    else localStorage.removeItem(KEY);
  } catch {
    // A browser that keeps nothing: it still works for this visit, and from the address.
  }
}

const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
let base = null;
const byYear = new Map();
/** One year's plans: {E, year, years: [{year, label}], programs, courses, sf}. The newest calendar for year 0. */
export async function rules(year = 0, v = '') {
  base ??= Promise.all([import(`/pathways/engine.js?v=${v}`), json(`/pathways/data.json?v=${v}`)]);
  let got;
  try {
    got = await base;
  } catch (err) {
    base = null;
    throw err;
  }
  const [E, data] = got;
  const years = [...(data.years ?? [])].sort((a, b) => b.year - a.year);
  const y = years.some((x) => x.year === year) ? year : data.year;
  if (!byYear.has(y)) {
    const info = years.find((x) => x.year === y);
    const file = info?.file ? await json(`${info.file}?v=${v}`) : null;
    byYear.set(y, yearOf(E, data, file));
  }
  return { E, year: y, years: years.map(({ year: a, label }) => ({ year: a, label })), sf: data.sf ?? {}, ...byYear.get(y) };
}
/** A year's plans in today's codes, with the courses they name. file: null for the newest calendar's. */
export function yearOf(E, data, file) {
  const courses = file ? { ...(file.courses ?? {}), ...data.courses } : data.courses;
  const programs = file ? file.programs : data.programs;
  const gone = E.leavers(data.ch ?? {}, (c) => Boolean(courses[c] && !courses[c][7]));
  for (const p of programs) E.codesToday(p, gone, courses);
  return { programs, courses };
}

const RANK = { Major: 0, Specialization: 1, Option: 2, Minor: 3, Diploma: 4, Certificate: 5 };
/** A plan's name in two parts: {s, name: 'Economics', kind: 'BA Honours'}. */
export const nameOf = (E, p) => {
  const x = E.planParts(p);
  return { s: p.s, name: x.name, kind: x.kind };
};
/** The plans what's typed finds, as Pathways' own search does ("afm", "mech eng", "econ minor", "c&o"), majors first. */
export function find(E, programs, q, most = 8) {
  const queries = E.planQueries(q);
  if (!queries.some((t) => t.length)) return [];
  const less = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return programs
    .filter((p) => p.t !== 'Degree Requirements')
    .map((p) => [E.planBest(p, queries), p, nameOf(E, p)])
    .filter(([k]) => k > 0)
    .sort((a, b) => b[0] - a[0] || (RANK[a[1].t] ?? 9) - (RANK[b[1].t] ?? 9) || Number(/General|Joint/.test(a[2].kind)) - Number(/General|Joint/.test(b[2].kind)) || a[2].name.length - b[2].name.length || less(a[2].name, b[2].name))
    .slice(0, most)
    .map((x) => x[2]);
}

const code = (c) => c.replace(/^([A-Z]+)/, '$1 ');
const some = (xs, word) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} ${word} ${xs.at(-1)}`);
/** Headings that say nothing about what's under them. */
const PLAIN_HEADING = /^(?:Required Courses|Additional Requirements|Graduation Requirements|\d[AB] Term|\d[AB]\b.*|Year .*|Fall|Winter|Spring)$/i;

const bare = (h) => h.replace(/^Undergraduate Communication Requirement$/i, 'Communication').replace(/\s+List$/i, '');
/** What one open requirement is called, in a few words: "Social Sciences, not ECON", "3 from Technical Electives, List 2". */
export function labelOf(x) {
  const heads = String(x.where ?? '').split(' › ').filter((h) => h && !PLAIN_HEADING.test(h));
  const list = heads.length > 1 && /^List\b/i.test(heads.at(-1)) ? `${bare(heads.at(-2))}, ${heads.at(-1)}` : bare(heads.at(-1) ?? '');
  if (x.kind === 'choice') {
    if (x.codes.length <= 3) return `${/^Communication/.test(list) ? `${list}: ` : ''}${some(x.codes.map(code), 'or')}`;
    if (list) return /^Communication/.test(list) ? list : `${x.left} from ${list}`;
    return `${x.left} of ${x.codes.slice(0, 2).map(code).join(', ')} and ${x.codes.length - 2} more`;
  }
  const area = /^([A-Z][^:]{2,60}): \d+(?:\.\d+)? units? of /.exec(x.label)?.[1];
  let t = area ?? x.label;
  if (!area) {
    t = t
      .replace(/^Complete (?:(?:an? (?:total|minimum) of(?: at least)?|at least) )?/i, '')
      .replace(/\s*\((?:see Additional Constraints|including any[^)]*|0\.5 unit|1\.0 unit)\)/gi, '')
      .replace(/, in any combination,/gi, '')
      .replace(/ chosen from/gi, ' from')
      .replace(/ additional\b/gi, '')
      .replace(/ units? must be /gi, (m) => (/units/.test(m) ? ' units of ' : ' unit of '))
      .replace(/ from the following options: courses offered by the Faculties of ([^;]*); courses with subject codes /gi, ' from $1, ')
      .replace(/(?:any of )?the following(?: math| language and culture)? subject codes?:? /gi, '')
      .replace(/ from the following Faculties: /gi, ' from ')
      .replace(/ from: /gi, ' from ')
      .replace(/ units? of courses from /gi, (m) => (/units/.test(m) ? ' units from ' : ' unit from '))
      .replace(/(from )?(?:the following (?:lists? of courses|courses|lists?)|the list below|the courses listed below)/gi, list ? `from ${list}` : 'from its list')
      .replace(/, or from /g, ', or ')
      .replace(/[.:]$/, '')
      // Every subject up to eight; past that, three and how many more.
      .replace(/\b([A-Z]{2,8}(?:, (?:or |and )?[A-Z]{2,8}){8,})\b/g, (all) => {
        const s = all.split(/, (?:or |and )?/);
        return `${s.slice(0, 3).join(', ')} and ${s.length - 3} more`;
      });
    // "2 lecture courses", under Natural Science List; "One course from List C", under Complementary Studies Electives.
    if (list && /^\w+ (?:lecture )?courses?$/i.test(t)) t += ` from ${list}`;
    else if (/^Complementary/i.test(list) && /\bLists? [A-Z]\b/.test(t)) t = t.replace(/\b(Lists? [A-Z]\b)/, 'Complementary Studies $1');
    const few = `${x.codes.slice(0, 2).map(code).join(', ')}${x.codes.length > 2 ? ` and ${x.codes.length - 2} more` : ''}`;
    t = t
      .replace(/ from the list of courses above or from its list of approved courses$/, ' from its approved courses')
      .replace(/ of from its list of /, ' of ')
      .replace(/ from its list or subjects$/, ' from its listed subjects')
      .replace(/ from its list or from /, ' from its listed courses, or ')
      .replace(/ from its list$/, `: ${few}`)
      .replace(/ from its list, /, ` from ${few}, `);
    if (t.length > 96) t = `${t.slice(0, 94).replace(/[\s,;]+\S*$/, '')}…`;
  }
  // ("CS340-CS398" as people write it.)
  t = t.replace(/\b([A-Z]{2,8})(\d{3}[A-Z]?)\b/g, '$1 $2').replace(/\b([A-Z]{2,8}) (\d{3})-\1 (\d{3})\b/g, '$1 $2–$3');
  return `${t.replace(/^./, (c) => c.toUpperCase())}${x.full?.length ? `, not ${some(x.full, 'or')}` : ''}`;
}

/**
 * What a set of plans still asks someone to choose, for filters: {plans: [names], degree, lists, named}.
 *   lists: [{id, label, left: courses still to pick, codes: Set, small, group}], breadth and lists first, then choices
 *     of a few; group: "any 4 of these", for areas to choose among.
 *   named: Set of the courses required by name (or as one code of a cross-listed pair) and not taken yet.
 * taken: Map code → {units, row}, someone's own courses; without any, it goes as if the ones required by name were done,
 * since every student of the program takes those: what's left of Social Sciences for an Economics major isn't ECON.
 */
export function listsOf(E, { programs, courses, sf = {} }, slugs, taken = null) {
  const picked = slugs.map((s) => programs.find((p) => p.s === s)).filter(Boolean);
  if (!picked.length) return { plans: [], degree: null, lists: [], named: new Set() };
  const degree = E.degreeReqsFor(picked, programs);
  const all = degree ? [...picked, degree] : picked;
  const plans = all.map((p) => E.forPlans(p, all));
  const equiv = E.equivOf(courses);
  const twins = (c) => [c, ...(equiv.get(c) ?? []), ...(courses[c]?.[6] ?? [])];
  const has = (m, c) => twins(c).some((x) => m.has(x));
  const outright = new Set(plans.flatMap((p) => [...E.namedOutright(p, courses)]));
  const mine = Boolean(taken?.size);
  const have = mine ? taken : new Map([...outright].filter((c) => courses[c]).map((c) => [c, { units: courses[c][1] ?? 0.5, row: 0 }]));
  const { avail } = E.evaluateAll(plans, have, { ticked: new Set(), courses, faculty: sf });
  const waive = E.waiversOf(plans);
  const named = new Set([...outright].filter((c) => !mine || !has(taken, c)).flatMap(twins));
  const out = new Map();
  plans.forEach((p, k) => {
    for (const x of E.pools(p, have, { courses, equiv, avail: avail[k], faculty: sf, waive })) {
      // One course under two codes isn't a choice.
      if (x.kind === 'required' || (x.kind === 'choice' && x.codes.every((c) => twins(x.codes[0]).includes(c)))) {
        for (const c of x.codes) for (const y of twins(c)) named.add(y);
        continue;
      }
      // "4 of these 12 areas": each area is something to look for by itself.
      if (x.parts?.length > 1 && x.parts.length === new Set(x.parts.map((y) => y.label)).size) {
        x.parts.forEach((y, j) => y.codes.length && out.set(`${k}.${x.key}.${j}`, { id: `${k}.${x.key}.${j}`, x: { ...y, kind: 'words', where: x.where, left: 0 }, rank: 0, group: `any ${x.left} of these`, codes: new Set(y.codes.flatMap(twins)) }));
        continue;
      }
      const key = x.codes.join();
      const was = out.get(key);
      if (was) {
        was.x.left += x.left;
        continue;
      }
      const rank = /breadth|humanit|complementary|communication|natural science|ethics/i.test(`${x.where} ${x.label}`) ? 0 : p === plans[k] && x.codes.length > 4 ? (x.kind === 'words' ? 1 : 2) : 3;
      // (Under either code, but not one of a subject that's given all it can: a PSCI course's ECON code.)
      const shut = new RegExp(`^(?:${(x.full ?? []).join('|') || '-'})\\d`);
      out.set(key, { id: `${k}.${x.key}`, x, rank, codes: new Set(x.codes.flatMap(twins).filter((c) => !shut.test(c))) });
    }
  });
  const lists = [...out.values()].sort((a, b) => a.rank - b.rank).map(({ id, x, rank, codes, group = '' }) => ({ id, label: labelOf(x), left: x.left, codes, small: rank === 3, group, first: x.codes }));
  // Several from one heading ("1 from Breadth Courses", six times over) are told apart by what's on them.
  const seen = new Map();
  for (const l of lists) seen.set(l.label, (seen.get(l.label) ?? 0) + 1);
  for (const l of lists) if (seen.get(l.label) > 1) l.label += `: ${l.first.slice(0, 2).map(code).join(', ')}${l.first.length > 2 ? ` and ${l.first.length - 2} more` : ''}`;
  for (const l of lists) delete l.first;
  return { plans: picked.map((p) => nameOf(E, p)), degree: degree ? nameOf(E, degree) : null, lists, named, mine };
}
