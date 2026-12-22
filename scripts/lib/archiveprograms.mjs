// The 2021–22 to 2023–24 Undergraduate Calendars' program pages (academic-calendar-archive.uwaterloo.ca, read by
// scripts/fetch-archive-programs.mjs into data/archive-programs/), as plans for Pathways' older start years.
//
// A page is a title and nested lists, the same across faculties:
//   • One of            • All of             • Three additional courses chosen from    • 5.0 units distributed as follows:
//     • MATH 237 …        • AFM 101 …          • CO 342 …                                • 1.0 BIOL elective unit, 400-level
// and lines with their own words: "ECON 101, ECON 102, ECON 201", "one of ECON 206, ECON 207", "four additional ECON
// courses at the 200-level or above", "GERON 201/HLTH 201". Each becomes engine.js's nodes: rules ({r, n, c}),
// groups ({g, n, i}) and words ({t, u, nc, subj, rg, min…}, scripts/lib/pathways.mjs's hints). Headings are
// sections; notes, admissions and suggested sequences are left out. A page of specializations ("Specializations
// in Economics", or a major's page with its specializations below it) becomes one plan each.
//
// Plans keep the slugs of the same plans in later calendars ("Honours Economics" is h-economics, "Economics (Bachelor
// of Arts - Honours)" there), so someone's plans carry over when they change their start year.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { averages, degreeProse, facultyKey, hints, termLoad, totalUnits } from './pathways.mjs';
import { find, findAll, norm, parseHtml, textOf } from './requisites.mjs';

export const ARCHIVE_DIR = 'data/archive-programs';

/** The fetched pages, a year a file: [{year: 2021, label: '2021–22', pages: [{url, html}]}], oldest first. */
export async function loadArchivePrograms(dir = ARCHIVE_DIR) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => /^\d{4}-\d{4}\.json\.gz$/.test(f)).sort();
  const out = [];
  for (const f of files) {
    const { pages } = JSON.parse(gunzipSync(await readFile(join(dir, f))).toString('utf8'));
    const year = Number(f.slice(0, 4));
    out.push({ year, label: `${year}–${String(year + 1).slice(2)}`, pages });
  }
  return out;
}

/** A page's own part: from its first heading to the Registrar's address at the foot, without scripts. */
export function mainPart(html) {
  const clean = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, '');
  const start = clean.search(/<h1\b/i);
  const end = clean.search(/Office of the Registrar\s*(<[^>]+>\s*)*University of Waterloo/i);
  return clean.slice(start >= 0 ? start : 0, end > start ? end : undefined).replace(/\s+/g, ' ').trim();
}

const FACULTIES = { ARTS: 'Faculty of Arts', MATH: 'Faculty of Mathematics', SCI: 'Faculty of Science', ENV: 'Faculty of Environment', ENG: 'Faculty of Engineering', HEA: 'Faculty of Health', SOCIAL: 'Faculty of Arts' };
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUMBER = `(\\d+|${Object.keys(NUM).join('|')})`;
const num = (x) => NUM[String(x).toLowerCase()] ?? Number(x);
// Headings whose lists aren't requirements: notes, admissions, suggested sequences, combinations with other plans.
// ("Biomedical Engineering Core and Suggested Elective Curriculum" is the curriculum.)
const SKIP_HEAD = /^notes?\b|further information|admissions?|recommended|^(?!.*\bcore and suggested\b).*suggested|course sequences?$|system of study|honours double majors|arts and business|breadth and depth notes|^co-op|co-operative|^contact|^advisors?\b|^overview$|^about\b|\bfallback provision/i;
// Pages that aren't plans.
const NOT_PLAN = /regulations|overlaps|antirequisites|courses, enrolment|enrolment and grades|^co-operative (system|education)|system of study|^overview of|admission|examinations and (promotion|standings)|^academic plans?$|^list of|^table of|course descriptions|communication requirement|co-op requirements|complementary studies|foundation term|plans with|programs with|^arts and business|applying for|^about /i;

/** The parts of a page: its title and headings, and its content. */
export function readArchivePage(html) {
  const root = parseHtml(html);
  const byId = (id) => find(root, (n) => n.attrs?.id === `ctl00_contentMain_${id}`);
  const content = byId('lblContent');
  return {
    title: norm(textOf(byId('lblPageTitle') ?? { children: [] })),
    group: norm(textOf(byId('lblTopTitle') ?? { children: [] })),
    section: norm(textOf(byId('lblBottomTitle') ?? { children: [] })),
    content: content ? asLists(asParagraphs(content)) : null,
  };
}

/** A blockquote's lines (split at <br>, or its paragraphs) as a list; a blockquote inside is the list under the line
 *  before it. */
function quoteList(q) {
  const items = [];
  let cur = [];
  const flush = () => {
    if (norm(cur.map(textOf).join(''))) items.push({ tag: 'li', attrs: {}, children: cur });
    cur = [];
  };
  for (const c of q.children) {
    if (c.tag === 'br') flush();
    else if (c.tag === 'p' || c.tag === 'div') {
      flush();
      cur = [...c.children];
      flush();
    } else if (c.tag === 'blockquote') {
      flush();
      const sub = quoteList(c);
      if (items.length) items.at(-1).children.push(sub);
      else items.push({ tag: 'li', attrs: {}, children: [sub] });
    } else cur.push(c);
  }
  flush();
  return { tag: 'ul', attrs: {}, children: items };
}
/** A table of courses ("Course | Title") as the list it is, a course a line: its first column. A row that starts with
 *  "or" is another choice for the row above ("MSCI 211" / "or MSCI 311"). null for any other table. */
