// A term's courses (/2627w/): find one, or narrow the list to what suits you. The page works without this file as a
// list of subjects to open; this adds the filters. What matches what is filter.js; what a saved degree plan or
// timetable says is yours.js, read only when someone asks for it. The filters are kept in the address, so a view can be
// sent to someone and Back returns to it, and in the links to the other terms, so the next one opens the same way.
const V = new URL(import.meta.url).search;
const F = await import(`/terms/filter.js${V}`);
const Plans = await import(`/timetable/plans.js${V}`);

const $ = (id) => document.getElementById(id);
const data = JSON.parse($('tm-data').textContent);
const box = document.querySelector('[data-tm]');
const all = $('tm-all');
const res = $('tm-res');
const list = $('tm-list');
const PAGE = 60;
const n = (x) => x.toLocaleString('en-CA');
const plural = (x, w) => `${n(x)} ${w}${x === 1 ? '' : 's'}`;

const Prog = $('tm-prog') ? await import(`/terms/program.js${V}`) : null;
const bitOf = new Map(data.as.map(([id], i) => [id, 2 ** i]));
const rows = [...all.querySelectorAll('.tm-l > li')].map((li, at) => {
  const shown = li.querySelector('.cc').textContent;
  const key = shown.replace(/\s+/g, '');
  const num = Number(/\d+/.exec(key)?.[0] ?? 0);
  // Words match from their start: "cs" finds CS courses, not ACTSC or Physics.
  const text = ` ${`${shown} ${li.querySelector('.tm-t').textContent} ${li.querySelector('.tm-p')?.textContent ?? ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ')}`;
  return { li, at, key, code: key.toLowerCase(), text, l: num < 100 ? '' : num >= 500 ? '5' : String(num)[0], f: li.closest('.tm-g').dataset.f, d: data.r[at] };
});

// (The ones that go by what's yours have no chip until it's been read: setYours.)
const chipFor = (k, v) => ['ready', 'counts', 'fits', 'fresh'].includes(k) || Boolean((k === 'sort' ? $('tm-top') : box).querySelector(k === 'sort' ? `[data-sort="${v}"]` : `[data-k="${k}"]${v === undefined ? '' : `[data-v="${v}"]`}`));
let s = F.kept(F.fromQuery(location.search, [...bitOf.keys()]), chipFor);
if (!Prog) s.need = s.p = [];
const others = [...document.querySelectorAll('.tm-nav a')].filter((a) => a.pathname !== location.pathname);
let shown = PAGE;
let mine = null; // {taken, ready, counts, fits}: from what's saved in this browser, once it's been read
let hits = [];

// ---------------- the list ----------------

const DAY = { M: 1, T: 2, W: 4, Th: 8, F: 16 };
const hhmm = (v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(2));
const asBits = (ids) => ids.reduce((t, id) => t + bitOf.get(id), 0);
const pick = (state) => {
  const how = { find: F.finder(state.q), asBits: asBits(state.as), mine, needs: needsIn(state.need) };
  return rows.filter((r) => F.matches(r, state, how));
};
/** The filters with one chip as if it were the only one of its kind that's on: what choosing it would leave. */
function having(b) {
  const { k, v } = b.dataset;
  if (['l', 'as', 'f', 'need'].includes(k)) return { ...s, [k]: [v] };
  if (k === 'u') return { ...s, u: [Number(v)] };
  if (k === 'off') return { ...s, off: s.off | DAY[v] };
  if (k === 'from' || k === 'to') return { ...s, [k]: hhmm(v) };
  return { ...s, [k]: 1 };
}
const isOn = (b) => {
  const { k, v } = b.dataset;
  if (['l', 'as', 'f', 'need'].includes(k)) return s[k].includes(v);
  if (k === 'u') return s.u.includes(Number(v));
  if (k === 'off') return Boolean(s.off & DAY[v]);
  if (k === 'from' || k === 'to') return s[k] === hhmm(v);
  return Boolean(s[k]);
};
function press(b) {
  const { k, v } = b.dataset;
  const on = isOn(b);
  if (['l', 'as', 'f', 'need'].includes(k)) s[k] = on ? s[k].filter((x) => x !== v) : [...s[k], v];
  else if (k === 'u') s.u = on ? s.u.filter((x) => x !== Number(v)) : [...s.u, Number(v)];
  else if (k === 'off') s.off ^= DAY[v];
  else if (k === 'from' || k === 'to') s[k] = on ? 0 : hhmm(v);
  else s[k] = on ? 0 : 1;
}

/** A row for the results, which also says what it could count as for the program picked. */
function copyOf(r) {
  const li = r.li.cloneNode(true);
  const as = prog.rules ? prog.rules.lists.filter((x) => x.codes.has(r.key)).map((x) => x.label) : [];
  if (prog.rules?.named.has(r.key)) as.unshift('required by name');
  if (as.length) {
    const el = document.createElement('span');
    el.className = 'tm-c';
    el.textContent = `For your program: ${as.slice(0, 3).join(' · ')}${as.length > 3 ? ` · ${as.length - 3} more` : ''}`;
    (li.querySelector('.tm-m') ?? li.querySelector('.tm-s')).append(el);
  }
  return li;
}

const chips = () => [...box.querySelectorAll('[data-k]')];
let later = 0;
/** How many each chip would leave, after the list itself is drawn. */
function countChips() {
  clearTimeout(later);
  later = setTimeout(() => {
    for (const b of chips()) {
      // The ones that read a saved plan have no number until it's been read.
      const unread = (['ready', 'counts', 'fresh'].includes(b.dataset.k) && !mine?.taken) || (b.dataset.k === 'fits' && !mine?.fits);
      const left = unread ? null : pick(having(b)).length;
      b.lastElementChild.textContent = left == null ? '' : n(left);
      b.classList.toggle('none', left === 0 && !isOn(b));
    }
  }, 30);
}

function draw({ keep = false } = {}) {
  const on = F.active(s);
  if (!keep) shown = PAGE;
  hits = on ? F.ordered(pick(s), s.sort) : [];
  for (const b of chips()) b.setAttribute('aria-pressed', String(isOn(b)));
  for (const b of $('tm-top').querySelectorAll('[data-sort]')) b.setAttribute('aria-pressed', String(b.dataset.sort === s.sort));
  all.hidden = on;
  res.hidden = !on;
  // Copies, so the subjects stay as they are underneath.
  list.replaceChildren(...hits.slice(0, shown).map(copyOf));
  const more = hits.length - shown;
  $('tm-more').hidden = more <= 0;
  $('tm-more').textContent = more > 0 ? `Show ${n(Math.min(PAGE, more))} more of ${n(more)}` : '';
  const word = plural(hits.length, 'course');
  $('tm-rh').textContent = !on ? $('tm-rh').dataset.all : !hits.length ? 'No course matches all of that' : word;
  $('tm-top').querySelector('.tm-acts').hidden = !on;
  $('tm-n').textContent = hits.length ? word : 'No match';
  $('tm-now').hidden = !on;
  $('tm-see').hidden = !hits.length;
  for (const b of document.querySelectorAll('[data-do="link"]')) b.textContent = 'Copy link';
  res.classList.toggle('q', Boolean(s.q));
  // A folded part with something on in it says how many.
  for (const d of box.querySelectorAll('.tf-more')) {
    const k = d.querySelectorAll('[data-k][aria-pressed="true"]').length;
    d.querySelector('summary small').textContent = k ? `${k} on` : '';
  }
  countChips();
  const asked = F.toQuery(s);
  history.replaceState(history.state, '', `${location.pathname}${asked}${on ? '' : location.hash}`);
  for (const a of others) a.search = asked;
}

$('tm-more').addEventListener('click', () => {
  const from = shown;
  shown += PAGE;
  list.append(...hits.slice(from, shown).map(copyOf));
  const more = hits.length - shown;
  $('tm-more').hidden = more <= 0;
  $('tm-more').textContent = more > 0 ? `Show ${n(Math.min(PAGE, more))} more of ${n(more)}` : '';
  list.children[from]?.querySelector('a, button')?.focus({ preventScroll: true });
});

// ---------------- your program: what its own rules leave to choose ----------------

// {y, p}: the calendar's year and the plans picked; rules: what program.js makes of them; from: 'here', 'pathways' or
// 'link' (someone else's address, which doesn't change what's saved here).
const prog = { y: 0, p: [], rules: null, years: [], from: 'here', adding: false };
const say2 = (text) => {
  const el = $('tm-prog')?.querySelector('.tf-busy');
  if (el) el.textContent = text;
};
/** The codes that would meet any of these requirements, or null while the calendar's still being read. */
function needsIn(ids) {
  if (!ids.length || !prog.rules) return null;
  const out = new Set();
  for (const id of ids) for (const c of id === 'named' ? prog.rules.named : (prog.rules.lists.find((x) => x.id === id)?.codes ?? [])) out.add(c);
  return out;
}
const h = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function drawProgram() {
  if (!Prog) return;
  const R = prog.rules;
  const chip = (id, label, more = '') => `<button type="button" data-k="need" data-v="${h(id)}" aria-pressed="false">${h(label)}${more ? ` <i>${h(more)}</i>` : ''}<small></small></button>`;
  const row = (name, list, note = '') => `<div class="tf-row" role="group" aria-label="${h(name)}"><span class="tf-n">${h(name)}${note ? ` <span class="t">${h(note)}</span>` : ''}</span><span class="tf-c">${list.join('')}</span></div>`;
  $('tm-chosen').innerHTML = R ? `${R.plans.map((p) => `<button type="button" class="tf-plan" data-drop="${h(p.s)}" aria-label="Take off ${h(`${p.name}, ${p.kind}`)}">${h(p.name)} <i>${h(p.kind)}</i> ✕</button>`).join('')}${R.plans.length < Prog.MOST && !prog.adding ? '<button type="button" id="tm-addp">+ Minor or option</button>' : ''}` : '';
  $('tm-p').hidden = Boolean(R && !prog.adding);
  $('tm-p').placeholder = R ? 'A minor or option: psych minor, ai option…' : 'Your program: economics, mech eng…';
  let out = '';
  if (R) {
    // How many to pick, beside a name that doesn't say ("Humanities"), or once some are done.
    const amount = (x) => (x.left && (R.mine || !/\d|^(?:One|Two|Three|Four|Five|Six|Seven|Eight)\b/.test(x.label)) ? `pick ${x.left}${R.mine ? ' more' : ''}` : '');
    const big = R.lists.filter((x) => !x.small && !x.group);
    const small = R.lists.filter((x) => x.small);
    const groups = [...new Set(R.lists.map((x) => x.group).filter(Boolean))];
    if (big.length) out += row('What it leaves you to choose', big.map((x) => chip(x.id, x.label, amount(x))));
    for (const g of groups) out += row(g.replace(/^./, (c) => c.toUpperCase()), R.lists.filter((x) => x.group === g).map((x) => chip(x.id, x.label)));
    const must = [R.named.size ? chip('named', 'Required by name') : '', ...small.map((x) => chip(x.id, x.label))].filter(Boolean);
    if (must.length > 7) out += `<details class="tf-more"${s.need.some((id) => id === 'named' || small.some((x) => x.id === id)) ? ' open' : ''}><summary>Required: ${must.length} to look for <small></small></summary><div class="tf-row"><span class="tf-c">${must.join('')}</span></div></details>`;
    else if (must.length) out += row('Required', must);
    if (!R.lists.length && !R.named.size) out += '<p class="t">Its rules are in words that don’t make a list of courses.</p>';
    else if (!big.length && !groups.length) out += '<p class="t">Its rules name the courses they ask for, with no lists to pick from.</p>';
    out += `<details class="tf-more" data-tf="year"><summary>Started in ${h(prog.years.find((y) => y.year === prog.y)?.label ?? '')} <small></small></summary><div class="tf-row" role="group" aria-label="Started in"><span class="tf-c">${prog.years.map((y) => `<button type="button" data-year="${y.year}" aria-pressed="${y.year === prog.y}">${h(y.label)}</button>`).join('')}</span></div>`;
    out += `<p class="t">${R.mine ? 'What’s left after the courses in your Pathways grid.' : 'As if the courses it requires by name are done.'} From the ${h(prog.years.find((y) => y.year === prog.y)?.label ?? '')} calendar${R.degree ? `, with its ${h(R.degree.name)} degree’s rules` : ''}: <a href="/programs/${h(R.plans[0].s)}/">read them</a>, or <a href="/pathways/">plan it out</a>.</p></details>`;
  }
  $('tm-needs').innerHTML = out;
}
/** Read the calendar for what's picked, and draw it. */
async function readProgram() {
  if (!Prog) return;
  if (!prog.p.length) {
    prog.rules = null;
    s.need = [];
    drawProgram();
    draw();
    return;
  }
  say2('Reading the calendar…');
  try {
    const v = V.replace(/^\?v=/, '');
    const got = await Prog.rules(prog.y, v);
    // Courses already in a Pathways grid, where there is one.
    if (yours && Y?.hasPlan()?.courses && !mine?.taken) mine = { ...mine, ...(await Y.degree(data.t, v)) };
    prog.y = got.year;
    prog.years = got.years;
    const known = prog.p.filter((q) => got.programs.some((p) => p.s === q));
    if (!known.length) {
      // (A plan that calendar didn't have: the newest one's, if that does.)
      say2(`The ${got.years.find((y) => y.year === got.year)?.label} calendar doesn’t have that program.`);
      if (got.year !== got.years[0].year) {
        prog.y = got.years[0].year;
        return readProgram();
      }
      prog.p = [];
      prog.rules = null;
    } else {
      prog.p = known;
      prog.rules = Prog.listsOf(got.E, got, known, mine?.planned ?? null);
      say2('');
    }
    s.p = prog.p;
    s.y = prog.y;
    s.need = prog.rules ? s.need.filter((id) => id === 'named' || prog.rules.lists.some((x) => x.id === id)) : [];
    if (prog.from === 'here') Prog.save({ y: prog.y, p: prog.p });
  } catch {
    s.need = [];
    say2('Couldn’t read the calendar just now. Try again in a moment.');
  }
  drawProgram();
  draw({ keep: true });
}
if (Prog) {
  const el = $('tm-prog');
  const search = $('tm-p');
  let asked = 0;
  const look = async () => {
    const q = search.value.trim();
    const me = ++asked;
    if (!q) {
      $('tm-found').innerHTML = '';
      say2('');
      return;
    }
    if (!prog.years.length) say2('Reading the calendar…');
    try {
      const got = await Prog.rules(prog.y, V.replace(/^\?v=/, ''));
      if (me !== asked) return;
      prog.years = got.years;
      const found = Prog.find(got.E, got.programs, q).filter((x) => !prog.p.includes(x.s));
      $('tm-found').innerHTML = found.map((x) => `<button type="button" data-pick="${h(x.s)}">${h(x.name)} <i>${h(x.kind)}</i></button>`).join('');
      say2(found.length ? '' : 'No program by that name.');
    } catch {
      say2('Couldn’t read the calendar just now. Try again in a moment.');
    }
  };
  search.addEventListener('input', look);
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    $('tm-found').querySelector('[data-pick]')?.click();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pick) {
      prog.p = [...prog.p, b.dataset.pick].slice(0, Prog.MOST);
      search.value = '';
      $('tm-found').innerHTML = '';
      prog.adding = false;
    } else if (b.dataset.drop) {
      prog.p = prog.p.filter((x) => x !== b.dataset.drop);
      s.need = [];
      prog.adding = false;
    } else if (b.dataset.year) {
      prog.y = Number(b.dataset.year);
      s.need = [];
    } else if (b.id === 'tm-addp') {
      prog.adding = true;
      drawProgram();
      countChips();
      for (const x of chips()) x.setAttribute('aria-pressed', String(isOn(x)));
      search.focus();
      return;
    } else return;
    prog.from = 'here';
    if (!prog.p.length) Prog.save(null);
    readProgram().then(() => (prog.p.length ? $('tm-needs').querySelector('[data-k]') : search)?.focus({ preventScroll: true }));
  });
}
/** What to start with: the address's, then what was picked here, then Pathways' plans. */
function startProgram() {
  if (!Prog) return;
  const own = Prog.saved();
  const theirs = Y?.plansPicked?.() ?? null;
  if (s.p.length) Object.assign(prog, { p: s.p, y: s.y, from: s.need.length ? 'link' : 'here' });
  else if (own) Object.assign(prog, { ...own, from: 'here' });
  else if (theirs) Object.assign(prog, { p: theirs.p.slice(0, Prog.MOST), y: theirs.y, from: 'pathways' });
  drawProgram();
  if (prog.p.length) readProgram();
}

