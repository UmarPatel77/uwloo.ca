// The 2019–20 to 2023–24 Undergraduate Calendars' program pages (academic-calendar-archive.uwaterloo.ca, read by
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
import { MATH, SCIENCE, amongThem, conditioned, countWords, levelOf, levelled, SECOND_LANGUAGES } from './archivecounts.mjs';
import { olderPages, splitPages, unitOf } from './archiveolder.mjs';
import { averages, capsOf, countUp, degreeProse, electiveCaps, FACULTY_SUBJECTS, facultyKey, hints, lectures, levelMinimums, levelUp, termLoad, totalUnits, NEEDS_SPECIALIZATION, unlessTaken } from './pathways.mjs';
import { find, findAll, norm, parseHtml, textOf } from './requisites.mjs';

export const ARCHIVE_DIR = 'data/archive-programs';

/** The fetched pages, a year a file: [{year: 2021, label: '2021–22', pages: [{url, html}]}], oldest first. (The years
 *  before 2021–22 laid their pages out another way: archiveolder.mjs puts them in this one's.) */
export async function loadArchivePrograms(dir = ARCHIVE_DIR) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => /^\d{4}-\d{4}\.json\.gz$/.test(f)).sort();
  const out = [];
  for (const f of files) {
    const { pages } = JSON.parse(gunzipSync(await readFile(join(dir, f))).toString('utf8'));
    const year = Number(f.slice(0, 4));
    out.push({ year, label: `${year}–${String(year + 1).slice(2)}`, pages: year < 2021 ? olderPages(pages) : splitPages(pages) });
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

const FACULTIES = { ARTS: 'Faculty of Arts', MATH: 'Faculty of Mathematics', SCI: 'Faculty of Science', ENV: 'Faculty of Environment', ENG: 'Faculty of Engineering', HEA: 'Faculty of Health', AHS: 'Faculty of Health', SOCIAL: 'Faculty of Arts' }; // (AHS: Applied Health Sciences, its name before 2021–22.)
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUMBER = `(\\d+|${Object.keys(NUM).join('|')})`;
const num = (x) => NUM[String(x).toLowerCase()] ?? Number(x);
// The Faculty of Engineering's subjects, as its majors' technical electives have them ("one from Engineering").
const LANGUAGES = ['ARABIC', 'ASL', 'CHINA', 'CI', 'CROAT', 'DUTCH', 'EASIA', 'FR', 'GER', 'GRK', 'ITAL', 'ITALST', 'JAPAN', 'JS', 'KOREA', 'LAT', 'MOHAWK', 'PORT', 'REES', 'RUSS', 'SI', 'SPAN'];
// Headings whose lists aren't requirements: notes, admissions, suggested sequences, combinations with other plans.
// ("Biomedical Engineering Core and Suggested Elective Curriculum" is the curriculum.)
const SKIP_HEAD = /^notes?\b|further information|admissions?|recommended|^(?!.*\bcore and suggested\b).*suggested|course sequences?(?: \([^)]*\))?$|system of study|honours double majors|arts and business|breadth and depth notes|^co-op|co-operative|^contact|^advisors?\b|^overview$|^about\b|\bfallback provision/i;
// Pages that aren't plans.
const NOT_PLAN = /regulations|overlaps|antirequisites|courses, enrolment|enrolment and grades|^co-operative (system|education|program requirements)|system of study|^overview of|admission|examinations and (promotion|standings)|^academic plans?$|^list of|^table of|course descriptions|communication requirement|co-op requirements|complementary studies|foundation term|plans with|programs with|^arts and business|applying for|^about |plan combinations$/i;

/** The parts of a page: its title and headings, and its content. */
export function readArchivePage(html) {
  const root = parseHtml(html);
  const byId = (id) => find(root, (n) => n.attrs?.id === `ctl00_contentMain_${id}`);
  const content = byId('lblContent');
  const named = byId('lblPageTitle');
  const title = norm(textOf(named ?? { children: [] }));
  const section = norm(textOf(byId('lblBottomTitle') ?? { children: [] }));
  const top = norm(textOf(find(root, (n) => n.tag === 'h1') ?? { children: [] }));
  return {
    title,
    // What later calendars call it, and the major it belongs to, where a page says it another way: under "Computer
    // Science" › "Specializations", its specializations are Computer Science's.
    as: named?.attrs?.['data-as'] || title,
    parent: named?.attrs?.['data-parent'] || (/^specializations?$/i.test(section) ? unitOf(top) : ''),
    group: norm(textOf(byId('lblTopTitle') ?? { children: [] })),
    section,
    content: content ? asLists(asParagraphs(evenLists(content))) : null,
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
      // ("Two additional AFM courses …<br> Three additional AFM courses …", Computing and Financial Management 2021–22.)
      for (const x of c.children) {
        if (x.tag === 'br') flush();
        else cur.push(x);
      }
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
  let rows = findAll(table, (n) => n.tag === 'tr').map((tr) => tr.children.filter((x) => x.tag === 'td' || x.tag === 'th').map((x) => norm(textOf(x))));
  if (/^term$/i.test(rows[0]?.[0] ?? '')) {
    // ("Term | Course | Title" over "W | MSCI 433 | …": the terms each is offered in, not a curriculum.)
    if (!/^course$/i.test(rows[0][1] ?? '') || rows.slice(1).some((r) => r.length && !/^(?:(?:[FWS](?:, ?)?)+|See Note(?: \d)?)$/.test(r[0]))) return null;
    rows = rows.map((r) => r.slice(1));
  }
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
  // ("Department | Course | Title": the department's cell is on its first course's row alone.)
  const byDepartment = /^department$/i.test(rows[0]?.[0] ?? '');
  for (const r of rows) {
    const at = byDepartment && !isCode(r[0]) && isCode(r[1]) ? 1 : 0;
    const cell = r[at] ?? '';
    // ("ME 524 | Advanced Dynamics and Vibrations or SYDE 553 Advanced Dynamics", "ENVE 375 | … (or CIVE 375 …)")
    const or = /\bor ([A-Z]{2,8} ?\d{3}[A-Z]{0,2})\b/.exec(r[at + 1] ?? '')?.[1];
    if (/^[A-Z]{2,8} ?\d{3}[A-Z]{0,2}\b/.test(cell)) lines.push(or && !codesIn(cell).items.flat().includes(or.replace(' ', '')) ? cell.replace(/^([A-Z]{2,8} ?\d{3}[A-Z]{0,2})\b/, `$1/${or}`) : cell);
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
  // "… students must successfully complete a foundational course on communication. This course must be taken … and selected
  // from the following list:" (Chemical and Nanotechnology Engineering's communication requirement): one of them.
  if (!items.length && /\bcomplete a foundational course on communication\b.*\bselected from the following list\b/i.test(t)) return 'One of the following:';
  // "The first course must be chosen from one of the following:" (the Communication Skills Requirement's lists)
  if (!items.length && /^The (?:first|second) course must be chosen from one of the following:?$/i.test(t)) return 'One of the following:';
  const last = t.split(/(?<=\.)\s+(?=[A-Z])/).at(-1);
  if (codesIn(last).items.length || !/:$|\b(?:from|of|below|following)$/i.test(last)) return null;
  const m = new RegExp(`\\b(?:completion of|complete|take|choose|select)\\s+((?:at least |a minimum of |any |the following )?(?:${NUMBER}|\\d+\\.\\d+)\\b.*)$`, 'i').exec(last);
  // "… requires successful completion of six courses:" over the rules that make up the six is a total, not a choice.
  return m && counts(m[1]) && (/\b(?:from|following|below)\b/i.test(m[1]) || leadKind(m[1]).units) ? m[1] : null;
}
// "Three (1.5 units) non-math courses, at least one must be at the 200-, 300-, or 400-level, from one of the following
// departments (…):" over "Economics", "any one Science department", … (Computational Mathematics): that many courses
// that aren't math, of a department the student picks.
const NONMATH = new RegExp(`^${NUMBER} (?:\\(\\d+\\.\\d+ units?\\) )?non-math courses\\b.*\\bfrom one of the following departments\\b`, 'i');
// The departments it means, by the subject codes the 2022–23 page gives for the same three ("Economics, Engineering, or Science
// subject codes: AE, BIOL, BME, …"), and the codes that are one department's: Civil and Environmental Engineering's,
// Mechanical and Mechatronics Engineering's, Systems Design Engineering's.
const DEPARTMENTS = { economics: ['ECON'], science: ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS'], engineering: ['AE', 'BME', 'CHE', 'CIVE', 'ECE', 'ENVE', 'GEOE', 'ME', 'MSCI', 'MTE', 'NE', 'SYDE'] };
const ONE_DEPARTMENT = [['CIVE', 'ENVE', 'GEOE', 'AE'], ['ME', 'MTE'], ['SYDE', 'BME']];
const BLOCK = /^(?:p|div|ul|ol|table|blockquote|h[1-6]|dl|hr|section|article|center|form|tbody|tr|td)$/;
const hasBlock = (n) => (n.children ?? []).some((c) => BLOCK.test(c.tag ?? '') || hasBlock(c));
/**
 * A page's text in paragraphs, whatever its markup: the 2021–22 Mathematics pages put rules in bare text between
 * blockquotes ("One additional CS course from CS 100-CS 146, …<br/><br/>Four additional courses from …") or run two
 * together in one paragraph, a break or two between them.
 */
const ROW = /^(?:[A-Z]{2,8} ?\d{1,3}[A-Z]?\b|(?:one|two|three|four|five) (?:[A-Za-z]+ ){0,4}(?:electives?|courses?)\b)/i;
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
      // (A div of words alone is a paragraph too: "The Energy Specialization requires a minimum of four TEs from the list
      // below.", over its table.)
      if (c.tag !== 'p' && !(c.tag === 'div' && !hasBlock(c))) {
        out.push(asParagraphs(c));
        continue;
      }
      const kids = c.children;
      // A paragraph of courses and rules, a line each ("PDPHRM 1 Co-op Fundamentals<br/>PHARM 220 …<br/>One PHARM
      // elective (0.5 unit)"; Pharmacy): a list of them.
      const rows = kids.reduce((all, x) => (x.tag === 'br' ? all.push([]) : all.at(-1).push(x), all), [[]]).filter((x) => norm(x.map(textOf).join('')));
      if (rows.length > 2 && rows.every((x) => ROW.test(norm(x.map(textOf).join(''))))) {
        out.push({ tag: 'ul', attrs: {}, children: rows.map((x) => ({ tag: 'li', attrs: {}, children: x })) });
        continue;
      }
      // A paragraph with breaks in it: apart at two in a row, or where the next line starts with a count of its own.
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
      for (const l of lines) if (l.length) out.push({ ...c, tag: 'p', children: l });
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
    // (Examples, and lines a layout marks as shown but not asked for: archivelayouts.mjs.)
    if (isMark(c0) || c0.attrs?.['data-note'] !== undefined) {
      // ("PLAN 490<sup>&nbsp;</sup>Senior Honours Essay": a space.)
      // ("requirements<sup>† </sup>totaling")
      if (isMark(c0) && /^\s|\s$/.test(textOf(c0))) out.push({ text: ' ' });
      continue;
    }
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
      if (/^(?:some )?(?:recommended|suggested)\b[^.]*$/i.test(said)) continue;
      const lead = leadOf(said) ?? (NONMATH.test(said) ? said : null);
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
 * "PHYS 111 and PHYS 111L" → two items, and "PHYS 111/PHYS 111L" (a course and its lab) too. Ranges ("CS 340-CS 398", "CO 450 to CO 471") come back apart.
 */
const SLIPS = { NTEG: 'INTEG', ENG: 'ENGL' };
export function codesIn(text) {
  const t = String(text).replace(/–|—/g, '-').replace(/, first offered as [A-Z]{2,8} \d{3}[^)]*(?=\))/g, '');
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
      // ("NTEG 320 Research Design and Methods", "ENG 193/SPCOM 193": the calendar's slips.)
      subject = SLIPS[m[1]] ?? m[1];
      code = `${subject}${m[2]}`;
    } else if (subject && last >= 0 && /^[\s,]*(?:and|or|\/)?[\s,]*$/.test(plain.slice(last, m.index))) code = `${subject}${m[3]}`;
    else continue;
    const between = last >= 0 ? plain.slice(last, m.index) : '';
    const before = items.at(-1)?.at(-1);
    // ("ECE 313 Digital Signal Processing (formerly ECE 413, first offered as ECE 313 fall 2021)": either code.)
    if (before && (/^\s*\/\s*$/.test(between) || /\(formerly $/.test(between)) && code !== `${before}L` && before !== `${code}L`) items.at(-1).push(code);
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
  const w = lectures(countWords(t) ?? levelled(readWords(t)));
  if (!w || w.info || !(w.u || w.nc)) return w;
  let m;
  // "Two additional 300- or 400-level math courses with a subject code other than CO": none of that subject's.
  if ((m = /\bwith a (?:subject code|course prefix) other than ([A-Z]{2,8})\b/.exec(t))) w.nos = [m[1]];
  // "5.0 units of ERS and ENVS courses, with a maximum 2.0 units of ENVS courses" (the Environment minors, 2021–23)
  if ((m = /\bwith a maximum (?:of )?(\d+(?:\.\d+)?) units? of ([A-Z]{2,8}) courses\b/.exec(t)) && w.subj?.includes(m[2])) w.lim = { u: Number(m[1]), s: m[2] };
  // "5.5 units chosen from any subject, with a maximum of 1.5 lab units and a maximum of 3.0 SCI units" (Physics)
  if (w.any && (m = /\bwith a maximum of (\d+(?:\.\d+)?) lab units?(?: and a maximum of (\d+(?:\.\d+)?) ([A-Z]{2,8}) units?)?\b/.exec(t))) Object.assign(w, { ml: Number(m[1]), ...(m[2] ? { lim: { u: Number(m[2]), s: m[3] } } : {}) });
  // "Three (1.5 units) non-math courses, … from exactly one of the following Economics, Engineering, or Science subject codes: AE,
  // BIOL, …" (Computational Mathematics, 2022–24): all in the one subject.
  if (w.subj?.length > 1 && /\bfrom exactly one of the following\b[^:]*\bsubject codes\b/.test(t)) w.one = 1;
  // "two GER courses taught in German or English, or German approved courses": the page's list of those as well.
  if (w.subj && /\bcourses?\b[^:]*, or [A-Z][A-Za-z ]* approved courses\b/.test(t)) w.pl = 1;
  return w;
}
function readWords(t) {
  // The same thing in the older calendars' words: "ERS-labelled courses", "a 300- or 400- level course", "courses
  // labelled ACTSC, AMATH", "a course prefix other than CO", "language and culture subjects: ASL, …".
  const now = t
    .replace(/([A-Z]{2,8})-(?: and\/or ([A-Z]{2,8})-)?labelled\b/g, (_, a, b) => (b ? `${a} or ${b}` : a))
    .replace(/(\d00-) level\b/g, '$1level')
    .replace(/\b([A-Z]{2,8}) (\d00-(?: or \d00-)?level) (?=courses?\b)/g, '$2 $1 ')
    .replace(/\bcourses?(?: \([^)]*\))? labelled ((?:[A-Z]{2,8}(?:,? or |, )?)+)/g, (m, x) => `${m.slice(0, m.indexOf(' labelled'))} with ${x.trim().replace(/,$/, '')} subject codes${/,$/.test(x.trim()) ? ',' : ''}`)
    .replace(/\bcourse prefix\b/g, 'subject code')
    // ("two academic course units (four courses) in the Faculty of Arts at the 300-level or above": units, Liberal Studies. Not "four
    // additional ENGL courses at the 300-level or above, for a total of 10 academic course units (20 courses) in English".)
    .replace(new RegExp(`(?<!\\bfor a total of )\\b${NUMBER} academic course units? \\(${NUMBER} courses?\\)`, 'gi'), (x, u, n) => (num(n) === num(u) * 2 ? `${num(u).toFixed(1)} ${num(u) === 1 ? 'unit' : 'units'}` : x))
    // ("Five additional math courses: (some suggested courses are listed below)": any math courses, Applied Mathematics, to 2020–21)
    .replace(/: \((?=some suggested courses are listed below\))/, ' (')
    // ("1.5 units: ENVS and/or ERS courses", "1.5 units from COMMST, DAC, or additional THPERF")
    .replace(/\b([A-Z]{2,8}) and\/or (?=[A-Z]{2,8}\b)/g, '$1 or ')
    .replace(/\bor additional (?=[A-Z]{2,8}\b)/g, 'or ')
    .replace(/\b([A-Z]{2,8}) Elective(?=s?\b)/g, '$1 elective')
    .replace(/\*+(?=\.?$)/, '')
    .replace(/^RULE \d\.\s*/, '')
    // ("including at least 0.5 unit at third-year level or higher": Computer Science's depth, 2019–20)
    .replace(/\bat third-year level\b/, 'at 300-level')
    .replace(/^Students must complete any (?=(?:one|two|three|four|five|six) elective courses\b)/, '')
    .replace(/\bsubjects: (?=[A-Z]{2,8},)/g, 'subject codes: ')
    .replace(new RegExp(`^(${NUMBER}) (\\(\\d+\\.\\d+ units?\\)) (?=[a-z]|[A-Z]{2,8} )`, 'i'), '$1 ')
    .replace(/^(?:plus )(?=one\b|two\b|three\b)/i, '')
    .replace(/^electives? \((\d+(?:\.\d+)?) (units?)\)/i, 'Electives totaling $1 $2')
    .replace(/^(\d+(?:\.\d+)?) (units?): Electives?(?: \(see [^)]*\))?$/, 'Electives totaling $1 $2')
    .replace(/^free elective courses \((\d+(?:\.\d+)?) (units?)\)$/i, 'Free elective courses: $1 $2');
  if (now !== t) {
    const read = countWords(now) ?? readWords(now);
    return { ...read, t };
  }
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
  // "Recreation elective courses (2.0 units):", "Recreation elective courses: 1.5 units"
  if ((m = /^Recreation elective courses(?: \((?:minimum of )?(\d+(?:\.\d+)?) units?\):?|: (\d+(?:\.\d+)?) units?)$/.exec(t))) return { t: t.replace(/:$/, ''), u: Number(m[1] ?? m[2]), subj: ['REC'] };
  // "Kinesiology elective courses: 3.5 units from those offered in the Department in addition to the required courses. …",
  // "Free elective courses: The remaining 6.0 units may be chosen from any subject. …"
  if ((m = /^Kinesiology elective courses: (\d+(?:\.\d+)?) units (?:of additional Kinesiology courses|from those offered in the department in addition to the required courses)\b[^.]*\.?/i.exec(t))) return { t: m[0], u: Number(m[1]), subj: ['KIN'] };
  if ((m = /^Free elective courses: The remaining (\d+(?:\.\d+)?) units may be chosen from any (?:subject|department)\b[^.]*\.?/i.exec(t))) return { t: m[0], u: Number(m[1]), any: 1 };
  // "A fine or performing arts course: FINE, MUSIC, THPERF": one course of those subjects.
  if ((m = /^(?:[Aa]n?|[Oo]ne) [^:]*?\bcourse\b[^:]*:\s*((?:[A-Z]{2,8}(?:,\s*|\s+|$))+)$/.exec(t))) return { t, nc: 1, subj: m[1].split(/[^A-Z]+/).filter((x) => x.length >= 2) };
  // "Three additional 300- or 400-level AMATH courses.", "One additional 300-level or 400-level math course.", "Two
  // 400-level STAT courses.", "Eight 300- or 400-level math courses, including any taken to satisfy the above
  // requirements." (a condition on what the others take), "At least three additional math courses."
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional |other |more )?(?:(\\d)00-(?:level)?(?: or (\\d)00-)?(?:level)? )?(math|[A-Z]{2,8}) courses?\\b(?: \\([^)]*\\))?(?: from (?:[A-Z]{2,8}, )+or [A-Z]{2,8}(?= including any taken))?([^:]*)$`).exec(t.replace(/^[AT](?=[a-z ])/, (x) => x.toLowerCase()).replace(new RegExp(`^${NUMBER}\\b`, 'i'), (x) => x.toLowerCase()))) && (m[2] || m[4] === 'math') && /^\.?$|^,? (?:including any taken|with a subject code other than|for a minimum of)/.test(m[5])) {
    // ("Two 100- or 200-level BIOL courses": those levels and none above.)
    return { t, nc: num(m[1]), ...{ subj: m[4] === 'math' ? [...MATH] : [m[4]] }, ...(m[2] ? { min: Number(m[2]) } : {}), ...(m[3] && Number(m[3]) < 4 ? { max: Number(m[3]) } : {}), ...(/including any taken/.test(m[5]) ? { ov: 1 } : {}) };
  }
  // "Four additional 300- or 400-level math courses (2.0 units) from ACTSC, AMATH, CO, CS, MATBUS, MATH, PMATH, or STAT"
  // (Mathematics, 2023–24)
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?(\\d)00-(?: or \\d00-)?level math courses?(?: \\([^)]*\\))? from ((?:[A-Z]{2,8}, )+or [A-Z]{2,8})\\.?$`, 'i').exec(t)) && !/[a-z]/.test(m[3].replace(' or ', ''))) return { t, nc: num(m[1]), subj: m[3].match(/[A-Z]{2,8}/g), min: Number(m[2]) };
  const low = t.replace(/^[A-Z](?=[a-z]+ )/, (x) => x.toLowerCase());
  const COUNT = `^(?:plus |and )?(?:at least |a minimum of )?${NUMBER} (?:additional |other |more )?`;
  const SIZE = '(?: \\(\\d+(?:\\.\\d+)? units?\\))?';
  const SUBJS = '((?:[A-Z]{2,8}, )*[A-Z]{2,8},? or [A-Z]{2,8}),?';
  const subjects = (x) => x.match(/[A-Z]{2,8}/g);
  const levels = (lo, more) => (lo ? { min: Number(lo), ...(more ? {} : { max: Number(lo) }) } : {});
  // "two CLAS, LAT, or GRK courses at the 300-level", "… at the 300-level or above" (Classical Studies)
  if ((m = new RegExp(`${COUNT}${SUBJS} courses?${SIZE}(?: at the (\\d)00-level( or (?:above|higher))?)?\\.?$`).exec(low))) return { t, nc: num(m[1]), subj: subjects(m[2]), ...levels(m[3], m[4]) };
  // "Six additional 300- or 400-level BUS or ENTR elective courses (3.0 units) taken in third, fourth or fifth year." (the double
  // degrees), "One additional 300- or 400-level BUS or COMM course" (Mathematics/Business Administration)
  if ((m = new RegExp(`${COUNT}(\\d)00- or \\d00-level ${SUBJS} (?:elective )?courses?${SIZE}(?: taken in [^.]*)?\\.?$`).exec(low))) return { t, nc: num(m[1]), subj: subjects(m[3]), min: Number(m[2]) };
  // "Seven additional 200-, 300-, or 400-level math courses (3.5 units) from ACTSC, …, or STAT"
  if ((m = new RegExp(`${COUNT}(\\d)00-, \\d00-,? or \\d00-level math courses?${SIZE}(?: from (?:[A-Z]{2,8}, )+or [A-Z]{2,8})?\\.?$`).exec(low))) return { t, nc: num(m[1]), subj: [...MATH], min: Number(m[2]) };
  // "Four additional elective courses (2.0 units) are required. Students are free to choose their elective courses from either
  // university."
  if ((m = new RegExp(`${COUNT}elective courses${SIZE} are required\\b`).exec(low))) return { t: t.split(/(?<=\.) /)[0], nc: num(m[1]), any: 1 };
  // "One additional Public Health Sciences (HLTH) course at the 300- or 400-level (0.5 unit)"
  if ((m = new RegExp(`${COUNT}[A-Z][A-Za-z ]+ \\(([A-Z]{2,8})\\) courses? at the (\\d)00- or \\d00-level${SIZE}\\.?$`).exec(low))) return { t, nc: num(m[1]), subj: [m[2]], min: Number(m[3]) };
  // "Three additional AFM courses (1.5 units) at the 300-level or higher, not listed above."
  if ((m = new RegExp(`${COUNT}([A-Z]{2,8}) courses?${SIZE} at the (\\d)00-level or higher, not listed above\\.?$`).exec(low))) return { t, nc: num(m[1]), subj: [m[2]], min: Number(m[3]) };
  // "Two additional AFM, COMM, ECON, MSCI, or math courses (1.0 unit)" (Mathematics/CPA)
  if ((m = new RegExp(`${COUNT}((?:[A-Z]{2,8}, )+)or math courses?${SIZE}\\.?$`).exec(low))) return { t, nc: num(m[1]), subj: [...subjects(m[2]), ...MATH] };
  // "Two additional non-math courses (1.0 unit)."
  if ((m = new RegExp(`${COUNT}non-math courses?${SIZE}\\.?$`).exec(low))) return { t, nc: num(m[1]), nm: 1 };
  // "Two language courses from the following subject codes: ARABIC, CHINA, …" (Global Business and Digital Arts)
  if ((m = new RegExp(`${COUNT}language courses from the following subject codes: ((?:[A-Z]{2,8}, )+[A-Z]{2,8})$`).exec(low))) return { t, nc: num(m[1]), subj: subjects(m[2]) };
  // "0.5 CHEM lab unit, 200-level or higher", "0.25 PHYS lab unit at the 300- or 400-level"
  if ((m = /^(\d+\.\d+) ([A-Z]{2,8}) lab units?,? (?:at the )?(\d)00-(?: or \d00-)?(?:level)?(?: or higher)?$/.exec(t))) return { t, u: Number(m[1]), subj: [m[2]], min: Number(m[3]) };
  // "1.5 academic units AFM, ENBUS, ENVS, INDENT, SFM courses at the 300-level or above"
  if ((m = /^(\d+\.\d+) (?:academic )?units ((?:[A-Z]{2,8}, )+[A-Z]{2,8}) courses at the (\d)00-level or above$/.exec(t))) return { t, u: Number(m[1]), subj: subjects(m[2]), min: Number(m[3]) };
  // "24 math courses must be included." (the Business Specialization): a total over the plan's courses.
  if ((m = /^(\d+) math courses must be included\.?$/.exec(t))) return { t, nc: Number(m[1]), subj: [...MATH], ov: 1 };
  // "two courses in ARABIC"
  // ("six courses in ITAL or ITALST")
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?courses? in ([A-Z]{2,8}(?: or [A-Z]{2,8})*)$`, 'i').exec(t)) && /^[A-Z]+(?: or [A-Z]+)*$/.test(m[2])) return { t, nc: num(m[1]), subj: m[2].split(' or ') };
  // "Seven additional math courses (3.5 units)."
  if ((m = new RegExp(`^${NUMBER} (?:additional |other |more )?math courses?(?: \\(\\d+(?:\\.\\d+)? units?\\))?\\.?$`, 'i').exec(t))) return { t, nc: num(m[1]), subj: [...MATH] };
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
  // "8.0 Science elective units that include": not the Science courses required by name beside it (apart). "1.0 Science elective
  // or program elective unit", "1.0 additional elective unit from the BIOL, CHEM, and/or program elective lists": those lists
  // are the choices of the counts beside it (near).
  for (const x of out) {
    if (x.apart) {
      delete x.apart;
      const no = [...new Set(out.flatMap((y) => (y.r === 'all' ? y.c : [])).filter((c) => (x.subj ?? SCIENCE).includes(/^[A-Z]+/.exec(c)[0])))];
      if (no.length && x.cp) x.cp = x.cp.map((y) => ({ ...y, no }));
      else if (no.length) x.no = no;
    }
    if (x.near) {
      delete x.near;
      const cs = [...new Set(out.flatMap((y) => (y.r === 'n' && y.c.length > (y.n ?? 1) + 2 ? y.c : [])))];
      if (cs.length) Object.assign(x, { cs, subj: x.subj ?? [] });
      if (cs.length) delete x.pl;
    }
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
// ("Successful completion of 5.0 total units from the following lists" over lists of 5.0 units in all, "one course from each of" four
// lists: all of them.)
const fits = (n) => {
  if (n.g === 'n' && (n.n ?? 1) >= n.i.length) return n.i.length === 1 ? fits(n.i[0]) : { ...n, g: 'all', n: undefined, i: n.i.map(fits) };
  if (n.g) return { ...n, i: n.i.map(fits) };
  return n.r === 'n' && n.n > n.c.length ? { ...n, n: n.c.length } : n;
};
const finishSections = (secs) => (secs ?? []).map((s) => ({ ...s, r: finishRules(s.r).map(fits), l: finishSections(s.l) }));

// Lists asked for in units ("2.5 units from:", "0.5 CHEM unit chosen from: CHEM 220L, CHEM 250L, …"), by their courses, on the
// page being read. A rule over them is a number of courses of half a unit; archivePrograms says the units as well (u) where
// some of them aren't (GEOG 408 is a whole one, CHEM 220L a quarter).
const SIZED = new Map();
const sizeKey = (c) => [...c].sort().join(' ');
/** So many units of some courses → the rule: that many of them, half a unit each. */
const unitsFrom = (u, c) => {
  SIZED.set(sizeKey(c), Number(u));
  return { r: 'n', n: Math.min(c.length, Math.max(1, Math.round(Number(u) / 0.5))), c };
};
/**
 * What a lead asks of some of the courses it counts: "two of which must be at the 300- or 400-level", "of which two (1.0 unit)
 * must be at the 300- or 400-level", "at least two of which must be 400-level courses" (al); "using at least two different
 * subject codes", "Courses must be chosen from at least two subject codes" (ds).
 */
const asksOf = (lead) => {
  const t = norm(lead);
  const size = '(?: \\(\\d+(?:\\.\\d+)? units?\\))?';
  const level = new RegExp(`\\b(?:of which (?:at least )?${NUMBER}${size}|(?:at least )?${NUMBER}${size} of which) must be (?:at the )?((?:\\d00-,? (?:or )?)*\\d00)-level\\b`, 'i').exec(t);
  const spread = new RegExp(`\\bat least ${NUMBER}(?: different)? subject codes\\b`, 'i').exec(t);
  return { ...(level ? { al: { nc: num(level[1] ?? level[2]), min: Number(/(\d)00/.exec(level[3])[1]) } } : {}), ...(spread ? { ds: num(spread[1]) } : {}) };
};
/** The rule a lead's count makes over a list: in units where the lead is, and in the lead's words over the list where it asks
 *  something of some of them. */
const countOf = (kind, c, lead = '') => {
  const asks = kind.u ? {} : asksOf(lead);
  if (Object.keys(asks).length && c.length > kind.n) return [{ t: norm(lead).replace(/:$/, ''), nc: kind.n, pl: 1, ...asks }, { r: 'list', c }];
  if (kind.u) SIZED.set(sizeKey(c), kind.u);
  return [{ r: 'n', n: kind.n, c }];
};
// Lists in parts, by subject field ("list of Medieval Studies approved courses:" over "Classical Studies: CLAS 104, …", "English:
// …"), by their courses: for a rule that counts the parts.
const FIELDS = new Map();
const inUnits = (x) => ({ n: Math.max(1, Math.round(Number(x) / 0.5)), u: Number(x) });
/** The units put on those rules (see SIZED). units(code): what a course was worth in that year's calendar; now(code): today. */
function sizeLists(req, units, now) {
  const walk = (ns) => {
    for (const n of ns) {
      if (n.i) walk(n.i);
      const u = n.r === 'n' ? SIZED.get(sizeKey(n.c)) : null;
      if (!u) continue;
      const each = n.c.map((c) => units(c) ?? now(c) ?? 0.5);
      const odd = (x) => x != null && Math.abs(x - 0.5) > 1e-9;
      if ((each.some(odd) || n.c.some((c) => odd(now(c)))) && each.reduce((a, b) => a + b, 0) >= u - 1e-9) n.u = u;
    }
  };
  for (const x of req) {
    walk(x.r);
    sizeLists(x.l ?? [], units, now);
  }
}

/** The fewest units some rules can be met with, each course worth what it was that year. */
function leastUnits(nodes, units) {
  const of = (n) => {
    if (n.ov || n.info) return 0;
    if (n.g) {
      const each = n.i.map(of).sort((a, b) => a - b);
      return (n.g === 'n' ? each.slice(0, n.n ?? 1) : each).reduce((a, b) => a + b, 0);
    }
    if (n.u) return n.u;
    const each = (n.c ?? []).map((c) => units(c) ?? 0.5).sort((a, b) => a - b);
    return n.r === 'all' ? each.reduce((a, b) => a + b, 0) : n.r === 'n' ? each.slice(0, n.n ?? 1).reduce((a, b) => a + b, 0) : n.r ? 0 : (n.nc ?? 0) * 0.5;
  };
  return nodes.reduce((t, n) => t + of(n), 0);
}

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
    .replace(/\s*\((?:see note[^)]*|cse|nse|te)\)/g, '')
    .replace(/^(?:successful )?completion of (?=\d|one|two|three|four|five|six|seven|eight|nine|ten|at least|a minimum)|^(?:complete|select|choose|a choice of) (?=\d|one|two|three|four|five|six|seven|eight|nine|ten|at least|a minimum)/, '')
    // "Option one: Two courses from the following:" (Environment and Business)
    .replace(new RegExp(`^option (?:one|two|three|\\d): (?=${NUMBER} )`), '')
    // "List 1: one course from:" (the Biomechanics Option): the list's name, then what it asks.
    .replace(/^list [a-z0-9]{1,3}:\s*(?=\S)/, '')
    // "Take two from List A: …" (the Environmental Engineering Option), "Any three additional courses from …".
    .replace(new RegExp(`^(?:take |plus |and |any |the following )+(?=(?:at least |a minimum of )?(?:${NUMBER}|\\d+\\.\\d+)\\b)`), '');
  let m;
  // "up to three of:" beside "at least five DAC courses" (the Digital Arts Communication Minor): the rest of its
  // total, from these or more of the first.
  if ((m = new RegExp(`^up to ${NUMBER} (?:courses? )?(?:of|from)\\b`).exec(l))) return { upto: num(m[1]) };
  // "Earth Systems Science theme, one of:" (Geography and Aviation)
  if (/^[a-z ]+\*? theme, one of:?$/.test(l)) return { n: 1 };
  // "One communication course must be taken from the following list (usually in the 1B term):" (Chemical Engineering), "One
  // course on Communications:" (Software Engineering's linkage electives)
  if ((m = new RegExp(`^${NUMBER} communication courses? must be taken from the following list\\b|^${NUMBER} courses? on communications?:?$`).exec(l))) return { n: num(m[1] ?? m[2]) };
  // "2.0 units of elective courses:" (the School of Planning's specializations)
  if ((m = /^(\d+\.\d+) units of elective courses:?$/.exec(l))) return inUnits(m[1]);
  // "At least two additional TEs from the list below."
  if ((m = new RegExp(`^(?:at least |(?:a )?minimum of )?${NUMBER} (?:additional )?tes? from the lists? below\\.?:?$`).exec(l))) return { n: num(m[1]) };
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
  if ((m = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) units?, including [^:]*?(?:,? from)?:?$/.exec(l))) return inUnits(m[1]);
  if ((m = /^(?:at least |a minimum of )?(\d+\.\d+) from:?$/.exec(l))) return inUnits(m[1]);

  // "Students must successfully complete two academic course units (four courses) in Italian language with a minimum cumulative
  // diploma average of 70% from the following:" (the language diplomas): four of them.
  if ((m = new RegExp(`\\bacademic course units \\(${NUMBER} courses\\) (?:in [a-z ]+? )?with a [^.]*\\baverage of \\d+%,? from the following:?$`).exec(l))) return { n: num(m[1]) };
  // "… requires successful completion of three academic course units (six courses) from those designated as CHINA with a
  // minimum cumulative average of 65%, including:" over all of them (the 2019–20 language diplomas): six of these.
  if ((m = new RegExp(`\\bacademic course units \\(${NUMBER} courses\\) from those designated as [a-z]{2,8}\\b.*\\bincluding:$`).exec(l))) return { n: num(m[1]) };
  // ("5.0 units: Professional Pilot Courses (see 4, 5, and 6: additional conditions)", Geography and Aviation)
  if (/^all of\b|^required courses\b|^complete all\b|completion of the following|^the following\b|^\d+\.\d+ units?: professional pilot courses\b/.test(l)) return { all: 1 };
  // "3.0 units from the following requirements:" over "Required courses (0.5 unit):" and "Restricted elective
  // courses (2.5 units):" adds them up.
  if (/\bfrom the (?:following requirements|requirements listed):?$/.test(l)) return { all: 1 };
  // "list of Medieval Studies approved courses:": courses other lines choose from.
  if (!new RegExp(`\\d|\\b${NUMBER}\\b`).test(l) && /^(?:the )?list of\b|\bapproved courses:?$|\bcourse list:?$/.test(l)) return { list: 1 };
  if ((m = new RegExp(`^one (?:course )?(?:in|from) each of (?:the following )?${NUMBER}?`).exec(l))) return { each: 1, n: m[1] ? num(m[1]) : null };
  if ((m = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:additional )?(?:of\\b|courses? (?:chosen |selected )?from\\b|courses? of:?$|courses? \\(\\d+(?:\\.\\d+)? units?\\) from\\b|[a-z]+ courses? (?:chosen )?from\\b|(?:of )?these\\b|of the following\\b|from\\b)`).exec(l))) return { n: num(m[1]) };
  if ((m = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) (?:[a-z-]+ ){0,2}units?(?: of [a-z ]+?)? (?:from|(?:chosen|selected) from)\b/.exec(l))) return inUnits(m[1]);
  // "plus a two-term project from List E: Project", "and two courses from List B": n of the items.
  if ((m = new RegExp(`^(?:plus |and )?(?:at least |a minimum of )?(an?|${NUMBER}) (?:[a-z0-9-]+ ){0,5}?from\\b`).exec(l)) && !/following conditions/.test(l)) return { n: /^an?$/.test(m[1]) ? 1 : num(m[1]) };
  // "Restricted elective courses (4.0 units):": that many of the courses under it (when they're a sum of the rules
  // under it instead, listNodes takes them all).
  if ((m = /\((?:minimum of )?(\d+(?:\.\d+)?) units?\):?$/.exec(l)) && /elective|restricted|courses?/.test(l)) return { ...inUnits(m[1]), sum: 1 };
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

