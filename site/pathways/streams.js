// Streams: courses a school recommends together that aren't a plan in the calendar (nothing on the transcript),
// for one program and the start years each version applies to. Term by term, the courses to take (one of a few
// where the school gives a choice), what each takes the place of (`instead`), and what it counts as (`sub`, a
// substitution the school allows for a required course). Pathways shows each as a switch under its program; when
// it's on, Fill in courses and Optimal plan put its courses in their terms.
//
// Only the School of Accounting and Finance publishes one: the Analytics Stream (AFM only). Other programs' routes
// into CS and statistics are choices in their own requirements (Geospatial Data Science's "CS 115 or CS 135", a
// minor's "one of ARTS 280, PSYCH 292, STAT 202…"), which Fill in's "CS and STAT where there's a choice" picks.

const SAF = 'https://uwaterloo.ca/school-of-accounting-and-finance';
const AFM = 'h-accounting-and-financial-management';
const NOTES = [
  'Not a specialization: it isn’t on your transcript.',
  'You opt in for 1A (it can’t be joined later) and can leave it at any point.',
  'Ask for CS 115 or CS 135 by mid-June. SAF calls CS 135 extremely challenging; few AFM students should pick it.',
  'SAF suggests it with at least 90% in Grade 12 English and a 92% average in Calculus and Vectors, Advanced Functions and English.',
  'It leads into the Business Analytics, Financial Markets and Financial Leadership specializations.',
];

export const STREAMS = [
  {
    id: 'afm-analytics',
    plan: AFM,
    name: 'Analytics Stream',
    years: [2024, 9999],
    gist: 'Python programming, modelling and data analysis',
    terms: [
      { at: '1A', one: ['CS115', 'CS135'], instead: 'ECON101' },
      { at: '1B', one: ['AFM127'], instead: 'AFM121' },
      { at: '2A', one: ['AFM272'], instead: 'AFM273' },
      { at: '2A', one: ['ECON101'] },
      { at: '2B', one: ['ECON102'] },
    ],
    notes: NOTES,
    // Classes of 2029 and 2030; SAF hasn't posted the stream for later classes yet.
    upTo: 2025,
    url: `${SAF}/programs/undergraduate-programs/analytics-stream-class-2030`,
  },
  {
    id: 'afm-analytics',
    plan: AFM,
    name: 'Analytics Stream',
    years: [2023, 2023],
    gist: 'Python programming, modelling and data analysis',
    // Class of 2028: CS 115 or 135 in place of AFM 112, which it counts as.
    terms: [
      { at: '1A', one: ['CS115', 'CS135'], instead: 'AFM112', sub: 'AFM112' },
      { at: '1B', one: ['AFM127'], instead: 'AFM121' },
      { at: '2A', one: ['AFM272'], instead: 'AFM273' },
    ],
    notes: NOTES.filter((n) => !/Grade 12/.test(n)),
    upTo: 2023,
    url: `${SAF}/sites/default/files/uploads/documents/sequence_courses_class_of_2028.pdf`,
  },
];

/** The streams for these plans and a start year: [{...stream, late}] (late: a start year past the versions posted). */
export function streamsFor(plans, year) {
  const out = [];
  for (const p of plans)
    for (const s of STREAMS) if (s.plan === p.s && year >= s.years[0] && year <= s.years[1] && !out.some((x) => x.id === s.id)) out.push({ ...s, late: year > s.upTo });
  return out;
}
