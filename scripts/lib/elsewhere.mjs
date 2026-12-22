// Courses taken at another school that count at Waterloo: on exchange, or on a Letter of Permission. Waterloo
// decides each one (a department approves "COMP3170 at Macquarie counts as CS 488"), and two faculties publish
// what they have approved before:
//
//   1. Mathematics' exchange course equivalencies: one page, a table per host school (course at the host,
//      Waterloo course, date approved). "CS 2XX" there is an unspecified credit: a CS course at the 200 level
//      that counts in the subject and toward the total, not as a course a plan names.
//   2. Engineering's course packages: a page per partner school, a table per program, the courses students
//      brought back term by term ("ECE 356 - Database Systems | G6031 - Databases"). Older tables name the
//      student before the term ("…, September 2022:"); only the term is ever kept (termLabel).
//
// scripts/elsewhere.mjs reads both into data/elsewhere/, as the pages word them. What each row means (the
// host course's code and title, the Waterloo courses it counts as, the note after them) is worked out at build
// time (model), so a better reading needs no new fetch. An approval is what one student was given once: the
// pages say so themselves, and every page here repeats it. Nothing is a promise of credit.

import { split } from './layout.mjs';
import { giveNote, shell } from './render.mjs';
import { esc, find, findAll, fmtCode, norm, parseHtml, textOf } from './requisites.mjs';

export const MATH_URL = 'https://uwaterloo.ca/math/undergraduate-studies/international-exchange/go-abroad/exchange-course-equivalencies';
export const ENG_URL = 'https://uwaterloo.ca/engineering/undergraduate-students/degree-enhancement/international-exchange/engineering-course-packages';

// ---------------- dates ----------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SEASONS = { winter: 1, spring: 5, summer: 5, fall: 9, autumn: 9 };
const pad = (n) => String(n).padStart(2, '0');
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** How many single-letter changes turn a into b. */
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}
/**
 * A month's number from its name as typed on a page: "Sept.", "Janauary", "Augsut", "Fbarury". Its first three
 * letters; failing that, the one month with the same first letter that it's a slip or three away from.
 */
function monthOf(word) {
  const w = String(word).toLowerCase().replace(/[^a-z]/g, '');
  const at = MONTHS.indexOf(w.slice(0, 3)) + 1 || SEASONS[w] || 0;
  if (at || w.length < 4) return at;
  const near = MONTH_NAMES.map((m, k) => [distance(w, m.toLowerCase()), k + 1, m]).filter(([d, , m]) => d <= 3 && m[0].toLowerCase() === w[0]).sort((a, b) => a[0] - b[0]);
  return near.length && (near.length === 1 || near[0][0] < near[1][0]) ? near[0][1] : 0;
}

/**
 * "Monday, January 22, 2024", "Augsut 20, 2026", "May, 24, 2024", "05-Oct-26" → '2024-01-22', '2026-08-20',
 * '2024-05-24', '2026-10-05'; '' when it isn't a date this century ("August 12, 2204" stays unread, not guessed).
 */
export function dateOf(text) {
  const t = String(text ?? '').replace(/\b[A-Za-z]+day,?\s*/i, '');
  const a = /([A-Za-z]{3,})\.?,?\s+(\d{1,2}),?\s*((?:19|20)\d\d)\b/.exec(t);
  const b = a ? null : /\b(\d{1,2})[-\s]([A-Za-z]{3,})[-\s,]+((?:19|20)?\d\d)\b/.exec(t);
  const [word, day, year] = a ? [a[1], a[2], a[3]] : b ? [b[2], b[1], b[3].length === 2 ? `20${b[3]}` : b[3]] : [];
  const month = word ? monthOf(word) : 0;
  return month && Number(day) >= 1 && Number(day) <= 31 ? `${year}-${pad(month)}-${pad(day)}` : '';
}

/**
 * The term a line of an Engineering table is for, and nothing else of it: "Janauary 2025 – May 2025:" and
 * "A. Student, September 2022:" → '2025-01', '2022-09' (the month the term began). '' when the line names no
 * month and year (a note, a heading). The line itself is never kept: older tables put a student's name in it.
 */
export function termLabel(text) {
  const m = /\b([A-Za-z]{3,})\.?\s*((?:19|20)\d\d)\b/.exec(String(text ?? ''));
  const month = m ? monthOf(m[1]) : 0;
  return month ? `${m[2]}-${pad(month)}` : '';
}

/** '2024-09-14' or '2024-09' → "September 2024". */
export const whenWords = (d) => {
  const m = /^(\d{4})-(\d\d)/.exec(String(d ?? ''));
  return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : '';
};

