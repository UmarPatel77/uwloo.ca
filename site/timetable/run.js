// One planner request, the same in the worker and on the page (when workers aren't available): build each
// course's choices, search, and say why when nothing fits. Results carry indexes, not objects, so they can be
// posted between threads: picks are [course index, kind, option index].
export function run(S, term, entries, prefs) {
  const attempt = (p) => {
    const courses = Object.entries(entries).map(([code, entry]) => S.buildCourse(code, entry, term, p));
    const ready = courses.filter((c) => !c.problem);
    return { p, courses, ready, res: ready.length ? S.solve(ready, p) : { schedules: [], complete: true, nodes: 0, all: true } };
  };
  const notesOf = (courses) => courses.flatMap((c) => c.notes.map((n) => [c.code, n]));
  let got = attempt(prefs);
  const notes = notesOf(got.courses);
  // Nothing fits in the sections with room: the full ones count too then, as they do for a course that has no others.
  // So what fits is still shown, and two courses are only said to clash when every section of theirs does.
  const again = prefs.skipFull && got.ready.length > 0 && got.res.complete && !got.res.schedules.length;
  if (again) got = attempt({ ...prefs, skipFull: false });
  const { p, courses, ready, res } = got;
  const why = ready.length && !res.schedules.length && res.complete ? S.explain(ready, p) : null;
  const ix = new Map(courses.map((c, i) => [c.code, i]));
  return {
    problems: courses.filter((c) => c.problem).map((c) => [c.code, c.problem]),
    notes,
    full: Boolean(again && res.schedules.length), // what fits has full sections in it: build with skipFull off
    complete: res.complete,
    all: res.all,
    why,
    schedules: res.schedules.map((s) => ({
      cost: Math.round(s.cost),
      picks: s.picks.map((x) => [ix.get(x.code), x.comp, courses[ix.get(x.code)].opts[x.comp].indexOf(x.opt)]),
    })),
  };
}
