// Credits coming in: what Waterloo gives for AP, IB, A Level and CAPE results, from its Transfer credits pages
// (uwaterloo.ca/future-students/admissions, read November 2026), and how much of it each faculty takes. A credit
// is a course you don't take at Waterloo: it counts toward your plans and as a prerequisite, with no grade and
// nothing in your averages. "1XX" is an unspecified first-year credit in a subject (ECON 1XX): it counts as a
// course in that subject and toward your total, but not as a course a plan names (ECON 101). What a result gives
// depends on your program: Mathematics gives nothing for AP Calculus AB, Statistics or Computer Science;
// Engineering gives no first-year exemptions at all; Science holds back physics and chemistry credit from the
// programs that take PHYS 121 or CHEM 121 and 125. Pathways shows these in the grid's "Before 1A" row.
//
// Each exam: [name, what most students get, {math, mathMin, sciMin, sciUnless, mp, min, twice, k}]
//   math: what Faculty of Mathematics students get instead ('' for nothing), Computing and Financial Management too
//   mathMin, sciMin, min: a higher result it takes there (or for everyone)
//   sciUnless: no credit in a Science program that requires one of these courses
//   mp: what Mathematical Physics (BSc) gets instead
//   twice: what it gives when another result already gave the same course (CAPE Literatures in English, both units)
//   k: other words people type for it

const UW = 'https://uwaterloo.ca/future-students/admissions';
export const SYSTEMS = {
  AP: { name: 'AP', long: 'Advanced Placement', min: 'a 4 or 5', url: `${UW}/ap-transfer-credit` },
  IB: { name: 'IB', long: 'International Baccalaureate (Higher Level)', min: 'a 5 or more at Higher Level', url: `${UW}/ib-transfer-credits`, tail: ' HL' },
  AL: { name: 'A Level', long: 'Advanced Level (A Level)', min: 'a B or better', url: `${UW}/a-levels-transfer` },
  CAPE: { name: 'CAPE', long: 'Caribbean Advanced Proficiency Examination', min: 'a grade of 1 or 2', url: `${UW}/cape-transfer-credits` },
};
export const TRANSFER_URL = `${UW}/transfer-credits`;
export const OTHER_URL = 'https://uwaterloo.ca/future-students/transfer-students/transfer-credit-university-college';
/** A faculty's own page on credits coming in, where it has one. */
export const FACULTY_URL = { Mathematics: 'https://uwaterloo.ca/new-math-students/transfer-credits' };