function courseTable(table) {
  const rows = findAll(table, (n) => n.tag === 'tr').map((tr) => tr.children.filter((x) => x.tag === 'td' || x.tag === 'th').map((x) => norm(textOf(x))));
  if (/^term$/i.test(rows[0]?.[0] ?? '')) return null;
  const isCode = (x) => /^\(?[A-Z]{2,8} ?\d{3}/.test(x ?? '');
  // The Mechatronics Option's: a column a program, each row a course and its equivalents in the others ("ECE 150 |
  // ME 101 | SYDE 121": one of them); and "Group Topic | Courses": one course of each row's.
  const wide = rows.filter((r) => r.length >= 2 && r.every(isCode));
  if (wide.length >= 2 && wide.length >= rows.length - 2) {
    const cellList = (r) => ({ tag: 'ul', attrs: {}, children: r.map((t) => ({ tag: 'li', attrs: {}, children: [{ text: t }] })) });
    return { tag: 'ul', attrs: {}, table: true, children: wide.map((r) => ({ tag: 'li', attrs: {}, children: [{ text: 'One of' }, cellList(r)] })) };
  }
  if (/^group/i.test(rows[0]?.[0] ?? '') && /^courses$/i.test(rows[0]?.[1] ?? '')) {
    return { tag: 'ul', attrs: {}, table: true, children: rows.slice(1).filter((r) => isCode(r[1])).map((r) => ({ tag: 'li', attrs: {}, children: [{ text: `One of ${r[1].replace(/[()]/g, '')}` }] })) };
  }
  const lines = [];
  for (const r of rows) {
    const cell = r[0] ?? '';
    if (/^[A-Z]{2,8} ?\d{3}[A-Z]{0,2}\b/.test(cell)) lines.push(cell);
    else if (/^or\s+[A-Z]{2,8} ?\d{3}/i.test(cell) && lines.length) lines.push(`${lines.pop()} ${cell}`);
  }
  if (lines.length < 2 && !(lines.length === 1 && rows.length <= 2)) return null;
  return { tag: 'ul', attrs: {}, table: true, children: lines.map((t) => ({ tag: 'li', attrs: {}, children: [{ text: t }] })) };
}
/**
 * A paragraph that is the lead of the list right after it: "List 1: One of", "Three additional courses from",
 * "A student must take three additional courses from those listed below:", "The Revolution, War, and Upheaval
 * Specialization requires successful completion of four courses from the following:" → the words that count
 * ("three additional courses from those listed below:"). null when it isn't one: no count, or courses of its own.
 */
export function leadOf(text) {
  const t = norm(text);
  if (!t || t.length > 700 || /\b(?:excluding|except(?: for)?|other than) the following:?$/i.test(t)) return null;
  const { items, ranges } = codesIn(t);
  if (ranges.length) return null;
  const counts = (x) => {
    const k = leadKind(x);
    return Boolean(k && (k.n || k.each || k.units) && !k.sum);
  };
  if (!items.length && t.length < 260 && !/\.\s+[A-Z]/.test(t) && counts(t)) return t;
  // "The first course must be chosen from one of the following:" (the Communication Skills Requirement's lists)
  if (!items.length && /^The (?:first|second) course must be chosen from one of the following:?$/i.test(t)) return 'One of the following:';
  const last = t.split(/(?<=\.)\s+(?=[A-Z])/).at(-1);
  if (codesIn(last).items.length || !/:$|\b(?:from|of|below|following)$/i.test(last)) return null;
  const m = new RegExp(`\\b(?:completion of|complete|take|choose|select)\\s+((?:at least |a minimum of |any |the following )?(?:${NUMBER}|\\d+\\.\\d+)\\b.*)$`, 'i').exec(last);
  // "… requires successful completion of six courses:" over the rules that make up the six is a total, not a choice.
  return m && counts(m[1]) && (/\b(?:from|following|below)\b/i.test(m[1]) || leadKind(m[1]).units) ? m[1] : null;
}
const BLOCK = /^(?:p|div|ul|ol|table|blockquote|h[1-6]|dl|hr|section|article|center|form|tbody|tr|td)$/;
const hasBlock = (n) => (n.children ?? []).some((c) => BLOCK.test(c.tag ?? '') || hasBlock(c));
/**
 * A page's text in paragraphs, whatever its markup: the 2021–22 Mathematics pages put rules in bare text between
 * blockquotes ("One additional CS course from CS 100-CS 146, …<br/><br/>Four additional courses from …") or run two
 * together in one paragraph, a break or two between them.
 */
function asParagraphs(n) {
  if (!n.children || /^(?:p|ul|ol|li|table|blockquote|h[1-6])$/.test(n.tag ?? '') || !hasBlock(n)) return n;
  const out = [];
  let run = [];
  const flush = () => {
    if (norm(run.map(textOf).join(''))) out.push({ tag: 'p', attrs: {}, children: run });
    run = [];
  };
  for (const c of n.children) {
    if (c.tag === 'br') flush();
    else if (!c.tag || (!BLOCK.test(c.tag) && !hasBlock(c))) run.push(c);
    else {
      flush();
      if (c.tag !== 'p') {
        out.push(asParagraphs(c));
        continue;
      }
      // A paragraph with breaks in it: apart at two in a row, or where the next line starts with a count of its own.
      const kids = c.children;
      let line = [];
      const lines = [line];
      for (let i = 0; i < kids.length; i++) {
        if (kids[i].tag !== 'br') {
          line.push(kids[i]);
          continue;
        }
        let j = i + 1;
        while (j < kids.length && isBlank(kids[j])) j++;
        let end = j;
        while (end < kids.length && kids[end].tag !== 'br') end++;
        const next = norm(kids.slice(j, end).map(textOf).join(''));
        if (kids.slice(i + 1, j).some((x) => x.tag === 'br') || REQ_COUNT.test(next)) lines.push((line = []));
        else line.push(kids[i]);
        i = j - 1;
      }
      for (const l of lines) if (l.length) out.push({ ...c, children: l });
    }
  }
  flush();
  n.children = out;
  return n;
}
/** The small raised letters a page marks courses with ("MSCI 211" + C: counts toward List C) aren't part of a code. */
const isMark = (c) => c.tag === 'sup' && !/^(?:st|nd|rd|th)$/i.test(norm(textOf(c)));
const isBlank = (c) => (c.tag ? c.tag === 'br' || (c.tag === 'p' && !norm(textOf(c))) : !norm(c.text ?? ''));
/**
 * Lists as the reader wants them, a lead and what's under it in one item, whatever the page's markup:
 * - the 2021–22 calendar's Mathematics pages put lists in blockquotes, under a paragraph ("<p>One of</p>
 *   <blockquote>CS 115 …<br/>CS 135 …</blockquote>"), or under bare text ("Two of<br/>");
 * - the Engineering options put the count in a paragraph over a list or a table ("<p>List 1: One of</p> <ul>…");
 * - a list's item can hold headings with a list each ("one course from each of Lists A, B, C, and D").
 */
function asLists(n) {
  if (!n.children) return n;
  const out = [];
  for (const c0 of n.children) {
    if (isMark(c0)) continue;
    const table = c0.tag === 'table' ? courseTable(asLists(c0)) : null;
    const quote = c0.tag === 'blockquote';
    if (!quote && !table && c0.tag !== 'ul' && c0.tag !== 'ol') {
      out.push(asLists(c0));
      continue;
    }
    const ul = quote ? quoteList(c0) : table ?? asLists(c0);
    // What's right before it: a paragraph, or a run of bare text and links back to a break or a block.
    let k = out.length - 1;
    while (k >= 0 && isBlank(out[k])) k--;
    const prev = out[k];
    const under = (lead, from) => out.splice(from, out.length - from, { tag: 'ul', attrs: {}, children: [{ tag: 'li', attrs: {}, children: [{ text: lead }, ul] }] });
    if (prev?.tag === 'p') {
      const said = norm(textOf(prev));
      // "Recommended 300- or 400-level AMATH courses" over a list: advice, not courses to take.
      if (/^(?:recommended|suggested)\b[^.]*$/i.test(said)) continue;
      const lead = leadOf(said);
      // A paragraph over a blockquote is its lead, whatever it says; over a list, only one that counts.
      if (lead) {
        prev.lead = true;
        // The whole paragraph stays where it's prose too (a plan's total, the name of its specialization).
        if (lead !== said) out.splice(k, out.length - k, { ...prev, lead: true }, { tag: 'ul', attrs: {}, children: [{ tag: 'li', attrs: {}, children: [{ text: lead }, ul] }] });
        else under(lead, k);
        continue;
      }
      if (quote && said.length < 200) {
        out.splice(k, out.length - k, { tag: 'ul', attrs: {}, children: [{ tag: 'li', attrs: {}, children: [...prev.children, ul] }] });
        continue;
      }
    } else if (prev && !prev.tag && n.tag !== 'li') {
      const lead = leadOf(prev.text);
      if (lead) {
        under(lead, k);
        continue;
      }
    }
    out.push(ul);
  }
  n.children = out;
  // "Required courses (4.0 units):" and its courses a line each, with breaks between them (Recreation and Sport
  // Business): a list of them.
  if (n.tag === 'li' && out.filter((c) => c.tag === 'br').length >= 2 && !out.some((c) => c.tag === 'ul' || c.tag === 'ol')) {
    const rows = [[]];
    for (const c of out) (c.tag === 'br' ? rows.push([]) : rows.at(-1).push(c));
    const said = rows.map((r) => norm(r.map(textOf).join('')));
    if (/:$/.test(said[0]) && said.slice(1).filter(Boolean).every((x) => /^(?:[A-Z]{2,8} ?\d{3}|(?:one|two|three) (?:of|course in the area of)\b)/i.test(x))) {
      const lines = rows.slice(1).filter((_, i) => said[i + 1]).map((r) => ({ tag: 'li', attrs: {}, children: r }));
      // ("STAT 231 Statistics, or one of the following courses:": that one or any of these.)
      const orElse = /^([A-Z]{2,8} ?\d{3}.*?),? or one of the following(?: courses)?:$/.exec(said[0]);
      n.children = orElse ? [{ text: 'One of' }, { tag: 'ul', attrs: {}, children: [{ tag: 'li', attrs: {}, children: [{ text: orElse[1] }] }, ...lines] }] : [...rows[0], { tag: 'ul', attrs: {}, children: lines }];
      return n;
    }
  }
  // An item with headings over lists: each heading the lead of its lists.
  if (n.tag === 'li' && out.some((c) => /^h[1-6]$/.test(c.tag ?? ''))) {
    const at = out.findIndex((c) => /^h[1-6]$/.test(c.tag ?? ''));
    const heads = [];
    for (const c of out.slice(at)) {
      if (/^h[1-6]$/.test(c.tag ?? '')) heads.push({ tag: 'li', attrs: {}, children: [{ text: norm(textOf(c)) }] });
      else if (c.tag === 'ul' || c.tag === 'ol') heads.at(-1).children.push(c);
    }
    const lists = heads.filter((h) => h.children.length > 1);
    // ("plus a two-term project from List E", with List E alone under it: the lead's own list.)
    n.children = [...out.slice(0, at), ...(lists.length === 1 ? lists[0].children.slice(1) : [{ tag: 'ul', attrs: {}, children: lists }])];
  }
  return n;
}

// ---------------- course codes in a line ----------------

/**
 * The courses a line names, as items of alternatives: "ECON 101, ECON 102" → [[ECON101], [ECON102]];
 * "HLTH 407/KIN 407" (cross-listed: one course) → [[HLTH407, KIN407]]; "CO 342, 351, 353" → the subject carries on;
 * "PHYS 111 and PHYS 111L" → two items. Ranges ("CS 340-CS 398", "CO 450 to CO 471") come back apart.
 */
export function codesIn(text) {
  const t = String(text).replace(/–|—/g, '-');
  const ranges = [];
  const rangeRe = /\b([A-Z]{2,8}) ?(\d{3})\s*(?:-|to|through)\s*(?:\1 ?)?(\d{3})\b/g;
  for (const m of t.matchAll(rangeRe)) ranges.push([m[1], Number(m[2]), Number(m[3])]);
  const plain = t.replace(rangeRe, ' ');
  const items = [];
  let subject = null;
  // A code, a bare number after a code ("CO 342, 351"), and slashes between cross-listed codes.
  const re = /\b([A-Z]{2,8}) ?(\d{3}[A-Z]{0,2})\b(?!\s*-)|(?<=[,\s])(\d{3}[A-Z]?)\b(?!\s*(?:-|units?|courses?|level|%))/g;
  let last = -1;
  for (const m of plain.matchAll(re)) {
    let code;
    if (m[1]) {
      subject = m[1];
      code = `${m[1]}${m[2]}`;
    } else if (subject && last >= 0 && /^[\s,]*(?:and|or|\/)?[\s,]*$/.test(plain.slice(last, m.index))) code = `${subject}${m[3]}`;
    else continue;
    const between = last >= 0 ? plain.slice(last, m.index) : '';
    if (items.length && /^\s*\/\s*$/.test(between)) items.at(-1).push(code);
    else items.push([code]);
    last = m.index + m[0].length;
  }
  return { items, ranges };
}

// ---------------- a line in words ----------------

const SUBJ_LIST = /\bfrom:?\s*(?:[a-z ]+? plus )?((?:[A-Z]{2,8}\s*(?:,\s*(?:and\b|or\b)?|and|or|\s)\s*)+[A-Z]{2,8})\b/;
/**
 * A line without courses → a words rule: "five additional ECON courses at the 200-level or above", "1.0 BIOL
 * elective unit, 400-level", "2.0 Science elective units from: BIOL, CHEM, EARTH", "6.0 elective units chosen from
 * any subject", "Three Technical Electives", "One CSE". Lines that ask for nothing are info.
 */
export function wordsRule(text) {
  const t = norm(text).replace(/\s*\(see Note[^)]*\)/gi, '').replace(/\s+([,.;:])/g, '$1').replace(/,?\s*\bor[.:]?$/i, '');
  const own = (h) => ({ ...h, t });
  let m;
  // "1.5 units with the same subject forming a prerequisite chain of length three": not something the grid can
  // count, so a line to tick by hand.
  // Computer Science's depth requirement is one the grid can check, either way of meeting it. (Other "in the same
  // subject" lines are read with the rest: "two courses in the same subject from any of … subject codes: …".)
  if (/\bwith the same subject\b|\bprerequisite chain\b/i.test(t)) {
    const h = hints(t);
    return h.dp ? h : { t };
  }
  // "1.0 BIOL elective unit, 400-level", "0.5 ENGL unit: …" (with no courses left in it)
  if ((m = /^(\d+(?:\.\d+)?) ([A-Z]{2,8}) (?:elective |lecture )*units?\b(?:,? (?:at )?(\d)00-(?: or \d00-)?level(?: or (?:higher|above))?)?/.exec(t))) return { t, u: Number(m[1]), subj: [m[2]], ...(m[3] ? { min: Number(m[3]) } : {}) };
  // "6.0 elective units chosen from any subject", "Free elective courses: 6.5 units", "Electives totaling 0.5 unit"
  if ((m = /^(\d+(?:\.\d+)?) (?:free )?(?:elective )?units? chosen from any subject|^(?:free )?electives?(?: courses)?(?: totaling|:)\s*(\d+(?:\.\d+)?) units?/i.exec(t))) return { t, u: Number(m[1] ?? m[2]), any: 1 };
  // "4.0 units chosen from any 0.5 unit lecture or lab course" (Chemistry), "2.0 elective units; must be 0.5 unit
  // lecture courses" (Earth Sciences): any course.
  if ((m = /^(\d+(?:\.\d+)?) (?:elective )?units? chosen from any 0\.5 unit lecture(?: or lab)? courses?\.?$|^(\d+(?:\.\d+)?) elective units?; must be 0\.5 unit lecture courses\.?$/i.exec(t))) return { t, u: Number(m[1] ?? m[2]), any: 1 };
  // "8.0 units: Elective"
  if ((m = /^(\d+(?:\.\d+)?) units?:?\s*(?:free )?electives?$/i.exec(t))) return { t, u: Number(m[1]), any: 1 };
  // "Recreation elective courses (minimum of 6.5 units): Any additional REC courses"
  if ((m = /\((?:minimum of )?(\d+(?:\.\d+)?) units?\):?\s*any (?:additional )?([A-Z]{2,8}) courses?\b/i.exec(t))) return { t, u: Number(m[1]), subj: [m[2]] };
  // "A fine or performing arts course: FINE, MUSIC, THPERF": one course of those subjects.
  if ((m = /^(?:[Aa]n?|[Oo]ne) [^:]*?\bcourse\b[^:]*:\s*((?:[A-Z]{2,8}(?:,\s*|\s+|$))+)$/.exec(t))) return { t, nc: 1, subj: m[1].split(/[^A-Z]+/).filter((x) => x.length >= 2) };
  // "Three additional 300- or 400-level AMATH courses.", "One additional 300-level or 400-level math course.", "Two
  // 400-level STAT courses.", "Eight 300- or 400-level math courses, including any taken to satisfy the above
  // requirements." (a condition on what the others take), "At least three additional math courses."
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional |other |more )?(?:(\\d)00-(?:level)?(?: or (\\d)00-)?(?:level)? )?(math|[A-Z]{2,8}) courses?\\b(?: \\([^)]*\\))?(?: from (?:[A-Z]{2,8}, )+or [A-Z]{2,8}(?= including any taken))?([^:]*)$`).exec(t.replace(/^[AT](?=[a-z ])/, (x) => x.toLowerCase()).replace(new RegExp(`^${NUMBER}\\b`, 'i'), (x) => x.toLowerCase()))) && (m[2] || m[4] === 'math') && /^\.?$|^,? (?:including any taken|with a subject code other than|for a minimum of)/.test(m[5])) {
    // ("Two 100- or 200-level BIOL courses": those levels and none above.)
    return { t, nc: num(m[1]), ...(m[4] === 'math' ? { fa: 1, fac: ['mat'] } : { subj: [m[4]] }), ...(m[2] ? { min: Number(m[2]) } : {}), ...(m[3] && Number(m[3]) < 4 ? { max: Number(m[3]) } : {}), ...(/including any taken/.test(m[5]) ? { ov: 1 } : {}) };
  }
  // "24 math courses must be included." (the Business Specialization): a total over the plan's courses.
  if ((m = /^(\d+) math courses must be included\.?$/.exec(t))) return { t, nc: Number(m[1]), fa: 1, fac: ['mat'], ov: 1 };
  // "two courses in ARABIC"
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?courses? in ([A-Z]{2,8})$`, 'i').exec(t)) && /^[A-Z]+$/.test(m[2])) return { t, nc: num(m[1]), subj: [m[2]] };
  // "Seven additional math courses (3.5 units)."
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?math courses?(?: \\(\\d+(?:\\.\\d+)? units?\\))?\\.?$`, 'i').exec(t))) return { t, nc: num(m[1]), fa: 1, fac: ['mat'] };
  // "At least three of the six courses must be MSCI courses from the Department of Management Sciences.": a condition
  // on what the other rules take.
  if ((m = new RegExp(`^at least ${NUMBER} of the (?:${NUMBER} )?courses must be ([A-Z]{2,8}) courses`, 'i').exec(t)) && /^[A-Z]+$/.test(m[3])) return { t, nc: num(m[1]), subj: [m[3]], ov: 1 };
  // "four 300-level HIST courses"
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?(\\d)00-level ([A-Z]{2,8}) courses?$`, 'i').exec(t)) && /^[A-Z]+$/.test(m[3])) return { t, nc: num(m[1]), subj: [m[3]], min: Number(m[2]) };
  // "one additional FR literature and culture course at the 300-level or above"
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?([A-Z]{2,8}) (?:[A-Za-z]+ ){0,4}?courses?(?: at the (\\d)00-level(?: or (?:above|higher))?)?$`, 'i').exec(t)) && /^[A-Z]+$/.test(m[2])) return { t, nc: num(m[1]), subj: [m[2]], ...(m[3] ? { min: Number(m[3]) } : {}) };
  // "2.0 Science elective units from: BIOL, CHEM, EARTH, PHYS, SCI", "1.0 unit of humanities from: CHINA, CLAS, …"
  if ((m = /^(\d+(?:\.\d+)?) (?:[A-Za-z ]+? )?units?\b/.exec(t)) && SUBJ_LIST.test(t)) {
    const subj = SUBJ_LIST.exec(t)[1].split(/[^A-Z]+/).filter((x) => x.length >= 2);
    const lv = /\b(\d)00-level or (?:higher|above)\b/.exec(t)?.[1];
    return { t, u: Number(m[1]), subj, ...(lv ? { min: Number(lv) } : {}) };
  }
  // "Three Technical Electives", "One CSE", "Two additional math courses", "five additional ECON courses at …"
  const lead = new RegExp(`^(?:at least |a minimum of )?${NUMBER}\\b`, 'i').exec(t);
  if (lead && /\b(courses?|electives?|units?|CSEs?|TEs?)\b/i.test(t)) {
    const h = hints(`Complete ${t.replace(/\bCSEs?\b/, 'complementary studies electives').replace(/\bTEs?\b/, 'technical electives')}`);
    if (h.u || h.nc) return own(h);
  }
  const h = hints(/^(complete|successful completion)/i.test(t) ? t.replace(/^successful completion of/i, 'Complete') : `Complete ${t}`);
  if (h.u || h.nc) return own(h);
  // "Completion of a total of 160 hours of in-school volunteer experience": asked for, but not in courses.
  return /^(?:successful )?completion of|^complete\b/i.test(t) && !/average/i.test(t) ? { t } : { t, info: 1 };
}

/**
 * A plan's rules, tidied once its lines are read:
 * - "Any PHYS course", a line of a list, goes to the rule that draws on the list ("4.0 units … from the following
 *   list:" → those lists or any PHYS course); with no such rule before it, it's dropped as before.
 * - Computer Science's two ways of meeting depth, which the calendar joins with "or", become one of the two.
 */
// A rule that picks from what comes after it: "four courses to be chosen, …, from:", "Three additional courses from".
const CHOOSES_FROM = /^(?=.*\bfrom\b).*(?::|\bfrom|\bbelow\.?|\bfollowing)$/i;
export function finishRules(nodes) {
  const out = [];
  const draws = (x) => Boolean(x && !x.g && !x.r && x.t && x.pl && (x.u || x.nc));
  const all = nodes ?? [];
  let carry = [];
  all.forEach((n, k) => {
    if (n.g) {
      out.push({ ...n, i: finishRules(n.i) });
      return;
    }
    if (n.anySubj) {
      // The rule right after it (its list's lead), else the one before.
      if (draws(all.slice(k + 1).find((x) => !x.anySubj))) carry.push(...n.anySubj);
      else {
        const rule = out.findLast(draws);
        if (rule) rule.subj = [...new Set([...(rule.subj ?? []), ...n.anySubj])];
      }
      return;
    }
    // "Three additional courses with ACTSC, AMATH, CO, PMATH, STAT subject codes, excluding the following:" and
    // the courses under it: those are what the rule leaves out (no), not courses to take.
    const left = all[k - 1];
    if ((n.r === 'all' || n.r === 'list') && left && !left.g && !left.r && (left.u || left.nc) && /\b(?:excluding|except(?: for)?|other than) the following:?$/i.test(left.t ?? '')) {
      const rule = out.at(-1);
      rule.no = [...new Set([...(rule.no ?? []), ...n.c])];
      return;
    }
    const last = out.at(-1);
    // (Inside a group that is already "one of", the two stay as its choices.)
    if (n.dp && last?.dp) out[out.length - 1] = { g: 'n', n: 1, i: [last, n] };
    else if (draws(n)) {
      out.push(carry.length ? { ...n, subj: [...new Set([...(n.subj ?? []), ...carry])] } : { ...n });
      carry = [];
    } else out.push(n.t && !n.r ? { ...n } : n);
  });
  // "four courses to be chosen, with at least two from the 200-level or above, … from:" and the lines of courses
  // after it (paragraphs, not a list): those are what to choose from, not courses to take. Only where there are
  // more of them than the rule asks for ("Three required courses:" over three stays as it is).
  const chooses = (x) => !x.g && !x.r && x.t && (x.u || x.nc) && !x.subj && !x.rg && !x.no && !x.any && CHOOSES_FROM.test(x.t.trim());
  const courses = (x) => (x.r === 'all' || x.r === 'n' || x.r === 'list' ? x.c : x.g && x.i.every((y) => courses(y)) ? x.i.flatMap(courses) : null);
  for (let k = 0; k < out.length; k++) {
    // (A rule that already has its list, from the items under it, keeps it.)
    if (!chooses(out[k]) || out[k + 1]?.r === 'list') continue;
    let end = k + 1;
    while (end < out.length && courses(out[end])) end++;
    const c = [...new Set(out.slice(k + 1, end).flatMap(courses))];
    if (end === k + 1 || c.length <= (out[k].nc ?? Math.round(out[k].u / 0.5))) continue;
    out.splice(k, end - k, { ...out[k], pl: 1 }, { r: 'list', c });
  }
  // "One of the following CS courses:" over its list: the courses listed, not any CS course (Software Engineering's
  // advanced technical electives, where CS 492 is a linkage elective instead).
  for (let k = 0; k < out.length; k++) {
    const x = out[k];
    if (x.g || x.r || !x.t || x.pl || !(x.subj || x.rg) || !(x.u || x.nc) || !/\b(?:one|two|three|four|five|\d+) of the following\b[^:.]*:?$/i.test(x.t.trim())) continue;
    if (out[k + 1]?.r !== 'list' && out[k + 1]?.r !== 'any') continue;
    const { subj: _s, rg: _r, ...rest } = x;
    out[k] = { ...rest, pl: 1 };
  }
  return out;
}
// ("At least 2.5 units from:" over four courses, one of them 1.0 unit: all four.)
const fits = (n) => (n.g ? { ...n, i: n.i.map(fits) } : n.r === 'n' && n.n > n.c.length ? { ...n, n: n.c.length } : n);
const finishSections = (secs) => (secs ?? []).map((s) => ({ ...s, r: finishRules(s.r).map(fits), l: finishSections(s.l) }));

/** The units a rule asks for, counting a usual course as 0.5 unit (0 for a note). */
function unitsAsked(k) {
  if (k.info) return 0;
  if (k.u) return k.u;
  if (k.nc) return k.nc * 0.5;
  if (k.r === 'n') return (k.n ?? 1) * 0.5;
  if (k.r === 'all') return k.c.length * 0.5;
  if (k.g === 'n') return (k.n ?? 1) * (k.i.length ? unitsAsked(k.i[0]) : 0);
  if (k.g === 'all') return k.i.reduce((t, x) => t + unitsAsked(x), 0);
  return 0;
}
/** "Two (1.0 unit) of (must be same second language): …" over courses, a group of them a language → the
 *  sentence, then one of: that many courses of one language. */
function sameLanguage(lead, items) {
  const w = wordsRule(lead);
  const n = w.nc ?? Math.max(1, Math.round((w.u ?? 1) / 0.5));
  const byLang = new Map();
  for (const it of items) {
    const codes = Array.isArray(it) ? it : [...codesOf([it])];
    const lang = /^[A-Z]+/.exec(codes[0] ?? '')?.[0];
    if (lang) byLang.set(lang, [...(byLang.get(lang) ?? []), ...codes]);
  }
  const each = [...byLang.values()].filter((c) => c.length >= n).map((c) => ({ r: 'n', n, c: [...new Set(c)] }));
  if (each.length < 2) return null;
  return [{ t: norm(lead).replace(/:\s*.*$/, ''), info: 1 }, { g: 'n', n: 1, i: each }];
}

// ---------------- lists ----------------

/** A lead ("One of", "Three additional courses chosen from", "At least 2.0 units from:") → {n} or {all} or null. */
export function leadKind(lead) {
  const l = norm(lead)
    .toLowerCase()
    .replace(/\s*\(see note[^)]*\)/g, '')
    .replace(/^(?:successful )?completion of (?=\d|one|two|three|four|five|six|seven|eight|nine|ten|at least|a minimum)|^(?:complete|select) (?=\d|one|two|three|four|five|six|seven|eight|nine|ten|at least|a minimum)/, '')
    // "List 1: one course from:" (the Biomechanics Option): the list's name, then what it asks.
    .replace(/^list [a-z0-9]{1,3}:\s*(?=\S)/, '')
    // "Take two from List A: …" (the Environmental Engineering Option), "Any three additional courses from …".
    .replace(new RegExp(`^(?:take |plus |and |any |the following )+(?=(?:at least |a minimum of )?(?:${NUMBER}|\\d+\\.\\d+)\\b)`), '');
  let m;
  // "up to three of:" beside "at least five DAC courses" (the Digital Arts Communication Minor): the rest of its
  // total, from these or more of the first.
  if ((m = new RegExp(`^up to ${NUMBER} (?:courses? )?(?:of|from)\\b`).exec(l))) return { upto: num(m[1]) };
  // "Earth Systems Science theme, one of:" (Geography and Aviation)
  if (/^[a-z ]+ theme, one of:?$/.test(l)) return { n: 1 };
  // "At least two additional TEs from the list below."
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional )?tes? from the lists? below\\.?:?$`).exec(l))) return { n: num(m[1]) };
  // "Electives: choose three" (the Life Sciences and Physical Sciences Options), "Take at least one" over a list
  if ((m = new RegExp(`^(?:[a-z ]+: ?)?(?:choose )?(?:at least |a minimum of )?${NUMBER}:?$`).exec(l))) return { n: num(m[1]) };
  // "One course from two of the following lists:" (Environmental Assessment); "Students must successfully complete
  // one course from each of the following three themes. …" (Sustainability): a course of each, from so many.
  if ((m = new RegExp(`^one course from ${NUMBER} of the following (?:lists|areas|themes|categories|groups)\\b`).exec(l))) return { each: 1, n: num(m[1]) };
  if ((m = new RegExp(`\\bone course from each of the following ${NUMBER} (?:lists|areas|themes|categories|groups)\\b`).exec(l))) return { each: 1, n: num(m[1]) };
  // "3.0 academic course units chosen from:", "3.0 academic course units:" (Accounting's specializations): so many
  // units, some of them quarter-unit courses.
  if ((m = /^(\d+\.\d+) academic course units?(?: chosen from)?:$/.exec(l))) return { units: Number(m[1]) };
  // "Three additional courses, which may be from either List 2 or List 3"; "Three additional courses, one of which
  // must be from Math and one from Engineering, from"; "One course that provides a survey of … from the following
  // list:"; "Two courses from List A: Anatomy and Physiology …".
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional |other )?(?:[a-z-]+ ){0,3}?courses?(?:, | that )[^:.]*\\bfrom\\b`).exec(l))) return { n: num(m[1]) };
  // "3.0 units, including at least one capstone course, from:" (Environment's specializations)
  // (2021–22: "At least 3.0 units, including at least one capstone course:", and "At least 1.0 from:".)
  if ((m = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) units?, including [^:]*?(?:,? from)?:?$/.exec(l))) return { n: Math.max(1, Math.round(Number(m[1]) / 0.5)) };
  if ((m = /^(?:at least |a minimum of )?(\d+\.\d+) from:?$/.exec(l))) return { n: Math.max(1, Math.round(Number(m[1]) / 0.5)) };

  if (/^all of\b|^required courses\b|^complete all\b|completion of the following|^the following\b/.test(l)) return { all: 1 };
  // "3.0 units from the following requirements:" over "Required courses (0.5 unit):" and "Restricted elective
  // courses (2.5 units):" adds them up.
  if (/\bfrom the (?:following requirements|requirements listed):?$/.test(l)) return { all: 1 };
  // "list of Medieval Studies approved courses:": courses other lines choose from.
  if (!new RegExp(`\\d|\\b${NUMBER}\\b`).test(l) && /^(?:the )?list of\b|\bapproved courses:?$|\bcourse list:?$/.test(l)) return { list: 1 };
  if ((m = new RegExp(`^one (?:course )?(?:in|from) each of (?:the following )?${NUMBER}?`).exec(l))) return { each: 1, n: m[1] ? num(m[1]) : null };
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional )?(?:of\\b|courses? (?:chosen |selected )?from\\b|courses? \\(\\d+(?:\\.\\d+)? units?\\) from\\b|[a-z]+ courses? (?:chosen )?from\\b|(?:of )?these\\b|of the following\\b|from\\b)`).exec(l))) return { n: num(m[1]) };
  if ((m = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) (?:[a-z-]+ ){0,2}units?(?: of [a-z ]+?)? (?:from|(?:chosen|selected) from)\b/.exec(l))) return { n: Math.max(1, Math.round(Number(m[1]) / 0.5)) };
  // "plus a two-term project from List E: Project", "and two courses from List B": n of the items.
  if ((m = new RegExp(`^(?:plus |and )?(?:at least |a minimum of )?(an?|${NUMBER}) (?:[a-z0-9-]+ ){0,5}?from\\b`).exec(l)) && !/following conditions/.test(l)) return { n: /^an?$/.test(m[1]) ? 1 : num(m[1]) };
  // "Restricted elective courses (4.0 units):": that many of the courses under it (when they're a sum of the rules
  // under it instead, listNodes takes them all).
  if ((m = /\((?:minimum of )?(\d+(?:\.\d+)?) units?\):?$/.exec(l)) && /elective|restricted|courses?/.test(l)) return { n: Math.max(1, Math.round(Number(m[1]) / 0.5)), sum: 1 };
  // "four approved language courses (all in one language …):" over lists of courses.
  if ((m = new RegExp(`^${NUMBER} (?:[a-z-]+ ){0,3}courses?\\b(?: \\([^)]*\\))?:?$`).exec(l))) return { n: num(m[1]) };
  if (/^option (one|two|three|\d)\b/.test(l)) return { all: 1 };
  if (/units? distributed as follows|units? that include:?$|plan-level requirements|requirements:?$|including:?$|^\d+(?:\.\d+)? units?, at least/.test(l)) return { all: 1 };
  // "Students must complete a total of four courses from the following 12 subject categories."
  if ((m = new RegExp(`\\b(?:a total of )?${NUMBER} (?:additional )?courses? (?:chosen )?from the following\\b`).exec(l))) return { n: num(m[1]) };
  return null;
}

