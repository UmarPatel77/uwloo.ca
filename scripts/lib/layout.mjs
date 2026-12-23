// How a page is laid out: one HTML for every screen, and site/style.css ("Layout") decides from the room there is.
//   rail   what the page is and the ways around it: its name, its facts, the years or terms, a filter, a contents list
//   sheet  what's in it
// On a phone the sheet follows the rail. From a small laptop up they stand side by side, the rail stays in view, and
// the sheet's own pieces go in as many columns as it has room for (container queries on .sheet).

const TAGS = /<[^>]+>/g;
/** A heading's words: no counts or asides (.t) and no pills (.kd), which are for beside the heading itself. */
const words = (h) => h.replace(/<(span|a) class="(?:t|kd[^"]*|chg-tag)"[^>]*>[\s\S]*?<\/\1>/g, '').replace(TAGS, '').replace(/\s+/g, ' ').trim();

/** "On this page": a link to every <h2 id> in the sheet. Shown beside it only (a phone has the page's own order). */
export function contents(sheet, min = 4) {
  const items = [...sheet.matchAll(/<h2\b[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map(([, id, h]) => [id, words(h)]).filter(([, w]) => w);
  if (items.length < min) return '';
  return `<nav class="toc toc-side" aria-label="On this page"><p class="toc-h">On this page</p><ul>${items.map(([id, w]) => `<li><a href="#${id}">${w}</a></li>`).join('')}</ul></nav>`;
}

/** A page's two parts. toc: whether the rail ends with the sheet's contents (off where it has its own way around). */
export const split = (rail, sheet, { toc = false } = {}) => `<div class="split">
<div class="rail">
${rail}${toc ? `\n${contents(sheet)}` : ''}
</div>
<div class="sheet">
${sheet}
</div>
</div>`;

/**
 * A box that narrows a page's own list as you type; app.js does the narrowing. list: the lines' selector (a line is
 * found by data-s, or its words); groups: what to hide once it has no line left; ask: the box's placeholder. code: an
 * address a course code typed goes to instead (/exchange/cs488).
 */
export const finder = (list, groups, ask, { code = '' } = {}) =>
  `<div class="pfilter"><label class="vh" for="pf">Narrow the list</label><input id="pf" type="search" placeholder="${ask}" autocomplete="off" autocapitalize="none" spellcheck="false" data-find="${list}" data-groups="${groups}"${code ? ` data-code="${code}"` : ''}><p class="t" id="pf-none" role="status" hidden></p></div>`;

/** A list's groups as links with their counts: in a row on a phone, down the rail beside the list. groups: [[id, name, n]] */
export const jumpTo = (label, groups) =>
  groups.length < 2
    ? ''
    : `<nav class="jumps" aria-label="${label}">${groups.map(([id, name, n]) => `<a href="#${id}">${name}${n ? ` <span class="t">${n}</span>` : ''}</a>`).join('')}</nav>`;

/** Where to cut a run of sections so its first part has a bit over half of the words (the first stack is the wider). */
function halves(html) {
  const parts = html.split(/\n(?=<section\b)/);
  const size = parts.map((p) => p.replace(TAGS, '').length);
  const total = size.reduce((n, x) => n + x, 0);
  let cut = 1;
  for (let n = size[0]; cut < parts.length - 1 && n + size[cut] / 2 < total * 0.6; n += size[cut++]);
  return [parts.slice(0, cut).join('\n'), parts.slice(cut).join('\n')];
}

/**
 * Two stacks of sections, side by side where there's room and one after the other where there isn't: uneven pieces
 * leave no gaps the way rows of a grid would. A page with nothing for one of them has the other's sections in both,
 * and a single section stands alone.
 */
export function stacks(first, second) {
  let [a, b] = [first.trim(), second.trim()];
  if (!a || !b) [a, b] = halves(a || b);
  if (!b) return a;
  return `<div class="stacks">
<div class="stack">
${a}
</div>
<div class="stack">
${b}
</div>
</div>`;
}