const CHEM = 'CHEM120 CHEM120L CHEM123 CHEM123L';
const NO_CHEM = 'CHEM121 CHEM121L CHEM125 CHEM125L';
const NO_PHYS = 'PHYS121 PHYS121L';
const TABLES = {
  AP: [
    ['African American Studies', 'ENGL1XX'],
    ['Art 2-D and Design', 'FINE1XX', { k: '2d studio' }],
    ['Art 3-D and Design', 'FINE1XX', { k: '3d studio' }],
    ['Art Drawing', 'FINE1XX', { k: 'studio' }],
    ['Art History', 'FINE1XX'],
    ['Biology', 'BIOL239 BIOL130L'],
    ['Calculus AB', 'MATH127', { math: '', sciMin: 'a 5', mp: '' }],
    ['Calculus BC', 'MATH127', { math: 'MATH137', mathMin: 'a 5', sciMin: 'a 5' }],
    ['Chemistry', CHEM, { sciUnless: NO_CHEM }],
    ['Chinese Language and Culture', 'CHINA1XX', { k: 'mandarin' }],
    ['Computer Science A', 'CS1XX', { math: '', k: 'cs csa java' }],
    ['Computer Science Principles', 'CS1XX', { math: '', k: 'cs csp' }],
    ['English Language and Composition', 'ENGL1XX', { k: 'lang' }],
    ['English Literature and Composition', 'ENGL1XX', { k: 'lit' }],
    ['Environmental Science', 'GEOG1XX', { k: 'apes' }],
    ['European History', 'HIST1XX', { k: 'euro' }],
    ['French Language', 'FR1XX'],
    ['German Language', 'GER1XX'],
    ['Government and Politics: Comparative', 'PSCI1XX', { k: 'gov comp' }],
    ['Government and Politics: United States', 'PSCI1XX', { k: 'gov us american' }],
    ['Human Geography', 'GEOG101', { k: 'hug' }],
    ['Italian Language and Culture', 'ITAL1XX'],
    ['Japanese Language and Culture', 'JAPAN1XX'],
    ['Latin', 'LAT101'],
    ['Macroeconomics', 'ECON1XX', { k: 'macro econ economics' }],
    ['Microeconomics', 'ECON1XX', { k: 'micro econ economics' }],
    ['Music Theory', ''],
    ['Physics 1', 'PHYS1XX', { sciUnless: NO_PHYS }],
    ['Physics 2', 'PHYS1XX', { sciUnless: NO_PHYS }],
    ['Physics C: Electricity and Magnetism', 'PHYS1XX', { sciUnless: NO_PHYS, k: 'em e&m' }],
    ['Physics C: Mechanics', 'PHYS111', { sciUnless: NO_PHYS, k: 'mech' }],
    ['Precalculus', '', { k: 'pre-calculus precalc' }],
    ['Psychology', 'PSYCH101'],
    ['Spanish Language', 'SPAN1XX'],
    ['Spanish Literature', 'SPAN1XX', { k: 'lit' }],
    ['Statistics', 'STAT202', { math: '', k: 'stats' }],
    ['United States History', 'HIST1XX', { k: 'us apush american' }],
    ['World History', 'HIST1XX'],
  ],
  IB: [
    ['Analysis and Approaches', '', { k: 'math mathematics aa' }],
    ['Applications and Interpretations', '', { k: 'math mathematics ai' }],
    ['Arabic', 'LANG1XX'],
    ['Biology', 'BIOL239 BIOL130L'],
    ['Business and Management', 'BUS1XX'],
    ['Cantonese', 'LANG1XX'],
    ['Chemistry', CHEM, { sciUnless: NO_CHEM }],
    ['Chinese', 'CHINA1XX'],
    ['Classical Greek', 'GRK101 GRK102'],
    ['Classical Latin', 'LAT101 LAT102'],
    ['Computer Science', 'CS1XX', { math: '', k: 'cs' }],
    ['Dance', 'THPERF1XX'],
    ['Design Technology', ''],
    ['Dutch', 'DUTCH1XX'],
    ['Economics', 'ECON1XX', { k: 'econ' }],
    ['English A', 'ENGL1XX', { k: 'literature language' }],
    ['Environmental Systems', '', { k: 'ess societies' }],
    ['Film', 'FINE2XX'],
    ['French', 'FR1XX'],
    ['Geography', 'GEOG101'],
    ['German', 'GER1XX'],
    ['Global Politics', 'PSCI1XX'],
    ['Hebrew', 'LANG1XX'],
    ['Hindi', 'LANG1XX'],
    ['History', 'HIST1XX'],
    ['Information Technology in a Global Society', '', { k: 'itgs' }],
    ['Islamic History', 'RS1XX'],
    ['Italian', 'ITAL1XX'],
    ['Japanese', 'JAPAN1XX'],
    ['Korean', 'KOREA1XX'],
    ['Mandarin', 'LANG1XX'],
    ['Music', ''],
    ['Philosophy', 'PHIL1XX'],
    ['Physics', ''],
    ['Psychology', 'PSYCH101 PSYCH1XX'],
    ['Social and Cultural Anthropology', ''],
    ['Spanish', 'SPAN1XX'],
    ['Sports, Exercise and Health Science', 'KIN1XX', { k: 'sehs' }],
    ['Theatre', 'THPERF1XX'],
    ['Visual Art', 'FINE1XX', { k: 'arts' }],
    ['Theory of Knowledge and Extended Essay', 'PHIL1XX', { min: 'a B in both', k: 'tok ee', core: 1 }],
  ],
  AL: [
    ['Accounting', 'AFM1XX'],
    ['Arabic', 'LANG1XX'],
    ['Art and Design', 'FINE1XX', { k: 'arts' }],
    ['Biology', 'BIOL130L BIOL239', { k: 'biological sciences' }],
    ['Business', 'BUS1XX'],
    ['Chemistry', CHEM, { sciUnless: NO_CHEM }],
    ['Chinese', 'CHINA1XX'],
    ['Computer Science', 'CS1XX', { math: '', k: 'cs' }],
    ['Economics', 'ECON1XX', { k: 'econ' }],
    ['English', 'ENGL1XX'],
    ['French', 'FR1XX'],
    ['Further Mathematics', '', { k: 'math maths' }],
    ['Geography', 'GEOG101 GEOG102'],
    ['Government and Politics', 'PSCI1XX'],
    ['Greek', 'GRK101 GRK102'],
    ['History', 'HIST1XX'],
    ['Information Technology', 'CS1XX', { math: '', k: 'it' }],
    ['Law', 'LS1XX'],
    ['Mathematics', 'MATH127', { math: 'MATH1XX', mp: 'MATH1XX', min: 'an A', k: 'math maths pure' }],
    ['Media Studies', 'GBDA101'],
    ['Physical Education', 'KIN104', { k: 'pe' }],
    ['Physics', 'PHYS111 PHYS1XX', { sciUnless: NO_PHYS }],
    ['Psychology', 'PSYCH1XX'],
    ['Sociology', 'SOC101'],
    ['Spanish', 'SPAN101'],
    ['Urdu', 'LANG1XX'],
  ],
  CAPE: [
    ['Accounting Unit 1', 'AFM1XX'],
    ['Accounting Unit 2', 'AFM1XX'],
    ['Applied Mathematics Unit 1', '', { k: 'math' }],
    ['Applied Mathematics Unit 2', '', { k: 'math' }],
    ['Art and Design Unit 1', 'FINE1XX', { k: 'arts' }],
    ['Art and Design Unit 2', 'FINE1XX', { k: 'arts' }],
    ['Biology Unit 1', 'BIOL130 BIOL1XX', { k: 'biological sciences' }],
    ['Biology Unit 2', 'BIOL239 BIOL130L', { k: 'biological sciences' }],
    ['Chemistry Unit 1', ''],
    ['Chemistry Unit 2', ''],
    ['Computer Science Unit 1', 'CS1XX', { math: '', k: 'cs' }],
    ['Computer Science Unit 2', 'CS1XX', { math: '', k: 'cs' }],
    ['Digital Media Unit 1', 'GBDA1XX'],
    ['Digital Media Unit 2', 'GBDA2XX'],
    ['Economics Unit 1', 'ECON1XX', { k: 'econ' }],
    ['Economics Unit 2', 'ECON1XX', { k: 'econ' }],
    ['Entrepreneurship Unit 1', 'MGMT220'],
    ['Entrepreneurship Unit 2', 'MGMT2XX'],
    ['Environmental Science Unit 1', 'ENVS1XX'],
    ['Environmental Science Unit 2', 'ENVS195'],
    ['French Unit 1', 'FR1XX'],
    ['French Unit 2', 'FR1XX'],
    ['Geography Unit 1', 'GEOG101'],
    ['Geography Unit 2', 'GEOG102'],
    ['History Unit 1', 'HIST1XX'],
    ['History Unit 2', 'HIST1XX'],
    ['Information Technology Unit 1', 'CS1XX', { math: '', k: 'it' }],
    ['Information Technology Unit 2', 'CS1XX', { math: '', k: 'it' }],
    ['Law Unit 1', 'LS1XX'],
    ['Law Unit 2', 'LS1XX'],
    ['Literatures in English Unit 1', 'ENGL101A', { twice: 'ENGL1XX', k: 'literature' }],
    ['Literatures in English Unit 2', 'ENGL101A', { twice: 'ENGL1XX', k: 'literature' }],
    ['Management of Business Unit 1', 'BUS1XX'],
    ['Management of Business Unit 2', 'BUS1XX'],
    ['Physics Unit 1', ''],
    ['Physics Unit 2', ''],
    ['Pure Mathematics Unit 1', 'MATH127', { math: 'MATH137', mp: 'MATH137', k: 'math maths' }],
    ['Pure Mathematics Unit 2', 'MATH128', { math: 'MATH138', mp: 'MATH138', k: 'math maths' }],
    ['Sociology Unit 1', 'SOC101'],
    ['Sociology Unit 2', 'SOC1XX'],
    ['Spanish Unit 1', 'SPAN1XX'],
    ['Spanish Unit 2', 'SPAN101'],
  ],
};

