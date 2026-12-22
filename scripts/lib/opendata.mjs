// UW Open Data API v3 (https://openapi.data.uwaterloo.ca/api-docs). Free key, sent as x-api-key.
// Used for the machine-readable side of what classes.uwaterloo.ca and Quest show to people:
//   GET /Courses/{term}                          every course row for a term (courseId ↔ subject/number, faculty)
//   GET /ClassSchedules/{term}                   courseIds with at least one scheduled class that term
//   GET /ClassSchedules/{term}/{subject}/{num}   sections, seats and meeting times for one course
//   GET /ImportantDates                          every term's dates: classes begin, drop deadlines, holidays, exams
//   GET /ExamSchedules/{term}                    final exams, once the Registrar publishes them
// Quest data reaches Open Data within ~48 hours. Instructor names and rooms are withheld for privacy.
import { sectionConsent } from './consent.mjs';
import { ageDays, getJson, HttpError, pool, readCache, SkipError, writeCache } from './http.mjs';

export const OPENDATA_BASE = process.env.OPENDATA_BASE ?? 'https://openapi.data.uwaterloo.ca/v3';
const KEY = process.env.UW_API_KEY ?? '';
export const CACHE = '.cache/opendata';
const CONCURRENCY = Number(process.env.OPENDATA_CONCURRENCY ?? 3);

export const enabled = () => Boolean(KEY);

export async function od(path, opts = {}) {
  try {
    return await getJson(`${OPENDATA_BASE}/${path}`, { ...opts, headers: { 'x-api-key': KEY } });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return null; // Open Data's "no data"
    throw err;
  }
}

const codeOf = (r) => `${String(r.subjectCode ?? '').trim()}${String(r.catalogNumber ?? '').trim()}`.toUpperCase();

/**
 * Which courses ran in each term. Past terms are cached forever.
 * Returns { terms: {[term]: {published, offered:Set}}, faculty: Map(code → group), rows: {[term]: rows} }
 */
export async function loadOfferings(terms, currentTerm) {
  const out = { terms: {}, faculty: new Map(), rows: {} };
  for (const term of terms) {
    const path = `${CACHE}/offerings-${term}.json`;
    let hit = await readCache(path);
    // A past term is fetched once, unless its class schedule came back empty: that's a failed read, not a term
    // where nothing ran, so it's asked again.
    const frozen = Number(term) < Number(currentTerm) && hit?.scheduled?.length > 0;
    if (!hit || (!frozen && ageDays(hit.fetchedAt) > 0.5)) {
      try {
        const rows = (await od(`Courses/${term}`)) ?? [];
        const scheduled = (await od(`ClassSchedules/${term}`)) ?? [];
        hit = {
          fetchedAt: new Date().toISOString(),
          rows: rows.map((r) => ({
            id: String(r.courseId),
            subject: String(r.subjectCode ?? '').trim(),
            number: String(r.catalogNumber ?? '').trim(),
            group: r.associatedAcademicGroupCode ?? null,
            career: r.associatedAcademicCareer ?? null,
          })),
          scheduled: scheduled.map(String),
        };
        await writeCache(path, hit);
      } catch (err) {
        console.warn(`! Open Data ${term}: ${err.message}${hit ? ' (using cached copy)' : ''}`);
        if (!hit) continue;
      }
    }
    const scheduled = new Set(hit.scheduled);
    const offered = new Set();
    for (const r of hit.rows) {
      const code = codeOf({ subjectCode: r.subject, catalogNumber: r.number });
      if (r.group) out.faculty.set(code, r.group);
      if (scheduled.has(r.id)) offered.add(code);
    }
    out.terms[term] = { published: scheduled.size > 0, offered };
    out.rows[term] = hit.rows.filter((r) => scheduled.has(r.id));
    console.log(`Open Data ${term}: ${hit.rows.length} courses, ${offered.size} scheduled`);
  }
  return out;
}