// "20.0 units, including the requirements for the Bachelor of Science, Honours Health Studies degree or …", "21.0 units,
// including all requirements of …" (Health's options and specializations): the degree's total, not theirs.
const WITH_DEGREE = /\b\d+(?:\.\d+)? units?, including (?:all )?(?:the )?requirements (?:of|for) the (?:Bachelor of|Honours)\b/;
/** A line of advice, or of a co-op student's Professional Development courses: nothing the plan asks for. (Its own words, apart
 *  from any in brackets: "GERON 201/HLTH 201 (it is recommended that students begin their studies with …)" is a course.) */
const isAdvice = (text) => {
  const first = norm(text).replace(/\s*\([^)]*\)/g, '').split(/\.\s+(?=[A-Z])/)[0];
  return /\b(?:is|are) (?:strongly |highly )?recommended\b/i.test(first) || /^[A-Z][A-Za-z ]* students\b[^.]*\bshould contact\b/.test(first) || new RegExp(`^${NUMBER} Professional Development courses: `, 'i').test(first);
};
/** "(If CO 255 is taken, this requirement can be satisfied by taking one of CO 450 to CO 471.)", "Note: If CO 255 is taken, this
 *  requirement may be replaced by:" over courses: another choice, for who has that course (wh) → {own: what's before it on its line,
 *  t, wh, more: what's after}. */