const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const list = (s) => (s ? s.split(' ') : []);
/** Every result Waterloo's pages list: {id, sys, name, label, give, …}. label: "AP Calculus BC", "IB Chemistry HL". */
export const EXAMS = Object.entries(TABLES).flatMap(([sys, rows]) =>
  rows.map(([name, give, o = {}]) => ({ id: `${sys}:${slug(name)}`, sys, name, label: `${SYSTEMS[sys].name} ${name}${o.core ? '' : SYSTEMS[sys].tail ?? ''}`, give: list(give), ...o })),
);
const BY_ID = new Map(EXAMS.map((x) => [x.id, x]));
export const examOf = (id) => BY_ID.get(id) ?? null;

/**
 * What one result gives a student. who: {faculty: the faculty whose rules they go by ('' if no program is picked),
 * program: their major's name, requires: (codes) => whether their program requires one of them}; held: codes other
 * results already gave. → {codes, none: why not (or ''), min: the result it takes, note}
 */
export function creditFor(exam, who = {}, held = new Set()) {
  const sys = SYSTEMS[exam.sys];
  const f = who.faculty ?? '';
  const program = String(who.program ?? '');
  let codes = exam.give;
  let min = exam.min ?? sys.min;
  let note = '';
  if (f === 'Engineering') {
    // One elective credit at most for Architecture; nothing for the BASc and BSE programs.
    if (/Architectur(?:e|al Studies)/.test(program) && !/Architectural Engineering/.test(program)) return { codes: exam.give.length ? ['ELECTIVE'] : [], none: exam.give.length ? '' : 'Waterloo gives no credit for it', min, note: 'Architecture takes one result, as an elective (0.5 units)' };
    return { codes: [], none: 'Engineering gives no first-year exemptions for it: every engineering student takes the full first year', min, note: '' };
  }
  if (f === 'Mathematics' && exam.math != null) {
    codes = list(exam.math);
    if (!codes.length) return { codes, none: 'the Faculty of Mathematics gives no credit for it', min, note: '' };
    if (exam.mathMin) min = exam.mathMin;
  }
  if (f === 'Science') {
    if (exam.mp != null && /Mathematical Physics/.test(program)) {
      codes = list(exam.mp);
      if (!codes.length) return { codes, none: 'Mathematical Physics gives no credit for it', min, note: '' };
    }
    if (exam.sciMin) min = exam.sciMin;
    if (exam.sciUnless && who.requires?.(list(exam.sciUnless))) return { codes: [], none: `Science gives no credit for it in a program that takes ${list(exam.sciUnless).map(spaced).join(', ').replace(/, ([^,]*)$/, ' or $1')}`, min, note: '' };
  }
  if (!codes.length) return { codes, none: 'Waterloo gives no credit for it', min, note: '' };
  // The same course from two results (both units of CAPE Literatures in English): the second gives its other credit.
  if (exam.twice && codes.some((c) => held.has(c))) codes = list(exam.twice);
  if (f === 'Mathematics' && codes.some((c) => /^MATH/.test(c))) note = 'Mathematics suggests declining math credits and starting with MATH 137 at Waterloo';
  return { codes, none: '', min, note };
}
const spaced = (c) => c.replace(/^([A-Z]+?)(\d)/, '$1 $2');

