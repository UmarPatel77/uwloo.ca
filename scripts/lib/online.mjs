// Which classes are online, and the mark that says so wherever a class is shown: a course's page, a term's list, the
// Timetable, Pathways (style.css, .onl).
//
// The Schedule of Classes says it for the terms it has, in "Camp Loc": who offers a class and where it's taught
// (https://uwaterloo.ca/registrar/registering-courses/understanding-schedule-classes). ONLN is an online course; BLND
// is one that's part online, and there the second word says which part: AFM 112's lecture is "BLND ONLINE" and its
// tutorials "BLND U" ("Lecture is online, tutorial and midterm are in person").
//
// It still answers for terms long over, back to 2004, and scripts/online.mjs reads each of them once into data/online.
// Before Winter 2010 online classes were Distance Education: "DE ONLINE", and earlier "DE WEB" and "DE HOME", which
// are marked as that. In Fall 2020, Winter 2021 and Spring 2021 most of Waterloo was "ONLN ONLINE", with numbers of
// their own (LEC 041, TUT 141); in Spring 2020 classes kept the numbers they had.
//
// For a term that isn't read yet, a class's number says it too: 081 is the Centre for Extended Learning's.
import { readdir, readFile } from 'node:fs/promises';

export const ONLINE_DIR = 'data/online';

const words = (loc) => {
  const [camp = '', at = ''] = String(loc ?? '').trim().split(/\s+/);
  return {
    // (MULTIMODAL: Renison's social work, "online study and mandatory" days on campus.)
    blended: /^BLND/.test(camp) || at === 'MULTIMODAL',
    online: /^ONLN/.test(camp),
    distance: /^DE[A-Z]?$/.test(camp) || at === 'WLUDE',
    // (UWWEB and WLUOC, Laurier's, are from before there was an ONLN.)
    there: /^(?:ONLINE|UWWEB|WLUOC)$/.test(at),
  };
};

/** A class as a way to take its course, from its Camp Loc: 'online', 'part' (some of it's in person), 'distance' or ''. */
export function deliveryOf(loc) {
  const w = words(loc);
  return w.blended ? 'part' : w.online || w.there ? 'online' : w.distance ? 'distance' : '';
}

/**
 * Each of one course's classes in a term by itself, [{loc}] → Map(class → 'online', 'part' or ''). Where a part-online
 * course lists its online classes apart from its in-person ones, each is what it is; where it doesn't, each is part online.
 */
export function onlineIn(list) {
  const blended = list.map((s) => words(s.loc)).filter((w) => w.blended);
  const apart = blended.some((w) => w.there) && blended.some((w) => !w.there);
  return new Map(
    list.map((s) => {
      const w = words(s.loc);
      return [s, w.blended && apart ? (w.there ? 'online' : '') : deliveryOf(s.loc)];
    }),
  );
}

const FIRST = 1095; // Spring 2009, the first "DE ONLINE"
/** A past class from its number ("LEC 081") and its term: 'online', 'distance' or ''. */
export const onlineBy = (sec, term) => (/(?:^|\s)08\d$/.test(String(sec)) ? (Number(term) >= FIRST ? 'online' : 'distance') : '');

const KINDS = { o: 'online', p: 'part', d: 'distance', n: '' };
/** A kind as the files write it: 'online' → 'o'. */
export const KEYS = { online: 'o', part: 'p', distance: 'd', '': '' };
/** data/online → Map term → Map("CS135 LEC 041" → 'online', 'part', 'distance', or '' for one that isn't what its number says). */
export async function loadOnline(dir = ONLINE_DIR) {
  const out = new Map();
  for (const f of (await readdir(dir).catch(() => [])).filter((x) => /^\d{4}\.json$/.test(x)).sort()) {
    const doc = JSON.parse(await readFile(`${dir}/${f}`, 'utf8'));
    const by = new Map();
    for (const [code, c] of Object.entries(doc.courses)) for (const [k, secs] of Object.entries(c)) for (const sec of secs) by.set(`${code} ${sec}`, KINDS[k]);
    out.set(doc.term, by);
  }
  return out;
}
/**
 * What a past class was, as (code, term, 'LEC 041', row?) → kind: the listing's word where uwloo has read that term (a
 * row of a term read whole has it; read: loadOnline's; listings: data/classes, the terms around now), or its number's.
 */
export function pastOnline({ read = new Map(), listings = new Map() } = {}) {
  return (code, term, sec, row = null) => {
    if (row?.length > 6) return KINDS[row[6]] ?? '';
    const here = listings.get(term)?.courses[code]?.s.find((x) => x[0] === sec);
    return here ? deliveryOf(here[2]) : (read.get(term)?.get(`${code} ${sec}`) ?? onlineBy(sec, term));
  };
}

export const ONLINE = { online: 'Online', part: 'Part online', distance: 'Distance ed' };
/** The mark, or '' for a class that has none. (An online one's is a solid box: it's the one people look for.) */
export const onlineTag = (kind) => (ONLINE[kind] ? `<i class="onl${kind === 'online' ? '' : ' part'}">${ONLINE[kind]}</i>` : '');
/** The same, for words written by coursefacts.mjs's whenText (and escaped since): "MWF 8:30–9:20 am or online". */
export const tagOnline = (html) => html.replace(/\b(?:part online|online|by distance)\b/gi, (x) => onlineTag(/^part/i.test(x) ? 'part' : /^by/i.test(x) ? 'distance' : 'online'));
