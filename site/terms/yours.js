// "Yours", on a term's list of courses: what someone's saved degree plan (Pathways) and timetable say about each one.
// Both stay in this browser; nothing here is sent anywhere. Read only when one of these filters is first used, since
// the calendar's rules are a third of a megabyte.
const KEY = 'uwloo.pathways';
const TYPES = ['Major', 'Minor', 'Specialization', 'Option', 'Diploma', 'Certificate', 'Degree Requirements'];

const stored = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};
/** Whether there's a degree plan here with courses in it, and whether it has a plan (a major, say) picked. */
export function hasPlan() {
  const s = stored();
  if (s?.v !== 1 || !Array.isArray(s.rows)) return null;
  const courses = s.rows.some((r) => r?.c?.some(Boolean)) || (s.pre ?? []).length > 0;
  const plans = Array.isArray(s.plans) && s.plans.length > 0;
  return courses || plans ? { courses, plans } : null;
}

const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));

/** The majors, minors and the rest picked in Pathways, and the calendar they go by: {y, p}, or null. */
export function plansPicked() {
  const s = stored();
  const p = Array.isArray(s?.plans) ? s.plans.filter((x) => typeof x === 'string' && !/^degree-reqs-/.test(x)) : [];
  if (!p.length) return null;
  const start = /^1\d\d[159]$/.test(s.start ?? '') ? s.start : null;
  return { y: Number.isInteger(s.cal) && s.cal ? s.cal : start ? 1900 + Number(start.slice(0, 3)) - (start.endsWith('9') ? 0 : 1) : 0, p };
}

/**
 * What the degree plan says about one term: {taken, ready, counts}, Sets of codes.
 *   taken: in the grid, in any term, or a credit you came in with
 *   ready: not in the grid, its prerequisites met by what's there before that term, and neither closed to your plans nor
 *   ruled out by something you've taken
 *   counts: it could still meet something one of your plans asks for
 *   planned: Map code → {units, row}, the grid's courses, for site/terms/program.js
 */
export async function degree(term, v = '') {
  const [E, K, data] = await Promise.all([import(`/pathways/engine.js?v=${v}`), import(`/pathways/credits.js?v=${v}`), json(`/pathways/data.json?v=${v}`)]);
  return read(E, K, data, E.cleanState(stored(), { slots: 7, types: TYPES }), term, (file) => json(`${file}?v=${v}`));
}