/**
 * The most credit from these results a program takes, in units. → {units, text} (units null: no program picked).
 */
export function creditCap(who = {}) {
  const f = who.faculty ?? '';
  const program = String(who.program ?? '');
  if (f === 'Engineering') return /Architectur(?:e|al Studies)/.test(program) && !/Architectural Engineering/.test(program) ? { units: 0.5, text: 'Architecture takes one elective credit (0.5 units)' } : { units: 0, text: 'Engineering gives no first-year exemptions' };
  if (f === 'Mathematics') return { units: 1.5, text: 'Mathematics takes 1.5 units at most (three courses), with no exceptions' };
  if (f === 'Science') return { units: 3, text: 'Science takes 3.0 units at most' };
  if (f === 'Health') return /Recreation|Leisure|Tourism|Sport/.test(program) ? { units: 4, text: 'Recreation and Leisure Studies takes 4.0 units at most' } : { units: 3, text: 'Health Sciences, Kinesiology and Public Health take 3.0 units at most' };
  if (f === 'Environment') return /Planning/.test(program) ? { units: 1, text: 'Planning takes 1.0 unit at most' } : { units: 4, text: 'Environment takes 4.0 units at most (2.0 for IB courses without the full Diploma)' };
  if (f === 'Arts') {
    if (/Accounting and Financial Management|Sustainability and Financial Management/.test(program)) return { units: 2, text: `${/Sustainability/.test(program) ? 'Sustainability' : 'Accounting'} and Financial Management takes 2.0 units at most` };
    if (/Global Business and Digital Arts/.test(program)) return { units: 2.5, text: 'Global Business and Digital Arts takes 2.5 units at most' };
    return { units: 4, text: 'Arts takes 4.0 units at most (2.0 for IB courses without the full Diploma)' };
  }
  return { units: null, text: 'How much counts depends on your program: Mathematics takes 1.5 units, Science 3.0, most of Arts and Environment 4.0, Engineering none' };
}