const WHEN = /^(.*?)\s*(?:\(|\bNote: )?([Ii]f ([A-Z]{2,8}) ?(\d{3}[A-Z]?) is taken, this requirement (?:may|can) be (?:replaced by|satisfied by(?: taking)?)):? ?(.*?)\.?\)?$/;
function whenTaken(text) {
  const m = WHEN.exec(text);
  return m && { own: m[1], t: `${m[2]}${m[5] ? ` ${m[5]}` : ''}`, wh: [`${m[3]}${m[4]}`], more: m[5] };
}
/** One line of a list (no list under it) → nodes. */
export function lineNodes(text) {
  const other = whenTaken(norm(text));
  if (other?.more) return [...(other.own ? lineNodes(other.own) : []), { g: 'all', wh: other.wh, i: [{ t: other.t, info: 1 }, ...lineNodes(other.more)] }];
  // "Two additional AFM courses (1.0 unit) at the 300-level or higher, not listed above, and CFM 401 if not taken to fulfil a requirement
  // above."
  const beside = unlessTaken(norm(text));
  if (beside) return [{ g: 'all', i: [...lineNodes(beside.own).map((n, k) => (k ? n : { ...n, t: norm(text) })), beside.rule] }];
  // "a minimum of three academic course units (six courses) at the 300-level or above, two units (four courses) of which must be in
  // the Faculty of Arts", "a minimum of one academic course unit (two courses) in the Faculty of Arts at the 300-level or above"
  // (Liberal Studies): of the courses its total counts.
  const AMOUNT = `${NUMBER} (?:academic course )?units? \\(${NUMBER} courses?\\)`;
  const inArts = new RegExp(`^(?:a minimum of |at least )${AMOUNT}( in the Faculty of (\\w+))? at the (\\d)00-level or above(?:, ${AMOUNT} of which must be in the Faculty of (\\w+))?\\.?$`, 'i').exec(norm(text));
  if (inArts && (inArts[3] || inArts[8]) && num(inArts[2]) === num(inArts[1]) * 2) {
    const at = norm(text);
    const min = Number(inArts[5]);
    const of = (x) => ({ fa: 1, fac: [facultyKey(`Faculty of ${x}`)] });
    return [
      { t: at, u: num(inArts[1]), ...(inArts[4] ? of(inArts[4]) : { any: 1 }), min, ov: 1 },
      ...(inArts[8] ? [{ t: `${num(inArts[6]).toFixed(1)} units of them in the Faculty of ${inArts[8]}`, u: num(inArts[6]), ...of(inArts[8]), min, ov: 1, at }] : []),
    ];
  }
  const t = norm(text)
    .replace(/,?\s*\bor[.:]?$/i, '')
    .replace(/^(?:successful )?completion of (?=\d|at least|a minimum)/i, '')
    // "Select 1.0 unit from: KIN 301, …" (the Medical Physiology Minor)
    .replace(/^Select (?=\d)/i, '')
    // ("Choose one of the remaining six courses from ECE 313, ECE 320, …": Computer Engineering's third course of 3B, 2019–20.)
    .replace(new RegExp(`^(Choose ${NUMBER}) of the remaining ${NUMBER} (?=courses from\\b)`, 'i'), '$1 additional ')
    .replace(/^Choose (?=(?:one|two|three|four) additional)/i, '')
    // "enrolment in two of MUSIC 116, MUSIC 117, …" (the Music in Global Context Specialization)
    .replace(new RegExp(`^enrolment in (?=${NUMBER} of\\b)`, 'i'), '')
    // "…; and CS 116 or CS 136": the second part of a line.
    .replace(/^and\s+(?=[A-Z]{2,8} ?\d{3})/, '')
    // "PHYS 242 and PHYS 242L in place of PHYS 224", "PHYS 121 and PHYS 122 rather than PHYS 111 and PHYS 112": the first two
    // (the rest is what they replace).
    .replace(/^([A-Z]{2,8} ?\d{3}.*?) (?:in place of|rather than) [A-Z]{2,8} ?\d{3}.*$/, '$1')
    // "PLAN 490Senior Honours Essay (1.0 unit)"
    .replace(/^([A-Z]{2,8} ?\d{3}[A-Z]?)(?=[A-Z][a-z])/, '$1 ')
    // "Any AFM, BUS (see Wilfrid Laurier University calendar), COMM, … courses"
    .replace(/\s*\(see (?:the )?(?:Wilfrid )?Laurier[^()]*\)(?=,)/gi, '')
    // "CHEM 120, CHEM 120L, CHEM 123, CHEM 123L (or their equivalents)", "PHYS 131L (in place of PHYS 111L)" in a list
    .replace(/\s*\((?:or (?:their )?equivalents?|in place of [^()]*)\)/gi, '')
    // "(0.5 unit) one of HLTH 310, HLTH 340, HLTH 341" (the Pre-Clinical Specialization)
    .replace(new RegExp(`^\\(\\d+(?:\\.\\d+)? units?\\)\\s*(?=${NUMBER} of\\b)`, 'i'), '')
    // "2.0 BIOL electives chosen from: BIOL 341, …", "2.5 BIOL or CHEM electives chosen from: …": units.
    .replace(/^(\d\.\d+ [A-Z]{2,8}(?: or [A-Z]{2,8})?) electives? (?=chosen from)/, '$1 elective units ');
  if (!t) return [];
  // "An English writing course (one of ENGL 109, ENGL 129R, or ENGL 140R) is strongly recommended.", "General Science students
  // completing their entire degree online should contact the academic advisor … (ENGL 193/SPCOM 193).": advice. So is a co-op
  // student's "Four Professional Development courses: PD 1, PD 11, and two other PD courses."
  if (isAdvice(t)) return [];
  // "5.0 units from the requirements listed below." (the Health minors, 2019–20): the total of those, not as much again.
  const below = /^(?:Successful completion of )?(\d+(?:\.\d+)?) units from the requirements listed below[.:]?$/.exec(t);
  if (below) return [{ tu: Number(below[1]) }];
  // "A psychology course: PSYCH (other than PSYCH 101/PSYCH 101R)", "A sociology course (other than SOC 101/101R): SOC": any
  // course of the subject but those.
  const subjectBut = /^(?:an?|one) [^:(]*\bcourse(?: \(other than ([^)]*)\))?:\s*([A-Z]{2,8})(?: \(other than ([^)]*)\))?$/i.exec(t);
  if (subjectBut && (subjectBut[1] || subjectBut[3])) return [{ t, nc: 1, subj: [subjectBut[2]], no: [...new Set(codesIn((subjectBut[1] ?? subjectBut[3]).replace(/([A-Z]{2,8}) (\d{3}[A-Z]?)\/(?=\d{3})/g, '$1 $2/$1 ')).items.flat())] }];
  // "A language course from the Faculty of Arts (other than ENGL or EMLS)" (Recreation and Leisure Studies): the subjects the later
  // calendars name there, but for the Indigenous ones, which these years have among its humanities.
  if (/^A language course from the Faculty of Arts \(other than ENGL or EMLS\)$/.test(t)) return [{ t, nc: 1, subj: [...LANGUAGES] }];
  // "two HIST courses numbered above HIST 250" (the History Minor)
  const numberedAbove = new RegExp(`^${NUMBER} (?:additional )?([A-Z]{2,8}) courses? numbered above \\2 (\\d{3})$`, 'i').exec(t);
  if (numberedAbove) return [{ t, nc: num(numberedAbove[1]), rg: [[numberedAbove[2], Number(numberedAbove[3]) + 1, 499]] }];
  // "A synthetic organic chemistry CHEM 400 course must be taken as one of the fourth-year program electives. …" (Medicinal
  // Chemistry): one of the electives above, not one more.
  const among = /^(An? [^.]*?\b([A-Z]{2,8} \d{3}[A-Z]?) course must be taken as one of the [a-z -]*electives)\b/.exec(t);
  if (among) return [{ t: among[1], nc: 1, subj: [], cs: codesIn(among[2]).items.flat(), ov: 1, at: t }];
  // "A minimum of 2.5 units must be 400-level, of which 1.0 unit must be a BIOL unit." (Biomedical Sciences, 2019–20): both are
  // conditions on the courses above.
  const least = /^A minimum of (\d+(?:\.\d+)?) units must be (?:at the )?(\d)00-level, of which (\d+(?:\.\d+)?) units? must be an? ([A-Z]{2,8}) units?\.?$/.exec(t);
  if (least) {
    const min = Number(least[2]);
    return [{ t, u: Number(least[1]), any: 1, min, ov: 1 }, { t: /\d+(?:\.\d+)? units? must be an? [A-Z]{2,8} unit/.exec(t)[0], u: Number(least[3]), subj: [least[4]], min, ov: 1, at: t }];
  }
  // "Neither AFM 101 nor AFM 131 … can be used a second time", "Students may take both MSCI 211 and MSCI 311": a
  // condition or a permission, not courses to take.
  if (/^(?:neither|students? (?:may|can|should|are)|in order to)\b/i.test(t)) return [];
  // "CS 240 requires CS 245 and CS 246 as prerequisites", "CS 240 and CS 241 have restricted access for …": notes.
  if (/^[A-Z]{2,8} ?\d{3}[A-Z]?(?:(?:,| and|, and) [A-Z]{2,8} ?\d{3}[A-Z]?)* (?:requires?|ha(?:s|ve) restricted access)\b/.test(t)) return [];
  // "One (0.5 unit) ENVS-labelled course can count towards the 4.5 unit GEOG courses requirement": a permission.
  if (/\bcourses? can count towards?\b/.test(t)) return [];
  // "A minimum of 0.5 unit BIOL or CHEM elective must be at the 400-level.": a condition on the electives, not more.
  const atLevel = /^A minimum of (\d+(?:\.\d+)?) units? ([A-Z]{2,8}(?:(?:,| or|, or) [A-Z]{2,8})*) electives? must be at the (\d)00-level\.?$/.exec(t);
  if (atLevel) return [{ t, u: Number(atLevel[1]), subj: atLevel[2].match(/[A-Z]{2,8}/g), min: Number(atLevel[3]), ov: 1 }];
  // "2.0 program elective units chosen from any 200-level or higher BIOL, CHEM, …, AMATH course, or chosen from BIOL 120,
  // …, or PHYS 175" (Earth Sciences), "… chosen from any AMATH, BIOL, …, or PHYS course"
  const anyOf = /^(\d+(?:\.\d+)?) (?:program )?elective units? chosen from any (?:(\d)00-level or higher )?((?:[A-Z]{2,8},? (?:or )?)+)courses?(?:,? or chosen from ([A-Z]{2,8} \d{3}.*))?\.?$/.exec(t);
  if (anyOf) return [{ t, u: Number(anyOf[1]), subj: anyOf[3].match(/[A-Z]{2,8}/g), ...(anyOf[2] ? { min: Number(anyOf[2]) } : {}), ...(anyOf[4] ? { cs: codesIn(anyOf[4]).items.flat() } : {}) }];
  // "at least three courses from each of the three Areas" (Religious Studies): how the others are spread, to tick by
  // hand.
  if (/\bfrom each of the (?:two|three|four|five) Areas\b/.test(t)) return [{ t }];
  // "Students must take three STS related elective courses, two of which must be 300-level or higher; …" (Knowledge
  // Integration's specialization)
  const sts = new RegExp(`^Students must take ${NUMBER} STS[- ]related elective courses\\b[^.]*\\.?`, 'i').exec(t);
  if (sts && !codesIn(t).items.length) return [{ t: sts[0], nc: num(sts[1]) }];
  // "5.0 units with an overall average of 60%, from the requirements listed below." (the Health minors)
  const listedBelow = /^(\d+(?:\.\d+)?) units with an? (?:minimum )?(?:cumulative )?overall average of \d+%, from the requirements listed below\.?$/.exec(t);
  if (listedBelow) return [{ tu: Number(listedBelow[1]) }];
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
    // (Of a line in two parts, "1.25 BIOL units including BIOL 130, BIOL 130L, and 0.5 BIOL unit at 100- or 200-level (exclusive
    // of …)", the part it belongs to.)
    return lineNodes(kept).map((n) => (!n.r && !n.g && !n.info && (n.u || n.nc) ? { ...n, t: kept.length - n.t.length > 12 ? `${n.t}${outside[0]}` : t, no } : n));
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
  // (Its courses, and nothing else, before the words: looked at once, as a long list is slow to try piece by piece.)
  // ("PHYS 121L can be replaced by PHYS 131L.")
  const told = /^(.*?) (?:do(?:es)? not count|can be substituted|can be replaced|are the)\b/.exec(t);
  if (told && !told[1].replace(/\b[A-Z]{2,8}(?: ?\d{3}[A-Z]{0,2})?\b|\b(?:and|or|courses?)\b|[,\s]/g, '')) return [];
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
  if (anyToo && anys.length) return [levelled({ t, nc: num(anyToo[1]), pl: 1, subj: [...new Set(anys)] }), { r: 'list', c: [...new Set(codesIn(t).items.flat())] }];
  // "AFM 123/ARBUS 102, or both of AFM 101 and AFM 102"
  const both = /^(.+?),? or both(?: of)? ([A-Z]{2,8} ?\d{3}[A-Z]{0,2}) and ((?:[A-Z]{2,8} ?)?\d{3}[A-Z]{0,2})$/.exec(t);
  if (both && codesIn(both[1]).items.length === 1) {
    const first = codesIn(both[1]).items[0];
    return [{ g: 'n', n: 1, i: [first.length > 1 ? { r: 'n', n: 1, c: first } : { r: 'all', c: first }, { r: 'all', c: codesIn(`${both[2]} and ${both[3]}`).items.flat() }] }];
  }
  const anyLevel = /^Any (\d)00-(?:level)?(?:,? or (?:(\d)00-level|(higher|above)))? ([A-Z]{2,8}) courses?\*{0,2}$/i.exec(t);
  if (anyLevel) return [{ t, nc: 1, rg: [[anyLevel[4], Number(anyLevel[1]) * 100, anyLevel[3] ? 499 : Number(anyLevel[2] ?? anyLevel[1]) * 100 + 99]] }];
  // "Any AFM course at the 300- or 400-level not listed above", a line of the "Two of" list (Computing and Financial Management; notListed
  // has the ones above).
  const anyAt = /^Any ([A-Z]{2,8}) courses? at the (\d)00-(?:level)?(?:,? or (?:the )?(?:(\d)00-level|(higher|above)))?,? not listed above\.?$/i.exec(t);
  if (anyAt) return [{ t, nc: 1, rg: [[anyAt[1], Number(anyAt[2]) * 100, anyAt[4] ? 499 : Number(anyAt[3] ?? anyAt[2]) * 100 + 99]] }];
  const anySubject = /^[Aa]ny (?:additional |other )?([A-Z]{2,8}(?:,? (?:or |and )?[A-Z]{2,8})*) course(?:s|\(s\))?\*{0,2}(?:\s*\([^)]*\))?\.?$/.exec(t);
  if (anySubject) return [{ t, anySubj: anySubject[1].match(/[A-Z]{2,8}/g) }];
  // "two ENGL courses at the 100-level, excluding ENGL 119, ENGL 129R/EMLS 129R, …" (the 2021–22 English plans):
  // the rule before the word, less the courses after it.
  // ("1.0 unit of 100- or 200-level BIOL courses, exclusive of BIOL 225 and BIOL 280")
  const less = /^(.+?),? (?:excluding|exclusive of|except(?: for)?|other than) (?=[A-Z]{2,8} ?\d{3})(.+)$/i.exec(t);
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
  // ("200-level or higher GEOG-labelled course (0.5 unit)", to 2020–21)
  const levelUnits = /^(\d)00-level( or higher)? ([A-Z]{2,8})(?:-labelled)?(?: or (\d)00-level \3)?(?: courses?)? \((\d+(?:\.\d+)?) units?\)\.?$/.exec(t);
  if (levelUnits) return [{ t, u: Number(levelUnits[5]), subj: [levelUnits[3]], min: Number(levelUnits[1]), ...(levelUnits[2] ? {} : { max: Number(levelUnits[4] ?? levelUnits[1]) }) }];

  // "1.25 BIOL units including BIOL 130, BIOL 130L, and 0.5 BIOL unit at 100- or 200-level" (Psychology, BSc)
  const andUnits = /^\d+\.\d+ [A-Z]{2,8} units? including (.+?),? and (\d+\.\d+ [A-Z]{2,8} units? [^,]*)$/.exec(t);
  if (andUnits && codesIn(andUnits[1]).items.length && !codesIn(andUnits[2]).items.length) return [...lineNodes(andUnits[1]), wordsRule(andUnits[2])];
  // "(0.5 unit) fourth-year seminar course: HLTH 421, HLTH 427, …": that many units of them.
  // ("(1.0 unit) fourth-year research methods from HLTH 433, …")
  const share = /^\((\d+(?:\.\d+)?) units?\)\s*(?:[^:]*:|[a-z][^:]*? from(?= [A-Z]{2,8} ?\d{3}))\s*/i.exec(t);
  if (share) {
    const c = [...new Set(codesIn(t).items.flat())];
    if (c.length) return [unitsFrom(share[1], c)];
  }
  // "(0.5 unit) fourth-year seminar course", with none named (to 2020–21): in words, to check by hand.
  if (/^\(\d+(?:\.\d+)? units?\) [a-z][a-z -]* courses?$/.test(t)) return [{ t }];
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
    if (sizedOf.items.length > n && Math.abs(sum - Number(sized[1])) > 1e-9) return [unitsFrom(sized[1], [...new Set(sizedOf.items.flat())])];
    return lineNodes(t.slice(sized[0].length));
  }
  // "One of: ENGL 109, ENGL 140R, … One of: ANTH, ECON, PSCI, … One of: CLAS, ENGL, HIST, …" (lines a page runs
  // together): each "One of:" on its own; one over subjects alone is a course of any of them.
  // ("Core content clusters (total 1.5 units, see Notes): One course in the area of health systems and policy: HLTH 373, … One
  // course in the area of social behavioural sciences: … One additional course from any core content clusters lists …")
  const ones = t.split(/\s+(?=One of:\s|One course in the area of |One additional course from any )/);
  if (ones.length > 1) return ones.flatMap((x, k) => (k === 0 && /:$/.test(x) && !codesIn(x).items.length ? [] : lineNodes(x)));
  // "One of: ENGL 109 or ENGL 140R (recommended for Year One) or any ENGL 210 (recommended for Year Two)": ENGL 210C to 210J.
  const anyOne = /\bor any ([A-Z]{2,8}) (\d{3})\b(?= \(|$)/.exec(t);
  if (anyOne && /^One of:? /.test(t)) return [{ t, nc: 1, rg: [[anyOne[1], Number(anyOne[2]), Number(anyOne[2])]], cs: codesIn(t.slice(0, anyOne.index)).items.flat() }];
  const oneSubject = /^One of:\s*((?:[A-Z]{2,8}(?:,\s*|$)){2,})$/.exec(t);
  if (oneSubject) return [{ t, nc: 1, subj: oneSubject[1].split(/,\s*/).filter(Boolean) }];
  // "PHYS 111 and PHYS 111L, or PHYS 121 and PHYS 121L; PHYS 112 …": each part on its own.
  // "three additional SOC courses at the 400-level; or SOC 499A, SOC 499B, and one additional SOC course at the
  // 400-level": a part that starts with "or" is another way of meeting the part before it.
  // "two courses from the following list …: ARCH 428 (offered in Italy), …; CLAS 205/MEDVL 205; CLAS 232; …" (the
  // Italian Studies Minor): one list, whatever separates its courses.
  // "5.5 BIOL units 300-level or higher; 2.5 units must be 400-level" (Biology, 2022–24)
  const must = /^(\d+\.\d+ [^;]+); (\d+\.\d+ units? must be [1-4]00-level(?: or higher)?)$/.exec(t);
  const both2 = must ? conditioned(must[1], [must[2]]) : null;
  if (both2) return both2;
  // "2.0 elective units; must be 0.5 unit lecture courses"
  if (/^\d+\.\d+ elective units?; must be 0\.5 unit lecture courses\.?$/.test(t)) return [wordsRule(t)];
  // "1.0 EARTH unit: EARTH 436A and EARTH 436B; or EARTH 499 and one EARTH elective at 300-level or higher": the two, or the
  // one with its elective.
  const orWith = /^(?:\d+\.\d+ [A-Z]{2,8} units?: )?([A-Z]{2,8} ?\d{3}[A-Z]{0,2} and [A-Z]{2,8} ?\d{3}[A-Z]{0,2});? or ([A-Z]{2,8} ?\d{3}[A-Z]{0,2}) and (one [A-Z]{2,8} elective\b[^.;]*)$/.exec(t);
  if (orWith) return [{ g: 'n', n: 1, i: [{ r: 'all', c: codesIn(orWith[1]).items.flat() }, { g: 'all', i: [{ r: 'all', c: codesIn(orWith[2]).items.flat() }, wordsRule(orWith[3])] }] }];
  // "1.25 CHEM units: CHEM 120, CHEM 120L, CHEM 123, or Year One BIOL or EARTH courses" (Physics, 2023–24): those, or as much of
  // the others.
  const orYear = /^(\d+\.\d+) [A-Z]{2,8} units?: ((?:[A-Z]{2,8} ?\d{3}[A-Z]{0,2},? (?:and )?)+)or (Year One ([A-Z]{2,8}(?:(?:, | or )[A-Z]{2,8})*) courses)$/.exec(t);
  if (orYear) return [{ g: 'n', n: 1, i: [{ r: 'all', c: codesIn(orYear[2]).items.flat() }, { t: `${orYear[1]} units of ${orYear[3]}`, u: Number(orYear[1]), subj: orYear[4].match(/[A-Z]{2,8}/g), min: 1, max: 1 }] }];
  // "one of FINE 309, FINE 312, FINE 315, in combination with other 300-level studio courses, for a total of 1.0 unit": those, and
  // the rest of it in the subject's courses at that level. "at least four topics of FINE 307 or a combination of FINE 307 and
  // other 300-level studio courses, for a total of 1.0 unit": so much at that level, FINE 307 as often as it's taken.
  const combined = /^(.+?),? in combination with other (\d)00-level studio courses, for a total of (\d+\.\d+) units?$/.exec(t);
  if (combined && !t.includes(';')) {
    const own2 = lineNodes(combined[1]);
    const left = Number(combined[3]) - own2.reduce((a2, n) => a2 + unitsAsked(n), 0);
    const level2 = Number(combined[2]);
    return left > 1e-9 ? [{ g: 'all', i: [...own2, { t: `other ${level2}00-level studio courses, for a total of ${combined[3]} unit`, u: left, subj: [/[A-Z]{2,8}/.exec(codesIn(combined[1]).items[0][0])[0]], min: level2, max: level2 }] }] : own2;
  }
  const topics = /^at least \w+ topics of ([A-Z]{2,8}) ?\d{3} or a combination of \1 ?\d{3} and other (\d)00-level studio courses, for a total of (\d+\.\d+) units?\b/.exec(t);
  if (topics) return [{ t, u: Number(topics[3]), subj: [topics[1]], min: Number(topics[2]), max: Number(topics[2]) }];
  if (t.includes(';')) {
    const [first, ...others] = t.split(/;\s*/);
    const leads = new RegExp(`^(?:at least |a minimum of )?${NUMBER} (?:[A-Za-z-]+ ){0,4}?(?:courses?|of)\\b[^:]*:?`, 'i').test(first) && codesIn(first).items.length > 0 && /\b(?:from|of)\b/.test(first);
    // ("4.0 units must be chosen from List A: BIOL 308, …, and BIOL 499B; CHEM 224L, …": Biochemistry, to 2020–21.)
    // ("0.5 BIOL or EARTH unit from: BIOL 211, …, and BIOL 499B; EARTH 221, …": Environmental Science, Ecology. "2.0 units chosen
    // from: PHYS 124, …; PHYS 267 or STAT 202".)
    const units = /^\d+\.\d+ units? must be chosen (?:either )?from List [A-Z]\b[^:]*:/.test(first) || (/^\d+\.\d+ (?:[A-Za-z]+ ){0,4}?units? (?:chosen )?from: [A-Z]{2,8} ?\d{3}/.test(first) && codesIn(first).items.length > 2 && !/\band\b.*\bor\b/.test(first));
    if (((leads && others.length > 1) || units) && others.every((x) => /^(?:or |and )?[A-Z]{2,8} ?\d{3}/.test(x))) return lineNodes([first, ...others].join(', '));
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
  const levelCourse = /^(?:(?:one|an?)\s+)?((?:\d00-level(?:,?\s*(?:or|and)\s+)?)+)\s+([A-Z]{2,8})\s+course(?: \(0\.5 unit\))?\.?$/i.exec(t.replace(/^Students must take at least (?=one \d)/, ''));
  if (levelCourse) {
    const lv = [...levelCourse[1].matchAll(/(\d)00/g)].map((m) => Number(m[1]));
    return [{ t, nc: 1, subj: [levelCourse[2]], min: Math.min(...lv), max: Math.max(...lv) }];
  }
  // "Two (1.0 unit) of (must be same second language): ASL 101R, ASL 102R, ARABIC 101R, …": that many courses of
  // one language, in a line that lists them all.
  if (/\bsame (?:second )?language\b/i.test(t)) {
    // ("Two courses in the same second language (e.g., FR 151 and FR 152 Basic French, …, etc.)": examples, so any language.)
    const some2 = new RegExp(`^${NUMBER} courses?\\b`, 'i').exec(t);
    if (some2 && /\be\.g\./.test(t)) return [{ t, nc: num(some2[1]), subj: [...SECOND_LANGUAGES], one: 1 }];
    const lang = sameLanguage(t, codesIn(t).items);
    if (lang) return lang;
  }
  // "20.0 units, including the requirements for the Bachelor of Science, Honours Health Studies degree or …" (Health's options and
  // specializations): the degree's, with the major's courses in it. Not more to take.
  if (WITH_DEGREE.test(t)) return [{ t, info: 1 }];
  // "20 academic course units with a minimum cumulative overall average of 60%": the degree's total (the plan's tu).
  // ("20 academic course units with an overall cumulative average of at least 60%": 2020–21.)
  const total = /^(?:a minimum of )?(\d+(?:\.\d+)?) (?:academic )?(?:course )?units\b[^.]*?\bwith an? (?:minimum |overall )*(?:cumulative )?(?:overall )?average\b/i.exec(t);
  if (total) return [{ tu: Number(total[1]) }];
  // "A fine or performing arts course: FINE, MUSIC, THPERF"
  if (/^(?:[Aa]n?|[Oo]ne) [^:]*?\bcourse\b[^:]*:\s*(?:[A-Z]{2,8}(?:,\s*|\s+|$))+$/.test(t)) return [wordsRule(t)];
  // "four electives to be chosen, with a maximum of two courses from the same subject code, from: CDNST 244/RS 244,
  // ENGL 313, …" (the Canadian Studies Minor): that many of them.
  const chosen = new RegExp(`^${NUMBER} (?:additional |other )?(?:electives?|courses?) to be chosen\\b[^:]*\\bfrom:\\s*(?=\\S)`, 'i').exec(t);
  if (chosen) {
    const c = [...new Set(codesIn(t.slice(chosen[0].length)).items.flat())];
    // (ms: at most that many units of one subject.)
    const cap = new RegExp(`\\b(?:a maximum of|no more than) ${NUMBER}(?: courses)? (?:from|in) the same (?:subject|discipline)\\b`, 'i').exec(chosen[0]);
    if (c.length > num(chosen[1])) return [{ r: 'n', n: num(chosen[1]), c, ...(cap ? { ms: num(cap[1]) * 0.5 } : {}) }, ...(cap ? [{ t: chosen[0].replace(/,? from:\s*$/, ''), info: 1 }] : [])];
  }
  // "Criticism: ENGL 251", "Literatures Romantic to Modern: two of ENGL 313, …": a label, then the rule.
  // "One course in the area of biohealth: HLTH 290, HLTH 340, …" (Health Sciences and Public Health's core content)
  // ("One course on Communications: ENGL 109, ENGL 129R/EMLS 129R, …", Software Engineering's)
  const area = new RegExp(`^${NUMBER} courses? (?:in the area of [^:]+|on Communications?): (?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t);
  if (area) return [{ r: 'n', n: num(area[1]), c: [...new Set(codesIn(t).items.flat())] }];
  const label = /^([A-Z][A-Za-z ,'’&()-]{0,80}?):\s*(?=\S)/.exec(t);
  // ("Approved Courses: three of ANTH 221, …")
  // ("Two language courses from the following subject codes: ARABIC, CHINA, …" is a count, not a label.)
  const counts = label && new RegExp(`^${NUMBER} [^:]*\\bsubject codes?$`, 'i').test(label[1]);
  if (label && !counts && !/\d/.test(label[1]) && (!/\b(?:from|of|units?|courses?)$/i.test(label[1]) || new RegExp(`^${NUMBER} of\\b`, 'i').test(t.slice(label[0].length)))) return lineNodes(t.slice(label[0].length));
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
      // ("Four additional CS courses chosen from CS 340-CS 398, CS 440-CS 489, with at least two chosen from CS 440-CS 489.": the last
      // range is a condition.)
      const least = new RegExp(`\\bwith at least ${NUMBER} chosen from [A-Z]{2,8} ?(\\d)\\d\\d ?[-–]`, 'i').exec(t);
      const rg = least ? ranges.filter((x, i) => ranges.findIndex((y) => y.join() === x.join()) === i) : ranges;
      return [{ t: w.t, rg, ...(w.u ? { u: w.u } : { nc: w.nc ?? 1 }), ...(w.min ? { min: w.min } : {}), ...(least ? { al: { nc: num(least[1]), min: Number(least[2]) } } : {}) }];
    }
    const { of2: part, ...w } = wordsRule(t);
    // "3.5 units: ERS and/or ENVS courses of which 2.5 units must be ERS courses": so many of the one, and the rest of either.
    if (part) {
      const left = w.u - part.u;
      return [{ ...w, u: part.u, subj: part.subj }, { t: `${left.toFixed(1)} more ${left === 1 ? 'unit' : 'units'} of ${w.subj.join(' or ')} courses`, u: left, subj: w.subj }];
    }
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
  // "Four of the following, two of which must be at the 300- or 400-level: ANTH 348, …", "Four of (two of which must be at the
  // 300- or 400-level): …", "Three of the following courses (1.5 units), of which two (1.0 unit) must be at the 300- or 400-level.
  // Courses must be chosen from at least two subject codes (i.e., ERS, PLAN, STV, etc.): …": the sentence, over its courses.
  if ((m = new RegExp(`^(${NUMBER} (?:courses )?(?:of|from)\\b[^:]*):\\s*(?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t)) && !codesIn(m[1]).items.length && Object.keys(asksOf(m[1])).length) return countOf({ n: num(m[2]) }, codes, m[1]);
  // "Two electives from: ARCH 510, ARCH 520, …", "Three electives from: 400-level ARCH courses, ARCH 510, …" (Architectural
  // Studies, 2022–23): so many of them.
  if ((m = new RegExp(`^${NUMBER} (?:[a-z]+ )?electives? from:? (?:(\\d)00-level ([A-Z]{2,8}) courses, )?(?=[A-Z]{2,8} ?\\d{3})`, 'i').exec(t))) return m[2] ? [{ t, nc: num(m[1]), subj: [m[3]], min: Number(m[2]), cs: codes }] : [{ r: 'n', n: num(m[1]), c: codes }];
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
  if ((m = /^(\d+(?:\.\d+)?) units? program electives? chosen from: /.exec(t))) return [unitsFrom(m[1], codes)];
  // "a minimum of 1.5 units chosen from CHEM 310, …, and CHEM 360, with a minimum of 0.5 unit chosen from CHEM 310 and CHEM 313"
  // (Chemistry): the count, and the rest of the line in words.
  const some = /^((?:a minimum of |at least )?\d+\.\d+ units? chosen from .+?), (with a minimum of \d+\.\d+ units? chosen from .+)$/.exec(t);
  if (some) return [...lineNodes(some[1]), { t: some[2], info: 1 }];
  // "0.75 PHYS unit chosen from: PHYS 111 and PHYS 111L or PHYS 121 and PHYS 121L" (Life Physics): one pair or the other; "0.5
  // unit chosen from: (PHYS 224 and PHYS 224L), PHYS 225, …" (the Biophysics Minor): a course with its lab is one of the choices.
  const amount = /^(?:at least |a minimum of )?(\d+\.\d+) (?:[A-Za-z]+ ){0,3}?units? (?:chosen |selected )?from:? (.+)$/.exec(t);
  if (amount) {
    const pairs = /\band\b.* or .*\band\b/.test(amount[2]) ? orsInside(amount[2]) : null;
    if (pairs?.length === 1 && pairs[0].g) return pairs;
    const sets = [...amount[2].matchAll(/\(([^()]+ and [^()]+)\)/g)].map((x) => codesIn(x[1]).items.flat());
    if (Number(amount[1]) === 0.5 && sets.length && sets.every((c) => c.length > 1)) {
      const single = [...new Set(codesIn(amount[2].replace(/\([^()]+ and [^()]+\)/g, ' ')).items.flat())];
      return [{ g: 'n', n: 1, i: [...sets.map((c) => ({ r: 'all', c })), ...(single.length ? [{ r: 'n', n: 1, c: single }] : [])] }];
    }
    // "1.25 CHEM units chosen from: CHEM 200, CHEM 220L, …", "2.25 program elective units chosen from: BIOL 201, BIOL 240 and
    // BIOL 240L, …": quarter-unit labs among them, so units are counted, not courses.
    if (Number(amount[1]) > 0.5 && Number(amount[1]) % 0.5 && codes.length * 0.5 > Number(amount[1])) return [{ t: t.slice(0, t.length - amount[2].length).replace(/:? $/, ''), u: Number(amount[1]), pl: 1 }, { r: 'list', c: codes }];
  }
  // "2.0 program elective units from: CS 200, HLTH 101…", "1.5 units at the 400-level from HIST 421, …": that many
  // units of them (0.5 a course). ("5.75 BIOL units: BIOL 130, …" without "from" lists what's required.)
  // (Also "0.5 BIOL or EARTH elective unit from: …" and "1.5 BIOL units, 0.5 must be at 400-level, from: …".)
  if ((m = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) (?:[A-Za-z-]+ ){0,5}?units?(?: (?:at|in|of) [^:]+?|,[^:]+?,)? (?:must be )?(?:chosen |selected )?(?:either )?from\b/i.exec(t))) return [unitsFrom(m[1], codes)];
  // "MNS 101, …, MNS 331, and MNS 410 or MNS 431", "GEOG 181, GEOG 309, and one of GEOG 271 or GEOG 281": the last of a list is
  // a choice of two, and the rest are all required.
  const last = /^(.*?),? and (?:either |one of )?([A-Z]{2,8} ?\d{3}[^,]*? or [A-Z]{2,8} ?\d{3}[^,]*)$/.exec(t);
  if (last && !/\bor\b/.test(last[1]) && !/\band\b/.test(last[2]) && codesIn(last[1]).items.length > 1 && codesIn(last[2]).items.length > 1) {
    return [...lineNodes(last[1]), { r: 'n', n: 1, c: codesIn(last[2]).items.flat() }];
  }
  // "CHEM 494A and CHEM 494B, or 1.0 CHEM elective unit of which a minimum of 0.5 unit must be from CHEM 200, …" (Chemistry's
  // Computational Specialization): the two, or that much of the subject.
  // ("CHEM 494A and CHEM 494B, or 1.0 unit from the list of program electives, of which …", Honours Chemistry)
  const orUnits = /^(.+?),? or ((\d+\.\d+) (?:([A-Z]{2,8}) elective units?|units? from the list of program electives),? of which a minimum of (\d+\.\d+) units? must be (?:from )?(.+))$/.exec(t);
  if (orUnits && codesIn(orUnits[1]).items.length) return [{ g: 'n', n: 1, i: [{ r: 'all', c: codesIn(orUnits[1]).items.flat() }, { t: orUnits[2], u: Number(orUnits[3]), ...(orUnits[4] ? { subj: [orUnits[4]] } : { pl: 1 }), lo: { u: Number(orUnits[5]), c: [...new Set(codesIn(orUnits[6]).items.flat())] } }] }];
  // "CHEM 120 or CHEM 121, CHEM 120L or CHEM 121L, CHEM 123 or CHEM 125, and CHEM 123L or CHEM 125L": a choice each.
  const inner = orsInside(t);
  if (inner) return inner;
  // "PHYS 111/PHYS 111L or PHYS 121/PHYS 121L": a lecture with its lab, or the other with its.
  const pairs2 = t.replace(/^(?:\d+\.\d+ (?:units? of required )?[A-Z]{2,8} (?:units?|courses): |and )/, '').split(/\s+or\s+/);
  if (pairs2.length > 1 && pairs2.every((x) => /^([A-Z]{2,8}) ?(\d{3}[A-Z]?) ?\/ ?\1 ?\2L$/.test(x))) return [{ g: 'n', n: 1, i: pairs2.map((x) => ({ r: 'all', c: codesIn(x).items.flat() })) }];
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
      // "ERS 403A/ERS 403B Senior Honours Thesis", "ME 200A/ME 200B Seminar": two terms of one thing, both taken.
      const halves = alt.map((c) => /^([A-Z]+\d{3})([AB])$/.exec(c));
      if (halves.length === 2 && halves.every(Boolean) && halves[0][1] === halves[1][1] && /\b(?:thesis|project|seminar)\b/i.test(t)) return { r: 'all', c: alt };
      const one = { r: 'n', n: 1, c: alt };
      SLASHED.add(one);
      return one;
    });
  const tail = new RegExp(`(?:,|;)?\\s*(?:and|plus)\\s+(${NUMBER}\\s+(?:additional|other|more|electives?)\\b[^;]*)$`, 'i').exec(t);
  const w = tail && !codesIn(tail[1]).items.length ? wordsRule(tail[1]) : null;
  return w && !w.info ? [...each, w] : each;
}

