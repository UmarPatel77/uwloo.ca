// The calendar's own words for a plan, line by line: what Pathways' "In the calendar's words" view sets a plan's
// checked rules against (site/pathways/engine.js's alignCalendar), so anyone can see that a rule was read right and
// which courses were counted for it. One small file a plan and calendar year, read only when the view is opened:
//
//   /pathways/cal/{year}/{slug}.json   {y, label, src, parts: [{h, l: [[depth, text] | [depth, text, 1]]}]}
//
// (a third entry marks a heading). 2024–25 on: the rule tree and the prose fields Kuali gives (programs.mjs), in
// the order a program page shows them. 2019–20 to 2023–24: the plan's archived page, as it reads.
//
// And the audit the same lines allow (auditPlan): what the calendar says that the parsed rules don't account for.

import { mainPart } from './archiveprograms.mjs';
import { TEXT_FIELDS } from './programs.mjs';
import { norm, parseHtml, textOf } from './requisites.mjs';

const LABEL = Object.fromEntries(TEXT_FIELDS);
// Elements that start a line of their own.
const BLOCK = new Set(['p', 'li', 'div', 'ul', 'ol', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'section', 'header', 'article', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const hasBlock = (n) => (n.children ?? []).some((c) => c.tag && (BLOCK.has(c.tag) || hasBlock(c)));

/** A rule tree (requisites.mjs's kualiToTree) as the calendar prints it: a lead, then what's under it, indented. */
export function treeLines(tree, depth = 0, out = []) {
  for (const n of tree ?? []) {
    if (n.type === 'group') {
      if (norm(n.lead)) out.push([depth, norm(n.lead)]);
      treeLines(n.items, depth + 1, out);
    } else if (n.type === 'rule') {
      if (norm(n.lead)) out.push([depth, norm(n.lead)]);
      for (const c of n.courses ?? []) out.push([depth + 1, `${c.code}${c.title ? ` - ${c.title}` : ''}${c.units != null && c.units !== '' ? ` (${c.units})` : ''}`]);
    } else if (norm(n.text)) out.push([depth, norm(n.text)]);
  }
  return out;
}

/**
 * HTML as lines of text: a line for each paragraph, list item, heading and table row, list items indented by how
 * deep their list is. Nothing is reworded: a line is the text of its element, less the lists inside it.
 */
export function htmlLines(html, depth = 0) {
  const out = [];
  const walk = (node, d) => {
    let buf = '';
    const flush = () => {
      const t = norm(buf);
      if (t) out.push([d, t]);
      buf = '';
    };
    for (const c of node.children ?? []) {
      if (c.text !== undefined) buf += c.text;
      else if (c.tag === 'script' || c.tag === 'style') continue;
      else if (c.tag === 'br') flush();
      else if (c.tag === 'tr') {
        flush();
        // A row of a table of facts is one line, its cells apart. (A table that only lays a page out, as the older
        // calendars' pages are, is read through.)
        const cells = (c.children ?? []).filter((x) => x.tag === 'td' || x.tag === 'th');
        if (cells.some(hasBlock)) for (const cell of cells) walk(cell, d);
        else {
          const texts = cells.map((x) => norm(textOf(x))).filter(Boolean);
          if (texts.length) out.push([d, texts.join(' | ')]);
        }
      } else if (c.tag === 'ul' || c.tag === 'ol' || c.tag === 'blockquote') {
        flush();
        walk(c, d + 1);
      } else if (/^h[1-6]$/.test(c.tag)) {
        flush();
        const t = norm(textOf(c));
        if (t) out.push([d, t, 1]);
      } else if (BLOCK.has(c.tag) || hasBlock(c)) {
        flush();
        walk(c, d);
      } else buf += textOf(c);
    }
    flush();
  };
  walk(parseHtml(String(html ?? '')), depth);
  return out;
}

/** A Kuali plan (programs.mjs's parse) in the calendar's words: [{h, l}], a part for each field that has text. */
export function kualiParts(p) {
  const parts = [];
  const prose = (field) => {
    const l = htmlLines(p.text?.[field]);
    if (l.length) parts.push({ h: LABEL[field] ?? field, l });
  };
  prose('graduationRequirements');
  prose('degreeRequirements');
  for (const s of p.sections ?? []) {
    const l = [];
    const sec = (x, top) => {
      if (!top && x.heading) l.push([0, x.heading, 1]);
      treeLines(x.tree, 0, l);
      for (const sub of x.lists ?? []) sec(sub, false);
    };
    sec(s, true);
    if (l.length) parts.push({ h: s.heading || 'Course requirements', l });
  }
  prose('additionalConstraints');
  prose('minimumAverageSRequired');
  prose('specializationDetails');
  prose('detailsAndNotes');
  return parts;
}

/** An archived calendar page (2019–24) in its own words: one part, its headings marked. */
export function archiveParts(pageHtml) {
  const l = htmlLines(mainPart(pageHtml));
  return l.length ? [{ h: '', l }] : [];
}

const SUBJECT_STOP = new Set(['OR', 'AND', 'PD', 'COOP', 'WKRPT', 'GPA', 'WHMIS', 'CEAB', 'UCR', 'TE', 'TES', 'CSE', 'CSES', 'NSE', 'LE', 'ATE', 'BA', 'BSC', 'BASC', 'BMATH', 'BCS', 'BES', 'ELPE', 'II', 'III', 'IV', 'LAB']);

/**
 * What the calendar says of a plan that its parsed rules (pathwaysPrograms' compact form) don't account for:
 *   [{k: 'course', c, t}]  a course on a line of its own ("CS115 - … (0.50)", as Kuali's rule lists are) that
 *                          no rule names, covers by a range or a list of subjects, or leaves out. Not looked for
 *                          in an older calendar's page (courseLines: false), whose prose names courses for other
 *                          reasons.
 *   [{k: 'words', why, t}] a rule in words whose sentence has something the parse didn't keep: a range of
 *                          courses, a list of subjects, "the same subject", "non-math", "at least … of which"
 */
export function auditPlan(plan, parts, { courseLines = true } = {}) {
  const named = new Set();
  const ranges = [];
  const subjects = new Set();
  const words = [];
  const walk = (ns) => {
    for (const n of ns ?? []) {
      if (n.g) {
        walk(n.i);
        continue;
      }
      for (const c of [...(n.c ?? []), ...(n.cs ?? []), ...(n.no ?? [])]) named.add(c);
      for (const r of n.rg ?? []) ranges.push(r);
      for (const s of n.subj ?? []) subjects.add(s);
      if (n.t && !n.info) words.push(n);
    }
  };
  const sec = (s) => (walk(s.r), (s.l ?? []).forEach(sec));
  (plan.req ?? []).forEach(sec);
  for (const x of plan.sub ?? []) for (const c of [...(x.a ?? []), ...(x.b ?? [])]) named.add(c);
  for (const s of plan.tsub?.subj ?? []) subjects.add(s);
  const covered = (code) => {
    if (named.has(code)) return true;
    const m = /^([A-Z]+)(\d{3})/.exec(code);
    return Boolean(m) && (subjects.has(m[1]) || ranges.some(([s, lo, hi]) => s === m[1] && Number(m[2]) >= lo && Number(m[2]) <= hi));
  };
  const out = [];
  const seen = new Set();
  for (const part of courseLines ? parts ?? [] : []) {
    for (const [, t] of part.l) {
      // "CS115 - Introduction to Computer Science 1 (0.50)": a course on a line of its own.
      const own = /^([A-Z]{2,8})\s?(\d{3}[A-Z]{0,2})\s+-\s/.exec(t);
      const c = own ? own[1] + own[2] : null;
      if (!c || covered(c) || seen.has(c)) continue;
      seen.add(c);
      out.push({ k: 'course', c, t: t.length > 160 ? `${t.slice(0, 159)}…` : t });
    }
  }
  for (const n of words) {
    const has = (...keys) => keys.some((k) => k in n);
    const why = [];
    if (/[A-Z]{2,8} ?\d{3}[A-Z]?\s*[-–]\s*(?:[A-Z]{2,8} ?)?\d{3}/.test(n.t) && !has('rg')) why.push('a range of courses');
    const subj = new Set([...n.t.matchAll(/\b([A-Z]{2,8})\b(?=\s*(?:,|\/|or\b|and\b|courses?\b|$|\.|\)))/g)].map((m) => m[1]).filter((s) => !SUBJECT_STOP.has(s)));
    // ("…, using at least two different subject codes (from AMATH, CO, CS, PMATH, or STAT)": that's the rule's ds.)
    if (subj.size >= 2 && has('u', 'nc') && !has('subj', 'rg', 'ds')) why.push('subjects it names');
    if (/\bsame subject\b|\bone subject\b|\bsame discipline\b/i.test(n.t) && !has('one', 'dp', 'ms')) why.push('“the same subject”');
    if (/\bnon-math/i.test(n.t) && !has('nm', 'subj', 'rg')) why.push('“non-math”');
    // (Kept as what it asks of some of its courses, or as a rule that only checks that.)
    if (/\bat least [^.]{0,30}(?:of which|must be)\b/i.test(n.t) && !has('al', 'dp', 'fl', 'lo', 'ov')) why.push('“at least … of which”');
    if (why.length) out.push({ k: 'words', why: why.join(', '), t: n.t.length > 160 ? `${n.t.slice(0, 159)}…` : n.t });
  }
  return out;
}

/**
 * The audit over every plan and year, with the engine that checks plans (site/pathways/engine.js):
 *   items: [{year, plan, parts, courseLines}]; known: the findings already seen (data/pathways-audit.json)
 * → {years: {year: {plans, rules, placed, byHand, courses, words}}, findings, fresh (not in known), keys}
 * rules: what a plan's checklist asks for; placed: how many of those the calendar view finds in the calendar's own
 * lines; byHand: rules it can't check (ticked by hand).
 */
export function auditAll(items, { evaluate, alignCalendar }, courses = {}, known = []) {
  const years = {};
  const findings = [];
  for (const { year, plan, parts, courseLines } of items) {
    const y = (years[year] ??= { plans: 0, rules: 0, placed: 0, byHand: 0, courses: 0, words: 0 });
    y.plans++;
    const ev = evaluate(plan, new Map(), { courses });
    const asks = ev.rows.filter((r) => r.kind !== 'heading' && r.kind !== 'group' && r.kind !== 'info' && !r.free && (r.text || r.codes?.length));
    const al = alignCalendar(parts.flatMap((p) => p.l), ev.rows);
    y.rules += asks.length;
    y.placed += asks.length - al.unplaced.length;
    y.byHand += ev.rows.filter((r) => r.kind === 'text').length;
    for (const f of auditPlan(plan, parts, { courseLines })) {
      y[f.k === 'course' ? 'courses' : 'words']++;
      findings.push({ y: year, s: plan.s, ...f });
    }
  }
  const key = (f) => `${f.y}|${f.s}|${f.k}|${f.c ?? f.t}`;
  const old = new Set(known);
  return { years, findings, fresh: findings.filter((f) => !old.has(key(f))), keys: findings.map(key) };
}