/** "2024-01-30" → "January 30, 2024"; a month alone as whenWords has it. */
export const dayWords = (d) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(d ?? ''));
  return m ? `${MONTH_NAMES[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : whenWords(d);
};

// ---------------- a row's two sides ----------------

/**
 * The Waterloo side of a row → {codes, note}. The courses come first, one or a few ("STAT 443/4XX",
 * "ACTSC 471/ AFM 476", "CS 3XX (CS major) or CS 436 (non-CS major)"); what follows is a note ("CS 1XX (not for
 * CS majors)", "CS 2XX, 0.25 unit", "STAT 3XX Students who have completed … STAT 330 … should not register":
 * the courses in a note aren't what it counts as). "CS 49X" is a CS course at the 400 level, said in the note.
 */
export function uwCourses(text) {
  const all = norm(text);
  const codes = [];
  const notes = [];
  let rest = all;
  let subj = '';
  let qualified = false;
  for (;;) {
    const m = /^(?:([A-Za-z]{2,8})\s?)?(\d{3}[A-Za-z]?|\d[\dXx][Xx])(?![A-Za-z0-9])\s*/.exec(rest);
    if (!m || (!m[1] && !subj)) break;
    subj = (m[1] ?? subj).toUpperCase();
    const num = m[2].toUpperCase();
    const partial = /^\d\dX$/.test(num);
    codes.push(`${subj}${partial ? `${num[0]}XX` : num}`);
    if (partial) notes.push(`${subj} ${num}`);
    rest = rest.slice(m[0].length);
    const q = /^\(([^)]*)\)\s*/.exec(rest);
    if (q) {
      notes.push(q[1].trim());
      qualified = true;
      rest = rest.slice(q[0].length);
    }
    const sep = /^(?:\/|or\b|&|and\b)\s*(?=(?:[A-Za-z]{2,8}\s?)?(?:\d{3}[A-Za-z]?|\d[\dXx][Xx])(?![A-Za-z0-9]))/i.exec(rest);
    if (!sep) break;
    rest = rest.slice(sep[0].length);
  }
  if (!codes.length) return { codes, note: all };
  const tail = rest.replace(/^[\s\-–—:;,.]+/, '').trim();
  // Each course with its own condition ("… (CS major) or … (non-CS major)"): the page's own words say it best.
  const note = qualified && codes.length > 1 ? all : [...notes, tail].filter(Boolean).join('; ');
  return { codes: [...new Set(codes)], note };
}

/**
 * A host school's course → {code, title}. The code leads: "COMP 2300 …", "COMP3170 …", "42101 …",
 * "MAT.526UF …", "11410CS 460200 …", "U-LAS30 20031 LE11 …", "G5035 - …", "ST821: …". Its pieces have a digit
 * and no word in them; a subject before a number ("ST 3232") is part of it. No code found: all of it is the title.
 */
export function hostCourse(text) {
  const all = norm(text);
  const toks = all.split(' ');
  const bare = (x) => x.replace(/[:\-–—,;]+$/, '');
  const codey = (x) => /\d/.test(x) && !/[a-z]{2}/.test(bare(x)) && bare(x).length <= 16;
  let n = 0;
  if (toks.length > 1 && /^[A-Z]{1,6}\.?$/.test(toks[0]) && codey(toks[1])) n = 2;
  else if (codey(toks[0])) n = 1;
  // A code with small letters in it, when a dash sets it off: "Forest5035 - Exploring Taiwan".
  else if (toks.length > 2 && /^[A-Za-z]{2,10}\d{2,6}[A-Za-z]?$/.test(toks[0]) && /^[-–—]$/.test(toks[1])) n = 1;
  if (!n) {
    // The code after the title, in brackets: "Machine Learning (16498)".
    const end = /^(.*\S)\s*\(([A-Z0-9][A-Z0-9.\-]{2,15})\)$/.exec(all);
    return end && /\d/.test(end[2]) ? { code: end[2], title: end[1] } : { code: '', title: all };
  }
  // More of the code: a piece of four characters or more ("460200", "LE11"), so "COMP3170 3D Modelling" stops.
  while (n < toks.length && !/[:\-–—,;]$/.test(toks[n - 1]) && codey(toks[n]) && bare(toks[n]).replace(/\W/g, '').length >= 4) n++;
  const code = toks.slice(0, n).map(bare).join(' ');
  const title = toks.slice(n).join(' ').replace(/^[\s\-–—:;,.]+/, '').trim();
  // "MATH 3801 & MATH 3901": two courses that stand for one together. Both stay in the code, joined as the page has them.
  const more = /^(&|\+|and)\s+(\S.*)$/i.exec(title);
  if (more) {
    const next = hostCourse(more[2]);
    if (next.code) return { code: `${code} ${more[1] === '+' ? '+' : '&'} ${next.code}`, title: next.title };
  }
  return { code, title };
}

/** A host course's key in a link or a saved plan: its code in capitals with nothing but letters, digits, dots and
 *  dashes ("COMP 2300" → "COMP2300"); for a course with no code, a few letters from its title. */
export function hostKey({ code, title }) {
  const k = String(code ?? '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '').replace(/^[.\-]+/, '').slice(0, 24);
  if (k) return k;
  let h = 2166136261;
  for (const ch of String(title ?? '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return `T${(h >>> 0).toString(36).toUpperCase()}`;
}

// ---------------- schools ----------------

const plain = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
// One school under the names the two faculties give it.
const SAME_SCHOOL = {
  'technische-universitat-munchen': 'technical-university-of-munich',
  'technische-universitat-munich': 'technical-university-of-munich',
  'lunds-universitet': 'lund-university',
  'the-university-of-new-south-wales': 'university-of-new-south-wales',
  'kings-s-college-london': 'kings-college-london',
  'king-s-college-london': 'kings-college-london',
  'korean-advanced-institute-of-science-and-technology': 'korea-advanced-institute-of-science-and-technology',
  'institute-of-science-tokyo-formerly-tokyo-tech': 'institute-of-science-tokyo',
  'liverpool-university': 'university-of-liverpool',
  'hong-kong-university-of-science-technology': 'hong-kong-university-of-science-and-technology',
  'tampere-university-of-technology': 'tampere-university',
  'ecole-polytechnique-federale-lausanne': 'ecole-polytechnique-federale-de-lausanne',
  'universidad-carlos-iii-madrid': 'universidad-carlos-iii-de-madrid',
  'czech-technical-institute': 'czech-technical-university',
  'royal-melbourne-institute-of-technology': 'rmit-university',
  'charles-iii-university-of-madrid': 'universidad-carlos-iii-de-madrid',
  'ewha-women-s-university': 'ewha-womans-university',
  'ewha-womens-university': 'ewha-womans-university',
  'kingss-college-london': 'kings-college-london',
  'humber-college': 'humber-polytechnic',
  'george-brown-college': 'george-brown-polytechnic',
  'seneca-college': 'seneca-polytechnic',
};
/** A school's name without what the pages add to it: "… (UTS) course packages" → "University of Technology, Sydney (UTS)". */
export const schoolName = (text) => norm(text).replace(/\s*\b(?:course\s+packages?|courses?)\s*$/i, '').trim();
/** A school's slug, the same from either faculty's name for it. */
export function schoolSlug(name) {
  const s = plain(schoolName(name))
    .replace(/\([^)]*\)/g, ' ')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return SAME_SCHOOL[s] ?? s;
}

// ---------------- reading the pages ----------------

const cellsOf = (tr) => tr.children.filter((c) => c.tag === 'td' || c.tag === 'th');
const mainOf = (html) => {
  const root = parseHtml(html);
  return find(root, (n) => n.tag === 'main') ?? root;
};
/** Headings and tables, in the page's order. */
function outline(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children ?? []) {
      if (!c.tag) continue;
      if (/^h[1-6]$/.test(c.tag)) out.push({ h: Number(c.tag[1]), text: norm(textOf(c)) });
      else if (c.tag === 'table') out.push({ rows: findAll(c, (x) => x.tag === 'tr').map((tr) => cellsOf(tr)) });
      else walk(c);
    }
  };
  walk(root);
  return out;
}

/**
 * Mathematics' page → [{name, country, rows: [[host, waterloo, date]]}], each cell as the page words it. A
 * heading with a table under it is a school; one with only headings under it is the country they are in.
 */
export function readMath(html) {
  const parts = outline(mainOf(html));
  const schools = [];
  let country = '';
  parts.forEach((p, i) => {
    if (!p.h || p.h === 1) return;
    const next = parts[i + 1];
    if (!next?.rows) {
      // (A school's name set twice, the first with nothing under it, isn't a country.)
      if (!/quick navigation/i.test(p.text) && next?.text !== p.text) country = p.text;
      return;
    }
    const rows = [];
    for (let k = i + 1; parts[k]?.rows; k++) {
      for (const cells of parts[k].rows) {
        const t = cells.map((c) => norm(textOf(c)));
        if (t.length < 2 || !t[0] || !t[1] || /^courses? at host/i.test(t[0]) || /^waterloo course/i.test(t[1])) continue;
        rows.push([t[0], t[1], t[2] ?? '']);
      }
    }
    if (!rows.length) return;
    const name = schoolName(p.text);
    const had = schools.find((s) => schoolSlug(s.name) === schoolSlug(name));
    if (had) had.rows.push(...rows);
    else schools.push({ name, country, rows });
  });
  return schools;
}

/**
 * One of Engineering's partner pages → {name, rows: [[program, term, waterloo, host, at?]]}: term is '2024-09' or
 * '' (termLabel: never the line itself), the two courses as the page words them. A row with one side empty (a lab
 * with no match, a note) is left out. at: another school's name, for the rows under a line like "Courses taken
 * online from Athabasca University while on exchange:".
 */
export function readEng(html) {
  const main = mainOf(html);
  const parts = outline(main);
  const name = schoolName(parts.find((p) => p.h === 1)?.text ?? '');
  const rows = [];
  let program = '';
  for (const p of parts) {
    if (p.h) {
      if (p.h > 1) program = p.text;
      continue;
    }
    let term = '';
    let at = '';
    for (const cells of p.rows) {
      const t = cells.map((c) => norm(textOf(c)));
      const filled = t.filter(Boolean);
      if (filled.length === 1 || cells.some((c) => Number(c.attrs?.colspan) > 1)) {
        // A line across the table: a term (kept as a month), another school the next rows were taken at, or a
        // note (not kept).
        const label = termLabel(filled[0] ?? '');
        const other = label ? null : /\b[Cc]ourses taken\b.*?\bfrom\s+((?:[A-Z][\w’'.-]*\s+){0,4}(?:University|College|Institute)(?:\s+of(?:\s+[A-Z][\w’'.-]*){1,3})?)/.exec(filled[0] ?? '');
        if (label) {
          term = label;
          at = '';
        } else if (other) at = norm(other[1]);
        continue;
      }
      if (t.length < 2 || !t[0] || !t[1]) continue;
      if (cells.every((c) => c.tag === 'th') || /^(?:waterloo|uw)\s+courses?\b/i.test(t[0])) continue;
      // A course starts the Waterloo side; anything else there is a note.
      if (!/^[A-Za-z]{2,8}\s?\d/.test(t[0])) continue;
      rows.push(at ? [program, term, t[0], t[1], at] : [program, term, t[0], t[1]]);
    }
  }
  return { name, rows };
}

/** Engineering's index of partner pages → [{url, name, country}], each page once. */
export function engLinks(html, base = ENG_URL) {
  const main = mainOf(html);
  const out = new Map();
  for (const table of findAll(main, (n) => n.tag === 'table')) {
    // "Country | Partner": a country spans the rows of its partners, so it carries down to a row without one.
    let country = '';
    for (const tr of findAll(table, (n) => n.tag === 'tr')) {
      const cells = cellsOf(tr);
      if (!cells.length || cells.every((c) => c.tag === 'th')) continue;
      const links = (c) => findAll(c, (n) => n.tag === 'a' && n.attrs?.href);
      if (cells.length > 1 || !links(cells[0]).length) country = norm(textOf(cells[0]));
      for (const a of cells.flatMap(links)) {
        let url;
        try {
          url = new URL(a.attrs.href, base);
        } catch {
          continue;
        }
        url.hash = '';
        const name = norm(textOf(a));
        if (url.host !== 'uwaterloo.ca' || !url.pathname.startsWith('/engineering/') || /engineering-course-packages$/.test(url.pathname) || name.length < 4 || /^\(/.test(name)) continue;
        if (!out.has(url.href)) out.set(url.href, { url: url.href, name, country });
      }
    }
  }
  return [...out.values()];
}

// ---------------- more lists ----------------
// Beyond the two exchange lists, three more places Waterloo says which course elsewhere stands for which of its
// own, and one where another university says it of Waterloo's:
//
//   3. The School of Pharmacy's acceptable courses for PharmD admission: for each prerequisite (Cell Biology,
//      Organic Chemistry 1, Calculus 1 …) the courses that meet it at Waterloo and at thirty other Canadian
//      universities. Not transfer credit: what Pharmacy takes in place of BIOL 130 when it reads an application.
//   4. Engineering's approved courses for clearing a failed 1A or 1B course: the course at Athabasca, Thompson
//      Rivers and a few others that the First-Year Engineering Office accepts on a Letter of Permission.
//   5. The unofficial course transfer guides on the college pathway pages (Recreation and Leisure Studies, Social
//      Development Studies): a college's courses and the Waterloo credit each one gets.
//   6. Athabasca University's transfer credit search: its own decisions on Waterloo courses ("MATH 137: MATH
//      265"). The other direction, what Athabasca gives for Waterloo's course: a hint that two courses match, and
//      no more than that.
//
// Each is kept as its page words it (scripts/elsewhere.mjs) and read here.

export const PHARM_URL = 'https://uwaterloo.ca/pharmacy/future-students/required-courses-pharmd-admissions';
export const FIRST_URL = 'https://uwaterloo.ca/engineering/undergraduate-students/first-year/clearing-1a-and-1b-failed-courses';
export const COLLEGE_INDEX = 'https://uwaterloo.ca/future-students/transfer-students/college-university-pathways';
export const COLLEGE_URLS = ['https://uwaterloo.ca/future-students/transfer-students/college-pathways-recreation-and-leisure-studies', 'https://uwaterloo.ca/future-students/transfer-students/ssw-to-sds'];
export const AU_PAGE = 'https://www.athabascau.ca/registrar/forms/tcas/';
// Athabasca's search asks for one institution's list in a single request; CON124 is its number for Waterloo.
export const AU_URL = `${AU_PAGE}transfer.cgi?sid=CON124&type=searchcp&useajax=1&cpv=c`;

/** A list item's own words, without the list nested in it. */
const ownText = (n) => norm(n.children.map((c) => (!c.tag ? (c.text ?? '') : c.tag === 'ul' || c.tag === 'ol' ? '' : textOf(c))).join(' '));

/**
 * Pharmacy's page → [{name, reqs: [[group, requirement, courses]]}], a school at a time ("Waterloo" among them:
 * its courses are what the others stand for). "Biology › Cell Biology – BIOL 107, BIOL 201, or CELL 201" is
 * ['Biology', 'Cell Biology', 'BIOL 107, BIOL 201, or CELL 201']; English's list has no name of its own ('').
 */
export function readPharm(html) {
  const out = [];
  for (const d of findAll(mainOf(html), (n) => n.tag === 'details')) {
    const summary = find(d, (n) => n.tag === 'summary');
    const name = norm(summary ? textOf(summary) : '');
    const reqs = [];
    const walk = (list, group) => {
      for (const li of list.children.filter((c) => c.tag === 'li')) {
        const sub = li.children.find((c) => c.tag === 'ul' || c.tag === 'ol');
        const own = ownText(li);
        if (sub) walk(sub, own || group);
        else if (own) {
          const m = /^([A-Z][A-Za-z ]{2,38}?(?: \d)?)\s+[–—-]\s+(.+)$/.exec(own);
          reqs.push(m ? [group, m[1].trim(), m[2].trim()] : [group, '', own]);
        }
      }
    };
    const top = find(d, (n) => n.tag === 'ul' || n.tag === 'ol');
    if (top) walk(top, '');
    if (name && reqs.length) out.push({ name, reqs });
  }
  return out;
}

/**
 * The courses one of Pharmacy's lines names, each choice on its own: "BIOL [204 + 205] or BIOL 401" →
 * ['BIOL 204 + BIOL 205', 'BIOL 401'] (the bracket is a pair to take together); "BIOC 202, 203, or 304; or BIOL
 * 201 or 311" → five (a bare number goes with the subject before it). What isn't a code stays as written.
 */
export function pharmAlts(text) {
  const t = norm(text);
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '[') depth++;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    const or = depth ? null : /^\s+or\s+/i.exec(t.slice(i, i + 5));
    if (!depth && (ch === ',' || ch === ';')) {
      parts.push(cur);
      cur = '';
    } else if (or) {
      parts.push(cur);
      cur = '';
      i += or[0].length - 1;
    } else cur += ch;
  }
  parts.push(cur);
  const out = [];
  let subj = '';
  for (const raw of parts) {
    const p = raw.replace(/^\s*or\s+/i, '').replace(/[\s.*]+$/, '').trim();
    if (!p) continue;
    let m;
    if ((m = /^\[(.+)\]$/.exec(p))) out.push(m[1].split('+').map((x) => x.trim()).join(' + '));
    else if ((m = /^([A-Za-z][A-Za-z/]*(?: [A-Za-z]+)?)\s*\[(.+)\]$/.exec(p))) {
      subj = m[1];
      out.push(m[2].split('+').map((x) => `${subj} ${x.trim()}`).join(' + '));
    } else if ((m = /^([A-Za-z][A-Za-z/]*(?: [A-Z]+)?)\s+(\S*\d\S*(?: [A-Z]\/[A-Z])?)$/.exec(p))) {
      subj = m[1];
      out.push(`${subj} ${m[2]}`);
    } else if (subj && /^\d\S*$/.test(p)) out.push(`${subj} ${p}`);
    else out.push(p);
  }
  return [...new Set(out)];
}

/** Engineering's first-year table → [[the Waterloo course(s), Waterloo's own stand-ins, the ones elsewhere]], as worded. */
export function readFirst(html) {
  const rows = [];
  for (const p of outline(mainOf(html))) {
    for (const cells of p.rows ?? []) {
      const t = cells.map((c) => norm(textOf(c)));
      if (t.length === 3 && /^[A-Z]{2,8}\b.*\d{3}/.test(t[0])) rows.push(t);
    }
  }
  return rows;
}
/** "AE / CIVE / ENVE / GEOE 115" → AE115, CIVE115, ENVE115, GEOE115; "MATH 116, MATH 117" → both. */
export function firstCourses(text) {
  const out = [];
  for (const part of norm(text).split(/\s*,\s*/)) {
    const m = /^((?:[A-Z]{2,8}\s*\/\s*)*[A-Z]{2,8})\s+(\d{3}[A-Z]?)$/.exec(part.trim());
    if (m) for (const s of m[1].split('/')) out.push(`${s.trim()}${m[2]}`);
  }
  return out;
}
/** "Athabasca University - Math 270^ University of Calgary - MATH 211, 213^" → [{school, course}], one for each
 *  school's entry ("Not available" → none). The course is as worded, its subject in capitals. */
/**
 * The Waterloo courses First-Year Engineering accepts in a failed course's place (its table's middle column) →
 * [{codes, both, online, note}]. "MATH 127*, 137*": two courses, each online (the page's asterisk) and the second
 * under the first's subject. "(PHYS 121 and 122 - no lab component required)": both, with the office's condition.
 * "EMLS 129R/ENGL 129R" and "ENGL / COMMST 192" are one course under two codes. "Not available": none.
 */
export function firstStandIns(text) {
  const all = norm(text);
  if (!all || /^not available$/i.test(all)) return [];
  // Apart at commas and "or", but not inside brackets ("must obtain 70% or higher").
  const parts = [''];
  let depth = 0;
  for (const t of all.split(/(\(|\)|,|\bor\b)/)) {
    if (t === '(') depth++;
    if (t === ')') depth = Math.max(0, depth - 1);
    if (!depth && (t === ',' || /^or$/i.test(t))) parts.push('');
    else parts[parts.length - 1] += t;
  }
  const out = [];
  let subjects = [];
  for (const raw of parts) {
    let p = raw.trim();
    if (!p) continue;
    const online = p.includes('*');
    p = p.replace(/\*/g, '');
    let note = '';
    let both = false;
    const whole = /^\((.*)\)$/.exec(p);
    if (whole) {
      const [courses, ...why] = whole[1].split(/\s[-–—]\s/);
      note = why.join(' - ').trim();
      both = /\band\b|&|\+/i.test(courses);
      p = courses;
    } else {
      const q = /\(([^)]*)\)/.exec(p);
      if (q) {
        note = q[1].trim();
        p = p.replace(q[0], ' ');
      }
    }
    const codes = [];
    for (const m of p.matchAll(/(?:([A-Za-z]{2,8}(?:\s*\/\s*[A-Za-z]{2,8})*)\s*)?(\d{3}[A-Za-z]?)(?![A-Za-z0-9])/g)) {
      // ("PHYS 121 and 122": the "and" is no subject.)
      if (m[1] && !/^(?:and|or)$/i.test(m[1].trim())) subjects = m[1].split('/').map((x) => x.trim().toUpperCase());
      for (const subj of subjects) codes.push(`${subj}${m[2].toUpperCase()}`);
    }
    if (codes.length) out.push({ codes: [...new Set(codes)], both, online, note });
  }
  return out;
}

export function firstOthers(text) {
  const t = norm(text);
  const marks = [...t.matchAll(/((?:University of [A-Z][\w.'’-]*(?: [A-Z][\w.'’-]*)*)|(?:[A-Z][\w.'’-]*(?: [A-Z][\w.'’-]*)* (?:University|College)))\s+[-–—]\s+/g)];
  return marks
    .map((m, i) => ({
      school: m[1],
      course: t
        .slice(m.index + m[0].length, marks[i + 1]?.index ?? t.length)
        .replace(/\^/g, '')
        .replace(/\s+,/g, ',')
        .replace(/[\s,;]+$/, '')
        .trim()
        .replace(/^[A-Za-z]+(?=\s)/, (s) => s.toUpperCase()),
    }))
    .filter((x) => x.course);
}

/** The pathway pages the index links to that may carry a guide: "college-pathways-…" and "…-to-…" (ssw-to-sds). */
export function collegeLinks(html, base = COLLEGE_INDEX) {
  const out = new Set();
  for (const a of findAll(mainOf(html), (n) => n.tag === 'a' && n.attrs?.href)) {
    let url;
    try {
      url = new URL(a.attrs.href, base);
    } catch {
      continue;
    }
    url.hash = '';
    if (url.host === 'uwaterloo.ca' && /^\/future-students\/transfer-students\/(?:college-pathways-[a-z0-9-]+|[a-z0-9]+-to-[a-z0-9-]+)\/?$/.test(url.pathname)) out.add(url.href.replace(/\/$/, ''));
  }
  return [...out];
}

/** A college pathway page → {title, colleges: [{name, rows: [[the college's course(s), Waterloo's credit, weight]]}]}. */
export function readCollege(html) {
  const parts = outline(mainOf(html));
  const colleges = [];
  let name = '';
  for (const p of parts) {
    if (p.h) {
      if (p.h > 1) name = p.text;
      continue;
    }
    const rows = [];
    for (const cells of p.rows) {
      const t = cells.map((c) => norm(textOf(c)));
      if (t.length < 2 || !t[0] || !t[1] || /course\(s\)|course equivalent/i.test(`${t[0]} ${t[1]}`)) continue;
      rows.push([t[0], t[1], t[2] ?? '']);
    }
    if (name && rows.length) colleges.push({ name, rows });
  }
  return { title: parts.find((p) => p.h === 1)?.text ?? '', colleges };
}

/** Athabasca's answer for one institution → [[course, its name, Athabasca's credit, from, comments, status]]. */
export function readAu(text) {
  let data = '';
  try {
    const s = String(text ?? '');
    data = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)).data ?? '';
  } catch {
    return [];
  }
  const cell = (tr, cls) => {
    const td = find(tr, (n) => n.tag === 'td' && n.attrs?.class === cls);
    return td ? norm(textOf(td)) : '';
  };
  return findAll(parseHtml(`<table>${data}</table>`), (n) => n.tag === 'tr')
    .map((tr) => ['course_number', 'course_name', 'course_credits', 'course_effective', 'course_comments', 'course_status'].map((c) => cell(tr, c)))
    .filter((r) => r[0]);
}
/** The Athabasca courses a decision names outright: "MATH 265(3)" → ['MATH 265']; "COMP 2XX(3)" (a credit in the
 *  subject, no course) and "NOT TO TAKE MATH 216(0)" → none of them. */
export function auCredit(text) {
  const out = [];
  for (const part of norm(text).split(/\s+(?:AND|OR)\s+/i)) {
    const m = /NOT TO TAKE/i.test(part) ? null : /^([A-Z]{3,5})\s?(\d{3})\s*\(\d\)$/.exec(part.trim());
    if (m) out.push(`${m[1]} ${m[2]}`);
  }
  return out;
}

// ---------------- what was read, as the site uses it ----------------

/** The Waterloo side of an Engineering row: "ECE 351 - Compilers: technical elective (list 1)" →
 *  {code: 'ECE351', label: 'ECE 351', words: 'Compilers: technical elective (list 1)'}. */
export function engCourse(text) {
  const t = norm(text);
  // (An unspecified credit, "PSYCH 3XX", is one here as on Mathematics' list.)
  const m = /^([A-Za-z]{2,8})\s?(\d[Xx]{2}|\d{2,3}[A-Za-z]{0,2})(?![A-Za-z0-9])\s*(?:[-–—:]+\s*)?(.*)$/.exec(t);
  if (!m) return { code: '', label: t, words: '' };
  return { code: `${m[1].toUpperCase()}${m[2].toUpperCase()}`, label: `${m[1].toUpperCase()} ${m[2].toUpperCase()}`, words: m[3].trim() };
}
// What a course stood in for in an Engineering program: "technical elective (list 1)", "complementary studies
// elective (list C)". The part of the page's words from there on.
const ROLE = /\b((?:technical|complementary|complimentary|natural science|free)\s+(?:studies\s+)?elective\b.*|\bT\.?E\.?\b.*|\bCSE\b.*)$/i;
const roleOf = (words) => (ROLE.exec(words)?.[1] ?? '').replace(/complimentary/gi, 'complementary').replace(/\s+/g, ' ').trim();
// One program under the spellings the pages give it.
const programName = (p) => norm(p).replace(/^Systems?[- ]Design\b/i, 'Systems Design');
// Mathematics lists the United Kingdom's schools under its countries; Engineering under the United Kingdom.
const COUNTRY = { 'Hong Kong SAR China': 'Hong Kong', 'Hong Kong SAR': 'Hong Kong', England: 'United Kingdom', Scotland: 'United Kingdom', Wales: 'United Kingdom', 'Northern Ireland': 'United Kingdom', UK: 'United Kingdom', 'The Netherlands': 'Netherlands', 'Republic of Korea': 'South Korea', Korea: 'South Korea' };
const countryName = (c) => COUNTRY[norm(c)] ?? norm(c);
const PLACEHOLDER = /^[A-Z]{2,8}\dXX$/;
const THIRD_COUNTRY = { 'athabasca-university': 'Canada' };
// A prerequisite that more Waterloo courses than this meet is a category (English: any of sixteen writing courses).
const PHARM_MOST = 8;
// Pharmacy names universities by a word: "Alberta", "Toronto (all campuses)", "Queen's".
const PHARM_NAMES = { Alberta: 'University of Alberta', Algoma: 'Algoma University', Athabasca: 'Athabasca University', 'British Columbia': 'University of British Columbia', Brock: 'Brock University', Calgary: 'University of Calgary', Carleton: 'Carleton University', CEGEP: 'CEGEP (Quebec)', Dalhousie: 'Dalhousie University', Guelph: 'University of Guelph', Lakehead: 'Lakehead University', Laurentian: 'Laurentian University', Manitoba: 'University of Manitoba', McGill: 'McGill University', McMaster: 'McMaster University', Memorial: 'Memorial University of Newfoundland', 'New Brunswick': 'University of New Brunswick', Nipissing: 'Nipissing University', Ottawa: 'University of Ottawa', 'Prince Edward Island': 'University of Prince Edward Island', "Queen's": 'Queen’s University', Saskatchewan: 'University of Saskatchewan', Toronto: 'University of Toronto', 'Toronto Metropolitan': 'Toronto Metropolitan University', Trent: 'Trent University', Western: 'Western University', 'Wilfrid Laurier': 'Wilfrid Laurier University', Windsor: 'University of Windsor', Winnipeg: 'University of Winnipeg', York: 'York University' };
const pharmSchool = (name) => {
  const bare = norm(name).replace(/\s*\([^)]*\)\s*$/, '').replace(/’/g, "'");
  return PHARM_NAMES[bare] ?? bare;
};
const RANK = { first: 0, math: 1, eng: 1, pharm: 2, college: 2, au: 3 };
/** A source's letter in the file Pathways reads. */
export const LETTER = { math: 'm', eng: 'e', first: 'f', pharm: 'p', college: 'c', au: 'a' };
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });

/**
 * Every list's rows as one list of schools.
 *   math: readMath's schools; eng: [{url, name, country, rows}] (readEng's pages, with the index's country);
 *   pharm: readPharm's schools; first: readFirst's rows; colleges: [{url, title, colleges}] (readCollege's pages);
 *   au: readAu's rows
 *   resolve(code): the code the site has a page for, or '': the code itself, or today's code for one since
 *     renumbered ("MSCI 261" → MSE 261). "GENE 22K" has none: it stays the page's words.
 * → {schools: Map slug → {slug, name, country, by: [sources], url: {source: page}, via?, courses: [{key, code,
 *    title, as: [{by, codes, label, note, when, n, progs, how?}]}]}, byCourse: Map code → [{school, course, hit}]}
 *  (how: a college guide's "both" or "one of these", and the units when not 0.5.)
 *  clears: Map failed course → {uw: [{codes, both, online, note}], out: [{slug, name, code}]} and standsFor: Map
 *  Waterloo course → the failed courses it's accepted for, both from First-Year Engineering's table.
 *    by: 'math' | 'eng' (exchange), 'first' (a failed first-year Engineering course, cleared on a Letter of
 *    Permission), 'pharm' (a PharmD prerequisite: note names it, codes are the Waterloo courses that meet it too),
 *    'college' (a college transfer guide: note names the program), 'au' (Athabasca's decision on Waterloo's course)
 *    via: the partner whose page lists a third school's courses, taken while on exchange there
 * A host course approved more than once keeps each answer it got (HKU's MATH3943 counted as CO 351 and as CO 370),
 * newest first; the same answer twice is counted (n) with its latest date.
 */
export function model({ math = [], eng = [], pharm = [], first = [], colleges = [], au = [] } = {}, { resolve = (c) => c } = {}) {
  const schools = new Map();
  const school = (name, country) => {
    const slug = schoolSlug(name);
    if (!slug) return null;
    if (!schools.has(slug)) schools.set(slug, { slug, name: schoolName(name), country: '', by: [], url: {}, courses: new Map() });
    const s = schools.get(slug);
    if (!s.country && country) s.country = countryName(country);
    return s;
  };
  const put = (s, host, hit) => {
    if (!host.code && !host.title) return;
    // "will be taken at Waterloo before graduation": the Waterloo course itself, not one at the host.
    if (!host.code && /\b(?:at|in) Waterloo\b|\bbefore graduation\b/i.test(host.title)) return;
    const key = hostKey(host);
    if (!s.courses.has(key)) s.courses.set(key, { key, code: host.code, title: host.title, as: [] });
    const c = s.courses.get(key);
    if (!c.title) c.title = host.title;
    // (One course elsewhere clears several first-year courses, program by program: one answer, with them all.)
    const sig = hit.by === 'first' ? 'first' : `${hit.by}|${hit.codes.join('+')}|${hit.label}|${hit.by === 'eng' ? '' : hit.note}`;
    const had = c.as.find((x) => x.sig === sig);
    if (!had) c.as.push({ sig, n: 1, ...hit, codes: [...hit.codes] });
    else {
      had.n++;
      for (const code of hit.codes) if (!had.codes.includes(code)) had.codes.push(code);
      if (hit.when > had.when) had.when = hit.when;
      for (const p of hit.progs) if (!had.progs.includes(p)) had.progs.push(p);
      if (!had.note && hit.note) had.note = hit.note;
    }
    if (!s.by.includes(hit.by)) s.by.push(hit.by);
  };
  for (const m of math) {
    const s = school(m.name, m.country);
    if (!s) continue;
    s.url.math = MATH_URL;
    for (const [h, w, d] of m.rows) {
      const u = uwCourses(w);
      // (A placeholder like CS 4XX is no course to look up; a course since renumbered goes by today's code.)
      const codes = [...new Set(u.codes.map((c) => (PLACEHOLDER.test(c) ? c : resolve(c) || c)))];
      put(s, hostCourse(h), { by: 'math', codes, label: codes.length ? '' : norm(w), note: u.note, when: dateOf(d), progs: [] });
    }
  }
  for (const page of eng) {
    const s = school(page.name, page.country);
    if (!s) continue;
    s.url.eng = page.url;
    for (const [prog, term, w, h, at] of page.rows) {
      const u = engCourse(w);
      const real = !u.code ? '' : PLACEHOLDER.test(u.code) ? u.code : resolve(u.code);
      // (Taken at a third school while away: Athabasca's online courses, from an exchange in Singapore.)
      const where = at ? school(at, THIRD_COUNTRY[schoolSlug(at)] ?? '') : s;
      if (!where) continue;
      // (Its rows are on the partner's page: via says whose.)
      if (at && !where.url.eng) Object.assign(where, { via: schoolName(page.name) }).url.eng = page.url;
      const was = real && real !== u.code ? `listed as ${u.label}` : '';
      put(where, hostCourse(h), { by: 'eng', codes: real ? [real] : [], label: real ? '' : u.label, note: [real ? roleOf(u.words) : roleOf(u.words) || u.words, was].filter(Boolean).join('; '), when: term, progs: prog ? [programName(prog)] : [] });
    }
  }
  // Pharmacy: what stands for each prerequisite elsewhere, against the Waterloo courses that meet it. (English's
  // list is any writing course, sixteen of them at Waterloo: a category, not an equivalent.)
  const ours = pharm.find((x) => /^Waterloo$/i.test(x.name));
  const mine = new Map();
  for (const [, req, text] of ours?.reqs ?? []) {
    const codes = [...new Set(pharmAlts(text).map((a) => /^([A-Z]{2,8}) (\d{3}[A-Z]?)$/.exec(a)).filter(Boolean).map((m) => resolve(`${m[1]}${m[2]}`)).filter(Boolean))];
    if (req && codes.length && codes.length <= PHARM_MOST) mine.set(req, codes);
  }
  for (const x of pharm) {
    const s = x === ours ? null : school(pharmSchool(x.name), 'Canada');
    if (!s) continue;
    s.url.pharm = PHARM_URL;
    for (const [, req, text] of x.reqs) {
      const codes = mine.get(req) ?? mine.get(`${req} 1`);
      for (const alt of codes ? pharmAlts(text) : []) put(s, /\d/.test(alt) && alt.length <= 44 ? { code: alt, title: '' } : { code: '', title: alt }, { by: 'pharm', codes, label: '', note: req, when: '', progs: [] });
    }
  }
  // First-Year Engineering: the course elsewhere that clears a failed 1A or 1B course.
  const clears = new Map(); // a failed course → {uw: the Waterloo courses accepted in its place, out: the ones elsewhere}
  const standsFor = new Map(); // a Waterloo course → the failed courses it's accepted for
  for (const [w, mine, others] of first) {
    const codes = firstCourses(w).map((c) => resolve(c)).filter(Boolean);
    if (!codes.length) continue;
    const uw = firstStandIns(mine).map((o) => ({ ...o, codes: [...new Set(o.codes.map((c) => resolve(c) || c))] }));
    const out = [];
    for (const o of firstOthers(others)) {
      const s = school(o.school, 'Canada');
      if (!s) continue;
      s.url.first = FIRST_URL;
      put(s, { code: o.course, title: '' }, { by: 'first', codes, label: '', note: '', when: '', progs: [] });
      out.push({ slug: s.slug, name: s.name, code: o.course });
    }
    for (const c of codes) {
      const had = clears.get(c) ?? clears.set(c, { uw: [], out: [] }).get(c);
      // (Not itself, and nothing twice: a course can be in two of the table's rows.)
      for (const o of uw) if (!o.codes.includes(c) && !had.uw.some((x) => x.codes.join() === o.codes.join())) had.uw.push(o);
      for (const o of out) if (!had.out.some((x) => x.slug === o.slug && x.code === o.code)) had.out.push(o);
    }
    for (const o of uw) for (const x of o.codes) standsFor.set(x, [...new Set([...(standsFor.get(x) ?? []), ...codes.filter((c) => c !== x)])]);
  }
  // College transfer guides: a college's course (or a few together) and the Waterloo credit it gets.
  for (const page of colleges) {
    const program = norm(page.title).replace(/^College pathways to\s+/i, '').replace(/^.*\bto\s+(?=[A-Z])/, '');
    for (const c of page.colleges ?? []) {
      const s = school(c.name, 'Canada');
      if (!s) continue;
      s.url.college ??= page.url;
      for (const [h, w, weight] of c.rows) {
        // ("Program and general education electives: up to 1.5 units" is a rule, not a course: it names none.)
        if (!/[A-Za-z]{2,}\s?\d{3}/.test(h)) continue;
        // "SOCWK 120R + SOCWK 1XX" is both credits; "ENGL 210F OR ENGL 2XX" and "REC 253/312" are one or the other.
        const text = norm(w.replace(/\*+/g, ''));
        const u = uwCourses(text.replace(/\s\+\s/g, ' & '));
        // ("XXX 999" is a credit with no subject or course to its name: the guide's words, and no course of ours.)
        const named = u.codes.filter((x) => !/^X{2,}\d/.test(x));
        const codes = [...new Set(named.map((x) => (PLACEHOLDER.test(x) ? x : resolve(x) || x)))];
        const both = codes.length > 1 && /[&+]|\band\b/i.test(text);
        const either = codes.length > 1 && /\/|\bor\b/i.test(text);
        const units = Number(weight);
        const how = [both && !either ? 'both' : either && !both ? 'one of these' : '', units && units !== 0.5 && !/\bunits?\b/i.test(u.note) ? `${units.toFixed(1)} unit${units === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
        put(s, h.length <= 44 ? { code: h, title: '' } : { code: '', title: h }, { by: 'college', codes, label: codes.length ? '' : text, note: [program, u.note, named.length < u.codes.length ? 'a credit with no subject or course named' : ''].filter(Boolean).join('; '), when: '', progs: [], how });
      }
    }
  }
  // Athabasca's own decisions: the course it gives for a Waterloo course, where it names one.
  for (const [course, , credit, from, , status] of au) {
    const theirs = /denied/i.test(status) ? [] : auCredit(credit);
    const codes = [...new Set(course.split('/').map((x) => /^([A-Z]{2,8})\s?(\d{3}[A-Z]?)$/.exec(x.trim())).filter(Boolean).map((m) => resolve(`${m[1]}${m[2]}`)).filter(Boolean))];
    const s = theirs.length && codes.length ? school('Athabasca University', 'Canada') : null;
    if (!s) continue;
    s.url.au = AU_PAGE;
    const when = /^(19[89]\d|20\d\d)(0[1-9]|1[0-2])/.exec(from);
    for (const c of theirs) put(s, { code: c, title: '' }, { by: 'au', codes, label: '', note: '', when: when ? `${when[1]}-${when[2]}` : '', progs: [] });
  }
  const byCourse = new Map();
  const out = new Map();
  for (const s of [...schools.values()].sort((a, b) => natural(a.country || '~', b.country || '~') || natural(a.name, b.name))) {
    // By code; the courses a page gives only a title for come after them.
    const courses = [...s.courses.values()].sort((a, b) => !a.code - !b.code || natural(a.code, b.code) || natural(a.title, b.title));
    if (!courses.length) continue;
    for (const c of courses) {
      c.as.sort((a, b) => (b.when > a.when ? 1 : b.when < a.when ? -1 : 0) || b.n - a.n);
      for (const hit of c.as) {
        delete hit.sig;
        hit.progs.sort(natural);
        for (const code of hit.codes) {
          if (!byCourse.has(code)) byCourse.set(code, []);
          byCourse.get(code).push({ school: s, course: c, hit });
        }
      }
    }
    out.set(s.slug, { ...s, courses });
  }
  // A course's list: what Waterloo approves for it outright first (a Letter of Permission course for a failed one),
  // then exchange approvals by date, then what stands for it for a prerequisite or in a college guide, then
  // Athabasca's own view; a prerequisite that many Waterloo courses meet alike (Pharmacy's Calculus 1) comes last.
  const rank = (h) => (h.by === 'pharm' && h.codes.length > 2 ? 4 : RANK[h.by]);
  for (const list of byCourse.values()) list.sort((a, b) => rank(a.hit) - rank(b.hit) || (b.hit.when > a.hit.when ? 1 : b.hit.when < a.hit.when ? -1 : 0) || natural(a.school.name, b.school.name));
  return { schools: out, byCourse, clears, standsFor };
}