/**
 * "BIOL 130, BIOL 273, CHEM 120, MATH 124 or MATH 127, PHYS 111, PSYCH 101": an "or" between two courses of a longer
 * list is a choice of those two, and the rest are all required. "A, B, or C" and "A, B or C" stay one of them all
 * (null), unless the line says how much it adds up to ("Required Kinesiology courses (8.0 units): …, KIN 470 or KIN
 * 432"). "CHEM 120, CHEM 123 or CHEM 121, CHEM 125", as many of the same subjects on each side: one set or the other.
 */
export function orsInside(text) {
  // "COMM 103/ECON 100 Principles of Economics or (ECON 101 … and ECON 102 …)", "MATH 247 … or (MATH 237 … and PMATH
  // 333 …)": one, or both in the brackets.
  const both = /^(.*?) or \(([^()]*?(?:\([^()]*\)[^()]*)*?) and ([^()]*?(?:\([^()]*\)[^()]*)*)\)$/.exec(norm(text).replace(/\.$/, ''));
  if (both && both.slice(1).every((x) => codesIn(x).items.length === 1)) {
    const [a2, ...rest] = both.slice(1).map((x) => codesIn(x).items[0]);
    return [{ g: 'n', n: 1, i: [a2.length > 1 ? { r: 'n', n: 1, c: a2 } : { r: 'all', c: a2 }, { r: 'all', c: rest.flat() }] }];
  }
  const [, lead = '', said] = /^([^:]{0,120}: )?(.*)$/s.exec(text);
  if (codesIn(lead).items.length || !/\bor\b/.test(said) || new RegExp(`\\b(?:any|either|following|${Object.keys(NUM).join('|')})\\b`, 'i').test(said)) return null;
  const parts = said.split(/,\s*(?:and\s+)?|\s+and\s+/).filter((x) => x.trim());
  if (parts.length < 2 || parts.some((x) => /^or\b/.test(x) || !codesIn(x).items.length || codesIn(x).ranges.length)) return null;
  const sides = parts.map((x) => x.split(/\s+or\s+/));
  if (sides.some((xs) => xs.some((x) => !codesIn(x).items.length))) return null;
  // ("4.5 MNS units: MNS 101, …, and MNS 410 or MNS 431")
  const size = (/\((\d+(?:\.\d+)?) units?\)/.exec(lead) ?? /^(\d+\.\d+) [A-Z]{2,8} units?: /.exec(lead))?.[1];
  const noted = [...said.matchAll(/\((\d(?:\.\d+)?)\)/g)].map((x) => Number(x[1]));
  const adds = size && Math.abs(noted.reduce((a2, b2) => a2 + b2, 0) + (parts.length - noted.length) * 0.5 - Number(size)) < 1e-9;
  if (!sides.slice(0, -1).some((xs) => xs.length > 1) && !adds) return null;
  // A lab with its course ("PHYS 111/PHYS 111L") is both; other pairs are one course under two codes.
  const one = (x) => {
    const alts2 = codesIn(x).items.flat();
    const lab = alts2.length === 2 && alts2[1] === `${alts2[0]}L`;
    return codesIn(x).items.length === 1 && alts2.length > 1 && !lab ? { r: 'n', n: 1, c: alts2 } : { r: 'all', c: alts2 };
  };
  const at = sides.findIndex((xs) => xs.length > 1);
  if (sides.filter((xs) => xs.length > 1).length === 1 && sides[at].length === 2) {
    const left = [...sides.slice(0, at).flat(), sides[at][0]];
    const right = [sides[at][1], ...sides.slice(at + 1).flat()];
    const subjects = (xs) => xs.map((x) => /[A-Z]{2,8}/.exec(x)?.[0]).join(' ');
    if (left.length === right.length && left.length > 1 && subjects(left) === subjects(right)) return [{ g: 'n', n: 1, i: [left, right].map((xs) => ({ r: 'all', c: xs.flatMap((x) => codesIn(x).items.flat()) })) }];
  }
  return sides.map((xs) => {
    const each = xs.map(one);
    if (each.length === 1) return each[0];
    return each.every((n) => n.c.length === 1 || n.r === 'n') ? { r: 'n', n: 1, c: [...new Set(each.flatMap((n) => n.c))] } : { g: 'n', n: 1, i: each };
  });
}

/** A list's items and the lists under each. Some pages close an item before its list ("<li>…from the following:</li>
 *  <ul>…</ul>"): a list straight inside a list belongs to the item before it. */
/** Lists with their items where the markup lost its way: an item inside another ("<li>One of <ul>…</ul> <li>One of <ul>…"),
 *  items inside a <font> (2023–24's Combinatorics and Optimization Minor, Geography and Aviation). */
function evenLists(n) {
  if (!n?.children) return n;
  n.children.forEach(evenLists);
  if (n.tag !== 'ul' && n.tag !== 'ol') return n;
  const wraps = (c) => c.tag && !/^(?:li|ul|ol|table)$/.test(c.tag) && (c.children ?? []).some((x) => x.tag === 'li' || wraps(x));
  const out = [];
  const put = (c) => {
    if (wraps(c)) return c.children.forEach(put);
    const at = c.tag === 'li' ? c.children.findIndex((x) => x.tag === 'li' || wraps(x)) : -1;
    if (at < 0) return out.push(c);
    out.push({ ...c, children: c.children.slice(0, at) }, { text: ' ' });
    c.children.slice(at).forEach(put);
  };
  n.children.forEach(put);
  n.children = out;
  return n;
}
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
// "at least 12.5 academic course units (25 courses) in the Faculty of Arts, including:" (Liberal Studies).
const IN_FACULTY = /^(?:at least |a minimum of )?(\d+(?:\.\d+)?) academic course units(?: \(\d+ courses\))? in the (Faculty of [A-Z][a-z]+)(?:,? including)?:?$/;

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
// "1.0 Year One lecture unit plus associated labs that complete a Year One sequence", "1.0 unit must complete a different Year One
// sequence", "2.0 Year One Science lecture units (any two sets from the following four subject sets):".
const SEQUENCE = /^(\d+\.\d+) (?:Year One lecture unit plus associated labs that complete|unit must complete) (?:a|one|a different) Year One sequence$|^(\d+\.\d+) Year One Science lecture units? \(any (one|two)(?: sets?)?(?: chosen)? from the following \w+ subject sets\)/;
/** One of the sets a Year One Science sequence can be: "CHEM 120, CHEM 123 or CHEM 121, CHEM 125", "EARTH 121/EARTH 121L and EARTH
 *  122/EARTH 122L", "Two 100- or 200-level BIOL courses (excluding BIOL 225 and BIOL 280/PHYS 280)"; labs: its labs, where they're
 *  listed apart. → a node */
function sequenceSet(text, labs = '') {
  const t = norm(text).replace(/\s*\(must include [^)]*\)$/, '');
  if (/^(?:Two )?100- or 200-level BIOL courses?\b/.test(t)) return { t, nc: 2, subj: ['BIOL'], min: 1, max: 2, lec: 1, ...(codesIn(t).items.length ? { no: [...new Set(codesIn(t).items.flat())] } : {}) };
  const sides = (x) => x.split(/\s+or\s+/).map((y) => codesIn(y).items.flat()).filter((c) => c.length);
  const own = sides(t);
  const with2 = sides(labs);
  const sets = own.map((c, k) => ({ r: 'all', c: [...c.flatMap((x) => [x, ...(with2[k]?.includes(`${x}L`) ? [`${x}L`] : [])])] }));
  return sets.length > 1 ? { g: 'n', n: 1, i: sets } : sets[0] ?? null;
}
/** "Year One sequences are chosen from:" over its sets → two of them, or null. (seqs: for scienceTotals) */
function sequenceRule(nested, n = 2, labs = []) {
  const at = (t) => /^[A-Z]{2,8}/.exec(t)?.[0];
  const sets = nested.flatMap((l) => itemsOf(l).items).map((x) => ownText(x.li)).filter(Boolean);
  const each = sets.map((t) => sequenceSet(t, labs.find((y) => at(y) && at(y) === at(t)) ?? '')).filter(Boolean);
  return each.length > 1 ? { g: 'n', n, i: each, seqs: 1 } : null;
}
/**
 * "12.0 Science units chosen from: BIOL, CHEM, …, SCI, with the following conditions:" over "1.0 Year One lecture unit plus
 * associated labs that complete a Year One sequence", "8.0 units of which: 4.0 units must be 200-level or higher …" (Honours and
 * General Science, Science and Aviation, Science and Business): so much at each level, and the rest at any, the way the later
 * calendars list them. → nodes, or null where a line gives units some other way.
 */
function scienceUnits(own, { u, subj, no }, lines) {
  const LEVEL = /^(\d+\.\d+) (lecture )?units?,? (?:must be )?(?:at the )?([1-4])00-level( or higher)?(?:,? (\(excluding SCI units\)|exclusive of SCI units))?$/;
  const lab = lines.some((x) => /\blabs?\b/i.test(x.t));
  const levels = [];
  const said = [];
  const seqs = [];
  let sequences = 0;
  for (const x of lines) {
    const head = ownText(x.li);
    const deeper = x.nested.flatMap((l) => itemsOf(l).items).map((y) => ownText(y.li)).filter(Boolean);
    const each = /^\d+\.\d+ units of which:?$/.test(head) ? deeper : [head];
    for (const t of each) {
      const m = LEVEL.exec(t);
      const s = SEQUENCE.exec(t);
      if (m) {
        const min = Number(m[3]);
        levels.push({ t, u: Number(m[1]), subj: m[5] ? subj.filter((c) => c !== 'SCI') : subj, min, ...(m[4] || min === 4 ? {} : { max: min }), ...(m[2] || !lab ? { lec: 1 } : {}), ...(no.length ? { no } : {}) });
      } else if (s) {
        sequences += Number(s[1] ?? s[2]);
        const labs = lines.flatMap((y) => (y === x ? [] : y.nested)).flatMap((l) => itemsOf(l).items).filter((y) => /\bScience labs associated with\b/.test(ownText(y.li))).flatMap((y) => y.nested).flatMap((l) => itemsOf(l).items).map((y) => ownText(y.li));
        const rule = x.nested.length ? sequenceRule(x.nested, s[3] === 'one' ? 1 : 2, labs) : null;
        if (rule) seqs.push(rule);
        said.push({ t: t.replace(/:$/, ''), info: 1 });
      } else if (!/^(?:\d+\.\d+ (?:units, (?:any level\b|distributed as follows:)|Science lab or lecture units?, inclusive of lab units)|Additional lecture units\b)/.test(t)) {
        // (Another amount is one this doesn't know how to place.)
        if (/^\d/.test(t) && !/^100-level BIOL (?:courses|units)\b/.test(t)) return null;
        said.push({ t: t.replace(/:$/, ''), info: 1 });
      }
    }
  }
  const at = levels.reduce((t, n) => t + n.u, 0);
  if (!levels.length || at + sequences > u + 1e-9) return null;
  const left = u - at;
  const names = `${subj.slice(0, -1).join(', ')} or ${subj.at(-1)}`;
  return [
    { t: own.replace(/:$/, ''), info: 1 },
    ...said,
    ...seqs,
    ...levels.sort((a, b) => b.min - a.min),
    // (seq: how much of it the sequences are, where the page says which those are: scienceTotals.)
    ...(left > 1e-9 ? [{ t: `${left.toFixed(1)} ${left <= 1 ? 'unit' : 'units'} of ${names} courses`, u: left, subj, ...(no.length ? { no } : {}), ...(lab ? { lab: 1 } : { lec: 1 }), at: own, ...(sequences ? { seq: sequences } : {}) }] : []),
  ];
}
/** A Science plan's rest ("4.0 units of … courses", seq 2.0) less its Year One sequences, where the page lists those and they're a
 *  rule of their own. Without a list they stay in it. */