/** Read once a day: a fresh copy, or the last one if Open Data fails (or [] if there's none). */
async function daily(path, file, label, opts) {
  const hit = await readCache(file);
  if (hit && ageDays(hit.fetchedAt) < 0.8) return hit.data;
  try {
    const data = (await od(path, opts)) ?? [];
    await writeCache(file, { fetchedAt: new Date().toISOString(), data });
    return data;
  } catch (err) {
    console.warn(`! Open Data ${label}: ${err.message}${hit ? ' (using cached copy)' : ''}`);
    return hit?.data ?? [];
  }
}
/** Every term's important dates (ImportantDates): [{name, importantDateType, description, audiences, details}]. */
export const loadImportantDates = () => daily('ImportantDates', `${CACHE}/important-dates.json`, 'important dates');
/** A term's final exams (ExamSchedules/{term}): [{examDisplayName, sections, day, examWindowStartDate,
 *  examWindowStartTime, examDuration, location, isOnlineDescription, notes, termCode}], or [] before they're out.
 *  Asked once, not five times: it answers 500 until there's a schedule. */
export const loadExams = (term) => daily(`ExamSchedules/${term}`, `${CACHE}/exams-${term}.json`, `exams ${term}`, { retries: 1 });

const DAY_NAMES = ['M', 'T', 'W', 'Th', 'F', 'Sa', 'Su'];

