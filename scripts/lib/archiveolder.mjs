// The 2019–20 and 2020–21 Undergraduate Calendars' program pages, laid out the way 2021–22's are, so
// archiveprograms.mjs reads all five archived years alike. What those two years do differently:
//   - lists written as lines with breaks between them ("Required courses (1.5 units):<br/>KIN 221<br/>KIN 320"),
//     where the later pages have lists: the Health minors, every engineering curriculum, Environment's plans;
//   - names the other way round ("Geography & Environmental Management Four-Year Honours (Regular and Co-op)"), and
//     a specialization's major only in the heading over the page ("School of Planning" › "Specializations");
//   - several plans on one page: Environment's minors, options and diplomas, and the specializations that Geography,
//     Geomatics, and Geography and Aviation share;
//   - a page each for the regular and the co-op version of a Science degree, which differ in their work terms and in
//     the term a course is meant for: the regular one is the plan, as in the calendars since.
// The words stay the calendar's own, in its order (Pathways shows them beside the checklist): what changes is the
// markup, and what the page is called for finding the same plan in later calendars (data-as, data-parent). Pages with
// a layout of their own have it in archivelayouts.mjs.
import { LAYOUTS } from './archivelayouts.mjs';
import { find, findAll, norm, parseHtml, textOf } from './requisites.mjs';

/** "School of Planning", "Department of Geography & Environmental Management" → what it's of. */
export const unitOf = (s) => norm(s).replace(/^(?:School|Department) of (?:the )?/i, '').replace(/^Bachelor of (?=Knowledge Integration$)/, '').replace(/\s*&\s*/g, ' and ');

