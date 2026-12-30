// An older undergraduate calendar's course descriptions, read from the one PDF Waterloo keeps for the year
// (ucalendar.uwaterloo.ca/1819/COURSE/pdfs/UG_Course_Chapter.pdf, listed with the year's other PDFs in
// academic-calendar-archive.uwaterloo.ca). ucalendar's robots.txt asks programs to stay out of those years, so a
// person downloads the file and scripts/read-ug-pdf.mjs reads it here.
//
// The PDF is ucalendar's own course pages printed one after another (htmldoc), so a course is laid out as it was
// there: its header in bold with the course ID at the right, its title in bold, the description in roman, and the
// notes and requisites in italics. poppler's pdftohtml gives every run of text with its place, font and links:
//
//   C O M P U T E R   S C I E N C E                      a subject, letter-spaced
//   Notes   1. The phrase "Computer Science students" …  its notes, which its courses point at ("See Note 2 above")
//   CS 100s                                              a level
//     CS 135 LAB,LEC,TST,TUT 0.50     Course ID: 012040
//     Designing Functional Programs
//     An introduction to the fundamentals of …
//     Antireq: BME 121, CS 115, 137, …
//
// Pure functions, unit-tested; scripts/read-ug-pdf.mjs runs pdftohtml, checks the year and saves it.
import { decode } from './links.mjs';

const LINE = 4; // runs this close in height are one line (the course ID sits a point off its header)
const WRAP = 19; // lines this close are one paragraph: 16 or 17 apart, against 21 or more between paragraphs

/** pdftohtml -xml → its runs of text, in the file's order: {page, top, left, right, size, family, b, i, text, links}. */
export function pdfRuns(xml) {
  const out = [];
  const fonts = new Map();
  let page = 0;
  const RE = /<page number="(\d+)"|<fontspec id="(\d+)" size="(-?\d+)" family="([^"]*)"|<text top="(-?\d+)" left="(-?\d+)" width="(-?\d+)" height="-?\d+" font="(\d+)">([\s\S]*?)<\/text>/g;
  for (const m of String(xml).matchAll(RE)) {
    if (m[1]) page = Number(m[1]);
    else if (m[2]) fonts.set(m[2], { size: Number(m[3]), family: m[4] });
    else {
      const [top, left, width] = [Number(m[5]), Number(m[6]), Number(m[7])];
      out.push({ page, top, left, right: left + width, ...fonts.get(m[8]), ...styled(m[9]) });
    }
  }
  return out;
}

/** "<i>The website <b>www…</b></i>" → its text, and how much of it (spaces aside) is bold and italic. */
function styled(html) {
  let b = 0;
  let i = 0;
  let nb = 0;
  let ni = 0;
  let n = 0;
  let text = '';
  const links = [];
  for (const m of html.matchAll(/<(\/?)([a-z]+)([^>]*)>|([^<]+)/g)) {
    if (m[4] != null) {
      const s = decode(m[4]).replace('St. Jeromes ', "St. Jerome's "); // (pdftohtml drops one Windows apostrophe, in 2011–12)
      const ink = s.replace(/\s/g, '').length;
      n += ink;
      if (b) nb += ink;
      if (i) ni += ink;
      text += s;
    } else if (m[2] === 'b') b += m[1] ? -1 : 1;
    else if (m[2] === 'i') i += m[1] ? -1 : 1;
    else if (m[2] === 'a' && !m[1]) links.push(/href="([^"]*)"/.exec(m[3])?.[1] ?? '');
  }
  return { text, n, nb, ni, links };
}

/** Runs → lines, top to bottom and left to right (a list's number is written after its text). */
export function pdfLines(runs) {
  const pages = new Map();
  for (const r of runs) {
    if (!r.n) continue;
    if (!pages.has(r.page)) pages.set(r.page, []);
    pages.get(r.page).push(r);
  }
  const out = [];
  for (const [page, list] of [...pages].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => a.top - b.top || a.left - b.left);
    const rows = [];
    for (const r of list) {
      const row = rows.at(-1);
      if (row && r.top - row.top <= LINE) row.runs.push(r);
      else rows.push({ page, top: r.top, runs: [r] });
    }
    for (const row of rows) {
      row.runs.sort((a, b) => a.left - b.left);
      const ink = (k) => row.runs.reduce((t, r) => t + r[k], 0);
      out.push({ ...row, left: row.runs[0].left, right: row.runs.at(-1).right, size: row.runs[0].size, bold: ink('nb') >= 0.8 * ink('n'), italic: ink('ni') >= 0.8 * ink('n'), text: joinRuns(row.runs), links: row.runs.flatMap((r) => r.links) });
    }
  }
  return out;
}