// ---------------- yours: the saved degree plan and timetable ----------------

const yours = $('tm-yours');
const live = Boolean(data.live);
const inPlan = () => (live ? Plans.codesOf(Plans.readPlans()?.terms?.[data.t]) : []);
let Y = null;
let busy = '';
function yoursChips(plan, timetable) {
  const chip = (k, label, title) => `<button type="button" data-k="${k}" aria-pressed="false" title="${title}">${label}<small></small></button>`;
  const list = [
    plan?.courses && chip('ready', 'I have the prerequisites', 'By the courses in your Pathways grid before this term'),
    plan?.plans && chip('counts', 'Counts toward my plan', 'It could meet something your plans still ask for'),
    plan?.courses && chip('fresh', 'Hide ones in my grid', 'Courses already in your Pathways grid'),
    timetable && chip('fits', 'Fits my timetable', 'There’s at least one way to take it with everything in your timetable for this term'),
  ].filter(Boolean);
  // (These replace the row, so whichever was pressed is found again by its name.)
  yours.innerHTML = list.length ? `<div class="tf-row" role="group" aria-label="Yours, from what’s saved in this browser"><span class="tf-c">${list.join('')}</span><span class="tf-busy" role="status"></span></div>` : '';
  $('tm-hint').innerHTML = list.length ? '' : `<p class="t tf-hint">With your courses in <a href="/pathways/">Pathways</a>, this list can show only what you have the prerequisites for${live ? '; with a <a href="/timetable/">timetable</a> started, what fits it' : ''}.</p>`;
}
const say = (text) => {
  busy = text;
  const el = yours?.querySelector('.tf-busy');
  if (el) el.textContent = text;
};
/** Read what the filters that are on need, once. */
async function readYours() {
  if (!yours) return;
  const want = s.ready || s.counts || s.fresh;
  if ((!want || mine?.taken) && (!s.fits || mine?.fits)) return;
  try {
    Y ??= await import(`/terms/yours.js${V}`);
    const v = V.replace(/^\?v=/, '');
    if (want && !mine?.taken) {
      say('Reading your degree plan…');
      mine = { ...mine, ...(await Y.degree(data.t, v)) };
    }
    if (s.fits && !mine?.fits) {
      say('Trying each course with your timetable…');
      const fits = await Y.timetable(data.t, inPlan(), v, (k, of) => say(`Trying each course with your timetable… ${Math.round((k / of) * 100)}%`));
      mine = { ...mine, fits };
    }
    say('');
  } catch {
    // Left on, a filter that couldn't be read would quietly let everything through.
    s = { ...s, ready: 0, counts: 0, fresh: 0, fits: 0 };
    say('Couldn’t read that just now. Try again in a moment.');
  }
  draw();
}
async function setYours() {
  if (!yours) {
    // (A term that's over: nothing to have the prerequisites for.)
    s.ready = s.counts = s.fresh = s.fits = 0;
    return;
  }
  Y ??= await import(`/terms/yours.js${V}`);
  const plan = Y.hasPlan();
  const timetable = inPlan().length > 0;
  yoursChips(plan, timetable);
  if (!plan?.courses) s.ready = s.fresh = 0;
  if (!plan?.plans) s.counts = 0;
  if (!timetable) s.fits = 0;
  say(busy);
}