function scienceTotals(req) {
  const all = (ns) => ns.flatMap((n) => [n, ...(n.g ? all(n.i) : [])]);
  const nodes = req.flatMap(function of(x) {
    return [...all(x.r), ...(x.l ?? []).flatMap(of)];
  });
  const rule = nodes.find((n) => n.seqs);
  for (const n of nodes) {
    // ("1.0 Science lecture or lab unit": General Science's labs are its sequences'.)
    if (rule && /^\d+\.\d+ Science lecture or lab units?\b/.test(n.t ?? '')) n.lab = 1;
    if (n.seq) {
      const left = n.u - n.seq;
      if (rule && left > 1e-9) Object.assign(n, { t: n.t.replace(/^\d+\.\d+ units?/, `${left.toFixed(1)} ${left <= 1 ? 'unit' : 'units'}`), u: left });
      delete n.seq;
      if (!rule) delete n.lab;
    }
    delete n.seqs;
  }
  return req;
}

/** An item with lists under it ("Three of:" over courses; "Restricted electives (4.0 units):" over lines of them) →
 *  nodes. */
function itemNodes(text, nested) {
  // "Recreation and Sport Business elective courses (2.5 units): … electives have been categorized into the following
  // focus areas. Students may opt to choose courses from any of the areas …": the label with its size is the lead.
  const own = /^([^:]*\(\d+(?:\.\d+)? units?\):) .*\bcategorized into\b/.exec(text)?.[1] ?? text;
  if (NONMATH.test(own)) {
    const least = new RegExp(`\\bat least ${NUMBER} of these ${NUMBER} courses must be at the (\\d)00-`, 'i').exec(nested.map((l) => norm(textOf(l))).join(' '));
    const w = wordsRule(own.replace(/\s*\([^)]*\bdepartments?\b[^)]*\)|\s*\(other [^)]*\)/i, '').replace(/:$/, ''));
    const al = least && !w.al ? { al: { nc: num(least[1]), min: Number(least[3]) } } : {};
    const under = nested.flatMap((l) => itemsOf(l).items).map(({ li }) => /^(?:any one )?(economics|science|engineering)(?: department)?$/i.exec(ownText(li))?.[1].toLowerCase()).filter(Boolean);
    if (!under.length) return [{ ...w, t: own, ...al }];
    const { nm, ...rule } = w;
    const subj = [...new Set(under.flatMap((d) => DEPARTMENTS[d]))].sort();
    return [{ ...rule, t: own, subj, one: 1, ...(subj.includes('CIVE') ? { sg: ONE_DEPARTMENT } : {}), ...al }];
  }
  const out = [];
  // "From TE List 1:" over its courses; "One must be CIVE 413 or CIVE 414" over all of the lists.
  const fromList = /^From (?:the )?(?:\d[AB] )?TE List(?: \w+)?:?$/i.test(own);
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
  // What stands under it: each line, with what's under that.
  const under0 = nested.flatMap((l) => itemsOf(l).items).map((x) => {
    const deeper = x.nested.flatMap((l) => itemsOf(l).items).map((y) => ownText(y.li)).filter(Boolean);
    return { ...x, t: [ownText(x.li), deeper.join('; ')].filter(Boolean).join(' ') };
  }).filter((x) => x.t);
  const namesNone = (x) => !codesIn(x).items.length && !codesIn(x).ranges.length;
  const one = (x) => listNodes({ children: [{ ...x.li, children: [...x.li.children.filter((c) => c.tag !== 'ul' && c.tag !== 'ol'), ...x.nested] }] });
  // "2.0 EARTH elective units with the following conditions:" over "0.5 unit must be 200-level or higher", … (Science)
  if (under0.length && under0.every((x) => namesNone(x.t))) {
    const made = conditioned(own, under0.map((x) => x.t), codesIn(own).items.flat());
    if (made) return made;
  }
  // "6.5 CHEM units from the list of program electives with the following additional restrictions:" over "1.0 unit chosen from
  // CHEM 224L, …", "a minimum of 2.0 units from 400-level lecture courses" (Chemistry): each of them, and what they leave.
  const ofList = /^(\d+\.\d+) (?:[A-Z]{2,8} units?|units? of [A-Z]{2,8}) from the list of program electives,? with the following (?:additional )?(?:restrictions|conditions):?$/.exec(own);
  if (ofList) {
    const each = under0.flatMap(one);
    const left = Number(ofList[1]) - each.reduce((t, k) => t + unitsAsked(k), 0);
    return [{ t: own.replace(/:$/, ''), info: 1 }, ...each, ...(left > 1e-9 ? [{ t: `${left.toFixed(1)} more ${left === 1 ? 'unit' : 'units'} from the list of program electives`, u: left, pl: 1, at: own }] : [])];
  }
  // "8.0 Science elective units that include:" over "One of the following:" (a first-year pair), "A minimum of 3.0 units at a
  // 200-level or higher", … (Science and Business): each of those of the Science subjects, and the whole a total over them (apart
  // from the Science courses required by name beside it: finishRules).
  const ofScience = /^(\d+\.\d+) Science elective units that include:?$/.exec(own);
  if (ofScience) {
    // ("A maximum of 1.0 lab unit": of Science labs, whichever of these counts them, besides the ones required by name.)
    const labs = (t) => {
      const caps = capsOf(t, { part: true })?.filter((y) => y.lb && !y.subj);
      return caps?.length ? { cp: caps.map((y) => ({ ...y, subj: SCIENCE, free: 1 })), apart: 1 } : {};
    };
    const each = under0.flatMap((x) => {
      if (!namesNone(x.t)) return one(x);
      const lv = /^(?:a minimum of |at least )(\d+\.\d+) units? at (?:an? |the )?[1-9]00-level(?: or (?:higher|above))?$/i.exec(x.t);
      return [lv ? { t: `Science elective units: ${x.t.replace(/^[A-Z]/, (c) => c.toLowerCase())}`, u: Number(lv[1]), subj: SCIENCE, ...levelOf(x.t), at: x.t } : { t: x.t, info: 1, ...labs(x.t) }];
    });
    return [{ t: own.replace(/:$/, ''), u: Number(ofScience[1]), subj: SCIENCE, ov: 1, apart: 1 }, ...each];
  }
  // "9.0 Science elective units chosen from BIOL, CHEM, EARTH, MNS, PHYS, or SCI:" over how many of them at which level
  // (Science and Aviation): the count is the rule, and what's under it is shown with it.
  const science = /^(\d+(?:\.\d+)?) Science (?:elective )?units? chosen from:? ((?:[A-Z]{2,8}(?:, (?:or )?| or )?){3,})(?: courses)?(?: \(excluding ([^)]*)\))?(?:,? (?:which must include|with the following conditions))?:$/.exec(own);
  if (science) {
    const no = codesIn(science[3] ?? '').items.flat();
    const made = scienceUnits(own, { u: Number(science[1]), subj: science[2].match(/[A-Z]{2,8}/g), no }, under0);
    if (made) return made;
    // (Each line with what's under it, but for the courses a Year One pair can be.)
    const said = under0.map((x) => (namesNone(x.t) ? x.t : ownText(x.li))).filter(Boolean);
    return [{ t: own.replace(/:$/, ''), u: Number(science[1]), subj: science[2].match(/[A-Z]{2,8}/g), ...(no.length ? { no } : {}) }, ...said.map((t) => ({ t: t.replace(/:$/, ''), info: 1 }))];
  }
  // "1.0 Science lab unit, distributed as follows:" over "0.5 to 1.0 unit of Science labs associated with the two chosen Year One
  // Science lecture units (…):" and "up to 0.5 unit of Science labs or lectures, any level" (General Science, 2023–24).
  const labUnit = /^(\d+\.\d+) Science lab units?, distributed as follows:?$/.exec(own);
  const labs = labUnit ? [...codesOf(nested.flatMap(listNodes))].filter((c) => /L$/.test(c)) : [];
  if (labs.length) return [{ t: own.replace(/, distributed.*$/, ''), u: Number(labUnit[1]), subj: SCIENCE, lo: { u: 0.5, c: labs }, at: own }];
  // "In addition, four other technical electives must be taken from the following list. Where a set of courses overlaps
  // significantly, students may take only one or two courses from the set, as indicated:" over "At most one of CS 446 or ECE
  // 452", … (Systems Design Engineering's Computer Option): four of them all, and the caps in words.
  const sets = new RegExp(`^In addition, ${NUMBER} other technical electives must be taken from the following list\\. (Where .+):$`).exec(own);
  if (sets) {
    const lines = (lists) => lists.flatMap((l) => itemsOf(l).items.flatMap((x) => [ownText(x.li), ...lines(x.nested)]));
    const most = lines(nested).map((t) => new RegExp(`^At most ${NUMBER} of (.+)$`, 'i').exec(t)).filter(Boolean);
    return [{ r: 'n', n: num(sets[1]), c: [...codesOf(nested.flatMap(listNodes))], ...(most.length ? { cp: most.map((m) => ({ n: num(m[1]), cs: [...new Set(codesIn(m[2]).items.flat())] })) } : {}) }, { t: sets[2], info: 1 }];
  }
  // "2.5 program elective units chosen from: BIOL 266, …, with the following conditions:" over "1.0 unit must be CHEM", "2.0
  // units must be 400-level or higher" (Chemistry's Computational Specialization): so many of those, and the conditions in words.
  const named2 = /^(\d+(?:\.\d+)?) program electives? units? chosen from: (.+), with the following conditions:?$/.exec(own);
  if (named2 && codesIn(named2[2]).items.length > 1) {
    const under2 = nested.flatMap((l) => itemsOf(l).items).map(({ li }) => ownText(li)).filter(Boolean);
    const c = [...new Set(codesIn(named2[2]).items.flat())];
    return [unitsFrom(named2[1], c), ...under2.flatMap((t) => amongThem(t, c) ?? [{ t, info: 1 }])];
  }
  // "2.0 Science elective units from: BIOL, CHEM…, with the following conditions:": the count is the rule, the
  // conditions under it say which levels.
  // "5.0 units of BIOL with the following condition:" over "2.5 units must be BIOL at 300-level or higher" (the Biology Minor).
  const so = /^(\d+(?:\.\d+)?) units of ([A-Z]{2,8}) with the following condition:$/.exec(own);
  const said = so && nested.flatMap((l) => itemsOf(l).items).map(({ li }) => ownText(li)).filter(Boolean);
  const must = said?.length === 1 && /^(\d+(?:\.\d+)?) units? must be ([A-Z]{2,8})(?: courses)? at (?:the )?(\d)00-level or (?:higher|above)$/.exec(said[0]);
  if (must && must[2] === so[2]) return [{ t: `${own} ${said[0]}`, u: Number(so[1]), subj: [so[2]], al: { u: Number(must[1]), min: Number(must[3]) } }];
  if (/following conditions/i.test(own)) {
    const w = wordsRule(own);
    // "2.5 BIOL and CHEM elective units chosen with the following conditions:" over "1.5 units must be chosen from
    // List A: …" and "1.0 unit must be chosen either from List A or from List B: …": those two are the rule.
    const parts = nested.flatMap(listNodes).filter((x) => x.r === 'n');
    const units = Number(/^(\d+(?:\.\d+)?)/.exec(own)?.[1] ?? 0);
    // (And what the lines beside them say of the courses on those lists.)
    if (parts.length && Math.abs(parts.reduce((t, x) => t + (x.n ?? 1) * 0.5, 0) - units) < 1e-9) {
      const c = [...new Set(parts.flatMap((x) => x.c))];
      const lines = nested.flatMap((l) => itemsOf(l).items).map(({ li }) => ownText(li));
      const some = lines.flatMap((t) => {
        const m = /^(\d+\.\d+ [A-Z]{2,8} units?) must be chosen from: (.+), of which at least (\d+\.\d+ units? must be at the \d00-level)$/.exec(t);
        return m ? amongThem(m[3], [...new Set(codesIn(m[2]).items.flat())]) ?? [] : [];
      });
      return [...parts, ...some, ...lines.flatMap((t) => amongThem(t, c) ?? [])];
    }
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
          // "CO 353 Computational Discrete Optimization Note: If CO 255 is taken, this requirement may be replaced by:" over other
          // courses, or by "one of CO 450 to CO 471", last in a list to choose one from (Combinatorics and Optimization, the
          // Operations Research Specialization): that one, or any of those for who has CO 255.
          const instead = whenTaken(ownText(x));
          if (instead && (xs.length || instead.more)) {
            const c = xs.length && !instead.more.replace(/^one of$/i, '') ? [...codesOf(xs.flatMap(listNodes))] : [];
            const then = c.length ? [{ r: 'n', n: 1, c }] : lineNodes(instead.more);
            return [...(instead.own ? [lineNodes(instead.own)] : []), [{ g: 'all', wh: instead.wh, i: [{ t: instead.t, info: 1 }, ...then] }]];
          }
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
  // (Before 2021–22: "the remaining courses chosen, in consultation with the Jewish Studies advisor, from:".)
  const rest = new RegExp(`^(?:the )?remaining courses?(?: \\(to a total of ${NUMBER}\\))? (?:chosen |selected )?(?:chosen, in consultation with [^,]+, )?from(?: (?:the balance of |the )?(?:the )?(courses above) (?:and|or))?(?: the following)?(?: courses)?:?$`, 'i').exec(own);
  const upto = leadKind(own)?.upto;
  if (rest || upto) {
    const any = under.flatMap((k) => k.anySubj ?? []);
    out.splice(0, out.length, ...out.filter((x) => !x.anySubj || !under.includes(x)));
    out.push({ rest: 1, t: own.replace(/:$/, ''), c: [...codesOf(kids)], ...(rest?.[1] ? { of: num(rest[1]) } : {}), ...(upto || rest?.[2] ? { above: 1 } : {}), ...(any.length ? { subj: any } : {}) });
    return out;
  }
  const total = IN_FACULTY.exec(own) ?? IN_SUBJECT.exec(own);
  if (total) out.push({ tsub: { u: num(total[1]), name: total[2], at: own } });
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
      out.push(...countOf(kind, pool, own));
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
    if (kids.length > 2) FIELDS.set(sizeKey(c), kids.map((k) => [...codesOf([k])]));
    return out;
  }
  // "1.5 units from the following list:" over "(0.5 unit) one of HLTH 310, …", "(0.5 unit) fourth-year research methods course: …"
  // and "(0.5 unit) fourth-year seminar course", which add up to it: each of them, not any three of their courses.
  const sizes = nested.flatMap((l) => itemsOf(l).items).map((x) => Number(/^\((\d+(?:\.\d+)?) units?\)/.exec(ownText(x.li))?.[1]));
  if (kind.u && sizes.length > 1 && Math.abs(sizes.reduce((a, b) => a + b, 0) - kind.u) < 1e-9) return [...out, ...kids.flatMap((k) => (k.g === 'all' ? k.i : [k]))];
  // "3.0 units, including at least one capstone course, from:" over courses, and "Capstone courses …:" over theirs, a whole unit
  // each (Environment's specializations, 2021–24): so many units of them all, one of them a capstone.
  const capstone = /^(?:at least |a minimum of )?(\d+\.\d+) units?, including at least one capstone course(?:,? from)?:?$/i.exec(own);
  const caps = capstone ? nested.flatMap((l) => itemsOf(l).items).filter((x) => x.nested.length && /^capstone courses?\b/i.test(ownText(x.li))).flatMap((x) => [...codesOf(x.nested.flatMap(listNodes))]) : [];
  if (caps.length) {
    out.push({ t: own.replace(/:$/, ''), u: Number(capstone[1]), pl: 1, lo: { n: 1, c: caps } }, { r: 'list', c: [...codesOf(kids)] });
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
  const counted = kind.all && /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(own) && !/distributed|plan-level|includ(?:e|ing)|requirements|professional pilot/i.test(own) ? wordsRule(own) : null;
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
    out.push(...countOf(kind, [...new Set(kids.flatMap(choices))], own));
    return out;
  }
  // "four approved language courses (all in one language that is not the student's first language, or two in each of two languages …):"
  // over a language a line: two in one language, twice, as four in one are that too.
  const langs = kind.n === 4 && /\(all in one language\b.*, or two in each of two languages\b/.test(own) ? kids.map((k) => [...codesOf([k])]).filter((c) => c.length) : [];
  if (langs.length > 1) {
    const half = { t: 'Two courses in one language', nc: 2, pl: 1, one: 1, gr: langs, at: own.replace(/:$/, '') };
    out.push(half, { ...half, t: 'Two courses in one language, the same one or another' }, { r: 'list', c: [...new Set(langs.flat())] });
    return out;
  }
  // "one of the following sets of three courses:" over "ENBUS 310, ENBUS 408, ENBUS 410" and "AFM 485, ENBUS 202, ENBUS 407": all of a line.
  if (kind.n && new RegExp(`\\bsets of (?:${NUMBER} )?courses:?$`, 'i').test(own) && kids.length > 1 && kids.every((k) => k.c)) {
    out.push({ g: 'n', n: kind.n, i: kids.map((k) => (LISTY.has(k) || LINES.has(k) ? { r: 'all', c: k.c } : k)) });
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
      else out.push(...countOf(kind, c, own));
      return out;
    }
  }
  // (More asked for than there are lines: a line of two courses is two choices as well.)
  const loose = (k) => choices(k) ?? (k.r === 'all' ? k.c : null);
  if (kind.n && kids.length < kind.n && kids.every(loose)) {
    out.push(...countOf(kind, [...new Set(kids.flatMap(loose))], own));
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
    const t = `${own.replace(/[:.]$/, '')}${/\bfrom$/i.test(own.replace(/[:.]$/, '')) ? ' these' : ''}: ${under.flatMap((k) => (k.c ? [spell(k.c[0])] : k.t ? [k.t] : [])).join(', ')}`;
    // ("Two of" over AFM 291, CFM 401, … and "Any AFM course at the 300- or 400-level not listed above": the list's own courses first, which
    // leave those to "Two additional AFM courses … not listed above".)
    if (spans.length === 1 && /\bnot listed above\b/i.test(spans[0].t)) {
      const [subj, lo, hi] = spans[0].rg[0];
      out.push({ t, nc: kind.n, pl: 1, subj: [subj], min: lo / 100, ...(hi < 499 ? { max: Math.floor(hi / 100) } : {}), at: spans[0].t }, { r: 'list', c: [...codesOf(kids.filter((k) => k.c))] });
      return out;
    }
    out.push({ t, nc: kind.n, rg: [...kids.flatMap((k) => (k.c ? k.c.map(one) : k.rg))], ...(no.length ? { no } : {}) });
    return out;
  }
  if (kind.n && kids.every((k) => k.r === 'list')) {
    out.push(...countOf(kind, [...new Set(kids.flatMap((k) => k.c))], own));
    return out;
  }
  // Every item a course (or cross-listed course), or for "n of", lines of courses: a rule over them.
  if (kids.every((k) => single(k) || alts(k) || (kind.n && LISTY.has(k)))) {
    const c = [...new Set(kids.flatMap((k) => k.c))];
    if (lead.length) out.push(...lead.map((l) => (l.subj || l.rg || l.pl ? l : { ...l, pl: 1 })), { r: 'list', c });
    else if (kind.all && kids.every(single)) out.push({ r: 'all', c });
    else if (kind.all) out.push(...kids);
    else out.push(...countOf(kind, c, own));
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
    if (kind.n > 1 && each.every((k) => single(k) || alts(k))) out.push(...countOf(kind, [...new Set(each.flatMap((k) => k.c))], own));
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

/** What a list offers by subject beside the courses it names: "any FINE studio course, to a maximum of 1.0 unit" and "DAC courses"
 *  (Visual Culture), "any additional INDG courses" (the Indigenous Studies Minor). The count over the list draws on those too, as
 *  on the later calendars' "Choose any DAC course" (pathways.mjs's openList). lead: the count's words; text: the list's. */
const OFFERS = /\bany (?:additional |other )?([A-Z]{2,8}) (?:studio )?courses?\b(?:,? to a (?:maximum|limit) of (\d+(?:\.\d+)?) units?)?|(?<=[,;:] )([A-Z]{2,8}) courses(?=[,;.]|$)/g;
function offered(nodes, lead, text) {
  const offers = [...text.matchAll(OFFERS)].map((m) => ({ t: m[0], ls: 1, subj: [m[1] ?? m[3]], ...(m[2] ? { mx: Number(m[2]) } : {}) }));
  if (!offers.length || nodes.filter((n) => !n.info).length !== 1) return nodes;
  return nodes.flatMap((n) => {
    if (n.r !== 'n' || n.t || n.c.length < (n.n ?? 1) + 3) return [n];
    const { r: _r, n: many, c, ...rest } = n;
    const u = SIZED.get(sizeKey(c));
    return [{ t: lead, ...(u ? { u } : { nc: many ?? 1 }), pl: 1, ...rest }, { r: 'list', c }, ...offers];
  });
}

/** "Two of:" over "CS 480 Introduction to Machine Learning or CS 485 Statistical and Computational Foundations of Machine Learning",
 *  "AMATH 331/PMATH 331 … or PMATH 333 …", "STAT 231 Statistics (or equivalent, e.g., CHE 220, CIVE 224, …)"; "three of" over "one of
 *  PSYCH 207, PSYCH 261" (Cognitive Science), "Electives: choose three" over "One of CHEM 266, CHEM 262, NE 222" (Life Sciences): a
 *  line is one choice, whichever of its courses it is (cp: at most one of them counts toward the rule over the list). */
function oneEach(nodes, nested) {
  const choices = nested.flatMap((l) => itemsOf(l).items).filter((x) => !x.nested.length).map((x) => ownText(x.li)).filter((t) => /^one of\b|\bor\b|\breplaced by\b/i.test(t)).map(lineNodes).filter((k) => k.length === 1 && alts(k[0]) && k[0].c.length > 1).map((k) => k[0].c);
  if (!choices.length) return nodes;
  const over = (ns) => {
    for (const [i, n] of ns.entries()) {
      if (n.g) over(n.i);
      const c = n.r === 'n' ? n.c : !n.r && !n.g && n.pl && ns[i + 1]?.r === 'list' ? ns[i + 1].c : null;
      if (!c || (n.u ?? (n.n ?? n.nc) / 2) < 1) continue;
      const mine = choices.filter((x) => x.every((y) => c.includes(y)) && x.length < c.length);
      if (mine.length) n.cp = [...(n.cp ?? []), ...mine.map((cs) => ({ n: 1, cs }))];
    }
    return ns;
  };
  return over(nodes);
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
  // "All of the following courses are required for students enrolled in a BASc degree." and the same for "a BCS degree" (the
  // Software Engineering Option, 2019–20): one set or the other.
  if (items.length > 1 && items.every(({ li, nested }) => nested.length && /^All of the following courses are required for students enrolled in an? [A-Za-z]+ degree\.$/.test(ownText(li)))) {
    return [...out, { g: 'n', n: 1, i: items.map(({ li, nested }) => ({ g: 'all', i: [{ t: ownText(li).replace(/\.$/, ''), info: 1 }, ...merge(nested.flatMap(listNodes))] })) }];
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
    // "Co-operative program requirements (when applicable) which include: …four work terms … four Professional
    // Development courses" (Science): a co-op student's work terms and PD courses, not courses of the plan.
    // ("(where applicable) include:", Biology)
    if (/^co-op(?:erative)? program requirements (?:\((?:when|where|if) applicable\) )?(?:(?:that|which) )?include:?$/i.test(own)) continue;
    if (!nested.length) {
      out.push(...offered(named(lineNodes(own), own), own.replace(/:.*$/, ''), own));
      continue;
    }
    // "It is recommended that students pursuing the Teaching Preparation Specialization also complete:" over its courses.
    if (isAdvice(own)) continue;
    // "Year One Science sequences are chosen from:", "… with associated labs include:" (General and Honours Science):
    // what a condition above means by the word, not more courses.
    // ("… labs associated with the two chosen Year One Science lecture units (any two sets from the following four
    // subject sets):")
    if (/\bsequences (?:are chosen from|with associated labs include):?$|\bsubject sets\)(?:, plus associated lab courses)?:$/i.test(own)) {
      const rule = /\bsequences /i.test(own) ? sequenceRule(nested) : null;
      if (rule) {
        out.push(rule);
        continue;
      }
      const c = [...codesOf(nested.flatMap(listNodes))];
      if (c.length) out.push({ r: 'list', c });
      continue;
    }
    // (Whichever way the item is read, its rule knows the lists its lead names.)
    const under = nested.flatMap((l) => itemsOf(l).items).map((x) => ownText(x.li)).join('; ');
    out.push(...offered(named(orAny(oneEach(itemNodes(own, nested), nested), own), own), own.replace(/:$/, ''), under));
  }
  // "0.5 unit … from: pure sciences plus ENVS, ERS": the subjects of the line it names, too.
  for (const w of out) {
    const named = w.t && /from:?\s*([a-z ]+?) plus /i.exec(w.t)?.[1];
    // ("0.5 unit from the pure sciences (subjects from BIOL, …)" and "0.5 unit from the pure and applied sciences (subjects from pure
    // sciences plus AHS, …)", to 2020–21)
    const ref = named && out.find((x) => x !== w && x.subj && new RegExp(`\\b${named.trim()} (?:from|\\(subjects from)\\b`, 'i').test(x.t ?? ''));
    if (ref) w.subj = [...new Set([...ref.subj, ...(w.subj ?? [])])];
  }
  return out;
}

