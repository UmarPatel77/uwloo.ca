// Permission to enrol: which courses need the department's or the instructor's consent, and who to ask.
//
// Three places say so, and they answer different questions:
//   the calendar     (Kuali, 2024–25 on; the older calendars' "Department Consent Required" line): the course's rule,
//                    every time it runs, until a new calendar changes it
//   Open Data        each section's own setting for a term, which overrides the course's ("Overrides Course level
//                    information if different"): the current and next terms
//   the class note   (scripts/lib/classes.mjs): the term's own words, often with a date or an address ("Instructor
//                    consent after Jan 15", "Email psci.ugrad@uwaterloo.ca")
// A course page shows the calendar's rule first, then whatever is true for one term only, tagged with that term.
import { esc } from './requisites.mjs';
import { termName } from './terms.mjs';

// ---------------- reading it ----------------

const KUALI = { departmentConsent: 'D', instructorConsent: 'I' };
/** A Kuali course record → {add, drop}: 'D' department, 'I' instructor, '' neither. */
export const calendarConsent = (d) => ({ add: KUALI[d?.specialConsentRequiredToAdd] ?? '', drop: KUALI[d?.specialConsentRequiredToDrop] ?? '' });

/** An older calendar's notes → the same (they never say anything about dropping). */
export function notesConsent(notes) {
  const has = (re) => (notes ?? []).some((n) => re.test(n));
  return { add: has(/^\W*department consent required\W*$/i) ? 'D' : has(/^\W*instructor consent required\W*$/i) ? 'I' : '', drop: '' };
}

/**
 * Open Data's code and description → 'D', 'I', 'N' (none needed), or null when it doesn't say. The codes are the
 * registrar's own (D, I, N); the description stands in if a code is ever anything else.
 */
export function sectionConsent(code, description) {
  const c = String(code ?? '').trim().toUpperCase();
  if (c === 'D' || c === 'I' || c === 'N') return c;
  const d = String(description ?? '');
  if (/^\s*no\b|not required/i.test(d)) return 'N';
  if (/department/i.test(d)) return 'D';
  if (/instructor/i.test(d)) return 'I';
  return null;
}

export const WHO = { D: 'Department', I: 'Instructor' };
const asker = { D: 'the department', I: 'the instructor' };

/**
 * What a term's sections say, against the calendar's rule. add: the calendar's 'D' | 'I' | ''. → null when they agree
 * (or Open Data didn't say), else {all: 'D' | 'I' | 'N'} when every section has the same setting and it isn't the
 * calendar's, or {some: [[kind, [sections]]], rest: 'D' | 'I' | 'N'} when they differ. Only the course's main
 * sections count (a tutorial follows its lecture).
 */
export function termConsent(list, add) {
  const main = (list ?? []).filter((s) => s.comp === list[0].comp && s.con);
  if (!main.length) return null;
  const by = new Map();
  for (const s of main) by.set(s.con, [...(by.get(s.con) ?? []), `${s.comp} ${s.sec}`]);
  if (by.size === 1) {
    const all = [...by.keys()][0];
    return all === (add || 'N') ? null : { all };
  }
  // The commonest setting is "the rest"; the others are named.
  const kinds = [...by].sort((a, b) => b[1].length - a[1].length || (a[0] === 'N' ? -1 : 1));
  return { some: kinds.slice(1), rest: kinds[0][0] };
}

/** Whether a course takes permission in a term, for a list or a filter: 'D', 'I' or '' (its sections first). */
export function needsPermission(list, add = '') {
  const main = (list ?? []).filter((s) => s.comp === list[0].comp && s.con);
  if (!main.length) return add;
  const open = main.some((s) => s.con === 'N');
  return open ? '' : (main.find((s) => s.con === 'D') ?? main[0]).con;
}

// ---------------- who to ask ----------------

const UW = 'https://uwaterloo.ca';
/** The pages that say who to ask about getting into a course, by who keeps them. */
export const PAGES = {
  arts: { name: 'Arts', url: `${UW}/arts/undergraduate/student-support/course-selection/enrolment-problems-and-course-overrides` },
  math: { name: 'Mathematics', url: `${UW}/math/undergraduate-studies/academics/course-selection-enrolment` },
  sci: { name: 'Science', url: `${UW}/science-undergraduate-office/academic-information/course-enrolment-resources/enrolment-problems-and-course-overrides` },
  eng: { name: 'Engineering', url: `${UW}/engineering/undergraduate-students/getting-support/course-selection-enrolment` },
  env: { name: 'Environment', url: `${UW}/environment/undergraduate/current-students/env-academic-advising` },
  hea: { name: 'Health', url: `${UW}/the-centre/academics/academics-undergraduate-students/registering-courses/enrolment-error-messages` },
  centre: { name: 'The Centre', url: `${UW}/the-centre/academics/academics-undergraduate-students/registering-courses/enrolment-error-messages` },
  cs: { name: 'Computer Science', url: 'https://cs.uwaterloo.ca/current-undergraduate-students/majors/cs-course-enrollment' },
  arbus: { name: 'Arts and Business', url: `${UW}/arts/undergraduate/student-support/course-selection/arts-and-business-course-enrolment-problems` },
  hrm: { name: 'Human Resources Management', url: `${UW}/psychology/human-resources-management-program/courses/hrm-course-enrolment-information` },
  psych: { name: 'Psychology', url: `${UW}/psychology/current-undergraduate-students/psychology-courses/course-enrolment-problems/enrollment-problems-psych-course-overrides-and-waiting-lists` },
  renison: { name: 'Renison', url: `${UW}/renison/renison-course-enrolment-and-overrides` },
};
/** How a permission number works (The Centre for undergraduates, the graduate office for everyone else). */
export const HOW = { ug: `${UW}/the-centre/academics/academics-undergraduate-students/registering-courses/dropadd-period#permission`, grad: `${UW}/the-centre/quest/quest-graduate-students/error-messages` };

