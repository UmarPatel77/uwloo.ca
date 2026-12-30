// Past class schedules, from WClasses (wclasses.vercel.app, by Marcus Chan, who said uwloo could): every
// section it has of a course, Spring 2004 to early 2026, with enrolment, times and instructor. WClasses read
// them from the Registrar's Schedule of Classes. That still answers for old terms, so the terms WClasses is short of or
// wrong about are read again from there, whole (scripts/past-terms.mjs, data/terms-soc), and go over its copy.
//
// Two ways in. A course in today's catalog: its WClasses page, one request for every term at once (the
// page's data is in its __NEXT_DATA__). A course that's gone (that page says "not found"): WClasses' API,
// one request per term, only over the terms it could have run.
//
// Kept in data/schedules/{SUBJ}.json: {CS135: {v, via, read, asked?, terms: {1159: [[sec, cap, tot, time, inst, room]]}}}.
// Only a course's main sections are kept (lectures; seminars or labs when it has no lectures), to keep it small.
// A term WClasses doesn't have is unknown, not "didn't run": its scraper skipped failed reads silently.
import { readdir, readFile } from 'node:fs/promises';

export const DIR = 'data/schedules';
export const SOC_DIR = 'data/terms-soc';
export const BASE = process.env.WCLASSES ?? 'https://wclasses.vercel.app';
export const FIRST = '1045'; // Spring 2004, WClasses' first term
export const LAST = '1265'; // Spring 2026, its last
export const VERSION = 2; // 2: with building and room; anything older is read again

const pad = (n) => String(n).padStart(2, '0');
const hm = (t) => (t && Number.isFinite(t.hours) ? `${t.hours}:${pad(t.mins ?? 0)}` : '');
const DAYS = new Set(['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su']); // WClasses' own day names
/**
 * A WClasses class → [sec, cap, tot, time, instructor, room]. Its scraper sometimes read the building into
 * the days ("M W F AL" for Arts Lecture): days keep only weekdays, and a stray building fills in the room
 * when the class has none of its own.
 */
export function row(c) {
  const sec = c.section ? `${c.section.type} ${c.section.num}` : '';
  const raw = (c.time?.days ?? []).flatMap((d) => String(d).match(/Th|Sa|Su|[A-Z][a-z]*/g) ?? []);
  const days = raw.filter((d) => DAYS.has(d));
  const stray = raw.filter((d) => !DAYS.has(d)).join('');
  const time = c.time?.startTime ? `${hm(c.time.startTime)}-${hm(c.time.endTime)} ${days.join('')}`.trim() : '';
  const room = [c.buildingCode || stray, c.roomNumber].filter(Boolean).join(' ').trim();
  return [sec, Number.isFinite(c.enrolCap) ? c.enrolCap : null, Number.isFinite(c.enrolTotal) ? c.enrolTotal : null, time, (c.instructor ?? '').trim(), room];
}
const MAIN = ['LEC', 'SEM', 'LAB', 'STU', 'CLN', 'PRJ', 'RDG', 'TST'];
/** One term's classes → its main sections (lectures, or the first kind it has), as rows. */
export function mainSections(classes) {
  const rows = classes.map(row).filter((r) => r[0]);
  const kind = MAIN.find((k) => rows.some((r) => r[0].startsWith(`${k} `))) ?? rows[0]?.[0].split(' ')[0];
  return rows.filter((r) => r[0].startsWith(`${kind} `)).sort((a, b) => a[0].localeCompare(b[0]));
}

/** A WClasses course page → {terms: {1159: rows}} or null if it isn't a course page (not found, or changed). */
export function readPage(html) {
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html ?? '');
  if (!m) return null;
  let props;
  try {
    props = JSON.parse(m[1]).props?.pageProps;
  } catch {
    return null;
  }
  if (typeof props?.schedule !== 'string') return null;
  const schedule = JSON.parse(props.schedule);
  const terms = {};
  for (const [t, classes] of Object.entries(schedule)) if (Array.isArray(classes) && classes.length) terms[t] = mainSections(classes);
  return { terms };
}

/** The API's answer for one term → rows ([] when it has nothing). */
export function readApi(json, term) {
  const classes = json?.[term];
  return Array.isArray(classes) ? mainSections(classes) : [];
}

export const pageUrl = (code) => {
  const [, s, n] = /^([A-Z]+)(.+)$/.exec(code);
  return `${BASE}/course?subjectCode=${s.toLowerCase()}&catalogNumber=${encodeURIComponent(n)}`;
};
export const apiUrl = (code, term) => {
  const [, s, n] = /^([A-Z]+)(.+)$/.exec(code);
  return `${BASE}/api/get-schedule?subjectCode=${s}&catalogNumber=${encodeURIComponent(n)}&term=${term}`;
};