const VOID = new Set(['br', 'hr', 'img', 'input', 'col']);
const BLOCK = /^(?:p|div|ul|ol|dl|table|blockquote|h[1-6]|hr|section|article|center|form)$/;
const KEEP = new Set(['colspan', 'rowspan', 'data-note']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s) => esc(s).replace(/"/g, '&quot;');
const el = (tag, children, attrs = {}) => ({ tag, attrs, children });
function html(n) {
  if (n.text !== undefined) return esc(n.text);
  // (Links go: the words are what's read and shown.)
  if (n.tag === 'a' || n.tag === 'span') return n.children.map(html).join('');
  const at = Object.entries(n.attrs ?? {})
    .filter(([k]) => KEEP.has(k))
    .map(([k, v]) => ` ${k}="${attr(v)}"`)
    .join('');
  return VOID.has(n.tag) ? `<${n.tag}${at} />` : `<${n.tag}${at}>${n.children.map(html).join('')}</${n.tag}>`;
}

// ---------------- a page as lines ----------------

const hasBlock = (n) => (n.children ?? []).some((c) => BLOCK.test(c.tag ?? '') || c.tag === 'li' || hasBlock(c));
// The small raised letters and signs a page marks courses with aren't part of its words ("List A" + ƚ).
const isMark = (c) => c.tag === 'sup' && !/^(?:st|nd|rd|th)$/i.test(norm(textOf(c)));
const wordsOf = (n) => (isMark(n) ? (norm(textOf(n)) ? '' : ' ') : n.children ? n.children.map(wordsOf).join('') : textOf(n));
const words = (nodes) => norm(nodes.map(wordsOf).join(''));

/** A page's content → its lines, [{d, kids, t, lv, b}]: d deep in lists, kids its words with their markup, lv a
 *  heading's level, b which block of the page it's in (lines with only a break between them share one); a table is one
 *  line ({d, table}). */
function linesOf(content) {
  const out = [];
  let b = 0;
  const walk = (node, d) => {
    let kids = [];
    b++;
    const flush = () => {
      // ("GEOG 471Remote Sensing Project": a space lost.)
      if (/^\s*[A-Z]{2,8} \d{3}[A-Z][a-z]/.test(kids.map(textOf).join(''))) kids = [{ text: norm(kids.map(textOf).join('')).replace(/^([A-Z]{2,8} \d{3})(?=[A-Z][a-z])/, '$1 ') }];
      if (norm(kids.map(textOf).join(''))) out.push({ d, kids, t: words(kids), b });
      kids = [];
    };
    for (const c of node.children ?? []) {
      if (!c.tag) kids.push(c);
      else if (c.tag === 'br' || c.tag === 'hr') flush();
      else if (c.tag === 'table') {
        flush();
        out.push({ d, table: c });
      } else if (/^(?:ul|ol|blockquote)$/.test(c.tag)) {
        flush();
        walk(c, d + 1);
        b++;
      } else if (/^h[1-6]$/.test(c.tag)) {
        flush();
        if (norm(textOf(c))) out.push({ d, kids: c.children, t: words(c.children), lv: Number(c.tag[1]), b: ++b });
        b++;
      } else if (BLOCK.test(c.tag) || c.tag === 'li' || hasBlock(c)) {
        flush();
        walk(c, d);
        b++;
      } else if (c.children?.some((x) => x.tag === 'br')) {
        // ("<strong>ENGL 109<br/>ENGL 129R</strong>": two lines.)
        for (const x of c.children) x.tag === 'br' ? flush() : kids.push(x);
      } else kids.push(c);
    }
    flush();
  };
  walk(content, 0);
  return out;
}

/** Lines → markup: headings, paragraphs, and nested lists for what's deeper. */
function fromLines(lines) {
  const out = [];
  // The open lists, outermost first: {d, ul}.
  let open = [];
  for (const x of lines) {
    // (A heading inside a list's item, over a list of its own: "2.5 units from the following lists:".)
    if (x.lv && x.d) {
      while (open.length && open.at(-1).d > x.d) open.pop();
      const over = open.at(-1)?.ul.children.at(-1);
      if (over) {
        over.children.push(el(`h${x.lv}`, x.kids));
        continue;
      }
    }
    if (x.table || x.lv || !x.d) {
      open = [];
      out.push(x.table ?? (x.lv ? el(`h${x.lv}`, x.kids) : el('p', x.kids, x.note ? { 'data-note': '' } : {})));
      continue;
    }
    while (open.length && open.at(-1).d > x.d) open.pop();
    if (!open.length || open.at(-1).d < x.d) {
      const ul = el('ul', []);
      const over = open.at(-1)?.ul.children.at(-1);
      (over ? over.children : out).push(ul);
      open.push({ d: x.d, ul });
    }
    open.at(-1).ul.children.push(el('li', [...x.kids], x.note ? { 'data-note': '' } : {}));
  }
  return out;
}

// "KIN 433* or KIN 472*", "or MSCI 211", "AFM 101 Introduction to …"
const CODE = /^(?:(?:or|and) )?[A-Z]{2,8} ?\d{3}[A-Z]{0,2}(?![A-Za-z\d])/;
const NUM = '(?:one|two|three|four|five|six|seven|eight|nine|ten|\\d{1,2})';
// A place for a course to be chosen, in a term or a year: "TE 1 Approved Technical Elective", "CSE 2 or TE 3* …",
// "One technical elective", "Five electives (2.5 units)", "One PHARM elective* (0.5 unit)", "400-level GEOG (2.5 units)", "10 courses (5.0 units) to
// fulfil degree requirements", "Electives (1.5 units)".
const SLOT = new RegExp(`^(?:(?:TE|CSE|NSE|ATE|LE)\\b.{0,90}|(?:${NUM} )?[^.:]{0,70}\\bElectives?\\b[^.:]{0,40}|${NUM} [A-Za-z ]{0,30}(?:elective|course)s?\\*{1,2} \\(\\d\\.\\d+ units?\\)|${NUM} (?:additional )?(?:electives?|courses?)† ?\\(\\d\\.\\d+ units?\\).{0,60}|${NUM} (?:additional )?(?:electives?|courses?) \\(\\d\\.\\d+ units?\\).{0,60}|\\d00-level (?:or higher )?[A-Z]{2,8}\\b.{0,60}\\(\\d\\.\\d+ units?\\))$`, 'i');
// Sentences that ask for electives: the School of Planning's, and Knowledge Integration's specializations.
const ASKS = /^(?:Students must complete any (?:one|two|three|four|five|six) elective courses \(|Students must take three STS related elective courses\b|One additional design-themed course\b|RULE \d\. At least )/;
// ("EARTH 390 Methods in Geological Mapping [Note: This course is offered after winter term exams are finished …]")
const isCourse = (t) => ASKS.test(t) || (t.replace(/ \[Note: [^\]]*\]$/, '').length < 170 && (CODE.test(t) || (SLOT.test(t) && !/^electives?$|^(?:recommended|suggested)\b/i.test(t))) && !/:$/.test(t));
// "Elective courses List A (0.5 unit):", "One of:"
const isLead = (t) => t.length < 170 && /:$/.test(t) && !CODE.test(t) && !/\.\s+[A-Z]/.test(t);
const plain = (x) => x && !x.table && !x.lv;

/** Two courses run together on a line ("GEOG 307 Societal Adaptation to Climate Change GEOG 309 Physical Climatology")
 *  → a line each. */
function apart(line) {
  if (!plain(line) || !CODE.test(line.t) || line.t.length > 400) return [line];
  const re = /(?<!\b(?:or|and|of|in|with|from|to|as|for|see|formerly|by|both|either|one|two|plus|than|except|is|a|the|taken|if))(?<=[a-z\d)†*‡\u0001]) (?=[A-Z]{2,8} \d{3}[A-Z]{0,2}\b†? [A-Z(])/;
  const said = norm(line.kids.map(textOf).join(''));
  const parts = said.split(re);
  return parts.length > 1 && parts.every((p) => CODE.test(p)) ? parts.map((p) => ({ ...line, kids: [{ text: p }], t: p })) : [line];
}

/** "Recommended Elective:" and the course under it: advice, shown and not asked for. */
const advice = (lines) => {
  let until = null;
  return lines.map((x, i) => {
    if (until && plain(x) && (x.d > until.d || (x.d === until.d && x.b === until.b))) return { ...x, note: true };
    until = plain(x) && /^(?:some )?(?:recommended|suggested)\b.*:$/i.test(x.t) && plain(lines[i + 1]) ? x : null;
    return until ? { ...x, note: true } : x;
  });
};

/** "Tourism Development elective courses (5.0 units):", "Select from the following list:" and the list: the first line
 *  is the list's lead, and the second only says so. */
const selects = (lines) => lines.map((x, i) => (i && plain(x) && x.d && lines[i - 1].d === x.d && /:$/.test(lines[i - 1].t ?? '') && lines[i + 1]?.d > x.d && /^(?:select|choose) from the following(?: list)?:?$/i.test(x.t) ? { ...x, d: lines[i + 1].d, note: true } : x));

/** The lists a page's lines make, as lists: courses one after another, and the line ending in a colon over them. */
function listed(lines) {
  const out = [];
  for (let i = 0; i < lines.length; ) {
    const x = lines[i];
    const same = (k) => plain(lines[k]) && lines[k].d === x.d;
    const upTo = (k, block = null) => {
      while (same(k) && isCourse(lines[k].t) && (block === null || lines[k].b === block)) k++;
      return k;
    };
    const deeper = (y, by) => ({ ...y, d: y.d + by });
    // "2.0 units of Elective Courses:", "Any three courses from the following list": a heading that is its list's lead.
    if (x.lv && !x.d && /^(?:any )?(?:\d\.\d+ units of elective courses:?|(?:one|two|three|four|five|six) .*\bfrom the following(?: list)?:?)$/i.test(x.t) && lines[i + 1] && plain(lines[i + 1]) && (lines[i + 1].d || CODE.test(lines[i + 1].t))) {
      const by = lines[i + 1].d ? 1 : 2;
      let to = i + 1;
      while (to < lines.length && plain(lines[to]) && (lines[to].d || isCourse(lines[to].t))) to++;
      out.push({ ...x, lv: 0, d: 1 }, ...lines.slice(i + 1, to).map((y) => deeper(y, by)));
      i = to;
      continue;
    }
    if (plain(x) && !x.note && isLead(x.t) && same(i + 1) && CODE.test(lines[i + 1].t)) {
      // (Its own block's: "One of:", two courses, and then "Three electives (1.5 units)" in a paragraph of its own.)
      const to = upTo(i + 1, lines[i + 1].b);
      out.push(deeper(x, x.d ? 0 : 1), ...lines.slice(i + 1, to).map((y) => deeper(y, x.d ? 1 : 2)));
      i = to;
      continue;
    }
    const to = plain(x) && !x.d ? upTo(i) : i;
    if (to > i && (to - i > 1 || (out.length && plain(out.at(-1)) && out.at(-1).d) || !CODE.test(x.t))) {
      out.push(...lines.slice(i, to).map((y) => deeper(y, 1)));
      i = to;
      continue;
    }
    out.push(x);
    i++;
  }
  return out;
}

// ---------------- a layout of a page's own ----------------

const tight = (s) => String(s).replace(/\s+/g, '');
/**
 * A layout (archivelayouts.mjs) over a page's lines, at each place its words are: the same words, as nested lists.
 * Every word of it must be there, in order; null where they aren't, and the page stays as it is.
 */
function lay(lines, layout) {
  const want = layout
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const [, pad, mark, text] = /^( *)((?:~|#+) ?)?(.*)$/.exec(l);
      const more = text.length > 1 && text.endsWith('…');
      return { d: pad.length / 2, note: mark?.startsWith('~'), lv: mark?.startsWith('#') ? mark.trim().length : 0, any: text === '…', more, t: more ? text.slice(0, -1) : text };
    });
  const src = lines.map((l) => (l.table ? null : norm(l.kids.map(textOf).join(''))));
  // One line of the layout at a place on the page ([line, characters in]) → the place after it, or null.
  const eat = (w, at) => {
    let [i, k] = at;
    let left = tight(w.t);
    let said = '';
    while (left) {
      while (i < src.length && src[i] !== null && !src[i].slice(k).trim()) [i, k] = [i + 1, 0];
      if (i >= src.length || src[i] === null) return null;
      const rest = src[i].slice(k);
      let a = 0;
      let b = 0;
      while (a < rest.length && b < left.length) {
        if (/\s/.test(rest[a])) a++;
        else if (rest[a] === left[b]) (a++, b++);
        else return null;
      }
      said += `${said ? ' ' : ''}${rest.slice(0, a).trim()}`;
      left = left.slice(b);
      k += a;
    }
    if (w.more) {
      said = `${said}${src[i].slice(k)}`;
      k = src[i].length;
    }
    if (!src[i].slice(k).trim()) [i, k] = [i + 1, 0];
    return { at: [i, k], said };
  };
  const all = [];
  let found = false;
  for (let from = 0; from < lines.length; from++) {
    if (src[from] === null || !eat(want[0], [from, 0])) {
      all.push(lines[from]);
      continue;
    }
    const out = [];
    let at = [from, 0];
    let ok = true;
    for (let w = 0; w < want.length && ok; w++) {
      if (want[w].any) {
        const some = [];
        while (at[0] < lines.length && !(want[w + 1] && src[at[0]] !== null && eat(want[w + 1], at))) {
          some.push(lines[at[0]]);
          at = [at[0] + 1, 0];
        }
        if (want[w + 1] && at[0] >= lines.length) ok = false;
        const top = Math.min(...some.map((l) => l.d));
        out.push(...some.map((l) => ({ ...l, d: l.d - top + want[w].d, note: want[w].note })));
        continue;
      }
      const got = eat(want[w], at);
      if (!got) ok = false;
      else {
        out.push({ d: want[w].d, kids: [{ text: got.said }], t: got.said, note: want[w].note, lv: want[w].lv });
        at = got.at;
      }
    }
    // (The layout's last line ends where a line of the page does.)
    if (!ok || at[1] !== 0) {
      all.push(lines[from]);
      continue;
    }
    all.push(...out);
    found = true;
    from = at[0] - 1;
  }
  return found ? all : null;
}

// ---------------- what a page is called ----------------

/** A title as the later calendars word it: "X Three-Year General" → "Three-Year General X"; "(Regular & Co-op)" goes. */
export function laterTitle(title) {
  const t = norm(title)
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s*\((?:Regular|Co-op)(?: (?:and|or) (?:Regular|Co-op))?\)$/i, '')
    .replace(/ Co-op(?:erative)? and Regular$/i, '')
    .replace(/^(Honours .+) Requirements$/, '$1')
    .replace(/^Joint Honours with /, 'Joint Honours ');
  const m = /^(.+?),? (Joint Honours|Three-Year General|Four-Year Honours|Honours)$/.exec(t);
  return m ? `${m[2].replace('Four-Year ', '')} ${m[1]}` : t;
}
// Not plans of study: rules, work terms, what every program shares, and lists of what's elsewhere.
const NOT_A_PLAN = /^(?:accelerated master|co-operative (?:education|program) requirements|co-operative program evaluation|faculty policies|first-year engineering|global studies courses|language courses|program evaluation|work terms|rules$|joint honours academic plans with|joint honours with knowledge integration$)/i;