/** How many host courses and approvals a model holds: {schools, courses, hits}. */
export function countOf(m) {
  let courses = 0;
  let hits = 0;
  for (const s of m.schools.values()) {
    courses += s.courses.length;
    for (const c of s.courses) hits += c.as.length;
  }
  return { schools: m.schools.size, courses, hits };
}

/**
 * The model for Pathways (/pathways/elsewhere.json), small: schools {slug: [name, country]} and one row per
 * answer a host course got: [school, key, code, title, Waterloo codes, words when there are none (or a note),
 * the source's letter (LETTER), month, programs].
 */
export function packed(m, read = {}) {
  const schools = {};
  const rows = [];
  for (const s of m.schools.values()) {
    schools[s.slug] = [s.name, s.country];
    for (const c of s.courses) for (const h of c.as) rows.push([s.slug, c.key, c.code, c.title, h.codes, [h.codes.length ? h.note : [h.label, h.note].filter(Boolean).join(': '), h.how].filter(Boolean).join('; '), LETTER[h.by] ?? 'm', h.when.slice(0, 7), h.progs]);
  }
  // Each course on First-Year Engineering's table, and what clears it at Waterloo itself: [codes, both, online,
  // note] for each course or pair (none, for a course only another university's clears).
  const clears = Object.fromEntries([...(m.clears ?? [])].map(([c, v]) => [c, v.uw.map((o) => [o.codes, o.both ? 1 : 0, o.online ? 1 : 0, o.note])]));
  return { read, schools, rows, clears };
}