const joinRuns = (runs) =>
  runs
    .map((r, k) => (k && r.left - runs[k - 1].right > 1 && !/\s$/.test(runs[k - 1].text) && !/^\s/.test(r.text) ? ' ' : '') + r.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

// ---------------- reading the lines ----------------

const COMPS = '[A-Z]{3}(?:,[A-Z]{3})*';
// "CS 135 LAB,LEC,TST,TUT 0.50", "PD 1 LEC 0.50", "GENE 21A SEM 0.50"; the ID is at the end of the line.
const HEAD = new RegExp(`^([A-Z]{2,8}) (\\d{1,3}[A-Z]{0,3}|-+) (?:(${COMPS}) )?(\\d{1,2}\\.\\d{1,3}) Course ID: (\\d{6})$`);
const LEVEL = /^([A-Z]{2,8}) \d?00s$/;
/** "C O M P U T E R   S C I E N C E", "E N V I R O N M E N T,  R E S O U R C E S": capitals a space apart. */
const isSpaced = (raw) => {
  const bits = raw.trim().split(/\s+/);
  return bits.length > 3 && raw === raw.toUpperCase() && bits.filter((x) => x.length === 1).length >= 0.8 * bits.length;
};
/** A line that's a subject's name → {name, rest: the note that starts on it ("W O R K - T E R M   R E P O R T Associate Dean …")}. */
const nameLine = (raw) => {
  const at = raw.search(/\p{Lu}\p{Ll}/u);
  const name = (at < 0 ? raw : raw.slice(0, at)).replace('&nbsp', '');
  return isSpaced(name) ? { name: unspace(name), rest: at < 0 ? '' : raw.slice(at).trim() } : null;
};
// What a note starts with: each is a paragraph of its own, whatever the page did with it.
const STARTS = /^[([]?\s*(?:Prereq|Coreq|Antireq|Pre-?\/?co-?req|Cross-?listed|Also offered|Only offered|Offered at|Department Consent|Instructor Consent|Note:|Offered:)/i;

/** "C O - O P E R A T I V E  W O R K   T E R M " → "CO-OPERATIVE WORK TERM" */
export const unspace = (raw) =>
  String(raw)
    .trim()
    .split(/\s{2,}/)
    .map((w) => w.replace(/\s/g, ''))
    .join(' ');

const SMALL = new Set(['and', 'or', 'of', 'for', 'in', 'on', 'the', 'to', 'by', 'a', 'an']);
/** "ENGLISH FOR ACADEMIC SUCCESS" → "English for Academic Success", "CO-OPERATIVE WORK TERM" → "Co-operative Work Term" */
export const titleName = (caps) =>
  String(caps)
    .toLowerCase()
    .replace(/[\p{L}’']+/gu, (w, at, all) => ((at && SMALL.has(w)) || (at && all.slice(Math.max(0, at - 3), at) === 'co-') ? w : w[0].toUpperCase() + w.slice(1)));

/**
 * One year's course descriptions → {subjects, report}.
 *   subjects  [{name, code, notes: [{n, text, sub}], courses: [{code, subject, number, comp, units, id, title, d, x, page}]}]
 *             in the PDF's order; code null for a name printed with nothing of its own under it
 *   report    counts and anything that didn't read as expected, for the person running it
 */
export function readCoursePdf(xml) {
  const lines = pdfLines(pdfRuns(xml));
  const aside = []; // what's read but isn't kept: the levels' headings, a name printed twice
  const report = { pages: Math.max(0, ...lines.map((l) => l.page)), ids: 0, headers: 0, unread: [], breaks: [], odd: [] };
  const subjects = [];
  let sub = null; // the subject whose section this is
  let cur = null; // the course being read
  let state = 'start'; // 'notes' (under a subject's name), 'title', 'body'
  let prev = null; // the last line that went into a paragraph
  let para = null; // that paragraph: {list, k} to go on adding to

  const widest = widths(lines);
  /**
   * Whether a line goes on from the last one: the same style, close below it (or at the top of the next page), and
   * its first word wouldn't have fitted at the end of the last. Where it would have, the calendar broke the line
   * itself: a list, or a new paragraph. (One that then starts in lower case is a stray break in a sentence.)
   */
  const goesOn = (l) => {
    if (!prev || !para || l.italic !== prev.italic || Math.abs(l.left - prev.left) > 2) return false;
    if (l.page === prev.page ? l.top - prev.top > WRAP : l.page !== prev.page + 1 || STARTS.test(l.text)) return false;
    const spare = (widest.get(prev.left) ?? prev.right) - prev.right - inkWidth(` ${l.text.split(' ')[0]}`, l);
    if (spare > 1 && spare < 15) report.breaks.push({ page: l.page, spare: Math.round(spare), text: `${prev.text.slice(-50)} | ${l.text.slice(0, 50)}` });
    return spare <= 1 || (l.page === prev.page && /^\p{Ll}/u.test(l.text));
  };
  const add = (list, l) => {
    if (para?.list === list && goesOn(l)) list[para.k] = `${list[para.k]} ${l.text}`;
    else {
      list.push(l.text);
      para = { list, k: list.length - 1 };
    }
    prev = l;
  };

  for (const l of lines) {
    report.ids += (l.text.match(/Course ID/g) ?? []).length;
    const raw = l.runs.map((r) => r.text).join('');
    if (l.size >= 16 && l.bold) {
      const m = LEVEL.exec(l.text);
      if (!m) report.odd.push({ page: l.page, what: 'heading', text: l.text });
      else if (!sub || (sub.code && sub.code !== m[1])) subjects.push((sub = { name: null, code: m[1], notes: [], courses: [] }));
      else sub.code = m[1];
      aside.push(l.text);
      cur = null;
      state = 'level';
      prev = para = null;
      continue;
    }
    const head = !l.bold && nameLine(raw);
    if (head) {
      // A name can take two lines, over two pages in 2017–18: PROFESSIONAL DEVELOPMENT / FOR PHARMACY STUDENTS
      const last = subjects.at(-1);
      if (state === 'name' && (prev.page === l.page ? l.top - prev.top <= 36 : prev.page === l.page - 1 && prev.top > 1050 && l.top < 75)) last.name = `${last.name} ${head.name}`;
      else subjects.push((sub = { name: head.name, code: null, notes: [], courses: [] }));
      if (raw.includes('&nbsp')) aside.push('&nbsp');
      cur = null;
      state = 'name';
      prev = l;
      para = null;
      if (head.rest) {
        sub.notes.push({ mark: null, left: l.left, text: head.rest });
        state = 'notes';
      }
      continue;
    }
    if (/Course ID/.test(l.text)) {
      const m = HEAD.exec(l.text);
      prev = para = null;
      if (!m || !sub) {
        report.unread.push({ page: l.page, text: l.text });
        cur = null;
        state = 'skip';
        continue;
      }
      report.headers++;
      if (sub.code && sub.code !== m[1]) report.odd.push({ page: l.page, what: `a ${m[1]} course under ${sub.code}`, text: l.text });
      cur = { code: m[1] + m[2], subject: m[1], number: m[2], comp: m[3] ?? null, units: Number(m[4]), id: m[5], title: '', d: [], x: [], page: l.page };
      sub.courses.push(cur);
      state = 'title';
      continue;
    }
    if (state === 'title' && l.bold) {
      cur.title = cur.title ? `${cur.title} ${l.text}` : l.text;
      prev = l;
      continue;
    }
    if (state === 'title') state = 'body';
    if (state === 'body') {
      add(l.italic ? cur.x : cur.d, l);
      continue;
    }
    if (state === 'name' || state === 'notes') {
      if (l.bold && /^Notes?:?$/.test(l.text)) {
        aside.push(l.text);
        state = 'notes';
        prev = para = null;
        continue;
      }
      state = 'notes';
      addNote(sub.notes, l);
      continue;
    }
    report.odd.push({ page: l.page, what: state, text: l.text });
  }
  // A subject the calendar has no name for (Laurier's FILM, KPE, UX…) is printed under the last one's name and
  // notes again: neither is its own.
  for (let k = subjects.length - 1; k > 0; k--) {
    const [a, b] = [subjects[k - 1], subjects[k]];
    if (b.name && b.name === a.name && b.code !== a.code && JSON.stringify(b.notes) === JSON.stringify(a.notes)) {
      aside.push(b.name, ...noteText(b.notes));
      Object.assign(b, { name: null, notes: [] });
    }
  }
  for (const s of subjects) aside.push(...dropPeople(s.notes));
  // "BUS -----" stands for every course taught at Laurier: a line about them, not a course.
  for (const s of subjects) {
    report.stand = [...(report.stand ?? []), ...s.courses.filter((c) => !/\d/.test(c.number)).map((c) => `${c.subject} ${c.number}: ${c.title}`)];
    aside.push(...s.courses.filter((c) => !/\d/.test(c.number)).flatMap(courseText));
    s.courses = s.courses.filter((c) => /\d/.test(c.number));
  }
  // Every character on the pages is in what was read, or in what was set aside above: none lost, none twice.
  const kept = subjects.flatMap((s) => [s.name ?? '', ...noteText(s.notes), ...s.courses.flatMap(courseText)]);
  report.ink = { pages: ink(lines.map((l) => l.runs.map((r) => r.text).join(''))), read: ink([...kept, ...aside]) };
  return { subjects, report };

  /** A subject's notes: numbered items (and lists inside them), or plain paragraphs. */
  function addNote(notes, l) {
    const m = l.runs.length > 1 ? /^\s*(\d{1,2}\.|[•⋅·♦])\s*$/.exec(l.runs[0].text) : null;
    if (m) {
      const text = joinRuns(l.runs.slice(1));
      notes.push({ mark: /\d/.test(m[1]) ? m[1].slice(0, -1) : '•', left: l.runs[1].left, text });
      para = { list: notes };
      prev = { ...l, left: l.runs[1].left, text };
      return;
    }
    para ??= { list: notes };
    if (notes.length && goesOn(l)) notes.at(-1).text += ` ${l.text}`;
    else notes.push({ mark: null, left: l.left, text: l.text });
    prev = l;
  }
}

/**
 * Whoever answered questions that year ("J.Q. Public, CPH 1000, ext. 30000") isn't a subject's note, and their name
 * and phone number aren't uwloo's to go on printing: taken out of the notes, with what they were ("Associate Dean of
 * Engineering …") where nothing else was said. → the texts taken out
 */
export function dropPeople(notes) {
  const PERSON = /(?:^|:? )(?:\p{Lu}\.\s?)+\p{Lu}[\p{L}'’-]+, [A-Z]+ ?\d+[A-Z]?, ext\. \d+$/u;
  const POST = /^Associate Dean of [\p{L} ]+$/u;
  const out = [];
  const kept = [];
  for (const n of notes) {
    const m = PERSON.exec(n.text);
    if (!m) {
      kept.push(n);
      continue;
    }
    const rest = n.text.slice(0, m.index);
    out.push(rest ? m[0] : n.text);
    if (rest) kept.push({ ...n, text: rest });
    if (POST.test(kept.at(-1)?.text ?? '')) out.push(kept.pop().text);
  }
  if (out.length) notes.splice(0, notes.length, ...kept);
  return out;
}

// Times' own letter widths (thousandths of its size), space to "~": how wide a word is, to the point.
const TIMES = {
  roman: [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541],
  italic: [250, 333, 420, 500, 500, 833, 778, 214, 333, 333, 500, 675, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 333, 333, 675, 675, 675, 500, 920, 611, 611, 667, 722, 611, 611, 722, 722, 333, 444, 667, 556, 833, 667, 722, 611, 722, 611, 500, 556, 722, 611, 833, 611, 556, 556, 389, 278, 389, 422, 500, 333, 500, 500, 444, 500, 444, 278, 500, 500, 278, 278, 444, 278, 722, 500, 500, 500, 500, 389, 389, 278, 500, 444, 667, 444, 444, 389, 400, 275, 400, 541],
};
/** A word's width in the file's own units: pdftohtml draws a 9-point line at 1.5 times its size. */
export const inkWidth = (word, line) => [...word].reduce((t, ch) => t + (TIMES[line.italic ? 'italic' : 'roman'][ch.codePointAt(0) - 32] ?? 480), 0) * 0.0135;

// ---------------- into uwloo's own form ----------------

/**
 * What readCoursePdf read → subjects as saveTerm keeps them: {code, dept (its name, "Women's Studies"), notes,
 * courses}. Notes are [{m: '2' | '•' (its mark, if it has one), d: 1 (how deep in a list), t}], an item's
 * paragraphs a line each: one with no mark at a list's own margin goes on from the item above it.
 */
export function pdfSubjects(subjects) {
  return subjects
    .filter((s) => s.code && (s.courses.length || s.notes.length))
    .map((s) => {
      const margins = [...new Set(s.notes.filter((n) => n.mark).map((n) => n.left))].sort((a, b) => a - b);
      const notes = [];
      for (const n of s.notes) {
        const d = margins.indexOf(n.left);
        const above = notes.at(-1);
        if (!n.mark && d >= 0 && above?.m && (above.d ?? 0) === d) above.t += `\n${n.text}`;
        else notes.push({ ...(n.mark && { m: n.mark }), ...(d > 0 && { d }), t: n.text });
      }
      return { code: s.code, dept: s.name ? titleName(s.name) : null, ...(notes.length && { notes }), courses: s.courses };
    });
}

export const ink = (texts) => texts.reduce((n, t) => n + t.replace(/\s/g, '').length, 0);
const noteText = (notes) => notes.flatMap((n) => [n.mark && /\d/.test(n.mark) ? `${n.mark}.` : n.mark ?? '', n.text]);
const courseText = (c) => [c.subject, c.number, c.comp ?? '', c.units.toFixed(2), 'Course ID:', c.id, c.title, ...c.d, ...c.x];

/**
 * Checks what was read against the years uwloo already has, the nearest first ([{term, ids: Map code → course ID}]):
 * the registrar's course ID stays with a course from year to year, so an ID read onto the wrong header stands out
 * at once. (Over ten years a few codes do go to another course, so only the nearest year has to agree.)
 * → {problems: [what's wrong], near: [{term, both, same, off: [codes]}]}
 */
export function checkRead({ subjects, report }, years = []) {
  const all = subjects.flatMap((s) => s.courses);
  const problems = [];
  if (report.headers !== report.ids) problems.push(`${report.ids} course IDs, but ${report.headers} headers read`);
  if (all.length + (report.stand?.length ?? 0) !== report.headers) problems.push(`${report.headers} headers, but ${all.length} courses`);
  for (const u of report.unread) problems.push(`page ${u.page}: a header it couldn't read: ${u.text}`);
  for (const o of report.odd) problems.push(`page ${o.page}: ${o.what}: ${o.text}`);
  if (report.ink && report.ink.pages !== report.ink.read) problems.push(`${report.ink.pages} characters on the pages, but ${report.ink.read} read`);
  const twice = all.filter((c, i) => all.findIndex((x) => x.code === c.code) !== i);
  if (twice.length) problems.push(`listed twice: ${twice.map((c) => c.code).join(', ')}`);
  const bare = all.filter((c) => !c.title);
  if (bare.length) problems.push(`no title: ${bare.map((c) => c.code).join(', ')}`);
  const swallowed = all.filter((c) => [...c.d, ...c.x].some((t) => /Course ID: \d{6}/.test(t)));
  if (swallowed.length) problems.push(`another course's header inside: ${swallowed.map((c) => c.code).join(', ')}`);
  const headed = all.filter((c) => [c.title, ...c.d, ...c.x].some((t) => /(?:\b[A-Z] ){5}|&nbsp|^Notes?:?$/.test(t)));
  if (headed.length) problems.push(`a subject's heading inside: ${headed.map((c) => c.code).join(', ')}`);
  const near = years.map(({ term, ids }) => {
    const both = all.filter((c) => ids.get(c.code));
    const off = both.filter((c) => ids.get(c.code) !== c.id).map((c) => c.code);
    return { term, both: both.length, same: both.length - off.length, off };
  });
  const n = near.find((x) => x.both > 50);
  if (n && n.off.length > 0.02 * n.both) problems.push(`${n.off.length} of ${n.both} course IDs differ from ${n.term}'s: ${n.off.slice(0, 12).join(', ')}`);
  return { problems, near };
}

/** The calendar year a course PDF made on a day ("2019-02-01") is from: it's made again until the next year's goes up, each February. */
export const pdfYear = (day) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 3 ? 1 : 0);

/** How far right the text runs, by where its lines start (the page's column narrows where a list wasn't closed). */
function widths(lines) {
  const out = new Map();
  for (const l of lines) if (!/Course ID/.test(l.text) && l.runs.length === 1 && !l.bold) out.set(l.left, Math.max(out.get(l.left) ?? 0, l.right));
  return out;
}