// Environment's pages of several plans, a heading each.
const SEVERAL = /^(?:minors|options|diplomas)$/i;
// The majors that share the page of Geography's specializations, and the one each of them doesn't take.
const GEOGRAPHY = [
  ['Geography and Environmental Management', null],
  ['Geomatics', 'Geomatics'],
  ['Geography and Aviation', 'Aviation'],
];

// A page of two degrees, a heading each, and what later calendars call them: up to 2021–22 Kinesiology's honours and
// general degrees share one. (The course sequences under them are for both, and only suggest an order.)
const TWO = [[/\/(?:AHS|HEA)-Honours-and-General-Kinesiology/, { Honours: 'Honours Kinesiology', General: 'General Kinesiology' }]];
/** Lines under each of a page's degrees: [{h, as, lines}], or null for a page of one. */
function degreesOf(url, lines) {
  const heads = TWO.find(([re]) => re.test(url))?.[1];
  if (!heads) return null;
  const parts = [];
  for (const l of lines) {
    if (l.lv && heads[l.t]) parts.push({ h: l.t, as: heads[l.t], lv: l.lv, lines: [] });
    else if (parts.length && l.lv && l.lv <= parts.at(-1).lv) break;
    else if (parts.length) parts.at(-1).lines.push(l);
  }
  return parts;
}