// ---------------- pages ----------------

export const MATH_RULES = 'https://uwaterloo.ca/math/undergraduate-studies/international-exchange/go-abroad';
export const LOP_URL = 'https://uwaterloo.ca/the-centre/forms-and-official-documents/forms-undergraduate-students/letter-permission-application';
// Where a department says it outright: "Grades for courses taken on exchange will not be factored into your UWaterloo
// average calculations."
const NO_GRADE_URL = 'https://uwaterloo.ca/psychology/current-undergraduate-students/experiential-learning/international-exchange';
const TRANSFER_URL = 'https://uwaterloo.ca/future-students/transfer-students/transfer-credit-policies';
// Each faculty's own page on courses taken elsewhere (the rules /exchange/ sums up).
const RULES = {
  math: 'https://uwaterloo.ca/math/letter-permission',
  eng: 'https://uwaterloo.ca/engineering/undergraduate-students/academic-support/letter-permission',
  arts: 'https://uwaterloo.ca/arts/undergraduate/student-support/letter-permission',
  health: 'https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2023-2024/page/HEA-Letter-of-Permission.html',
  science: 'https://uwaterloo.ca/science/undergraduate/science-international-exchange',
  saf: 'https://uwaterloo.ca/school-of-accounting-and-finance/students/student-opportunities/internationalizing-your-degree',
  psych: 'https://uwaterloo.ca/psychology/current-undergraduate-students/psychology-courses/psychology-course-enrolment/elsewhere',
};
// Other schools' own lists that name Waterloo's courses: linked for people, not read by the site.
const THEIR_LISTS = [
  ['https://www.ontransfer.ca/i/ontransfer+search_course_transfers', 'ONTransfer: course transfer search', 'Ontario’s colleges and universities, Waterloo among them. Its “To institution” search is for a course taken elsewhere and brought back.'],
  [AU_PAGE, 'Athabasca University: Transfer Credit Services', 'What Athabasca gives for another school’s courses, and where its own courses have an equivalent.'],
  ['https://sprott.carleton.ca/macc/macc-prerequisite-forms/', 'Carleton’s Master of Accounting: prerequisite forms', 'The accounting course that meets each prerequisite at Waterloo, Athabasca and some eighty other schools.'],
  ['https://pharmacy.utoronto.ca/node/145', 'University of Toronto Pharmacy: examples of acceptable courses', 'Which courses at each Canadian university, Waterloo included, meet its PharmD prerequisites.'],
  ['https://slp.utoronto.ca/wp-content/uploads/University-of-Waterloo-19.pdf', 'University of Toronto Speech-Language Pathology: Waterloo courses', 'Waterloo courses approved, and not approved, for each of its prerequisites.'],
];

