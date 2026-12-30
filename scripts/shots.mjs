// Takes the pictures at the top of the home page: the timetable and the degree in scripts/lib/examples.mjs, open in the
// site itself, by day and by night, for a laptop and for a phone. → site/img/home/*.webp
//
//   node scripts/shots.mjs                          from https://uwloo.ca
//   node scripts/shots.mjs http://localhost:8080    from a copy of the site
//
// It needs Chrome, Edge or Chromium (CHROME=… when it isn't where they usually are) and nothing from npm: it speaks to
// the browser over its own DevTools connection. Run it when the term changes, or the look of either page does.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEGREE, savedTimetable, TIMETABLE } from './lib/examples.mjs';

const site = (process.argv[2] ?? 'https://uwloo.ca').replace(/\/$/, '');
const out = fileURLToPath(new URL('../site/img/home/', import.meta.url));
const CHROME = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((x) => x && existsSync(x));
if (!CHROME) throw new Error('No Chrome or Edge found. Say where it is: CHROME=/path/to/chrome node scripts/shots.mjs');

// What this browser would have saved, had someone made these two plans in it.
const saved = {
  'uwloo.plans': { last: TIMETABLE.term, terms: { [TIMETABLE.term]: savedTimetable(TIMETABLE) } },
  'uwloo.pathways': DEGREE.state,
};

/*
 * Each picture: the page, the window it's open in, how many pixels to a pixel, when it's ready, and what to take. `take`
 * runs in the page: it puts things where they should be and gives the part of the window to keep, as [x, y, width, height].
 */
const box = (el) => el.getBoundingClientRect();
const SHOTS = [
  {
    name: 'timetable',
    path: '/timetable/',
    window: [1100, 760],
    sharp: 2,
    ready: () => document.querySelectorAll('.pl-blk').length > 5,
    // The week, with the courses and the preferences beside it, scrolled to the top of their column.
    take: () => {
      const rail = document.querySelector('.rail');
      const chips = document.getElementById('pl-chips');
      const nav = box(document.querySelector('.pl-nav'));
      rail.style.paddingBottom = '40rem'; // (so that it can scroll as far as that)
      rail.scrollTop += box(chips).top - nav.top;
      const week = box(document.querySelector('.pl-grid'));
      const [side, top, foot] = [14, 9, 3]; // (above the courses is the box they're typed in)
      // (A preference that the bottom edge would cut through is left out.)
      const cut = (el) => box(el).top < week.bottom + foot && box(el).bottom > week.bottom + foot;
      for (const row of rail.querySelectorAll('.pl-prefs summary, .pl-pgrid > *, .pl-checks > *, .pl-busyrow')) if (cut(row)) row.style.visibility = 'hidden';
      return [box(chips).left - side, nav.top - top, week.right - box(chips).left + 2 * side, week.bottom - nav.top + top + foot];
    },
    says: () => document.querySelector('.pl-which').innerText.replace(/\s+/g, ' '),
  },
  {
    name: 'timetable-phone',
    path: '/timetable/',
    window: [480, 900],
    sharp: 2.5,
    ready: () => document.querySelectorAll('.pl-blk').length > 5,
    // The week, from the line above it that says what was asked of it (inside the rule over that line).
    take: () => {
      const asks = document.querySelector('.pl-prefs');
      window.scrollBy({ top: box(asks).top - 90, behavior: 'instant' });
      const week = box(document.querySelector('.pl-grid'));
      // (With the line under it, for the ones that have no set time.)
      const foot = box(document.querySelector('.pl-online') ?? document.querySelector('.pl-grid')).bottom;
      const edge = 10;
      return [week.left - edge, box(asks).top + 1, week.width + 2 * edge, foot - box(asks).top - 1 + edge];
    },
    says: () => document.querySelector('.pl-which').innerText.replace(/\s+/g, ' '),
  },
  // The grid as far as its sixth course, which a window this wide shows.
  { name: 'pathways', path: '/pathways/', window: [700, 1000], sharp: 2, upTo: 6 },
  // And on a phone, slid across to the five courses of a term (the terms stay put).
  { name: 'pathways-phone', path: '/pathways/', window: [700, 1000], sharp: 2, upTo: 5, slide: true },
].map((x) =>
  x.path !== '/pathways/'
    ? x
    : {
        ...x,
        ready: () => document.querySelectorAll('.pw-in').length > 50,
        // Its course is picked, so its lines are drawn, and the pointer is elsewhere.
        before: (code) => {
          const cell = [...document.querySelectorAll('.pw-in')].find((i) => i.value.replace(/\s/g, '') === code);
          cell.focus({ preventScroll: true });
          document.activeElement.blur();
        },
        arg: DEGREE.pick,
        settled: () => document.querySelectorAll('.pw-links path').length > 0,
        take: ({ upTo, slide }) => {
          const wrap = document.querySelector('.pw-gridwrap');
          window.scrollBy({ top: box(wrap).top - 90, behavior: 'instant' });
          if (slide) {
            // As narrow as the terms and the five courses are, then across by the width of the levels.
            const lv = box(document.querySelector('.pw-grid thead .pw-lv')).width;
            const last = box(document.querySelector(`.pw-grid thead th:nth-child(${2 + upTo})`)).right;
            wrap.style.width = `${last - box(wrap).left - lv}px`;
            wrap.scrollLeft = lv;
          }
          const b = box(wrap);
          const right = slide ? b.right : box(document.querySelector(`.pw-grid thead th:nth-child(${2 + upTo})`)).right;
          return [b.left, b.top, right - b.left, b.height];
        },
        says: () => {
          const bad = [...document.querySelectorAll('.pw-c.bad .pw-in, .pw-c.warn .pw-in')].map((i) => `${i.value}: ${i.title}`);
          return bad.length ? `CHECK THE PLAN: ${bad.join('; ')}` : 'no problems in the plan';
        },
      },
);