// Each subject's page, and the office address that page gives for it. Offices only: where a page names a person
// instead, the page is the answer. scripts/classes.mjs checks weekly that each address is still on its page
// (data/classes/contacts.json), and one that's gone isn't shown.
const AT = '@uwaterloo.ca';
const SUBJECTS = {
  arts: {
    AFM: 'safadvisor', ANTH: 'anth.ugrad', CMW: 'music.advisor', CLAS: 'clas.ugrad', COMMST: 'comm.ug', DAC: 'comm.ug', CROAT: 'gss.ug', DUTCH: 'gss.ug', GER: 'gss.ug', REES: 'gss.ug', RUSS: 'gss.ug',
    CI: 'ci.ug', ECON: 'econugadv', MGMT: 'econugadv', EMLS: 'english.ug', FINE: 'fine.ug', VCULT: 'fine.ug', FR: 'french.ug', GSJ: 'gsjadvis', GBDA: 'gbda.advising', GA: 'psci.ugrad', INTST: 'psci.ugrad', HIST: 'hist.ugrad',
    HRTS: 'human.rights', HHUM: 'sjuadvisors', HUMSC: 'sjuadvisors', ITAL: 'sjuadvisors', ITALST: 'sjuadvisors', SRF: 'sjuadvisors', JAPAN: 'renison.regservices', KOREA: 'renison.regservices', LS: 'ls.ugrad', MEDVL: 'medvl.ugrad',
    MUSIC: 'music', PACS: 'pacs', PHIL: 'phil.ugrad', PSCI: 'psci.ugrad', RCS: 'rcs.ugrad', SOC: 'soc.ugrad', SPAN: 'slas.ug', THPERF: 'thperf.ug',
    ARABIC: '', ARTS: '', ASL: '', BLKST: '', CDNST: '', CHINA: '', COGSCI: '', EASIA: '', ENGL: '', GRK: '', INDENT: '', INDG: '', JS: '', LAT: '', MENN: '', MOHAWK: '', PORT: '', SI: '',
  },
  arbus: { ARBUS: '' },
  hrm: { HRM: '' },
  psych: { PSYCH: '' },
  renison: { SDS: '', SOCWK: '', SWREN: '', BASE: '' },
  math: { ACTSC: 'sasugradadv', STAT: 'sasugradadv', COMM: 'farm.advisors', MATBUS: 'farm.advisors', MATH: 'mathuo', AMATH: '', CO: '', PMATH: '', MTHEL: '', BUS: '' },
  cs: { CS: '' },
  sci: { BIOL: 'biology.overrides', PHYS: 'phyugrad', SCI: 'science.advisor', CHEM: '', EARTH: '', MNS: '', SCBUS: '', MEDSCI: '' },
  eng: { ARCH: 'archundergradoffice', ECE: 'ece.advis', SE: 'se-office', AE: '', BME: '', CHE: '', CIVE: '', ENVE: '', GENE: '', GEOE: '', ME: '', MSE: '', MTE: '', NE: '', SYDE: '', PDARCH: '' },
  env: { GEOG: 'gem-ug', GDS: 'gem-ug', AVIA: 'gem-ug', ENBUS: 'ug-seed', INDEV: 'ug-seed', ERS: 'sers-ug', INTEG: 'ki.ug.advisor', PLAN: 'plan.undergradadvisor', ENVS: '', SFM: '' },
  hea: { REC: 'rec-advising', HEALTH: '', HLTH: '', KIN: '', GERON: '' },
};
// Where a page says to ask the instructor, not an office.
const INSTRUCTOR = new Set(['AMATH', 'CO', 'PMATH', 'CHEM', 'BME', 'SYDE']);
const HOMES = new Map(Object.entries(SUBJECTS).flatMap(([page, m]) => Object.entries(m).map(([s, a]) => [s, { page, ask: a ? a + AT : '' }])));

/** Every office address above with the pages it should be on: [[address, page url]], for the weekly check. */
export const contactsToCheck = () => [...new Map([...HOMES.values()].filter((x) => x.ask).map((x) => [`${x.ask} ${x.page}`, [x.ask, PAGES[x.page].url]])).values()];