/** The lists, in the order pages show them: a name of a word or two, what the list is, where it is. */
export const COOP_RULES = 'https://uwaterloo.ca/co-operative-education/rules';
export const ONLINE_EXAMS = 'https://uwaterloo.ca/the-centre/academics/final-examinations/final-examination-arrangements-online-courses';

/** What kind of route a line is: where the course (or the exam) is taken, and what it gets you. */
export const KINDS = {
  abroad: { name: 'Abroad', what: 'On exchange at a partner university.' },
  lop: { name: 'Letter of Permission', what: 'One course at another university, often online, approved before you enrol.' },
  laurier: { name: 'At Laurier', what: 'A Laurier course on your Waterloo record, by cross-registration.' },
  uw: { name: 'At Waterloo', what: 'Another Waterloo course in a failed one’s place.' },
  exam: { name: 'Supplemental exam', what: 'An exam and no course, to clear a failed Engineering course.' },
  college: { name: 'College transfer', what: 'Credit for college courses when you’re admitted.' },
  prereq: { name: 'PharmD prerequisite', what: 'For getting into the PharmD, not toward a degree.' },
  theirs: { name: 'Athabasca’s decision', what: 'What Athabasca gives for a Waterloo course: the other way round.' },
};
const KIND_ORDER = Object.keys(KINDS);
/** A line's kind. Engineering's courses at a Canadian school were taken online while on exchange somewhere else:
 *  the case its Letter of Permission page gives. */
export const kindOf = (hit, school) =>
  hit.by === 'math' ? 'abroad' : hit.by === 'eng' ? (school?.via || school?.country === 'Canada' ? 'lop' : 'abroad') : hit.by === 'first' ? 'lop' : hit.by === 'pharm' ? 'prereq' : hit.by === 'college' ? 'college' : 'theirs';
const kd = (k) => `<b class="kd kd-${k}">${esc(KINDS[k].name)}</b>`;