// ---------------- a course into the timetable ----------------

const has = new Set();
function paintButtons() {
  if (!live) return;
  has.clear();
  for (const c of inPlan()) has.add(c);
  for (const b of document.querySelectorAll('.tm-add')) {
    const on = has.has(b.dataset.c);
    b.textContent = on ? '✓' : '+';
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'In your timetable: take it out' : 'Add to your timetable';
  }
  // Beside the list as it scrolls: what's in it so far, and the way there.
  const cart = $('tm-cart');
  cart.hidden = !has.size;
  const names = [...has].map((c) => c.replace(/^([A-Z]+)(\d)/, '$1 $2'));
  cart.firstElementChild.innerHTML = `<b>${plural(names.length, 'course')} in your timetable</b> <span>${h(names.join(', '))}</span> <i>Open →</i>`;
}
if (live) {
  for (const r of rows) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tm-add';
    b.dataset.c = r.key;
    b.setAttribute('aria-label', `${r.li.querySelector('.cc').textContent} in your timetable`);
    r.li.append(b);
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('.tm-add');
  if (!b) return;
  const saved = Plans.readPlans();
  const codes = saved && Plans.toggleCourse(saved, data.t, b.dataset.c);
  if (!codes || !Plans.writePlans(saved)) {
    b.title = saved ? 'Your timetable is full: 8 courses' : 'This browser isn’t saving anything';
    b.textContent = saved ? 'Full' : '✕';
    setTimeout(paintButtons, 1800);
    return;
  }
  Plans.paintCount(saved);
  if (mine) delete mine.fits;
  paintButtons();
  await setYours();
  if (s.fits) await readYours();
  else {
    for (const x of chips()) x.setAttribute('aria-pressed', String(isOn(x)));
    countChips();
  }
});