/** The work of it, apart from the browser, for the tests. year(file) → that year's plans. */
export async function read(E, K, data, state, term, year) {
  const none = { taken: new Set(), ready: new Set(), counts: new Set(), planned: new Map() };
  if (!state) return none;
  const C = data.courses;
  const start = state.start ?? `${Number(String(data.term).slice(0, 3)) - (String(data.term).endsWith('9') ? 0 : 1)}9`;
  // The rules of the year they started (its Fall's), or of a later calendar they follow.
  const began = 1900 + Number(start.slice(0, 3)) - (start.endsWith('9') ? 0 : 1);
  const years = (data.years ?? []).map((y) => y.year).sort((a, b) => a - b);
  const base = years.filter((y) => y <= began).at(-1) ?? years[0] ?? data.year;
  const follow = state.cal > base && years.includes(state.cal) ? state.cal : base;
  let programs = data.programs;
  const info = (data.years ?? []).find((y) => y.year === follow);
  if (info?.file) {
    const got = await year(info.file).catch(() => null);
    if (got) {
      programs = got.programs;
      for (const [code, row] of Object.entries(got.courses ?? {})) C[code] ??= row;
    }
  }
  const gone = E.leavers(data.ch ?? {}, (c) => Boolean(C[c] && !C[c][7]));
  for (const p of programs) if (state.plans.includes(p.s)) E.codesToday(p, gone, C);
  const plans = state.plans.map((s) => programs.find((p) => p.s === s)).filter(Boolean);

  const planned = new Map();
  const before = new Map();
  const taken = new Set();
  const put = (code, row, early) => {
    const value = { units: C[code]?.[1] ?? 0.5, row };
    if (E.isPlaceholder(code)) {
      E.addPlanned(planned, code, { units: 0.5, row });
      if (early) E.addPlanned(before, code, { units: 0.5, row });
      return;
    }
    planned.set(code, value);
    taken.add(code);
    if (early) before.set(code, value);
  };
  const major = plans.find((p) => p.t === 'Major') ?? null;
  const held = new Set();
  for (const e of state.pre ?? []) {
    const exam = e.x ? K.examOf(e.x) : null;
    const codes = exam ? K.creditFor(exam, { faculty: E.homeFaculty(major), program: major?.n ?? '', requires: () => false }, held).codes : e.c ? [e.c] : [];
    for (const c of codes) {
      held.add(c);
      put(c, -1, true);
    }
  }
  const failed = (g) => (typeof g === 'number' ? g < 50 : ['WD', 'WF', 'NCR', 'DNW', 'FTC', 'AEG', 'NMR'].includes(g));
  let t = start;
  let at = -1;
  const kind = { s: 'study', c: 'coop', o: 'off' };
  state.rows.forEach((r, i) => {
    if (t === term) at = i;
    if (r.k !== 'o') r.c.forEach((code, j) => code && !(failed(r.g?.[j]) && !r.o?.[j]?.s) && put(E.baseCode(code), i, Number(t) < Number(term)));
    t = E.nextTerm(t);
  });
  // "Counts as" overrides make two codes one course.
  const pairs = state.rows.flatMap((r) => Object.entries(r.o ?? {}).filter(([j, o]) => o.a && r.c[j] && C[o.a]).map(([j, o]) => [r.c[j], o.a]));
  const courses = E.aliasCourses(C, pairs);
  const equiv = E.equivOf(courses);
  const levels = E.levels(state.rows.map((r) => ({ kind: kind[r.k] })));
  const level = (at >= 0 ? levels.slice(0, at + 1) : levels).filter(Boolean).at(-1) ?? '1A';

  const ctx = Object.assign(
    plans.map((p) => ({ code: p.c, faculty: p.f, name: p.n, type: p.t })),
    { codes: [...new Set(data.programs.flatMap((p) => [p.c, String(p.n ?? '').replace(/\s*\([^()]*\)\s*$/, '')]).filter(Boolean))] },
  );
  ctx.own = new Set(plans.flatMap((p) => [...E.namedOutright(E.forPlans(p, plans), C, ctx)]));
  let ready = new Set();
  for (const [code, c] of Object.entries(courses)) {
    if (c[7] || E.isPlaceholder(code) || taken.has(code)) continue;
    if (plans.length && (E.closedTo(code, courses, ctx).length || E.barred(code, courses, ctx))) continue;
    // (Nor one that something already taken rules out: the calendar lists it as an antirequisite.)
    if ([...before.keys()].some((x) => E.antiLists(code, x, courses))) continue;
    if (E.holds(Array.isArray(c[2]) ? c[2] : [], before, E.ownCtx(code, { equiv, plans: ctx, level })) !== false) ready.add(code);
  }
  // What has to be taken with it: done, in the grid that term, or something that could go in beside it (CS 348 with
  // CS 240, once CS 240 itself can be taken).
  for (let again = true; again; ) {
    const beside = new Map([...before, ...[...planned].filter(([, x]) => x.row === at), ...[...ready].map((c) => [c, { units: courses[c][1], row: at }])]);
    const left = [...ready].filter((code) => E.holds(Array.isArray(courses[code][3]) ? courses[code][3] : [], new Map([...beside].filter(([x]) => x !== code)), E.ownCtx(code, { equiv, plans: ctx, level })) !== false);
    again = left.length < ready.size;
    ready = new Set(left);
  }
  const counts = new Set();
  if (plans.length) {
    const asPicked = plans.map((p) => E.forPlans(p, plans));
    const { avail } = E.evaluateAll(asPicked, planned, { ticked: new Set(state.ticked), courses, faculty: data.sf ?? {} });
    const waive = E.waiversOf(asPicked);
    asPicked.forEach((p, k) => {
      for (const pool of E.pools(p, planned, { courses, equiv, avail: avail[k], faculty: data.sf ?? {}, waive })) for (const c of pool.codes) for (const x of [c, ...(courses[c]?.[6] ?? [])]) counts.add(x);
    });
    for (const c of taken) counts.delete(c);
  }
  return { taken, ready, counts, planned };
}

/**
 * Which courses fit around a term's saved timetable: at least one way to take each with everything already in it.
 * codes: the ones in it; step(done, of) says how far along it is (it gives the page a turn between batches).
 */
export async function timetable(term, codes, v = '', step = () => {}) {
  const [S, data] = await Promise.all([import(`/timetable/solve.js?v=${v}`), json(`/timetable/${term}.json?v=${v}`)]);
  const build = (prefs) => codes.filter((c) => data.c[c]).map((c) => S.buildCourse(c, data.c[c], data, prefs)).filter((c) => !c.problem);
  let mine = build(S.DEFAULTS);
  // (Yours may only fit with a full section in it, as the Timetable shows it then.)
  if (mine.length && !S.solve(mine, S.DEFAULTS, { keep: 1, budget: 300_000, ms: 800 }).schedules.length) mine = build({ ...S.DEFAULTS, skipFull: false });
  const out = new Set();
  const all = Object.keys(data.c).filter((c) => !codes.includes(c));
  let since = Date.now();
  for (let i = 0; i < all.length; i++) {
    const c = S.buildCourse(all[i], data.c[all[i]], data, S.DEFAULTS);
    if (!c.problem && S.solve([...mine, c], S.DEFAULTS, { keep: 1, budget: 60_000, ms: 60 }).schedules.length) out.add(all[i]);
    if (Date.now() - since > 40) {
      step(i + 1, all.length);
      await new Promise((r) => setTimeout(r));
      since = Date.now();
    }
  }
  return out;
}