/**
 * Who to ask about a subject's courses: {ask: address or '', page: {name, url}, instructor}. gone: addresses the last
 * check didn't find on their page. A graduate course's page has no list: its instructor or graduate coordinator.
 */
export function contactFor(subject, { grad = false, gone = new Set() } = {}) {
  if (grad) return { ask: '', page: { name: 'graduate', url: HOW.grad }, instructor: false, grad: true };
  const h = HOMES.get(subject);
  return { ask: h?.ask && !gone.has(h.ask) ? h.ask : '', page: PAGES[h?.page ?? 'centre'], instructor: INSTRUCTOR.has(subject) };
}

// ---------------- in words ----------------

const mail = (a) => `<a href="mailto:${esc(a)}">${esc(a)}</a>`;
const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** "Winter 2027 only": the tag on anything that isn't the calendar's. */
export const termTag = (term) => `<span class="tt">${esc(termName(term))} only</span>`;
/** A rule that holds for one term, under the heading it belongs to. html: already escaped. */
export const termLine = (term, html) => `<p class="tonly">${termTag(term)} ${html}</p>`;

/** What a term's sections say when it isn't what the calendar says (termConsent), as a sentence. */
export function termConsentWords(t, add) {
  if (!t) return '';
  if (t.all === 'N') return 'No section asks for it this term, so you can add it on Quest yourself.';
  if (t.all) return `${WHO[t.all]} consent required on every section${add ? ` (the calendar says ${WHO[add].toLowerCase()} consent)` : ''}.`;
  const named = t.some.map(([k, secs]) => (k === 'N' ? `${list(secs)} ${secs.length === 1 ? 'doesn’t need any' : 'don’t need any'}` : `${WHO[k].toLowerCase()} consent for ${list(secs)}`));
  const rest = t.rest === 'N' ? 'the others don’t need any' : `${WHO[t.rest].toLowerCase()} consent for the others`;
  return `It depends on the section: ${named.join('; ')}; ${rest}.`;
}

/**
 * A course page's "Permission to enrol", before its prerequisites: the calendar's rule and what it means on Quest, then
 * each term's own lines, then who to ask. '' for a course that needs none.
 *   consent: {add, drop}; terms: [{term, words, notes: [html], emails}] (words: termConsentWords; notes: the class
 *   note's sentences about permission); contact: contactFor's.
 */
export function permissionSection({ consent = { add: '', drop: '' }, terms = [], contact, status = 'current' }) {
  const live = terms.filter((t) => t.words || t.notes?.length);
  const { add, drop } = consent;
  if (!add && !drop && !live.length) return '';
  const asks = Boolean(add) || live.some((t) => t.needs);
  const parts = [];
  if (add) {
    parts.push(
      `<p><b>${WHO[add]} consent required.</b> ${status === 'past' ? 'Quest wouldn’t take it until' : 'You can’t add it on Quest yourself until'} ${asker[add]} ${status === 'past' ? 'gave' : 'gives'} you a permission number.</p>`,
    );
  }
  for (const t of live) {
    if (t.words) parts.push(termLine(t.term, esc(t.words)));
    for (const n of t.notes ?? []) parts.push(termLine(t.term, n));
  }
  if (asks && status !== 'past') {
    // The term's own address first (the class note's); then the office's; then the page that lists them.
    const from = terms.find((t) => t.emails?.length);
    const ask = from?.emails[0] ?? contact?.ask;
    const how = `<a href="${esc(contact?.grad ? HOW.grad : HOW.ug)}">How permission numbers work</a>`;
    const page = contact?.grad ? '' : `<a href="${esc(contact.page.url)}">${esc(contact.page.name)}’${contact.page.name.endsWith('s') ? '' : 's'} page on who to ask</a> · `;
    const byInstructor = add === 'I' || contact?.instructor;
    const who = from
      ? `Ask ${mail(ask)} <span class="t">(from the ${esc(termName(from.term))} class note)</span>.`
      : contact?.grad
        ? 'Ask the instructor, or the graduate coordinator of the department offering it.'
        : byInstructor
          ? `Ask the instructor (Quest’s class search names them)${ask ? `, or ${mail(ask)}` : ''}.`
          : ask
            ? `Ask ${mail(ask)}.`
            : '';
    parts.push(`<p class="ask">${who ? `${who} ` : ''}<span class="t">${page}${how}</span></p>`);
  }
  if (drop) parts.push(`<p>Dropping it takes ${drop === 'D' ? 'the department’s' : 'the instructor’s'} consent${add ? ' too' : ''}.</p>`);
  const only = !add && !live.length;
  return `<section class="perm" aria-labelledby="perm-h"><h2 id="perm-h">Permission to ${only ? 'drop' : 'enrol'}</h2>
${parts.join('\n')}</section>`;
}

/** The same rule in one line, for a calendar's list of courses: "Department consent required; department consent to drop". */
export function consentLine({ add, drop } = {}) {
  const out = [];
  if (add) out.push(`${WHO[add]} consent required`);
  if (drop) out.push(`${out.length ? WHO[drop].toLowerCase() : WHO[drop]} consent to drop`);
  return out.join('; ');
}