// ---------------- the browser ----------------

const profile = mkdtempSync(join(tmpdir(), 'uwloo-shots-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--force-color-profile=srgb', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const address = await new Promise((ok, no) => {
  let said = '';
  chrome.stderr.on('data', (d) => {
    said += d;
    const m = /DevTools listening on (ws:\S+)/.exec(said);
    if (m) ok(m[1]);
  });
  chrome.on('exit', () => no(new Error(`The browser closed:\n${said}`)));
  setTimeout(() => no(new Error(`The browser didn’t start:\n${said}`)), 30_000).unref();
});
const ws = new WebSocket(address);
await new Promise((ok, no) => Object.assign(ws, { onopen: ok, onerror: () => no(new Error('No connection to the browser')) }));
let seq = 0;
const waiting = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  const w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  if (m.error) w.no(new Error(m.error.message));
  else w.ok(m.result);
};
const send = (method, params = {}, sessionId) =>
  new Promise((ok, no) => {
    waiting.set(++seq, { ok, no });
    ws.send(JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

async function shoot(shot, night) {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const tab = (method, params) => send(method, params, sessionId);
  const run = async (fn, arg) => {
    const r = await tab('Runtime.evaluate', { expression: `(() => { const box = ${box}; return (${fn})(${JSON.stringify(arg) ?? ''}); })()`, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`${shot.name}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  };
  const until = async (fn, what) => {
    for (let t = 0; t < 240; t++) {
      if (await run(fn).catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`${shot.name}: waited a minute for ${what}`);
  };
  const [width, height] = shot.window;
  await tab('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: shot.sharp, mobile: false });
  await tab('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: night ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await tab('Page.enable');
  await tab('Page.addScriptToEvaluateOnNewDocument', { source: `for (const [k, v] of Object.entries(${JSON.stringify(saved)})) localStorage.setItem(k, JSON.stringify(v));` });
  await tab('Page.navigate', { url: `${site}${shot.path}` });
  await until(shot.ready, 'the page');
  await until(() => document.fonts.status === 'loaded', 'its letters');
  if (shot.before) await run(shot.before, shot.arg);
  if (shot.settled) await until(shot.settled, 'the plan’s lines');
  await new Promise((r) => setTimeout(r, 700));
  const [x, y, w, h] = await run(shot.take, { upTo: shot.upTo, slide: shot.slide });
  await new Promise((r) => setTimeout(r, 300));
  const scroll = await run(() => [scrollX, scrollY]);
  // (100 keeps every pixel, and in flat colours like these it's the smaller file as well.)
  const { data } = await tab('Page.captureScreenshot', { format: 'webp', quality: 100, clip: { x: Math.round(x + scroll[0]), y: Math.round(y + scroll[1]), width: Math.round(w), height: Math.round(h), scale: 1 } });
  const file = `${shot.name}-${night ? 'night' : 'day'}.webp`;
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(join(out, file), bytes);
  console.log(`${file.padEnd(28)} ${Math.round(w)} × ${Math.round(h)} at ${shot.sharp}×, ${Math.round(bytes.length / 1000)} kB · ${await run(shot.says)}`);
  await send('Target.disposeBrowserContext', { browserContextId });
}

try {
  mkdirSync(out, { recursive: true });
  for (const shot of SHOTS) for (const night of [false, true]) await shoot(shot, night);
} finally {
  chrome.removeAllListeners('exit');
  const gone = new Promise((r) => chrome.once('exit', r));
  await send('Browser.close').catch(() => chrome.kill());
  await gone;
  ws.close();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Something of the browser's is still writing: what's left is in the system's temporary folder.
  }
}
