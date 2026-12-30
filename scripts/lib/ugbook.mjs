// The 2007–08 and 2008–09 undergraduate calendars' course descriptions, read from the chapter of the printed book:
// the PDF that went to the printer in 2007 (QuarkXPress) and the one made in Word a year later. Unlike the web pages
// every later year's PDF was made from (ugpdf.mjs), a page has three columns, and nothing but its place and its type
// says what a line is:
//
//   Computer Science                     a subject's name: 16 points in 2007, 12 and bold in 2008
//   Notes                                bold; or 9 points
//   1. The School of Computer …          its notes, in italics (8 points in 2008), the text beside its number
//   CS 100  LAB,LEC,TST  0.50            bold (8 points in 2008): there's no course ID
//   Introduction to Computer Usage       bold
//   Introduction to using personal …     roman
//      Prereq: Not open to Honours …     italics, a paragraph starting 8 points in and going on at the margin
//
// The book breaks words at the ends of its lines ("con-/cepts"), which only a list of words can tell from a word
// with a hyphen of its own ("long-/term"): the other years' calendars are that list.
//
// Pure functions, unit-tested; scripts/read-ug-pdf.mjs has scripts/pdf-runs.py list a page's text, and saves the year.
import { titleKey } from './changes.mjs';
import { dropPeople, ink } from './ugpdf.mjs';

/** Each book's page: its columns' left margins (Word's differ on facing pages), how wide a column is, and what's what. */
export const BOOKS = {
  '0708': {
    from: 4, // the chapter's own title, notes and list of subjects come first
    columns: () => [40, 186.3, 332.7],
    width: 131.4,
    top: 80, // under the running head
    foot: 690,
    forced: 12, // the typesetter moved words down a line by hand, never by more than this
    breaks: true, // words are broken over two lines
    kind: ({ size, bold, italic, text }) => (size >= 16 ? 'name' : italic ? 'small' : !bold ? 'text' : /^Notes?:?$/.test(text) ? 'notes' : HEAD.test(text) ? 'head' : 'title'),
  },
  '0809': {
    from: 4,
    columns: (page) => (page % 2 ? [126.3, 264.6, 402.9] : [89.8, 228.1, 366.4]),
    width: 120.2,
    top: 75,
    foot: 760,
    forced: 1,
    kind: ({ size, bold, italic }) => (size >= 12 ? 'name' : size > 8.5 ? 'notes' : size > 7.5 ? (bold && !italic ? 'head' : 'small') : bold ? 'title' : italic ? 'small' : 'text'),
  },
};

const HEAD = /^([A-Z]{2,8}) (\d{1,3}[A-Z]{0,3}) (?:([A-Z]{3}(?:,[A-Z]{3})*) )?(\d{1,2}\.\d{1,3})$/;
const MARK = /^(\d{1,2}\.|•)$/;
const LISTED = /^[A-Z]{2,8} \d{2,3}[A-Z]* \p{Lu}\p{Ll}/u; // "ENGL 129R Introduction to Written English": a line of its own in a note
const RAISED = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/** pdf-runs.py's pages → lines, a column at a time: {page, col, top, in (from its margin), right, first, kind, text, runs}. */
export function bookLines(pages, book) {
  const lines = [];
  const outside = []; // the running heads and feet
  pages.forEach(({ runs }, k) => {
    const page = k + 1;
    if (page < book.from) return;
    const margins = book.columns(page);
    const cols = margins.map(() => []);
    for (const [top, left, right, first, size, look, text] of runs) {
      const r = { top, left, right, first, size, bold: look.includes('b'), italic: look.includes('i'), text, n: ink([text]) };
      if (top < book.top || top > book.foot) outside.push({ page, ...r });
      else cols[Math.max(0, margins.findLastIndex((m) => left >= m - 6))].push(r);
    }
    cols.forEach((list, col) => {
      list.sort((a, b) => a.top - b.top || a.left - b.left);
      const rows = [];
      for (const r of list) {
        const row = rows.at(-1);
        // A footnote's number stands a little higher than its line.
        if (row && (r.top - row.top < 0.6 || (row.runs.every((x) => x.size < 5.5 || !x.n) && r.top - row.top < 4))) {
          row.runs.push(r);
          if (r.size > 5.5) row.top = r.top;
        } else rows.push({ page, col, top: r.top, runs: [r] });
      }
      for (const row of rows) {
        row.runs.sort((a, b) => a.left - b.left);
        const seen = row.runs.filter((r) => r.n);
        if (!seen.length) continue;
        const main = seen.reduce((a, b) => (b.n > a.n ? b : a));
        for (const r of seen) if (r.size < 5.5) r.text = r.text.replace(/\d/g, (d) => RAISED[d]);
        const most = (key) => seen.reduce((t, r) => t + (r[key] ? r.n : -r.n), 0) > 0;
        const line = { ...row, in: seen[0].left - margins[col], right: Math.max(...seen.map((r) => r.right)) - margins[col], first: seen[0].first - seen[0].left, size: main.size, bold: most('bold'), italic: most('italic'), text: spaced(row.runs) };
        lines.push({ ...line, kind: book.kind(line) });
      }
    });
  });
  return { lines, outside };
}