// ---------------- the panel ----------------

for (const d of box.querySelectorAll('.tf-more > summary')) d.insertAdjacentHTML('beforeend', ' <small></small>');
box.hidden = $('tm-top').hidden = false;
$('tm-q').value = s.q;
let typing = 0;
$('tm-q').addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    s.q = $('tm-q').value.trim();
    draw();
  }, 60);
});
$('tm-q').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  s.q = $('tm-q').value.trim();
  draw();
  if (hits.length === 1) list.querySelector('a.cc')?.click();
  else if (hits.length) see();
});
box.addEventListener('click', (e) => {
  const b = e.target.closest('[data-k]');
  if (!b) return;
  press(b);
  if ((s.ready || s.counts || s.fresh) && !mine?.taken) readYours();
  else if (s.fits && !mine?.fits) readYours();
  else draw();
});
$('tm-top').addEventListener('click', (e) => {
  const o = e.target.closest('[data-sort]');
  if (!o) return;
  s.sort = o.dataset.sort;
  draw();
});
const see = () => {
  // On a wide page the list is beside the filters already; go to its top either way.
  $('tm-top').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  $('tm-rh').focus({ preventScroll: true });
};
$('tm-see').addEventListener('click', see);
// The count at the foot of the screen is for while the list is out of sight below: its own line says the same.
if (typeof IntersectionObserver === 'function') {
  new IntersectionObserver(([e]) => $('tm-now').classList.toggle('below', !e.isIntersecting && e.boundingClientRect.top > 0)).observe($('tm-top'));
}
for (const b of document.querySelectorAll('[data-do="clear"]')) {
  b.addEventListener('click', () => {
    s = { ...F.EMPTY, l: [], as: [], u: [], f: [], need: [], p: s.p, y: s.y };
    $('tm-q').value = '';
    draw();
    $('tm-q').focus({ preventScroll: true });
  });
}
for (const b of document.querySelectorAll('[data-do="link"]')) {
  b.addEventListener('click', async () => {
    // Without the ones that go by what's saved here: they'd mean something else to someone else.
    const url = `${location.origin}${location.pathname}${F.toQuery({ ...s, ready: 0, counts: 0, fits: 0, fresh: 0 })}`;
    try {
      await navigator.clipboard.writeText(url);
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Copy it from the address bar';
    }
  });
}

// A subject's own address (/2627w/#CS) opens it.
function openHash() {
  const g = /^#[A-Z]+$/.test(location.hash) ? $(location.hash.slice(1)) : null;
  if (g?.classList.contains('tm-g')) {
    g.open = true;
    g.scrollIntoView({ block: 'start' });
  }
}
addEventListener('hashchange', () => !F.active(s) && openHash());

// The longer groups are folded on a phone and open where there's room beside the list, or when something in them is on.
const wide = matchMedia('(min-width: 68rem)').matches;
await setYours();
draw();
for (const d of box.querySelectorAll('.tf-more')) if ((wide && d.classList.contains('tf-all')) || d.querySelector('[data-k][aria-pressed="true"]')) d.open = true;
paintButtons();
if (!F.active(s)) openHash();
startProgram();
readYours();
const again = async () => {
  mine = null;
  await setYours();
  paintButtons();
  draw({ keep: true });
  await readYours();
  if (prog.p.length) readProgram();
};
addEventListener('storage', (e) => (e.key === 'uwloo.pathways' || e.key === 'uwloo.plans') && again());
addEventListener('pageshow', (e) => e.persisted && again());