const TERM_ITEM = /^(?:Term (\d[AB])\b|(\d[AB]) Term\b)[^:]*:?\s*/i;
const single = (x) => x.r && x.c.length === 1 && (x.r === 'all' || (x.r === 'n' && (x.n ?? 1) === 1));
const alts = (x) => x.r === 'n' && (x.n ?? 1) === 1 && !x.t;

/** One line of a list (no list under it) → nodes. */
export function lineNodes(text) {
  const t = norm(text)
    .replace(/,?\s*\bor[.:]?$/i, '')
    .replace(/^(?:successful )?completion of (?=\d|at least|a minimum)/i, '')
    // "Select 1.0 unit from: KIN 301, …" (the Medical Physiology Minor)
    .replace(/^Select (?=\d)/i, '')
    .replace(/^Choose (?=(?:one|two|three|four) additional)/i, '')
    // "…; and CS 116 or CS 136": the second part of a line.
    .replace(/^and\s+(?=[A-Z]{2,8} ?\d{3})/, '')
    // "PHYS 242 and PHYS 242L in place of PHYS 224": the first two (the third is what they replace).
    .replace(/^([A-Z]{2,8} ?\d{3}.*?) in place of [A-Z]{2,8} ?\d{3}.*$/, '$1')
    // "2.0 BIOL electives chosen from: BIOL 341, …": units.
    .replace(/^(\d\.\d+ [A-Z]{2,8}) electives? (?=chosen from)/, '$1 elective units ');
  if (!t) return [];
  // "Neither AFM 101 nor AFM 131 … can be used a second time", "Students may take both MSCI 211 and MSCI 311": a
  // condition or a permission, not courses to take.
  if (/^(?:neither|students? (?:may|can|should|are)|in order to)\b/i.test(t)) return [];
  // ("CS 145 Designing Functional Programs (Advanced Level) Note: Computer Science majors normally start in CS 135 …")
  const noted = /^([A-Z]{2,8} ?\d{3}.*?)\s+Notes?: /.exec(t);
  if (noted) return lineNodes(noted[1]);
  // "Any PHYS course (see Note 3)", the last line of a list a rule draws on ("4.0 units … from the following
  // list:"): every course of the subject is on it. Marked, for finishRules to give to that rule.
  // ("Any AFM, BUS, COMM, ECON, HRM, MSCI, STV courses": of each of them.)
  // "1.0 Mathematics unit chosen from: ACTSC, …, STAT (excluding CS 100 and MATH 103)", "Two 100- or 200-level BIOL
  // courses (exclusive of BIOL 225 and BIOL 280/PHYS 280)", "1.5 PHYS lecture units, 400-level (exclusive of PHYS 437A
  // …)": what's in the bracket is left out, not asked for.
  const outside = /\s*\((?:excluding|exclusive of) ((?:[A-Z]{2,8} ?\d{3})[^)]*)\)/.exec(t);
  if (outside) {
    const kept = `${t.slice(0, outside.index)}${t.slice(outside.index + outside[0].length)}`;
    const no = [...new Set(codesIn(outside[1]).items.flat())];
    return lineNodes(kept).map((n) => (!n.r && !n.g && !n.info && (n.u || n.nc) ? { ...n, t, no } : n));
  }
  // "ECE 101D (stream 8) Work-term Reflections": the other stream's place for a course the plan already asks for
  // ("ECE 101D (stream 4) or ECE 101C (stream 8)" the term before).
  if (/^[A-Z]{2,8} ?\d{3}[A-Z]? \(stream 8\)(?! or)/.test(t)) return [];
  // "DUTCH 101, DUTCH 102, and the equivalent of one academic course unit (two courses) in Dutch at the 200-level or
  // higher" (the Diploma in Dutch Language)
  const plus = new RegExp(`^([A-Z]{2,8}) ?\\d{3}.*?(,? and the equivalent of [a-z]+ academic course units? \\(${NUMBER} courses?\\) in .+?(?: at the (\\d)00-level.*)?)$`).exec(t);
  if (plus) return [...lineNodes(t.slice(0, -plus[2].length)), { t: plus[2].replace(/^,? and /, ''), nc: num(plus[3]), subj: [plus[1]], ...(plus[4] ? { min: Number(plus[4]) } : {}) }];
  // A sentence about courses named elsewhere: "MATH 103 and SCI 237 do not count towards this plan.", "If a minimum
  // grade of 65% is achieved in ENVS 131, …", "Up to three independent study GEOG 475 courses may be taken.", "The
  // INTEG 499A and INTEG 499B project must include …", "INTEG 340 can be substituted with an alternative …".
  if (/^(?:if a |to be eligible |up to \w+ .*\bmay be taken|(?:a )?maximum of |courses in the home department|the [A-Z]{2,8} \d{3}|the \w+(?: \w+){0,3} capstone event|students? (?:who|will not|completing|must take [A-Z]{2,8} ?\d{3}[A-Z]? if|in (?!all other plans).* must (?:take|complete)\b)|st\. jerome)/i.test(t)) return [];
  if (/^(?:[A-Z]{2,8} ?\d{3}[A-Z]{0,2}|[,\s]|and|or|[A-Z]{2,8}|courses?)+ (?:do(?:es)? not count|can be substituted|are the)\b/.test(t)) return [];
  // "The following courses are offered in the core curriculum in Electrical Engineering but are considered TE courses
  // for Computer Engineering: ECE 260, …", "All of the technical courses from the 3B term (i.e., ECE 313, …) count as
  // TEs.": more to choose from.
  if (/\bare considered TE courses\b|\bcount as TEs\b/.test(t)) return codesIn(t).items.length ? [{ r: 'list', c: [...new Set(codesIn(t).items.flat())] }] : [];
  // "One must be CIVE 413 or CIVE 414", "At least one of CIVE 413 or CIVE 414 must be taken in the five TEs.", "At
  // least three of the four TEs must be CIVE courses." (Civil and Architectural Engineering's specializations): a
  // condition on the technical electives, not more of them.
  const tes = new RegExp(`^(?:at least )?${NUMBER} (?:of the ${NUMBER} TEs )?must be (.+)$`, 'i').exec(t) ?? new RegExp(`^at least ${NUMBER} of (?=[A-Z]{2,8} ?\\d{3})()(.+?) must be taken in the ${NUMBER} TEs\\.?$`, 'i').exec(t);
  if (tes && (/^[A-Z]{2,8} courses\.?$/.test(tes[3]) || (codesIn(tes[3]).items.length && !/units?|level/i.test(tes[3])))) {
    const c = codesIn(tes[3]).items.flat();
    return [{ t, nc: num(tes[1]), ...(c.length ? { rg: c.map((x) => [/^[A-Z]+/.exec(x)[0], Number(/\d{3}/.exec(x)[0]), Number(/\d{3}/.exec(x)[0])]) } : { subj: [/^[A-Z]+/.exec(tes[3])[0]] }), ov: 1 }];
  }
  // "Two additional AFM courses (1.0 unit) at the 300-level or higher, not listed above, and CFM 401 if not taken to
  // fulfill a requirement above.": CFM 401 may be one of the two.
  const spare = new RegExp(`^${NUMBER} additional ([A-Z]{2,8}) courses .*?at the (\\d)00-level or higher.*? and ([A-Z]{2,8}) ?(\\d{3}) if not taken\\b`, 'i').exec(t);
  if (spare) return [{ t, nc: num(spare[1]), rg: [[spare[2], Number(spare[3]) * 100, 499], [spare[4], Number(spare[5]), Number(spare[5])]] }];
  // "Six PMATH courses. MATH 212/ECE 206, MATH 217, MATH 227, MATH 237, or MATH 247 may be substituted for one of the
  // six." (the Pure Mathematics Minor)
  const swap = new RegExp(`^${NUMBER} ([A-Z]{2,8}) courses?\\. (.+) may be substituted for one of the ${NUMBER}\\.?$`, 'i').exec(t);
  if (swap && num(swap[1]) > 1 && codesIn(swap[3]).items.length) return [{ t: `${swap[1]} ${swap[2]} courses, one of which may be one of those below`, nc: num(swap[1]) - 1, subj: [swap[2]] }, { t: `one more ${swap[2]} course, or one of these`, nc: 1, pl: 1, subj: [swap[2]] }, { r: 'list', c: [...new Set(codesIn(swap[3]).items.flat())] }];
  // "Plus one additional course from List B, C, or D above, to total seven courses."
  const several = new RegExp(`^(?:plus )?${NUMBER} (?:additional |other |more )?courses? from (?:either )?Lists? `, 'i').exec(t);
  if (several && listNames(t).from.length > 1) return [{ t, nc: num(several[1]), pl: 1 }];
  // "four additional courses, one of which must be at the 400-level, chosen from THPERF 282, …, any DAC course, any
  // SPCOM course" on one line: the count over its courses and every course of those subjects.
  const anyToo = new RegExp(`^${NUMBER} (?:additional |other |more )?courses?\\b[^:]*?\\bfrom:?(?: the following:)? (?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t);
  const anys = [...t.matchAll(/\bany (?:additional )?([A-Z]{2,8}) courses?\b/g)].map((x) => x[1]);
  if (anyToo && anys.length) return [{ t, nc: num(anyToo[1]), pl: 1, subj: [...new Set(anys)] }, { r: 'list', c: [...new Set(codesIn(t).items.flat())] }];
  // "AFM 123/ARBUS 102, or both of AFM 101 and AFM 102"
  const both = /^(.+?),? or both(?: of)? ([A-Z]{2,8} ?\d{3}[A-Z]{0,2}) and ((?:[A-Z]{2,8} ?)?\d{3}[A-Z]{0,2})$/.exec(t);
  if (both && codesIn(both[1]).items.length === 1) {
    const first = codesIn(both[1]).items[0];
    return [{ g: 'n', n: 1, i: [first.length > 1 ? { r: 'n', n: 1, c: first } : { r: 'all', c: first }, { r: 'all', c: codesIn(`${both[2]} and ${both[3]}`).items.flat() }] }];
  }
  const anySubject = /^[Aa]ny (?:additional |other )?([A-Z]{2,8}(?:,? (?:or |and )?[A-Z]{2,8})*) course(?:s|\(s\))?(?:\s*\([^)]*\))?\.?$/.exec(t);
  if (anySubject) return [{ t, anySubj: anySubject[1].match(/[A-Z]{2,8}/g) }];
  // "two ENGL courses at the 100-level, excluding ENGL 119, ENGL 129R/EMLS 129R, …" (the 2021–22 English plans):
  // the rule before the word, less the courses after it.
  const less = /^(.+?),? (?:excluding|except(?: for)?|other than) (?=[A-Z]{2,8} ?\d{3})(.+)$/i.exec(t);
  // ("CO 430 to CO 487, excluding CO 480")
  if (less && !codesIn(less[1]).items.length && codesIn(less[1]).ranges.length) {
    const w = wordsRule(less[1]);
    return [{ t, rg: codesIn(less[1]).ranges, ...(w.u ? { u: w.u } : { nc: w.nc ?? 1 }), no: [...new Set(codesIn(less[2]).items.flat())] }];
  }
  if (less && !codesIn(less[1]).items.length) {
    const w = wordsRule(less[1]);
    if (!w.info && (w.nc || w.u)) return [{ ...w, t, no: [...new Set(codesIn(less[2]).items.flat())] }];
  }
  // "MSCI 331 Introduction to Optimization (F,W,S); may be replaced by BME 411, CHE 521, … or SYDE 411": one of them.
  const instead = /^([^;]*?)[;,]?\s*(?:-\s*)?may be replaced by (.+)$/i.exec(t);
  if (instead) {
    const c = [...new Set(codesIn(`${instead[1]} or ${instead[2]}`).items.flat())];
    if (codesIn(instead[1]).items.length && c.length > 1) return [{ r: 'n', n: 1, c }];
  }
  // "participation in at least two terms of Music Ensemble: MUSIC 116, …; which may not be counted as part of the
  // eight course requirement" (the Music Minor)
  const terms = new RegExp(`^participation in (?:at least )?${NUMBER} terms? of [^:]+:\\s*(?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t);
  if (terms) return [{ r: 'n', n: num(terms[1]), c: [...new Set(codesIn(t.slice(terms[0].length)).items.flat())] }];
  // "400-level GEOG (2.5 units)", "300-level GEOG or 400-level GEOG (1.0 unit)", "200-level or higher GEOG course
  // (0.5 unit)" (Geography and Aviation)
  const levelUnits = /^(\d)00-level( or higher)? ([A-Z]{2,8})(?: or (\d)00-level \3)?(?: courses?)? \((\d+(?:\.\d+)?) units?\)\.?$/.exec(t);
  if (levelUnits) return [{ t, u: Number(levelUnits[5]), subj: [levelUnits[3]], min: Number(levelUnits[1]), ...(levelUnits[2] ? {} : { max: Number(levelUnits[4] ?? levelUnits[1]) }) }];

  // "(0.5 unit) fourth-year seminar course: HLTH 421, HLTH 427, …": that many units of them.
  const share = /^\((\d+(?:\.\d+)?) units?\)\s*[^:]*:\s*/i.exec(t);
  if (share) {
    const c = [...new Set(codesIn(t).items.flat())];
    if (c.length) return [{ r: 'n', n: Math.min(c.length, Math.max(1, Math.round(Number(share[1]) / 0.5))), c }];
  }
  // "Research methods course (0.5 unit): HLTH 205, HLTH 333, BIOL 361, LS 221/SOC 221, …": that many units of the
  // courses after it, where there are more of them than that ("Neuroscience and biology courses (1.0 unit): HLTH
  // 290, HLTH 358" is both). A cross-listed course is one.
  const sized = /^[A-Z][A-Za-z ,'’&/-]{0,80}?\((?:minimum of )?(\d+(?:\.\d+)?) units?\):\s*(?=\S)/.exec(t);
  // Not "Required Kinesiology courses (8.0 units): KIN 100, KIN 100L (0.25), …, KIN 204 (1.0), …": those are all
  // required, and add up to it with their labs and full-unit courses (sizes in brackets, 0.5 otherwise).
  // (A label over a rule of its own, "Methods/application cluster (1.0 unit): Two of: …", is that rule.)
  const ruleAfter = sized && new RegExp(`^(?:${NUMBER} of\\b|at least\\b|select\\b|choose\\b)`, 'i').test(t.slice(sized[0].length));
  if (ruleAfter) return lineNodes(t.slice(sized[0].length));
  const sizedOf = sized && !/^required\b/i.test(t) ? codesIn(t.slice(sized[0].length)) : null;
  if (sizedOf?.items.length && !sizedOf.ranges.length) {
    const n = Math.max(1, Math.round(Number(sized[1]) / 0.5));
    const noted = [...t.slice(sized[0].length).matchAll(/\((\d\.\d+)\)/g)].map((x) => Number(x[1]));
    const sum = noted.reduce((a2, b2) => a2 + b2, 0) + (sizedOf.items.length - noted.length) * 0.5;
    if (sizedOf.items.length > n && Math.abs(sum - Number(sized[1])) > 1e-9) return [{ r: 'n', n, c: [...new Set(sizedOf.items.flat())] }];
    return lineNodes(t.slice(sized[0].length));
  }
  // "One of: ENGL 109, ENGL 140R, … One of: ANTH, ECON, PSCI, … One of: CLAS, ENGL, HIST, …" (lines a page runs
  // together): each "One of:" on its own; one over subjects alone is a course of any of them.
  const ones = t.split(/\s+(?=One of:\s)/);
  if (ones.length > 1) return ones.flatMap(lineNodes);
  const oneSubject = /^One of:\s*((?:[A-Z]{2,8}(?:,\s*|$)){2,})$/.exec(t);
  if (oneSubject) return [{ t, nc: 1, subj: oneSubject[1].split(/,\s*/).filter(Boolean) }];
  // "PHYS 111 and PHYS 111L, or PHYS 121 and PHYS 121L; PHYS 112 …": each part on its own.
  // "three additional SOC courses at the 400-level; or SOC 499A, SOC 499B, and one additional SOC course at the
  // 400-level": a part that starts with "or" is another way of meeting the part before it.
  // "two courses from the following list …: ARCH 428 (offered in Italy), …; CLAS 205/MEDVL 205; CLAS 232; …" (the
  // Italian Studies Minor): one list, whatever separates its courses.
  if (t.includes(';')) {
    const [first, ...others] = t.split(/;\s*/);
    const leads = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:[A-Za-z-]+ ){0,4}?(?:courses?|of)\\b[^:]*:?`, 'i').test(first) && codesIn(first).items.length > 0 && /\b(?:from|of)\b/.test(first);
    if (leads && others.length > 1 && others.every((x) => /^(?:or |and )?[A-Z]{2,8} ?\d{3}/.test(x))) return lineNodes([first, ...others].join(', '));
  }
  if (t.includes(';')) {
    const parts = [];
    for (const part of t.split(/;\s*/)) {
      const nodes = lineNodes(part.replace(/^or\s+/i, ''));
      if (/^or\s+/i.test(part) && nodes.length && parts.at(-1)?.nodes.length) parts.at(-1).alts.push(asOne(nodes));
      else parts.push({ nodes, alts: [] });
    }
    return parts.flatMap((x) => (x.alts.length ? [{ g: 'n', n: 1, i: [asOne(x.nodes), ...x.alts] }] : x.nodes));
  }
  if (/^notes?\b|^note that\b/i.test(t)) return [];
  // An example in a note is not a requirement: "… For example, KIN 100 … and its corresponding KIN 100L … count
  // as one course" (Knowledge Integration). What comes before it is read as usual.
  const example = /(?:^|[.;]\s+)(?:For example|e\.g\.),?\s/i.exec(t);
  if (example) return example.index > 0 ? lineNodes(t.slice(0, example.index + 1)) : [];
  // "100-level or 200-level ENGL course", "One 100-level or 200-level ENGL course": one course of the subject, at
  // those levels.
  const levelCourse = /^(?:(?:one|an?)\s+)?((?:\d00-level(?:,?\s*(?:or|and)\s+)?)+)\s+([A-Z]{2,8})\s+course\.?$/i.exec(t);
  if (levelCourse) {
    const lv = [...levelCourse[1].matchAll(/(\d)00/g)].map((m) => Number(m[1]));
    return [{ t, nc: 1, subj: [levelCourse[2]], min: Math.min(...lv), max: Math.max(...lv) }];
  }
  // "Two (1.0 unit) of (must be same second language): ASL 101R, ASL 102R, ARABIC 101R, …": that many courses of
  // one language, in a line that lists them all.
  if (/\bsame (?:second )?language\b/i.test(t)) {
    const lang = sameLanguage(t, codesIn(t).items);
    if (lang) return lang;
  }
  // "20 academic course units with a minimum cumulative overall average of 60%": the degree's total (the plan's tu).
  const total = /^(?:a minimum of )?(\d+(?:\.\d+)?) (?:academic )?(?:course )?units\b[^.]*?\bwith a minimum cumulative (?:overall )?average\b/i.exec(t);
  if (total) return [{ tu: Number(total[1]) }];
  // "A fine or performing arts course: FINE, MUSIC, THPERF"
  if (/^(?:[Aa]n?|[Oo]ne) [^:]*?\bcourse\b[^:]*:\s*(?:[A-Z]{2,8}(?:,\s*|\s+|$))+$/.test(t)) return [wordsRule(t)];
  // "four electives to be chosen, with a maximum of two courses from the same subject code, from: CDNST 244/RS 244,
  // ENGL 313, …" (the Canadian Studies Minor): that many of them.
  const chosen = new RegExp(`^${NUMBER} (?:additional |other )?(?:electives?|courses?) to be chosen\\b[^:]*\\bfrom:\\s*(?=\\S)`, 'i').exec(t);
  if (chosen) {
    const c = [...new Set(codesIn(t.slice(chosen[0].length)).items.flat())];
    if (c.length > num(chosen[1])) return [{ r: 'n', n: num(chosen[1]), c }];
  }
  // "Criticism: ENGL 251", "Literatures Romantic to Modern: two of ENGL 313, …": a label, then the rule.
  // "One course in the area of biohealth: HLTH 290, HLTH 340, …" (Health Sciences and Public Health's core content)
  const area = new RegExp(`^${NUMBER} courses? in the area of [^:]+: (?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t);
  if (area) return [{ r: 'n', n: num(area[1]), c: [...new Set(codesIn(t).items.flat())] }];
  const label = /^([A-Z][A-Za-z ,'’&()-]{0,80}?):\s*(?=\S)/.exec(t);
  if (label && !/\d/.test(label[1]) && !/\b(?:from|of|units?|courses?)$/i.test(label[1])) return lineNodes(t.slice(label[0].length));
  // "either a medieval HIST 450 or two of HIST 421 and/or HIST 422": one of the parts.
  if (/^either\b/i.test(t) && /\s+or\s+/.test(t)) {
    const parts = t.replace(/^either\s+/i, '').split(/,?\s+or\s+/).map(lineNodes).filter((x) => x.length);
    if (parts.length >= 2) return [{ g: 'n', n: 1, i: parts.map(asOne) }];
  }
  // "CS 600- or 700-level courses", one of the things the BCS's "one additional course chosen from" lists: a course
  // at those levels (the note after it, on when one may be taken, stays in its words).
  const level = /^([A-Z]{2,8}) ((?:\d00-?,?\s*(?:or\s+|and\s+)?)*\d00)[- ]level courses?\b/.exec(t);
  if (level) return [{ t, rg: [...level[2].matchAll(/(\d)00/g)].map((x) => [level[1], Number(x[1]) * 100, Number(x[1]) * 100 + 99]), nc: 1 }];
  const { items, ranges } = codesIn(t);
  if (!items.length) {
    if (ranges.length) {
      const w = wordsRule(t);
      return [{ t: w.t, rg: ranges, ...(w.u ? { u: w.u } : { nc: w.nc ?? 1 }), ...(w.min ? { min: w.min } : {}) }];
    }
    const w = wordsRule(t);
    return w.info ? [] : [w];
  }
  // "At least three TEs must be courses chosen from ECE 406 through ECE 495 or ECE 499": a condition on the technical
  // electives, not three more.
  const floor = new RegExp(`^at least ${NUMBER} TEs? must be (?:courses )?chosen from\\b`, 'i').exec(t);
  if (floor) return [{ t, nc: num(floor[1]), rg: [...codesIn(t).ranges, ...items.flat().map((c) => [/^[A-Z]+/.exec(c)[0], Number(/\d{3}/.exec(c)[0]), Number(/\d{3}/.exec(c)[0])])], ov: 1 }];
  // "1.0 EARTH unit: EARTH 436A and either EARTH 436B or one EARTH elective at 300-level or higher"
  const either = /^([^:]*: )?((?:[A-Z]{2,8} ?\d{3}[A-Z]{0,2})) and either ([A-Z]{2,8} ?\d{3}[A-Z]{0,2}) or (one [A-Z]{2,8} [^.]*)$/.exec(t);
  if (either) {
    const w = wordsRule(either[4]);
    if (w.nc) return [{ r: 'all', c: codesIn(either[2]).items.flat() }, { g: 'n', n: 1, i: [{ r: 'all', c: codesIn(either[3]).items.flat() }, w] }];
  }
  // "Four additional courses from CS 200-CS 299, CS 300-CS 398, COMM 432": the ranges and the courses with them are
  // what to choose from (a course as a range of one); "CS 240, CS 241, and three of CS 340-CS 398": the courses
  // before the count are required.
  if (ranges.length) {
    const at = new RegExp(`\\b(?:at least |a minimum of )?(?:${NUMBER}|\\d+\\.\\d+) (?:additional |other |more )?(?:[A-Z]{2,8} )?(?:of|courses?|units?)\\b`, 'i').exec(t);
    const before = at && at.index > 0 ? codesIn(t.slice(0, at.index)).items : [];
    const tail = at ? t.slice(at.index) : t;
    const w = wordsRule(tail);
    const one = codesIn(tail).items.flat().map((c) => /^([A-Z]+)(\d{3})/.exec(c)).filter(Boolean).map((x) => [x[1], Number(x[2]), Number(x[2])]);
    return [...before.map((alt) => (alt.length > 1 ? { r: 'n', n: 1, c: alt } : { r: 'all', c: alt })), { t: w.t, rg: [...ranges, ...one], ...(w.u ? { u: w.u } : { nc: w.nc ?? 1 }), ...(w.min ? { min: w.min } : {}) }];
  }
  const codes = [...new Set(items.flat())];
  let m;
  // "Four of the following, two of which must be at the 300- or 400-level: ANTH 348, …": four.
  if ((m = new RegExp(`^${NUMBER} of the following,? [^:]*\\bof which\\b[^:]*: `, 'i').exec(t)) && num(m[1]) < codes.length) return [{ r: 'n', n: num(m[1]), c: codes }];
  // "at least six GER courses taught in German: GER 101, GER 102, …" over more than six: that many of them.
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional |other )?(?:[A-Za-z]+ ){0,4}?courses?\\b([^:]{0,60}):\\s*(?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t)) && !/\binclud|\brequired\b/i.test(m[0]) && !codesIn(m[0]).items.length && items.length > num(m[1])) return [{ r: 'n', n: num(m[1]), c: codes }];
  // "one of ECON 406, ECON 407", "three of …", "four of X, Y, Z, one of A, B": a number before them.
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional )?(?:of|courses? (?:chosen |selected )?from|(?:[A-Za-z]+ ){1,2}courses? (?:chosen |selected )?from)\\b:?`, 'i').exec(t))) {
    const rest = t.slice(m[0].length);
    // "four of ECON 422, …, ECON 426, one of ECON 421, STAT 331": two rules in one line.
    const more = new RegExp(`,\\s*${NUMBER} (?:additional )?of\\b`, 'i').exec(rest);
    if (more) return [...lineNodes(t.slice(0, m[0].length + more.index)), ...lineNodes(rest.slice(more.index + 1))];
    return [{ r: 'n', n: num(m[1]), c: codes }];
  }
  // "A statistics course (0.5 unit) from: X, Y", "one course in Canadian History from the following: …", "two
  // courses at the 400-level from …"
  if ((m = new RegExp(`^(an?|${NUMBER}) (?:additional |other )?(?:[A-Za-z-]+ ){0,5}?courses?(?: \\([^)]*\\))?(?: (?:in|at|on|of) [^:]+?)? (?:chosen |selected )?from\\b`, 'i').exec(t))) return [{ r: 'n', n: /^an?$/i.test(m[1]) ? 1 : num(m[1]), c: codes }];
  // "0.5 PHYS lab unit, from: PHYS 360A, PHYS 360B, …": that much of them, whatever each lab's size.
  if ((m = /^(\d+(?:\.\d+)?) [A-Z]{2,8} lab units?, (?:chosen )?from: /.exec(t))) return [{ t: t.slice(0, m[0].length - 2), u: Number(m[1]), pl: 1 }, { r: 'list', c: codes }];
  // "0.5 unit program elective chosen from: MATH 114, MATH 127, PHYS 111" (Biology)
  if ((m = /^(\d+(?:\.\d+)?) units? program electives? chosen from: /.exec(t))) return [{ r: 'n', n: Math.max(1, Math.round(Number(m[1]) / 0.5)), c: codes }];
  // "2.0 program elective units from: CS 200, HLTH 101…", "1.5 units at the 400-level from HIST 421, …": that many
  // units of them (0.5 a course). ("5.75 BIOL units: BIOL 130, …" without "from" lists what's required.)
  // (Also "0.5 BIOL or EARTH elective unit from: …" and "1.5 BIOL units, 0.5 must be at 400-level, from: …".)
  if ((m = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) (?:[A-Za-z-]+ ){0,5}?units?(?: (?:at|in|of) [^:]+?|,[^:]+?,)? (?:must be )?(?:chosen |selected )?(?:either )?from\b/i.exec(t))) return [{ r: 'n', n: Math.min(codes.length, Math.max(1, Math.round(Number(m[1]) / 0.5))), c: codes }];
  // "X and Y, or Z and W": one of these pairs.
  if (/\bor\b/.test(t) && /\band\b/.test(t) && items.length >= 4) {
    const sets = t.split(/,?\s+or\s+/).map((part) => codesIn(part).items.flat()).filter((s) => s.length);
    if (sets.length >= 2 && sets.every((s) => s.length >= 1)) return [{ g: 'n', n: 1, i: sets.map((s) => ({ r: 'all', c: s })) }];
  }
  // "MATH 235 or MATH 245", "CO 250 Introduction to Optimization or CO 255 …": one of them.
  // (An "and" in a title, "ECE 457A Co-operative and Adaptive Algorithms or MSCI 435 …", joins no courses.)
  const joins = new RegExp(`(?:\\band\\b|&)[\\s,]+(?:either |the equivalent |at least |any )?\\(?(?:an?\\b|${NUMBER}\\b|\\d+\\.\\d|(?:[A-Z]{2,8} ?)?\\d{3}[A-Z]{0,2}\\b|of\\b)|\\band/or\\b`, 'i');
  if (codes.length > 1 && /\bor\b/.test(t) && !joins.test(t.replace(/\(see [^)]*\)/gi, ' '))) return [{ r: 'n', n: 1, c: codes }];
  // Each course, cross-listed ones as alternatives: "GERON 201/HLTH 201" is one course. Words after them ("…, and
  // one other course taught in French at the 200-level or above") are a rule of their own.
  // (Named twice on a line, "GERON 201/HLTH 201 (… begin their studies with GERON 201/HLTH 201)", it's one course.)
  const seenItems = new Set();
  const each = items
    .filter((alt) => !seenItems.has([...alt].sort().join(' ')) && seenItems.add([...alt].sort().join(' ')))
    .map((alt) => {
      if (alt.length === 1) return { r: 'all', c: alt };
      const one = { r: 'n', n: 1, c: alt };
      SLASHED.add(one);
      return one;
    });
  const tail = new RegExp(`(?:,|;)?\\s*(?:and|plus)\\s+(${NUMBER}\\s+(?:additional|other|more)\\b[^;]*)$`, 'i').exec(t);
  const w = tail && !codesIn(tail[1]).items.length ? wordsRule(tail[1]) : null;
  return w && !w.info ? [...each, w] : each;
}

/** A list's items and the lists under each. Some pages close an item before its list ("<li>…from the following:</li>
 *  <ul>…</ul>"): a list straight inside a list belongs to the item before it. */
function itemsOf(list) {
  const items = [];
  const stray = [];
  for (const c of list.children ?? []) {
    const isList = c.tag === 'ul' || c.tag === 'ol';
    if (c.tag === 'li') items.push({ li: c, nested: c.children.filter((x) => x.tag === 'ul' || x.tag === 'ol') });
    else if (isList && items.length) items.at(-1).nested.push(c);
    else if (isList) stray.push(c);
  }
  return { items, stray };
}
const ownText = (li) => norm(li.children.filter((c) => !(c.tag === 'ul' || c.tag === 'ol')).map(textOf).join(''));
const isAlternatives = (items) => items.length >= 2 && items.slice(0, -1).every(({ li }) => /\bor[.:]?$/i.test(ownText(li)));
/** One item's nodes as one node: a few required courses together, or all of what it asks. A line of three or more
 *  single courses ("ARABIC 101R, ARABIC 102R, ARABIC 120R") is remembered as a list (LISTY): under "four of the
 *  following" its courses are choices, not a set to take together. */
const LISTY = new WeakSet();
/** "SYDE 552/BIOL 487": one course under two codes. On a list of electives, one more to choose from. */
const SLASHED = new WeakSet();
/** Lines of two or more courses with commas between them, not "and": a list's lines, each course a choice. */
const LINES = new WeakSet();
const asOne = (nodes) => {
  if (nodes.length === 1) return nodes[0];
  if (!nodes.every((x) => x.r === 'all')) return { g: 'all', i: nodes };
  const one = { r: 'all', c: [...new Set(nodes.flatMap((x) => x.c))] };
  if (nodes.length >= 3 && nodes.every((x) => x.c.length === 1)) LISTY.add(one);
  return one;
};
// "at least eight academic course units (16 courses) in History, including:": the plan's total in its subject.
const IN_SUBJECT = new RegExp(`^(?:at least |a minimum of )?(\\d+(?:\\.\\d+)?|${Object.keys(NUM).join('|')}) (?:academic )?(?:course )?units?(?: \\(\\d+ courses\\))? in ([A-Z][A-Za-z ,'’&-]+?),? including:?$`, 'i');

/** The list a lead names as its own ("List 1: One of", "Take two from List A: …", "One course from List B: …"), and
 *  the ones it draws on ("from either List 2 or List 3", "from List B, C, or D above", "either from List A or from
 *  List B: …"). pageSections joins them (joinLists). */
export function listNames(text) {
  const t = norm(text);
  const own = /^(?:[^:–—(]*?\bfrom )?[Ll]ist ([A-Z]|\d{1,2})\s*(?::|[–—-]\s|\()/.exec(t)?.[1] ?? /\bor from List ([A-Z]|\d{1,2}):/.exec(t)?.[1] ?? null;
  const said = /\b(?:from|either)\b[^:]*?\b[Ll]ists? ((?:[A-Z]|\d{1,2})(?:(?:,\s*(?:or |and )?| or | and )(?:from )?(?:[Ll]ists? )?(?:[A-Z]|\d{1,2})\b)+)/.exec(t)?.[1];
  const from = said ? [...new Set(said.replace(/\b(?:[Ll]ists?|from|or|and)\b/g, ' ').match(/\b(?:[A-Z]|\d{1,2})\b/g))] : [];
  return { own, from };
}
/** Marks a rule read from a line with the lists it names. */
const named = (nodes, text) => {
  const { own, from } = listNames(text);
  if (!own && !from.length) return nodes;
  const n = nodes.filter((x) => !x.info && (x.r === 'n' || x.r === 'all' || x.g || x.nc || x.u));
  if (n.length === 1) {
    if (own) n[0].ln = own;
    if (from.length) n[0].fr = from;
  }
  return nodes;
};
/**
 * Lists that point at each other, joined: "List 3: Three additional courses, which may be from either List 2 or List
 * 3" draws on both lists' courses; "Plus one additional course from List B, C, or D above" on those three's.
 * "Alternatively, students can take zero courses from List 1 and two courses from List 2" is another way of meeting
 * the two (alt). The marks go.
 */
export function joinLists(nodes, alt = null, headed = new Map()) {
  const lists = new Map(headed);
  for (const n of nodes) if (n.ln) lists.set(n.ln, [...codesOf([n])]);
  const out = nodes.map((n) => {
    if (!n.fr) return n;
    const known = n.fr.filter((x) => lists.has(x));
    if (known.length < n.fr.length) return n;
    const c = [...new Set(known.flatMap((x) => lists.get(x)))];
    const count = n.r === 'n' ? n.n : n.nc ?? (n.u ? Math.max(1, Math.round(n.u / 0.5)) : 1);
    return { r: 'n', n: count, c };
  });
  if (alt) {
    const i = nodes.findIndex((n) => n.ln === alt.zero);
    const j = nodes.findIndex((n) => n.ln === alt.from);
    if (i >= 0 && j > i) {
      out[i] = { g: 'n', n: 1, i: [{ g: 'all', i: [out[i], out[j]] }, { r: 'n', n: alt.n, c: lists.get(alt.from) }] };
      out.splice(j, 1);
    }
  }
  return out.map((x) => {
    if (!x.ln && !x.fr) return x;
    const { ln, fr, ...n } = x;
    return n;
  });
}

const spell = (c) => String(c).replace(/^([A-Z]+)(\d)/, '$1 $2');
/** "Three additional courses chosen from" over LS 271, LS 319 and "Any AFM, BUS, COMM, … courses": the count takes those
 *  subjects too, so it's a rule in words over its list (finishRules gives it the subjects), not three of the two. */
const orAny = (nodes, own) => {
  const at = nodes.findIndex((n) => n.r === 'n' && !n.t);
  if (!nodes.some((n) => n.anySubj) || at < 0 || nodes.some((n) => n.pl) || nodes.filter((n) => !n.anySubj).length > 1) return nodes;
  return [...nodes.filter((n) => n.anySubj), { t: own.replace(/:$/, ''), nc: nodes[at].n, pl: 1 }, { r: 'list', c: nodes[at].c }];
};
/** An item with lists under it ("Three of:" over courses; "Restricted electives (4.0 units):" over lines of them) →
 *  nodes. */
function itemNodes(text, nested) {
  // "Recreation and Sport Business elective courses (2.5 units): … electives have been categorized into the following
  // focus areas. Students may opt to choose courses from any of the areas …": the label with its size is the lead.
  const own = /^([^:]*\(\d+(?:\.\d+)? units?\):) .*\bcategorized into\b/.exec(text)?.[1] ?? text;
  const out = [];
  // "From TE List 1:" over its courses; "One must be CIVE 413 or CIVE 414" over all of the lists.
  const fromList = /^From TE List \w+:?$/i.test(own);
  const condition = /\bmust be\b/.test(own) ? lineNodes(own).filter((x) => x.ov) : [];
  if (fromList || condition.length) {
    const c = [...codesOf(nested.flatMap(listNodes))];
    if (c.length) return [...condition, { r: 'list', c }];
  }
  // "4.5 units: GEOG courses" over "1.0 unit: at or above 200-level", "1.0 unit: at or above 300-level", "2.5 units: at
  // 400-level" (Geography, 2023–24): the subject's courses, so many at each.
  const ofSubject = /^(\d+(?:\.\d+)?) units?: ([A-Z]{2,8}(?:(?:,| and\/or| and| or) [A-Z]{2,8})*) courses\b/.exec(own);
  if (ofSubject) {
    const parts = nested.flatMap((l) => itemsOf(l).items).map(({ li }) => /^(\d+(?:\.\d+)?) units?: at (or above )?(?:the )?(\d)00-level$/.exec(ownText(li)));
    if (parts.length && parts.every(Boolean) && Math.abs(parts.reduce((t, x) => t + Number(x[1]), 0) - Number(ofSubject[1])) < 1e-9) {
      return parts.map((x) => ({ t: x[0].replace(': at', `: ${ofSubject[2]} courses at`), u: Number(x[1]), subj: ofSubject[2].match(/[A-Z]{2,8}/g), min: Number(x[3]), ...(x[2] || x[3] === '4' ? {} : { max: Number(x[3]) }) }));
    }
  }
  // "9.0 Science elective units chosen from BIOL, CHEM, EARTH, MNS, PHYS, or SCI:" over how many of them at which level
  // (Science and Aviation): the count is the rule, and what's under it is shown with it.
  const science = /^(\d+(?:\.\d+)?) Science (?:elective )?units? chosen from:? ((?:[A-Z]{2,8}(?:, (?:or )?| or )?){3,})(?: \(excluding ([^)]*)\))?(?:, which must include)?:$/.exec(own);
  if (science) {
    const no = codesIn(science[3] ?? '').items.flat();
    const said = nested.flatMap((l) => itemsOf(l).items).map(({ li }) => ownText(li)).filter(Boolean);
    return [{ t: own.replace(/:$/, ''), u: Number(science[1]), subj: science[2].match(/[A-Z]{2,8}/g), ...(no.length ? { no } : {}) }, ...said.map((t) => ({ t: t.replace(/:$/, ''), info: 1 }))];
  }
  // "2.0 Science elective units from: BIOL, CHEM…, with the following conditions:": the count is the rule, the
  // conditions under it say which levels.
  if (/following conditions/i.test(own)) {
    const w = wordsRule(own);
    // "2.5 BIOL and CHEM elective units chosen with the following conditions:" over "1.5 units must be chosen from
    // List A: …" and "1.0 unit must be chosen either from List A or from List B: …": those two are the rule.
    const parts = nested.flatMap(listNodes).filter((x) => x.r === 'n');
    const units = Number(/^(\d+(?:\.\d+)?)/.exec(own)?.[1] ?? 0);
    if (parts.length && Math.abs(parts.reduce((t, x) => t + (x.n ?? 1) * 0.5, 0) - units) < 1e-9) return parts;
    if (!w.info) out.push(w);
    return out;
  }
  // What each item under it asks, one node an item ("CS 136 and CS 136L" stay together).
  const under = nested
    .flatMap((l) => {
      const sub = itemsOf(l);
      const strays = sub.stray.map((x) => listNodes(x));
      if (isAlternatives(sub.items)) return [listNodes(l)];
      return [
        ...strays,
        ...sub.items.flatMap(({ li: x, nested: xs }) => {
          const nodes = listNodes({ children: [{ ...x, children: [...x.children.filter((c) => c.tag !== 'ul' && c.tag !== 'ol'), ...xs] }] });
          // "Faculty of Arts courses: any additional SI course, ANTH 311/RS 361, …": the subject, with the courses.
          const line = xs.length ? '' : ownText(x);
          const any = [...line.matchAll(/\bany (?:additional |other )([A-Z]{2,8}) courses?\b/g)].map((y) => y[1]);
          const both = any.length && codesIn(line).items.length ? [[{ t: line, anySubj: any }]] : [];
          // "KIN 100 and KIN 100L" is a set to take together; "PHIL 201, PHIL 302" two courses.
          if (nodes.length > 1 && !/\band\b/.test(line.replace(/\([^)]*\)/g, '')) && line && nodes.every((y) => single(y) || alts(y))) LINES.add(nodes);
          return [...both, nodes];
        }),
      ];
    })
    .filter((x) => x.length)
    .map((nodes) => {
      const one = asOne(nodes);
      if (LINES.has(nodes)) LINES.add(one);
      return one;
    });
  // "The two required courses and equivalents are:", "Four of the following elective courses or equivalents:" (the
  // Management Sciences Option): what's on a line stands for its course ("MSCI 331 …; one of BME 411, CHE 521, …").
  if (/\bequivalents\b/i.test(own) && under.length > 1 && under.every((k) => !k.anySubj && codesOf([k]).size)) {
    const each = under.map((k) => ({ r: 'n', n: 1, c: [...codesOf([k])] })).map((k) => (k.c.length === 1 ? { r: 'all', c: k.c } : k));
    const n = leadKind(own)?.n;
    return n && n < each.length ? [{ r: 'n', n, c: [...new Set(each.flatMap((k) => k.c))] }] : each;
  }
  // "Any PHYS course", a line of the list: for the rule over the list (finishRules), not one of its courses.
  out.push(...under.filter((k) => k.anySubj));
  const kids = under.filter((k) => !k.anySubj);
  if (!kids.length) {
    out.push(...lineNodes(own));
    return out;
  }
  // "1.0 unit from (both courses must have same second language subject code, …):" over a line a language.
  if (/\bsame (?:second )?language\b/i.test(own)) {
    const lang = sameLanguage(own, kids);
    if (lang) {
      out.push(...lang);
      return out;
    }
  }
  // "0.5 unit of:" over "100-level or 200-level ENGL course": the amount, of what the line names.
  // Not when the line asks for an amount of its own, or is part of the lead ("six academic course units (12
  // courses) in Political Science, including:" over "10 PSCI courses at the 200-level or above").
  if (kids.length === 1 && !kids[0].r && !kids[0].g && kids[0].t && (kids[0].subj || kids[0].rg) && !/\bincluding\b/i.test(own)) {
    const w = wordsRule(own);
    const units = (x) => x.u ?? (x.nc ? x.nc * 0.5 : null);
    const same = units(kids[0]) == null || Math.abs(units(kids[0]) - (units(w) ?? 0)) < 1e-9;
    if ((w.u || w.nc) && !w.subj && !w.rg && same) {
      const { t: line, nc: _n, u: _u, ...what } = kids[0];
      out.push({ ...w, ...what, t: `${own} ${line}` });
      return out;
    }
  }
  // "remaining courses from the courses above or the following courses:" (Social Development Studies'
  // specializations: "six courses: at least four of: … remaining courses from …"): what's left of the count the
  // page gives, from those above and these. Marked; pageSections knows the count.
  // ("remaining courses (to a total of eight) from the balance of courses above and the following courses:", Studies
  // in Islam; "the remaining courses chosen from:", Jewish Studies: these alone; "up to three of:" beside "at least
  // five DAC courses", Digital Arts Communication: the rest is these, or more of the first.)
  const rest = new RegExp(`^(?:the )?remaining courses?(?: \\(to a total of ${NUMBER}\\))? (?:chosen |selected )?from(?: (?:the balance of |the )?(?:the )?(courses above) (?:and|or))?(?: the following)?(?: courses)?:?$`, 'i').exec(own);
  const upto = leadKind(own)?.upto;
  if (rest || upto) {
    const any = under.flatMap((k) => k.anySubj ?? []);
    out.splice(0, out.length, ...out.filter((x) => !x.anySubj || !under.includes(x)));
    out.push({ rest: 1, t: own.replace(/:$/, ''), c: [...codesOf(kids)], ...(rest?.[1] ? { of: num(rest[1]) } : {}), ...(upto || rest?.[2] ? { above: 1 } : {}), ...(any.length ? { subj: any } : {}) });
    return out;
  }
  const total = IN_SUBJECT.exec(own);
  if (total) out.push({ tsub: { u: num(total[1]), name: total[2] } });
  let kind = leadKind(own) ?? { all: 1 };
  // A lead's units in brackets that add up the rules under it ("Recreation courses (minimum of 10.5 units):"
  // over required courses and electives): all of them.
  // "Elective courses (1.0 unit):" over lines of courses by topic ("Policy courses: HLTH 410, SDS 312R/SWREN
  // 312R"), "Restricted elective courses (4.0 units):" over lines of them: that many units of all the courses on
  // the lines, where the lines hold more than it asks for.
  if (kind.sum) {
    const deep = (k) => (k.r === 'all' || (k.r === 'n' && !k.t) ? k.c : k.g === 'all' && k.i.every((x) => deep(x)) ? k.i.flatMap(deep) : null);
    const plain = kids.every((k) => single(k) || alts(k) || LISTY.has(k));
    const asked = kids.reduce((t, k) => t + unitsAsked(k), 0);
    const pool = kids.every((k) => deep(k)) ? [...new Set(kids.flatMap(deep))] : null;
    if (Math.abs(asked - kind.n * 0.5) < 1e-9 || /^required\b/i.test(own)) kind = { all: 1 };
    else if (pool && pool.length <= kind.n) {
      // Fewer courses than it asks for ("Recreation courses (minimum of 10.5 units):" over 13 required ones):
      // they're all required, and the rest is more of their subject, when they share one.
      const subj = [...new Set(pool.map((c) => /^[A-Z]+/.exec(c)[0]))];
      const left = kind.n * 0.5 - asked;
      out.push(...kids.flatMap((k) => (k.g === 'all' ? k.i : [k])));
      if (left > 0 && subj.length === 1 && !under.some((k) => k.anySubj)) out.push({ t: `${own.replace(/:$/, '')}: ${left.toFixed(1)} more ${left === 1 ? 'unit' : 'units'} of ${subj[0]} courses`, u: left, subj });
      return out;
    } else if (!plain && pool && pool.length > kind.n) {
      out.push({ r: 'n', n: kind.n, c: pool });
      return out;
    } else if (!plain) kind = { all: 1 };
  }
  // "3.0 academic course units chosen from:" over more than that ("AFM 322, …, AFM 326 (0.25 unit), …"): so many
  // units of them. Over what adds up to it (the Professional Accountant Specialization), all of it.
  if (kind.units) {
    const lines = nested.flatMap((l) => itemsOf(l).items.map((x) => ownText(x.li)));
    const noted = lines.flatMap((x) => [...x.matchAll(/\((\d\.\d+)(?: units?)?\)/g)].map((y) => Number(y[1])));
    const count = lines.reduce((t, x) => t + codesIn(x).items.length, 0);
    const sum = noted.reduce((a, b) => a + b, 0) + (count - noted.length) * 0.5;
    const plain = kids.every((k) => single(k) || alts(k) || k.r === 'all' || LISTY.has(k) || LINES.has(k) || (k.g === 'all' && k.i.every((x) => single(x) || alts(x))));
    if (plain && sum > kind.units + 1e-9) out.push({ t: own.replace(/:$/, ''), u: kind.units, pl: 1 }, { r: 'list', c: [...codesOf(kids)] });
    else out.push(...kids.flatMap((k) => (k.g === 'all' ? k.i : [k])));
    return out;
  }
  if (kind.list) {
    const c = [...codesOf(kids)];
    if (c.length) out.push({ r: 'list', c });
    return out;
  }
  // "one course in each of three fields:": one of each item's courses, from that many items.
  if (kind.each) {
    const fields = kids.map((k) => ({ r: 'n', n: 1, c: [...codesOf([k])] })).filter((k) => k.c.length);
    out.push({ g: 'n', n: Math.min(kind.n ?? fields.length, fields.length), i: fields });
    return out;
  }
  // "4.0 units, at least 2.0 of which are at the 300- or 400-level, from the following list:": the count, in words,
  // from the courses listed. ("5.0 units distributed as follows:" and "plan-level requirements:" only gather.)
  const counted = kind.all && /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(own) && !/distributed|plan-level|includ(?:e|ing)|requirements/i.test(own) ? wordsRule(own) : null;
  // A count that is the rules under it ("six additional courses …:" over six courses) adds nothing.
  const lead = counted && (counted.nc || counted.u) && (counted.nc ?? Math.round((counted.u ?? 0) / 0.5)) !== termLoad(kids) ? [counted] : [];
  // "1.0 unit Natural/Physical Sciences from:" over its own lines of courses, some of them a course with its
  // lab: a list to choose from (every course on the lines), where there are more than it asks for.
  const onlyCourses = (k) => Boolean(k.r) || (k.g && k.i.every(onlyCourses));
  const picks = lead.length && !counted.subj && !counted.rg && CHOOSES_FROM.test(own.trim()) && kids.every(onlyCourses) ? [...codesOf(kids)] : [];
  if (picks.length > (counted?.nc ?? Math.round((counted?.u ?? 0) / 0.5))) {
    out.push({ ...counted, pl: 1 }, { r: 'list', c: picks });
    return out;
  }
  // "11 courses chosen from the following:" over lines of courses: all of their courses are the choices.
  const choices = (k) => (single(k) || alts(k) || LISTY.has(k) ? k.c : k.g === 'all' && k.i.every((x) => single(x) || alts(x) || LISTY.has(x) || (!x.r && !x.g)) ? k.i.flatMap((x) => x.c ?? []) : null);
  if (kind.n && kids.length < kind.n && kids.every(choices)) {
    out.push({ r: 'n', n: kind.n, c: [...new Set(kids.flatMap(choices))] });
    return out;
  }
  // "eight additional courses from:" over lines of courses by subject ("PHIL 201, PHIL 302"), "one of the following
  // approved courses:" over one line of them, "four courses from the following:": every course on them is a choice,
  // unless a line is a set to take together ("PHYS 242 and PHYS 242L").
  const plain = (k) => single(k) || alts(k) || LISTY.has(k) || LINES.has(k) || (k.g === 'all' && k.i.every(plain));
  const loners = kind.n && (kids.length === 1 || (kind.n > 1 && (/\bcourses?\b/i.test(own) || /\bof:?$/i.test(own)))) && !/\bsets?\b/i.test(own) && kids.every(plain);
  if (loners && kids.some((k) => !single(k) && !alts(k))) {
    const c = [...codesOf(kids)];
    if (c.length > kind.n) {
      const any = under.flatMap((k) => k.anySubj ?? []);
      if (any.length) out.push({ t: own.replace(/:$/, ''), nc: kind.n, pl: 1 }, { r: 'list', c });
      else out.push({ r: 'n', n: kind.n, c });
      return out;
    }
  }
  // (More asked for than there are lines: a line of two courses is two choices as well.)
  const loose = (k) => choices(k) ?? (k.r === 'all' ? k.c : null);
  if (kind.n && kids.length < kind.n && kids.every(loose)) {
    out.push({ r: 'n', n: kind.n, c: [...new Set(kids.flatMap(loose))] });
    return out;
  }
  // A list or a subject: "three courses (1.5 units) from the following:" over lines of courses and "any EASIA
  // course(s)"; "six courses from any of CROAT, REES, RUSS, or courses on the list of … approved courses:". Every
  // course on the lines is a choice ("RS 100, RS 204" is two), and so is every course of the subjects: the lead
  // as a rule over that list (finishRules gives it the subjects of "any … course" lines).
  const leadSubjects = kind.n && /\bor courses on the list\b/i.test(own) ? wordsRule(own).subj : null;
  if (kind.n && (leadSubjects || under.some((k) => k.anySubj)) && /\bcourses?\b[^:]*\bfrom\b/i.test(own) && kids.every((k) => single(k) || alts(k) || k.r === 'all')) {
    out.push({ t: own.replace(/:$/, ''), nc: kind.n, pl: 1, ...(leadSubjects ? { subj: leadSubjects } : {}) }, { r: 'list', c: [...new Set(kids.flatMap((k) => k.c))] });
    return out;
  }
  // "Three additional courses chosen from" over CO 330, CO 331, … and "CO 430 to CO 487, excluding CO 480": one count
  // over those numbers.
  const spans = kids.filter((k) => !k.r && !k.g && k.rg && k.nc === 1 && !k.min);
  if (kind.n > 1 && spans.length && kids.every((k) => spans.includes(k) || ((single(k) || alts(k)) && k.c.every((c) => /^[A-Z]+\d{3}$/.test(c))))) {
    const one = (c) => [/^[A-Z]+/.exec(c)[0], Number(c.slice(-3)), Number(c.slice(-3))];
    const no = [...new Set(spans.flatMap((k) => k.no ?? []))];
    out.push({ t: `${own.replace(/[:.]$/, '')}${/\bfrom$/i.test(own.replace(/[:.]$/, '')) ? ' these' : ''}: ${under.flatMap((k) => (k.c ? [spell(k.c[0])] : k.t ? [k.t] : [])).join(', ')}`, nc: kind.n, rg: [...kids.flatMap((k) => (k.c ? k.c.map(one) : k.rg))], ...(no.length ? { no } : {}) });
    return out;
  }
  if (kind.n && kids.every((k) => k.r === 'list')) {
    out.push({ r: 'n', n: kind.n, c: [...new Set(kids.flatMap((k) => k.c))] });
    return out;
  }
  // Every item a course (or cross-listed course), or for "n of", lines of courses: a rule over them.
  if (kids.every((k) => single(k) || alts(k) || (kind.n && LISTY.has(k)))) {
    const c = [...new Set(kids.flatMap((k) => k.c))];
    if (lead.length) out.push(...lead.map((l) => (l.subj || l.rg || l.pl ? l : { ...l, pl: 1 })), { r: 'list', c });
    else if (kind.all && kids.every(single)) out.push({ r: 'all', c });
    else if (kind.all) out.push(...kids);
    else out.push({ r: 'n', n: kind.n, c });
    return out;
  }
  // "1.5 units Languages from:" over "0.5 unit of: … ENGL course" and "1.0 unit … same second language": a lead
  // that only adds up the rules under it is their heading, not a rule of its own.
  const sums = lead.length && lead[0].u && Math.abs(kids.reduce((t, k) => t + unitsAsked(k), 0) - lead[0].u) < 1e-9;
  if (kind.all) out.push(...(sums ? [{ t: lead[0].t, info: 1 }] : lead), ...kids.flatMap((k) => (k.g === 'all' ? k.i : [k])));
  else {
    // "two of the following:" over "CMW 201 and CMW 202 (two terms of Worship Practicum)" and "MUSIC 222, MUSIC 232,
    // MUSIC 233": a line of several courses offers each of them.
    const each = kind.n > 1 ? kids.flatMap((k) => (!LINES.has(k) ? [k] : k.g === 'all' ? k.i : k.r === 'all' ? k.c.map((x) => ({ r: 'all', c: [x] })) : [k])) : kids;
    if (kind.n > 1 && each.every((k) => single(k) || alts(k))) out.push({ r: 'n', n: kind.n, c: [...new Set(each.flatMap((k) => k.c))] });
    else out.push({ g: 'n', n: kind.n, i: each });
  }
  return out;
}

/**
 * "The Building Structures Specialization requires a minimum of five TEs from the list below, of which one must be
 * CIVE 413 or CIVE 414." over the courses: that many of them, not all. (Where the lists below ask for that many
 * themselves, "Two required courses" and "At least two additional TEs from the list below.", they're the rule.)
 */
export function electivesFrom(nodes, text) {
  const m = new RegExp(`\\bSpecialization requires (?:a|at) minimum of ${NUMBER} TEs from the lists? below(?:, of which (one must be [^.:]+))?`, 'i').exec(text);
  const at = nodes.findIndex((n) => n.nc && !n.ov && /\bTEs from the lists? below\.?$/.test(n.t ?? ''));
  if (!m && at < 0) return nodes;
  const n = m ? num(m[1]) : nodes[at].nc;
  const from = nodes.filter((x, k) => k > at && x.c && x.r !== 'n');
  const rest = nodes.filter((x, k) => k !== at && !from.includes(x));
  // (The section's own count covers what else it asks for; a line's "At least three TEs from the list below" doesn't.)
  const more = m ? n - rest.reduce((t, x) => t + (x.ov || x.info ? 0 : Math.round(unitsAsked(x) / 0.5)), 0) : n;
  const c = [...new Set(from.flatMap((x) => x.c))];
  return more > 0 && c.length > more ? [...rest, ...(m?.[2] ? lineNodes(m[2].trim()) : []), { r: 'n', n: more, c }] : nodes;
}

/** A list (ul/ol) → nodes. */
export function listNodes(list) {
  const out = [];
  const { items, stray } = itemsOf(list);
  for (const l of stray) out.push(...listNodes(l));
  // "X, or" / "Y": items that are alternatives, one group.
  if (isAlternatives(items)) {
    const each = items.map(({ li, nested }) => listNodes({ children: [li, ...nested] })).filter((x) => x.length);
    if (each.length >= 2) return [...out, { g: 'n', n: 1, i: each.map(asOne) }];
  }
  for (const { li, nested } of items) {
    const own = ownText(li);
    // "Term 1A (Fall):" and its courses: a term of a term-by-term curriculum (pageSections makes it a section).
    const term = TERM_ITEM.exec(own);
    if (term) {
      const kids = [...lineNodes(own.slice(term[0].length)), ...nested.flatMap(listNodes)];
      if (kids.length) out.push({ term: (term[1] ?? term[2]).toUpperCase(), i: kids });
      continue;
    }
    if (!nested.length) {
      out.push(...named(lineNodes(own), own));
      continue;
    }
    // "Year One Science sequences are chosen from:", "… with associated labs include:" (General and Honours Science):
    // what a condition above means by the word, not more courses.
    // ("… labs associated with the two chosen Year One Science lecture units (any two sets from the following four
    // subject sets):")
    if (/\bsequences (?:are chosen from|with associated labs include):?$|\bsubject sets\)(?:, plus associated lab courses)?:$/i.test(own)) {
      const c = [...codesOf(nested.flatMap(listNodes))];
      if (c.length) out.push({ r: 'list', c });
      continue;
    }
    // (Whichever way the item is read, its rule knows the lists its lead names.)
    out.push(...named(orAny(itemNodes(own, nested), own), own));
  }
  // "0.5 unit … from: pure sciences plus ENVS, ERS": the subjects of the line it names, too.
  for (const w of out) {
    const named = w.t && /from:?\s*([a-z ]+?) plus /i.exec(w.t)?.[1];
    const ref = named && out.find((x) => x !== w && x.subj && x.t?.toLowerCase().includes(`${named.toLowerCase()} from`));
    if (ref) w.subj = [...new Set([...ref.subj, ...(w.subj ?? [])])];
  }
  return out;
}

/** Consecutive single required courses as one "all of" rule, the way the later calendars list them. */
function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const prev = out.at(-1);
    if (prev && ((n.r === 'all' && prev.r === 'all') || (n.r === 'list' && prev.r === 'list'))) prev.c = [...new Set([...prev.c, ...n.c])];
    // "One technical elective" twice: "2 technical electives".
    else if (prev && !n.r && !n.g && n.nc && prev.nc && !prev.r && !prev.g && (prev.base ?? prev.t) === n.t && /^One /.test(n.t)) {
      prev.base ??= prev.t;
      prev.nc += n.nc;
      prev.t = `${prev.nc} ${n.t.slice(4)}s`;
    } else out.push(n.r ? { ...n, c: [...n.c] } : { ...n });
  }
  for (const n of out) delete n.base;
  return out;
}