/** Every term code from a to b, inclusive. */
export function termsBetween(a, b) {
  const out = [];
  for (let y = Number(a.slice(1, 3)); y <= Number(b.slice(1, 3)); y++)
    for (const m of [1, 5, 9]) {
      const t = `1${pad(y)}${m}`;
      if (Number(t) >= Number(a) && Number(t) <= Number(b)) out.push(t);
    }
  return out;
}

/** data/schedules → Map(code → {terms: {term: rows}}). */
export async function loadSchedules(dir = DIR) {
  const out = new Map();
  for (const f of (await readdir(dir).catch(() => [])).filter((x) => /^[A-Z]+\.json$/.test(x))) {
    for (const [code, c] of Object.entries(JSON.parse(await readFile(`${dir}/${f}`, 'utf8')))) out.set(code, c);
  }
  return out;
}

/** data/terms-soc → Map(term → {term, read, courses: {CS135: {t: title, s: [[sec, cap, tot, time, kind?]]}}}). */
export async function loadSocTerms(dir = SOC_DIR) {
  const out = new Map();
  for (const f of (await readdir(dir).catch(() => [])).filter((x) => /^\d{4}\.json$/.test(x)).sort()) {
    const doc = JSON.parse(await readFile(`${dir}/${f}`, 'utf8'));
    out.set(doc.term, doc);
  }
  return out;
}

// Buildings with a letter that's a day too: that letter, and what's left without it.
const BUILDINGS = { MC: ['M', 'C'], ML: ['M', 'L'], BMH: ['M', 'BH'], DWE: ['W', 'DE'], STJ: ['T', 'SJ'], EIT: ['T', 'EI'], OPT: ['T', 'OP'], STP: ['T', 'SP'], TC: ['T', 'C'] };
const ORDER = ['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su'];
/**
 * The building of a class whose days WClasses misread: up to Winter 2006 a building sat right after the days in the
 * listing ("MWFMC"), and its letters that are days too were taken for them, so "MWF" in MC became "MWFM" in "C". Days
 * out of their order, or more of them than the listing has for that time, give it away; the last goes back to the
 * building.
 */
export function buildingOf(room, was, time) {
  const [bldg = '', ...rest] = String(room ?? '').split(' ');
  const [at, had = ''] = String(was ?? '').split(' ');
  const days = String(time ?? '').split(', ').map((x) => x.split(' ')).find((x) => x[0] === at)?.[1];
  const list = (had.match(/Th|Sa|Su|[MTWF]/g) ?? []).map((d) => ORDER.indexOf(d));
  const misread = list.some((d, i) => i && d <= list[i - 1]) || (days && had !== days && had.startsWith(days));
  const whole = misread && Object.keys(BUILDINGS).find((b) => BUILDINGS[b][1] === bldg && had.endsWith(BUILDINGS[b][0]));
  return whole ? [whole, ...rest].join(' ') : (room ?? '');
}

/**
 * A term read whole from the Schedule of Classes, over WClasses' copy of it: the listing's classes, numbers and times,
 * with the instructor and room WClasses has for the same class. A course the listing doesn't have didn't run. Rows get
 * a seventh part, how the class was given ('o', 'p', 'd' or '': online.mjs).
 */
export function layOver(schedules, term, courses) {
  for (const [code, e] of schedules) if (e.terms?.[term] && !courses[code]) delete e.terms[term];
  for (const [code, { s: rows }] of Object.entries(courses)) {
    const e = schedules.get(code) ?? { terms: {} };
    const left = [...(e.terms?.[term] ?? [])];
    // (Two classes could share a number: in Fall 2001 ECON 101 had LEC 001 on campus and by distance.)
    const take = (sec, cap) => {
      const i = Math.max(left.findIndex((x) => x[0] === sec && x[1] === cap), -1);
      const j = i >= 0 ? i : left.findIndex((x) => x[0] === sec);
      return j >= 0 ? left.splice(j, 1)[0] : null;
    };
    const next = rows.map(([sec, cap, tot, time, kind = '']) => {
      const was = take(sec, cap);
      return [sec, cap, tot, time, was?.[4] ?? '', was ? buildingOf(was[5], was[3], time) : '', kind];
    });
    schedules.set(code, { ...e, terms: { ...e.terms, [term]: next } });
  }
}