const SYS_WORDS = { ap: 'AP', ib: 'IB', hl: 'IB', alevel: 'AL', alevels: 'AL', gce: 'AL', cape: 'CAPE' };
const words = (s) => String(s ?? '').toLowerCase().replace(/\ba[\s-]*levels?\b/g, 'alevel').replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
const SMALL = new Set(['and', 'in', 'a', 'the', 'of', 'unit', 'level', 'higher']);
/**
 * The results a few typed words could mean ("ap calc bc", "ib chem", "a level maths", "cape pure math 2"), best
 * first. A system's name alone lists all of that system's.
 */
export function findCredits(text, max = 8) {
  const typed = words(text);
  const sys = new Set(typed.map((w) => SYS_WORDS[w]).filter(Boolean));
  const rest = typed.filter((w) => !SYS_WORDS[w] && !SMALL.has(w));
  if (!sys.size && !rest.length) return [];
  const hits = [];
  for (const x of EXAMS) {
    if (sys.size && !sys.has(x.sys)) continue;
    const name = words(x.name);
    const extra = words(x.k);
    let score = 0;
    const ok = rest.every((w) => {
      const exact = name.includes(w);
      const start = name.some((n) => n.startsWith(w));
      const alias = extra.some((n) => n === w || (w.length > 2 && n.startsWith(w)));
      if (!exact && !start && !alias) return false;
      score += exact ? 3 : start ? 2 : 1;
      return true;
    });
    if (!ok) continue;
    // Fewer words left over in its name: the closer match ("ap physics 1" before "ap physics c").
    hits.push({ x, score: score * 10 - name.filter((n) => !SMALL.has(n)).length + (sys.size ? 0 : ['AP', 'IB', 'AL', 'CAPE'].indexOf(x.sys) * -0.1) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, max).map((h) => h.x);
}