// Headings over lists to choose from rather than lists of required courses: "Technical Electives", "List A",
// "Theme areas".
const CHOOSE = /^(?!.*\bcurriculum$).*electives?\b|^lists?\b|^list [a-z0-9]{1,3}\b|course lists?$/i;
// Work-term reports and co-op courses are taken on work terms, not in a term's courses.
const WORK = /^(WKRPT|COOP)\d/;
// A paragraph that is a line of requirements: "FR 151, FR 152, FR 192A, FR 192B (see Note 1)."
const REQ_P = /^[A-Z]{2,8} ?\d{3}[A-Z]{0,2}\b/;
// "Three additional CS courses chosen from CS 340-CS 398, CS 440-CS 489."
// (Also "Plus one additional course from List B, C, or D above".)
// (And "Three additional 300- or 400-level AMATH courses.")
const REQ_COUNT = new RegExp(`^(?:plus )?${NUMBER} (?:additional |other )?(?:\\d00-(?: or \\d00-)?level )?(?:[A-Z]{2,8} |math )?(?:courses?|units?|of)\\b`, 'i');
const SWAP_P = new RegExp(`^${NUMBER} [A-Z]{2,8} courses?\\. .+ may be substituted for one of the ${NUMBER}\\.?$`, 'i');
const PROSE_P = /\b(is|are|was|were|will|must|should|may|can|students?|recommended|encouraged)\b/i;
// A part of a page that is a plan of its own: a major's specializations, each diploma on a page of diplomas.
const SUB_HEAD = /\bspecialization$|^(?:diploma|certificate|specialization|option) in\b|\b(?:diploma|certificate)(?: [IVX]+)?$/i;

