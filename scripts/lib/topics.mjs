// What a topics course is about this term. "CS 886 Advanced Topics in Artificial Intelligence" is a different
// course in each section: Fall 2026 had four, from "Learning Theory for Modern AI" to "Topics in Language
// Modelling". The calendar can't say which; Open Data's class schedules have no topic either. Two places do:
//
//   1. Departments' own pages of term-by-term offerings (SOURCES below): Computer Science's graduate offerings
//      back to 2014, C&O's, ECE's, Pure Math's, English's, History's… Each page is laid out its own way, so they
//      are all read the same way (readPage): headings carry the term ("Winter 2027"), and each table row, list
//      item, paragraph or heading that starts with a course code is one offering ("CS 886 SEM 001", "ECE 750
//      Topic 29", "PSCI 683-001", "PMATH 433/733"), with the rest of it its title, and the lines after it its
//      description. scripts/topics.mjs reads them weekly into data/topics/{term}.json, keeping every term a page
//      has ever shown (pages drop old terms).
//   2. The numbered topic lists the Graduate Calendar printed until 2024 ("Topic titles: 1 Probabilistic
//      Methods in Discrete Math …"): the topics a course has had, by the number Quest gives each ("ECE 750
//      Topic 29"). data/grad-topics.json (scripts/grad-topics.mjs) from the last archived calendar, Winter 2024,
//      and data/grad-archive's older ones.
//
// The rows keep the page's own words. What the topic is (the part after "Adv Topics in AI:") is worked out at
// build time against the course's calendar title (topicOf), so a better reading needs no new fetch.

import { FACULTY_NAMES } from './opendata.mjs';
import { finder, split } from './layout.mjs';
import { onlineTag } from './online.mjs';
import { shell } from './render.mjs';
import { decodeEntities, esc, find, fmtCode, norm, parseHtml, slug, textOf } from './requisites.mjs';
import { shiftTerm, termName } from './terms.mjs';

// ---------------- terms ----------------

const SEASON = { winter: 1, spring: 5, summer: 5, fall: 9 };
/** "Fall 2026", "Winter term 2027", "W2025" → '1269', '1271', '1251'; null if none. */
export function termIn(text) {
  const s = String(text ?? '');
  let m = /\b(Winter|Spring|Summer|Fall)\s+(?:term\s+|semester\s+)?((?:19|20)\d\d)\b/i.exec(s);
  if (m) return String((Number(m[2]) - 1900) * 10 + SEASON[m[1].toLowerCase()]);
  m = /\b([WSF])\s?((?:19|20)\d\d)\b/.exec(s);
  if (m) return String((Number(m[2]) - 1900) * 10 + { W: 1, S: 5, F: 9 }[m[1]]);
  return null;
}

// ---------------- reading a page ----------------

const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'table', 'section', 'article', 'main', 'header', 'footer', 'aside', 'blockquote', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figure', 'details', 'summary', 'pre', 'hr', 'tr', 'tbody', 'thead']);
const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'form', 'button', 'select', 'iframe', 'template', 'img', 'picture', 'source']);

// A course code at the start of a line: "CS 886", "PMATH 433/733", "BLKST 102 / COMMST 112", "ECE 750T35",
// "HIST 422", "ENGL 108G". Subjects are 2 to 8 capitals; the number has three digits and maybe a letter.
const SUBJ = '[A-Z]{2,8}';
const NUM = '\\d{1,3}(?:[A-Z]{1,2})?';
const CODE_AT = new RegExp(`^(${SUBJ})\\s*\\*?\\s*(${NUM})(?![a-z0-9])`);
const MORE_CODE = new RegExp(`^\\s*(/|,|&|and|-)\\s*(?:(${SUBJ})\\s*)?(${NUM})(?![a-z0-9])`);
// Fewer than three digits only for professional development and co-op courses (PD 98, COOP 1).
const SHORT = /^(PD[A-Z]*|COOP|WKRPT)$/;
const fullNumber = (subject, number) => /^\d{3}/.test(number) || SHORT.test(subject);
const COMPS = 'LEC|SEM|LAB|RDG|STU|TUT|PRJ|DIS|FLD|CLN|ESS|PRA|WRK|OLN|TST';

/**
 * The codes, section and topic number at the start of a line, and the rest of it.
 * "CS 886 SEM 001 Adv Topics…" → {codes: ['CS886'], sec: 'SEM 001', num: null, rest: 'Adv Topics…'}
 * "ECE 750 Topic 29 Topics in…" → num 29; "ECE 750T35" → num 35; "PSCI 683-001: …", "HIST 691B Sec 04", "ARCH
 * 684_002" → sec '001', '004', '002' (no component: it's the course's main one); "PMATH 433/733 - …" → two codes.
 * bare: a subject for a line that starts with the number alone ("700 - Rhetorical Studies" on English's page).
 */