// Computer Engineering and Electrical Engineering, one page up to 2019–20, whose table of terms says whose each row is
// ("CE or EE": both, CE or EE): a page each, as in the calendars since.
const SHARED = [/\/ENG-Computer-Engineering-Electrical-Engineering/, { CE: 'Computer Engineering', EE: 'Electrical Engineering' }];
/** That table, with one major's rows and without the column that says so; and the page's others without what's not for it ("ECE 209 …
 *  Note that ECE 209 cannot count as an NSE for Electrical Engineering students"). */
function rowsOf(table, key) {
  const cells = (tr) => tr.children.filter((c) => c.tag === 'td' || c.tag === 'th');
  const all = findAll(table, (n) => n.tag === 'tr');
  const rows = all.filter((tr) => !textOf(tr).includes(`cannot count as an NSE for ${SHARED[1][key]} students`));
  if (norm(textOf(cells(rows[0])[1] ?? { children: [] })) !== 'CE or EE') return rows.length < all.length ? el('table', rows) : table;
  const out = [];
  let term = [];
  for (const tr of rows) {
    const c = cells(tr);
    const at = c.findIndex((x) => /^(?:both|CE|EE|CE or EE)$/.test(norm(textOf(x))));
    if (at > 0) term = c.slice(0, at).map((x) => el('td', x.children));
    const whose = norm(textOf(c[at] ?? { children: [] }));
    if (whose !== key && whose !== 'both' && whose !== 'CE or EE') continue;
    out.push(el('tr', [...term, ...c.slice(at + 1)]));
    term = [];
  }
  return el('table', out);
}

