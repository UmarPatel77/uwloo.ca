// What Waterloo's public Schedule of Classes (classes.uwaterloo.ca) says about a term's classes that no other source
// uwloo reads does, all of it true for that term only:
//   the class note      "Department consent required. Email …", "Students must enroll in the co-requisite lab, PHYS 391L"
//   Held With           PSCI 424 PRA 001 and GA 400 LEC 001 are one class this term, though the calendar lists two courses
//   reserved seats      "Math students 50 of 50": why a class with room can still turn you away
//   the topic           what this section of a special topics course is about
//   associated classes  which lecture a tutorial goes with (Open Data gives 0 for every section)
// Pure functions, unit-tested; scripts/classes.mjs reads the pages into data/classes/{term}.json, and builds read that.
// The listing itself has no instructors or rooms.
import { readdir, readFile } from 'node:fs/promises';
import { decode } from './links.mjs';
import { esc, linkCodes } from './requisites.mjs';

export const CLASSES_DIR = 'data/classes';
export const SOC = 'https://classes.uwaterloo.ca/cgi-bin/cgiwrap/infocour/salook.pl';
export const socUrl = (term, subject, { grad = false, number = '' } = {}) => `${SOC}?level=${grad ? 'grad' : 'under'}&sess=${term}&subject=${subject}${number ? `&cournum=${number}` : ''}`;

// ---------------- reading a page ----------------

const text = (html) => decode(String(html ?? '').replace(/&nbsp;?/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' '));
const flat = (html) => text(html).replace(/\s+/g, ' ').trim();
const int = (s) => (/^\d+$/.test(s) ? Number(s) : null);
const secName = (s) => {
  const m = /^([A-Z]{3})\s+(\w+)$/.exec(s);
  return m ? `${m[1]} ${m[2].padStart(3, '0')}` : null;
};
const ANY = 99;
/** The listing writes 9999 for "goes with any"; uwloo's planner knows that as 99. */
const assocOf = (s) => (s === '9999' ? ANY : int(s));

/** The term's subjects, from the search form (under.html or grad.html): [{terms}, {subjects}]. */
export function parseForm(html) {
  const values = [...String(html ?? '').matchAll(/<option\s+value="([^"]+)"/gi)].map((m) => m[1].trim());
  return { terms: values.filter((v) => /^\d{4}$/.test(v)), subjects: values.filter((v) => /^[A-Z]{2,8}$/.test(v)) };
}

/** "Sorry, but your query had no matches.": a subject with no classes at this level this term. */
export const isEmpty = (html) => /your query had no matches/i.test(html);

/**
 * One subject's listing → [{code, title, units, notes: [text], sections: [{cls, sec, loc, assoc, rel, cap, enrl, when,
 * held, topic, reserves, off}]}]. sec: "LEC 001"; assoc: 99 for any; rel: section numbers Quest adds with this one;
 * held: ["GA400 LEC 001"]; reserves: [[who, seats held, taken]]; off: 'cancelled' or 'closed'.
 */
