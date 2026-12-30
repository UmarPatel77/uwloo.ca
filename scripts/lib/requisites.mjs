// Kuali serves requisites as rendered "ruleView" HTML:
//   group: <li><span>Complete all|N of the following</span><ul>…</ul></li>
//   rule:  <li data-test="ruleView-X"><div data-test="ruleView-X-result">TEXT <div><ul>course links</ul></div></div></li>
// This turns that into a small tree of plain objects so pages can render it cleanly
// and the build can compute "leads to" from it. Nothing unrecognised is dropped:
// it falls through as a text node.

const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'wbr', 'col', 'source']);
const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é', egrave: 'è',
};

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const NEEDS_ESC = /[&<>"']/;
export const esc = (s) => {
  const t = String(s ?? '');
  return NEEDS_ESC.test(t) ? t.replace(/[&<>"']/g, (c) => ESCAPES[c]) : t;
};

export const norm = (s) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

function parseAttrs(src) {
  const attrs = {};
  for (const m of src.matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Tolerant HTML → tree. Nodes: {tag, attrs, children, parent} or {text, parent}. */
export function parseHtml(src = '') {
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|</g;
  for (const m of String(src).matchAll(re)) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (m[5] !== undefined || m[2] === undefined) {
      top.children.push({ text: decodeEntities(m[5] ?? '<'), parent: top });
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const i = stack.map((n) => n.tag).lastIndexOf(tag);
      if (i > 0) stack.length = i;
      continue;
    }
    const node = { tag, attrs: parseAttrs(m[3] ?? ''), children: [], parent: top };
    top.children.push(node);
    if (!m[4] && !VOID.has(tag)) stack.push(node);
  }
  return root;
}

export const textOf = (n) => (n.text !== undefined ? n.text : n.tag === 'br' ? ' ' : n.children.map(textOf).join(''));
const elems = (n) => n.children.filter((c) => c.tag);

export function find(n, pred) {
  for (const c of n.children ?? []) {
    if (c.tag && pred(c)) return c;
    const hit = c.tag ? find(c, pred) : null;
    if (hit) return hit;
  }
  return null;
}

export function findAll(n, pred, out = []) {
  for (const c of n.children ?? []) {
    if (!c.tag) continue;
    if (pred(c)) out.push(c);
    findAll(c, pred, out);
  }
  return out;
}

function closest(n, tag, stop) {
  for (let p = n.parent; p && p !== stop; p = p.parent) if (p.tag === tag) return p;
  return null;
}

// ---------- course codes ----------

// Most course numbers have three digits. A few subjects use one or two (PD 1, PD 11, PD 20): those are
// read only after their own subject, so "Grade 12" or "STAT 2" in a sentence never looks like a course.
export const SHORT_SUBJECTS = ['PD'];
export const CODE_RE = new RegExp(String.raw`\b([A-Z]{2,8}) ?(\d{3}[A-Z]{0,2}|(?<=\b(?:${SHORT_SUBJECTS.join('|')}) ?)\d{1,2})\b`, 'g');
/** "CS135", "PD11": a course code as the site stores it. */
export const isCode = (c) => /^[A-Z]{2,8}\d{3}[A-Z]{0,2}$/.test(c) || new RegExp(`^(?:${SHORT_SUBJECTS.join('|')})\\d{1,2}$`).test(c);

/** "CS136L" → "CS 136L" */
export function fmtCode(code) {
  const m = /^([A-Z]+)(\d.*)$/.exec(code ?? '');
  return m ? `${m[1]} ${m[2]}` : String(code ?? '');
}

export const slug = (code) => String(code).toLowerCase();

export function codesIn(text) {
  return [...String(text).matchAll(CODE_RE)].map((m) => m[1] + m[2]);
}

// ---------- Kuali rule tree ----------

/** Kuali's rule sentence exactly as the calendar prints it, e.g. "Must have completed at least 1 of the following:". */
const lead = (n) => norm(n.lead);

/** <li> children of a list, looking through the <div> wrappers Kuali puts around nested groups. */
function listItems(ul) {
  const out = [];
  for (const c of ul.children) {
    if (!c.tag) continue;
    if (c.tag === 'li') out.push(c);
    else if (c.tag !== 'ul' && c.tag !== 'ol') out.push(...listItems(c));
  }
  return out;
}

/**
 * A rule sentence as pieces of text and program links, in the calendar's order:
 * "Enrolled in [H-Computer Science (BCS)], [H-Software Engineering]". Skips the nested course list.
 */
function segments(node, out = [], skipLists = true) {
  for (const c of node.children) {
    if (c.text !== undefined) out.push({ t: c.text });
    else if (c.tag === 'br') out.push({ t: ' ' });
    else if (c.tag === 'a' && (c.attrs.href ?? '').includes('/programs/')) out.push({ t: textOf(c), href: c.attrs.href });
    else if (skipLists && (c.tag === 'ul' || c.tag === 'ol')) continue;
    else segments(c, out, skipLists);
  }
  return out;
}

/** Collapse whitespace across pieces; drop empties. */
function tidy(segs) {
  const out = [];
  for (const seg of segs) {
    const t = seg.t.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
    if (!t) continue;
    const prev = out.at(-1);
    if (prev && !seg.href && !prev.href) prev.t += t;
    else out.push({ ...seg, t });
  }
  for (let i = 1; i < out.length; i++) if (out[i - 1].t.endsWith(' ') && out[i].t.startsWith(' ')) out[i].t = out[i].t.slice(1);
  if (out.length) {
    out[0].t = out[0].t.replace(/^ /, '');
    out.at(-1).t = out.at(-1).t.replace(/ $/, '');
  }
  return out.filter((x) => x.t);
}

const hasLinks = (segs) => segs.some((x) => x.href);

function directText(node) {
  return norm(node.children.filter((c) => !(c.tag === 'div' || c.tag === 'ul')).map(textOf).join(' '));
}

function liToNode(li) {
  const kids = elems(li);
  const sub = kids.find((c) => c.tag === 'ul');
  if (sub) {
    const head = kids.find((c) => c.tag === 'span');
    const label = norm(head ? textOf(head) : directText(li));
    if (/of the following/i.test(label) || !find(li, (n) => (n.attrs['data-test'] ?? '').endsWith('-result'))) {
      return { type: 'group', lead: label, items: listItems(sub).map(liToNode) };
    }
  }
  const result = find(li, (n) => (n.attrs['data-test'] ?? '').endsWith('-result')) ?? li;
  const full = norm(textOf(result));
  let lead = directText(result);
  const courses = [];
  const seen = new Set();
  for (const a of findAll(result, (n) => n.tag === 'a')) {
    const href = a.attrs.href ?? '';
    const label = norm(textOf(a));
    if (!href.includes('/courses/')) continue;
    const code = label.replace(/\s+/g, '').toUpperCase();
    if (!isCode(code) || seen.has(code)) continue;
    seen.add(code);
    const item = closest(a, 'li', result);
    let title = item ? norm(textOf(item)) : '';
    title = title.replace(label, '').replace(/^\s*[-–]\s*/, '');
    const units = /\((\d+(?:\.\d+)?)\)\s*$/.exec(title)?.[1] ?? null;
    title = title.replace(/\s*\(\d+(?:\.\d+)?\)\s*$/, '');
    courses.push({ code, title, units });
  }
  if (!courses.length) {
    // Inactive courses are listed as plain text: "Must have completed the following: BUS127W".
    const [head, ...rest] = full.split(':');
    const tail = norm(rest.join(':'));
    // Only when what follows the colon is a list of courses. "Complete 2 math courses from the following subject
    // codes: ACTSC, AMATH, CO, CS, MATH, PMATH, STAT (excluding CS100 and MATH103)" names the two courses it leaves
    // out: read as a list, the rule became "pick from CS 100 and MATH 103" and lost its subjects.
    const found = codesIn(tail);
    // Nor when it holds a range: "Complete 1 course from the following: CS440-CS498, any CS course at the 600- or
    // 700-level" is every course from CS 440 to CS 498, not those two. Left as words, Pathways reads the range.
    const ranged = /[A-Z]{2,8} ?\d{3}[A-Z]?\s*[-–]\s*(?:[A-Z]{2,8} ?)?\d{3}/.test(tail);
    const listed = found.length && !ranged && tail.replace(/\s+/g, '').toUpperCase().startsWith(found[0]) && !/\b(?:exclud|exclusive|except|other than)/i.test(tail);
    for (const code of listed ? found : []) {
      if (!seen.has(code)) {
        seen.add(code);
        courses.push({ code, title: '', units: null });
      }
    }
    if (courses.length) lead = `${head}:`;
  }
  if (!courses.length) {
    // Level, program, unit and free-text rules: "Students must be in level 3A or higher", "Enrolled in …".
    const segs = tidy(segments(result, [], false));
    return { type: 'text', text: full, ...(hasLinks(segs) && { segs }) };
  }
  if (!lead) lead = full;
  const segs = tidy(segments(result));
  return { type: 'rule', lead, courses, ...(hasLinks(segs) && { segs }) };
}

/** Lists that aren't inside another list. */
function topLists(node, out = []) {
  for (const c of node.children ?? []) {
    if (!c.tag) continue;
    if (c.tag === 'ul' || c.tag === 'ol') out.push(c);
    else topLists(c, out);
  }
  return out;
}

/** Kuali requisite HTML → array of nodes, or null when empty. Every rule in the HTML ends up in the tree. */
export function kualiToTree(html) {
  if (!html || !norm(html.replace(/<[^>]*>/g, ''))) return null;
  return nodeToTree(parseHtml(html));
}

/** The same, from an already-parsed node (programs.mjs reads one section of a program at a time). */
export function nodeToTree(root) {
  const items = topLists(root).flatMap(listItems).map(liToNode);
  const outside = tidy(segments(root));
  if (outside.length) {
    const text = norm(outside.map((x) => x.t).join(''));
    items.push({ type: 'text', text, ...(hasLinks(outside) && { segs: outside }) });
  }
  return items.length ? items : null;
}

/** Every course code referenced anywhere in a tree (rule lists and free text). */
export function treeCodes(tree, out = new Set()) {
  for (const n of tree ?? []) {
    if (n.type === 'group') treeCodes(n.items, out);
    else if (n.type === 'rule') n.courses.forEach((c) => out.add(c.code));
    else codesIn(n.text).forEach((c) => out.add(c));
  }
  return out;
}

/** Stable fingerprint for "did this change between calendar years". */
export function treeSignature(tree) {
  const walk = (ns) =>
    (ns ?? []).map((n) =>
      n.type === 'group' ? `${lead(n)}(${walk(n.items)})` : n.type === 'rule' ? `${lead(n)}[${n.courses.map((c) => c.code).sort()}]` : norm(n.text).toLowerCase(),
    ).join(';');
  return walk(tree);
}

// ---------- rendering ----------

/**
 * Where a course code links to. `known` is either a Set of codes with pages (link to /code/), or a linker
 * {has(code), href(code)} so a term's pages can keep you in that term (/1249/math631/).
 */
export const hrefFor = (known, code) => (typeof known.href === 'function' ? known.href(code) : known.has(code) ? `/${slug(code)}/` : null);

// An old calendar numbers some courses with one or two digits (CHE 35, GENE 21A, COOP 1).
const ANY_CODE_RE = /\b([A-Z]{2,8}) ?(\d{1,3}[A-Z]{0,2})\b/g;
/** Escape text and link any course code that exists on the site. known.short: codes of one or two digits too. */
export function linkCodes(text, known) {
  let out = '';
  let last = 0;
  for (const m of String(text).matchAll(known.short ? ANY_CODE_RE : CODE_RE)) {
    const code = m[1] + m[2];
    out += esc(text.slice(last, m.index));
    const href = hrefFor(known, code);
    const old = known.retired?.has?.(code); // a course that's no longer offered: linked, but marked
    out += href ? `<a class="cc${old ? ' gone' : ''}" href="${href}"${old ? ' title="No longer offered"' : ''}>${esc(fmtCode(code))}</a>` : esc(m[0]);
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

function courseItem(c, known) {
  const href = hrefFor(known, c.code);
  const old = known.retired?.has?.(c.code);
  const link = href
    ? `<a class="cc${old ? ' gone' : ''}" href="${href}"${old ? ' title="No longer offered"' : ''}>${esc(c.code)}</a>`
    : `<span class="cc gone" title="Not in the undergraduate calendar">${esc(c.code)}</span>`;
  const rest = [c.title && ` - ${esc(c.title)}`, c.units && ` (${esc(c.units)})`].filter(Boolean).join('');
  return `<li>${link}${rest ? `<span class="t">${rest}</span>` : ''}</li>`;
}

/** Tree → nested list HTML, in the calendar's own words. */
// calendarBase: the calendar page program links resolve against, or a function href → URL (or null for no link).
function sentence(text, segs, known, calendarBase) {
  if (!segs) return linkCodes(text, known);
  const to = (href) => (typeof calendarBase === 'function' ? calendarBase(href) : calendarBase ? calendarBase + href : null);
  return segs.map((x) => (x.href && to(x.href) ? `<a href="${esc(to(x.href))}">${esc(x.t)}</a>` : linkCodes(x.t, known))).join('');
}

/**
 * Tree → nested list HTML, in the calendar's own words. words(text): HTML to add after a rule in words (a
 * program page's courses that fit "2.0 units of ECON courses at the 200-level or above").
 */
export function renderTree(tree, known, calendarBase, { words } = {}) {
  const node = (n) => {
    if (n.type === 'group') return `<li class="g"><span class="lead">${esc(lead(n))}</span><ul>${n.items.map(node).join('')}</ul></li>`;
    if (n.type === 'rule') {
      const list = n.courses.length ? `<ul class="cl">${n.courses.map((c) => courseItem(c, known)).join('')}</ul>` : (words?.(lead(n)) ?? '');
      return `<li class="r"><span class="lead">${n.segs ? sentence(null, n.segs, known, calendarBase) : esc(lead(n))}</span>${list}</li>`;
    }
    return `<li class="x">${sentence(n.text, n.segs, known, calendarBase)}${words?.(n.text) ?? ''}</li>`;
  };
  return tree?.length ? `<ul class="req">${tree.map(node).join('')}</ul>` : '';
}

// ---------- requisites the way ucalendar and UW Flow print them ----------
//
// "One of CS 116, 136, 138, 146", "At least 60% in MATH 135 or 145", "Level at least 2A": the calendar's tree said in
// as few words as it takes, nothing left out. Kuali writes every rule from a short list of sentences, so each is read
// by its shape; a sentence that isn't one of them is printed as it is. The tree in the calendar's own words
// (renderTree) stays a tap away on a course's page.

const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const count = (w) => COUNT[String(w).toLowerCase()] ?? Number(w);
const NUMBER = ['', 'one', 'two', 'three', 'four', 'five'];

/** A rule's sentence, read: {n: how many of its courses ('all', or a number), grade, same: may be taken together, not}. */
function ruleShape(lead) {
  const t = lead.replace(/:$/, '');
  let m;
  if (/^Not completed\b/i.test(t) || /^Antireq$/i.test(t)) return { not: true, now: /enrolled/i.test(t) };
  if ((m = /^Must have completed? (?:at least )?(\d+|one|two|three|four|five) of(?: the)? following$/i.exec(t))) return { n: count(m[1]) };
  if (/^Must have completed?(?: the following)?$/i.test(t)) return { n: 'all' };
  if ((m = /^Earned a minimum grade of (\d+(?:\.\d+)?)% in each of the following$/i.exec(t))) return { n: 'all', grade: m[1] };
  if ((m = /^Earned a minimum grade of (\d+(?:\.\d+)?)% in at least (\d+|one|two|three|four|five) of the following$/i.exec(t))) return { n: count(m[2]), grade: m[1] };
  if ((m = /^Completed or concurrently enrolled in at least (\d+|one|two|three|four|five) of the following$/i.exec(t))) return { n: count(m[1]), same: true };
  if (/^Completed or concurrently enrolled in(?: the following)?$/i.test(t)) return { n: 'all', same: true };
  return null;
}

/**
 * The tree with nothing said twice: "all of" inside "all of" and "one of" inside "one of" opened up, a group of one
 * taken for its item, and courses any one of which will do gathered into one list. →
 *   {k: 'all', items} · {k: 'n', n, items} · {k: 'c', n, courses, grade, same} · {k: 'not', courses, now} ·
 *   {k: 't', text, segs} (a sentence of the calendar's, with the courses it goes on to list, if any: courses)
 */
export function readNeeds(tree) {
  // A subject's courses side by side, subjects in the order they came: "CS 115, 116, MATH 135".
  const together = (list) => [...new Set(list.map((c) => /^[A-Z]+/.exec(c.code)[0]))].flatMap((S) => list.filter((c) => /^[A-Z]+/.exec(c.code)[0] === S));
  const read = (n) => {
    if (n.type === 'text') return { k: 't', text: n.text, segs: n.segs };
    if (n.type === 'rule') {
      const s = ruleShape(lead(n));
      if (!s) return { k: 't', text: lead(n), segs: n.segs, courses: n.courses };
      if (s.not) return { k: 'not', courses: n.courses, now: s.now };
      const n_ = s.n === 'all' || s.n >= n.courses.length ? 'all' : s.n;
      return { k: 'c', n: n_, courses: n.courses, grade: s.grade ?? null, same: Boolean(s.same) };
    }
    const m = /^Complete (?:at least )?(all|\d+|one|two|three|four|five)(?: of)?(?: the)? following$/i.exec(lead(n).replace(/:$/, ''));
    if (!m) return { k: 'g', text: lead(n), items: n.items.map(read) };
    return group(/all/i.test(m[1]) ? 'all' : count(m[1]), n.items.map(read));
  };
  const group = (n, items) => {
    if (items.length === 1) return items[0];
    if (n === 'all' || n >= items.length) {
      const flat = items.flatMap((x) => (x.k === 'all' ? x.items : [x]));
      // Antirequisites come as "not completed nor enrolled in" and "not completed", the second for codes that have
      // stopped running: one list.
      const nots = flat.filter((x) => x.k === 'not');
      if (nots.length < 2) return { k: 'all', items: flat };
      const one = { k: 'not', courses: nots.flatMap((x) => x.courses).filter((c, i, all) => all.findIndex((y) => y.code === c.code) === i), now: true };
      const rest = flat.filter((x) => x.k !== 'not');
      return rest.length ? { k: 'all', items: [one, ...rest] } : one;
    }
    if (n !== 1) return { k: 'n', n, items };
    const out = [];
    for (const x of items.flatMap((y) => (y.k === 'n' && y.n === 1 ? y.items : [y]))) {
      const easy = x.k === 'c' && (x.n === 1 || x.courses.length === 1);
      const like = easy && out.find((y) => y.k === 'c' && y.any && y.grade === x.grade && y.same === x.same);
      if (like) like.courses = together([...like.courses, ...x.courses.filter((c) => !like.courses.some((y) => y.code === c.code))]);
      else out.push(easy ? { ...x, any: true, n: x.courses.length > 1 ? 1 : 'all' } : x);
      if (like) like.n = 1;
    }
    return out.length === 1 ? out[0] : { k: 'n', n: 1, items: out };
  };
  const all = (tree ?? []).map(read);
  return all.length ? group('all', all) : null;
}

/** "CS 116, 136, 138": each code a link, its subject said once in a run of them. last: the word before the last one. */
export function codeRun(courses, known, last = '') {
  let was = '';
  const one = (c) => {
    const [, S, N] = /^([A-Z]+)(.*)$/.exec(c.code) ?? [null, '', c.code];
    const href = hrefFor(known, c.code);
    // (One without a page is said in full: there's no link to carry its whole name.)
    const text = S === was && href ? N : fmtCode(c.code);
    was = S;
    const old = known.retired?.has?.(c.code);
    const title = [c.title, old && 'no longer offered'].filter(Boolean).join(', ');
    const name = text === N && S ? ` aria-label="${esc(fmtCode(c.code))}"` : '';
    return href ? `<a class="cc${old ? ' gone' : ''}" href="${href}"${name}${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</a>` : `<span class="cc gone" title="Not in the current calendar">${esc(text)}</span>`;
  };
  const xs = courses.map(one);
  return !last || xs.length < 2 ? xs.join(', ') : `${xs.slice(0, -1).join(', ')} ${last} ${xs.at(-1)}`;
}

/**
 * Kuali's own sentences, shorter: "Students must be in level 3A or higher" → "Level at least 3A". anti: under
 * "Antirequisites", where "Not completed nor concurrently enrolled in: All 200-level CS courses" is just the courses.
 */
function shortText(text, anti) {
  let m;
  if (anti && (m = /^Not completed (?:n?or (?:concurrently|currently) enrolled in(?: any of the following)?|any of the following)\s*:\s*(\S.*)$/i.exec(text))) return m[1];
  if ((m = /^Students must be in level (\d[A-Z]) or higher\.?$/i.exec(text))) return `Level at least ${m[1].toUpperCase()}`;
  if ((m = /^Students must be in level (\d[A-Z])\.?$/i.exec(text))) return `Level ${m[1].toUpperCase()}`;
  return null;
}

const upper = (s) => s.replace(/^((?:<[^>]+>)*)([a-z])/, (m, tags, ch) => tags + ch.toUpperCase());
/** A sentence of the calendar's in the middle of one of ours: "or enrolled in …". (Never a course's or a plan's name.) */
const lower = (s) => s.replace(/^(?:Enrolled|Earned|Students|Must|Obtained|Completed|Not|Level)\b/, (w) => w.toLowerCase());

/**
 * One part in words. deep: inside another part, so an "and" or an "or" of its own goes in brackets. coreq: said under
 * "Corequisites", where taking it at the same time goes without saying; anti: under "Antirequisites".
 */
function phrase(x, known, base, { deep = false, coreq = false, anti = false } = {}) {
  const opts = { deep: true, coreq, anti };
  if (x.k === 't') {
    const text = !x.segs && !x.courses && shortText(x.text, anti);
    const said = text ? linkCodes(text, known) : `${sentence(x.text, x.segs, known, base)}${x.courses?.length ? ` ${codeRun(x.courses, known)}` : ''}`;
    return deep ? lower(said) : said;
  }
  if (x.k === 'not') return codeRun(x.courses, known);
  if (x.k === 'c') {
    const n = x.courses.length;
    const list = x.n === 'all' ? codeRun(x.courses, known, 'and') : n === 2 ? codeRun(x.courses, known, 'or') : `${NUMBER[x.n] ?? x.n} of ${codeRun(x.courses, known)}`;
    const graded = x.grade ? `at least ${esc(x.grade)}% in ${x.n === 'all' && n > 1 ? 'each of ' : ''}${list}` : list;
    const said = x.same && !coreq ? `${graded} (or taken at the same time)` : graded;
    return deep && x.n === 'all' && n > 1 && !x.grade ? `(${said})` : said;
  }
  if (x.k === 'g') return `${esc(x.text)} ${x.items.map((y) => phrase(y, known, base, opts)).join('; ')}`;
  const parts = x.items.map((y) => phrase(y, known, base, opts));
  // Parts with an "or" or a comma of their own are kept apart by ", or", not by one more comma.
  const word = x.k === 'all' ? 'and' : 'or';
  const bare = parts.map((t) => t.replace(/<[^>]+>/g, ''));
  const plain = bare.every((t) => !/, | or | and /.test(t.replace(/^[([].*[)\]]$/, '')));
  const inner = x.k === 'n' && x.n > 1 ? `${NUMBER[x.n] ?? x.n} of these: ${parts.join('; ')}` : plain && parts.length > 2 ? `${parts.slice(0, -1).join(', ')} ${word} ${parts.at(-1)}` : parts.join(`${plain ? '' : ','} ${word} `);
  // Brackets in brackets, the way ucalendar had them: [(A or B) and (C or D)].
  return deep ? (/\((?!or taken)/.test(inner.replace(/<[^>]+>/g, '')) ? `[${inner}]` : `(${inner})`) : inner;
}

/** Whether a part reads better as a list of its own than in a sentence: three things or more, or groups in a group. */
const listed = (x) => (x.k === 'n' || x.k === 'all') && (x.items.length > 2 || x.items.some((y) => y.k === 'n' || y.k === 'all'));

/**
 * What a course needs, a line for each thing you need (a course's page). A choice with parts of its own is a short
 * list under "One of these:". '' for nothing.
 */
export function renderNeeds(tree, known, base, { coreq = false, anti = false } = {}) {
  const x = readNeeds(tree);
  if (!x) return '';
  const line = (y) => {
    if (!listed(y)) return upper(phrase(y, known, base, { coreq, anti }));
    return `${y.k === 'all' ? 'All' : upper(NUMBER[y.n] ?? String(y.n))} of these:<ul>${y.items.map((z) => `<li>${line(z)}</li>`).join('')}</ul>`;
  };
  const items = x.k === 'all' ? x.items : [x];
  return items.length === 1 && !listed(items[0]) ? `<p class="need">${line(items[0])}</p>` : `<ul class="need">${items.map((y) => `<li>${line(y)}</li>`).join('')}</ul>`;
}

/** The same on one line, the way a ucalendar entry ends: "One of CS 116, 136, 138; Level at least 2A". */
export function needsLine(tree, known, base, { coreq = false, anti = false } = {}) {
  const x = readNeeds(tree);
  if (!x) return '';
  return (x.k === 'all' ? x.items : [x]).map((y) => upper(phrase(y, known, base, { coreq, anti }))).join('; ');
}

const ALLOWED = new Set(['p', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'br', 'sup', 'sub']);

/** Kuali notes / description HTML → safe HTML with course codes linked. */
export function sanitize(html, known) {
  if (!html) return '';
  const root = parseHtml(html);
  const walk = (n) => {
    if (n.text !== undefined) return linkCodes(n.text, known);
    if (n.tag === 'script' || n.tag === 'style') return '';
    const inner = n.children.map(walk).join('');
    if (n.tag === 'br') return '<br>';
    if (ALLOWED.has(n.tag)) return `<${n.tag}>${inner}</${n.tag}>`;
    if (n.tag === 'div') return `${inner} `;
    return inner;
  };
  const out = walk(root).trim();
  return norm(out.replace(/<[^>]*>/g, '')) ? out : '';
}

/** "[Offered: F,W]" style hints that some descriptions/notes carry. */
export function offeredHint(...texts) {
  for (const t of texts) {
    const m = /Offered:\s*([FWS](?:\s*,\s*[FWS])*)/i.exec(norm(String(t ?? '').replace(/<[^>]*>/g, ' ')));
    if (m) return m[1].toUpperCase().split(/\s*,\s*/);
  }
  return null;
}