/**
 * A line that says what doesn't count → {c: codes, s: subjects, of}, or null. of: 'plan' ("MATH 103 and SCI 237 do not count
 * towards this plan."), 'elective' ("EARTH and SCI courses may not be counted as program electives."), 'math' ("CS 100 and COMM and
 * MTHEL courses do not count towards the Mathematics unit."), 'science' ("SCI courses do not count towards the 300- or 400-level
 * Science units."), 'level' ("PHYS 437A and PHYS 437B may not count toward the 1.5 PHYS lecture units at the 400-level."; u, min).
 */
export function outOf(text) {
  const t = norm(text);
  const names = (x) => ({ c: [...new Set(codesIn(x).items.flat())], s: [...new Set(x.replace(/\b[A-Z]{2,8} ?\d{3}[A-Z]{0,2}\b/g, ' ').match(/\b[A-Z]{2,8}\b/g) ?? [])] });
  const after = /^The following (?:[A-Z][a-z]+ )?courses may not be counted (?:towards? an? (?:[A-Z][a-z]+ )+(Minor)|as (program electives)): ([A-Z0-9 ,]+(?:and [A-Z]{2,8} ?\d{3}[A-Z]?)?)\.?$/.exec(t);
  if (after) return { ...names(after[3]), of: after[1] ? 'plan' : 'elective' };
  // "ECON 201 does not fulfil Economics course requirements for any Economics major plan.", "The following English courses do not
  // fulfil English course requirements for any English plan, including the Minor: ENGL 119, ENGL 129R/EMLS 129R, …"
  const fulfil = /^(?:The following [A-Z][a-z]+ courses|([A-Z0-9 ,]+(?:and [A-Z0-9 ]+)?)) do(?:es)? not fulfil [A-Z][a-z]+ course requirements for [^:]+?(?:: ([A-Z0-9 ,/]+(?:and [A-Z0-9 /]+)?))?\.?$/.exec(t);
  if (fulfil?.[1] || fulfil?.[2]) return { c: names(fulfil[1] ?? fulfil[2]).c, s: [], of: 'plan' };
  // "**PHYS 121 course is a requirement for the Honours Applied Mathematics plan and cannot be used to satisfy this requirement."
  const theirs = /^\**([A-Z]{2,8} ?\d{3}[A-Z]?)(?: course)? is a requirement for .+ and cannot be used (?:to satisfy this requirement|towards? this (?:Specialization|Minor|Option))\.?$/.exec(t);
  if (theirs) return { c: names(theirs[1]).c, s: [], of: 'plan' };
  // "Students may not take the following courses for credit: CHEM 266, CHEM 266L, CHEM 267, CHEM 267L." (Chemistry's own majors)
  const credit = /^Students (?:whose major is [A-Z][a-z]+ )?may not take the following courses for credit: ([A-Z0-9 ,]+)\.?$/.exec(t);
  if (credit) return { c: names(credit[1]).c, s: [], of: 'plan' };
  // "Environment and Business students may not take ERS 370 for credit towards the Environment and Business plan."
  // (After the note's own heading, which ends in no period: "ERS 370 Course Restriction", "Minimum Required Units".)
  const own = /\b([A-Z][A-Za-z, ]+) students may not take ([A-Z]{2,8} ?\d{3}[A-Z]?) for credit towards? the \1 (?:degree|plan)\.?$/.exec(t);
  if (own) return { c: names(own[2]).c, s: [], of: 'plan' };
  // (Names and nothing else before the words, looked at once.)
  const m = /^(.{3,120}?)(?: courses?)?(?: normally)? (?:do(?:es)? not count|will not count|may not (?:be )?count(?:ed)?)\b ?(.*?)\.?$/.exec(t);
  if (!m || m[1].replace(/\b[A-Z]{2,8}(?: ?\d{3}[A-Z]{0,2})?\b|\b(?:and|or|courses?)\b|[,\s]/g, '')) return null;
  const x = names(m[1]);
  const to = m[2];
  const level = /^towards? the (\d+(?:\.\d+)?) [A-Z]{2,8} lecture units? at the (\d)00-level$/.exec(to);
  if (level && x.c.length) return { ...x, of: 'level', u: Number(level[1]), min: Number(level[2]) };
  if (/^as program electives$/.test(to)) return { ...x, of: 'elective' };
  if (/^towards? the Mathematics units?$/.test(to)) return { ...x, of: 'math' };
  if (/^towards? the 300- or 400-level Science units$/.test(to)) return { ...x, of: 'science' };
  if (x.c.length && !x.s.length && /^(?:|towards? (?:the degree|this (?:[A-Z][a-z]+ )?(?:plan|program|degree)|the (?:[A-Z][a-z]+ )+Minor))$/.test(to)) return { ...x, of: 'plan' };
  return null;
}
/** What a page's lines say doesn't count, with the plan of the page each is under (pageSections' sub). */
function exclusions(content, title) {
  const out = [];
  const stack = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      const hm = /^h([1-6])$/.exec(c.tag ?? '');
      if (hm) {
        while (stack.length && stack.at(-1).lv >= Number(hm[1])) stack.pop();
        stack.push({ lv: Number(hm[1]), h: norm(textOf(c)) });
        continue;
      }
      // (A sentence among others: "A maximum of two of the following courses may be used … The following English courses do not fulfil
      // English course requirements for any English plan, including the Minor: ENGL 119, … These courses are …")
      const t = c.tag === 'li' ? ownText(c) : c.tag === 'p' ? norm(textOf(c)) : '';
      const whole = outOf(t);
      for (const x of whole ? [whole] : t.split(/(?<=\.)\s+(?=[A-Z])/).map(outOf)) if (x) out.push({ ...x, sub: stack.map((y) => y.h).reverse().find((h) => SUB_HEAD.test(h) && h !== title) ?? null });
      if (c.tag) walk(c);
    }
  };
  walk(content);
  return out;
}
/** "At least 1.5 PHYS lecture units must be 300-level or higher.", "A minimum of 2.5 elective units must be 400-level, of which 1.0 unit
 *  must be a BIOL unit." as the later calendars put it. */
const laterWords = (t) =>
  t
    .replace(/\bmust be ([1-4]00-(?: or [1-4]00-)?level)(?: courses)?\b/, 'must be at the $1')
    .replace(/(\d00-level(?: or (?:higher|above))?), (?:of which|including) .*$/, '$1');
/** The most of something that a page's lines say counts toward its plan, or as one of its electives, and its units at a level → [{t,
 *  caps, electives, level, sub, only}]
 *  (sub: the plan of the page it's under; only: "towards Diploma I", the one of a page's diplomas it's about). Not a line under
 *  another of a plan's rules ("5.25 Science elective units that include:"), which is about that one. */
function limitsOn(content, title) {
  const out = [];
  const stack = [];
  const walk = (n, under = null) => {
    for (const c of n.children ?? []) {
      const hm = /^h([1-6])$/.exec(c.tag ?? '');
      if (hm) {
        while (stack.length && stack.at(-1).lv >= Number(hm[1])) stack.pop();
        stack.push({ lv: Number(hm[1]), h: norm(textOf(c)) });
        continue;
      }
      const own = c.tag === 'li' ? ownText(c) : c.tag === 'p' ? norm(textOf(c)) : '';
      if (own && (!under || /^(?:Minimum Required Units|Notes?|Additional (?:[A-Za-z]+ )?conditions?):?$/i.test(under))) {
        for (const t of own.split(/(?<=\.)\s+(?=[A-Z])/)) {
          const only = / towards Diploma (I{1,3})\.?$/.exec(t);
          const caps = capsOf(only ? t.replace(only[0], ' towards the Diploma.') : t);
          const electives = caps ? null : electiveCaps(t);
          if (!caps && !electives && /\bmust be (?:at the )?[1-4]00-/.test(t)) out.push({ t, level: 1, sub: stack.map((y) => y.h).reverse().find((h) => SUB_HEAD.test(h) && h !== title) ?? null });
          if (caps || electives) out.push({ t, caps: caps ?? electives, ...(electives ? { electives: 1 } : {}), ...(only ? { only: only[1] } : {}), sub: stack.map((y) => y.h).reverse().find((h) => SUB_HEAD.test(h) && h !== title) ?? null });
        }
      }
      if (c.tag) walk(c, c.tag === 'li' ? own || under : under);
    }
  };
  walk(content);
  return out;
}
/** A year that's its plan's specializations and nothing else, by the headings: "Year Four" over "Practice Specialization" and "Research
 *  Specialization" → "Year Four: Practice Specialization or Research Specialization", or null. */
function yearOfSpecializations(content) {
  const heads = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      const lv = Number(/^h([1-6])$/.exec(c.tag ?? '')?.[1]);
      const t = lv ? norm(textOf(c)) : '';
      if (lv) heads.push({ lv, t, more: false });
      else if (c.tag && /^(?:p|ul|ol|table|blockquote)$/.test(c.tag) && heads.length && norm(textOf(c))) heads.at(-1).more = true;
      if (c.tag && !lv) walk(c);
    }
  };
  walk(content);
  const at = heads.findIndex((x) => /^Year (?:Three|Four)$/.test(x.t) && !x.more);
  if (at < 0) return null;
  const under = [];
  for (const x of heads.slice(at + 1)) {
    if (x.lv <= heads[at].lv) break;
    if (x.lv === heads[at + 1].lv) under.push(x.t); // (not "Community Service Experience Requirement", under one of them)
  }
  return under.length > 1 && under.every((t) => /\bSpecialization$/.test(t)) ? `${heads[at].t}: ${under.join(' or ')}` : null;
}
const everySection = (secs) => secs.flatMap((s) => [s, ...everySection(s.l ?? [])]);
const LEVEL_ASK = new RegExp(`\\b(?:of which (?:at least )?${NUMBER}|with at least ${NUMBER}(?: of the courses)?) (?:must be |being )?(?:at the|(greater than the)) (\\d)00-level(?: or above)?`, 'i');
/**
 * What a page's lines ask of some of a rule's courses, or of a few rules together, and no one rule says → [{t, sub, fl: floors (the
 * engine's), ds, dm, of: the courses it's about (named on the line or under it), lead: its own line's or the one's over it, n: a
 * count it names the rule by, all: of every list}]:
 *   "five additional courses, of which two must be at the 300-level or above:" over "one of …" and "four courses from …"
 *   "eight additional courses at the 200-level or above, three of which must be in SDS, …"
 *   "Three additional courses, one of which must be from Math and one from Engineering, from", "Note: At least one of the “Three
 *   additional courses” must be from Math and at least one from Engineering."
 *   "of the 16 courses from the lists above, at least four must be in each of DAC, SPCOM, and THPERF"
 *   "… students must take courses offered by at least three different disciplines", under "eight from the list of … approved courses:"
 *   "Two of the following foundational courses, with different subject codes (AMATH, CO, CS, PMATH, or STAT)"
 *   "a minimum of 1.5 units chosen from CHEM 310, …, with a minimum of 0.5 unit chosen from CHEM 310 and CHEM 313"
 *   "1.0 program elective unit at any level, at least 0.5 unit from Chemistry"
 *   "The courses counted towards the 3.0 CHEM lecture units requirement must span a minimum of three theme areas."
 *   "If one of these courses is taken, then only three of the linkage courses listed above (one from each list) is required." (also)
 */