function hhmm(s) {
  const m = /(\d{1,2}):(\d{2})/.exec(String(s ?? '').split('T').pop());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

function days(meeting) {
  const week = String(meeting.classMeetingWeekPatternCode ?? '').trim();
  if (/^[YN]{5,7}$/i.test(week)) return [...week].map((c, i) => (c.toUpperCase() === 'Y' ? DAY_NAMES[i] : '')).join('');
  return String(meeting.classMeetingDayPatternCode ?? '').trim();
}

/** One Open Data class → the compact shape the pages render. */
export function toSection(c) {
  const meets = (c.scheduleData ?? []).map((m) => {
    const start = String(m.scheduleStartDate ?? '').slice(0, 10);
    const end = String(m.scheduleEndDate ?? '').slice(0, 10);
    const room = String(m.locationName ?? '').trim();
    return {
      days: days(m),
      start: hhmm(m.classMeetingStartTime),
      end: hhmm(m.classMeetingEndTime),
      date: start && start === end ? start : null,
      // For the schedule planner (uwloo.ca/timetable): the weeks it meets, and a room when Open Data gives one
      // (it usually gives only the campus, "UW U").
      from: start || null,
      to: end || null,
      room: /^[A-Z0-9]{1,5}\s+\S*\d/.test(room) ? room : null,
    };
  });
  const assoc = Number.parseInt(c.associatedClassCode, 10);
  return {
    cls: c.classNumber ?? null,
    comp: String(c.courseComponent ?? '').trim(),
    sec: String(c.classSection ?? '').padStart(3, '0'),
    cap: Number.isFinite(Number(c.maxEnrollmentCapacity)) ? Number(c.maxEnrollmentCapacity) : null,
    enrl: Number.isFinite(Number(c.enrolledStudents)) ? Number(c.enrolledStudents) : null,
    // Which lecture a tutorial or lab goes with: the same number, or 99 for any.
    assoc: Number.isFinite(assoc) ? assoc : null,
    // This section's own setting ('D' department, 'I' instructor, 'N' none), which overrides the course's.
    con: sectionConsent(c.enrollConsentCode, c.enrollConsentDescription),
    dropCon: sectionConsent(c.dropConsentCode, c.dropConsentDescription),
    meets: meets.filter((m) => m.start || m.days || m.date),
  };
}

const COMP_ORDER = ['LEC', 'SEM', 'STU', 'LAB', 'TUT', 'TST', 'PRA', 'CLN', 'RDG', 'ESS', 'PRJ', 'WRK', 'FLD', 'DIS', 'OLN'];
const compRank = (c) => (COMP_ORDER.indexOf(c) + 1 || 99);

/** When each term's sections were read from Open Data (for "seats as of"). */
export const sectionsAsOf = {};

const DAY = 86_400_000;
/**
 * Whether students are still moving in and out of a term's classes: before it starts, and for five weeks from
 * the first of its first month (Waterloo's add period is about two weeks, drops run a little longer). After
 * that its seats barely change.
 */
export function enrolling(term, now = new Date()) {
  const t = Number(term);
  const start = Date.UTC(1900 + Math.floor(t / 10), (t % 10) - 1, 1);
  return now.getTime() < start + 35 * DAY;
}

/**
 * Sections for every undergrad and grad course that's scheduled in `term` and has a page on the site. Read
 * daily (cached ~20 h) while the term is enrolling, weekly after. A read cut short (out of network time, or
 * Open Data down) keeps the previous copy for the courses it didn't reach, and is read in full next build.
 */
export async function loadSections(term, offerings, known, now = new Date()) {
  const seen = new Set();
  const rows = (offerings.rows[term] ?? []).filter((r) => {
    const code = codeOf({ subjectCode: r.subject, catalogNumber: r.number });
    if (!known.has(code) || seen.has(code)) return false;
    seen.add(code);
    return true;
  });
  const path = `${CACHE}/sections3-${term}.json`; // 3: with each section's consent (2: assoc and meeting dates)
  // The first build after a change like that reads every course again; the last copy still stands in for any it
  // doesn't reach.
  const before = (await readCache(path)) ? null : await readCache(`${CACHE}/sections2-${term}.json`);
  const hit = before ? { ...before, partial: true } : await readCache(path);
  const maxAge = enrolling(term, now) ? 0.8 : 7;
  // (Age by the same clock that says whether the term is enrolling, not by the machine's.)
  if (hit && !hit.partial && ageDays(hit.fetchedAt, now.getTime()) < maxAge) {
    console.log(`Sections ${term}: cached (${Object.keys(hit.data).length} courses)`);
    sectionsAsOf[term] = hit.fetchedAt;
    return hit.data;
  }
  // By row, whichever answer comes first: the same term always makes the same file.
  const got = new Array(rows.length);
  let failed = 0;
  let skipped = 0;
  await pool(
    rows,
    CONCURRENCY,
    async (r, i) => {
      try {
        const classes = await od(`ClassSchedules/${term}/${encodeURIComponent(r.subject)}/${encodeURIComponent(r.number)}`);
        got[i] = classes?.length ? classes.map(toSection).sort((a, b) => compRank(a.comp) - compRank(b.comp) || a.sec.localeCompare(b.sec)) : null;
      } catch (err) {
        if (err instanceof SkipError) {
          skipped++;
          return;
        }
        failed++;
        if (failed <= 5) console.warn(`  ! sections ${term} ${r.subject} ${r.number}: ${err.message}`);
      }
    },
    `sections ${term}`,
    500,
  );
  if (failed > rows.length * 0.25 && hit) {
    console.warn(`! sections ${term}: ${failed} failures, keeping previous snapshot`);
    sectionsAsOf[term] = hit.fetchedAt;
    return hit.data;
  }
  const data = {};
  rows.forEach((r, i) => {
    const code = codeOf({ subjectCode: r.subject, catalogNumber: r.number });
    if (got[i]) data[code] = got[i];
    else if (got[i] === undefined && skipped && hit?.data?.[code]) data[code] = hit.data[code];
  });
  if (skipped) {
    // Seats "as of" the older read, since some of them are; and read in full next build.
    const asOf = hit?.fetchedAt ?? new Date().toISOString();
    console.warn(`! sections ${term}: ${skipped} not read (out of network time or Open Data down)${hit ? '; previous copy kept for those' : ''}`);
    await writeCache(path, { fetchedAt: asOf, data, partial: true });
    sectionsAsOf[term] = asOf;
    return data;
  }
  const fetchedAt = new Date().toISOString();
  await writeCache(path, { fetchedAt, data });
  sectionsAsOf[term] = fetchedAt;
  return data;
}

/** Open Data academic group → faculty key used for colour. Affiliated colleges teach Arts subjects. */
export const FACULTY = {
  MAT: 'mat', ENG: 'eng', ART: 'art', REN: 'art', CGC: 'art', STJ: 'art', STP: 'art', THL: 'art', UCOL: 'art',
  ENV: 'env', AHS: 'hea', HEA: 'hea', HLTH: 'hea', SCI: 'sci',
};
export const FACULTY_NAMES = { mat: 'Mathematics', eng: 'Engineering', art: 'Arts', env: 'Environment', hea: 'Health', sci: 'Science' };