const codesOf = (nodes, out = new Set()) => {
  for (const n of nodes ?? []) {
    for (const c of n.c ?? []) out.add(c);
    codesOf(n.i, out);
  }
  return out;
};
/** Rules without work-term courses; rules left with none go. */
const withoutWork = (nodes) =>
  nodes.flatMap((n) => {
    if (n.c) {
      const c = n.c.filter((x) => !WORK.test(x));
      return c.length === n.c.length ? [n] : c.length ? [{ ...n, c }] : [];
    }
    if (n.i) {
      const i = withoutWork(n.i);
      return i.length ? [{ ...n, i }] : [];
    }
    return [n];
  });

/**
 * The content → {sections: [{h, r, l: [], sub}], prose: [{t, sub}]}, by heading. A section knows the headings
 * above it: under "Notes" or "Co-op" it's left out, under "Technical Electives" or "List A" its courses are a list
 * to choose from, and under "Welding and Joining Specialization" it belongs to that plan (sub). "Term 1A (Fall):"
 * items become sections of their own ("1A Term", the later calendars' name), and once a page has them, sections
 * that only sum up their courses ("Credit Courses") go. Prose is kept for averages and plans described in words.
 */
export function pageSections(content, title) {
  const raw = [{ h: title, heads: [], nodes: [], text: [] }];
  const stack = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      if (!c.tag) continue;
      const hm = /^h([1-6])$/.exec(c.tag);
      const cur = raw.at(-1);
      if (hm) {
        // "Term 3B (Fall)": the later calendars' "3B Term".
        // "Table B – Welding and Joining Specialization": the specialization.
        const h = norm(textOf(c))
          .replace(/^Term (\d[AB])\b.*$/i, '$1 Term')
          .replace(/^Table [A-Z0-9]{1,2}\s*[–—-]\s*/i, '');
        if (!h) continue;
        const lv = Number(hm[1]);
        while (stack.length && stack.at(-1).lv >= lv) stack.pop();
        // "Legend for the Tables Below", under "Notes" (Computer and Electrical Engineering, 2021–22): the tables
        // after it are the curriculum, not notes.
        if (/^legend for the (?:next )?tables\b/i.test(h)) while (stack.length && /^notes?$/i.test(stack.at(-1).h)) stack.pop();
        stack.push({ lv, h });
        raw.push({ h, heads: stack.map((x) => x.h), nodes: [], text: [] });
      } else if (c.tag === 'ul' || c.tag === 'ol') {
        cur.nodes.push(...listNodes(c));
        if (!c.table) cur.text.push(norm(textOf(c)));
      } else if (c.tag === 'p') {
        const t = norm(textOf(c));
        if (!t) continue;
        const other = new RegExp(`^Alternatively, students can take zero courses from List (\\w+) and ${NUMBER} courses from List (\\w+)`, 'i').exec(t);
        if (other) cur.alt = { zero: other[1], n: num(other[2]), from: other[3] };
        if (!c.lead && ((REQ_P.test(t) || REQ_COUNT.test(t)) && !PROSE_P.test(t) || SWAP_P.test(t))) cur.nodes.push(...named(lineNodes(t), t));
        cur.text.push(t);
      } else if (c.tag === 'table') {
        cur.nodes.push(...tableNodes(c));
      } else walk(c);
    }
  };
  if (content) walk(content);
  const sections = [];
  const prose = [];
  const made = new Map();
  // Lists named by their headings ("List B - Environmental Chemistry and Biology"), for a rule that draws on several.
  const headed = new Map();
  for (const x of raw) {
    const name = /^List ([A-Z]|\d{1,2})\b/.exec(x.h)?.[1];
    if (!name || x.heads.some((h) => SKIP_HEAD.test(h))) continue;
    const sub = [...x.heads].reverse().find((h) => SUB_HEAD.test(h) && h !== title) ?? '';
    if (!headed.has(sub)) headed.set(sub, new Map());
    headed.get(sub).set(name, [...codesOf(x.nodes.filter((n) => !n.fr))]);
  }
  for (const [k, x] of raw.entries()) {
    if (x.heads.some((h) => SKIP_HEAD.test(h))) continue;
    // A legend's heading ("F - fall term") over the lists after it: they're the section above's.
    if (/^legend$/i.test(x.h)) x.h = x.heads.at(-2) ?? title;
    const sub = [...x.heads].reverse().find((h) => SUB_HEAD.test(h) && h !== title) ?? null;
    const choose = x.heads.some((h) => CHOOSE.test(h));
    prose.push(...x.text.map((t) => ({ t, sub })));
    let own = [];
    const terms = [];
    for (const n of withoutWork(x.nodes)) (n.term ? terms : own).push(n);
    // "Any additional course from List 1", first on List 2 of the Communication Skills Requirement.
    const also = /\bAny additional course from List (\w+)\b/.exec(x.text.join(' '))?.[1];
    if (also && own[0]?.r === 'n' && headed.get(sub ?? '')?.has(also)) own[0] = { ...own[0], c: [...new Set([...own[0].c, ...headed.get(sub ?? '').get(also)])] };
    own = electivesFrom(own, x.text.join(' '));
    own = joinLists(own, x.alt, headed.get(sub ?? '') ?? new Map());
    // "Theme 1: Physics", "Theme 2: Chemistry", … (the Life Sciences and Physical Sciences Options, Applied
    // Mathematics' Engineering Specialization, the Urban Studies Minor): one theme, its core and electives. The
    // sub-themes under them only suggest which electives go together.
    const theme = x.heads.find((h) => /^Theme(?: \d+)?:|^Theme \d+\b/i.test(h));
    if (theme) {
      if (x.h !== theme || !own.length) continue;
      let group = made.get(`themes ${sub ?? ''}`);
      if (!group) {
        group = { g: 'n', n: 1, i: [] };
        const sec = { h: '', r: [group], l: [], sub };
        sections.push(sec);
        made.set(`themes ${sub ?? ''}`, group);
        made.set(`themes ${sub ?? ''} section`, sec);
      }
      const all = merge(own);
      group.i.push({ g: 'all', i: [{ t: theme, info: 1 }, ...all] });
      // The heading names them all: the checklist shows one at a time, the one furthest along.
      made.get(`themes ${sub ?? ''} section`).h = `One of ${group.i.length} themes: ${group.i.map((x) => x.i[0].t.replace(/^Theme(?: \d+)?:\s*/i, '')).join(' · ')}`;
      continue;
    }
    // "…requires successful completion of six courses:" / "at least four of: …" / "remaining courses from the
    // courses above or the following courses: …": the rest of the six, from both lists.
    const restAt = own.findIndex((n) => n.rest);
    if (restAt >= 0) {
      const { t, c, of, above, subj } = own[restAt];
      const said = of ?? num(x.text.map((y) => new RegExp(`\\bcompletion of ${NUMBER} courses\\b|\\bunits \\(${NUMBER} courses\\)`, 'i').exec(y)).filter(Boolean).map((y) => y[1] ?? y[2])[0] ?? 0);
      const before = own.slice(0, restAt);
      const left = said ? said - termLoad(before) : 0;
      const more = [...new Set([...(subj ?? []), ...(above ? before.flatMap((y) => (!y.r && !y.g && y.subj) || []) : [])])];
      own.splice(restAt, 1, ...(left > 0 ? [{ t, nc: left, pl: 1, ...(more.length ? { subj: more } : {}) }, { r: 'list', c: [...new Set([...(above ? codesOf(before) : []), ...c])] }] : [{ r: 'list', c }]));
    }
    const r = merge(choose ? own.map((n) => (n.r === 'all' || SLASHED.has(n) ? { r: 'list', c: n.c } : n)) : own);
    // Lists under a heading of lists ("Technical Electives" › "Fluid Mechanics") are that section's lists, with the
    // count its prose gives ("Seven technical electives (TEs) are required…"), as in the later calendars.
    const up = x.heads.length >= 2 && CHOOSE.test(x.heads.at(-2)) ? raw.slice(0, k).findLast((y) => y.heads.length === x.heads.length - 1 && y.h === x.heads.at(-2)) : null;
    if (up && r.length) {
      let sec = made.get(up);
      if (!sec) {
        const count = up.text.map((t) => new RegExp(`^(?:The )?${NUMBER} (?:[A-Za-z]+ ){0,3}(?:electives|courses)\\b[^.]*\\b(?:required|chosen|to be taken)\\b[^.]*`, 'i').exec(t)?.[0]).find(Boolean);
        const w = count ? wordsRule(count.replace(/^The /i, '')) : null;
        sec = { h: up.h, r: w?.nc || w?.u ? [{ ...w, pl: 1 }] : [], l: [], sub };
        sections.push(sec);
        made.set(up, sec);
      }
      sec.l.push({ h: x.h, r, l: [] });
      continue;
    }
    if (r.length) {
      const sec = { h: x.h, r, l: [], sub };
      sections.push(sec);
      made.set(x, sec);
    }
    for (const t of terms) {
      const tr = merge(withoutWork(t.i));
      if (tr.length) sections.push({ h: `${t.term} Term`, r: tr, l: [], sub, term: 1 });
    }
  }
  // "One TE must be from TE List C (Natural Science Technical Electives)", and that list's own "Choose one": asked
  // for once, by the rule.
  const saysList = new Set(sections.flatMap((x) => [x, ...x.l]).flatMap((x) => x.r.flatMap((n) => (n.t && !n.info ? [...n.t.matchAll(/\bmust be from (?:TE )?List ([A-Z0-9])\b/g)].map((m) => m[1]) : []))));
  for (const x of sections.flatMap((y) => [y, ...y.l])) {
    const of = /\bList ([A-Z0-9])\b/.exec(x.h ?? '')?.[1];
    if (of && saysList.has(of) && x.r.length === 1 && (x.r[0].r === 'n' || x.r[0].g === 'n')) x.r = [{ r: 'list', c: [...codesOf(x.r)] }];
  }
  // A page with a term-by-term curriculum: its terms say where each course goes, so other sections' lists of the
  // same courses ("Credit Courses", "Non-Credit Courses") only sum them up. (Not a specialization's own: "Required
  // courses: ECE 313, ECE 318" of Communications and Signal Processing.)
  const inTerms = codesOf(sections.filter((x) => x.term).flatMap((x) => x.r));
  const out = sections
    .map((x) => (x.term || x.l.length || !inTerms.size || x.sub ? x : { ...x, r: x.r.map((n) => (n.r === 'all' ? { ...n, c: n.c.filter((c) => !inTerms.has(c)) } : n)).filter((n) => !n.c || n.c.length) }))
    .filter((x) => x.r.length || x.l.length);
  return { sections: out.map(({ term, ...x }) => x), prose };
}