function asksOn(content, title) {
  const out = [];
  const stack = [];
  const MATHS = { n: 1, subj: MATH };
  const ENGS = { n: 1, subj: FACULTY_SUBJECTS.engineering };
  const walk = (n, over = null) => {
    for (const c of n.children ?? []) {
      const hm = /^h([1-6])$/.exec(c.tag ?? '');
      if (hm) {
        while (stack.length && stack.at(-1).lv >= Number(hm[1])) stack.pop();
        stack.push({ lv: Number(hm[1]), h: norm(textOf(c)) });
        continue;
      }
      const t = c.tag === 'li' ? ownText(c) : c.tag === 'p' ? norm(textOf(c)) : '';
      if (t) {
        const sub = stack.map((y) => y.h).reverse().find((h) => SUB_HEAD.test(h) && h !== title) ?? null;
        const of = [...new Set(codesIn(norm(textOf(c))).items.flat())];
        const put = (x) => out.push({ t, sub, of, lead: t, ...x });
        let m;
        const many = new RegExp(`^(?:Select |Choose )?${NUMBER} (?:additional )?courses\\b`, 'i').exec(t)?.[1];
        if ((m = LEVEL_ASK.exec(t))) put({ level: 1, fl: [{ n: num(m[1] ?? m[2]), min: Number(m[4]) + (m[3] ? 1 : 0) }], ...(!of.length && many ? { n: num(many) } : {}) });
        for (const x of t.matchAll(new RegExp(`\\b${NUMBER} of which must be in ([A-Z]{2,8})\\b`, 'gi'))) put({ fl: [{ n: num(x[1]), subj: [x[2]] }] });
        if (/\bMath(?:ematics)?,? and (?:at least )?one (?:course )?from Engineering\b/.test(t) && (m = new RegExp(`^${NUMBER} additional courses, (?:at least )?one of which must be from Math`, 'i').exec(t))) put({ fl: [MATHS, ENGS] });
        else if ((m = new RegExp(`\\bAt least one of the [“"]?${NUMBER} additional courses[”"]? must be from Math(?:ematics)? and at least one from Engineering\\b`, 'i').exec(t))) put({ fl: [MATHS, ENGS], n: num(m[1]), of: [] });
        else if (/^The selected courses for the Option should include at least one course from Mathematics and at least one course from Engineering\b/.test(t)) put({ fl: [MATHS, ENGS], all: 1 });
        if ((m = new RegExp(`^of the \\d+ courses from the lists above, at least ${NUMBER} must be in each of ([A-Z]{2,8}(?:,? (?:and )?[A-Z]{2,8})+)\\.?$`, 'i').exec(t))) put({ fl: m[2].match(/\b[A-Z]{2,8}\b/g).map((s) => ({ n: num(m[1]), subj: [s] })), all: 1 });
        if ((m = new RegExp(`\\bstudents must take courses offered by at least ${NUMBER} different disciplines\\b`, 'i').exec(t)) && over) put({ ds: num(m[1]), lead: over });
        if ((m = new RegExp(`^${NUMBER} of the following foundational courses, with different subject codes\\b`, 'i').exec(t))) put({ ds: num(m[1]) });
        if ((m = /\bwith a minimum of (\d+\.\d+) units? chosen from ([A-Z]{2,8} ?\d{3}[A-Z]?(?:,? (?:and |or )?[A-Z]{2,8} ?\d{3}[A-Z]?)+)\.?$/.exec(t))) put({ fl: [{ u: Number(m[1]), cs: [...new Set(codesIn(m[2]).items.flat())] }] });
        if ((m = /\bat least (\d+\.\d+) units? from Chemistry$/.exec(t))) put({ fl: [{ u: Number(m[1]), subj: ['CHEM'] }] });
        if ((m = new RegExp(`^The courses counted towards the (\\d+\\.\\d+) ([A-Z]{2,8}) lecture units requirement must span a minimum of ${NUMBER} theme areas\\b`).exec(t))) put({ dm: num(m[3]), units: Number(m[1]), subj: m[2], t: m[0] });
        if ((m = new RegExp(`(?:^|\\. )(If one of these courses is taken, then only ${NUMBER} of the (\\w+) courses listed above \\(one from each list\\) is required)\\b`).exec(t)) && of.length) put({ t: m[1], also: 1, kind: m[3] });
        // (Said of the plan's rules, wherever it's written: "100-level BIOL courses, excluding BIOL 101, count as 200-level courses …".)
        const but = /, excluding ([A-Z]{2,8} \d{3}),/.exec(t);
        const up = levelUp(but ? t.replace(but[0], '') : t);
        if (up) put({ up, ...(but ? { no: [but[1].replace(' ', '')] } : {}) });
        if ((m = /\b([A-Z]{2,8} \d{3}) counts as an ([A-Z]{2,8}) course for the purpose of the [“"]at least two different subject codes\b/.exec(t))) put({ as: { [m[1].replace(' ', '')]: m[2] } });
      }
      if (c.tag) walk(c, c.tag === 'li' ? t || over : over);
    }
  };
  walk(content);
  return out;
}
/** "Two additional AFM courses (1.0 unit) at the 300- or 400-level not listed above.": not the courses of its subjects that the rules
 *  before it name (AFM 322, AFM 424, AFM 425). */
function notListed(req) {
  const rules = (ns) => ns.flatMap((n) => (n.g ? rules(n.i) : [n]));
  const sec = (x) => [...rules(x.r), ...(x.l ?? []).flatMap(sec)];
  const above = new Set();
  for (const n of req.flatMap(sec)) {
    const takes = (c) => {
      const [, subj, no] = /^([A-Z]+)(\d{3})/.exec(c) ?? [];
      return n.rg ? n.rg.some(([s, lo, hi]) => s === subj && hi > lo && Number(no) >= lo && Number(no) <= hi) : Boolean(n.subj?.includes(subj)) && Number(no) >= (n.min ?? 0) * 100;
    };
    const no = !n.r && !n.info && /\bnot listed above\b/i.test(n.t ?? '') ? [...above].filter(takes) : [];
    if (no.length) n.no = [...new Set([...(n.no ?? []), ...no])];
    if (n.r === 'all' || n.r === 'n') for (const c of n.c) above.add(c);
  }
}
/** Those on the plan's rules: on the one rule a line is about, or as a condition over the courses of the few it's about (ov). */
function askOf(req, lines) {
  const asks = lines.filter((x) => !x.up && !x.as);
  const rules = (ns) => ns.flatMap((n) => (n.g ? rules(n.i) : [n]));
  const sec = (x) => [...rules(x.r), ...(x.l ?? []).flatMap(sec)];
  const all = req.flatMap(sec);
  const counts = (n) => !n.info && !n.ov && (n.r === 'n' || (!n.r && Boolean(n.u || n.nc)));
  const squash = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  // (A rule in words, and the list after it.)
  const courses = (n) => (n.r === 'n' ? n.c : n.pl ? all.slice(all.indexOf(n) + 1).find((x) => x.r === 'list')?.c ?? [] : []);
  // (The one rule that's all of the line's courses, or else the few that are parts of them.)
  const within = (list, from) => (list.some((n) => new Set(courses(n)).size === from.size) ? list.filter((n) => new Set(courses(n)).size === from.size).slice(0, 1) : list);
  const notes = new Set(); // (lists with the words of their conditions)
  for (const x of asks) {
    // ("If one of these courses is taken, then only three of the linkage courses listed above (one from each list) is required.": one of
    // them in the place of one of those.)
    if (x.also) {
      const at = req.find((s) => s.r.some((n) => counts(n) && n.cs && new RegExp(`^${NUMBER} courses from the lists of ${x.kind} courses\\b`, 'i').test(n.t ?? '')));
      const it = at?.r.find((n) => counts(n) && n.cs);
      if (!it) continue;
      const more = x.of.filter((c) => !it.cs.includes(c));
      Object.assign(it, { cs: [...it.cs, ...more], cp: [{ n: 1, cs: more }] });
      at.r.push({ t: `${x.t}: ${more.map((c) => c.replace(/(\d)/, ' $1')).join(', ')}`, info: 1, at: x.lead });
      continue;
    }
    const lead = squash(x.lead);
    const own = all.filter((n) => counts(n) && !n.r && (squash(n.t) === lead || squash(n.at) === lead || (squash(n.t).length > 12 && lead.startsWith(squash(n.t)))));
    const from = new Set(x.of);
    const about = x.subj
      ? all.filter((n) => counts(n) && n.u === x.units && n.subj?.length === 1 && n.subj[0] === x.subj && n.lec)
      : x.all
        ? all.filter((n) => counts(n) && courses(n).length > 1)
        : x.n
          ? all.filter((n) => n.r === 'n' && n.n === x.n).slice(-1)
          : own.length
            ? own
            : within(all.filter((n) => counts(n) && courses(n).length > 1 && courses(n).every((c) => from.has(c))), from);
    // (PACS: "eight from the list of Peace and Conflict Studies approved courses:", a list of so many.)
    const lists = about.length || !x.ds ? about : all.filter((n) => n.r === 'n' && n.c.length > 20 && new RegExp(`^${NUMBER} from the list of\\b`, 'i').test(x.lead) && n.n === num(/^\w+/.exec(x.lead)[0]));
    if (!lists.length) continue;
    const one = lists.length === 1 ? lists[0] : null;
    if (one && (x.ds || x.dm)) Object.assign(one, x.ds ? { ds: x.ds } : { dm: x.dm });
    else if (one && x.fl && !(x.level && one.al)) one.fl = [...(one.fl ?? []), ...x.fl];
    else if (!one && x.level) {
      // ("five additional courses, of which two must be at the 300-level or above:" over "one of …" and "four courses from …": a group.)
      const at = req.find((s) => lists.every((n) => s.r.includes(n)));
      const from = at ? Math.min(...lists.map((n) => at.r.indexOf(n))) : -1;
      let to = at ? Math.max(...lists.map((n) => at.r.indexOf(n))) + 1 : -1;
      while (at?.r[to]?.r === 'list') to++;
      if (at && at.r.slice(from, to).every((n) => lists.includes(n) || n.info || n.r === 'list')) at.r.splice(from, to - from, { g: 'all', i: [{ t: x.t.replace(/:$/, ''), info: 1 }, ...at.r.slice(from, to)], fl: x.fl });
      continue;
    } else if (!one && x.fl) {
      const cs = [...new Set([...lists.flatMap(courses), ...(x.all ? all.filter((n) => n.r === 'all').flatMap((n) => n.c) : [])])];
      const subj = [...new Set(lists.flatMap((n) => (n.r ? [] : n.subj ?? [])))];
      const at = req.find((s) => sec(s).includes(lists.at(-1)));
      // (Each in its own words, where a line asks for several: "at least four must be in each of DAC, SPCOM, and THPERF".)
      const whose = (f) => (f.subj === FACULTY_SUBJECTS.engineering ? 'from Engineering' : f.subj === MATH ? 'from Mathematics' : `in ${f.subj?.join(', ')}`);
      const say = (f) => (x.fl.length > 1 && f.subj ? { t: `At least ${f.u ? `${f.u.toFixed(1)} units` : `${f.n} course${f.n === 1 ? '' : 's'}`} ${whose(f)}`, at: x.t } : { t: x.t.replace(/:$/, '') });
      for (const f of x.fl) at.r.push({ ...say(f), ...(f.u ? { u: f.u } : { nc: f.n }), subj: subj.filter((s) => !f.subj || f.subj.includes(s)), cs: cs.filter((c) => (!f.subj || f.subj.includes(/^[A-Z]+/.exec(c)[0])) && (!f.cs || f.cs.includes(c)) && (!f.min || Number(/\d/.exec(c)[0]) >= f.min)), ...(f.min ? { min: f.min } : {}), ov: 1 });
      continue;
    } else continue;
    // (The words of a list's condition, beside the list: "3 of these" says none of it. The two in the list's place, as the rules
    // after it keep theirs: a tick is kept by its rule's place in the plan.)
    const note = { t: x.t.replace(/:$/, ''), info: 1 };
    const noted = req.flatMap((s) => s.r).find((n) => notes.has(n) && n.i.at(-1) === one);
    const at = req.find((s) => s.r.includes(noted ?? one));
    if (!one.r || !at || [...at.r, ...(noted?.i ?? [])].some((n) => squash(n.t) === squash(x.t))) continue;
    if (noted) noted.i.splice(-1, 0, note);
    else notes.add((at.r[at.r.indexOf(one)] = { g: 'all', i: [note, one] }));
  }
}
/**
 * Electives that a page has places for in its terms and counts after them (Architectural Studies): the counts are what it asks for, and
 * the places are notes.
 *   2022–23: "Two electives from: ARCH 510, …", "ARCH 428 … (Rome) or ARCH elective" and "Three electives from: 400-level ARCH courses, …"
 *   in its terms; "A minimum of three and up to four architecture electives must be taken over the course of the BAS program.", "A minimum
 *   of two electives will be taken from the 500-level series …", "A minimum of one and up to two electives from any discipline must be
 *   completed to satisfy the open elective requirement."
 *   2023–24: "Two Technical Architecture Electives" in a term; "Four Architecture Electives where a minimum of two are Technical
 *   Architecture Electives" and "One Open Elective", over each group's courses.
 */
function countedElectives(req, content) {
  const items = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      if (c.tag === 'li' || c.tag === 'p') items.push(c.tag === 'li' ? ownText(c) : norm(textOf(c)));
      if (c.tag) walk(c);
    }
  };
  walk(content);
  const said = items.flatMap((t) => t.split(/(?<=\.)\s+(?=[A-Z])/));
  const find = (re) => said.map((t) => re.exec(t)).find(Boolean);
  const words = (n) => !n.g && !n.r && !n.info && Boolean(n.nc);
  const note = (n) => {
    for (const k of Object.keys(n)) if (k !== 't') delete n[k];
    n.info = 1;
  };
  const terms = req.filter((x) => /^\d[AB]\b/.test(x.h ?? ''));
  const any = find(new RegExp(`^A minimum of ${NUMBER}(?: and up to ${NUMBER})? electives?(?: \\([^)]*\\))? from any discipline\\b.* to satisfy the open elective requirement\\.$`));
  const some = find(new RegExp(`^A minimum of ${NUMBER} and up to ${NUMBER} [a-z]+ electives must be taken\\b.*$`));
  const place = terms.flatMap((x) => x.r).find((n) => words(n) && n.subj?.length === 1 && n.min && new RegExp(`^${NUMBER} electives? from: \\d00-level [A-Z]{2,8} courses\\b`, 'i').test(n.t ?? ''));
  if (any && some && place) {
    const { subj, min } = place;
    const from = [...new Set([...(place.cs ?? []), ...terms.flatMap((x) => x.r).filter((n) => n.r === 'n').flatMap((n) => n.c)])].filter((c) => c.startsWith(subj[0]) && Number(/\d/.exec(c)[0]) >= min);
    const series = find(new RegExp(`^A minimum of ${NUMBER} electives will be taken from the (\\d)00-level series\\b`));
    for (const x of terms) {
      x.r = x.r.flatMap((n) => {
        const line = n.r === 'n' ? items.find((t) => new RegExp(`^${NUMBER} electives? from: `, 'i').test(t) && num(/^\w+/.exec(t)[0]) === (n.n ?? 1) && codesIn(t).items.flat().join() === n.c.join()) : null;
        if (line) return [{ t: line, info: 1 }];
        if (n === place) return note(n), [n];
        if (n.r !== 'all') return [n];
        const or = items.filter((t) => new RegExp(`\\bor ${subj[0]} elective\\b`).test(t)).map((t) => [codesIn(t).items.flat()[0], t]).filter(([c]) => n.c.includes(c));
        if (!or.length) return [n];
        n.c = n.c.filter((c) => !or.some(([x2]) => x2 === c));
        return [...(n.c.length ? [n] : []), ...or.map(([, t]) => ({ t, info: 1 }))];
      });
    }
    req.push({
      h: 'Electives',
      r: [
        { t: some[0].replace(/\.$/, ''), nc: num(some[1]), subj: [...subj], min, ...(series ? { lo: { n: num(series[1]), c: from.filter((c) => /\d/.exec(c)[0] === series[2]) } } : {}) },
        ...(series ? [{ t: said.find((t) => t.startsWith(series[0])).replace(/\.$/, ''), info: 1 }] : []),
        { t: any[0].replace(/\.$/, ''), nc: num(any[1]), any: 1 },
      ],
      l: [],
    });
  }
  const every = (xs) => xs.flatMap((x) => [x, ...every(x.l ?? [])]);
  const listed = (x) => [...new Set(every([x]).flatMap((y) => y.r ?? []).filter((n) => n.r === 'list').flatMap((n) => n.c))];
  for (const n of every(req).flatMap((x) => x.r ?? []).filter((n) => words(n) && !n.subj && !n.pl && !n.any)) {
    const m = new RegExp(`^${NUMBER} ([A-Z][A-Za-z ]*?) Electives?(?: where a minimum of ${NUMBER} are ([A-Z][A-Za-z ]+?) Electives)?$`, 'i').exec(n.t ?? '');
    if (!m) continue;
    if (m[2] === 'Open' && any) n.any = 1;
    const home = every(req).find((x) => x.h === `${m[2]} Electives` && (x.l ?? []).length);
    if (!home) continue;
    const part = m[4] && every(home.l).find((x) => (x.h ?? '').endsWith(`${m[4]} Electives`));
    Object.assign(n, { subj: [], cs: listed(home), ...(part ? { lo: { n: num(m[3]), c: listed(part) } } : {}) });
    if (part) for (const x of terms) for (const y of x.r) if (words(y) && !y.subj && new RegExp(`^${NUMBER} ${m[4]} Electives?$`, 'i').test(y.t ?? '')) note(y);
  }
}
/** Those put on a plan's rules: a line it shows already, or one of its own (cp); its electives' on the rule that's for them (ecp:
 *  for a plan whose electives are what its total leaves). → {ecp} */
function keepTo(req, limits) {
  const plan = {};
  const rules = (ns) => ns.flatMap((n) => (n.g ? [n, ...rules(n.i)] : [n]));
  const sec = (x) => [...rules(x.r), ...(x.l ?? []).flatMap(sec)];
  const same = (a, b) => String(a ?? '').replace(/[.;:]$/, '') === b.replace(/[.;:]$/, '');
  for (const { t, caps, electives } of limits) {
    const all = req.flatMap(sec);
    if (electives) {
      plan.ecp = caps;
      for (const n of all) if (n.any && !n.ov && !n.info && !n.min) n.cp = [...(n.cp ?? []), ...caps];
    }
    const line = all.find((n) => n.info && same(n.t, t)) ?? null;
    if (line && !electives) line.cp = caps;
    else if (!line) req.at(-1).r.push({ t, info: 1, ...(electives ? {} : { cp: caps }) });
  }
  return plan;
}
/** Those left out of a plan's rules: of the whole plan, a list that can't be used towards it, as the later calendars have. */
function leaveOut(req, { c, s, of, u, min }) {
  if (of === 'plan') {
    const at = req.at(-1);
    const same = at.r.find((n) => n.r === 'not');
    if (same) same.c = [...new Set([...same.c, ...c])];
    else at.r.push({ r: 'not', c });
    return;
  }
  const rules = (ns) => ns.flatMap((n) => (n.g ? rules(n.i) : n.r || n.info ? [] : [n]));
  const sec = (x) => [...rules(x.r), ...(x.l ?? []).flatMap(sec)];
  for (const n of req.flatMap(sec)) {
    if (of === 'science' && n.min >= 3 && n.subj?.length > 1 && n.subj.includes('SCI')) n.subj = n.subj.filter((y) => !s.includes(y));
    if (of === 'level' && n.al?.u === u && n.al.min === min) n.al = { ...n.al, no: c };
    else if (of === 'level' && n.u === u && n.min === min) n.no = [...new Set([...(n.no ?? []), ...c])];
    if ((of === 'elective' && /\bprogram electives?\b/i.test(n.t ?? '')) || (of === 'math' && n.subj?.includes('MATH') && n.subj.includes('ACTSC'))) {
      if (c.length) n.no = [...new Set([...(n.no ?? []), ...c])];
      const out = s.filter((y) => !n.subj || n.subj.includes(y));
      if (out.length && n.subj) n.subj = n.subj.filter((y) => !out.includes(y));
      else if (out.length) n.nos = [...new Set([...(n.nos ?? []), ...out])];
    }
  }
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
const CHOOSE = /^(?!.*\bcurriculum(?: \(listed by terms\))?$).*electives?\b|^lists?\b|^list [a-z0-9]{1,3}\b|course lists?$/i;
// Work-term reports and co-op courses are taken on work terms, not in a term's courses.
const WORK = /^(WKRPT|COOP|TPM)\d/; // (TPM 000, a non-credit row of Software Engineering's 2019–20 table.)
// A paragraph that is a line of requirements: "FR 151, FR 152, FR 192A, FR 192B (see Note 1)."
const REQ_P = /^[A-Z]{2,8} ?\d{3}[A-Z]{0,2}\b/;
// "Three additional CS courses chosen from CS 340-CS 398, CS 440-CS 489."
// (Also "Plus one additional course from List B, C, or D above".)
// (And "Three additional 300- or 400-level AMATH courses.")
// ("At least three additional math courses.", "One additional 300-level or 400-level math course.", "Seven additional 200-, 300-,
// or 400-level math courses.", "Two additional non-math courses (1.0 unit).", "Two additional AFM, COMM, ECON, MSCI, or math …")
const REQ_COUNT = new RegExp(`^(?:plus )?(?:at least (?=\\w+ additional ))?${NUMBER} (?:\\(\\d+\\.\\d+ units?\\) )?(?:additional |other )?(?:(?:\\d00-(?:level)?(?:,? or |, )?)+(?:level )?)?(?:(?:[A-Z]{2,8}(?:, (?:or )?| or | ))+)?(?:math |non-math )?(?:elective )?(?:courses?|units?|of)\\b(?! satisfying the same restrictions)`, 'i');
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
  // A section whose courses a sentence names, and what's under it: its tables and lists only place them.
  const placed = (cur) => raw.some((y) => y.only && y.heads.every((h, i) => cur.heads[i] === h));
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
          .replace(/^Table [A-Z0-9]{1,2}\s*[–—-]\s*/i, '')
          // ("The Mechanical Engineering Welding and Joining Specialization")
          .replace(/^The [A-Z][a-z]+ Engineering (?=.+ Specialization$)/, '');
        if (!h) continue;
        const lv = Number(hm[1]);
        while (stack.length && stack.at(-1).lv >= lv) stack.pop();
        // "Legend for the Tables Below", under "Notes" (Computer and Electrical Engineering, 2021–22): the tables
        // after it are the curriculum, not notes.
        if (/^legend for the (?:next )?tables\b/i.test(h)) while (stack.length && /^notes?$/i.test(stack.at(-1).h)) stack.pop();
        stack.push({ lv, h });
        raw.push({ h, heads: stack.map((x) => x.h), nodes: [], text: [] });
      } else if (c.tag === 'ul' || c.tag === 'ol') {
        if (!placed(cur)) cur.nodes.push(...listNodes(c));
        if (!c.table) cur.text.push(norm(textOf(c)));
      } else if (c.tag === 'p') {
        const t = norm(textOf(c));
        if (!t) continue;
        const other = new RegExp(`^Alternatively, students can take zero courses from List (\\w+) and ${NUMBER} courses from List (\\w+)`, 'i').exec(t);
        if (other) cur.alt = { zero: other[1], n: num(other[2]), from: other[3] };
        // "To earn the Welding and Joining Specialization designation, students must take five specific technical electives
        // ME 435, …, ME 538 in their 4A and 4B terms.": those, not the two terms after it, which list the major's too.
        const five = new RegExp(`\\bstudents must take ${NUMBER} specific technical electives (?:in their 4A and 4B terms: )?(?=[A-Z]{2,8} \\d{3})(.+?)(?: in their\\b|\\.)`).exec(t);
        const these = five ? codesIn(five[2]).items.flat() : [];
        if (five && these.length === num(five[1])) {
          cur.nodes.push({ r: 'all', c: these });
          cur.only = true;
        // ("3.5 units of AMATH/PHYS electives, at least 1.0 unit of which are at the 300- or 400-level.": Mathematical Physics)
        } else if (!c.lead && ((REQ_P.test(t) || REQ_COUNT.test(t)) && !PROSE_P.test(t) || SWAP_P.test(t) || /^\d+\.\d+ units of [A-Z]{2,8}\/[A-Z]{2,8} electives, at least \d+\.\d+ units? of which\b/.test(t) || /^[A-Z][a-z]+ additional elective courses \(\d+\.\d+ units?\) are required\b/.test(t))) cur.nodes.push(...named(lineNodes(t), t));
        // "Note that CHE 425 must be completed in addition to a total of five approved Complementary Studies Electives … and four
        // approved Technical Electives (TE).": it's only in the terms as "TE or CSE or CHE 425" (Chemical Engineering, to 2020–21).
        const besides = /\bNote that ([A-Z]{2,8}) (\d{3}[A-Z]?) must be completed in addition to a total of\b/.exec(t);
        if (besides) cur.nodes.push({ r: 'all', c: [`${besides[1]}${besides[2]}`] });
        cur.text.push(t);
      } else if (c.tag === 'table') {
        if (!placed(cur)) cur.nodes.push(...tableNodes(c));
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
    // "Two Science Electives (SCE)" over a list of courses (Software Engineering): two of them.
    const many = new RegExp(`^${NUMBER} (?:[A-Za-z]+ ){0,3}Electives\\b`, 'i').exec(x.h);
    if (many && r.length === 1 && (r[0].r === 'all' || r[0].r === 'list') && r[0].c.length > num(many[1])) r[0] = { r: 'n', n: num(many[1]), c: r[0].c };
    // "Seven technical elective courses are required in addition to the core courses listed above …" over its lists.
    // ("A total of four Technical Electives (TEs) courses must be taken, selected from the following lists.": Chemical Engineering.)
    // ("Students are required to complete two natural science elective (NSE) courses, and are responsible for …": Computer and
    // Electrical Engineering.)
    // ("A minimum of three elective courses is required to be taken from the following list, subject to timetable constraints:":
    // the Water Resources Option, 2019–20.)
    const asked = (texts) => texts.map((t) => /^(A minimum of \w+ elective courses) is required to be taken from the following lists?\b/.exec(t)?.[1] ?? new RegExp(`^Students are required to complete (${NUMBER} natural science electives?(?: \\(NSEs?\\))?(?: courses)?)`).exec(t)?.[1] ?? new RegExp(`^(?:The |A total of )?${NUMBER} (?:[A-Za-z]+ ){0,3}(?:electives|courses)\\b[^.]*\\b(?:required|chosen|(?:to|must) be taken)\\b[^.]*`, 'i').exec(t)?.[0]).find(Boolean);
    if (choose && r.length && r.every((n) => n.r === 'list')) {
      const said = asked(x.text);
      const w = said ? wordsRule(said.replace(/^(?:The|A total of) /i, '')) : null;
      if (w?.nc || w?.u) r.unshift({ ...w, pl: 1 });
    }
    // "Technical Elective Packages" › "Human Systems Engineering" › "3B (Winter)", "4A (Fall)", …: a list a package.
    if (r.length && /\bpackages$/i.test(x.heads.at(-3) ?? '') && /^\d[AB]\b/.test(x.h)) {
      const [all, name] = x.heads.slice(-3);
      let sec = made.get(all);
      if (!sec) {
        sec = { h: all, r: [], l: [], sub };
        sections.push(sec);
        made.set(all, sec);
      }
      let mine = sec.l.find((l) => l.h === name);
      if (!mine) sec.l.push((mine = { h: name, r: [{ r: 'list', c: [] }], l: [] }));
      mine.r[0].c = [...new Set([...mine.r[0].c, ...codesOf(r)])];
      continue;
    }
    // Lists under a heading of lists ("Technical Electives" › "Fluid Mechanics") are that section's lists, with the
    // count its prose gives ("Seven technical electives (TEs) are required…"), as in the later calendars.
    const up = x.heads.length >= 2 && CHOOSE.test(x.heads.at(-2)) ? raw.slice(0, k).findLast((y) => y.heads.length === x.heads.length - 1 && y.h === x.heads.at(-2)) : null;
    if (up && r.length) {
      let sec = made.get(up);
      if (!sec) {
        const count = asked(up.text);
        const w = count ? wordsRule(count.replace(/^(?:The|A total of) /i, '')) : null;
        sec = { h: up.h, r: w?.nc || w?.u ? [{ ...w, pl: 1 }] : [], l: [], sub };
        sections.push(sec);
        made.set(up, sec);
      }
      const mine = { h: x.h, r, l: [] };
      sec.l.push(mine);
      // (Lists under one of these lists are its own: "List A" › "Capstone Courses".)
      if (!made.has(x)) made.set(x, mine);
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
  // "Students may choose up to a maximum of four non-NE technical elective courses from the lists below.", and on one of those
  // lists "Maximum of one technical elective from the following list." (Nanotechnology Engineering, from 2022–23): on the rule
  // that draws on them.
  for (const [x, mine] of made) {
    const below = x.text?.map((t) => new RegExp(`^Students may choose up to a maximum of ${NUMBER} [^.]*\\bcourses from the lists below\\.?$`, 'i').exec(t)).find(Boolean);
    if (below && mine.l?.length) mine.r.push({ t: below[0], info: 1, cp: [{ n: num(below[1]), cs: [...codesOf(mine.l.flatMap((l) => l.r))] }] });
    const one = x.text?.map((t) => new RegExp(`^Maximum of ${NUMBER} [^.]*\\belectives? from the following list\\.?$`, 'i').exec(t)).find(Boolean);
    const up = one && [...made.values()].find((s) => s.l?.includes(mine));
    if (up) up.r.push({ t: `${mine.h}: ${one[0]}`, info: 1, cp: [{ n: num(one[1]), cs: [...codesOf(mine.r)] }] });
  }
  // "One TE must be from TE List C (Natural Science Technical Electives)", and that list's own "Choose one": asked
  // for once, by the rule.
  const everyList = (xs) => xs.flatMap((x) => [x, ...everyList(x.l)]);
  const saysList = new Set(everyList(sections).flatMap((x) => x.r.flatMap((n) => (n.t && !n.info ? [...n.t.matchAll(/\bmust be from (?:TE )?List ([A-Z0-9])\b/g)].map((m) => m[1]) : []))));
  for (const x of everyList(sections)) {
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
    // "Choose two of the following four courses (see note 4)", and those four a row each (Computer and Electrical
    // Engineering's 3B).
    let pick = null;
    for (const r of rows.slice(1)) {
      const term = /^(?:(?:Academic )?Term )?(\d[AB])\b/i.exec(r[0] ?? '');
      if (term) {
        cur = { term: term[1], i: [] };
        out.push(cur);
      }
      // Rows after a term's first leave out its Term cell.
      const cell = term || r.length >= head.length ? r[iCourse] : r[iCourse - 1];
      if (!cur || !cell) continue;
      const some = new RegExp(`^choose ${NUMBER} of the following ${NUMBER} courses\\b`, 'i').exec(cell);
      if (some) {
        pick = { of: num(some[2]), node: { r: 'n', n: num(some[1]), c: [] } };
        cur.i.push(pick.node);
      } else if (pick?.of) {
        pick.node.c.push(...codesIn(cell).items.flat());
        pick.of--;
      } else if (/^CSE\b/.test(cell)) cur.i.push({ t: 'One CSE', nc: 1 });
      else if (/^TE\b/.test(cell)) cur.i.push({ t: 'One technical elective', nc: 1, pl: 1 });
      else cur.i.push(...lineNodes(cell));
    }
    return out.filter((x) => x.i.length);
  }
  // The Software Engineering Option: "The student must take four courses from the following lists, with at least one course
  // selected from each list." over "Linkage Area | Courses", a list a row.
  if (/^linkage area$/i.test(head[0] ?? '')) {
    const lists = rows.slice(1).map((r) => ({ line: r.join(' | '), name: r[0], c: [...new Set(codesIn(r[1] ?? '').items.flat())] })).filter((x) => x.c.length);
    return [
      { t: 'Four courses from the lists of linkage courses, with at least one from each', nc: 4, subj: [], cs: [...new Set(lists.flatMap((x) => x.c))], at: lists[0]?.line },
      ...lists.map((x) => ({ t: `At least one of them from ${x.name}`, nc: 1, subj: [], cs: x.c, ov: 1, at: x.line })),
    ];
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
          // ("four courses in RUSS or REES language", "four courses in APPLS courses")
          .map((x) => x.trim().replace(/^([A-Z]{2,8}) (?:language|courses)$/, '$1'))
          .map((x) => subjects.get(x.toLowerCase()) ?? (/^[A-Z]{2,8}$/.test(x) ? x : null))
          .filter(Boolean)
      : [];
    const rule = { t: t.replace(/,?\s*with a (?:minimum )?cumulative [^.]*average of \d+%/i, '') };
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
const DEGREE = { ARTS: 'Bachelor of Arts', MATH: 'Bachelor of Mathematics', SCI: 'Bachelor of Science', ENV: 'Bachelor of Environmental Studies', ENG: 'Bachelor of Applied Science', HEA: 'Bachelor of Science', AHS: 'Bachelor of Science', SOCIAL: 'Bachelor of Social Work' };
const GENERIC = /^(degree requirements|requirements|plan requirements|program requirements|overview|overview and degree requirements)$/i;

// Pages whose title isn't what their plan is called, in any year.
const CALLED = [
  // (On two pages: Arts' and Mathematics'.)
  [/\/(?:ARTS-BCFM-Overview|MATH-Computing-Financial-Mngt-Overview)/, 'Bachelor of Computing and Financial Management'],
  // (All of its 42 courses are on its page: a plan of its own, 2019–20.)
  [/\/MATH-Math-Chart-Prof-Accounting-Finance-Option/, 'Honours Mathematics/Chartered Professional Accountancy, Finance'],
  [/\/(?:HEA-RLS|AHS)-Joint-Honours-Degrees/, 'Joint Honours Recreation and Leisure Studies'],
  // ("Joint Honours Academic Plans with Mathematics", 2021–24: the one plan, for students of other faculties.)
  [/\/MATH-Joint-Honours-Academic-Plans-with-Math/, 'Joint Honours Mathematics'],
  [/\/SCI-OPTOM-Academic-Course-Requirements/, 'Optometry'],
  [/\/ENG-Society-Technology-and-Values/, 'Society, Technology and Values Option'],
  [/\/MATH-AM-Eng-Specializ-Communication-and-Control/, 'Engineering (Communication and Control) Specialization'],
  [/\/MATH-AM-Eng-Specialization-Heat-and-Mass-Transfer/, 'Engineering (Heat and Mass Transfer) Specialization'],
  [/\/MATH-AM-Engineering-Specialization-Fluid-and-Heat/, 'Engineering (Fluids and Heat) Specialization'],
];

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
  // "Honours Biochemistry, Biotechnology Specialization": Biotechnology, of Biochemistry. ("Revolution, War, and Upheaval
  // Specialization" is one name.)
  const sci = type === 'Specialization' && /^Honours (.+?), (.+?) Specialization$/i.exec(name);
  if (sci) return { name, type, kind: null, field: sci[2], degree: null, parent: sci[1].replace(/^Co-operative /, '') };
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
  // (Health's degrees are BScs, but Recreation and Leisure Studies' are BAs: Tourism Development.)
  const usual = /^(?:HEA|AHS)$/.test(prefix) && /\bRecreation and Leisure Studies$/.test(section) ? 'Bachelor of Arts' : DEGREE[prefix];
  return { name, type, kind: kind ?? 'H', field, degree: degree ?? usual ?? null };
}

/** "Successful completion requires:" over "15.0 units distributed as follows:" and "5.5 units of breadth courses distributed as
 *  follows:" (Knowledge Integration and Geography and Aviation, 2023–24): the plan's total is the two together. */
function unitsInParts(content) {
  for (const list of findAll(content, (n) => n.tag === 'ul' || n.tag === 'ol')) {
    const parts = itemsOf(list).items.map(({ li, nested }) => (nested.length ? /^(\d+(?:\.\d+)?) units\b(.*)$/.exec(ownText(li)) : null));
    if (parts.length > 1 && parts.every(Boolean) && /^ distributed as follows\b/.test(parts[0][2])) return parts.reduce((t, m) => t + Number(m[1]), 0);
  }
  return null;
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
  return { u, name: m[3]?.trim() ?? '', at: m[0] };
}

/**
 * The archive's pages of one year → Pathways plans, in the later calendars' shape ({s, n, t, f, fi, c, req, open,
 * avg, tu, fx, ua, ld, src}). known: the later calendars' plans; a plan that's the same plan takes its slug, name,
 * faculty and field, and what the archive's pages don't have: its co-op sequences and systems of study (seq, co,
 * re), the degree's unit totals (tt) and the plans it can't be combined with (cant). subjects: subject names
 * (lower case) → codes, for plans described in words. units(code), unitsNow(code): what a course was worth in that
 * calendar and is today, for the lists asked for in units.
 */
export function archivePrograms(pages, { known = [], subjects = new Map(), units = null, unitsNow = () => null } = {}) {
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
    const { title, as: said, parent: under, section, content } = readArchivePage(page.html);
    const as = CALLED.find(([url]) => url.test(page.url))?.[1] ?? said;
    // (The BA's degree requirements beside its breadth: archivedegrees.mjs.)
    if (!title || !content || NOT_PLAN.test(as) || /\/ARTS-BA-Degree-Requirements\b/.test(page.url)) continue;
    SIZED.clear();
    FIELDS.clear();
    const prefix = /\/page\/([A-Za-z]+)-/.exec(page.url)?.[1]?.toUpperCase() ?? '';
    const f = FACULTIES[prefix] ?? FACULTIES[prefix.slice(0, 3)] ?? '';
    // "Program Requirements" under "About Social Work": Social Work's.
    const main = planName(as, section.replace(/^About /, ''), prefix);
    // ("General Science": "The Three-Year General Science program allows students to …", 15.0 units.)
    if (main.kind === '4G' && /^General\b/.test(main.name) && new RegExp(`\\bThree-Year ${main.name}\\b`).test(norm(textOf(content)))) main.kind = '3G';
    if (under && main.type === 'Specialization') main.parent ??= under;
    if (NOT_PLAN.test(main.name) || GENERIC.test(main.name)) continue;
    const { sections, prose } = pageSections(content, title);
    const outs = exclusions(content, title);
    const limits = limitsOn(content, title);
    const asks = asksOn(content, title);
    const many = /^(?:specializations|diplomas|certificates|options) in /i.test(title);
    const parentField = main.parent ?? /^specializations in (.+)$/i.exec(title)?.[1] ?? (main.type === 'Major' ? main.field : /same (?:course )?requirements as (?:Honours |Joint )?([A-Z][A-Za-z/ ]+?)(?: academic plan| \(| with|,|\.)/.exec(prose.map((x) => x.t).join(' '))?.[1] ?? section.replace(/^Department of /, ''));
    const plans = [];
    if (!many) plans.push({ ...main, sub: null, base: true });
    for (const h of new Set([...sections, ...prose].map((x) => x.sub).filter(Boolean))) {
      const pn = planName(h, '', prefix);
      if (pn.type === 'Specialization') plans.push({ ...pn, field: pn.parent ? pn.field : h.replace(/\s*Specialization$/i, ''), parent: pn.parent ?? parentField, sub: h });
      else plans.push({ ...pn, sub: h });
    }
    const all = prose.map((x) => x.t).join(' ');
    for (const pl of plans) {
      const text = prose.filter((x) => x.sub === pl.sub).map((x) => x.t).join(' ').replace(WITH_DEGREE, 'the units');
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
      // "Diplomas in Chinese Language": "Students must successfully complete two academic course units (four courses) … from the
      // following:" over both diplomas, each with a list of more than four.
      const each = many && pl.sub ? prose.filter((x) => !x.sub).map((x) => leadKind(x.t.split(/(?<=\.)\s+(?=[A-Z])/).at(-1))?.n).find(Boolean) : null;
      if (each && req.length === 1 && req[0].r.every((n) => n.r === 'all' || n.r === 'n') && termLoad(req[0].r) > each) req = [{ ...req[0], r: [{ r: 'n', n: each, c: [...codesOf(req[0].r)] }] }];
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
        const { u, name, at } = marks[0].tsub;
        const { subj, pl: too } = /^Faculty of/.test(name) ? { subj: [] } : subjectsOf(name, req, subjects);
        if (/^Faculty of/.test(name)) tsub = { u, fac: [facultyKey(name)], at };
        else if (subj.length) tsub = { u, subj, ...(too ? { pl: 1 } : {}), at };
        else stated ??= u;
      }
      // A minor's or a diploma's total, in the sentence before its list: "… a minimum of four academic course units
      // (eight courses) in German or German approved courses with …". Every course it names counts toward it.
      if (!tsub && !stated && !inWords && pl.type !== 'Major' && pl.type !== 'Degree Requirements') {
        const total = statedTotal(text);
        if (total) {
          const { subj, named: said } = total.name ? subjectsOf(total.name, req, subjects) : { subj: [] };
          if (said && subj.length) tsub = { u: total.u, subj, pl: 1, at: total.at };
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
      scienceTotals(req);
      for (const x of outs) if (x.sub === pl.sub && req.length) leaveOut(req, x);
      askOf(req, asks.filter((x) => x.sub === pl.sub));
      notListed(req);
      if (pl.base) countedElectives(req, content);
      // (A page of diplomas has its notes after them, for each.)
      const mine = req.length ? limits.filter((x) => (x.sub === pl.sub || (many && !x.sub)) && (!x.only || new RegExp(`\\b${x.only}$`).test(pl.name))) : [];
      const { ecp } = keepTo(req, mine.filter((x) => !x.level));
      if (units) sizeLists(req, units, unitsNow);
      // "two courses from each of five of the eight subject fields specified in the list of Medieval Studies approved courses", over
      // that list in its eight parts: two of each, from five of them. Where that and the plan's other rules come to more than
      // its total, "two courses at the 300-level or above from the list" is what some of those are, not two more.
      for (const x of req) {
        const k = x.r.findIndex((n) => n.pl && /\bcourses from each of \w+ of the \w+ subject fields\b/.test(n.t ?? ''));
        const fields = k >= 0 ? x.r.map((n) => (n.r === 'list' ? FIELDS.get(sizeKey(n.c)) : null)).find(Boolean) : null;
        const m = fields && new RegExp(`^${NUMBER} courses from each of ${NUMBER} of the ${NUMBER} subject fields\\b`, 'i').exec(x.r[k].t);
        if (!m || num(m[3]) !== fields.length) continue;
        x.r.splice(k, 1, { t: x.r[k].t, info: 1 }, { g: 'n', n: num(m[2]), i: fields.map((c) => ({ r: 'n', n: num(m[1]), c })) });
        const over = () => tsub && termLoad(x.r.filter((n) => !n.ov && !n.info && !(n.g === 'n' && n.n === num(m[2])))) + num(m[1]) * num(m[2]) > Math.round(tsub.u / 0.5);
        for (const n of x.r) if (over() && !n.r && !n.g && n.pl && n.min && /^\w+ courses at the \d00-level or above from the list of\b/.test(n.t ?? '')) n.ov = 1;
      }
      const parent = pl.type === 'Specialization' ? pl.parent ?? parentField ?? '' : '';
      // The same plan in the later calendars: by kind and field (and a specialization's major), the one of this
      // faculty or degree when a name is in several (Psychology in Arts and in Science).
      const keys =
        pl.type === 'Major'
          ? [`Major|${pl.kind}|${fieldKey(pl.field)}`]
          : pl.type === 'Specialization'
            ? [`Specialization||${fieldKey(pl.field)}|${fieldKey(parent)}`, `Specialization||${fieldKey(`${pl.field} ${parent}`)}|`, `Specialization||${fieldKey(pl.field)}|`]
            : [`${pl.type}||${fieldKey(pl.field)}`];
      // (An option of one faculty isn't another's of the same name: Mathematics' Computing Option of 2019–20, and Engineering's.)
      const all2 = keys.map((k) => byKey.get(k)).find((x) => x?.length) ?? [];
      const cands = pl.type === 'Option' ? all2.filter((p) => p.f === f) : all2;
      const taken = pl.type === 'Option' && !cands.length && all2.length > 0 && f.replace(/^Faculty of /, '');
      const match = cands.find((p) => p.f === f && (!pl.degree || p.n.includes(pl.degree))) ?? cands.find((p) => p.f === f) ?? cands.find((p) => pl.degree && p.n.includes(pl.degree)) ?? cands[0];
      const s = match?.s ?? slugify(pl.type === 'Major' ? `${pl.kind}-${pl.field}` : pl.type === 'Specialization' ? `${parent}-${pl.field}-specialization` : pl.type === 'Degree Requirements' ? `degree-reqs-${pl.field}` : taken ? `${taken}-${pl.name}` : pl.name);
      const name = match?.n ?? (taken ? `${pl.name} (${taken})` : null) ?? (pl.type === 'Major' ? `${pl.field} (${pl.degree ? `${pl.degree} - ` : ''}${KIND_NAME[pl.kind]})` : pl.type === 'Specialization' && parent ? `${pl.field} Specialization (${parent})` : pl.name);
      const avg = averages(`<p>${text.replace(/</g, ' ')}</p>`);
      const own = pl.base ? all : text;
      // Units in all ("21.5 units distributed as follows", "a total of 4.0 units", "Successful completion of 5.0
      // units"), and the most failed or unusable units.
      // ("Maximum total of 5.25 units" is a year's most, not the plan's total: Geography and Aviation.)
      const yearly = text.replace(/\bmaximum total of \d+(?:\.\d+)? units/gi, ' ');
      const tu = stated ?? (pl.sub ? null : unitsInParts(content)) ?? /(\d+(?:\.\d+)?) (?:total )?units,? (?:distributed as follows|that include)/i.exec(text)?.[1] ?? (pl.sub ? /\bTotal of (\d+(?:\.\d+)?) units\b/ : null)?.exec(text)?.[1] ?? (pl.sub ? /(?!)/ : /Minimum Required Units\s*(?:Total: |The total number of units required is )(\d+(?:\.\d+)?)\b/).exec(norm(textOf(content)))?.[1] ?? /total number of units to complete (?:(?:the )?degree )?is (\d+(?:\.\d+)?)/i.exec(text)?.[1] ?? totalUnits(yearly)?.u ?? /successful completion of (?:a minimum of )?(\d+(?:\.\d+)?) units\b(?! from the following list)/i.exec(text)?.[1] ?? /\bmust successfully complete (\d+(?:\.\d+)?) units (?:including|of which)\b/i.exec(text)?.[1];
      // "At least three of the four TEs must be CIVE courses." (the Transportation Specialization), "At least three of the six courses
      // must be MSCI courses …" (the Management Sciences Option): of the ones it lists, not any CIVE course of the major.
      for (const n of req.flatMap((x) => x.r)) {
        if (!n.ov || !n.nc || n.subj?.length !== 1 || n.min || n.cs || !/^At least \w+ (?:of the \w+ (?:TEs|courses) )?must be [A-Z]{2,8} courses\b/.test(n.t ?? '')) continue;
        const cs = [...codesOf(req.flatMap((x) => x.r))].filter((c) => /^[A-Z]+/.exec(c)[0] === n.subj[0]);
        if (cs.length >= n.nc) Object.assign(n, { subj: [], cs });
      }
      // So many units at a level, over what the plan's other rules count.
      const least = levelMinimums(mine.filter((x) => x.level).map((x) => [0, laterWords(x.t)]), req, { t: pl.type, tu: tu && Number(tu), older: 1 });
      if (least.length) {
        req.at(-1).r.push(...least.map(({ said: _s, ...n }) => n));
      }
      // "14.0 lecture units of which at least 7.5 units are 200-level or higher, distributed as follows:" (General Science, 2023–24)
      const floor = req.length && !pl.sub ? /\b\d+\.\d+ lecture units of which at least (\d+\.\d+) units are (\d)00-level or higher\b/.exec(norm(textOf(content))) : null;
      if (floor) req.at(-1).r.push({ t: floor[0], u: Number(floor[1]), any: 1, min: Number(floor[2]), lec: 1, ov: 1 });
      // One of its specializations, which are plans of their own, is part of some majors: a line to tick. ("In addition to the above,
      // students must complete the requirements for one of the specializations below."; and a "Year Four" that has nothing but them under
      // it, "Practice Specialization" and "Research Specialization": International Development, to 2022–23.)
      if (req.length && pl.type === 'Major' && !pl.sub) {
        const said = prose.filter((x) => !x.sub || x.sub === pl.sub).flatMap((x) => x.t.split(/(?<=\.)\s+(?=[A-Z])/)).find((t) => NEEDS_SPECIALIZATION.test(t));
        const year = said ? null : yearOfSpecializations(content);
        if (said || year) req.at(-1).r.push({ t: said ?? year });
      }
      for (const x of asks) {
        if (x.sub !== pl.sub) continue;
        if (x.up && countUp(req, x.up) && x.no) for (const n of req.flatMap((s) => s.r)) if (n.up) n.no = [...new Set([...(n.no ?? []), ...x.no])];
        // (A list asked for so many subjects is beside its words, in a group: askOf.)
        if (x.as) for (const n of req.flatMap((s) => s.r.flatMap((y) => (y.g ? y.i : [y])))) if (n.ds) n.as = { ...(n.as ?? {}), ...x.as };
      }
      // "at least 3.0 units from List A, including at least one capstone course", over a "Capstone Courses:" of its own (Environment's
      // specializations, to 2020–21).
      const capstones = everySection(req).find((s) => /^Capstone Courses?:?$/i.test(s.h ?? ''));
      for (const n of capstones ? req.flatMap((s) => s.r) : []) if (!n.r && n.u && !n.lo && /\bincluding at least one capstone course$/.test(n.t ?? '')) n.lo = { n: 1, c: [...codesOf(capstones.r)] };
      // "Students taking EASIA 250R (1.0 unit) are required to complete only one additional plan elective (0.5 unit) from the last
      // section.": the "three courses (1.5 units)" are units.
      const big = /Students taking ([A-Z]{2,8}) \d{3}[A-Z]? \(1\.0 unit\) are required to complete only one additional plan elective \(0\.5 unit\)/.exec(norm(textOf(content)))?.[1];
      for (const n of big ? req.flatMap((s) => s.r) : []) {
        const u = n.nc && n.pl && n.subj?.includes(big) ? /\((\d+\.\d+) units\)/.exec(n.t ?? '')?.[1] : null;
        if (u) (n.u = Number(u)), delete n.nc;
      }
      // The same line printed twice running ("1.0 BIOL elective unit at a 100- or 200-level", Science and Business's Biochemistry
      // Specialization, 2019–20) where the plan's total only adds up with it once.
      if (tu && units) {
        for (const x of req) {
          const k = x.r.findIndex((n, i) => i && !n.r && !n.g && n.u && JSON.stringify(n) === JSON.stringify(x.r[i - 1]));
          if (k > 0 && Math.abs(leastUnits(req.flatMap((y) => y.r), units) - x.r[k].u - Number(tu)) < 1e-9) x.r.splice(k, 1);
        }
      }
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
        ...(ecp ? { ecp } : {}),
        // ("Courses transferred from other institutions without a specific course equivalency to one of the courses in the four
        // disciplines above cannot be counted towards the Social Development Studies plan-level requirements.")
        ...(/\btransferred from other institutions without a specific course equivalency to one of the courses in the four disciplines above cannot be counted\b/.test(norm(textOf(content))) ? { nt: 1 } : {}),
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
