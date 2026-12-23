// What Quest gives a student about themselves, read on their own device: the class schedule copied from its page (for
// /timetable/) and the unofficial transcript (for Pathways; pdf.js gets the words out of the file). Only courses,
// terms, class numbers and grades are read. Names and student numbers aren't, and nothing is sent anywhere.

const SEASON = { Winter: 1, Spring: 5, Fall: 9 };
/** "Fall", 2026 → '1269'. */
export const termId = (season, year) => String((Number(year) - 1900) * 10 + SEASON[season]);
const after = (t) => String(Number(t) + (String(t).endsWith('9') ? 2 : 4));

const COMPONENT = 'LEC|SEM|STU|LAB|TUT|TST|PRA|PRJ|CLN|RDG|ESS|WRK|FLD|DIS|OLN|WSP|ORL|THE';

/**
 * A class schedule copied from Quest, off either page that has it: My Class Schedule ("CS 136 - Elementary Algorithm
 * Design", then 5718, 001, LEC) or the one under Enroll ("CS 136-001", then (5718)). A class that was dropped is left
 * out. A room ("MC 4045") or a date isn't a class number: that one is in brackets, on its own, or before "001 LEC".
 * → {term: '1271' or null, courses: [{code, classes: [5718, …]}]}
 */
export function readSchedule(text) {
  const t = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  const when = /\b(Fall|Winter|Spring)\s+(20\d{2})\b/.exec(t);
  const at = [...t.matchAll(/^[ \t]*([A-Z]{2,8}) +(\d{1,3}[A-Z]{0,2})(?: +- +\S|-\d{3}\b)/gm)];
  const by = new Map();
  at.forEach((m, i) => {
    const part = t.slice(m.index + m[0].length, at[i + 1]?.index ?? t.length);
    if (/\bDropped\b/.test(part) && !/\b(?:Enrolled|Wait)/.test(part)) return;
    const code = m[1] + m[2];
    if (!by.has(code)) by.set(code, new Set());
    const own = new RegExp(`\\((\\d{4,5})\\)|^[ \\t]*(\\d{4,5})[ \\t]*$|\\b(\\d{4,5})\\s+\\d{3}\\s+(?:${COMPONENT})\\b`, 'gm');
    for (const x of part.matchAll(own)) by.get(code).add(Number(x[1] ?? x[2] ?? x[3]));
  });
  return { term: when ? termId(when[1], when[2]) : null, courses: [...by].map(([code, set]) => ({ code, classes: [...set] })) };
}

/**
 * An unofficial transcript's words, a line of it to a line.
 *   "Fall 2024" on its own starts a term; its next lines say the program, the level and "Co-op Work Term";
 *   "CS  135  Designing Functional Programs  0.50  0.50  85": attempted, earned and the grade;
 *   "CS  136  Elementary Algorithm Design": still being taken;
 *   "ECON  101  Introduction to Microeconomics  0.50": one number, a credit from somewhere else.
 * The advisor's notes under a term ("CS 137=CS 135, ECE 105=PHYS 121") start with a course too, and aren't one.
 * → {terms: [{term, level, work, courses: [{code, grade}]}], credits: [code], program}. grade: as printed, or null.
 */
export function readTranscript(text) {
  const out = { terms: [], credits: [], program: '' };
  let now = null;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    let m = /^(Fall|Winter|Spring) (\d{4})$/.exec(line);
    if (m) {
      const term = termId(m[1], m[2]);
      now = out.terms.find((x) => x.term === term);
      if (!now) out.terms.push((now = { term, level: '', work: false, courses: [] }));
      continue;
    }
    if ((m = /^Program: ?(.+)$/.exec(line))) {
      out.program = m[1];
      continue;
    }
    if (now && (m = /^Level: ?(\w{1,4})\b/.exec(line))) {
      now.level = m[1];
      now.work = /Form Of Study: ?Co-?op/i.test(line);
      continue;
    }
    m = /^([A-Z]{2,8}) (\d{1,3}[A-Z]{0,2})(?: (.*))?$/.exec(line);
    if (!m || /[=+]/.test(m[3] ?? '')) continue;
    const code = m[1] + m[2];
    const rest = m[3] ?? '';
    const taken = /(?:^| )\d{1,2}\.\d{2} \d{1,2}\.\d{2}(?: (\S{1,3}))?$/.exec(rest);
    if (!now || (!taken && /(?:^| )\d{1,2}\.\d{2}$/.test(rest))) out.credits.push(code);
    else now.courses.push({ code, grade: taken?.[1] ?? null });
  }
  out.terms.sort((a, b) => Number(a.term) - Number(b.term));
  out.credits = [...new Set(out.credits)];
  return out;
}

/**
 * A transcript's terms as rows, a term each from the Fall on or before the first (a year's calendar goes by its Fall)
 * to the last: 's' study, 'c' co-op work term, 'o' off. A course withdrawn from is left out, and so is "COOP 1": the
 * row is that. → {start, rows: [{term, k, courses}], withdrawn: [code]}
 */
export function transcriptRows(t) {
  if (!t.terms.length) return { start: null, rows: [], withdrawn: [] };
  const first = t.terms[0].term;
  const start = first.endsWith('9') ? first : `${Number(first.slice(0, 3)) - 1}9`;
  const by = new Map(t.terms.map((x) => [x.term, x]));
  const withdrawn = [];
  const rows = [];
  for (let term = start; Number(term) <= Number(t.terms.at(-1).term); term = after(term)) {
    const x = by.get(term);
    const courses = (x?.courses ?? []).filter((c) => {
      if (c.grade === 'WD') withdrawn.push(c.code);
      return c.grade !== 'WD' && !/^COOP\d/.test(c.code);
    });
    rows.push({ term, k: x ? (x.work ? 'c' : 's') : 'o', courses });
  }
  return { start, rows, withdrawn };
}