const spaced = (runs) =>
  runs
    .map((r, k) => (k && r.left - runs[k - 1].right > 1.1 && r.size > 5.5 && !/\s$/.test(runs[k - 1].text) && !/^\s/.test(r.text) ? ' ' : '') + r.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

/** The chapter's own list of its subjects, two columns of "CS  Computer Science" → Map code → name. */
function subjectsListed(runs) {
  const out = new Map();
  const rows = [...runs].sort((a, b) => a[0] - b[0] || a[1] - b[1]).filter((r) => r[6].trim());
  for (const [top, left, , , , look, text] of rows) {
    const code = text.trim();
    if (look || !/^[A-Z]{2,6}$/.test(code)) continue;
    const beside = rows.filter((r) => Math.abs(r[0] - top) < 1 && r[1] > left + 40 && r[1] < left + 200);
    if (beside.length) out.set(code, beside.map((r) => r[6]).join('').replace(/\s+/g, ' ').trim());
  }
  return out;
}

// ---------------- words broken over two lines ----------------

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
/** Every word in some texts, and how often: "well-known" is one word, and so is "Waterloo's". */
export function wordsIn(texts) {
  const out = new Map();
  for (const t of texts) for (const [w] of String(t).toLowerCase().matchAll(WORD)) out.set(w, (out.get(w) ?? 0) + 1);
  return out;
}

/**
 * The two ends of a word over a line's break ("con-", "cepts") → {join: '' | '-' | '- ', sure}: whether the hyphen
 * is the typesetter's or the word's own, by which of the two is a word anywhere else.
 */
export function mend(left, right, words) {
  const a = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*-$/u.exec(left)?.[0]?.toLowerCase();
  const b = /^[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/u.exec(right)?.[0]?.toLowerCase();
  if (!a || !b) return { join: '-', sure: !a };
  if (/^(?:and|or|to)$/.test(b)) return { join: '- ', sure: true }; // "first- and second-year"
  if (/\d-$/.test(a) || /^\d/.test(b)) return { join: '-', sure: true };
  const [piece, next] = [a.slice(0, -1).split('-').at(-1), b.split('-')[0]];
  const n = (w) => words.get(w) ?? 0;
  const whole = n(a.slice(0, -1) + b) || n(piece + next);
  const kept = n(a + b);
  if (whole !== kept) return { join: whole > kept ? '' : '-', sure: true };
  if (/^\p{Lu}/u.test(right)) return { join: '-', sure: true }; // "Franco-Prussian"
  return { join: n(piece) && n(next) ? '-' : '', sure: false };
}

// ---------------- reading the lines ----------------

const ASKS = /^(?:Prereq|Coreq|Antireq): |^(?:Department|Instructor) Consent Required$/;
/**
 * The slips a typesetter made, put right: two headers set as the end of the course before ("studentsPLAN 490 ESS 1.0",
 * with a title under it), and requisites set in roman, as if the description went on.
 */
function slips(lines) {
  const out = [];
  let asks = false; // in requisites set in roman
  lines.forEach((l, k) => {
    const m = l.kind === 'small' && lines[k + 1]?.kind === 'title' && /^(.*?)([A-Z]{2,8} \d{1,3}[A-Z]{0,3} [A-Z]{3}(?:,[A-Z]{3})* \d\.\d{1,2})$/.exec(l.text);
    if (m) {
      if (m[1].trim()) out.push({ ...l, text: m[1].trim() });
      out.push({ ...l, kind: 'head', text: m[2] });
      return;
    }
    const starts = l.kind === 'text' && ASKS.test(l.text);
    asks = starts || (asks && l.kind === 'text');
    out.push(asks ? { ...l, kind: 'small', in: starts ? 8 : 0 } : l);
  });
  return out;
}

/**
 * One book's course descriptions → {subjects, report}, as readCoursePdf gives the later years', with no course IDs.
 *   words  the other calendars' words (wordsIn), for the book that breaks them; without it a hyphen is always kept
 */
export function readBookPdf(pages, book, { words = null } = {}) {
  const { lines, outside } = bookLines(pages, book);
  const report = { pages: pages.length, headers: 0, unread: [], odd: [], hyphens: [], stand: [] };
  const own = words && new Map(words);
  // The book's own words count too, but for the broken ones: neither "con-" nor "cepts".
  if (own) for (const [w, n] of wordsIn(lines.map((l, k) => l.text.replace(/\S+-$/, '').replace(/^\S+/, (w) => (/-$/.test(lines[k - 1]?.text ?? '') ? '' : w))))) own.set(w, (own.get(w) ?? 0) + n);
  const subjects = [];
  const aside = [];
  let dropped = 0;
  let sub = null;
  let cur = null;
  let state = 'start'; // 'name', 'notes', 'title', 'body'
  let prev = null;

  /** One line's text and the next one's: a space between them, unless the first ends in a slash, a hyphen or half an address. */
  const glue = (a, b, { page }) => {
    if (/[^\s/]\/$/.test(a) || (/\bwww\.\S*\.$/.test(a) && /^\p{Ll}/u.test(b))) return a + b;
    if (!/[^\s-]-$/.test(a)) return `${a} ${b}`;
    if (!own) return `${a}${/^(?:and|or|to)\b/.test(b) ? ' ' : ''}${b}`;
    const { join, sure } = mend(a, b, own);
    report.hyphens.push({ page, text: `${a.split(' ').at(-1)}|${b.split(' ')[0]}`, join, sure });
    if (join === '') dropped++;
    return `${a.slice(0, -1)}${join}${b}`;
  };
  /** Whether the next line's first word would have fitted at the end of the last one: then the book broke it there. */
  const broken = (l) => book.width - prev.right - (/-$/.test(prev.text) ? 0 : 1.9) - l.first > book.forced && !/^\p{Ll}/u.test(l.text);
  const goOn = (list, l) => (list[list.length - 1] = glue(list.at(-1), l.text, prev));

  for (const l of slips(lines)) {
    if (l.kind === 'name') {
      // A name can take two lines, or three.
      if (state === 'name' && prev.page === l.page && prev.col === l.col) sub.name = glue(sub.name, l.text, prev);
      else subjects.push((sub = { name: l.text, code: null, notes: [], courses: [] }));
      cur = null;
      state = 'name';
    } else if (l.kind === 'notes') {
      if (state !== 'name' && state !== 'notes') report.odd.push({ page: l.page, what: `"${l.text}" after ${cur?.code ?? state}`, text: l.text });
      aside.push(l.text);
      state = 'notes';
    } else if (l.kind === 'head' && !(HEAD.test(l.text) || cur)) {
      addNote(sub.notes, l); // "Courses in German are offered through …", in bold
      state = 'notes';
    } else if (l.kind === 'head') {
      const m = HEAD.exec(l.text);
      if (!m || !sub) {
        report.unread.push({ page: l.page, text: l.text });
        cur = null;
        state = 'skip';
      } else {
        report.headers++;
        if (sub.code && sub.code !== m[1]) {
          report.odd.push({ page: l.page, what: `a ${m[1]} course under ${sub.code}`, text: l.text });
          subjects.push((sub = { name: null, code: m[1], notes: [], courses: [] }));
        }
        sub.code = m[1];
        cur = { code: m[1] + m[2], subject: m[1], number: m[2], comp: m[3] ?? null, units: Number(m[4]), printed: m[4], id: null, title: '', d: [], x: [], page: l.page };
        sub.courses.push(cur);
        state = 'title';
      }
    } else if (state === 'title' && (l.kind === 'title' || (l.kind === 'text' && !cur.title))) cur.title = cur.title ? glue(cur.title, l.text, prev) : l.text; // (three titles are in roman)
    else if (cur && (state === 'title' || state === 'body') && (l.kind === 'text' || l.kind === 'small')) {
      const small = l.kind === 'small';
      const list = small ? cur.x : cur.d;
      const first = state === 'title' || prev.kind !== l.kind;
      state = 'body';
      const space = prev.page === l.page && prev.col === l.col ? l.top - prev.top : 0;
      if (space > 11.5) report.odd.push({ page: l.page, what: `a gap in ${cur.code}`, text: l.text });
      if (small ? l.in > 5 || !list.length : first || broken(l)) list.push(l.text);
      else goOn(list, l);
      if (small && first && l.in < 5) report.odd.push({ page: l.page, what: `${cur.code}'s requisites start at the margin`, text: l.text });
      if (!small && l.in > 5) report.odd.push({ page: l.page, what: `an indent in ${cur.code}`, text: l.text });
    } else if (state === 'name' || state === 'notes') {
      addNote(sub.notes, l);
      state = 'notes';
    } else report.odd.push({ page: l.page, what: `${l.kind} after ${state}`, text: l.text });
    prev = l;
  }
  const all = subjects.flatMap((s) => s.courses);
  for (const s of subjects) aside.push(...dropPeople(s.notes));
  const noteText = (n) => [n.mark && /\d/.test(n.mark) ? `${n.mark}.` : n.mark ?? '', n.text];
  const kept = subjects.flatMap((s) => [s.name ?? '', ...s.notes.flatMap(noteText), ...s.courses.flatMap((c) => [c.subject, c.number, c.comp ?? '', c.printed, c.title, ...c.d, ...c.x])]);
  report.ink = { pages: ink(lines.flatMap((l) => l.runs.map((r) => r.text))), read: ink([...kept, ...aside]) + dropped };
  report.outside = outside;
  report.list = subjectsListed(pages[book.from - 2]?.runs ?? []);

  // As the later calendars have it: when a course is offered ends its description (Word started a line for it), a
  // list inside a note goes by how deep it is, and quotation marks are straight.
  const plain = (t) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  for (const s of subjects) {
    if (s.name) s.name = plain(s.name);
    for (const n of s.notes) Object.assign(n, { left: n.depth ?? -1, text: plain(n.text) });
  }
  for (const c of all) {
    if (c.d.length > 1 && /^\[Offered: [^\]]*\]$/.test(c.d.at(-1))) c.d.push(`${c.d.splice(-2).join(' ')}`);
    Object.assign(c, { title: plain(c.title), d: c.d.map(plain), x: c.x.map(plain) });
  }
  return { subjects, report };

  /**
   * A line of a subject's notes: a numbered item with its text beside the number, another line of it, a paragraph
   * inside it (its first line further in, or a line the book broke), or a plain paragraph after or outside the list.
   */
  function addNote(notes, l) {
    const seen = l.runs.filter((r) => r.n);
    const m = MARK.exec(seen[0].text.trim());
    if (m) {
      notes.push({ mark: m[1].replace('.', ''), depth: Math.max(0, Math.round(l.in / 8.5)), left: l.in + seen[1].left - seen[0].left, text: spaced(l.runs.slice(l.runs.indexOf(seen[0]) + 1)) });
      return;
    }
    const item = notes.at(-1);
    if (!item || state !== 'notes' || prev.kind === 'notes') {
      notes.push({ mark: null, left: 0, text: l.text });
      return;
    }
    const by = l.in - item.left;
    const para = item.text.split('\n').at(-1);
    const ends = /[.:!?)"”]$/.test(para) && !/^\p{Ll}/u.test(l.text);
    if (item.mark && by < -2) {
      // Out of a list inside an item: at that item's own margin again, or a paragraph's few points in from it.
      const outer = notes.findLast((n) => n.mark && n.left < item.left - 2 && l.in - n.left > -2 && l.in - n.left < 7);
      notes.push({ mark: null, depth: outer?.depth, left: outer?.left ?? 0, text: l.text });
    } else if ((by > 2.5 && by < 11) || (by <= 2.5 && ((broken(l) && ends) || /^\([a-z]\) /.test(l.text) || (LISTED.test(l.text) && LISTED.test(para))))) {
      if (item.mark || item.left) item.text += `\n${l.text}`;
      else notes.push({ mark: null, left: 0, text: l.text });
    } else item.text = glue(item.text, l.text, prev);
  }
}

/**
 * Checks what was read against the book itself (every letter kept, the subjects its own list names, each subject's
 * courses in order) and against the years uwloo already has, the nearest first ([{term, titles: Map code → title}]):
 * with no course IDs, it's the titles that say each header went with its own course.
 * → {problems: [what's wrong], near: [{term, both, same, off: [codes]}]}
 */
export function checkBook({ subjects, report }, years = []) {
  const all = subjects.flatMap((s) => s.courses);
  const problems = [];
  const list = (codes) => codes.join(', ');
  for (const u of report.unread) problems.push(`page ${u.page}: a header it couldn't read: ${u.text}`);
  for (const o of report.odd) problems.push(`page ${o.page}: ${o.what}: ${o.text}`);
  if (report.ink.pages !== report.ink.read) problems.push(`${report.ink.pages} characters in the columns, but ${report.ink.read} read`);
  const codes = new Set(subjects.map((s) => s.code).filter(Boolean));
  const missed = [...report.list.keys()].filter((c) => !codes.has(c));
  const extra = [...codes].filter((c) => !report.list.has(c));
  if (missed.length) problems.push(`in the chapter's list of subjects, but not read: ${list(missed)}`);
  if (extra.length) problems.push(`read, but not in the chapter's list of subjects: ${list(extra)}`);
  const place = (c) => [Number(/^\d+/.exec(c.number)[0]), c.number.replace(/^\d+/, '')];
  const after = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);
  const early = subjects.flatMap((s) => s.courses.filter((c, i) => i && after(place(s.courses[i - 1]), place(c))));
  if (early.length) problems.push(`out of order: ${list(early.map((c) => c.code))}`);
  const bare = all.filter((c) => !c.title);
  if (bare.length) problems.push(`no title: ${list(bare.map((c) => c.code))}`);
  const inside = all.filter((c) => [c.title, ...c.d, ...c.x].some((t) => /[A-Z]{2,8} \d{1,3}[A-Z]{0,3} [A-Z]{3}(?:,[A-Z]{3})* \d\.\d/.test(t)));
  if (inside.length) problems.push(`another course's header inside: ${list(inside.map((c) => c.code))}`);
  const near = years.map(({ term, titles }) => {
    const both = all.filter((c) => titles.get(c.code));
    const off = both.filter((c) => titleKey(titles.get(c.code)) !== titleKey(c.title)).map((c) => c.code);
    return { term, both: both.length, same: both.length - off.length, off };
  });
  const n = near.find((x) => x.both > 50);
  if (n && n.off.length > 0.1 * n.both) problems.push(`${n.off.length} of ${n.both} titles differ from ${n.term}'s: ${list(n.off.slice(0, 12))}`);
  return { problems, near };
}

/** The calendar year a printed chapter made on a day ("2007-02-05") is for: the one that starts next. */
export const bookYear = (day) => Number(day.slice(0, 4)) + (Number(day.slice(5, 7)) >= 9 ? 1 : 0);