// A plan at the end of another's page, under a heading of its own.
const AT_THE_END = [/\/ENG-Systems-Design-Engineering/, /^(Computer Option) for Systems Design Engineering Students$/];

const readPage = (p) => {
  const root = parseHtml(p.html);
  const byId = (id) => find(root, (n) => n.attrs?.id === `ctl00_contentMain_${id}`);
  const t = (n) => norm(textOf(n ?? { children: [] }));
  return { url: p.url, top: t(find(root, (n) => n.tag === 'h1')), section: t(byId('lblBottomTitle')), title: t(byId('lblPageTitle')), content: byId('lblContent') };
};
const writePage = (x, content, { as = laterTitle(x.title), title = x.title, parent = '', at = '' } = {}) => ({
  url: x.url + at,
  html:
    `<h1>${esc(x.top)}</h1><span id="ctl00_contentMain_lblBottomTitle" class="sectionName"><h2>${esc(x.section)}</h2></span>` +
    `<span id="ctl00_contentMain_lblPageTitle" class="pageTitle" data-as="${attr(as)}"${parent ? ` data-parent="${attr(parent)}"` : ''}>${esc(title)}</span>` +
    `<span id="ctl00_contentMain_lblContent" class="MainContent">${content.map(html).join('')}</span>`,
});

/** A later year's pages, with a page of two degrees as a page each. */
export function splitPages(pages) {
  return pages.flatMap((p) => {
    if (!TWO.some(([re]) => re.test(p.url))) return [p];
    const x = readPage(p);
    const parts = x.content ? degreesOf(p.url, linesOf(x.content)) : null;
    return parts?.length ? parts.map(({ h, as, lines }) => writePage(x, fromLines(lines), { as, title: as, at: `#${h.toLowerCase()}` })) : [p];
  });
}

/**
 * One year's pages ([{url, html}], fetch-archive-programs.mjs) → the same, as 2021–22 would have them. A plan that was
 * one of several on its page is a page of its own (its address with a #). used: which layouts found their place
 * (a Set to fill, for the tests).
 */