export function leadingCodes(line, bare = null, { strict = false, loose = false } = {}) {
  let s = norm(line).replace(/^[*•·\-–—\s]+/, '');
  let m = CODE_AT.exec(s);
  let subject;
  let number;
  const codes = [];
  if (m && fullNumber(m[1], m[2])) {
    subject = m[1];
    number = m[2];
    s = s.slice(m[0].length);
    // In running text a code starts a sentence ("CS497 is a project-based course…"): an offering's line goes on
    // with a separator, a section, a second code or nothing.
    if (strict && s.trim() && !/^\s*(?:[:\-–—(/,&|]|\b(?:and|Topic|Sec|LEC|SEM|LAB|RDG|STU|TUT|PRJ)\b|T\d|_\d|\d{3}\b)/.test(s)) return null;
  } else if (bare && (m = (loose && !strict ? /^(\d{3}[A-Z]?)(?![a-z0-9])/ : new RegExp(`^(\\d{3}[A-Z]?)(?=\\s*[-–—:]\\s*\\S)`)).exec(s))) {
    subject = bare;
    number = m[1];
    s = s.slice(m[0].length);
  } else return null;
  let num = null;
  // "750T35": a topic number glued on.
  const glued = /^(\d{3})T(\d{1,3})$/.exec(number) ?? (/^T(\d{1,3})\b/.test(s) && /^\d{3}$/.test(number) ? [null, number, /^T(\d{1,3})/.exec(s)[1]] : null);
  if (glued) {
    number = glued[1];
    num = Number(glued[2]);
    s = s.replace(/^T\d{1,3}/, '');
  }
  codes.push(subject + number);
  for (let x; (x = MORE_CODE.exec(s)) && fullNumber(x[2] ?? subject, x[3]); ) {
    // "GER 601-701" names two courses; "PSCI 683-001" is a section (a hyphen's number has to be a higher level).
    if (x[1] === '-' && !(x[2] == null && /^[1-9]\d\d/.test(x[3]) && x[3][0] > number[0])) break;
    codes.push((x[2] ?? subject) + x[3]);
    s = s.slice(x[0].length);
  }
  // ME's "(a)", "(e)": the department's own labels.
  s = s.replace(/^\s*\([a-z]\)(?=\s|$)/, '');
  let sec = null;
  let t;
  if ((t = new RegExp(`^\\s*(${COMPS})\\s*(\\d{3})\\b`).exec(s))) sec = `${t[1]} ${t[2]}`;
  else if ((t = /^\s*(?:,\s*)?Sec(?:tion)?\.?\s*(\d{1,3})\b/i.exec(s))) sec = t[1].padStart(3, '0');
  else if ((t = /^\s*[-_]\s?(\d{2,3})(?!\d)(?=\s|:|$|[-–—])/.exec(s))) sec = t[1].padStart(3, '0');
  else if ((t = /^\s*[—–-]\s*(\d{3})\s*(?=[:—–-])/.exec(s))) sec = t[1];
  else if ((t = /^\s+(\d{3})\s*(?=:)/.exec(s))) sec = t[1];
  // "PSYCH 470 001", "PSYCH 101 004 J", "PSYCH 390 002 (PDF)": a section number on its own (they start with 0).
  else if ((t = /^\s+(0\d\d)(?=\s*(?:$|\(|\/|,|&|and\b|[A-Z]{1,4}(?:\s|$)))/.exec(s))) sec = t[1];
  if (t) s = s.slice(t[0].length);
  for (let x; sec && (x = MORE_CODE.exec(s)) && x[1] !== '-' && fullNumber(x[2] ?? subject, x[3]); ) {
    codes.push((x[2] ?? subject) + x[3]);
    s = s.slice(x[0].length).replace(/^\s*[-_]?\s*0\d\d\b/, '');
  }
  if (num == null && (t = /^\s*(?:\(?\s*Topic\s*#?\s*|T\s?)(\d{1,3})\)?\b/i.exec(s))) {
    num = Number(t[1]);
    s = s.slice(t[0].length);
  }
  const rest = norm(s.replace(/^[\s:;,.\-–—|]+/, ''));
  return { codes: [...new Set(codes)], sec, num, rest };
}

const HREF_SKIP = /academic-calendar|classes\.uwaterloo|outline\.uwaterloo|quest\.|mailto:|^#|\/node\/\d+$|\/search\b/i;

/** The page's main content as blocks in order: headings, and lines (with the link, if any, each one carries). */
const PERSON_HREF = /\/(?:contacts?|profiles?|people-profiles|people|directory|person)\/[^/?#]+\/?$/i;

function blocks(root, base) {
  const out = [];
  let line = null;
  const flush = (into) => {
    if (line && norm(line.text)) into.push({ kind: 'line', text: norm(line.text), href: line.href, strong: line.strong, who: line.who ?? null });
    line = null;
  };
  const inline = (n, into, inStrong = false) => {
    if (n.text !== undefined) {
      line ??= { text: '', href: null, strong: false };
      line.text += n.text;
      if (inStrong && norm(n.text)) line.strong ||= norm(line.text) === norm(n.text);
      return;
    }
    if (SKIP.has(n.tag)) return;
    if (n.tag === 'br') return flush(into);
    if (BLOCK.has(n.tag)) {
      flush(into);
      walk(n, into);
      flush(into);
      return;
    }
    // A link to someone's page ("PMATH 450/650 - Measure Theory - Blake Madill") is who teaches it, not the course's.
    if (n.tag === 'a' && PERSON_HREF.test(n.attrs.href ?? '')) {
      line ??= { text: '', href: null, strong: false };
      line.who = norm(textOf(n));
      for (const c of n.children) inline(c, into, inStrong);
      return;
    }
    if (n.tag === 'a' && n.attrs.href && !line?.href) {
      const href = n.attrs.href;
      if (!HREF_SKIP.test(href)) {
        try {
          line ??= { text: '', href: null, strong: false };
          line.href = new URL(href, base).href;
        } catch {
          // a link that isn't one
        }
      }
    }
    for (const c of n.children) inline(c, into, inStrong || n.tag === 'strong' || n.tag === 'b');
  };
  const walk = (n, into) => {
    if (/^h[1-6]$/.test(n.tag)) {
      into.push({ kind: 'h', level: Number(n.tag[1]), text: norm(textOf(n)) });
      return;
    }
    if (n.tag === 'table') {
      // A caption naming a term ("Spring 2022 graduate courses") heads the table's rows like a heading would.
      const cap = n.children.find((c) => c.tag === 'caption');
      // Knowledge Integration's caption holds a whole table of its own, and the next term's name: read it as content.
      if (cap && find(cap, (x) => x.tag === 'table')) walk(cap, into);
      else if (cap && norm(textOf(cap))) into.push({ kind: 'h', level: 6, text: norm(textOf(cap)) });
      into.push(...tableRows(n, base));
      return;
    }
    for (const c of n.children) inline(c, into);
    flush(into);
  };
  walk(root, out);
  return out;
}

/** A table's rows: each cell's lines and first link, and the header row's labels when it has one. */
function tableRows(table, base) {
  const rows = [];
  let header = null;
  const trs = [];
  const collect = (n) => {
    for (const c of n.children ?? []) {
      if (!c.tag) continue;
      if (c.tag === 'tr') trs.push(c);
      else if (c.tag !== 'table') collect(c);
    }
  };
  collect(table);
  for (const tr of trs) {
    const cells = tr.children.filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => {
      const lines = blocks(c, base).filter((b) => b.kind === 'line' || b.kind === 'h');
      return { th: c.tag === 'th', lines: lines.map((l) => l.text), href: lines.find((l) => l.href)?.href ?? null };
    });
    if (!cells.length) continue;
    const texts = cells.map((c) => norm(c.lines.join(' ')));
    const isHead = cells.every((c) => c.th) || (!header && texts.some((t) => /^(course|number|title|name|instructor|subject|catalog)/i.test(t)) && !texts.some((t) => CODE_AT.test(t)));
    if (isHead) {
      header = texts.map((t) => t.toLowerCase());
      continue;
    }
    rows.push({ kind: 'row', cells, header });
  }
  return rows;
}

// Columns that aren't the course's title: who, where, when, what for.
const NOT_TITLE = /instructor|professor|prof\b|area|background|location|campus|time|day|room|credit|weight|category|note|offered|outline|prereq|eligib|term\b|delivery|format|section|enrol|held|cross-?list|mode\b/i;
const PEOPLE = /instructor|professor|prof\b|taught/i;
// "Quinn Lewis", "David Benjamin Billedeau", "Deman, Malone": names, not a topic's words.
const TOPIC_WORDS = /\b(?:theory|systems?|methods?|design|analysis|studies|research|topics?|history|science|engineering|psychology|art|arts|law|policy|ethics|data|learning|models?|introduction|advanced|applied|culture|society|health|music|literature|writing|project|seminar|workshop|studio|special|readings?|lab|field|practice|planning|management|development|environment|energy|computing|biology|chemistry|physics|mathematics|economics|philosophy|geography|language|media|film)\b/i;
const personName = (s) => /^(?:(?:Dr\.?|Prof\.?)\s+)?[A-Z][a-zà-ÿ'’-]+(?:\s+[A-Z]\.?)?(?:\s+[A-Z][a-zà-ÿA-Z'’-]+){1,2}(?:\s*(?:,|&|and)\s*(?:[A-Z][a-zà-ÿ'’-]+\s+)?[A-Z][a-zà-ÿA-Z'’-]+)*$/.test(s) && !TOPIC_WORDS.test(s);
const CAMPUS = /^(?:on[- ]campus|online|in[- ]person|in[- ]class|hybrid|blended|remote|st\.? ?jerome[’']?s(?: university)?|renison(?: university college)?|(?:conrad )?grebel(?: university college)?|united(?: college)?|stj|ren|cgc|utd|uw(?: u)?|onln[a-z]?|blnd[a-z]?|sju|see quest(?: for info)?|tba|tbd|arrange)$/i;
const TIME_LINE = /^(?:\d{1,2}:\d{2}\s*(?:[ap]\.?m\.?)?\s*[-–]\s*\d{1,2}:\d{2}|TBA|TBD|arrange|online|in[- ]person|UW U|STJ|REN|CGC|\(?PDF\)?)\b/i;

/**
 * One department page → its offerings:
 *   [{term, codes, sec, num, lines (the title, its parts as the page splits them), desc, people, url}]
 * term: from the nearest heading above ("Winter 2027"), else the page's own (opts.term, its title or address).
 * opts.bare: a subject for lines that start with a number alone. opts.under: lines with no code under a heading
 * that names one course ("CHEM 400 course titles") are offerings of it.
 */
export function readPage(html, { url = 'https://uwaterloo.ca/', term = null, bare = null, loose = false, under = false, first = null } = {}) {
  const src = String(html ?? '');
  const main = /<main\b[\s\S]*<\/main>/i.exec(src)?.[0] ?? src;
  const root = parseHtml(main);
  const list = blocks(root, url);
  const pageTerm = term ?? termIn(/<title>([^<]*)/i.exec(src)?.[1] ?? '') ?? termIn(decodeURIComponent(url).replace(/[-_/]+/g, ' '));
  const out = [];
  let cur = pageTerm;
  let headCode = null;
  let last = null; // the offering the lines after it describe
  let parent = null; // the last table row with a code: rows of topics under it are its offerings
  let byHeading = false; // the last offering was a heading's ("Winter 2026: Nanoscale…"), not a line's
  const push = (o) => {
    let lines = o.lines.filter(Boolean);
    // A term named in the offering itself ("Special Topics: Research for Social Action Spring 2021 (PDF)") is its
    // term, not the heading's.
    let term = cur;
    const own = lines.map((l) => termIn(l)).find(Boolean);
    if (own && own !== cur && lines.some((l) => /\b(Winter|Spring|Summer|Fall)\s+\d{4}\b/.test(l))) {
      term = own;
      lines = lines.map((l) => norm(l.replace(/\s*\([^()]*\b(?:Winter|Spring|Summer|Fall)\s+\d{4}\b[^()]*\)/g, '').replace(/\s*\b(Winter|Spring|Summer|Fall)\s+\d{4}\b/g, '')));
    }
    if (!term) return;
    // Long lines in a title's cell are its description.
    const desc = lines.filter((l, i) => i > 0 && (l.length > 140 || /^(?:calendar|instructor(?:'|’)?s?) description/i.test(l)));
    lines = lines.filter((l) => !desc.includes(l));
    // "Special Topics SEM 001: A SEM 002: B": one offering a section.
    const bySec = lines.flatMap((l) => l.split(/\s+(?=(?:LEC|SEM|LAB|RDG) \d{3}\s*:)/)).filter(Boolean);
    const secs = bySec.map((l) => /^(LEC|SEM|LAB|RDG) (\d{3})\s*:\s*(.+)$/.exec(l)).filter(Boolean);
    const rows = secs.length && !o.sec ? secs.map((m) => ({ sec: `${m[1]} ${m[2]}`, lines: [bySec[0] === m[0] ? '' : bySec[0], m[3]].filter(Boolean) })) : [{ sec: o.sec ?? null, lines }];
    for (const r of rows) {
      const row = { term, codes: o.codes, sec: r.sec, num: o.num ?? null, lines: r.lines, desc: desc.length ? desc.join(' ').replace(/^(?:Calendar|Instructor(?:'|’)?s?) description:\s*/i, '') : null, people: o.people ?? null, url: o.url ?? null };
      out.push(row);
      last = row;
    }
  };
  // Topic first, then its sections (Arts First's ARTS 160): under "Winter 2027 Arts 160 Topics", a topic in bold
  // (or a heading of its own), the sections that have it ("SEM 002, In-person (Class Number 4015)"), what it's about.
  const firstCode = first && /^([A-Z]+)(\d+)$/.exec(first);
  const firstRe = firstCode && new RegExp(`\\b${firstCode[1]}\\s*${firstCode[2]}\\b`, 'i');
  let tf = null; // {level, topic, group}
  for (const b of list) {
    if (firstRe) {
      if (b.kind === 'h' && termIn(b.text) && firstRe.test(b.text)) {
        cur = termIn(b.text);
        tf = { level: b.level, topic: null, group: [], about: '' };
        continue;
      }
      if (tf && b.kind === 'h' && b.level > tf.level) {
        Object.assign(tf, { topic: b.text, group: [], about: '' });
        continue;
      }
      if (tf && b.kind === 'h') tf = null;
      else if (tf && b.kind === 'line') {
        const sec = /^(SEM|LEC|TUT|LAB)\s*(\d{3})\b/i.exec(b.text);
        if (tf.topic && (sec || /\bclass number\b/i.test(b.text))) {
          push({ codes: [first], sec: sec ? `${sec[1].toUpperCase()} ${sec[2]}` : null, lines: [`Topic: ${tf.topic}`] });
          if (tf.about) last.desc = tf.about.slice(0, 600);
          tf.group.push(last);
          continue;
        }
        // A topic is a short bold line of its own ("PC to the Trashcan of History!"); what it's about comes before
        // its sections, or after them.
        if (b.strong && b.text.length <= 100) {
          Object.assign(tf, { topic: b.text, group: [], about: '' });
          continue;
        }
        if (TIME_LINE.test(b.text)) continue;
        if (tf.group.length) {
          for (const o of tf.group) if ((o.desc?.length ?? 0) < 600) o.desc = o.desc ? `${o.desc} ${b.text}` : b.text;
        } else if (tf.topic) tf.about = tf.about ? `${tf.about} ${b.text}` : b.text;
        continue;
      }
    }
    if (b.kind === 'h') {
      const t = termIn(b.text);
      const lc = leadingCodes(b.text, bare);
      // Under a heading naming the course: "Winter 2026: Nanoscale and Quantum Biophysics" (Physics' PHYS 490).
      const own = under && headCode && /^(Winter|Spring|Summer|Fall)\s+\d{4}\s*[:\-–—]\s*(\S.*)$/i.exec(b.text);
      if (own) {
        const save = cur;
        cur = t;
        push({ codes: headCode, lines: [own[2]] });
        cur = save;
        byHeading = true; // the lines under it describe it
        continue;
      }
      byHeading = false;
      if (t && !lc) {
        cur = t;
        headCode = null;
        last = null;
        parent = null;
        continue;
      }
      if (lc) {
        if (under && !lc.rest.replace(/course titles?|topics?|special topics|titles?|courses?/gi, '').trim()) {
          headCode = lc.codes;
          last = null;
          continue;
        }
        push({ codes: lc.codes, sec: lc.sec, num: lc.num, lines: splitTitle(lc.rest) });
        continue;
      }
      // "Topic title: Grammar and Cooperation" as a heading of its own under the course's.
      if (last && /^Topic(?: details| title)?\s*:/i.test(b.text)) {
        last.lines.push(b.text);
        continue;
      }
      last = null;
      headCode = null;
      continue;
    }
    if (b.kind === 'row') {
      const rs = readRows(b, bare, loose);
      if (rs.length) {
        for (const r of rs) push(r);
        parent = last;
        continue;
      }
      // A row with no code under one with it: "Topic 29: Non-Linear Systems (PDF) | Eihab Abdel-Rahman" (SYDE).
      const texts = b.cells.map((c) => norm(c.lines.join(' '))).filter(Boolean);
      const tm = /^Topic\s*(\d{1,3})?\s*:\s*(.+)$/i.exec(texts[0] ?? '');
      if (parent && tm) {
        const who = texts.slice(1).find((t) => t.length <= 80 && !TIME_LINE.test(t) && /^[A-Z]/.test(t) && !/\d{3}/.test(t));
        push({ codes: parent.codes, num: tm[1] ? Number(tm[1]) : null, lines: [parent.lines[0] ?? '', `Topic: ${tm[2]}`].filter(Boolean), people: who ?? null, url: b.cells.find((c) => c.href)?.href ?? null });
        last = parent;
      }
      continue;
    }
    // A line. One that is just a term ("Fall 2026", "Winter 2022 graduate courses (offered remotely…)") starts it.
    const lt = termIn(b.text);
    if (lt && /^(Winter|Spring|Summer|Fall)\s+(?:term\s+)?\d{4}\b/i.test(b.text) && b.text.length < 90 && !leadingCodes(b.text, bare)) {
      cur = lt;
      headCode = null;
      last = null;
      continue;
    }
    // "Below are the seminars available during the Winter 2026 term.": the page's term, when nothing has set one.
    if (!cur && !out.length && lt && /\b(?:available|offered|during|for)\b/i.test(b.text) && (b.text.match(/\b(?:Winter|Spring|Summer|Fall)\s+\d{4}\b/g) ?? []).length === 1) {
      cur = lt;
      continue;
    }
    let text = b.text;
    let teacher = null;
    if (b.who && text.endsWith(b.who) && text.length > b.who.length) {
      text = text
        .slice(0, -b.who.length)
        .replace(/[\s,;:\-–—(]+$/, '')
        .replace(/[\s,;\-–—(]*\b(?:Instructors?|Professors?|Taught by)$/i, '');
      teacher = b.who;
    }
    const lc = leadingCodes(text, bare, { strict: !b.strong });
    if (lc) {
      const { lines, people } = peopleOut(splitTitle(lc.rest));
      push({ codes: lc.codes, sec: lc.sec, num: lc.num, lines, people: people ?? teacher, url: b.href });
      continue;
    }
    if (under && headCode && !byHeading && !TIME_LINE.test(b.text) && b.text.length < 160 && !/^(?:Instructors?|Professors?|Taught by|Pre-?req|Anti-?req|Co-?req|Notes?|Held[- ]with|Cross-listed|Course description)\b/i.test(b.text)) {
      push({ codes: headCode, lines: [b.text.replace(/\s*\((?:course )?requires[^)]*\)\s*$/i, '')] });
      continue;
    }
    // "Topic details: …", "Topic: …" under an offering: its topic.
    if (last && /^Topic(?: details| title)?\s*:/i.test(b.text)) {
      const p = peopleOut([b.text]);
      last.lines.push(...p.lines);
      last.people ??= p.people;
      continue;
    }
    // "- held-with ENGL 491", "- cross-listed with DAC 400": not a description.
    if (last && /^[-–—\s]*(?:held[- ]with|cross[- ]listed with)\b/i.test(b.text)) continue;
    const who = /^(?:Instructors?|Professors?|Taught by)\s*:\s*(.+)$/i.exec(b.text);
    if (last && who) {
      last.people ??= norm(who[1].replace(/^(?:Professor|Prof\.?|Dr\.?)\s+/i, ''));
      continue;
    }
    // A page's own notes after its list aren't the last course's description.
    if (last && /^(?:view (?:the|a|all)|visit|see (?:the|our|quest)|for (?:more|additional|a complete|further)|click|please|this (?:list|information)|course offerings and formats|subject to change|(?:last )?updated\b|information (?:is|may))/i.test(b.text)) continue;
    if (last && !TIME_LINE.test(b.text)) {
      const add = b.text.replace(/^(?:Calendar|Instructor(?:'|’)s?) description:\s*/i, '');
      if ((last.desc?.length ?? 0) < 600) last.desc = last.desc ? `${last.desc} ${add}` : add;
    }
  }
  for (const r of out) if (r.desc && r.desc.length > 600) r.desc = `${r.desc.slice(0, 600).replace(/\s+\S*$/, '')}…`;
  return out;
}

/** A table row → its offerings: one, or one for each course a cell names on lines of its own (German's
 * "GER 620 / 720 | Topics…: Kafka… | (Malone) | GER 600 / 700 | Methods of Research"); none without a code. */
// Which cell holds the course: one that names it ("CS 886 SEM 001"); or, for a source whose tables give numbers
// without their subject ("631" under "Course number", "100 Religions of Asia" under "RCS Course"), the first cell
// under a course header (or with no header) that starts with one. → {at, loose}
function codeCell(row, bare, loose) {
  const text = (k) => row.cells[k].lines.join(' ');
  if (loose && bare) {
    // The course's own column first: a "Held With" column's "GRK 102" isn't the row's course.
    const at = row.cells.findIndex((c, k) => (!row.header?.[k] || /course|number|code|catalog|#/i.test(row.header[k])) && leadingCodes(text(k), bare, { loose: true }));
    if (at >= 0) return { at, loose: true };
  }
  return { at: row.cells.findIndex((c, k) => leadingCodes(text(k), bare)), loose: false };
}

function readRows(row, bare, loose = false) {
  const { at } = codeCell(row, bare, loose);
  if (at < 0) {
    const r = readRow(row, bare, loose);
    return r ? [r] : [];
  }
  const lines = row.cells[at].lines;
  const starts = lines.map((l, i) => (i === 0 || leadingCodes(l, bare, { strict: true }) ? i : -1)).filter((i) => i >= 0);
  if (starts.length < 2) {
    const r = readRow(row, bare, loose);
    return r ? [r] : [];
  }
  return starts
    .map((s, k) => readRow({ ...row, cells: row.cells.map((c, i) => (i === at ? { ...c, lines: lines.slice(s, starts[k + 1]) } : c)) }, bare, loose))
    .filter(Boolean);
}

/** A table row → an offering, or null when no cell starts with a course code. */
function readRow(row, bare, loose = false) {
  const { cells, header } = row;
  const label = (i) => header?.[i] ?? '';
  const cc = codeCell(row, bare, loose);
  let codeAt = cc.at;
  let lc = codeAt >= 0 ? leadingCodes(cells[codeAt].lines.join(' '), bare, { loose: cc.loose }) : null;
  // "HIST | 422 | Special Topics …": the subject and the number in cells of their own.
  if (!lc) {
    for (let i = 0; i + 1 < cells.length; i++) {
      const a = norm(cells[i].lines.join(' '));
      const b = norm(cells[i + 1].lines.join(' '));
      if (/^[A-Z]{2,8}$/.test(a) && new RegExp(`^${NUM}$`).test(b)) {
        lc = leadingCodes(`${a} ${b}`);
        codeAt = i + 1;
        break;
      }
    }
  }
  if (!lc) return null;
  const lines = [...splitTitle(lc.rest)];
  let people = null;
  let url = cells[codeAt].href;
  cells.forEach((c, i) => {
    if (i <= codeAt && !(i === codeAt && false)) return;
    const text = c.lines.filter(Boolean);
    if (!text.length) return;
    if (PEOPLE.test(label(i))) {
      people = norm(text.join(', '));
      return;
    }
    if ((NOT_TITLE.test(label(i)) || /^\s*(?:19|20)\d\d\b/.test(label(i))) && !/title|name|course/.test(label(i))) return;
    // Where or how it runs, in a column with no header ("St Jerome's", "on campus", "Online").
    if (text.every((l) => CAMPUS.test(norm(l)))) return;
    if (!header && i > codeAt + 1 && lines.length) {
      // Without a header, a later short cell with a name ("Gurfinkel,A", "D. Xiao") is who teaches it.
      if (/^[A-Z][A-Za-z'’-]+,\s?[A-Z]{1,3}$|^[A-Z]{1,3}\.\s?[A-Z][A-Za-z'’-]+$/.test(norm(text.join(' '))) || (i === codeAt + 2 && personName(norm(text.join(' '))))) {
        people = norm(text.join(' '));
        return;
      }
    }
    for (const l of text) {
      // A title cell that starts with the code again ("ECE 700 Topic 11 Principals of Biomedical Imaging").
      const again = leadingCodes(l, bare);
      // "GEOG 430C S23 (PDF)": the outline's label.
      if (again && /^(?:[WSF]\d{2}\b|\(?(?:PDF|DOCX?)\)?$)|outline|syllabus/i.test(again.rest)) continue;
      if (again && again.codes[0] === lc.codes[0]) {
        lc.num ??= again.num;
        lc.sec ??= again.sec;
        if (again.rest) lines.push(again.rest);
      } else lines.push(...splitTitle(l));
    }
    url ??= c.href;
  });
  // The people column on the left (CS's older pages: Instructor | Area | Number | Title).
  cells.forEach((c, i) => {
    if (i < codeAt && PEOPLE.test(label(i))) people = norm(c.lines.join(' ')) || people;
  });
  const p = peopleOut(lines);
  return { codes: lc.codes, sec: lc.sec, num: lc.num, lines: p.lines, people: people ?? p.people, url };
}

/** "Topics in Analysis - X - Instructor: Matthew Kennedy" → the lines without the instructor, and the instructor. */
function peopleOut(lines) {
  let people = null;
  const out = [];
  for (const l of lines) {
    const m =
      /\s*[-–—,;(]?\s*(?:Instructors?\s*:|Professors?\s*:|\(\s*Profs?\.?)\s*([^)]*)\)?\s*$/i.exec(l) ??
      // A surname or two in brackets at the end: "Kafka Classical Short Stories (Malone)".
      /\s*\(((?:[A-Z]\.\s?)?[A-Z][a-zà-ÿ'’-]+(?:\s*(?:,|&|and|\/)\s*(?:[A-Z]\.\s?)?[A-Z][a-zà-ÿ'’-]+)*)\)\s*$/.exec(l);
    if (m) {
      people = norm(m[1]);
      const head = norm(l.slice(0, m.index));
      if (head) out.push(head);
    } else out.push(l);
  }
  return { lines: out, people };
}

/** A title the page wrote in one piece, split where it marks sections: "Special Topics SEM 001: A SEM 002: B". */
function splitTitle(s) {
  const t = norm(s);
  if (!t) return [];
  return [t];
}

// ---------------- topics from what a page says ----------------

const STOP = new Set(['in', 'of', 'the', 'and', 'for', 'to', 'a', 'an', 'on', '&', 'with']);
const ABBR = { adv: 'advanced', tpcs: 'topics', tpc: 'topics', tops: 'topics', comp: 'computer', sys: 'systems', eng: 'engineering', engg: 'engineering', intro: 'introduction', ai: 'artificial intelligence', hci: 'human computer interaction', se: 'software engineering', cs: 'computer science', ece: 'electrical computer engineering', mgmt: 'management', dev: 'development', sci: 'science', stat: 'statistics', stats: 'statistics', math: 'mathematics', conts: 'continuous', crypto: 'cryptography', db: 'databases', dbs: 'databases', ml: 'machine learning' };
const words = (s) =>
  norm(s)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(' ')
    .flatMap((w) => (ABBR[w] ? ABBR[w].split(' ') : [w]))
    .filter((w) => w && !STOP.has(w));
/** How much of `head` is the course's title: the share of its words that start the same as one of the title's. */
export function titleShare(head, title) {
  const h = words(head);
  const t = words(title);
  if (!h.length || !t.length) return 0;
  const hit = h.filter((w) => t.some((x) => x.startsWith(w.slice(0, Math.min(4, w.length))) || w.startsWith(x.slice(0, Math.min(4, x.length)))));
  return hit.length / h.length;
}
/** A title that names a topics course: its content changes from offering to offering. */
export const isTopicsTitle = (title) => /\b(topics?|special|selected|seminars?|readings?|studies in|directed)\b/i.test(String(title ?? ''));
const GENERIC = /\b(topics?|special|selected|seminars?|readings?|studies|issues)\b/i;
// Words that aren't a topic: what the page adds about format, audience or status.
const NOISE = /\s*(?:\((?:\.?PDF|\.?DOCX?|online|in[- ]person|new|cancelled|MHI[^)]*|PHS[^)]*|[^)]*students only[^)]*)\)|\*?\s*new\b\s*:?|\bcancel+ed\b)\s*/gi;

/**
 * What an offering's topic is, given the course's calendar title: the part of its title the calendar doesn't
 * have. "Adv Topics in AI: Learning Theory for Modern AI" → "Learning Theory for Modern AI"; a line that is just
 * the title (a regular course) → null. A topics course whose page gives only the topic ("Foundations of
 * Multiagent Systems" for ECE 750) → that.
 */
export function topicOf(lines, title) {
  const clean = (s) => {
    let t = norm(String(s ?? '').replace(NOISE, ' ')).replace(/^[\s:;,.\-–—|]+|[\s:;,\-–—|]+$/g, '');
    // Quotes around the whole of it go; a quote that opens or closes a part of it stays, with its partner.
    if (/^["“][^"”]*["”]$/.test(t)) t = t.slice(1, -1);
    else if (/^[^"“]*["”]/.test(t) && !/^["“]/.test(t)) t = `“${t}`;
    return t.trim();
  };
  const keep = (lines ?? [])
    .map((l) =>
      norm(
        String(l)
          .replace(/\s*\((?:held with|cross-listed with|also offered as)[^)]*\)/gi, '')
          .replace(/\s*[,;]\s*(?:held[- ]with|cross-listed with)\b.*$/i, '')
          .replace(/\s*\|\s*\d(?:\.\d+)?\s*units?\s*$/i, '')
          // "… course introduction on YouTube" (CS's older pages), "… - online delivery" (Pure Math's).
          .replace(/\s+course (?:introduction|information) on YouTube\s*$/i, '')
          .replace(/\s+VIDEO$/, '')
          .replace(/\s*[-–—,]\s*(?:online|in[- ]person|hybrid|remote)(?: delivery)?\s*$/i, ''),
      ),
    )
    .filter((l) => l && !TIME_LINE.test(l) && !/^(?:held with|cross-listed with)\b/i.test(l));
  if (!keep.length) return null;
  const topics = isTopicsTitle(title);
  const same = (s) => titleShare(s, title) >= 0.7 && titleShare(title, s) >= 0.6;
  // A name for the course itself: for a topics course, its title or a generic one ("Special Topics", "Adv
  // Topics in AI"); for any other course, all of its title ("Design Studio" in "Design Studio: The New Library").
  const generic = topics
    ? (s) => same(s) || titleShare(s, title) >= 0.6 || (GENERIC.test(s) && s.length <= 80)
    : (s) => titleShare(title, s) >= 0.8 && titleShare(s, title) >= 0.6;
  // "Topic details: X", "Topic: X" anywhere: X.
  for (const l of keep) {
    const m = /(?:^|\s)Topic(?: details| title)?\s*:\s*(.+)$/i.exec(l);
    if (m && clean(m[1])) return finish(clean(m[1]), title);
  }
  // A quoted topic: Inquiry and Communication - "Conspiracy Theories and Social Media".
  for (const l of keep) {
    const m = /["“]([^"”]{4,})["”]/.exec(l);
    if (m && generic(l.slice(0, m.index))) return finish(clean(m[1]), title);
  }
  const line = keep[0];
  // The course's own title, word for word ("Directed Studies - Elective" is PSYCH 480's).
  const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const exact = squash(line) === squash(title);
  // Split at a separator whose head is the title (or a generic name for it); of several, the first that works,
  // so "Adv Topics in Cryptography - Trustworthy ML: A systems-security approach" keeps its own colon.
  const seps = exact ? [] : [...line.matchAll(/\s*(?::\s|;\s|\s[-–—]\s|\s[-–—](?=[A-Z])|(?<=[a-z])[-–—]\s+(?=[A-Z])|—)\s*/g)];
  for (const m of seps) {
    const head = line.slice(0, m.index);
    const tail = clean(line.slice(m.index + m[0].length));
    if (tail && generic(head)) {
      // "Honours Seminar: Developmental Psychology: Being Bilingual": the title's own words again come off too.
      const inner = /^(.+?)(?::\s|\s[-–—]\s)\s*(.+)$/.exec(tail);
      if (inner && titleShare(inner[1], title) >= 0.8) return finish(clean(inner[2]), title);
      return finish(tail, title);
    }
  }
  // The title on one line and the topic on the next (C&O's tables). Only a topics course has one: another
  // course's next line is when and how it runs ("Hybrid", "2:30-3:20MWF MC 4020", who teaches it).
  if (topics && keep.length >= 2 && generic(keep[0].replace(/:$/, ''))) {
    const rest = keep.slice(1).filter((l) => !same(l) && !/^(?:calendar|instructor)/i.test(l));
    if (rest.length) return finish(clean(rest[0]), title);
  }
  // "Topics in Discourse Analysis (Questions and Answers in Social Interaction)": the title, then the topic in brackets.
  const par = /^(.*\S)\s*\(([^()]{4,})\)$/.exec(line);
  // Not a note ("by audition only") or English's stream tags ("RCD/XDM/LIT").
  if (par && generic(par[1]) && !/^[A-Z/ ,&]+$/.test(par[2]) && !/\b(?:only|audition|required|requires|permission|consent|held with|cross-listed|online|in[- ]person|section|students|new|cancell?ed)\b/i.test(par[2])) return finish(clean(par[2]), title);
  // "Special Topics in Italian Renaissance Art" for a course called "Special Topics in Visual Culture".
  const sub = topics && !exact && /^(?:(?:advanced|adv\.?|special|selected|current)\s+)*(?:topics?|studies|seminar|issues)\s+(?:in|on)\s+(.+)$/i.exec(line);
  if (sub && sub[1].split(/\s+/).length >= 2 && titleShare(sub[1], title) < 0.5) return finish(clean(sub[1]), title);
  if (same(line)) return null;
  // The whole line is the topic: only for a topics course, and not when it's a name for the course itself.
  if (topics && !generic(line)) return finish(clean(line), title);
  return null;
}
const finish = (t, title) => {
  // Without the stream tags English adds ("(LIT/RCD)") and a closing full stop.
  const s = norm(t)
    .replace(/\s*\((?:[A-Z]{2,4}\s*\/?\s*)+\)$/, '')
    .replace(/\s*\.$/, '');
  if (s.length < 3 || /^(tba|tbd|to be (announced|determined)|_+to_be_determined_+|none|n\/a|course outline|outline|syllabus|description|course description)$/i.test(s)) return null;
  if (/^[\w.-]+\.(?:docx?|pdf|pptx?)$/i.test(s)) return null;
  // A sentence about the course, not its name.
  if (s.length > 160 || /^(?:pre-?req|anti-?req|co-?req|notes?\s*:|professors?\s*:|instructors?\s*:|(?:dates?|times?|locations?|rooms?)\s*[:/]|if you|contact|e-?mail|please|this (?:course|seminar)|the (?:course|seminar) (?:will|is|explores|examines)|students (?:will|must|should|who|are|may)|in this (?:course|seminar)|see (?:the|below|above)|for more)/i.test(s)) return null;
  // How or when it runs, or a note for a program ("Hybrid", "online delivery", "Elective for (2)*").
  if (/^(?:hybrid|online|in[- ]person|remote|blended|a?synchronous)(?:\s+(?:delivery|format|only|course|class))?$|^(?:elective|compulsory|required) for\b|^\d{1,2}:\d{2}/i.test(s)) return null;
  // Where, when or how it runs ("St. Jerome's", "on campus", "Winter", "F, W, S"), or a file's label ("W25 Outline").
  if (CAMPUS.test(s) || /^(?:(?:winter|spring|summer|fall|[fws])\b[\s,/&]*)+$/i.test(s) || /^(?:[WSF]\d{2}\s+)?(?:course\s+)?(?:outline|syllabus)$/i.test(s)) return null;
  // Just words for any topic ("Special Subjects", "Selected Topics").
  if (/^(?:(?:advanced|adv\.?|special|selected|current|directed|dir\.?)\s+)*(?:topics?|subjects?|studies|readings?|seminars?|issues)$/i.test(s)) return null;
  // A section's label isn't a topic ("Workshop 1", "Part 2").
  if (/^(?:workshop|part|section|group|module|stream|cohort)\s*[\w]{1,3}$/i.test(s)) return null;
  if (titleShare(s, title) >= 0.9 && titleShare(title, s) >= 0.9) return null;
  // Nothing the title doesn't already say, word for word ("Personality & Clinical Psychology" for its Honours Seminar).
  const words = (x) => x.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !/^(?:and|of|in|on|the|a|an|for|to)$/.test(w));
  const own = new Set(words(title));
  if (words(s).length && words(s).every((w) => own.has(w))) return null;
  if (!/[A-Za-z]{2}/.test(s)) return null;
  return s;
};

// ---------------- the Graduate Calendar's numbered topic lists ----------------

/**
 * "1 Delay Differential Equations<br>2 Wavelet …<br>13 Impulsive Control &amp\nApplications" → [{n, t}], a line
 * that doesn't start with a number continuing the one before it. The same number twice keeps the first.
 */
export function topicList(htmlOrLines) {
  const lines = Array.isArray(htmlOrLines)
    ? htmlOrLines
    : decodeEntities(
        String(htmlOrLines ?? '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/?(?:div|p|li)[^>]*>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp(?!;)/g, '&'),
      ).split(/\r?\n/);
  const out = [];
  for (const raw of lines) {
    const l = norm(raw);
    if (!l || /^N\/?A$/i.test(l)) continue;
    const m = /^(\d{1,3})\s+(.+)$/.exec(l);
    if (m) out.push({ n: Number(m[1]), t: m[2] });
    else if (out.length) out.at(-1).t = norm(`${out.at(-1).t} ${l}`);
  }
  const seen = new Set();
  return out.filter((x) => !seen.has(x.n) && seen.add(x.n)).sort((a, b) => a.n - b.n);
}

/**
 * Every course's numbered topics: the last archived Graduate Calendar's lists (data/grad-topics.json), with the
 * older calendars' (data/grad-archive entries' notes) filling in numbers it lacks. → Map code → [{n, t}]
 */
export function officialTopics({ archive = null, entries = {} } = {}) {
  const out = new Map();
  const add = (code, list) => {
    if (!list.length) return;
    const have = out.get(code) ?? [];
    const nums = new Set(have.map((x) => x.n));
    out.set(code, [...have, ...list.filter((x) => !nums.has(x.n))].sort((a, b) => a.n - b.n));
  };
  for (const node of Object.values(archive?.nodes ?? {})) {
    const code = `${node.s}${node.cat ?? node.num ?? ''}`;
    if (/^[A-Z]+\d{3}/.test(code)) add(code, topicList(node.topics));
  }
  // Older calendars: each version of a course lists all its topics so far; the newest has the most.
  const older = new Map();
  for (const [key, e] of Object.entries(entries)) {
    const code = key.split('~')[0];
    const list = topicList((e.x ?? []).filter((x) => /^\d{1,3}\s+\S/.test(x)));
    if (list.length > (older.get(code)?.length ?? 0)) older.set(code, list);
  }
  for (const [code, list] of older) add(code, list);
  return out;
}

// ---------------- the sources ----------------

/**
 * Departments' pages of term-by-term offerings. pages: read as they are; index: read for links to term pages
 * (a link whose text names a term), which are read too. Each is credited by name on the pages that use it.
 */
export const SOURCES = [
  // Its older term pages (2017–2021, moved to uwaterloo.ca/computer-science) give course numbers without "CS".
  { id: 'cs-grad', name: 'Cheriton School of Computer Science: graduate course offerings', home: 'https://cs.uwaterloo.ca/current-graduate-students/courses/current-course-offerings', index: ['https://cs.uwaterloo.ca/current-graduate-students/courses/current-course-offerings'], bare: 'CS', loose: true },
  { id: 'cs-new', name: 'Cheriton School of Computer Science: new course offerings', home: 'https://uwaterloo.ca/computer-science/current-undergraduate-students/majors/cs-course-enrollment/new-course-offerings', pages: ['https://cs.uwaterloo.ca/current-undergraduate-students/majors/cs-course-enrollment/new-course-offerings', 'https://uwaterloo.ca/computer-science/current-undergraduate-students/majors/cs-course-enrollment/new-course-offerings'] },
  { id: 'co-grad', name: 'Combinatorics and Optimization: term-by-term graduate offerings', home: 'https://uwaterloo.ca/combinatorics-and-optimization/graduate-studies-combinatorics-and-optimization/term-term-course-offerings', pages: ['https://uwaterloo.ca/combinatorics-and-optimization/graduate-studies-combinatorics-and-optimization/term-term-course-offerings'] },
  { id: 'pmath-grad', name: 'Pure Mathematics: graduate course offerings', home: 'https://uwaterloo.ca/pure-mathematics/graduate-studies/current-students/course-offeringsdescriptions', pages: ['https://uwaterloo.ca/pure-mathematics/graduate-studies/current-students/course-offeringsdescriptions', 'https://uwaterloo.ca/pure-mathematics/course-offeringsdescriptions-full-information', 'https://uwaterloo.ca/pure-mathematics/past-course-offerings'] },
  { id: 'ece-grad', name: 'Electrical and Computer Engineering: graduate courses offered', home: 'https://uwaterloo.ca/electrical-computer-engineering/graduate-studies/current-students/courses', index: ['https://uwaterloo.ca/electrical-computer-engineering/graduate-studies/current-students/courses', 'https://uwaterloo.ca/electrical-computer-engineering/ece-graduate-course-archive'] },
  { id: 'me-grad', name: 'Mechanical and Mechatronics Engineering: graduate courses by term', home: 'https://uwaterloo.ca/mechanical-mechatronics-engineering/graduate-studies/current-students/courses-term', pages: ['https://uwaterloo.ca/mechanical-mechatronics-engineering/graduate-studies/current-students/courses-term'] },
  { id: 'cive-grad', name: 'Civil and Environmental Engineering: graduate courses by term', home: 'https://uwaterloo.ca/civil-environmental-engineering/graduate-studies/current-students/courses-term', pages: ['https://uwaterloo.ca/civil-environmental-engineering/graduate-studies/current-students/courses-term'] },
  { id: 'syde-grad', name: 'Systems Design Engineering: graduate courses by term', home: 'https://uwaterloo.ca/systems-design-engineering/graduate-studies/current-students/courses', pages: ['https://uwaterloo.ca/systems-design-engineering/winter-2019-courses', 'https://uwaterloo.ca/systems-design-engineering/graduate-students/current/winter-2021-courses', 'https://uwaterloo.ca/systems-design-engineering/winter-2022-courses'] },
  { id: 'phys-ug', name: 'Physics and Astronomy: undergraduate course offerings', home: 'https://uwaterloo.ca/physics-astronomy/undergraduate-students/undergraduate-phys-course-offerings', pages: ['https://uwaterloo.ca/physics-astronomy/undergraduate-students/undergraduate-phys-course-offerings'], under: true },
  { id: 'amath-ug', name: 'Applied Mathematics: undergraduate course list', home: 'https://uwaterloo.ca/applied-mathematics/current-undergraduates/undergraduate-course-list', pages: ['https://uwaterloo.ca/applied-mathematics/current-undergraduates/undergraduate-course-list'], under: true },
  { id: 'chem-ug', name: 'Chemistry: CHEM 400 and CHEM 430 special topics', home: 'https://uwaterloo.ca/chemistry/undergraduate-studies/program-electives', pages: ['https://uwaterloo.ca/chemistry/undergraduate-studies/program-electives'], under: true },
  { id: 'engl-ug', name: 'English Language and Literature: this year’s courses', home: 'https://uwaterloo.ca/english/undergrad-this-years-courses', pages: ['https://uwaterloo.ca/english/undergrad-this-years-courses'] },
  { id: 'engl-grad', name: 'English Language and Literature: graduate courses', home: 'https://uwaterloo.ca/english/graduate-studies/current-graduate-courses', pages: ['https://uwaterloo.ca/english/graduate-studies/current-graduate-courses'], bare: 'ENGL' },
  { id: 'hist-ug', name: 'History: undergraduate courses', home: 'https://uwaterloo.ca/history/undergraduate/courses', pages: ['https://uwaterloo.ca/history/undergraduate/courses'] },
  { id: 'hist-grad', name: 'Tri-University History graduate program: course descriptions', home: 'https://uwaterloo.ca/tri-university-history-graduate-program/', pages: (now) => academicYears(now).map((y) => `https://uwaterloo.ca/tri-university-history-graduate-program/course-descriptions-${y}-${y + 1}`) },
  { id: 'phil-ug', name: 'Philosophy: undergraduate courses', home: 'https://uwaterloo.ca/philosophy/undergraduate-studies/undergraduate-courses', pages: ['https://uwaterloo.ca/philosophy/undergraduate-studies/undergraduate-courses'] },
  { id: 'fine-ug', name: 'Fine Arts: undergraduate courses', home: 'https://uwaterloo.ca/fine-arts/undergraduate/courses', pages: ['https://uwaterloo.ca/fine-arts/undergraduate/courses'] },
  { id: 'psych-ug', name: 'Psychology: course outlines by term', home: 'https://uwaterloo.ca/psychology/current-psychology-undergraduate-students/psychology-courses/syllabus-archive', index: ['https://uwaterloo.ca/psychology/current-psychology-undergraduate-students/psychology-courses/syllabus-archive'] },
  { id: 'sju', name: 'St. Jerome’s University: this year’s courses, by department', home: 'https://uwaterloo.ca/st-jeromes/', pages: ['english', 'health-humanities', 'history', 'human-sciences', 'italian-french-studies', 'medieval-studies', 'philosophy', 'psychology', 'religious-studies', 'srf', 'sociology-legal-studies'].map((d) => `https://uwaterloo.ca/st-jeromes/${d}`) },
  { id: 'ts-grad', name: 'Conrad Grebel: Theological Studies course offerings', home: 'https://uwaterloo.ca/theological-studies/ts-course-offerings', pages: ['https://uwaterloo.ca/theological-studies/ts-course-offerings'] },
  { id: 'econ-ug', name: 'Economics: current course offerings', home: 'https://uwaterloo.ca/economics/undergraduate/programs/current-course-offerings', pages: ['https://uwaterloo.ca/economics/undergraduate/programs/current-course-offerings'] },
  { id: 'arts160', name: 'Arts First: ARTS 160 topics', home: 'https://uwaterloo.ca/arts/undergraduate/programs/ba-degree-requirements-overview/undergraduate-communication-requirement-arts-first', pages: ['https://uwaterloo.ca/arts/undergraduate/programs/ba-degree-requirements-overview/undergraduate-communication-requirement-arts-first'], first: 'ARTS160' },
  // Its Fall and Spring pages answer "Access denied" to everyone (December 2026); they're read if they come back.
  { id: 'rcs-ug', name: 'Religion, Culture, and Spirituality: courses by term', home: 'https://uwaterloo.ca/religion-culture-spirituality/undergraduate-studies/courses', pages: ['winter', 'spring', 'fall'].map((t) => `https://uwaterloo.ca/religious-studies/undergraduate-studies/courses/${t}-courses`), bare: 'RCS', loose: true },
  { id: 'ger-grad', name: 'Germanic and Slavic Studies: graduate seminars', home: 'https://uwaterloo.ca/germanic-slavic-studies/graduate/graduate-seminars', pages: ['https://uwaterloo.ca/germanic-slavic-studies/graduate/graduate-seminars'] },
  { id: 'phil-grad', name: 'Philosophy: graduate courses', home: 'https://uwaterloo.ca/philosophy/graduate/graduate-courses', pages: ['https://uwaterloo.ca/philosophy/graduate/graduate-courses'] },
  { id: 'psci-grad', name: 'Political Science: graduate course offerings', home: 'https://uwaterloo.ca/political-science/graduate/graduate-courses', pages: ['https://uwaterloo.ca/political-science/graduate/graduate-courses', 'https://uwaterloo.ca/political-science/graduate/graduate-courses/past-graduate-course-offerings'] },
  { id: 'arch', name: 'Architecture: course outlines by term', home: 'https://uwaterloo.ca/architecture/bachelor-architectural-studies-bas/current-undergraduate-students/courses/undergraduate-course-outlines-archive', pages: ['https://uwaterloo.ca/architecture/bachelor-architectural-studies-bas/current-undergraduate-students/courses/undergraduate-course-outlines-archive'] },
  { id: 'grebel', name: 'Conrad Grebel University College: course offerings', home: 'https://uwaterloo.ca/grebel/academics/course-offerings', pages: ['https://uwaterloo.ca/grebel/academics/course-offerings'] },
  { id: 'blkst', name: 'Black Studies: upcoming courses', home: 'https://uwaterloo.ca/arts/undergraduate/majors-and-minors/black-studies', pages: ['https://uwaterloo.ca/arts/undergraduate/majors-and-minors/black-studies'] },
  { id: 'ers-grad', name: 'Environment, Resources and Sustainability: graduate courses by term', home: 'https://uwaterloo.ca/environment-resources-and-sustainability/graduate/graduate-course-outlines', pages: ['https://uwaterloo.ca/environment-resources-and-sustainability/graduate/graduate-course-outlines'] },
  { id: 'integ-ug', name: 'Knowledge Integration: course offerings', home: 'https://uwaterloo.ca/knowledge-integration/current-undergraduates/course-offerings', pages: ['https://uwaterloo.ca/knowledge-integration/current-undergraduates/course-offerings'] },
  { id: 'geog-ug', name: 'Geography and Environmental Management: course outlines by term', home: 'https://uwaterloo.ca/geography-environmental-management/undergraduate/course-outlines', index: ['https://uwaterloo.ca/geography-environmental-management/undergraduate/course-outlines'] },
  { id: 'pacs-grad', name: 'Master of Peace and Conflict Studies: course offerings', home: 'https://uwaterloo.ca/master-peace-conflict-studies/current-students/course-offerings', pages: ['https://uwaterloo.ca/master-peace-conflict-studies/current-students/course-offerings'] },
  { id: 'centre-new', name: 'The Centre: new courses for undergraduate students', home: 'https://uwaterloo.ca/the-centre/academics/academics-undergraduate-students/registering-courses/new-courses-undergraduate-students', pages: ['https://uwaterloo.ca/the-centre/academics/academics-undergraduate-students/registering-courses/new-courses-undergraduate-students'] },
];
export const sourceById = new Map(SOURCES.map((s) => [s.id, s]));

/** The academic years whose pages are worth reading in a given month: this one, and next once it's planned. */
export function academicYears(now = new Date()) {
  const y = now.getUTCFullYear();
  const start = now.getUTCMonth() >= 8 ? y : y - 1;
  return [start - 1, start, start + 1];
}

/** Links on an index page whose text names a term ("Winter 2027", "Fall 2014") → [{url, term}]. */
export function termLinks(html, base) {
  const out = [];
  const seen = new Set();
  const src = String(html ?? '');
  const links = [];
  for (const m of src.matchAll(/<a\b[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = norm(decodeEntities(m[2].replace(/<[^>]+>/g, ' ')));
    if (/^(Winter|Spring|Summer|Fall)\s+(19|20)\d\d(\s+(Graduate\s+)?(Courses?|Course Outlines|Course Archive|Outlines)(\s+Offered)?)?$/i.test(text)) links.push([m[1], termIn(text)]);
  }
  // A table of years under a header of seasons ("Fall | Winter | Spring", then "2023 | 2023 | 2023"): Psychology's.
  for (const t of src.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    let seasons = null;
    for (const tr of t[0].matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
      const cells = [...tr[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => c[1]);
      const texts = cells.map((c) => norm(decodeEntities(c.replace(/<[^>]+>/g, ' '))));
      if (texts.length && texts.every((x) => /^(Winter|Spring|Summer|Fall)$/i.test(x))) {
        seasons = texts;
        continue;
      }
      if (!seasons) continue;
      cells.forEach((c, i) => {
        const a = /<a\b[^>]*href\s*=\s*"([^"]+)"[^>]*>\s*((?:19|20)\d\d)\s*<\/a>/i.exec(c);
        if (a && seasons[i]) links.push([a[1], termIn(`${seasons[i]} ${a[2]}`)]);
      });
    }
  }
  for (const [href, term] of links) {
    if (!term) continue;
    const m = [null, href];
    let url;
    try {
      url = new URL(decodeEntities(m[1]), base).href;
    } catch {
      continue;
    }
    if (new URL(url).host !== new URL(base).host || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, term });
  }
  return out;
}

// ---------------- keeping them ----------------

/** An offering as it's kept in data/topics/{term}.json. */
export const toKept = (r, src) => {
  const o = { s: src, c: r.codes };
  if (r.sec) o.k = r.sec;
  if (r.num != null) o.n = r.num;
  // No one's email address is kept ("contact James Skidmore (…@uwaterloo.ca)").
  const noEmail = (s) => norm(String(s).replace(/\s*\(?[\w.%+-]+@[\w.-]+\.[a-z]{2,}\)?/gi, ''));
  o.x = r.lines.map(noEmail).filter(Boolean);
  const desc = r.desc && noEmail(r.desc);
  if (desc) o.d = desc;
  // Who, without when ("Craig Hardiman, Tuesdays-Thursdays 4:00pm – 5:20pm").
  const people = r.people && norm(r.people.replace(/[,;]?\s*(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?\b|\d{1,2}(?::\d{2})?\s*[ap]\.?m\b).*$/i, ''));
  if (people) o.p = people;
  if (r.url) o.u = r.url;
  return o;
};

/**
 * One term's file, with what this run read: a source read this run replaces its rows for the terms it now
 * shows; its rows for terms it no longer shows stay (the page dropped them, the term still happened).
 *   old: the file as it was ({term, rows}) or null; fresh: Map src → rows for this term (kept form).
 */
export function mergeTerm(old, term, fresh, read) {
  const rows = (old?.rows ?? []).filter((r) => !fresh.has(r.s));
  for (const list of fresh.values()) rows.push(...list);
  const key = (r) => `${r.s}|${r.c.join('/')}|${r.k ?? ''}|${r.n ?? ''}|${r.x.join(' ')}`;
  const seen = new Set();
  const out = rows.filter((r) => !seen.has(key(r)) && seen.add(key(r)));
  out.sort((a, b) => (a.c[0] < b.c[0] ? -1 : a.c[0] > b.c[0] ? 1 : String(a.k ?? '').localeCompare(String(b.k ?? '')) || a.s.localeCompare(b.s)));
  const changed = JSON.stringify(out) !== JSON.stringify(old?.rows ?? []);
  return { term, read: changed ? read : (old?.read ?? read), rows: out };
}

// ---------------- what the build makes of them ----------------

/**
 * Every course's topics by term, from the kept rows: Map code → Map term → [{sec, num, t, u, p, d, src}].
 *   titleOf(code): the course's calendar title (null: not a course uwloo has, left out).
 *   official: Map code → [{n, t}], to name an offering that gives only its number ("ECE 750 Topic 29").
 */
export function topicsByCourse(files, { titleOf, official = new Map() }) {
  const out = new Map();
  for (const file of files) {
    for (const r of file.rows ?? []) {
      for (const code of r.c ?? []) {
        const title = titleOf(code);
        if (!title) continue;
        let t = topicOf(r.x, title);
        const named = r.n != null ? official.get(code)?.find((x) => x.n === r.n)?.t : null;
        if (!t && named) t = named;
        if (!t) continue;
        if (!out.has(code)) out.set(code, new Map());
        const byTerm = out.get(code);
        if (!byTerm.has(file.term)) byTerm.set(file.term, []);
        const list = byTerm.get(file.term);
        const sec = r.k ?? null;
        // The same topic from two pages (or twice on one) is one offering; a section number is worth keeping.
        const key = (s) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '');
        const twin = list.find((x) => key(x.t) === key(t) && (!x.sec || !sec || x.sec === sec));
        if (twin) {
          twin.sec ??= sec;
          twin.u ??= r.u ?? null;
          twin.p ??= r.p ?? null;
          twin.d ??= r.d ?? null;
          continue;
        }
        list.push({ sec, num: r.n ?? null, t, u: r.u ?? null, p: r.p ?? null, d: r.d ?? null, src: r.s });
      }
    }
  }
  for (const byTerm of out.values()) for (const list of byTerm.values()) list.sort((a, b) => String(a.sec ?? '~').localeCompare(String(b.sec ?? '~')) || a.t.localeCompare(b.t));
  return out;
}

/** The listing's topics fit 30 letters, sometimes by dropping the spaces: "BusinessValueCreationConsumers". */
const spaced = (t) => t.replace(/\S{18,}/g, (w) => w.replace(/([a-z])([A-Z])/g, '$1 $2'));
/** Whether two topics are one: the listing cuts titles at 30 letters and shortens words ("Intro to Quantum Biology"). */
function sameTopic(short, long) {
  const words = (s) => s.toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['the', 'and', 'for', 'with', 'topics', 'special'].includes(w));
  const a = words(short);
  const b = words(long);
  if (!a.length || !b.length) return false;
  const hit = a.filter((x) => b.some((y) => x.startsWith(y.slice(0, 4)) && y.startsWith(x.slice(0, 4)))).length;
  return hit / a.length >= 0.6;
}
/**
 * Adds the topics the Schedule of Classes names (data/classes: s[4].p) to topicsByCourse's map, for one term. A topic a
 * department posted stays as the department wrote it, and gains its section number when it had none; a section the
 * department left out, or a department that posts nothing, gets the listing's own. → how many were added.
 */
export function addClassTopics(topics, term, doc, { titleOf }) {
  let added = 0;
  for (const [code, c] of Object.entries(doc.courses)) {
    const title = titleOf(code);
    if (!title) continue;
    for (const [sec, , , , more] of c.s) {
      const t = more?.p && more.o !== 'cancelled' && topicOf([`Topic: ${spaced(more.p)}`], title);
      if (!t) continue;
      const list = topics.get(code)?.get(term) ?? [];
      if (list.some((x) => x.sec === sec || x.sec === sec.slice(4))) continue;
      const twin = list.find((x) => !x.sec && sameTopic(t, x.t));
      if (twin) {
        twin.sec = sec;
        continue;
      }
      // (The same topic in a second section: one line is enough when the first had no number to tell them apart.)
      if (list.some((x) => x.src === 'classes' && x.t === t && x.sec?.slice(0, 3) !== sec.slice(0, 3))) continue;
      if (!topics.has(code)) topics.set(code, new Map());
      if (!topics.get(code).has(term)) topics.get(code).set(term, list);
      list.push({ sec, num: null, t, u: null, p: null, d: null, src: 'classes' });
      added++;
    }
    topics.get(code)?.get(term)?.sort((a, b) => String(a.sec ?? '~').localeCompare(String(b.sec ?? '~')) || a.t.localeCompare(b.t));
  }
  return added;
}

// ---------------- on the site ----------------

/**
 * Sections with the very same topic as one offering: AFM 415's six, "LEC 001 to LEC 006". An online one is apart from
 * those that aren't (on: its kind; onlineOf('LEC 001') says).
 */
function merged(list, onlineOf = () => '') {
  const out = [];
  for (const x of list) {
    const on = x.sec ? onlineOf(x.sec) : '';
    const same = x.sec && out.find((y) => y.sec && y.on === on && y.t === x.t && y.u === x.u && y.p === x.p && y.d === x.d && y.num === x.num);
    if (same) same.secs.push(x.sec);
    else out.push({ ...x, on, secs: x.sec ? [x.sec] : [] });
  }
  return out.map((x) => (x.secs.length > 1 ? { ...x, sec: x.secs.length > 3 ? `${x.secs[0]} to ${x.secs.at(-1)}` : x.secs.join(', ') } : x));
}
const secLabel = (x) => [x.sec && (/^\d{3}$/.test(x.sec) ? `Section ${x.sec}` : x.sec), x.num != null && `Topic ${x.num}`].filter(Boolean).join(' · ');
/** Its section, marked if it's online (online.mjs). */
const secHtml = (x) => [esc(secLabel(x)), onlineTag(x.on)].filter(Boolean).join(' ');
const topicText = (x) => (x.u ? `<a href="${esc(x.u)}">${esc(x.t)}</a>` : esc(x.t));
const sourceLinks = (ids) =>
  [...ids]
    .map((id) => sourceById.get(id))
    .filter(Boolean)
    .map((s) => `<a href="${esc(s.home)}">${esc(s.name)}</a>`)
    .join('; ');

/** The terms to show first: this one and those after it that have topics (else the latest), then the rest. */
function splitTerms(terms, curTerm) {
  const sorted = [...terms].sort((a, b) => Number(a) - Number(b));
  const now = sorted.filter((t) => Number(t) >= Number(curTerm));
  const first = now.length ? now : sorted.slice(-1);
  return { first, earlier: sorted.filter((t) => !first.includes(t)).reverse() };
}

function termRows(byTerm, terms, who, secs, onlineOf) {
  return terms
    .map((term) => {
      const list = merged(byTerm.get(term), (sec) => onlineOf(term, sec));
      return `<tbody>${list
        .map(
          (x, i) =>
            `<tr>${i ? '' : `<th scope="rowgroup" rowspan="${list.length}">${esc(termName(term))}</th>`}${secs ? `<td>${secHtml(x)}</td>` : ''}<td class="tp">${topicText(x)}${x.d ? `<details class="tp-d"><summary>About it</summary><p>${esc(x.d)}</p></details>` : ''}</td>${who ? `<td>${esc(x.p ?? '')}</td>` : ''}</tr>`,
        )
        .join('')}</tbody>`;
    })
    .join('');
}

/**
 * A course page's "Topics": what each offering is about, this term and next first, then earlier terms folded; and
 * the Graduate Calendar's numbered list, folded. Empty when there's neither.
 *   byTerm: Map term → [{sec, num, t, u, p, d, src}] (topicsByCourse); official: [{n, t}]; gone: no longer offered;
 *   onlineOf(term, 'LEC 001'): whether that class is, or was, online.
 */
export function topicsSection(code, byTerm, { curTerm, official = [], gone = false, onlineOf = () => '' } = {}) {
  byTerm ??= new Map();
  if (!byTerm.size && !official.length) return '';
  const { first, earlier } = splitTerms(byTerm.keys(), curTerm);
  const used = new Set([...byTerm.values()].flat().map((x) => x.src));
  // "Section" and "Taught by" only when the pages say for some of them.
  const table = (terms) => {
    const who = terms.some((t) => byTerm.get(t).some((x) => x.p));
    const secs = terms.some((t) => byTerm.get(t).some((x) => secLabel(x)));
    return `<div class="scroll"><table class="sec tps"><thead><tr><th scope="col">Term</th>${secs ? '<th scope="col">Section</th>' : ''}<th scope="col">Topic</th>${who ? '<th scope="col">Taught by</th>' : ''}</tr></thead>${termRows(byTerm, terms, who, secs, onlineOf)}</table></div>`;
  };
  const parts = [];
  if (first.length) parts.push(table(first));
  if (earlier.length) {
    const n = earlier.reduce((k, t) => k + byTerm.get(t).length, 0);
    parts.push(`<details class="ver-old tp-old"><summary>Earlier, ${esc(termName(earlier.at(-1)))} to ${esc(termName(earlier[0]))} <span class="t">${n} offering${n === 1 ? '' : 's'}</span></summary>${table(earlier)}</details>`);
  }
  if (!byTerm.size && !gone) parts.push('<p class="t">The Schedule of Classes shows each section’s topic.</p>');
  if (official.length) {
    parts.push(
      `<details class="ver-old tp-all"><summary>Every topic the Graduate Calendar listed <span class="t">${official.length}, numbered as Quest numbers them (“Topic ${official.at(-1).n}”), to Winter 2024</span></summary><ol class="tp-list">${official.map((x) => `<li value="${x.n}">${esc(x.t)}</li>`).join('')}</ol></details>`,
    );
  }
  const from = [used.size && sourceLinks(used), official.length && 'the Graduate Calendar’s topic list'].filter(Boolean).join(', and ');
  return `<section aria-labelledby="topics-h" class="tp-sec">
  <h2 id="topics-h">Topics</h2>
  <p class="t">Each offering has its own topic.</p>
  ${parts.join('\n  ')}
  <p class="t tp-src">From ${from}. ${gone ? '' : 'Quest has the final say. '}<a href="/topics/">Every topics course</a></p>
</section>`;
}

/**
 * /topics/: every topics course's topics this term and the next few, by faculty and subject.
 *   topics: Map code → Map term → [...]; titleOf(code); facultyOf(code); known: has/href; onlineOf(code, term, 'LEC 001').
 */
export function topicsPage({ topics, curTerm, now = null, onlineOf = () => '', titleOf, facultyOf, subjectName = () => null, sources = {}, builtAt, version }) {
  const last = shiftTerm(curTerm, 3);
  const byTerm = new Map(); // term → [{code, x}]
  for (const [code, terms] of topics) {
    for (const [term, list] of terms) {
      if (Number(term) < Number(curTerm) || Number(term) > Number(last)) continue;
      if (!byTerm.has(term)) byTerm.set(term, []);
      for (const x of merged(list, (sec) => onlineOf(code, term, sec))) byTerm.get(term).push({ code, x });
    }
  }
  // The term people are choosing for first and open, then the ones after it, then what's on now.
  const first = Number(byTerm.has(now) ? now : curTerm);
  const terms = [...byTerm.keys()].sort((a, b) => (Number(a) < first) - (Number(b) < first) || Number(a) - Number(b));
  const byCode = (a, b) => a.code.localeCompare(b.code, 'en', { numeric: true });
  const sections = terms
    .map((term) => {
      const rows = byTerm.get(term).sort(byCode);
      // By faculty; by subject when the build has no faculties (no Open Data key).
      const byFaculty = rows.some((r) => facultyOf(r.code));
      const subjectOf = (code) => /^[A-Z]+/.exec(code)[0];
      const groups = new Map();
      for (const r of rows) {
        const f = byFaculty ? (facultyOf(r.code) ?? 'other') : subjectOf(r.code);
        if (!groups.has(f)) groups.set(f, []);
        groups.get(f).push(r);
      }
      const label = (f) => (byFaculty ? (FACULTY_NAMES[f] ?? 'Other') : [f, subjectName(f)].filter((x, i) => x && (i === 0 || x !== f)).join(' · '));
      const order = [...groups.keys()].sort((a, b) => (byFaculty ? (FACULTY_NAMES[a] ?? 'zz').localeCompare(FACULTY_NAMES[b] ?? 'zz') : a.localeCompare(b)));
      const courses = new Set(rows.map((r) => r.code)).size;
      return `<section aria-labelledby="t${term}" class="tp-term"><details class="fold"${term === terms[0] ? ' open' : ''}><summary><h2 id="t${term}">${esc(termName(term))}</h2> <span class="t">${rows.length} offering${rows.length === 1 ? '' : 's'} of ${courses} course${courses === 1 ? '' : 's'}</span></summary>
${order
  .map(
    (f) => `<h3${byFaculty && FACULTY_NAMES[f] ? ` class="fac f-${f}"` : ''}>${esc(label(f))}</h3>
<ul class="tpl${byFaculty && FACULTY_NAMES[f] ? ` f-${f}` : ''}">${groups
      .get(f)
      .map(
        ({ code, x }) =>
          `<li><span class="tpc"><a class="cc" href="/${slug(code)}/#topics-h">${esc(fmtCode(code))}</a>${secLabel(x) ? ` <span class="t">${secHtml(x)}</span>` : ''}</span><span class="tpt">${topicText(x)}${x.p ? ` <span class="t">${esc(x.p)}</span>` : ''}<small>${esc(titleOf(code) ?? '')}</small></span></li>`,
      )
      .join('')}</ul>`,
  )
  .join('\n')}
</details></section>`;
    })
    .join('\n');
  const listed = Object.entries(sources).filter(([id]) => sourceById.has(id));
  const srcList = listed
    .sort((a, b) => sourceById.get(a[0]).name.localeCompare(sourceById.get(b[0]).name))
    .map(([id, m]) => `<li><a href="${esc(sourceById.get(id).home)}">${esc(sourceById.get(id).name)}</a>${m.read ? ` <span class="t">read ${esc(m.read)}</span>` : ''}</li>`)
    .join('');
  const body = split(
    `<header class="cal-head">
  <h1>Topics Courses</h1>
  <p>What each section covers, for courses that change every time they run.</p>
</header>
${terms.length ? finder('.tpl li', '.tp-term, .tp-term > details, .tpl', 'quantum, film, cs 886…') : ''}`,
    `${sections || '<p class="none">No department has posted topics for this term yet.</p>'}
<section aria-labelledby="src-h"><h2 id="src-h">Where these come from</h2>
<p>Departments’ own pages, read weekly. A course’s page has its earlier topics.</p>
<ul class="tp-srcs">${srcList}</ul>
<p class="t">The rest come from the <a href="https://classes.uwaterloo.ca/under.html">Schedule of Classes</a>, which cuts a topic’s name at 30 letters. Quest has the final say.</p>
</section>`,
  );
  return shell({
    title: 'Topics Courses: what each section is about | uwloo',
    description: 'What each section of a Waterloo topics course covers, this term and next.',
    path: '/topics/',
    body,
    builtAt,
    version,
  });
}