export const SOURCES = {
  math: { name: 'Mathematics', title: 'Mathematics: exchange course equivalencies', url: MATH_URL },
  eng: { name: 'Engineering', title: 'Engineering: course packages, by partner university', url: ENG_URL },
  first: { name: 'First-Year Engineering', title: 'Engineering: approved courses for clearing failed 1A and 1B courses', url: FIRST_URL },
  pharm: { name: 'Pharmacy', title: 'School of Pharmacy: acceptable courses for PharmD admission', url: PHARM_URL },
  college: { name: 'College guide', title: 'College pathways: unofficial course transfer guides', url: COLLEGE_INDEX },
  au: { name: 'Athabasca', title: 'Athabasca University: its own transfer credit decisions on Waterloo courses', url: AU_PAGE },
};
const ORDER = Object.keys(SOURCES);
const num = (n) => Number(n).toLocaleString('en-CA');
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const listOf = (a) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const orList = (a) => (a.length < 3 ? a.join(' or ') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`);
/** "CS4XX" → "CS 4XX". */
const phLabel = (code) => code.replace(/^([A-Z]+)(\dXX)$/, '$1 $2');
/** A school's short name where it has one: "National University of Singapore (NUS)" → "NUS". */
export const shortName = (name) => /\(([^)]{2,14})\)\s*$/.exec(name)?.[1] ?? name.replace(/^The\s+/, '');
const nameOnly = (name) => name.replace(/\s*\([^)]*\)\s*$/, '');

/** What a host course counted as, in HTML: the Waterloo courses (linked where they have pages), an unspecified
 *  credit ("CS 4XX"), or the page's own words ("GENE 22K"), then any note. A long run of courses (the eight that
 *  meet Pharmacy's Calculus 1) goes on one line, without titles. */
function countsAs(hit, { known, titleOf }, { note = hit.note } = {}) {
  const many = hit.codes.length > 2;
  const one = (code) => {
    if (PLACEHOLDER.test(code)) return `<b>${esc(phLabel(code))}</b>${many ? '' : ` <span class="t">a ${esc(code.replace(/^[A-Z]+(\d)XX$/, '$100'))}-level ${esc(code.replace(/\dXX$/, ''))} credit, no one course</span>`}`;
    const href = known?.href(code);
    const title = many ? '' : titleOf?.(code);
    return `${href ? `<a class="cc" href="${href}">${esc(fmtCode(code))}</a>` : `<b>${esc(fmtCode(code))}</b>`}${title ? ` <span class="t">${esc(title)}</span>` : ''}`;
  };
  const main = hit.codes.length ? hit.codes.map(one).join(many ? ', ' : '<br>') : `<b>${esc(hit.label)}</b>`;
  return `${main}${note ? `${hit.codes.length === 2 ? '<br>' : ' '}<span class="t el-note">${esc(note)}</span>` : ''}`;
}
const hostCell = (c) => `${c.code ? `<b>${esc(c.code)}</b>` : ''}${c.code && c.title ? ' ' : ''}${esc(c.title)}`;
const SAID = 'What one student was approved for is a guide, not a promise: your own courses are approved by your faculty.';

/** Who says a course elsewhere stands for a Waterloo course, and how, in a few words. */
export function said(hit) {
  const when = whenWords(hit.when);
  if (hit.by === 'math') return [SOURCES.math.name, dayWords(hit.when)].filter(Boolean).join(', ');
  if (hit.by === 'eng') return [SOURCES.eng.name, when].filter(Boolean).join(', ');
  if (hit.by === 'first') return 'First-Year Engineering: clears a failed course, on a Letter of Permission';
  if (hit.by === 'pharm') return `Pharmacy: meets the same PharmD prerequisite (${hit.note})`;
  if (hit.by === 'college') return `College transfer guide${hit.note ? `: ${hit.note}` : ''}`;
  return `Athabasca’s own decision, the other way round${when ? `: ${when}` : ''}`;
}

/** A decision in a few words: "CS 1XX (not for CS majors), May 30, 2023". */
const decision = (h) => `${h.codes.length ? h.codes.map((c) => (PLACEHOLDER.test(c) ? phLabel(c) : fmtCode(c))).join(' / ') : h.label}${h.note ? ` (${h.note})` : ''}${h.when ? `, ${dayWords(h.when)}` : ''}`;
/** The other ways Mathematics lists a course it lists more than once (Liverpool's COMP111: CS 486, and CS 1XX
 *  "not for CS majors"). The page doesn't say how the two fit together, so both are shown and neither is picked. */
const otherWays = (course, hits) => {
  const mine = new Set(hits.map((h) => `${h.codes.join('+')}|${h.label}`));
  return course.as.filter((x) => x.by === 'math' && !mine.has(`${x.codes.join('+')}|${x.label}`));
};
const twoWays = (others) => `Mathematics also lists it as ${esc(others.map(decision).join('; '))}. Ask Mathematics which is yours.`;

/**
 * A Waterloo course's page: the courses elsewhere that have stood for it. hits: model().byCourse.get(code).
 */
export function elsewhereSection(code, hits, { shown = 8 } = {}) {
  if (!hits?.length) return '';
  // One line per course there, however many lists name it; the list ranked first leads, and sets the order.
  const at = new Map();
  for (const h of hits) {
    if (!at.has(h.course)) at.set(h.course, { school: h.school, course: h.course, hits: [] });
    at.get(h.course).hits.push(h.hit);
  }
  const rows = [...at.values()];
  const row = ({ school, course, hits: hs }) => {
    const note = hs.find((h) => h.note && (h.by === 'math' || h.by === 'eng'))?.note;
    const lines = new Map(hs.map((h) => [said(h), kindOf(h, school)]));
    const maths = hs.filter((h) => h.by === 'math');
    const two = maths.length ? otherWays(course, maths) : [];
    const says = `${[...lines].map(([t, k]) => `<span class="t el-when">${kd(k)} ${esc(t)}</span>`).join('')}${two.length ? `<span class="t el-when el-two">${twoWays(two)}</span>` : ''}`;
    return `<tr><td><a href="/exchange/${school.slug}/">${esc(nameOnly(school.name))}</a>${school.country ? `<span class="t el-when">${esc(school.country)}</span>` : ''}</td><td>${hostCell(course)}${note ? ` <span class="t el-note">${esc(note)}</span>` : ''}${says}</td></tr>`;
  };
  const table = (list) => `<div class="scroll"><table class="sec els"><thead><tr><th scope="col">Where</th><th scope="col">Course there</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`;
  const schools = new Set(rows.map((r) => r.school.slug)).size;
  const from = ORDER.filter((by) => hits.some((h) => h.hit.by === by)).map((by) => SOURCES[by].name);
  const rest = rows.slice(shown);
  return `<section aria-labelledby="abroad-h" class="el-sec">
  <h2 id="abroad-h">At other universities</h2>
  <p class="t">Courses elsewhere that have stood for ${esc(fmtCode(code))}: ${plural(rows.length, 'course')} at ${plural(schools, 'school')}. Each line says who matched them, and for what.</p>
  ${table(rows.slice(0, shown))}
  ${rest.length ? `<details class="ver-old"><summary>${plural(rest.length, 'more course')}</summary>${table(rest)}</details>` : ''}
  <p class="t tp-src">From ${listOf(from)}. A guide, not a promise: your own faculty approves a course before you take it. <a href="/exchange/">Every school, and what each list means</a></p>
</section>`;
}

export const XREG_FORM = 'https://uwaterloo.ca/the-centre/sites/default/files/uploads/documents/cross-registration_august_2024.pdf';
export const LAURIER_BUS = 'https://uwaterloo.ca/math-business-accounting-programs/current-students/business-courses-wilfrid-laurier-university';
/** A course Waterloo lists and Laurier teaches (BUS 231W, ECON 120W): its code ends in W and the calendar says so. */
export const atLaurier = (c) => /\d{3}W$/.test(c?.code ?? '') && /Wilfrid Laurier|\(WLU\)/i.test(`${c?.title ?? ''} ${c?.description ?? ''}`);
// The Registrar's Cross-Registration Form (August 2024) and the Math/Business page on Laurier's business courses.
const LAURIER_QUEST = 'Look for it in Waterloo’s Schedule of Classes. If the course and section are listed, enrol on Quest like any Waterloo course, and choose it during course selection, since space is tight. Section 999 is reserved for double-degree students. Not listed, or Quest won’t let you in? Ask the special advisor for Laurier business courses.';
const LAURIER_FORM = 'the Cross-Registration Form: one a term, signed by your academic advisor and emailed to Laurier. You’re in once the course shows on Quest and you’ve paid Waterloo.';
const LAURIER_RULES = 'Add by Laurier’s deadline; drop on Quest, by Waterloo’s. Tuition goes to Waterloo, and Laurier may charge its own fee for an online course.';
const LAURIER_LINKS = `<a href="${XREG_FORM}">The Registrar’s Cross-Registration Form</a> · <a href="${LAURIER_BUS}">Laurier business courses for Waterloo students</a>`;

/** A Laurier-taught course's page (atLaurier): how to get into it, which isn't the way for a Waterloo course. */
export function laurierSection(course) {
  if (!atLaurier(course)) return '';
  const code = fmtCode(course.code);
  const bus = /^BUS\d/.test(course.code);
  const ways = bus
    ? `<li><b>On campus</b> <span>${LAURIER_QUEST}</span></li>
  <li><b>Online</b> <span>Laurier’s Online Learning version goes through ${LAURIER_FORM}</span></li>`
    : `<li><b>On campus or online</b> <span>It goes through ${LAURIER_FORM}</span></li>`;
  return `<section aria-labelledby="laurier-h" class="el-sec">
  <h2 id="laurier-h">Taught at Laurier: how to get in</h2>
  <p>${kd('laurier')} ${esc(code)} is ${bus ? `Laurier’s BU ${esc(course.code.replace(/^BUS|W$/g, ''))}` : 'a Laurier course'} on your Waterloo record${bus ? ', and the route depends on how the section is taught' : ''}.</p>
  <ul class="el-ways">
  ${ways}
  </ul>
  <p class="t">${LAURIER_RULES}${bus ? ' Only Waterloo undergraduates in a degree program can take these, and not usually when Waterloo offers a course that would do.' : ''} ${LAURIER_LINKS} · <a href="/exchange/#laurier-h">Every Laurier course in the calendar</a></p>
</section>`;
}

/** /exchange/#laurier-h: cross-registration, and the Laurier courses the calendar lists. courses: [{code}]. */
function laurierPart(courses, known) {
  if (!courses?.length) return '';
  const link = courseLink(known);
  return `<section aria-labelledby="laurier-h"><h2 id="laurier-h">At Laurier</h2>
<p>${kd('laurier')} Waterloo undergraduates can take Laurier’s courses on their Waterloo record. It isn’t a Letter of Permission: it’s cross-registration, and tuition still goes to Waterloo.</p>
<ul class="el-ways">
<li><b>Business, on campus</b> <span>${LAURIER_QUEST}</span></li>
<li><b>Anything else</b> <span>Laurier’s online business courses, and its courses in every other subject, go through ${LAURIER_FORM}</span></li>
</ul>
<p>${LAURIER_RULES} Laurier’s business courses aren’t usually open to you when Waterloo offers a course that would do. ${LAURIER_LINKS}</p>
<p class="t">In Waterloo’s calendar, a Laurier course ends in W: ${[...courses].sort((a, b) => natural(a.code, b.code)).map((c) => link(c.code)).join(', ')}.</p>
</section>`;
}

/** How many of a school's courses are of each kind: "Abroad 178 · Letter of Permission 9". */
function countsBy(s) {
  return KIND_ORDER.map((k) => [k, s.courses.filter((c) => c.as.some((h) => kindOf(h, s) === k)).length])
    .filter(([, n]) => n)
    .map(([k, n]) => `<span class="kdn">${kd(k)} ${num(n)}</span>`)
    .join(' ');
}

/** One of the Waterloo courses accepted in a failed one's place, in HTML: "MATH 127 online". */
const standIn = (o, link) => `${o.codes.map(link).join(o.both ? ' and ' : ' / ')}${o.online ? ' <span class="t">online</span>' : ''}${o.note ? ` <span class="t">(${esc(o.note)})</span>` : ''}`;
const courseLink = (known) => (x) => (known?.href(x) ? `<a class="cc" href="${known.href(x)}">${esc(fmtCode(x))}</a>` : `<b>${esc(fmtCode(x))}</b>`);

/**
 * A course's page, when First-Year Engineering's table has it: the ways to clear it once failed, each by its kind;
 * and on a course the office accepts in another's place, a line saying so. m: model().
 */
export function clearSection(code, m, { known } = {}) {
  const c = m.clears?.get(code);
  const stands = m.standsFor?.get(code) ?? [];
  if (!c && !stands.length) return '';
  const link = courseLink(known);
  const foot = `<p class="t tp-src">From First-Year Engineering’s list for 1A and 1B courses. <a href="/exchange/#fail-h">How clearing a failed course works</a> · <a href="${FIRST_URL}">Engineering’s list</a></p>`;
  const standLine = stands.length ? `<p>${kd('uw')} First-Year Engineering accepts ${esc(fmtCode(code))} in place of a failed ${orList(stands.map(link))}.</p>` : '';
  if (!c) return `<section aria-labelledby="clear-h" class="el-sec">\n  <h2 id="clear-h">Clears a failed course</h2>\n  ${standLine}\n  ${foot}\n</section>`;
  const ways = [
    `<li>${kd('exam')} <span>No course to take: you write the final exam with the next class. First-Year Engineering awards one for a grade of 40 to 49 in a term you passed, where the course has one. One attempt.</span></li>`,
    `<li>${kd('uw')} <span>${esc(fmtCode(code))} again when it next runs${c.uw.length ? `, or in its place ${c.uw.map((o) => standIn(o, link)).join(', ')}` : ''}.${c.uw.some((o) => o.online) ? ' The online ones fit a work term.' : ''}</span></li>`,
    `<li>${kd('lop')} <span>${c.out.length ? `${c.out.map((o) => `<a href="/exchange/${o.slug}/">${esc(shortName(nameOnly(o.name)))}</a> <b>${esc(o.code)}</b>`).join(', ')}. Approved before you enrol, and it needs 60% there.` : 'None on First-Year Engineering’s list for this course. It will look at one you propose, from its course description.'}</span></li>`,
  ];
  return `<section aria-labelledby="clear-h" class="el-sec">
  <h2 id="clear-h">Failed it? Ways to clear it</h2>
  <ul class="el-ways">
  ${ways.join('\n  ')}
  </ul>
  ${standLine}
  ${foot}
</section>`;
}

/** /exchange/#fail-h: the ways to clear a failed course, and First-Year Engineering's table, line by line. */
function failSection(m, known) {
  if (!m.clears?.size) return '';
  const link = courseLink(known);
  // The table's own rows again: the courses that clear the same way, together.
  const groups = new Map();
  for (const [code, c] of m.clears) {
    const k = JSON.stringify([c.uw.map((o) => o.codes.filter((x) => x !== code)), c.out]);
    if (!groups.has(k)) groups.set(k, { codes: [], c });
    groups.get(k).codes.push(code);
  }
  const rows = [...groups.values()].sort((a, b) => natural(a.codes[0], b.codes[0]));
  const row = ({ codes, c }) =>
    `<li><span class="tpt">${codes.map(link).join(', ')}</span>${c.uw.length ? `<span class="el-way">${kd('uw')} ${c.uw.map((o) => standIn(o, link)).join(', ')}</span>` : ''}${c.out.length ? `<span class="el-way">${kd('lop')} ${c.out.map((o) => `<a href="/exchange/${o.slug}/">${esc(shortName(nameOnly(o.name)))}</a> ${esc(o.code)}`).join(', ')}</span>` : ''}${c.uw.length || c.out.length ? '' : '<span class="el-way t">No other course on the list: the same one again, or a supplemental exam.</span>'}</li>`;
  return `<section aria-labelledby="fail-h"><h2 id="fail-h">First-Year Engineering: clearing a 1A or 1B course</h2>
<p>Engineering names three ways, and its First-Year Office lists what it accepts for each 1A and 1B course.</p>
<ul class="el-ways">
<li>${kd('exam')} <span><b>An exam and no course.</b> You write the final exam with the next class that takes the course. First-Year Engineering awards one for a grade of 40 to 49 in a term you passed, where the course has one. One attempt; passing gives the credit and leaves the first grade as it was. It can’t be written away from campus without your department’s approval.</span></li>
<li>${kd('uw')} <span><b>A Waterloo course.</b> The same one when it next runs, or another the office accepts in its place. Some are online, so they fit a work term. An online course can still have a final in person: students taking only online courses can arrange to write it at a test centre near them, at their own cost. <a href="${ONLINE_EXAMS}">The Registrar on finals for online courses</a></span></li>
<li>${kd('lop')} <span><b>A course at another university.</b> Approved before you enrol, and it needs 60% there, where a Waterloo course clears at 50%. Athabasca’s courses start each month: the office wants the form by the 10th to start the next one. <a href="${RULES.eng}">Engineering’s Letter of Permission page</a></span></li>
</ul>
<p>Three failed courses still to clear stop you from going on until the count is back to one, so the office says to clear them early. Taking one on a work term: <a href="#work-h">On a work term or beside a study term?</a></p>
<h3 id="fail-list">What First-Year Engineering accepts, course by course</h3>
<ul class="tpl el-fail">
${rows.map(row).join('\n')}
</ul>
<p class="t">A course not on the list: the office will look at one you propose, from its course description. <a href="${FIRST_URL}">Engineering’s list</a> · <a href="/pathways/">In Pathways</a>, type the grade you got and the course’s card offers these.</p>
</section>`;
}

/** /exchange/#work-h: a course elsewhere on a work term, or beside a study term. */
const workSection = () => `<section aria-labelledby="work-h"><h2 id="work-h">On a work term or beside a study term?</h2>
<p>On a work term, Co-op allows one course besides your PD course, and a second only with written approval from your advisor and, if you’re working, your employer. Beside a study term it’s one more course on a full load. Engineering allows a Letter of Permission course in either; Mathematics, only in a term off campus, for a non-math course your plan doesn’t explicitly require. <a href="${COOP_RULES}">Co-op’s rules on courses</a> · <a href="#rules-h">Each faculty’s rules</a></p>
</section>`;

/** /exchange/: every school, by country, and how a course from elsewhere comes to count. */
export function elsewherePage({ model: m, read = {}, known, laurier = [], builtAt, version }) {
  const total = countOf(m);
  const byCountry = new Map();
  for (const s of m.schools.values()) {
    const k = s.country || 'Elsewhere';
    if (!byCountry.has(k)) byCountry.set(k, []);
    byCountry.get(k).push(s);
  }
  const countries = [...byCountry.keys()].sort((a, b) => (a === 'Elsewhere') - (b === 'Elsewhere') || a.localeCompare(b, 'en'));
  const id = (c) => `c-${c.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  const sections = countries
    .map(
      (c) => `<section aria-labelledby="${id(c)}" class="tp-term"><h2 id="${id(c)}">${esc(c)}</h2>
<ul class="tpl el-schools">${byCountry
        .get(c)
        .map((s) => `<li><span class="tpt"><a href="/exchange/${s.slug}/">${esc(s.name)}</a></span><span class="t">${countsBy(s)}</span></li>`)
        .join('')}</ul></section>`,
    )
    .join('\n');
  const have = ORDER.filter((by) => [...m.schools.values()].some((s) => s.by.includes(by)));
  const body = split(
    `<header class="cal-head">
  <h1>Courses at Other Universities</h1>
  <p>Going on exchange, or taking a course somewhere else for Waterloo credit? These are courses at ${num(total.schools)} universities and colleges that have stood for a Waterloo course before, and which one: ${num(total.courses)} courses, from ${have.length === 1 ? 'one list' : `${have.length} lists`} that Waterloo and Athabasca publish.</p>
  ${giveNote('Hope your time is wondrous and rewarding!')}
</header>
<nav class="toc" aria-labelledby="toc-h"><p class="toc-h" id="toc-h">On this page</p>
<ul>
<li><a href="#schools">Schools by country</a></li>
<li><a href="#how-h">How a course from elsewhere counts</a></li>
<li><a href="#rules-h">Each faculty’s rules</a></li>
<li><a href="#lists-h">What each list means</a></li>
<li><a href="#work-h">On a work term or beside a study term?</a></li>
${m.clears?.size ? '<li><a href="#fail-h">First-Year Engineering</a></li>' : ''}
${laurier.length ? '<li><a href="#laurier-h">At Laurier</a></li>' : ''}
<li><a href="#src-h">Where these come from</a></li>
</ul>
</nav>
<p class="plan-link"><a href="/pathways/#away">Plan a term elsewhere in Pathways</a> <span class="t">Pick a school, see which of its courses fill what your plans still need, and put them in a term.</span></p>`,
    `<ul class="el-kinds">
${KIND_ORDER.map((k) => `<li>${kd(k)} <span>${esc(KINDS[k].what)}</span></li>`).join('\n')}
</ul>
<p class="plinks tp-jump" id="schools"><span class="t">Schools by country:</span> ${countries.map((c) => `<a href="#${id(c)}">${esc(c)}</a>`).join(' ')}</p>
<div class="el-countries">
${sections}
</div>
<section aria-labelledby="how-h"><h2 id="how-h">How a course from elsewhere counts</h2>
<ul class="el-how">
<li><b>It’s approved course by course.</b> Waterloo’s department for the subject decides what a course counts as: an exact equivalent (CS 488), or an unspecified one (CS 4XX), a course in that subject at that level with no exact match here. Mathematics says an unspecified credit can fill a general requirement (“a 400-level CS course”) and can’t replace a course a plan names. <a href="${MATH_RULES}">Mathematics’ exchange rules</a></li>
<li><b>These lists are what was approved before.</b> ${SAID} Mathematics says a course already on its exchange list needs no new request; anything else needs its Course Approval Request before you go.</li>
<li><b>It comes back as a transfer credit.</b> It counts toward your degree and as a prerequisite, and its grade isn’t factored into your Waterloo averages. In Mathematics, one exchange term brings back 2.5 units at most, and students who already hold more than 7.5 units of transfer credit can’t go on exchange. <a href="${NO_GRADE_URL}">Psychology’s notes on exchange grades</a></li>
<li id="lop-h"><b>Not on exchange? A Letter of Permission.</b> For a course at another university (Athabasca’s online courses, a summer course near home), Waterloo’s form has to be in, with your advisor’s approval and the department’s for each course, before the course starts ($30). You need 60% for the credit, and the other university sends your transcript to Waterloo afterwards. Laurier courses go by cross-registration instead${laurier.length ? ' (<a href="#laurier-h">At Laurier</a>)' : ''}. <a href="${LOP_URL}">The Registrar’s Letter of Permission page</a></li>
<li><b>At another Ontario university or college.</b> Waterloo points to ONTransfer’s course-to-course guide for how courses elsewhere in Ontario have transferred here. <a href="${TRANSFER_URL}">Waterloo’s transfer credit policies</a> · <a href="https://www.ontransfer.ca/i/ontransfer+search_course_transfers">ONTransfer’s search</a></li>
<li><b>For a professional designation.</b> One body’s list is here so far: <a href="/cpa/">the courses CPA Ontario asks for</a>, at Waterloo and at Athabasca.</li>
</ul>
</section>
<section aria-labelledby="rules-h"><h2 id="rules-h">Each faculty’s rules</h2>
<ul class="el-how">
<li><b>Mathematics.</b> A Letter of Permission is for non-math courses, in a term off campus, that your plan doesn’t explicitly require. It can’t be used for any Faculty of Mathematics course: for those, exchange is the way, and a failed MATH, CS or STAT course is taken again at Waterloo. 60% or better is recorded as a credit, anything less as a transfer failure. <a href="${RULES.math}">Mathematics’ page</a></li>
<li><b>Engineering.</b> Your advisor approves it before the course starts. It can replace a failed or dropped course or lighten a later term; it can’t replace a whole academic level or stand in for an exchange. 60 is the minimum, and the grade stays out of your averages. <a href="${RULES.eng}">Engineering’s page</a> · <a href="${FIRST_URL}">Clearing a failed 1A or 1B course</a></li>
<li><b>Arts.</b> After four Waterloo courses, in Satisfactory standing. Professional courses (education, nursing, library science) aren’t eligible. 60% is recorded as CR. <a href="${RULES.arts}">Arts’ page</a></li>
<li><b>Accounting and Financial Management.</b> Exchange is the 4A fall term, on electives only: AFM core and specialization courses can’t be taken abroad, and an SAF advisor approves the courses first. <a href="${RULES.saf}">SAF’s page</a></li>
<li><b>Psychology.</b> Grades for Psychology courses taken on a Letter of Permission, cross-registration or exchange stay out of your averages, and courses graded credit/no-credit or pass/fail aren’t accepted. Its examples of schools with online courses: Athabasca, Guelph, Laurier, Thompson Rivers and Western. <a href="${RULES.psych}">Psychology’s page</a></li>
<li><b>Science.</b> For an exchange, each subject has its own advisor (BIOL, CHEM, EARTH and so on) who assesses the course; the answers go back through Science’s exchange transfer credit form. <a href="${RULES.science}">Science’s page</a></li>
<li><b>Health.</b> In Satisfactory standing or better, approved before each course, 60% or higher for the credit, and 5.0 units at most this way. <a href="${RULES.health}">The 2023–24 calendar’s rule</a></li>
</ul>
<p class="t">Summed up from each faculty’s own page; Environment’s rule is in the calendar. The pages and your advisor have the final word.</p>
</section>
<section aria-labelledby="lists-h"><h2 id="lists-h">What each list means</h2>
<ul class="el-how">
<li>${kd('abroad')} <b>Mathematics</b> and <b>Engineering</b>: exchange. Mathematics lists what it has approved for a course at a partner university; Engineering lists what its students took there, program by program, and what each course counted as.</li>
<li>${kd('lop')} <b>First-Year Engineering</b>: the courses at Athabasca, Thompson Rivers and a few other universities that clear a failed 1A or 1B course, on a Letter of Permission approved before you enrol.</li>
<li>${kd('prereq')} <b>Pharmacy</b>: the courses at thirty Canadian universities that the School of Pharmacy takes for each PharmD prerequisite, beside the Waterloo courses that meet the same one (BIOL 130 for Cell Biology). That’s for getting into the PharmD. For credit toward a Waterloo degree, the subject’s department still decides.</li>
<li>${kd('college')} <b>College guide</b>: Waterloo’s unofficial transfer guides for college students entering Recreation and Leisure Studies or Social Development Studies: the credit a college course has been given, normally with 70% or better.</li>
<li>${kd('theirs')} <b>Athabasca</b>: Athabasca University’s own decisions on Waterloo courses (it gives MATH 265 for MATH 137). The other way round from the rest: it shows Athabasca sees two courses as a match, not that Waterloo will.</li>
</ul>
</section>
${workSection()}
${failSection(m, known)}
${laurierPart(laurier, known)}
<section aria-labelledby="src-h"><h2 id="src-h">Where these come from</h2>
<ul class="tp-srcs">
${have.map((by) => `<li><a href="${esc(SOURCES[by].url)}">${esc(SOURCES[by].title)}</a>${read[by] ? ` <span class="t">read ${esc(read[by])}</span>` : ''}</li>`).join('\n')}
</ul>
<p class="t">Read monthly. Arts, Science, Health and Environment assess exchange courses the same way, on request; uwloo hasn’t found a list from them, so ask their exchange advisors. Unofficial: the faculties’ own pages and your advisor have the final word.</p>
<h3 id="theirs-h">Other schools’ lists that name Waterloo’s courses</h3>
<ul class="tp-srcs">
${THEIR_LISTS.map(([url, name, what]) => `<li><a href="${esc(url)}">${esc(name)}</a> <span class="t">${esc(what)}</span></li>`).join('\n')}
</ul>
<p class="t">Theirs to keep up, and about what they accept: linked here, not read by uwloo (apart from Athabasca’s decisions above).</p>
</section>`,
  );
  return shell({
    title: 'Courses at Other Universities: what counts at Waterloo | uwloo',
    description: `Exchange, Letter of Permission and transfer courses that have stood for a Waterloo course: ${num(total.courses)} courses at ${num(total.schools)} universities and colleges, and the Waterloo course for each.`,
    path: '/exchange/',
    body,
    builtAt,
    version,
  });
}

/** /exchange/<school>/: one school's courses, a section for each list that has some. */
export function schoolPage(s, { known, titleOf, builtAt, version }) {
  const ctx = { known, titleOf };
  const short = shortName(s.name);
  const head = short.length <= 14 ? `Course at ${short}` : 'Course there';
  const of = (by) => s.courses.flatMap((c) => c.as.filter((h) => h.by === by).map((h) => ({ c, h })));
  const table = (rows, second, { under = () => '', note } = {}) =>
    `<div class="scroll"><table class="sec els"><thead><tr><th scope="col">${esc(head)}</th><th scope="col">${second}</th></tr></thead><tbody>${rows
      .map(({ c, h }) => {
        const u = [under(h, c)].flat().filter(Boolean);
        return `<tr><td>${hostCell(c)}</td><td>${countsAs(h, ctx, note ? { note: note(h) } : undefined)}${u.map((x) => `<span class="t el-when">${x}</span>`).join('')}</td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  const dated = (word, { times = true } = {}) => (h) => (h.when ? `${word} ${esc(whenWords(h.when))}${times && h.n > 1 ? `, ${h.n} times` : ''}` : '');
  // A course that stands for two things has two lines and is one course.
  const courses = (rows) => plural(new Set(rows.map((r) => r.c)).size, 'course');
  const name = esc(nameOnly(s.name));
  const parts = [];
  const add = (by, id, count, text, body) => parts.push(`<section aria-labelledby="${id}-h"><h2 id="${id}-h">${esc(SOURCES[by].name)} ${kd(kindOf({ by }, s))} <span class="t">${count}</span></h2>\n<p class="t">${text}</p>\n${body}</section>`);
  const math = of('math');
  if (math.length) add('math', 'math', plural(math.length, 'approval'), `What the Faculty of Mathematics has approved for its students: computer science, statistics, actuarial science and the other Mathematics subjects. A course on this list needs no new request from a Mathematics student. <a href="${MATH_URL}">Mathematics’ list</a>`, table(math, 'Counts as', {
        under: (h, c) => {
          const two = otherWays(c, [h]);
          return [h.when ? `Approved ${esc(dayWords(h.when))}${h.n > 1 ? `, ${h.n} times` : ''}` : '', two.length ? twoWays(two) : ''];
        },
      }),
    );
  const eng = of('eng');
  if (eng.length) {
    const progs = new Map();
    for (const row of eng) for (const p of row.h.progs.length ? row.h.progs : ['Engineering']) progs.set(p, [...(progs.get(p) ?? []), row]);
    const names = [...progs.keys()].sort((a, b) => a.localeCompare(b, 'en'));
    add(
      'eng',
      'eng',
      `${courses(eng)} students took`,
      `What Engineering students took here and what each course counted as in their program, with the latest term it was taken. GENE codes are how Engineering records an elective taken on exchange. ${s.via ? `These were taken online during an exchange at ${esc(nameOnly(s.via))}. ` : ''}${s.url.eng ? `<a href="${esc(s.url.eng)}">Engineering’s page for ${esc(nameOnly(s.via ?? s.name))}</a>` : ''}`,
      `${names.length > 1 ? `<p class="plinks tp-jump">${names.map((p, i) => `<a href="#p${i}">${esc(p)}</a>`).join(' ')}</p>` : ''}
<div class="el-progs">
${names.map((p, i) => `<div class="el-prog"><h3 id="p${i}">${esc(p)}</h3>\n${table(progs.get(p), 'Counted as', { under: dated('Last taken') })}</div>`).join('\n')}
</div>`,
    );
  }
  const first = of('first');
  if (first.length) add('first', 'first', courses(first), `Courses the First-Year Engineering Office accepts for clearing a failed 1A or 1B course. Each needs a Letter of Permission, approved before you enrol. <a href="${FIRST_URL}">Engineering’s list</a> · <a href="/exchange/#lop-h">Letters of Permission</a>`, table(first, 'Clears a failed'));
  const pharm = of('pharm');
  if (pharm.length) add('pharm', 'pharm', courses(pharm), `Courses the School of Pharmacy takes for its PharmD prerequisites, beside the Waterloo courses that meet the same one. A pair in one line (“+”) is taken together. This is for getting into the PharmD; for credit toward a Waterloo degree, the subject’s department decides. <a href="${PHARM_URL}">Pharmacy’s list</a>`, table(pharm, 'Same prerequisite as', { note: () => '', under: (h) => `PharmD: ${esc(h.note)}` }));
  const college = of('college');
  if (college.length) add('college', 'college', courses(college), `From Waterloo’s unofficial course transfer guides for college students entering a Waterloo program: the credit a course here has been given, normally with 70% or better. Courses joined by “+” earn one credit together. ${s.url.college ? `<a href="${esc(s.url.college)}">The guide</a>` : ''}`, table(college, 'Waterloo credit', { under: (h) => (h.how ? esc(h.how[0].toUpperCase() + h.how.slice(1)) : '') }));
  const au = of('au');
  if (au.length) add('au', 'au', courses(au), `What Athabasca gives for Waterloo’s courses, from its own transfer credit search. It runs the other way (a Waterloo course taken to Athabasca), so it shows that Athabasca sees the two as a match, not that Waterloo will. <a href="${AU_PAGE}">Athabasca’s search</a>`, table(au, 'Given for Waterloo’s', { under: dated('Decided for courses from', { times: false }) }));
  const body = split(
    `<header class="cal-head">
  <p class="t"><a href="/exchange/">Courses at Other Universities</a>${s.country ? ` › ${esc(s.country)}` : ''}</p>
  <h1>${esc(s.name)}</h1>
  <p>Courses here that have stood for a Waterloo course before, and which one. ${SAID}</p>
</header>
<p class="plan-link"><a href="/pathways/#away=${s.slug}">Plan a term here in Pathways</a> <span class="t">See which of these fill what your plans still need.</span></p>
${parts.length > 1 ? `<p class="plinks tp-jump">${ORDER.filter((by) => of(by).length).map((by) => `<a href="#${by}-h">${esc(SOURCES[by].name)}</a>`).join(' ')}</p>` : ''}`,
    `${parts.join('\n')}
<p class="t"><a href="/exchange/#lists-h">What each list means</a> · <a href="/exchange/#how-h">How a course from elsewhere counts</a>: approval, transfer credit, Letters of Permission.</p>`,
  );
  return shell({
    title: `${nameOnly(s.name)}: courses that count at Waterloo | uwloo`,
    description: `${plural(s.courses.length, 'course')} at ${nameOnly(s.name)} that have stood for a Waterloo course, on exchange, a Letter of Permission or for a prerequisite, and which one.`,
    path: `/exchange/${s.slug}/`,
    body,
    builtAt,
    version,
  });
}

// ---------------- the CPA's courses ----------------

/**
 * /cpa/: the courses CPA Ontario asks for before its Professional Program, at Waterloo and at Athabasca.
 * cpa: data/elsewhere/cpa.json, written by hand from the sources it lists (CPA Ontario's regulation and policies,
 * CPA Alberta's guide for Athabasca, Athabasca's syllabi, Waterloo's School of Accounting and Finance). Nobody
 * publishes a course-by-course list for Waterloo, so its column is by title and says so.
 */
export function cpaPage({ cpa, known, titleOf, builtAt, version }) {
  const src = Object.fromEntries(cpa.sources.map((s) => [s.k, s]));
  const link = (k, text) => `<a href="${esc(src[k].url)}">${esc(text)}</a>`;
  const core = new Set(cpa.core);
  const code = (c) => (known?.href(c) ? `<a class="cc" href="${known.href(c)}">${esc(fmtCode(c))}</a>` : `<b>${esc(fmtCode(c))}</b>`);
  const uw = (c) => `${code(c)} <span class="t">${esc(titleOf?.(c) ?? '')}${core.has(c) ? '' : ' · for Mathematics/CPA students'}</span>`;
  const named = new Set(cpa.courses.flatMap((c) => c.uw));
  const others = cpa.core.filter((c) => !named.has(c));
  const syllabus = (c) => {
    const [subj, n] = c.toLowerCase().split(' ');
    return `${cpa.school.syllabus}${subj}/${subj}${n}.html`;
  };
  const au = (x) => `<a href="${esc(syllabus(x.c))}"><b>${esc(x.c)}</b></a> ${esc(x.t)}${x.listed ? '' : ` <span class="t el-note">${esc(x.why ?? 'not in CPA Alberta’s guide')}</span>`}<span class="t el-pre">Needs ${esc(x.p)}</span>`;
  const rows = cpa.courses
    .map(
      (c) => `<li><h3>${esc(c.n)}</h3>
<p><span class="el-lab">At Waterloo</span>${c.uw.map(uw).join('<br>')}</p>
<p><span class="el-lab">At Athabasca${c.area && c.area !== c.n ? ` <span class="t">CPA Alberta’s “${esc(c.area)}”</span>` : ''}</span>${c.au.map(au).join(c.both ? '<span class="t el-and">and</span>' : '')}</p></li>`,
    )
    .join('');
  // A course code in a line of someone's form, linked where the site has its page ("AFM 382 & AFM 482").
  const linked = (text) => esc(text).replace(/\b([A-Z]{2,8}) (\d{3}[A-Z]?)\b/g, (m, a, b) => (known?.href(`${a}${b}`) ? `<a class="cc" href="${known.href(`${a}${b}`)}">${m}</a>` : m));
  const c2 = cpa.carleton;
  const carleton = c2
    ? `<section aria-labelledby="carleton-h"><h2 id="carleton-h">Another reading: Carleton’s Master of Accounting</h2>
<p>Carleton’s MAcc publishes the course it takes for each of its own prerequisites, school by school. Its forms for Waterloo (one for BSc graduates, one for BMath) and for Athabasca, side by side: a second opinion on which course matches which.</p>
<ul class="el-pairs">${c2.rows.map(([name, uwText, auText]) => `<li><b>${esc(name)}</b><span><span class="el-lab">Waterloo</span>${linked(uwText)}</span><span><span class="el-lab">Athabasca</span>${esc(auText)}</span></li>`).join('')}</ul>
<p class="t">“&amp;” means both courses. These are Carleton’s forms for its own admissions: not CPA Ontario’s list, and not Waterloo’s. Read ${esc(c2.read)}. <a href="${esc(c2.url)}">Carleton’s forms</a>: ${c2.forms.map(([n, u]) => `<a href="${esc(u)}">${esc(n)}</a>`).join(' · ')}</p>
</section>`
    : '';
  const body = split(
    `<header class="cal-head">
  <h1>CPA Courses, at Waterloo and at Athabasca</h1>
  <p>To start CPA Ontario’s Professional Program without writing its Knowledge Assessment, you need 15 university courses: seven it names and eight more business courses. Here are the seven, the Waterloo courses in each area, and the Athabasca University courses another CPA body lists for them.</p>
</header>`,
    `<section aria-labelledby="seven-h"><h2 id="seven-h">The seven named courses</h2>
<ol class="el-cpal">${rows}</ol>
<ul class="el-how">
<li><b>The Waterloo column is SAF’s list, sorted by title.</b> The School of Accounting and Finance lists its CPA core courses, and says it wants 60% in each for CPA purposes; which of CPA Ontario’s seven names each one goes under is uwloo’s reading of the titles. ${others.length ? `SAF’s list also has ${others.map(code).join(' and ')}. ` : ''}CPA Ontario names Waterloo’s programs, not its courses: it takes a course whose name matches one of the seven as evidence of it, and can ask for course outlines. Your SAF advisor knows which of your courses it counts. ${link('faq', 'SAF’s list')} · ${link('pa', 'The Professional Accountant specialization')} · ${link('saf', 'SAF on the CPA')}</li>
<li><b>SAF students mostly have all 15 already.</b> The School says its undergraduates, except those in Computing and Financial Management, finish all 15 within their degree, and that students in other programs can build their own route to the 15, which may take longer.</li>
<li><b>The Athabasca column is CPA Alberta’s list, not CPA Ontario’s.</b> CPA Alberta publishes which Athabasca courses meet its required areas; CPA Ontario hasn’t published one for Athabasca. CPA Ontario says courses another Canadian CPA body accepts may be recognized, and that confirming it is up to you: ask CPA Ontario before you pay for a course. CPA Alberta asks for one intermediate reporting course where CPA Ontario names two. ${link('alberta', 'CPA Alberta’s guide for Athabasca')} · ${link('athabasca', 'Athabasca on the CPA')}</li>
</ul>
</section>
${carleton}
<section aria-labelledby="eight-h"><h2 id="eight-h">The eight business courses</h2>
<p>Eight more degree-credit courses that your university counts as business: offered by its business school or department, or required for a business or commerce degree. They’re on top of the seven. CPA Ontario decides what counts when it assesses your transcript. ${link('policies', 'CPA Ontario’s policies, 1.2.5')}</p>
</section>
<section aria-labelledby="when-h"><h2 id="when-h">Timing, and courses from two universities</h2>
<ul class="el-how">
<li><b>Three years.</b> The 15 let you skip the Knowledge Assessment only if the last of them was finished within the last three years. ${link('regulation', 'Regulation 9-3, section 69')}</li>
<li><b>Courses can come from more than one university.</b> A transfer credit on a Canadian university’s transcript can count, when it counted toward a degree there and the transcript names the university it came from; CPA Ontario may ask for that university’s transcript too.</li>
<li><b>Taking one at Athabasca while you’re at Waterloo.</b> For it to count toward your Waterloo degree as well, Waterloo has to approve it on a <a href="/exchange/#lop-h">Letter of Permission</a> before the course starts. SAF doesn’t let AFM core or specialization courses be taken on exchange, so ask your SAF advisor before planning one of these outside Waterloo. Taken only for the CPA, it goes on Athabasca’s own transcript, which you send to CPA Ontario. <a href="/exchange/athabasca-university/">Every Athabasca course uwloo has a match for</a></li>
<li><b>The new program starts in 2027.</b> These are the rules for CPA Ontario’s new Professional Program, which opens for registration in January 2027. Students already in the older program (PEP) follow its prerequisites instead. ${link('ontario', 'CPA Ontario: entering the Professional Program')}</li>
</ul>
<p class="plan-link"><a href="/pathways/#cpa">Check your own plan in Pathways</a> <span class="t">Which of the 15 your grid already holds, and what’s left.</span></p>
</section>
<section aria-labelledby="src-h"><h2 id="src-h">Where this comes from</h2>
<ul class="tp-srcs el-srcs">${cpa.sources.map((s) => `<li><a href="${esc(s.url)}">${esc(s.name)}</a>${s.note ? ` <span class="t">${esc(s.note)}</span>` : ''}</li>`).join('')}</ul>
<p class="t">Read ${esc(cpa.read)}. Unofficial, and not advice: CPA Ontario assesses each transcript itself, and its rules and Athabasca’s courses change.</p>
</section>`,
    { toc: true },
  );
  return shell({
    title: 'CPA courses at Waterloo and Athabasca | uwloo',
    description: 'The 15 courses CPA Ontario asks for before its Professional Program: the seven it names, the Waterloo AFM courses in each area, and Athabasca University’s courses for them.',
    path: '/cpa/',
    body,
    builtAt,
    version,
  });
}