export function parseListing(html) {
  const out = [];
  let course = null;
  let sec = null;
  for (const [row] of String(html ?? '').matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (!cells.length) continue;
    const c = cells.map(flat);
    const all = c.join(' ').replace(/\s+/g, ' ').trim();
    if (c.length === 4 && /^[A-Z]{2,8}$/.test(c[0]) && /^\d[\dA-Z]{0,6}$/.test(c[1])) {
      course = { code: c[0] + c[1], title: c[3], units: Number.isFinite(Number.parseFloat(c[2])) ? Number.parseFloat(c[2]) : null, notes: [], sections: [] };
      out.push(course);
      sec = null;
      continue;
    }
    if (!course) continue;
    const note = /^Notes:\s*(.+)$/.exec(all);
    if (note) {
      course.notes.push(note[1]);
      continue;
    }
    if (c.length >= 11 && /^\d{4,5}$/.test(c[0]) && secName(c[1])) {
      sec = { cls: Number(c[0]), sec: secName(c[1]), loc: c[2], assoc: assocOf(c[3]), rel: [c[4], c[5]].filter((x) => /^\d+$/.test(x)), cap: int(c[6]), enrl: int(c[7]), when: [text(cells[10]).replace(/[^\S\n]+/g, ' ').trim()].filter(Boolean), held: [], topic: '', reserves: [], off: '' };
      course.sections.push(sec);
      continue;
    }
    if (!sec) continue;
    if (/\bCancelled Section\b/i.test(all)) sec.off = 'cancelled';
    else if (/\bClosed Section\b/i.test(all)) sec.off ||= 'closed';
    const held = /^Held With:\s*([A-Z]{2,8})\s+(\w+)\s+([A-Z]{3})\s+(\w+)/.exec(c[0]);
    const reserve = /^Reserve:\s*(.+)$/.exec(c[0]);
    const topic = /^Topic:\s*(.+)$/.exec(c[0]);
    if (held) sec.held.push(`${held[1]}${held[2]} ${held[3]} ${held[4].padStart(3, '0')}`);
    else if (topic) sec.topic = topic[1];
    else if (reserve) sec.reserves.push([reserve[1], int(c[1] ?? ''), int(c[2] ?? '')]);
    // A class's second meeting sits at the end of whatever row comes next: its reserve's, its "Held With", or its own.
    const when = cells.slice(1).map((x) => text(x).replace(/[^\S\n]+/g, ' ').trim()).find((x) => /\d\d:\d\d-\d\d:\d\d/.test(x));
    if (when) sec.when.push(when);
  }
  // A course listed twice on a page (it isn't, but a page read twice would be) is one course.
  const seen = new Map();
  for (const x of out) {
    const first = seen.get(x.code);
    if (first) {
      for (const n of x.notes) if (!first.notes.includes(n)) first.notes.push(n);
      for (const s of x.sections) if (!first.sections.some((y) => y.cls === s.cls)) first.sections.push(s);
    } else seen.set(x.code, x);
  }
  return [...seen.values()];
}

// ---------------- meeting times ----------------

/**
 * "02:30-05:20W" → minutes after midnight. The listing writes no am or pm: nothing at Waterloo starts between
 * midnight and 8, so a start before 8 is the afternoon, and an end at or before its start is too.
 */
export function clock(range) {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(range);
  if (!m) return null;
  let start = Number(m[1]) * 60 + Number(m[2]);
  let end = Number(m[3]) * 60 + Number(m[4]);
  if (start < 480) start += 720;
  while (end <= start) end += 720;
  return end < 1440 && end - start <= 720 ? [start, end] : null;
}
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** The year is the term's: "01/11-04/12" in Winter 2027. */
const dated = (term, md) => {
  const m = /^(\d\d)\/(\d\d)$/.exec(md);
  return m ? `${1900 + Math.floor(Number(term) / 10)}-${m[1]}-${m[2]}` : null;
};
/** A section's times → opendata.toSection's meets. */
export function meetsOf(term, when) {
  const out = [];
  for (const block of when) {
    const re = /(\d\d:\d\d-\d\d:\d\d)\s*((?:Th|Su|[MTWFS])+)?(?:\s*(\d\d\/\d\d)-(\d\d\/\d\d))?/g;
    for (const m of block.matchAll(re)) {
      const t = clock(m[1]);
      if (!t) continue;
      const from = dated(term, m[3] ?? '');
      const to = dated(term, m[4] ?? '');
      const days = (m[2] ?? '').replace(/S(?!u)/g, 'Sa');
      const x = { days, start: hhmm(t[0]), end: hhmm(t[1]), date: from && from === to ? from : null, from, to, room: null };
      if (!out.some((y) => JSON.stringify(y) === JSON.stringify(x))) out.push(x);
    }
  }
  return out;
}