export function olderPages(pages, used = new Set()) {
  const out = [];
  const regular = new Set();
  const read = pages.map((p) => {
    const x = readPage(p);
    if (/^Honours (?!Co-operative )/.test(x.title)) regular.add(x.title);
    return x;
  });
  const page = (x, content, more) => out.push(writePage(x, content, more));
  const slug = (s) => `#${s.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  // The page's lines with its layouts and lists.
  const tidy = (x, lines) => {
    for (const [name, layout] of LAYOUTS) {
      if (!name.test(x.url)) continue;
      const laid = lay(lines, layout);
      if (!laid) continue;
      used.add(layout);
      lines = laid;
    }
    return fromLines(listed(selects(advice(lines.flatMap(apart)))));
  };
  for (const x of read) {
    if (!x.content || NOT_A_PLAN.test(x.title)) continue;
    // (The co-op page of a degree with a regular one.)
    if (/^Honours Co-operative /.test(x.title) && regular.has(x.title.replace('Co-operative ', ''))) continue;
    const shared = /^specializations$/i.test(x.title) && /Geography/.test(x.top);
    if (SEVERAL.test(x.title) || shared) {
      // What's under each of the page's main headings that has courses under it.
      const lines = linesOf(x.content);
      const top = Math.min(...lines.filter((l) => l.lv && !/^(?:legend|notes?|courses offered by specialization)$/i.test(l.t)).map((l) => l.lv));
      const parts = [];
      for (const l of lines) {
        if (l.lv === top && !/^(?:legend|notes?|courses offered by specialization)$/i.test(l.t)) parts.push({ h: l.t, under: [] });
        else if (parts.length) parts.at(-1).under.push(l);
      }
      for (const { h, under } of parts) {
        const at = (extra) => slug(`${extra}${h}`);
        if (!shared) page(x, tidy({ ...x, url: x.url + at('') }, under), { as: laterTitle(h), title: h, at: at('') });
        else for (const [major, not] of GEOGRAPHY) if (h !== not) page(x, tidy({ ...x, url: x.url + at(`${major} `) }, under), { as: `${h} Specialization`, title: h, parent: major, at: at(`${major} `) });
      }
      continue;
    }
    if (SHARED[0].test(x.url)) {
      const lines = linesOf(x.content);
      for (const [key, as] of Object.entries(SHARED[1])) {
        // ("The following courses are offered in the core curriculum in Electrical Engineering but are considered TE courses
        // for Computer Engineering: …": Computer Engineering's.)
        const mine = lines.filter((l) => !/\bconsidered TE courses for (?:Computer|Electrical) Engineering\b/.test(l.t ?? '') || l.t.includes(`considered TE courses for ${as}`));
        page(x, tidy(x, mine.map((l) => (l.table ? { ...l, table: rowsOf(l.table, key) } : l))), { as, title: as, at: slug(as) });
      }
      continue;
    }
    if (AT_THE_END[0].test(x.url)) {
      const lines = linesOf(x.content);
      const from = lines.findIndex((l) => l.lv && AT_THE_END[1].test(l.t));
      if (from > 0) {
        const { t } = lines[from];
        const at = slug(AT_THE_END[1].exec(t)[1]);
        page(x, tidy(x, lines.slice(0, from)));
        page(x, tidy({ ...x, url: x.url + at }, lines.slice(from + 1)), { as: t, title: t, at });
        continue;
      }
    }
    const two = degreesOf(x.url, linesOf(x.content));
    if (two?.length) {
      for (const { h, as, lines } of two) page(x, tidy(x, lines), { as, title: as, at: `#${h.toLowerCase()}` });
      continue;
    }
    const spec = /\bspecialization\b/i.test(x.title) || /^specializations?$/i.test(x.section);
    const parent = !spec ? '' : /^specializations?$/i.test(x.section) ? unitOf(x.top) : /^(?:Department of Kinesiology|Bachelor of Knowledge Integration)$/.test(x.section) ? unitOf(x.section) : '';
    const as = laterTitle(x.title);
    // (Block quotes and tables inside a list's items are read as they are: Mathematics, the Biomechanics Option.)
    const asIs = find(x.content, (n) => n.tag === 'blockquote' || (n.tag === 'li' && find(n, (y) => y.tag === 'table'))) && !LAYOUTS.some(([name]) => name.test(x.url));
    page(x, asIs ? x.content.children : tidy(x, linesOf(x.content)), { parent, as: spec && !/\bspecialization\b/i.test(as) ? `${as} Specialization` : as });
  }
  return out;
}
