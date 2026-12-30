// The two plans pictured at the top of the home page: a real timetable and a real degree, as someone here would have
// them. scripts/shots.mjs opens each in the site itself and takes its picture (site/img/home/), and the home page
// opens the same plan for someone who has none of their own yet (site/app.js).
//
// They're picked by hand, for the fun of what's in the calendar, and they hold up:
//   the timetable  a crazy term: eight math courses in three days, with everything asked of the week kept to (after 9:30,
//                  done by 6:30, Tuesdays and Thursdays off, short gaps, no full sections). Seven run back to back from
//                  9:30 to 5:20 on Monday and Wednesday and five of them on Friday; MATH 239 is online. (The other
//                  timetable that fits has it at 8:30.) No CFM course runs in Winter 2027, so MATBUS is the finance. Every
//                  section had room on 29 Dec 2026, and none of the eight needs another first, so a Computer Science major
//                  could have what they all ask for. (Not the permission, though: it's 4.0 units, and the most a term in
//                  Mathematics can be is 3.25, with an 80% average.)
//   the degree     a Computer Science (BCS) degree on co-op Sequence 2, then four more terms: 6 years, 61 courses in 40
//                  subjects, each in a season it has run in, with nothing missing before it. PD 1 comes before the first
//                  work term, PD 11 on it and PD 10 on the next, as the BCS asks. From 3A, a term's first letters spell
//                  something about its CS course, or about the term when it has none: SCALE, CLICK, CACHE, CRASH
//                  (CS 452 is Trains), STAGE (a play at Stratford), CHIPS, CRISP and, in spring, GEESE.
//
// Each term: pick eight courses that run in it, then `node scripts/shots.mjs` (README, "The pictures on the home page").

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

/** The timetable: a term and its courses, in the order they were added (which is what colours them). */
export const TIMETABLE = {
  term: '1271',
  courses: ['MATH239', 'CS453', 'STAT437', 'PMATH365', 'MATBUS470', 'CO255', 'AMATH332', 'PMATH340'],
  asks: 's=570&e=1110&off=10', // what it asks of the week, as the planner's address has it: after 9:30, done by 6:30, T and Th off
  alt: 'A Winter 2027 timetable of eight math courses with Tuesdays and Thursdays off: seven back to back from 9:30 to 5:20 on Monday and Wednesday, five on Friday and one online. Beside it are the courses and the preferences it keeps to: after 9:30 am, done by 6:30 pm, TTh off, short gaps, no full sections.',
};

const s = (...c) => ({ k: 's', c }); // a study term
const wt = (...c) => ({ k: 'c', c }); // a co-op work term

/** The degree: Pathways' own state (site/pathways/engine.js, cleanState), and the course picked in its grid. */
export const DEGREE = {
  state: {
    v: 1,
    wt: 1,
    rv: 1,
    start: '1269',
    rows: [
      s('CS135', 'MATH135', 'MATH137', 'GER230', 'PACS101'), // Fall 2026, 1A
      s('CS136', 'CS136L', 'MATH136', 'MATH138', 'COMMST223', 'MUSIC240', 'PD1'), // Winter 2027, 1B
      wt('PD11'),
      s('CS245', 'CS246', 'MATH239', 'STAT230', 'MEDVL252'), // Fall 2027, 2A
      s('CS240', 'CS241', 'CS251', 'STAT231', 'CLAS202'), // Winter 2028, 2B
      wt('PD10'),
      s('SCI206', 'CS341', 'AMATH390', 'LAT101', 'EASIA262R'), // Fall 2028, 3A
      wt('PD4'),
      s('CS449', 'LS351', 'ITALST265', 'CS349', 'KOREA101R'), // Spring 2029, 3B
      wt('PD7'),
      s('CS350', 'ASL101R', 'CS370', 'HIST216', 'ERS102'), // Winter 2030, 4A
      wt(),
      wt(),
      s('CS452', 'REES230', 'AVIA270', 'SI231R', 'HLTH218'), // Winter 2031, 4B
      s('SDS150R', 'THPERF364', 'ANTH241', 'GSJ309', 'EARTH270'), // Spring 2031, 5A
      s('CS486', 'HUMSC101', 'INTEG240', 'PHIL120J', 'SPAN150'), // Fall 2031, 5B
      s('CS488', 'RCS280', 'INDG318', 'SRF211', 'PHIL125'), // Winter 2032, 6A
      s('GEOG219', 'ENGL208B', 'ENVS210', 'STV205', 'ENBUS315'), // Spring 2032, 6B
    ],
    plans: ['h-computer-science-bcs', 'degree-reqs-bcs'],
    pre: [{ x: 'AP:psychology' }],
    ticked: [],
    cut: -1,
    dir: 'Minor',
  },
  pick: 'CS350',
  alt: 'A six-year Computer Science degree in Pathways, Fall 2026 to Spring 2032, a term to a row with its co-op work terms. CS 350 is picked, with lines from the courses it needs and to the ones that need it.',
};

/** Pathways' address for a state, as its Copy link writes it. */
export const pathwaysHash = (state) => Buffer.from(JSON.stringify(state), 'utf8').toString('base64url');
/** A timetable as the planner saves it (site/timetable/planner.js, save), and its address. */
export const savedTimetable = ({ courses, asks }) => `c=${courses.join(',')}${asks ? `&${asks}` : ''}`;
export const timetableQuery = (t) => `?t=${t.term}&${savedTimetable(t)}`;

/**
 * Where each picture takes someone with no plan here yet: the plan it shows. terms: the planner's own list ([{term}]);
 * once the pictured term has left it, the timetable's is only the planner.
 */
export const exampleLinks = (terms = []) => ({
  timetable: terms.some((t) => t.term === TIMETABLE.term) ? `/timetable/${timetableQuery(TIMETABLE)}` : '/timetable/',
  pathways: `/pathways/#${pathwaysHash(DEGREE.state)}`,
});

/** A WebP's width and height, from its first bytes. */
export function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') return { w: (b.readUInt32LE(21) & 0x3fff) + 1, h: ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1 };
  if (kind === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  return null;
}

/**
 * The two pictures for homePage(): what each is of, where it goes, and its files with their sizes ({day, night}, each
 * {wide, phone}). A tool with a file missing is left out. terms: the planner's ([{term}]).
 */
export function homeShots(terms = [], dir = new URL('../../site/img/home/', import.meta.url)) {
  const file = (name) => {
    const at = new URL(`${name}.webp`, dir);
    if (!existsSync(at)) return null;
    const bytes = readFileSync(at);
    const size = webpSize(bytes);
    // (The address changes when the picture does, so nobody is shown an old one.)
    return size && { src: `/img/home/${name}.webp?v=${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}`, ...size };
  };
  const links = exampleLinks(terms);
  return [
    { tool: 'timetable', name: 'Timetable', says: 'finds every schedule that fits.', alt: TIMETABLE.alt },
    { tool: 'pathways', name: 'Pathways', says: 'shows what’s left in your degree.', alt: DEGREE.alt },
  ]
    .map((x) => ({
      ...x,
      href: `/${x.tool}/`,
      eg: links[x.tool],
      ...Object.fromEntries(['day', 'night'].map((when) => [when, { wide: file(`${x.tool}-${when}`), phone: file(`${x.tool}-phone-${when}`) }])),
    }))
    .filter((x) => x.day.wide && x.day.phone && x.night.wide && x.night.phone);
}