// ---------------- what a note says ----------------

const KINDS = [
  ['anti', /\banti-?\s?req/i],
  ['co', /\bco-?\s?req|\bshould also be enrol?led in\b|\bmust also (?:be enrol?led|enrol?l) in\b/i],
  ['pre', /\bpre-?\s?req|\bmust have completed\b|\bonly open to students who completed\b/i],
  ['perm', /\bconsent\b|\bpermission\b|\bapplication\b|\bapp form\b|\baudition required\b|\bmust apply\b/i],
];
/**
 * A class note's sentences by what they add to a course's own rules for the term: [{kind, text}], kind 'pre', 'co',
 * 'anti', 'perm' (consent, a permission number, an application, an audition) or 'drop' (consent to drop); a sentence
 * can be two of them. One about anything else (reserves, waiting lists, "Choose TUT section for Related 1") isn't in
 * the list; the note is always shown whole as well. The words stay the department's own.
 */
export function noteRules(note) {
  const out = [];
  for (const sentence of sentences(note)) {
    // One sentence can say two things ("Department consent to add; department consent to drop"). Dropping comes off
    // first, so a consent that's only for dropping doesn't read as one for getting in.
    const rest = sentence.replace(/[^;,.]*\bconsent\s+to\s+drop\b[^;,.]*/gi, '');
    if (rest !== sentence) out.push({ kind: 'drop', text: sentence });
    for (const [kind, re] of KINDS) if (re.test(rest)) out.push({ kind, text: sentence });
  }
  return out;
}
const ABBR = /\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|Dr|Prof|No|e\.g|i\.e)$/i;
/** Sentences, keeping "Jan. 8" and web addresses whole, and an address with the sentence it belongs to. */
export function sentences(note) {
  const out = [];
  let from = 0;
  const s = String(note ?? '').replace(/\s+/g, ' ').trim();
  for (const m of s.matchAll(/[.!?](?=\s+[A-Z(]|\s+https?:)/g)) {
    if (ABBR.test(s.slice(from, m.index))) continue;
    out.push(s.slice(from, m.index + 1).trim());
    from = m.index + 1;
  }
  if (s.slice(from).trim()) out.push(s.slice(from).trim());
  // "Department consent required. Email psci.ugrad@…" is one thing to do; so is a rule and its link.
  const joined = [];
  for (const x of out) {
    const last = joined.at(-1) ?? '';
    const follows = /^(?:https?:\S+$|See:? https?:|Email \S+@|Please email \S+@|For more information about this course\b)/i.test(x);
    // "BIOL 400 LEC 003: please see the instructor… Pre-req is CHEM 331": still about LEC 003, until another is named.
    const same = /\b(?:LEC|SEM|LAB|TUT|Section)s? \d{3}\b[^.:]*:/i.test(last) && !/\b(?:LECs?|SEMs?|LABs?|TUTs?|Sections?) ?\d{3}\b/i.test(x);
    if (joined.length && (follows || same)) joined[joined.length - 1] += ` ${x}`;
    else joined.push(x);
  }
  return joined;
}

const COMPS = /\b(LEC|TUT|LAB|TST|SEM|DIS|ORL|WSP|STU|PRJ|PRA)S?\b/g;
/**
 * The kinds of class a section doesn't need, from the note: "LEC 081 does not require a TUT nor a TST" → '081' →
 * ['TUT', 'TST']; "For LEC 001 only: Choose TUT section" → everything else needs no TUT. → Map section number → [kinds].
 */
export function notNeeded(notes, sections) {
  const out = new Map();
  const add = (sec, kinds) => out.set(sec, [...new Set([...(out.get(sec) ?? []), ...kinds])]);
  const nums = [...new Set(sections.map((s) => s.sec.slice(4)))];
  for (const note of notes)
    for (const s of sentences(note)) {
      const none = /\b(\d{3})\b[^.]*?\bdoes not (?:require|need)\b(.*)$/i.exec(s);
      if (none) {
        add(none[1], [...none[2].matchAll(COMPS)].map((m) => m[1]));
        continue;
      }
      const online = /\bonline section does not (?:require|need)\b(.*)$/i.exec(s);
      if (online) {
        for (const x of sections) if (/^ONLN/.test(x.loc)) add(x.sec.slice(4), [...online[1].matchAll(COMPS)].map((m) => m[1]));
        continue;
      }
      const only = /^For (?:(LEC|SEM)s?) ((?:\d{3}|and|,|LEC|SEM|\s)+) only\b(.*)$/i.exec(s);
      if (only) {
        const those = only[2].match(/\d{3}/g) ?? [];
        const kinds = [...only[3].matchAll(COMPS)].map((m) => m[1]);
        for (const n of nums) if (!those.includes(n) && sections.some((x) => x.sec === `${only[1].toUpperCase()} ${n}`)) add(n, kinds);
      }
    }
  return out;
}

// ---------------- the saved file ----------------

/**
 * Seats left that no group holds: capacity, less who's in, less what's still held for groups (The Centre's formula, on
 * "Understanding the Schedule of Classes"). null for a section with no reserves. From the listing's own numbers, all
 * read at one moment; Open Data's enrolment is from another.
 */
export function unreserved({ cap, enrl, reserves }) {
  if (!reserves?.length || cap == null || enrl == null || reserves.some(([, c, got]) => c == null || got == null)) return null;
  return Math.max(0, cap - enrl - reserves.reduce((n, [, c, got]) => n + Math.max(0, c - got), 0));
}

/**
 * A parsed course → what's kept: {t: title, n: [notes], s: [[section, class, campus, assoc, extra?]]}, extra:
 * {r: section numbers it brings, h: held with, p: topic, v: reserves, u: seats left that no group holds, x: kinds it doesn't need, o: 'cancelled' or
 * 'closed', e: [cap, enrolled, times]}. `full` keeps e, for a term Open Data doesn't have yet.
 */
export function toSaved(course, { full = false } = {}) {
  const skip = notNeeded(course.notes, course.sections);
  // A test the other lectures bring with them, and this one doesn't, isn't this one's.
  const comps = new Map(course.sections.map((s) => [s.sec.slice(4), s.sec.slice(0, 3)]));
  const main = course.sections[0]?.sec.slice(0, 3);
  const bring = (s, comp) => s.rel.some((n) => comps.get(n) === comp);
  const s = course.sections.map((x) => {
    const more = {};
    if (x.rel.length) more.r = x.rel;
    if (x.held.length) more.h = x.held;
    if (x.topic) more.p = x.topic;
    if (x.reserves.length) more.v = x.reserves;
    if (unreserved(x) != null) more.u = unreserved(x);
    const no = x.sec.startsWith(main) ? [...(skip.get(x.sec.slice(4)) ?? [])] : [];
    if (x.sec.startsWith(main) && !no.includes('TST') && !bring(x, 'TST') && course.sections.some((y) => y.sec.startsWith(main) && bring(y, 'TST'))) no.push('TST');
    if (no.length) more.x = no;
    if (x.off) more.o = x.off;
    if (full) more.e = [x.cap, x.enrl, x.when];
    return Object.keys(more).length ? [x.sec, x.cls, x.loc, x.assoc, more] : [x.sec, x.cls, x.loc, x.assoc];
  });
  return { t: course.title, ...(course.notes.length ? { n: course.notes } : {}), s };
}

/** data/classes → Map term → {read, courses: {code: saved}}. */
export async function loadClasses(dir = CLASSES_DIR) {
  const out = new Map();
  for (const f of (await readdir(dir).catch(() => [])).filter((x) => /^\d{4}\.json$/.test(x)).sort()) {
    const doc = JSON.parse(await readFile(`${dir}/${f}`, 'utf8'));
    if (doc?.courses) out.set(doc.term, doc);
  }
  return out;
}

/**
 * Whether a section is one student's own arrangement: a single seat. Not when that seat is in a bigger class held with
 * another course's (GERON 352's one seat is in HLTH 352's lecture). all: the term's sections, {CODE: [section]}.
 */
export const arranged = (s, all = {}) =>
  s.cap === 1 &&
  !(s.held ?? []).some((h) => {
    const [code, ...sec] = String(h).split(' ');
    return all[code]?.some((x) => `${x.comp} ${x.sec}` === sec.join(' ') && x.cap !== 1);
  });

/** The codes a term's listing has a class for that isn't cancelled. */
export const listedIn = (doc) => new Set(Object.entries(doc?.courses ?? {}).filter(([, c]) => c.s.some((x) => x[4]?.o !== 'cancelled')).map(([code]) => code));

/**
 * Adds what the listing knows to a term's sections (opendata.loadSections' shape), by course, section and class
 * number, so a section renumbered since isn't given another's: s.assoc, s.rel, s.no (kinds it doesn't need), s.held,
 * s.topic, s.reserves, s.free (seats no group holds), s.loc. The sections are changed in place; → how many were matched.
 */
export function addToSections(sections, doc) {
  let n = 0;
  for (const [code, list] of Object.entries(sections ?? {})) {
    const saved = doc?.courses?.[code];
    if (!saved) continue;
    const by = new Map(saved.s.map((x) => [x[0], x]));
    for (const s of list) {
      const x = by.get(`${s.comp} ${s.sec}`);
      if (!x || (s.cls != null && Number(s.cls) !== x[1])) continue;
      n++;
      const more = x[4] ?? {};
      if (!s.assoc && x[3] != null) s.assoc = x[3];
      if (more.r) s.rel = more.r;
      if (more.x) s.no = more.x;
      if (more.h) s.held = more.h;
      if (more.p) s.topic = more.p;
      if (more.v) s.reserves = more.v;
      if (more.u != null) s.free = more.u;
      if (x[2]) s.loc = x[2];
    }
  }
  return n;
}

/** A term's sections made from the listing alone (saved with `full`), for a term Open Data hasn't published. */
export function sectionsFrom(doc) {
  const out = {};
  for (const [code, c] of Object.entries(doc?.courses ?? {})) {
    const list = c.s
      .filter((x) => x[4]?.e && x[4].o !== 'cancelled')
      .map(([sec, cls, loc, assoc, m]) => ({
        cls,
        comp: sec.slice(0, 3),
        sec: sec.slice(4),
        cap: m.e[0],
        enrl: m.e[1],
        assoc,
        meets: meetsOf(doc.term, m.e[2]),
        loc,
        ...(m.r ? { rel: m.r } : {}),
        ...(m.x ? { no: m.x } : {}),
        ...(m.h ? { held: m.h } : {}),
        ...(m.p ? { topic: m.p } : {}),
        ...(m.v ? { reserves: m.v } : {}),
      }));
    if (list.length) out[code] = list;
  }
  return out;
}

// ---------------- in words ----------------

/** Text with its web and email addresses linked, and the courses it names. */
export function linkNote(note, known) {
  return String(note ?? '')
    .split(/(https?:\/\/[^\s)]+[^\s).,;]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g)
    .map((bit, i) => (i % 2 ? (bit.includes('@') ? `<a href="mailto:${esc(bit)}">${esc(bit)}</a>` : `<a href="${esc(bit)}">${esc(bit.replace(/^https?:\/\/(?:www\.)?/, ''))}</a>`) : linkCodes(bit, known)))
    .join('');
}

/** The addresses a note names, for "ask". */
export const noteEmails = (notes) => [...new Set((notes ?? []).flatMap((n) => String(n).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []))];