/**
 * A table of courses → nodes. The 2021–22 Engineering curricula are tables of terms (Term | Course and Title | Cls |
 * Tut | Lab: "1A Fall | CHE 102 Chemistry for Engineers", then the term's other courses), as term markers like
 * listNodes's ("CSE† Complementary Studies Elective" is one CSE, "TE‡ Technical Elective" one technical elective);
 * other tables whose rows start with a course are those courses.
 */
export function tableNodes(table) {
  const rows = findAll(table, (n) => n.tag === 'tr').map((tr) => tr.children.filter((x) => x.tag === 'td' || x.tag === 'th').map((x) => norm(textOf(x))));
  const head = rows[0]?.map((x) => x.toLowerCase()) ?? [];
  const iCourse = head.findIndex((x) => /^course/.test(x));
  if (head[0] === 'term' && iCourse > 0) {
    const out = [];
    let cur = null;
    for (const r of rows.slice(1)) {
      const term = /^(?:(?:Academic )?Term )?(\d[AB])\b/i.exec(r[0] ?? '');
      if (term) {
        cur = { term: term[1], i: [] };
        out.push(cur);
      }
      // Rows after a term's first leave out its Term cell.
      const cell = term || r.length >= head.length ? r[iCourse] : r[iCourse - 1];
      if (!cur || !cell) continue;
      if (/^CSE\b/.test(cell)) cur.i.push({ t: 'One CSE', nc: 1 });
      else if (/^TE\b/.test(cell)) cur.i.push({ t: 'One technical elective', nc: 1, pl: 1 });
      else cur.i.push(...lineNodes(cell));
    }
    return out.filter((x) => x.i.length);
  }
  const codes = rows.map((r) => /^([A-Z]{2,8}) ?(\d{3}[A-Z]{0,2})\b/.exec(r[0] ?? '')).filter(Boolean).map((m) => `${m[1]}${m[2]}`);
  return codes.length >= 2 ? [{ r: 'all', c: [...new Set(codes)] }] : [];
}

