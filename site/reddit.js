// r/uwaterloo discussions on course pages: a box with its own scroll bar, newest first, back to the first one.
// The build puts the newest few in the page; near the box, the browser fills in the rest from
// /reddit/{code}.json with the same markup.
// Entries come from tools/reddit/: verbatim excerpts, never reworded.

const R = 'https://www.reddit.com';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function termOf(t) {
  const d = new Date(t * 1000);
  const m = d.getUTCMonth();
  return `${m < 4 ? 'Winter' : m < 8 ? 'Spring' : 'Fall'} ${d.getUTCFullYear()}`;
}

const day = (t) => {
  const d = new Date(t * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
const plural = (n, w) => `${n.toLocaleString('en-CA')} ${w}${n === 1 ? '' : 's'}`;
const user = (name) => (name ? `<a class="rd-user" href="${R}/user/${encodeURIComponent(name)}/">u/${esc(name)}</a>` : '<span class="rd-user">[deleted]</span>');
const postUrl = (e) => `${R}/r/uwaterloo/comments/${e.post}/`;
const commentUrl = (e, id, context) => `${R}/r/uwaterloo/comments/${e.post}/_/${id}/${context ? `?context=${context}` : ''}`;

/** Where a thread's title goes: the thread starter's branch (post + every reply above the mention). */
export function threadUrl(e) {
  if (e.starter) return commentUrl(e, e.starter);
  if (e.comment) return commentUrl(e, e.comment, 3);
  return postUrl(e);
}

/**
 * Mentions grouped by thread, newest activity first. A thread holds the post (marked as a hit when
 * the post itself names the course) and each reply that does, under the comment that started its branch.
 */
/** One mention on its own (a thread of one). */
export function entryHtml(e) {
  return threadHtml(groupThreads([e])[0]);
}

export function groupThreads(entries) {
  const byPost = new Map();
  for (const e of entries) {
    let th = byPost.get(e.post);
    if (!th) {
      th = { post: e.post, title: e.title, score: e.score, n: e.n, t: e.t, hit: false, post_text: null, post_author: null, branches: new Map() };
      byPost.set(e.post, th);
    }
    th.t = Math.max(th.t, e.t);
    if (e.post_text && !th.post_text) th.post_text = e.post_text;
    if (e.in === 'post') {
      th.hit = true;
      th.unquoted = e.title_only === 'text';
      th.post_text = e.post_text ?? th.post_text;
      th.post_author = e.post_author ?? null;
      continue;
    }
    // A branch is rooted at its top-level comment. When that comment names the course itself, it's
    // shown once, as a hit, instead of as both the starter and a reply.
    const key = e.starter ?? e.comment;
    let br = th.branches.get(key);
    if (!br) {
      br = { starter: null, root: null, replies: [] };
      th.branches.set(key, br);
    }
    if (!e.starter) br.root = e;
    else {
      br.starter ??= { id: e.starter, author: e.starter_author, text: e.starter_text };
      br.replies.push(e);
    }
  }
  const out = [...byPost.values()];
  for (const th of out) {
    th.branches = [...th.branches.values()];
    for (const br of th.branches) br.replies.sort((a, b) => a.t - b.t);
    const first = (br) => (br.root ?? br.replies[0]).t;
    th.branches.sort((a, b) => first(a) - first(b));
  }
  return out.sort((a, b) => b.t - a.t);
}

const quote = (author, text, cls) =>
  `<p class="rd-q ${cls}">${user(author)}: ${text === '[deleted]' ? '<span class="t">[deleted]</span>' : `“${esc(text)}”`}</p>`;

/** One thread card. */
export function threadHtml(th) {
  const parts = [];
  if (th.post_text) {
    // The post's author is credited when the post itself names the course; otherwise it's context only.
    parts.push(th.hit ? quote(th.post_author, th.post_text, 'rd-post rd-hit') : `<p class="rd-q rd-post">“${esc(th.post_text)}”</p>`);
  } else if (th.unquoted) parts.push('<p class="rd-q rd-post">Names this course in its text.</p>');
  const links = [];
  for (const br of th.branches) {
    if (br.root) {
      parts.push(quote(br.root.author, br.root.text, 'rd-hit'));
      links.push(br.root);
    } else if (br.starter) parts.push(quote(br.starter.author, br.starter.text, 'rd-starter'));
    for (const r of br.replies) {
      parts.push(quote(r.author, r.text, 'rd-hit rd-deep'));
      links.push(r);
    }
  }
  // The title goes to the mention itself: its branch of the thread, or the post when it's the post that names the course.
  const view = links.length ? threadUrl(links[0]) : `${R}/r/uwaterloo/comments/${th.post}/`;
  return `<article class="rd">
  <p class="rd-head"><time datetime="${new Date(th.t * 1000).toISOString().slice(0, 10)}">${day(th.t)}</time> <a href="${view}">${esc(th.title)}</a> <span class="t">${plural(th.score, 'point')}, ${plural(th.n, 'comment')}</span></p>
  ${parts.join('\n  ')}
</article>`;
}

/** Threads by term (by latest activity), newest first: [{name: 'Fall 2025', threads: […]}, …]. */
export function termsOf(threads) {
  const terms = [];
  for (const th of threads) {
    const name = termOf(th.t);
    if (terms.at(-1)?.name !== name) terms.push({ name, threads: [] });
    terms.at(-1).threads.push(th);
  }
  return terms;
}

/** One term. --n is how many threads are in it, for the browser to guess the height of one it hasn't drawn (style.css). */
export const termHtml = ({ name, threads }) => `<div class="rd-t" style="--n:${threads.length}"><h3 class="rd-term">${name}</h3>${threads.map(threadHtml).join('')}</div>`;

/** The whole list; `limit` caps the number of threads. */
export const listHtml = (entries, { limit = Infinity } = {}) => termsOf(groupThreads(entries).slice(0, limit)).map(termHtml).join('');

/** The years its threads are from, newest first. */
export function yearsOf(entries) {
  return [...new Set(groupThreads(entries).map((th) => new Date(th.t * 1000).getUTCFullYear()))];
}

// In the browser: the rest of the box, and the years above it, which jump.
if (typeof document !== 'undefined') {
  const box = document.getElementById('reddit-list');
  if (box?.dataset.src) {
    const years = [...document.querySelectorAll('.rd-years button')];
    const yearOf = (term) => term.firstElementChild.textContent.slice(-4);
    const mark = (y) => {
      for (const b of years) {
        if (b.textContent === y) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      }
    };
    // The year you're reading is the one at the top of the box.
    const atTop = new IntersectionObserver((seen) => {
      const now = seen.filter((x) => x.isIntersecting).at(-1);
      if (now) mark(yearOf(now.target));
    }, { root: box, rootMargin: '0px 0px -99% 0px' });

    const rest = () => new Promise((go) => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 200 }) : setTimeout(go, 16)));
    let asked = null;
    const fill = () => (asked ??= (async () => {
      const res = await fetch(box.dataset.src);
      if (!res.ok) throw new Error(res.status);
      const terms = termsOf(groupThreads(await res.json()));
      // The newest in one go, over the few that came with the page: where you've scrolled to, and the link you're on, stay.
      let first = 0;
      for (let n = 0; first < terms.length && n < 12; first++) n += terms[first].threads.length;
      const at = box.scrollTop;
      const on = box.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
      box.innerHTML = terms.slice(0, first).map(termHtml).join('');
      box.scrollTop = at;
      if (on) [...box.querySelectorAll('a')].find((a) => a.getAttribute('href') === on)?.focus({ preventScroll: true });
      // Then a term at a time, so a phone keeps up with your thumb while two thousand threads come in.
      for (const term of terms.slice(first)) {
        await rest();
        box.insertAdjacentHTML('beforeend', termHtml(term));
      }
      for (const term of box.children) atTop.observe(term);
    })().catch(() => {
      asked = null;
      if (box.querySelector('.more')) return;
      box.insertAdjacentHTML('beforeend', '<p><button type="button" class="more">Couldn’t load the rest. Try again</button></p>');
      box.querySelector('.more').addEventListener('click', (e) => {
        e.currentTarget.parentElement.remove();
        fill();
      });
    }));

    for (const b of years) b.addEventListener('click', async () => {
      await fill();
      const term = [...box.children].find((t) => t.matches('.rd-t') && yearOf(t) === b.textContent);
      // A term's height is a guess until it's drawn, so the jump is put right as the ones around it are.
      for (let i = 0; term && i < 8; i++) {
        if (Math.abs(term.offsetTop - box.scrollTop) > 1) box.scrollTop = term.offsetTop;
        await new Promise(requestAnimationFrame);
      }
      if (term) mark(b.textContent);
    });
    if (years.length) mark(years[0].textContent);

    // Near the box is soon enough; with Data Saver on, once you touch it.
    if (navigator.connection?.saveData) {
      for (const ev of ['scroll', 'pointerenter', 'focusin']) box.addEventListener(ev, fill, { once: true, passive: true });
    } else {
      new IntersectionObserver((seen, watch) => {
        if (!seen.some((x) => x.isIntersecting)) return;
        watch.disconnect();
        fill();
      }, { rootMargin: '600px 0px' }).observe(box);
    }
  }
}