/**
 * A plan described in words → rules: "The Philosophy Minor requires successful completion of a minimum of four
 * academic course units (eight courses) in Philosophy" → 4.0 units of PHIL (subjects: name → code, lower case).
 * Words the grid can't check (no subjects it knows) are a line to tick by hand.
 */
export function proseRules(text, subjects = new Map()) {
  const out = [];
  const sentences = String(text).split(/(?<=\.)\s+(?=[A-Z])/);
  for (const raw of sentences) {
    const t = norm(raw).replace(/\s+([,.;:])/g, '$1');
    if (!/\b(requires?|consists? of|must (?:successfully )?complete|successful completion of)\b/i.test(t)) continue;
    const m = new RegExp(`\\b(?:a minimum of |at least )?(\\d+(?:\\.\\d+)?|${Object.keys(NUM).join('|')}) (?:academic )?(?:course )?(units?|courses)\\b`, 'i').exec(t);
    if (!m || /average/i.test(t.slice(0, m.index))) continue;
    const n = num(m[1]);
    const units = /^units?$/i.test(m[2]);
    const lv = /\b(\d)00-level or (?:higher|above)\b/.exec(t)?.[1];
    // "… in Classical Studies, Greek, or Latin with a minimum …": the subjects, by name.
    const names = /\bin\s+([A-Z][A-Za-z ,'’&-]+?)(?:\s+with\b|\s+at\b|\s*\(|[.;]|$)/.exec(t.slice(m.index))?.[1];
    const subj = names
      ? names
          .split(/,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/)
          .map((x) => subjects.get(x.trim().toLowerCase()))
          .filter(Boolean)
      : [];
    const rule = { t: t.replace(/\s*with a minimum cumulative [^.]*average of \d+%/i, '') };
    if (subj.length) Object.assign(rule, units ? { u: n } : { nc: n }, { subj: [...new Set(subj)] }, lv ? { min: Number(lv) } : {});
    out.push(rule);
  }
  return out;
}

// ---------------- names and slugs ----------------

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
const fieldKey = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** A later calendar's plan → its key: "Major|H|economics", "Minor||economics", "Specialization||economics|applied mathematics". */
export function planKey(p) {
  const t = p.t;
  if (t === 'Major') {
    const kind = /Joint Honours/i.test(p.n) ? 'JH' : /Four-Year General/i.test(p.n) ? '4G' : /Three-Year General/i.test(p.n) ? '3G' : 'H';
    return `Major|${kind}|${fieldKey(p.n.replace(/\s*\(.*$/, ''))}`;
  }
  if (t === 'Specialization') {
    const parent = /\(([^)]+)\)\s*$/.exec(p.n)?.[1] ?? '';
    return `Specialization||${fieldKey(p.n.replace(/\s*\(.*$/, '').replace(/\s*Specialization$/i, ''))}|${fieldKey(parent.replace(/^Bachelor of .*$/, ''))}`;
  }
  if (t === 'Degree Requirements') return `Degree Requirements||${fieldKey(p.n.replace(/\s*\(.*$/, '').replace(/\s*Degree Requirements$/i, ''))}`;
  return `${t}||${fieldKey(p.n.replace(/\s*\(.*$/, '').replace(new RegExp(`^${t}s? in |\\s*${t}s?$`, 'i'), ''))}`;
}
const TYPE_OF = (title) => (/\bspecializations?\b/i.test(title) ? 'Specialization' : /\bminor\b/i.test(title) ? 'Minor' : /\boption\b/i.test(title) ? 'Option' : /\bdiplomas?\b/i.test(title) ? 'Diploma' : /\bcertificate\b/i.test(title) ? 'Certificate' : /degree requirements/i.test(title) ? 'Degree Requirements' : 'Major');

// A faculty's usual degree, to tell plans of one name apart (Mathematical Physics in Mathematics and in Science).
const DEGREE = { ARTS: 'Bachelor of Arts', MATH: 'Bachelor of Mathematics', SCI: 'Bachelor of Science', ENV: 'Bachelor of Environmental Studies', ENG: 'Bachelor of Applied Science', HEA: 'Bachelor of Science', SOCIAL: 'Bachelor of Social Work' };
const GENERIC = /^(degree requirements|requirements|plan requirements|program requirements|overview|overview and degree requirements)$/i;

/**
 * What a page's plan is: {name, type, kind, field, degree}. "Honours Economics" → a major, H, Economics;
 * "Four-Year General French" → 4G; "Joint Pure Mathematics" → JH; "General Kinesiology" (Health) → 4G;
 * "Bachelor of Computer Science (Data Science)" → Data Science, BCS; "Degree Requirements" under a section
 * "Bachelor of Accounting and Financial Management" → that major; "Bachelor of Arts Breadth Requirements" and
 * "Degree Requirements for all Math Students" → the degree's requirements.
 */
export function planName(title, section, prefix) {
  let name = GENERIC.test(title) && section ? section : title;
  if (/breadth requirements$/i.test(name) || /^degree requirements for (all )?math/i.test(name)) {
    const degree = /^degree requirements for/i.test(name) ? 'Bachelor of Mathematics' : name.replace(/\s*breadth requirements$/i, '');
    return { name: `${degree} Degree Requirements`, type: 'Degree Requirements', kind: null, field: degree, degree };
  }
  const type = TYPE_OF(name);
  // "Honours Biochemistry, Biotechnology Specialization": Biotechnology, of Biochemistry.
  const sci = type === 'Specialization' && /^(?:Honours |Joint )?(.+?), (.+?) Specialization$/i.exec(name);
  if (sci) return { name, type, kind: null, field: sci[2], degree: null, parent: sci[1] };
  if (type !== 'Major') {
    const field = name.replace(/\s*\((?:co-op|regular)[^)]*\)/gi, '').replace(/\s*Specializations?$/i, '').replace(/^(?:Diploma|Certificate)s? in /i, '').replace(/\s*(?:Minor|Option|Diploma|Certificate)$/i, '');
    return { name, type, kind: null, field, degree: null };
  }
  let kind = null;
  let degree = null;
  let field = name.replace(/\s*\((?:co-op|regular)[^)]*\)/gi, '').replace(/^Co-operative\s+/i, '').replace(/^The\s+/i, '');
  const pre = /^(Honours|Joint Honours|Joint|Three-Year General|Four-Year General|3-Year General|3-Yr General|4-Year General|General)\s+(.+)$/i.exec(field);
  if (pre) {
    const k = pre[1].toLowerCase();
    kind = /joint/.test(k) ? 'JH' : /^(three|3)/.test(k) ? '3G' : /^(four|4|general)/.test(k) ? '4G' : 'H';
    field = pre[2].replace(/^Co-operative\s+/i, '');
  }
  // "Bachelor of Computer Science (Data Science)", "Bachelor of Mathematics (Computer Science)": the field in brackets.
  let m = /^(Bachelor of [A-Za-z ]+?)\s*\(([^)]+)\)$/.exec(field);
  if (m) [, degree, field] = m;
  else if ((m = /^(Bachelor of [A-Za-z ]+)$/.exec(field))) {
    degree = m[1];
    field = m[1].replace(/^Bachelor of /, '');
  }
  // "Psychology (Bachelor of Arts)", "Psychology Bachelor of Science": the degree, apart.
  if ((m = /\s*\(?(Bachelor of [A-Za-z ]+?)\)?$/.exec(field)) && m.index > 0) {
    degree = m[1];
    field = field.slice(0, m.index);
  }
  field = field.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return { name, type, kind: kind ?? 'H', field, degree: degree ?? DEGREE[prefix] ?? null };
}

/** A parsed node back to HTML, for the helpers that read HTML (degreeProse's breadth table). */
const toHtml = (n) => (n.text !== undefined ? n.text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) : `<${n.tag}>${n.children.map(toHtml).join('')}</${n.tag}>`);

const KIND_NAME = { H: 'Honours', JH: 'Joint Honours', '3G': 'Three-Year General', '4G': 'Four-Year General' };

/**
 * The subjects a total names: a code in the name ("MEDVL and Medieval Studies approved courses"), the whole name
 * ("Peace and Conflict Studies" is one subject, not two), or each part of it ("History or Classical Studies").
 * "…and approved courses": the courses the plan lists count too (pl). A name that isn't a subject's: the subject
 * most of the plan's courses are in, when most of them are.
 */
function subjectsOf(name, req, subjects) {
  const known = new Set([...subjects.values(), ...[...codesOf(req.flatMap((y) => y.r))].map((c) => /^[A-Z]+/.exec(c)[0])]);
  const codes = [...name.matchAll(/\b[A-Z]{2,8}\b/g)].map((y) => y[0]).filter((c) => known.has(c));
  const words = name
    .replace(/\b[A-Z]{2,8}\b/g, ' ')
    .replace(/\b(?:approved|courses?)\b/gi, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:and|or)\s+|\s+(?:and|or)$/gi, '')
    .trim();
  const whole = subjects.get(words.toLowerCase());
  // ("German or German approved": the same subject twice.)
  const parts = words ? words.split(/,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/).map((y) => subjects.get(y.trim().toLowerCase())) : [];
  const said = [...new Set([...codes, ...(whole ? [whole] : parts.length && parts.every(Boolean) ? parts : [])])];
  // (Classical Studies counts Greek and Latin with it, as the later calendars spell out.)
  if (said.includes('CLAS') && /\bclassic/i.test(name)) for (const c of ['GRK', 'LAT']) if (!said.includes(c)) said.push(c);
  const counts = new Map();
  for (const c of codesOf(req.flatMap((y) => y.r))) counts.set(/^[A-Z]+/.exec(c)[0], (counts.get(/^[A-Z]+/.exec(c)[0]) ?? 0) + 1);
  const [most, mostN] = [...counts].sort((a2, b2) => b2[1] - a2[1])[0] ?? [];
  const size = [...counts.values()].reduce((x, y) => x + y, 0);
  return { subj: said.length ? said : most && mostN >= 0.6 * size ? [most] : [], named: said.length > 0, pl: /\bapproved\b/i.test(name) };
}
/**
 * "The German Minor requires successful completion of a minimum of four academic course units (eight courses) in
 * German or German approved courses with …" → {u: 4, name: "German or German approved courses"}: the total of a
 * minor or diploma, which its sentence gives ("8 courses" in brackets, so it's courses of half a unit).
 */
export function statedTotal(text) {
  const m = new RegExp(`\\brequires? (?:the )?successful completion of (?:a minimum of |at least )?(\\d+(?:\\.\\d+)?|${Object.keys(NUM).join('|')}) (?:academic )?(?:course )?units?(?: \\((\\w+) courses\\))?(?: in ([A-Z][A-Za-z ,'’&-]*?))?(?=,? with\\b|,? including\\b|\\s*[:.;(]|$)`).exec(norm(text));
  if (!m) return null;
  const u = num(m[1]);
  if (!u || u >= 15 || (m[2] && num(m[2]) !== Math.round(u / 0.5))) return null;
  return { u, name: m[3]?.trim() ?? '' };
}

/**
 * The archive's pages of one year → Pathways plans, in the later calendars' shape ({s, n, t, f, fi, c, req, open,
 * avg, tu, fx, ua, ld, src}). known: the later calendars' plans; a plan that's the same plan takes its slug, name,
 * faculty and field, and what the archive's pages don't have: its co-op sequences and systems of study (seq, co,
 * re), the degree's unit totals (tt) and the plans it can't be combined with (cant). subjects: subject names
 * (lower case) → codes, for plans described in words.
 */
export function archivePrograms(pages, { known = [], subjects = new Map() } = {}) {
  const byKey = new Map();
  for (const p of known) byKey.set(planKey(p), [...(byKey.get(planKey(p)) ?? []), p]);
  const out = [];
  // One plan per slug: when two pages are the same plan (Medical Physiology Minor, in Science and in Health; a
  // plan's page and its "Degree Requirements" page), the one with more rules.
  const size = (p) => p.req.reduce((n, x) => n + x.r.length, 0);
  const add = (plan) => {
    const i = out.findIndex((p) => p.s === plan.s);
    if (i < 0) out.push(plan);
    else if (size(plan) > size(out[i])) out[i] = plan;
  };
  for (const page of pages) {
    const { title, section, content } = readArchivePage(page.html);
    if (!title || !content || NOT_PLAN.test(title)) continue;
    const prefix = /\/page\/([A-Za-z]+)-/.exec(page.url)?.[1]?.toUpperCase() ?? '';
    const f = FACULTIES[prefix] ?? FACULTIES[prefix.slice(0, 3)] ?? '';
    // "Program Requirements" under "About Social Work": Social Work's.
    const main = planName(title, section.replace(/^About /, ''), prefix);
    if (NOT_PLAN.test(main.name) || GENERIC.test(main.name)) continue;
    const { sections, prose } = pageSections(content, title);
    const many = /^(?:specializations|diplomas|certificates|options) in /i.test(title);
    const parentField = main.parent ?? /^specializations in (.+)$/i.exec(title)?.[1] ?? (main.type === 'Major' ? main.field : /same requirements as (?:Honours |Joint )?([A-Z][A-Za-z/ ]+?)(?: academic plan| with|,|\.)/.exec(prose.map((x) => x.t).join(' '))?.[1] ?? section);
    const plans = [];
    if (!many) plans.push({ ...main, sub: null, base: true });
    for (const h of new Set([...sections, ...prose].map((x) => x.sub).filter(Boolean))) {
      const pn = planName(h, '', prefix);
      if (pn.type === 'Specialization') plans.push({ ...pn, field: pn.parent ? pn.field : h.replace(/\s*Specialization$/i, ''), parent: pn.parent ?? parentField, sub: h });
      else plans.push({ ...pn, sub: h });
    }
    const all = prose.map((x) => x.t).join(' ');
    for (const pl of plans) {
      const text = prose.filter((x) => x.sub === pl.sub).map((x) => x.t).join(' ');
      let req = sections.filter((x) => x.sub === pl.sub).map(({ h, r, l }) => ({ h, r, l }));
      // A degree's breadth table (BA): the later calendars' "Breadth Requirements".
      if (pl.type === 'Degree Requirements') req.push(...degreeProse(toHtml(content), facultyKey(f)));
      if (!req.length && !pl.base) continue;
      let inWords = false;
      if (!req.length) {
        const r = proseRules(text, subjects);
        if (r.length) req = [{ h: pl.name, r, l: [] }];
        inWords = true;
      }
      if (!req.length) continue;
      req = finishSections(req);
      // "at least eight academic course units (16 courses) in History, including:": the plan's total in History,
      // which the later calendars give as "Complete a total of 8.0 units of HIST courses" (tsub).
      let tsub = null;
      let stated = null;
      for (const x of req) {
        const tus = x.r.filter((n) => n.tu);
        if (tus.length) {
          stated = tus[0].tu;
          x.r = x.r.filter((n) => !n.tu);
        }
        const marks = x.r.filter((n) => n.tsub);
        if (!marks.length) continue;
        x.r = x.r.filter((n) => !n.tsub);
        const { u, name } = marks[0].tsub;
        const { subj, pl: too } = subjectsOf(name, req, subjects);
        if (subj.length) tsub = { u, subj, ...(too ? { pl: 1 } : {}) };
        else stated ??= u;
      }
      // A minor's or a diploma's total, in the sentence before its list: "… a minimum of four academic course units
      // (eight courses) in German or German approved courses with …". Every course it names counts toward it.
      if (!tsub && !stated && !inWords && pl.type !== 'Major' && pl.type !== 'Degree Requirements') {
        const total = statedTotal(text);
        if (total) {
          const { subj, named: said } = total.name ? subjectsOf(total.name, req, subjects) : { subj: [] };
          if (said && subj.length) tsub = { u: total.u, subj, pl: 1 };
          else stated = total.u;
        }
      }
      // "14 PSCI courses at the 200-level or above" of 16 in all, beside "one experiential learning course", "one of
      // …" and "two PSCI seminar courses at the 400-level" (Political Science): a floor on the whole major, which
      // the others count toward, when the parts come to more than the total.
      if (tsub) {
        const all = Math.round(tsub.u / 0.5);
        for (const x of req) {
          const load = termLoad(x.r);
          if (load <= all) continue;
          const k2 = x.r.findIndex((n) => !n.r && !n.g && n.nc && !n.pl && !n.ov && n.min && n.subj?.every((c) => tsub.subj.includes(c)) && n.nc >= all / 2 && load - n.nc <= all);
          if (k2 >= 0) x.r[k2] = { ...x.r[k2], ov: 1 };
        }
      }
      // "Two additional courses selected from any list below", then lists under headings of their own
      // ("Introductory Programming", "Logic", …: the engineering options): those are what to choose from, not
      // courses to take one and all. A line of the lead that names one of them ("At least one introductory
      // programming course") draws on it; "Three of the courses must be considered elective…" is a condition.
      const drawsBelow = (n) => !n.g && !n.r && (n.nc || n.u) && n.pl && /\blists? below\b|\bfrom (?:the|any)(?: of the)? following lists\b/i.test(n.t ?? '');
      const bare = (x) => !x.l.length && x.r.length > 0 && x.r.every((n) => n.r === 'all' || n.r === 'list' || (n.r === 'n' && (n.n ?? 1) === 1 && !n.t));
      if (req.length > 2 && req[0].r.some(drawsBelow) && req.slice(1).every(bare)) {
        const flat = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
        const heads = req.slice(1).map((x) => flat(x.h)).filter((h) => h.split(' ').length >= 2);
        const lead = req[0].r.map((n) => {
          if (n.g || n.r || !(n.nc || n.u)) return n;
          if (/\bof the courses must be\b/i.test(n.t ?? '')) return { t: n.t, info: 1 };
          return !n.pl && !n.subj && !n.rg && heads.some((h) => flat(n.t).includes(`${h} course`)) ? { ...n, pl: 1 } : n;
        });
        req = [{ ...req[0], r: lead }, ...req.slice(1).map((x) => ({ ...x, r: [{ r: 'list', c: [...codesOf(x.r)] }] }))];
      }
      // A course two "all of" rules ask for counts once: the later rule doesn't ask again.
      const required = new Set();
      const once = (nodes) =>
        nodes
          .map((n) => {
            // Inside "one of" groups, choices: not required, and left as they are.
            if (n.r !== 'all') return n.g === 'all' ? { ...n, i: once(n.i) } : n;
            const c = n.c.filter((x) => !required.has(x));
            for (const x of c) required.add(x);
            return { ...n, c };
          })
          .filter((n) => (n.c ? n.c.length : n.i ? n.i.length : true));
      const dedupe = (x) => ({ ...x, r: once(x.r), l: x.l.map(dedupe) });
      req = req.map(dedupe).filter((x) => x.r.length || x.l.length);
      const parent = pl.type === 'Specialization' ? pl.parent ?? parentField ?? '' : '';
      // The same plan in the later calendars: by kind and field (and a specialization's major), the one of this
      // faculty or degree when a name is in several (Psychology in Arts and in Science).
      const keys =
        pl.type === 'Major'
          ? [`Major|${pl.kind}|${fieldKey(pl.field)}`]
          : pl.type === 'Specialization'
            ? [`Specialization||${fieldKey(pl.field)}|${fieldKey(parent)}`, `Specialization||${fieldKey(`${pl.field} ${parent}`)}|`, `Specialization||${fieldKey(pl.field)}|`]
            : [`${pl.type}||${fieldKey(pl.field)}`];
      const cands = keys.map((k) => byKey.get(k)).find((x) => x?.length) ?? [];
      const match = cands.find((p) => p.f === f && (!pl.degree || p.n.includes(pl.degree))) ?? cands.find((p) => p.f === f) ?? cands.find((p) => pl.degree && p.n.includes(pl.degree)) ?? cands[0];
      const s = match?.s ?? slugify(pl.type === 'Major' ? `${pl.kind}-${pl.field}` : pl.type === 'Specialization' ? `${parent}-${pl.field}-specialization` : pl.type === 'Degree Requirements' ? `degree-reqs-${pl.field}` : pl.name);
      const name = match?.n ?? (pl.type === 'Major' ? `${pl.field} (${pl.degree ? `${pl.degree} - ` : ''}${KIND_NAME[pl.kind]})` : pl.type === 'Specialization' && parent ? `${pl.field} Specialization (${parent})` : pl.name);
      const avg = averages(`<p>${text.replace(/</g, ' ')}</p>`);
      const own = pl.base ? all : text;
      // Units in all ("21.5 units distributed as follows", "a total of 4.0 units", "Successful completion of 5.0
      // units"), and the most failed or unusable units.
      // ("Maximum total of 5.25 units" is a year's most, not the plan's total: Geography and Aviation.)
      const yearly = text.replace(/\bmaximum total of \d+(?:\.\d+)? units/gi, ' ');
      const tu = stated ?? /(\d+(?:\.\d+)?) units (?:distributed as follows|that include)/i.exec(text)?.[1] ?? (pl.sub ? /\bTotal of (\d+(?:\.\d+)?) units\b/ : null)?.exec(text)?.[1] ?? (pl.sub ? /(?!)/ : /\bMinimum Required Units\s*Total: (\d+(?:\.\d+)?) units/).exec(norm(textOf(content)))?.[1] ?? /total number of units to complete (?:the )?degree is (\d+(?:\.\d+)?)/i.exec(text)?.[1] ?? totalUnits(yearly)?.u ?? /successful completion of (?:a minimum of )?(\d+(?:\.\d+)?) units\b/i.exec(text)?.[1];
      const fx = /maximum of (\d+(?:\.\d+)?) (?:units of )?failed (?:or excluded )?(?:course )?units\b/i.exec(own)?.[1] ?? /maximum of (\d+(?:\.\d+)?) units of failed or excluded courses/i.exec(own)?.[1];
      const ua = /maximum of (\d+(?:\.\d+)?) units of unusable course attempts/i.exec(own)?.[1];
      const ld = Math.max(0, ...req.filter((x) => /^\d[AB] Term$/.test(x.h)).map((x) => termLoad(x.r)));
      add({
        s,
        n: name,
        t: pl.type,
        f: match?.f ?? f,
        fi: match?.fi ?? (pl.type === 'Specialization' ? parent || pl.field : pl.field),
        c: match?.c ?? pl.name,
        req,
        ...(avg.length ? { avg } : {}),
        ...(tsub ? { tsub } : tu && pl.type !== 'Degree Requirements' ? { tu: Number(tu) } : {}),
        ...(fx ? { fx: Number(fx) } : {}),
        ...(ua ? { ua: Number(ua) } : {}),
        ...(ld > 5 ? { ld: Math.min(7, ld) } : match?.ld ? { ld: match.ld } : {}),
        ...(match?.tt && pl.type === 'Degree Requirements' ? { tt: match.tt } : {}),
        ...(match?.seq && pl.type === 'Major' ? { seq: match.seq } : {}),
        ...(match?.co ? { co: 1 } : {}),
        ...(match?.re ? { re: 1 } : {}),
        ...(match?.cant ? { cant: match.cant } : {}),
        ...(match?.solo ? { solo: match.solo } : {}),
        ...(match?.cn ? { cn: match.cn } : {}),
        ...(pl.type === 'Specialization' && parent ? { parent } : {}),
        src: page.url,
      });
    }
  }
  const slugs = new Set(out.map((p) => p.s));
  for (const p of out) {
    // A specialization is open to the majors of its field, in this year's set.
    if (p.t === 'Specialization' && p.parent) {
      const open = out.filter((q) => q.t === 'Major' && fieldKey(q.fi) === fieldKey(p.parent)).map((q) => q.s);
      if (open.length) p.open = open;
    }
    delete p.parent;
    if (p.cant) {
      p.cant = p.cant.filter((x) => slugs.has(x));
      if (!p.cant.length) delete p.cant;
    }
  }
  return out;
}
