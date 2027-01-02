import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { toSection } from './lib/opendata.mjs';
import { desiredRecords, planPages, planRecord } from './setup.mjs';
import { classifyCatalogs } from './lib/kuali.mjs';
import { kualiToTree, norm, renderTree, sanitize, treeCodes } from './lib/requisites.mjs';
import { parseYearCode, shiftTerm, termCode, termName, termRange } from './lib/terms.mjs';
import { resolve } from '../site/route.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/kuali-requisites.json', import.meta.url), 'utf8'));

test('term codes: century − 20, YY, first month of term', () => {
  assert.equal(termCode(new Date('2026-10-05T12:00:00Z')), '1269');
  assert.equal(termCode(new Date('2027-01-15T12:00:00Z')), '1271');
  assert.equal(termCode(new Date('2026-06-01T12:00:00Z')), '1265');
  assert.equal(termCode(new Date('1999-09-10T12:00:00Z')), '0999');
  assert.equal(shiftTerm('1269', 1), '1271');
  assert.equal(shiftTerm('1271', -1), '1269');
  assert.equal(shiftTerm('1269', -6), '1249');
  assert.deepEqual(termRange('1265', '1271'), ['1265', '1269', '1271']);
  assert.equal(termName('1271'), 'Winter 2027');
});

test('academic year codes', () => {
  assert.equal(parseYearCode('2627').start, 2026);
  assert.equal(parseYearCode('5758').start, 1957);
  assert.equal(parseYearCode('9900').start, 1999);
  assert.equal(parseYearCode('2628'), null);
});

const meta = { years: ['2425', '2526', '2627'], current: '2627', subjects: ['cs', 'math'], gradTerms: ['1245', '1249', '1251', '1255', '1259', '1261', '1265', '1269'] };
const to = (p) => resolve(p, meta).to;

test('the header: what most people come for, then More, which opens over the page you’re on', async () => {
  const { setCalendar, setNow, shell } = await import('./lib/render.mjs');
  const page = (path) => shell({ title: 't', path, body: '', builtAt: new Date('2026-12-01'), version: 'v' });
  const links = (html) => [...html.matchAll(/<(?:a|summary) class="nav-plan"(?: href="[^"]+")?( aria-current="\w+")?>([A-Za-z]+)/g)].map((m) => `${m[2]}${m[1] ? '*' : ''}`);
  assert.deepEqual(links(page('/cs135/')), ['Courses', 'Timetable', 'Pathways', 'Programs', 'More']);
  for (const p of ['/2627w/', '/0102f/']) assert.deepEqual(links(page(p)), ['Courses*', 'Timetable', 'Pathways', 'Programs', 'More'], p);
  assert.equal(links(page('/programs/h-economics/'))[3], 'Programs*');
  for (const p of ['/exchange/', '/exchange/athabasca-university/', '/cpa/', '/changes/2627/', '/topics/', '/terms/', '/support/']) assert.deepEqual(links(page(p)), ['Courses', 'Timetable', 'Pathways', 'Programs', 'More*'], p);
  // Courses goes to the term people are choosing for, once the build has said which.
  assert.match(page('/'), /<a class="nav-plan" href="\/terms\/">Courses<\/a>/);
  setNow({ term: '1271', name: 'Winter 2027', href: '/2627w/' });
  assert.match(page('/'), /<a class="nav-plan" href="\/2627w\/">Courses<\/a>/);
  setNow(null);
  // More is a panel in the page, not a link to somewhere else: the rest of the site by what you'd want it for, each
  // under the name its page has, and the colours. It opens without JavaScript, and /#more opens it (site/app.js).
  const menu = /<details class="menu" id="more">.*?<\/details>/.exec(page('/cs135/'))[0];
  assert.doesNotMatch(page('/cs135/'), /href="\/#more"/);
  assert.deepEqual([...menu.matchAll(/<p>(\w+)<\/p>/g)].map((m) => m[1]), ['Find', 'Plan', 'Read', 'uwloo']);
  assert.deepEqual([...menu.matchAll(/<a href="([^"]+)">([^<]+)<small>[^<]+<\/small>/g)].map((m) => [m[1], m[2]]), [['/topics/', 'Topics Courses'], ['/terms/', 'Past Terms'], ['/programs/grad/', 'Graduate Programs'], ['/exchange/', 'Exchange and Transfer'], ['/changes/', 'Calendar Changes'], ['/support/', 'Support uwloo']]);
  assert.match(page('/changes/2627/'), /<a href="\/changes\/" aria-current="page">Calendar Changes/, 'where you are, in it too');
  // The Academic Calendar: this year's, and in the line about it the oldest there is, a link of its own (never one in another).
  assert.match(menu, /<a class="alone" href="\/#cal-h">Academic Calendar<\/a><small>Every year since 1963\. Try <a href="\/6364\/">uwloo\.ca\/6364<\/a><\/small>/);
  assert.doesNotMatch(menu, /<a [^>]*>(?:(?!<\/a>).)*<a /, 'no link inside a link');
  setCalendar('2627');
  assert.match(page('/cs135/'), /<a class="alone" href="\/2627\/">Academic Calendar<\/a>/);
  for (const [p, at] of [['/2627/', 'page'], ['/2627/cs/', 'page'], ['/6364/', 'true'], ['/1249/math/', 'true']]) {
    assert.match(page(p), new RegExp(`<a class="alone" href="/2627/" aria-current="${at}">Academic Calendar`), p);
    assert.equal(links(page(p))[4], 'More*', p);
  }
  setCalendar(null);
  assert.match(shell({ title: 't', body: '', builtAt: new Date('2026-12-01'), version: 'v' }), /<a href="\/changes\/">Calendar Changes/, 'a page with no path of its own');
  const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.match(app, /location\.hash === '#more'\) menu\.open = true/);
  // The box is the search, so there's no link to a second one; the home page has its own, and hides this one.
  assert.doesNotMatch(page('/cs135/'), /href="\/search\/"/);
  assert.match(page('/'), /<body class="home">/);
  assert.match(readFileSync(new URL('../site/style.css', import.meta.url), 'utf8'), /\.home \.jump \{ display: none; \}/);
  assert.match(page('/cs135/'), /<nav class="nav" aria-label="Sections"><a class="nav-plan"[\s\S]*<\/details><\/nav>\n  <form class="jump"/, 'the five in a nav of their own, so a narrow window can give them a row');
  assert.match(page('/cs135/'), /<label class="vh" for="q">A course code, or what a course is about<\/label>\n    <input id="q" name="q" placeholder="Search courses"/, 'the box takes words as well: they go to the search');
  assert.match(page('/cs135/'), /<footer>[\s\S]*Rebuilt daily; last [A-Z][a-z]{2}/, 'how often, and when last');
});

test('the header stays as you scroll, and what sticks to the top sits under it', () => {
  const css = ['style.css', 'pathways/app.css', 'terms/app.css', 'timetable/planner.css', 'search/app.css'].map((f) => [f, readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8')]);
  const all = css.map(([, t]) => t).join('\n');
  assert.match(css[0][1], /\.bar \{\n  position: sticky;\n  top: 0;/);
  assert.match(css[0][1], /:where\(main\) :where\(\[id\], a, button, input, select, textarea, summary\) \{ scroll-margin-top: calc\(var\(--bar\) \+ 0\.75rem\); \}/, 'a jump down the page lands below it');
  for (const m of all.matchAll(/scroll-margin-top: ([^;]+);/g)) assert.match(m[1], /^calc\(var\(--bar\) \+ [\d.]+rem\)$/, 'and one with its own distance counts from under it');
  assert.doesNotMatch(all, /scroll-padding-top/, 'which would nudge the page whenever a link in the header has the focus');
  for (const [, sel, rule] of all.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*position: sticky[^{}]*)\}/g)) {
    // (The grid's own headings stick inside the grid's box, and a term on Reddit inside that one.)
    if (sel.trim() === '.bar' || /\.pw-grid/.test(sel) || sel.trim() === '.rd-term' || /bottom: 0/.test(rule)) continue;
    assert.match(rule, /top: var\(--bar\)/, sel.trim());
    if (/max-height/.test(rule)) assert.match(rule, /max-height: calc\(100vh - var\(--bar\)\)/, sel.trim());
  }
});

test('colour and type say one thing each: yellow is where you are, condensed is a title or a code', () => {
  // (What the page looked like to a student it was shown to, Dec 2026: "too many highlight colours competing", and
  // "don't overuse the condensed bold font".)
  const rules = (f) => [...readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim().replace(/\s+/g, ' '), m[2]]);
  const yellow = { 'style.css': [/^:root/, /:focus-visible$/, /^\.mark$/, /\[aria-current\]$/, /^\.give-bmc$/, /^\.strip li\.now$/], 'pathways/app.css': [/^:root/, /^\.pw-ovrtag$/, /^0%$/, /focus-visible/], 'timetable/planner.css': [/^tr\.pl-flash/], 'terms/app.css': [], 'search/app.css': [] };
  for (const [f, ok] of Object.entries(yellow)) for (const [sel, rule] of rules(f)) if (/--gold\b/.test(rule)) assert.ok(ok.some((re) => sel.split(', ').every((x) => re.test(x))), `${f}: ${sel} is yellow`);
  const narrow = /font-stretch: (?:6|7|8)\d(?:\.\d)?%/;
  const codes = { 'style.css': [/^\.mark$/, /h1/, /^\.code$/, /^\.cc$/, /^\.nav-plan$/, /^\.give$/], 'pathways/app.css': [/h1$/, /^\.pw-(?:in|chip|old|new|cr b|dc b|opt b|chg li a|presugg li b)$/, /^\.pw \.pw-(?:in|exc)$/, /tchart/], 'timetable/planner.css': [/h1$/, / b$/, /tbody th$/], 'terms/app.css': [], 'search/app.css': [/h1$/, /^\.sx-code$/] };
  for (const [f, ok] of Object.entries(codes)) for (const [sel, rule] of rules(f)) if (narrow.test(rule)) assert.ok(ok.some((re) => sel.split(', ').some((x) => re.test(x))), `${f}: ${sel} is condensed`);
  // A faculty's name has the colour its courses' codes do, wherever both are: that's the key.
  const style = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  for (const re of [/\.fac \{[^}]*color: var\(--fac\)/, /\.home-f h3 \{[^}]*color: var\(--fac\)/, /\.home-f \.cc \{ color: var\(--fac\)/, /\.chg-fach \{[^}]*color: var\(--fac\)/, /\.entry h2 \.cc \{[^}]*color: var\(--fac\)/]) assert.match(style, re);
});

test('support: GitHub Sponsors and Buy Me a Coffee in the header and footer of every page, on the home page and at /support/', async () => {
  const { shell, giveLinks, supportPage, homePage, BMC, SPONSORS } = await import('./lib/render.mjs');
  assert.deepEqual([BMC, SPONSORS], ['https://buymeacoffee.com/umarhq', 'https://github.com/sponsors/UmarPatel77']);
  const funding = readFileSync(new URL('../.github/FUNDING.yml', import.meta.url), 'utf8');
  assert.ok(funding.includes(`github: ${SPONSORS.split('/').pop()}`) && funding.includes(`buy_me_a_coffee: ${BMC.split('/').pop()}`), 'the same two as the repository’s Sponsor button');
  const page = shell({ title: 't', path: '/cs135/', body: '', builtAt: new Date('2026-12-01'), version: 'v' });
  const part = (html, a, b) => html.slice(html.indexOf(a), html.indexOf(b));
  for (const [where, html] of [['header', part(page, '<header class="bar">', '</header>')], ['footer', part(page, '<footer>', '</footer>')]]) {
    assert.match(html, new RegExp(`<a class="give give-gh" href="${SPONSORS}" title="Sponsor uwloo on GitHub" aria-label="Sponsor on GitHub">`), `${where}: GitHub Sponsors`);
    assert.match(html, new RegExp(`<a class="give give-bmc" href="${BMC}" title="Buy me a coffee" aria-label="Buy me a coffee">`), `${where}: Buy Me a Coffee`);
    assert.equal(html.match(/class="give /g).length, 2, `${where}: once each`);
  }
  // The header's come last, after the box; a phone shows the drawings alone, so each link names itself.
  assert.match(page, /<\/form>\n  <span class="give-set"><a class="give give-gh"[^>]*><i class="give-i i-heart"><\/i><span>Sponsor<\/span><\/a><a class="give give-bmc"[^>]*><i class="give-i i-cup"><\/i><span>Buy me a coffee<\/span><\/a><button type="button" class="theme" data-theme-flip[^>]*><i class="give-i i-contrast"><\/i><\/button><\/span>\n<\/header>/);
  // Drawn once in the stylesheet: written out on 48,000 pages, they were 50 MB of a site that may hold 1,000.
  const sheet = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  for (const i of ['heart', 'cup', 'contrast']) assert.match(sheet, new RegExp(`\\.i-${i} \\{ --i: url\\("data:image/svg\\+xml,`), i);
  assert.match(part(page, '<footer>', '</footer>'), /\n  <p class="support">uwloo is free and has no ads\. If it’s useful to you: <span class="give-set">.*<span>Sponsor on GitHub<\/span>.*<\/span><\/p>/);
  assert.match(giveLinks(), /<span>Sponsor<\/span>/);
  assert.match(giveLinks({ long: true }), /<span>Sponsor on GitHub<\/span>/);
  const ctx = { builtAt: new Date('2026-12-01'), version: 'v' };
  const support = supportPage({ ...ctx, repo: 'UmarPatel77/uwloo.ca' });
  assert.match(support, /<h1>Support uwloo<\/h1>/);
  assert.match(support, /<p class="give-row"><span class="give-set"><a class="give give-gh"/);
  assert.match(support, /<p class="issue-row"><a href="https:\/\/github\.com\/UmarPatel77\/uwloo\.ca\/issues\/new">Open an issue on GitHub<\/a> Let me know if anything is iffy, or if you have a feature suggestion\.<\/p>/);
  // The prompt uwloo began with, word for word (its ampersands escaped), and the note after it.
  assert.match(support, /<h2 id="first-h">uwloo’s very First prompt<\/h2>\n<pre class="first-prompt">uwloo\.\/\[2627≥YYyy≥5758\]\/\[subj\] uses new course index/);
  assert.ok(support.includes('salook.pl?level=under&amp;sess=[4#’s]&amp;subject=[subj]</pre>'));
  assert.match(support, /I hope you have a ‘study room’ so-to-speak where you don’t feel constantly agitated\.<\/p>\n<p>I’ve actually cut out coffee I can’t lie, <a href="https:\/\/buymeacoffee\.com\/umarhq">buymeacoffee<\/a> will go \(after credit cards\) towards opulence i\.e\. clothes, and bootstrapping more projects for society\. Oh and books\.<\/p>\n<\/section>/, 'where Buy Me a Coffee goes, right after');
  assert.match(support, /<link rel="canonical" href="https:\/\/uwloo\.ca\/support\/"/);
  const home = homePage({ ...ctx, current: { label: '2026–27', yearCode: '2627' }, catalogs: [], gradCatalogs: [], groups: [] });
  assert.match(home, /<h2 id="give-h"><a href="\/support\/">Support uwloo<\/a><\/h2><p>Free, no ads, nothing to sign up for\. If it saved you time: <span class="give-set"><a class="give give-gh"/);
  for (const p of ['/sponsor', '/sponsors/', '/donate', '/coffee', '/bmc', '/bmac', '/tip', '/support/anything']) assert.equal(to(p), '/support/', p);
});

test('the home page: a box to search with, the two planners as they are, and the term people are choosing for', async () => {
  const { homePage } = await import('./lib/render.mjs');
  const { homeShots } = await import('./lib/examples.mjs');
  const { keyDates, nextDates, quickPicks } = await import('./lib/termpages.mjs');
  const dates = [['Classes begin', '', '2027-01-11', '2027-01-11', ''], ['Add Period ends', '', '2027-01-22', '2027-01-22', ''], ['Final examinations', 'exam', '2027-04-15', '2027-04-29', '']];
  assert.equal(nextDates(dates, new Date('2026-12-24T12:00:00Z')), 'Classes start Jan 11. Last day to add is Jan 22. Exams are Apr 15 to Apr 29.');
  assert.equal(nextDates([], new Date('2027-01-15T12:00:00Z')), '');
  // With when a dropped course is marked WD and when WF, as Waterloo's own dates have them (Winter 2027's).
  const marks = [['Course Selection Period', '', '2026-09-25', '2026-10-05', ''], ['Add Period begins (open enrolment)', '', '2026-11-25', '2026-11-25', ''], ...dates.slice(0, 2), ['Last day to drop a class from the academic record', '', '2027-01-29', '2027-01-29', ''], ['Drop with WD begins', '', '2027-01-30', '2027-01-30', ''], ['Drop with WD ends', '', '2027-03-29', '2027-03-29', ''], ['Drop with WF begins', '', '2027-03-30', '2027-03-30', ''], ['Drop with WF ends', '', '2027-04-14', '2027-04-14', ''], dates[2]];
  const said = (day) => nextDates(marks, new Date(`${day}T12:00:00Z`));
  assert.equal(said('2026-10-01'), 'Course selection is Sep 25 to Oct 5. Open enrolment starts Nov 25. Classes start Jan 11. Last day to add is Jan 22.', 'the next four');
  assert.equal(said('2026-11-20'), 'Open enrolment starts Nov 25. Classes start Jan 11. Last day to add is Jan 22.', 'WD and WF come together');
  assert.equal(said('2026-12-26'), 'Classes start Jan 11. Last day to add is Jan 22. WD: Jan 30 to Mar 29. WF: Mar 30 to Apr 14.');
  assert.equal(said('2027-01-15'), 'Last day to add is Jan 22. WD: Jan 30 to Mar 29. WF: Mar 30 to Apr 14. Exams are Apr 15 to Apr 29.');
  assert.equal(said('2027-03-29'), 'WD: Jan 30 to Mar 29. WF: Mar 30 to Apr 14. Exams are Apr 15 to Apr 29.', 'its last day still counts');
  assert.equal(said('2027-03-30'), 'WF: Mar 30 to Apr 14. Exams are Apr 15 to Apr 29.');
  assert.equal(said('2027-04-20'), 'Exams are Apr 15 to Apr 29.');
  assert.equal(nextDates(marks.filter((d) => d[0] !== 'Drop with WF ends'), new Date('2027-03-30T12:00:00Z')), 'Exams are Apr 15 to Apr 29.', 'half a pair isn’t a stretch of days');
  assert.match(keyDates(marks, new Date('2026-12-26T12:00:00Z')), /<span>Last day to drop without a WD <b>Jan 29<\/b><\/span> <span>Last day to drop with a WD <b>Mar 29<\/b><\/span> <span>Exams/, 'the term’s own page says them as last days');
  // What's asked for most, each with how many the term's page will show for it; one with none isn't offered.
  const courses = ['CS100', 'CS135', 'CS240'].map((code) => ({ code, rows: [['LEC 001', 100, 90, '', '', '']] }));
  const facts = (c) => ({ meets: [{ slots: [[1, 600, 680]], on: '', room: 10 }], needs: { kind: c === 'CS240' ? 'courses' : 'none' }, flow: { easy: c === 'CS100' ? 0.9 : 0.2, liked: 0.5, useful: 0.5, ratings: 50 }, units: 0.5, lists: 0, topics: [] });
  const picks = quickPicks({ term: '1271', courses, source: { kind: 'live' }, facts });
  assert.deepEqual(picks, [{ href: '/2627w/?easy', label: 'Easy', n: 1 }, { href: '/2627w/?nopre', label: 'No prereqs', n: 2 }, { href: '/2627w/?open', label: 'Open seats', n: 3 }]);
  assert.deepEqual(quickPicks({ term: '1271', courses, source: { kind: 'prelim' }, facts }).map((x) => x.label), ['Easy', 'No prereqs'], 'before enrolment opens there are no seats to count');
  const home = homePage({ builtAt: new Date('2026-12-24'), version: 'v', current: { label: '2026–27', yearCode: '2627' }, catalogs: [], gradCatalogs: [], groups: [{ key: 'mat', name: 'Mathematics', subjects: [{ subject: 'CS', name: 'Computer Science' }] }], shots: homeShots([{ term: '1271' }]), now: { term: '1271', name: 'Winter 2027', href: '/2627w/' }, dates: 'Classes start Jan 11. WD: Jan 30 to Mar 29.', picks });
  const main = home.slice(home.indexOf('<main'), home.indexOf('</main>'));
  // The box is the first thing on it: what the page is called is for whoever can't see it, and search engines.
  assert.match(main, /^<main id="main">\n<div class="hello">\n<div class="home-find">\n<h1 class="vh">Every Waterloo Course in One Place<\/h1>\n<form class="go"/);
  // Then the two planners, each a picture of itself that's a link, with what it does under it.
  const figures = main.split('<figure ').slice(1);
  assert.deepEqual(figures.map((f) => /<figcaption>(.*?)<\/figcaption>/.exec(f)[1]), ['<a href="/timetable/">Timetable</a> finds every schedule that fits.', '<a href="/pathways/">Pathways</a> shows what’s left in your degree.']);
  for (const f of figures) {
    assert.match(f, /^class="shot shot-(\w+)"><a href="\/\1\/" data-eg="\/\1\/[?#][^"]+"><picture class="day"><source media="\(max-width: 48rem\)" srcset="\/img\/home\/\1-phone-day\.webp\?v=[0-9a-f]{8}" width="\d+" height="\d+"><img src="\/img\/home\/\1-day\.webp\?v=[0-9a-f]{8}" width="\d+" height="\d+" alt="[^"]{60,}" loading="lazy"><\/picture><picture class="night">/);
    assert.equal(f.match(/loading="lazy"/g).length, 2, 'the picture for the other theme isn’t fetched');
  }
  assert.ok(main.indexOf('</figure>\n<div class="home-now">') > main.lastIndexOf('<figure'), 'then the term');
  assert.match(main, /<input id="home-q" name="q" placeholder="cs 135, calculus, film…"[^>]*>\n  <button type="submit">Search<\/button>/);
  assert.match(main, /<h2 class="now-h"><a href="\/2627w\/">Winter 2027<\/a><\/h2>\n<p class="t now-d"><span>Classes start Jan 11\.<\/span> <span>WD: Jan 30 to Mar 29\.<\/span><\/p>\n<p class="picks"><a href="\/2627w\/\?easy">Easy <small>1<\/small><\/a>/);
  assert.match(main, /<p class="yours" data-term="1271" data-name="Winter 2027" hidden><\/p>/, 'nothing about yours until there’s something in your timetable or Pathways');
  // The rest of the site in a word or three each, under the term.
  const links = [...main.slice(main.indexOf('<nav class="home-links"'), main.indexOf('</nav>')).matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((x) => x.slice(1, 3));
  assert.deepEqual(links, [['/changes/', 'Senate’s calendar changes'], ['/programs/combinations/', 'Invalid combos'], ['/exchange/', 'Exchange/transfer credits'], ['/topics/', 'Topics courses'], ['/2627/', 'Calendars since 1963'], ['/terms/', 'Every term since 2001']]);
  assert.match(main, /<section aria-labelledby="g-mat" class="home-f f-mat"><h3 id="g-mat">Mathematics<\/h3>/, 'a faculty’s name and codes in its colour');
  assert.doesNotMatch(home, /<title>[^<]*short/i, 'a course planner, not a link shortener');
  // (It shows off by what uwloo does, and never by what another site doesn't.)
  assert.doesNotMatch(home, /log ?in|two-factor|maintenance|quest\b/i);
  assert.match(main, /<div class="home-grid">\n<div class="home-sub"><h2 id="subjects">Courses by Subject<\/h2>/, 'the subjects come straight after the box, the pictures and the term');
});

test('the home page’s pictures: a real timetable and a real degree, sharp enough to read, that open as they’re shown', async () => {
  const { DEGREE, TIMETABLE, exampleLinks, homeShots, savedTimetable, webpSize } = await import('./lib/examples.mjs');
  const { cleanState } = await import('../site/pathways/engine.js');
  // Eight courses, the most the planner takes.
  assert.equal(new Set(TIMETABLE.courses).size, 8);
  assert.match(TIMETABLE.term, /^1\d\d[159]$/);
  // Six years of three terms, from a fall. The link's plan is what Pathways reads back from it, nothing dropped.
  const { rows, start } = DEGREE.state;
  assert.equal(rows.length, 18);
  assert.match(start, /9$/);
  const links = exampleLinks([{ term: '1269' }, { term: TIMETABLE.term }]);
  assert.equal(links.timetable, `/timetable/?t=${TIMETABLE.term}&${savedTimetable(TIMETABLE)}`);
  assert.equal(savedTimetable({ courses: ['CS136', 'CS136L'] }), 'c=CS136,CS136L');
  assert.equal(savedTimetable({ courses: ['CS136'], asks: 's=570&l=5718_6327' }), 'c=CS136&s=570&l=5718_6327');
  // What it asks of the week is written as the planner writes it, so opening the picture changes nothing in the address.
  const asks = new URLSearchParams(TIMETABLE.asks);
  assert.deepEqual([...asks.keys()], ['s', 'e', 'off', 'f', 'b', 'l'].filter((k) => asks.has(k)));
  const read = cleanState(JSON.parse(Buffer.from(links.pathways.split('#')[1], 'base64url').toString('utf8')), { slots: 7, types: ['Minor'] });
  assert.deepEqual(read.rows.map((r) => [r.k, r.c]), rows.map((r) => [r.k, r.c]));
  assert.deepEqual([read.plans, read.pre, read.start], [DEGREE.state.plans, DEGREE.state.pre, start]);
  const all = rows.flatMap((r) => r.c);
  assert.equal(new Set(all).size, all.length, 'no course twice');
  assert.ok(all.includes(DEGREE.pick), 'the course whose lines are drawn is in it');
  assert.ok(new Set(all.map((c) => /^[A-Z]+/.exec(c)[0])).size >= 40, 'a little of nearly everything');
  // What a row spells is for whoever notices; keep it when the courses change.
  const spelled = rows.filter((r) => r.k === 's').map((r) => r.c.map((c) => c[0]).join(''));
  assert.deepEqual(spelled.slice(4), ['SCALE', 'CLICK', 'CACHE', 'CRASH', 'STAGE', 'CHIPS', 'CRISP', 'GEESE']);
  // A term that has left the planner: the picture still goes somewhere that works.
  assert.equal(exampleLinks([{ term: '1275' }]).timetable, '/timetable/');
  // The files: all eight, at least twice as fine as they're shown on a laptop or a phone, and small.
  const shots = homeShots([]);
  assert.deepEqual(shots.map((x) => x.tool), ['timetable', 'pathways']);
  for (const x of shots) {
    assert.deepEqual([x.day.wide.w, x.day.wide.h, x.day.phone.w, x.day.phone.h], [x.night.wide.w, x.night.wide.h, x.night.phone.w, x.night.phone.h], `${x.tool}: the same picture by day and by night`);
    assert.ok(x.day.wide.w >= (x.tool === 'timetable' ? 1600 : 1040), `${x.tool}, laptop: ${x.day.wide.w} wide`);
    assert.ok(x.day.phone.w >= 1000, `${x.tool}, phone: ${x.day.phone.w} wide`);
    for (const f of [x.day.wide, x.day.phone, x.night.wide, x.night.phone]) assert.ok(readFileSync(new URL(`../site${f.src.replace(/\?.*/, '')}`, import.meta.url)).length < 250_000, `${f.src} is under 250 kB`);
  }
  assert.equal(webpSize(Buffer.from('not a picture at all, not at all')), null);
  assert.deepEqual(homeShots([], new URL('./nowhere/', import.meta.url)), [], 'no pictures, no gap: the page does without');
});

test('a plan opened from a link is looked at: it never writes over yours', () => {
  // (Until 2027, opening someone's Pathways link replaced the plan saved in your browser. Tried in a browser each time
  // either page's saving changes; this keeps the guard itself from going.)
  const pathways = readFileSync(new URL('../site/pathways/app.js', import.meta.url), 'utf8');
  assert.match(pathways, /function save\(\) \{\n  if \(linked\) \{\n    if \(!linkedChanged\(\) \|\| linked\.own\) return;\n    keepLinked\(\);\n  \}/);
  const planner = readFileSync(new URL('../site/timetable/planner.js', import.meta.url), 'utf8');
  assert.match(planner, /if \(!initial && !\(linked && own\(\)\)\) \{\n    persist = true;/);
  assert.match(planner, /if \(!persist\) return;/);
});

test('page titles are in title case, and the home page keeps the CPA list out of the way', async () => {
  // (The person whose site it is asked for both. A course's, a program's or a subject's own name is as its calendar has it.)
  const { readdir, readFile } = await import('node:fs/promises');
  const small = /^(?:a|and|at|by|in|of|on|the|to|what|uwloo(?:’s)?)$/;
  for (const f of (await readdir('scripts/lib')).filter((x) => x.endsWith('.mjs'))) {
    const src = await readFile(`scripts/lib/${f}`, 'utf8');
    for (const [, h] of src.matchAll(/<h1>([^`\n]*?)<\/h1>/g)) {
      const words = h.replace(/\$\{[^}]*\}/g, ' ').replace(/<[^>]*>/g, ' ').split(/[^\p{L}’]+/u).filter(Boolean);
      assert.deepEqual(words.filter((w) => /^\p{Ll}/u.test(w) && !small.test(w)), [], `${f}: ${h}`);
    }
  }
  const { homePage } = await import('./lib/render.mjs');
  assert.doesNotMatch(homePage.toString(), /CPA/);
});

test('router: the changelog', () => {
  assert.equal(to('/changes/2627/avia416'), '/changes/2627/#AVIA416');
  assert.equal(to('/changes/2627/AVIA/416/'), '/changes/2627/#AVIA416');
  assert.equal(to('/changes/avia416'), '/avia416/', 'its own page says what changed, year by year');
  assert.equal(to('/changelog'), '/changes/');
  assert.equal(to('/topics/CS886'), '/cs886/#topics-h', 'a course under /topics/ is its page’s Topics');
  assert.equal(to('/topics/cs/886'), '/cs886/#topics-h');
  assert.equal(to('/topic'), '/topics/');
  assert.equal(to('/topics/nothing'), '/topics/');
  assert.equal(to('/changes/9900/'), '/changes/', 'a year the changelog doesn’t have');
  assert.equal(to('/changes/2425/cs135'), '/changes/', 'the first year uwloo has is compared with nothing');
  assert.equal(to('/changes/2627/nonsense/here'), '/changes/2627/');
  // The pages themselves are files; asked of the router, they aren't there.
  assert.equal(resolve('/changes/', meta).type, 'notfound');
  assert.equal(resolve('/changes/2627/', meta).type, 'notfound');
});

test('router: course codes in any form', () => {
  assert.equal(to('/CS135'), '/cs135/');
  assert.equal(to('/cs-135'), '/cs135/');
  assert.equal(to('/cs/135'), '/cs135/');
  assert.equal(to('/CS%20136L/'), '/cs136l/');
  assert.equal(resolve('/cs999/', meta).type, 'notfound');
});

test('router: subjects and Kuali years', () => {
  assert.equal(to('/cs'), '/2627/cs/');
  assert.equal(to('/2526/CS'), '/2526/cs/');
  assert.equal(to('/2526/cs135'), '/2526/cs/#CS135');
  assert.equal(to('/2627/cs/135'), '/2627/cs/#CS135');
  assert.equal(resolve('/zzz', meta).type, 'notfound');
});

test('router: 9596 to 2324 go to ucalendar’s subject pages, and year front pages to Waterloo’s archive', () => {
  assert.equal(to('/2324/cs'), 'https://ucalendar.uwaterloo.ca/2324/COURSE/course-CS.html');
  assert.equal(to('/0910/math135'), 'https://ucalendar.uwaterloo.ca/0910/COURSE/course-MATH.html#MATH135');
  assert.equal(to('/9596/math'), 'https://ucalendar.uwaterloo.ca/9596/COURSE/course-MATH.html');
  // ucalendar.uwaterloo.ca/2324/ is gone; the archives page links these instead.
  assert.equal(to('/2324'), 'https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2023-2024/page/uWaterloo-Undergraduate-Calendar-Access.html');
  assert.equal(to('/0708'), 'https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2007-2008/page/uWaterloo-Undergraduate-Calendar-Access.html');
  assert.equal(to('/0607'), 'http://www.ucalendar.uwaterloo.ca/0607/');
  assert.match(resolve('/2829/cs', meta).message, /isn’t published yet/);
});

test('router: 6364 to 9495 go to that year’s PDF', () => {
  assert.equal(to('/9495/math'), 'http://www.ucalendar.uwaterloo.ca/6394/1994-95.pdf');
  assert.equal(to('/8889/cs'), 'http://www.ucalendar.uwaterloo.ca/6394/1988-89.pdf');
  assert.equal(to('/6364'), 'http://www.ucalendar.uwaterloo.ca/6394/1963-64.pdf');
  assert.equal(to('/9900/cs'), 'https://ucalendar.uwaterloo.ca/9900/COURSE/course-CS.html');
  assert.match(resolve('/6263/math', meta).message, /starts at 1963–64/);
  assert.match(resolve('/5758', meta).message, /starts at 1963–64/);
});

test('router: indexed PDF pages', () => {
  const m = { ...meta, pdfPages: { 8889: { _courses: 300, CS: 412, CS134: 415 } } };
  assert.equal(resolve('/8889/cs', m).to, 'http://www.ucalendar.uwaterloo.ca/6394/1988-89.pdf#page=412');
  assert.equal(resolve('/8889/cs134', m).to, 'http://www.ucalendar.uwaterloo.ca/6394/1988-89.pdf#page=415');
  assert.equal(resolve('/8889/cs/999', m).to, 'http://www.ucalendar.uwaterloo.ca/6394/1988-89.pdf#page=412');
  assert.equal(resolve('/8889/math', m).to, 'http://www.ucalendar.uwaterloo.ca/6394/1988-89.pdf#page=300');
  assert.equal(resolve('/8889', m).to, 'http://www.ucalendar.uwaterloo.ca/6394/1988-89.pdf#page=300');
});

test('archive indexes: spot checks against the page images', async () => {
  const { readFile } = await import('node:fs/promises');
  const load = async (y) => JSON.parse(await readFile(new URL(`../data/archive/${y}.json`, import.meta.url), 'utf8'));
  const [a, b] = [await load('6364'), await load('9495')];
  const go = (y, idx, p) => resolve(p, { ...meta, pdfPages: { [y]: idx } }).to;
  assert.equal(go('6364', a, '/6364/math'), 'http://www.ucalendar.uwaterloo.ca/6394/1963-64.pdf#page=143');
  assert.equal(go('6364', a, '/6364/math330'), 'http://www.ucalendar.uwaterloo.ca/6394/1963-64.pdf#page=147');
  assert.equal(go('6364', a, '/6364/cs'), 'http://www.ucalendar.uwaterloo.ca/6394/1963-64.pdf#page=100');
  // p. 353 has the "Computer Science" heading and notes; the course entries start on 354.
  assert.equal(go('9495', b, '/9495/cs'), 'http://www.ucalendar.uwaterloo.ca/6394/1994-95.pdf#page=353');
  assert.equal(go('9495', b, '/9495/co350'), 'http://www.ucalendar.uwaterloo.ca/6394/1994-95.pdf#page=351');
  assert.equal(go('9495', b, '/9495/amath'), 'http://www.ucalendar.uwaterloo.ca/6394/1994-95.pdf#page=327');
});

test('archive indexes: every year from 6364 to 9495 is present and well-formed', async () => {
  // data/archive/ is generated by tools/archive/index_pdf.py; this catches a bad regeneration before it deploys.
  const { readFile } = await import('node:fs/promises');
  for (let start = 1963; start <= 1994; start++) {
    const y = `${String(start % 100).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`;
    const idx = JSON.parse(await readFile(new URL(`../data/archive/${y}.json`, import.meta.url), 'utf8'));
    assert.ok(Number.isInteger(idx._courses) && idx._courses > 0, `${y}: _courses`);
    for (const [k, v] of Object.entries(idx)) {
      assert.ok(/^(_courses|[A-Z]{2,8}(\d{3}[A-Z]{0,2})?)$/.test(k), `${y}: bad key ${k}`);
      assert.ok(Number.isInteger(v) && v > 0, `${y}: bad page for ${k}`);
    }
    assert.ok(Object.keys(idx).length > 20, `${y}: suspiciously small`);
    assert.ok(resolve(`/${y}/math`, { ...meta, pdfPages: { [y]: idx } }).to.includes('#page='), `${y}: /math has a page`);
  }
});

test('router: term codes go to acal when uwloo has no page', () => {
  assert.equal(to('/1269/cs135/'), 'https://acal.fast.uwaterloo.ca/course/1269/CS/135');
  assert.equal(to('/1071/cs135'), 'https://acal.fast.uwaterloo.ca/course/1071/CS/135');
  assert.equal(to('/1271/math/239'), 'https://acal.fast.uwaterloo.ca/course/1271/MATH/239');
});

test('Kuali: CS 136 keeps the calendar\'s exact wording', () => {
  const tree = kualiToTree(fx['CS136.prerequisites']);
  assert.equal(tree.length, 1);
  assert.equal(norm(tree[0].lead), 'Complete 1 of the following');
  assert.equal(tree[0].items.length, 4);
  assert.deepEqual(tree[0].items.map((r) => norm(r.lead)), [
    'Must have completed the following:',
    'Earned a minimum grade of 90% in each of the following:',
    'Earned a minimum grade of 70% in each of the following:',
    'Earned a minimum grade of 60% in each of the following:',
  ]);
  assert.deepEqual(tree[0].items[3].courses[0], { code: 'CS135', title: 'Designing Functional Programs', units: '0.50' });
});

test('Kuali: inactive course listed as plain text', () => {
  const tree = kualiToTree(fx['BUS247W.prerequisites']);
  assert.deepEqual([...treeCodes(tree)], ['AFM101', 'BUS127W']);
});

test('Kuali: antirequisites and rendering', () => {
  const tree = kualiToTree(fx['CS341.antirequisites']);
  assert.equal(norm(tree[0].lead), 'Not completed nor concurrently enrolled in any of the following:');
  const html = renderTree(tree, new Set(['CS231']));
  assert.match(html, /Not completed nor concurrently enrolled in any of the following:/);
  assert.match(html, /<a class="cc" href="\/cs231\/">CS231<\/a><span class="t"> - Algorithmic Problem Solving \(0\.50\)<\/span>/);
  assert.match(html, /class="cc gone"[^>]*>ECE406</);
});

test('Kuali: CS 341 groups, programs stay as text', () => {
  const tree = kualiToTree(fx['CS341.prerequisites']);
  assert.equal(norm(tree[0].lead), 'Complete all of the following');
  assert.ok(treeCodes(tree).has('MATH239'));
  assert.equal(tree[0].items.at(-1).type, 'text');
});

test('Kuali: level and program rules keep their wording and program links', () => {
  const amath = kualiToTree(fx['AMATH382.prerequisites']);
  const html = renderTree(amath, new Set(), 'https://cal');
  assert.match(html, /<li class="x">Students must be in level 3A or higher<\/li>/);
  assert.match(html, /<li class="x">Enrolled in an Honours program<\/li>/);

  const cs341 = renderTree(kualiToTree(fx['CS341.prerequisites']), new Set(), 'https://cal');
  assert.match(cs341, /<li class="x">Enrolled in <a href="https:\/\/cal#\/programs\/view\/[0-9a-f]+">H-BBA &amp; BCS Double Degree<\/a>, <a [^>]+>H-Computer Science \(BCS\)<\/a>/);
  assert.match(cs341, />H-Software Engineering<\/a><\/li>/);
});

test('Kuali: nothing is dropped (second list, text outside lists)', () => {
  const html =
    '<div><ul><li data-test="ruleView-A"><div data-test="ruleView-A-result">Students must be in level <span>2A</span> or higher</div></li></ul></div>' +
    '<div><ul><li data-test="ruleView-B"><div data-test="ruleView-B-result">Must have completed the following: <div><ul><li><span><a href="#/courses/view/1">MATH135</a> - Algebra <span>(0.50)</span></span></li></ul></div></div></li></ul></div>' +
    '<p>Not open to students in Software Engineering.</p>';
  const tree = kualiToTree(html);
  assert.deepEqual(tree.map((n) => n.type), ['text', 'rule', 'text']);
  assert.equal(tree[0].text, 'Students must be in level 2A or higher');
  assert.equal(tree[1].courses[0].code, 'MATH135');
  assert.equal(tree[2].text, 'Not open to students in Software Engineering.');
});

test('sanitize strips markup and links codes', () => {
  const out = sanitize('<p style="x">See <b>CS 135</b><script>alert(1)</script><img src=x onerror=y></p>', new Set(['CS135']));
  assert.equal(out, '<p>See <b><a class="cc" href="/cs135/">CS 135</a></b></p>');
});

test('Open Data class → section', () => {
  const s = toSection({
    classNumber: 4321,
    courseComponent: 'LEC',
    classSection: 1,
    maxEnrollmentCapacity: 90,
    enrolledStudents: 88,
    scheduleData: [
      { scheduleStartDate: '2026-09-08T00:00:00', scheduleEndDate: '2026-12-08T00:00:00', classMeetingStartTime: '2026-09-08T10:30:00', classMeetingEndTime: '2026-09-08T11:20:00', classMeetingWeekPatternCode: 'YNYNYNN' },
      { scheduleStartDate: '2026-10-14T00:00:00', scheduleEndDate: '2026-10-14T00:00:00', classMeetingStartTime: '19:00:00', classMeetingEndTime: '20:50:00', classMeetingDayPatternCode: 'W' },
    ],
  });
  assert.equal(s.sec, '001');
  assert.deepEqual(s.meets[0], { days: 'MWF', start: '10:30', end: '11:20', date: null, from: '2026-09-08', to: '2026-12-08', room: null });
  assert.equal(s.assoc, null);
  assert.equal(toSection({ associatedClassCode: '99', scheduleData: [{ locationName: 'MC 2065', classMeetingDayPatternCode: 'M', classMeetingStartTime: '10:30', classMeetingEndTime: '11:20' }] }).assoc, 99);
  assert.equal(toSection({ scheduleData: [{ locationName: 'MC 2065', classMeetingDayPatternCode: 'M', classMeetingStartTime: '10:30', classMeetingEndTime: '11:20' }] }).meets[0].room, 'MC 2065');
  assert.equal(toSection({ scheduleData: [{ locationName: 'UW U', classMeetingDayPatternCode: 'M', classMeetingStartTime: '10:30', classMeetingEndTime: '11:20' }] }).meets[0].room, null, 'only the campus');
  assert.equal(s.meets[1].date, '2026-10-14');
});

test('setup: DNS records for a GitHub Pages apex domain', () => {
  const want = desiredRecords({ domain: 'uwloo.ca', owner: 'UmarPatel77', code: 'abc123' });
  assert.deepEqual(want.map((r) => [r.type, r.name, r.content]), [
    ['CNAME', 'uwloo.ca', 'umarpatel77.github.io'],
    ['CNAME', 'www.uwloo.ca', 'umarpatel77.github.io'],
    ['TXT', '_github-pages-challenge-umarpatel77.uwloo.ca', '"abc123"'],
  ]);
});

test('setup: fixes the records you had (proxied apex, www → uwloo.ca)', () => {
  const [apex, www, txt] = desiredRecords({ domain: 'uwloo.ca', owner: 'UmarPatel77', code: 'abc123' });
  assert.deepEqual(planRecord(apex, [{ id: 1, type: 'CNAME', content: 'umarpatel77.github.io', proxied: true }]).map((x) => x.op), ['update']);
  const w = planRecord(www, [{ id: 2, type: 'CNAME', content: 'uwloo.ca', proxied: true }]);
  assert.equal(w[0].op, 'update');
  assert.equal(w[0].body.content, 'umarpatel77.github.io');
  assert.equal(w[0].body.proxied, false);
  // Cloudflare may return TXT content with or without quotes; both count as correct.
  assert.deepEqual(planRecord(txt, [{ id: 3, type: 'TXT', content: 'abc123' }]).map((x) => x.op), ['ok']);
  assert.deepEqual(planRecord(txt, []).map((x) => x.op), ['create']);
});

test('setup: a CNAME replaces clashing A/AAAA records', () => {
  const [apex] = desiredRecords({ domain: 'uwloo.ca', owner: 'u' });
  const ops = planRecord(apex, [
    { id: 1, type: 'A', content: '185.199.108.153' },
    { id: 2, type: 'AAAA', content: '2606:50c0:8000::153' },
    { id: 3, type: 'TXT', content: 'keep me' },
  ]);
  assert.deepEqual(ops.map((x) => `${x.op}:${x.record?.id ?? 'new'}`), ['delete:1', 'delete:2', 'create:new']);
});

test('setup: Pages settings', () => {
  assert.deepEqual(planPages(null, 'uwloo.ca'), { create: true, update: { build_type: 'workflow', cname: 'uwloo.ca' } });
  assert.deepEqual(planPages({ build_type: 'legacy', cname: null }, 'uwloo.ca').update, { build_type: 'workflow', cname: 'uwloo.ca' });
  assert.deepEqual(planPages({ build_type: 'workflow', cname: 'uwloo.ca' }, 'uwloo.ca').update, {});
});

test('router: grad term pages', () => {
  assert.equal(to('/1249/CS'), '/1249/cs/');
  assert.equal(to('/1245/STAT'), '/1245/stat/');
  assert.equal(resolve('/1249/cs/', meta).type, 'notfound'); // exists-check: same path means no such page
  assert.match(resolve('/1249/xyz/', meta).message, /Fall 2024 Graduate Calendar has no XYZ courses/);
  // Before Kuali and not on uwloo: Waterloo's own archive.
  assert.equal(to('/1241/cs'), 'https://academic-calendar-archive.uwaterloo.ca/graduate-studies/archive-winter-2024/index.html');
  assert.equal(to('/1165'), 'https://academic-calendar-archive.uwaterloo.ca/graduate-studies/archive-spring-2016/index.html');
  assert.equal(to('/1109'), 'https://academic-calendar-archive.uwaterloo.ca/graduate-studies/2010/fall/gradcalendar.uwaterloo.ca/group/Gen-Info-Regs.html');
  assert.match(resolve('/1065', meta).message, /start at Fall 2006/);
  assert.match(resolve('/1275/cs', meta).message, /no Spring 2027 Graduate Calendar yet/);
  // Grad terms: uwloo's version page first, acal when there isn't one.
  assert.equal(to('/1249/CS686'), '/1249/cs686/');
  assert.equal(to('/1249/CS/686'), '/1249/cs686/');
  assert.equal(to('/1249/cs686/'), 'https://acal.fast.uwaterloo.ca/course/1249/CS/686');
  assert.equal(to('/1241/cs686'), 'https://acal.fast.uwaterloo.ca/course/1241/CS/686');
  assert.equal(to('/2627/cs686'), '/2627/cs/#CS686');
});

test('router: older grad terms on uwloo, and codes that are both a term and a year', () => {
  const m = { ...meta, gradOld: ['1069', '1109', '1201'] };
  const go = (p) => resolve(p, m).to;
  assert.equal(go('/1109/CO'), '/1109/co/');
  assert.equal(resolve('/1109', m).type, 'notfound', 'the router only runs when /1109/ isn’t a page');
  assert.equal(go('/1109/co602'), '/1109/co/#CO602');
  assert.equal(go('/1109/CO/602'), '/1109/co/#CO602');
  assert.equal(go('/1201/cs-646/'), '/1201/cs/#CS646');
  assert.match(resolve('/1109/xyz/', m).message, /Fall 2010 Graduate Calendar has no XYZ courses/);
  assert.equal(go('/1171/cs'), 'https://academic-calendar-archive.uwaterloo.ca/graduate-studies/archive-winter-2017/index.html');
  assert.equal(go('/1171/cs646'), 'https://acal.fast.uwaterloo.ca/course/1171/CS/646');
  // 1011 is Winter 2001 and 2010–11; 1415 is Spring 2041 and 2014–15: the year wins.
  assert.equal(go('/1011/cs'), 'https://ucalendar.uwaterloo.ca/1011/COURSE/course-CS.html');
  assert.equal(go('/1415/msci452'), 'https://ucalendar.uwaterloo.ca/1415/COURSE/course-MSCI.html#MSCI452');
});

test('catalogs: undergrad years and grad terms from Kuali titles', () => {
  const raw = [
    { id: 'u5', title: '2025-2026 Undergraduate Studies Academic Calendar', startDate: '2025-05-01', endDate: '2026-04-30' },
    { id: 'u6', title: '2026-2027 Undergraduate Studies Academic Calendar', startDate: '2026-05-01', endDate: '2027-04-30' },
    { id: 'u3', title: '2023-2024 Undergraduate Studies Academic Calendar', startDate: '2023-05-01' },
    { id: 'g0', title: 'Graduate Studies Academic Calendar Winter 2024', startDate: '2024-01-01' },
    { id: 'g1', title: 'Spring 2024 Graduate Studies Academic Calendar', startDate: '2024-05-01', endDate: '2024-08-31' },
    { id: 'g2', title: 'Graduate Studies Academic Calendar - Fall 2024', startDate: '2024-09-01', endDate: '2024-12-31' },
    { id: 'g3', title: 'Graduate Studies Academic Calendar', startDate: '2025-01-01', endDate: '2025-04-30' },
    { id: 'g4', title: 'Graduate Studies Academic Calendar 2026 Fall', startDate: '2026-09-01', endDate: '2026-12-31' },
    { id: 'g5', title: 'Graduate Studies Academic Calendar Winter 2027', startDate: '2027-01-01', endDate: '2027-04-30' },
    { id: 'gx', title: 'Graduate Studies Academic Calendar Fall 2026 (draft copy)', startDate: '2026-09-01' },
  ];
  const { ug, grad } = classifyCatalogs(raw, new Date('2026-10-06T12:00:00Z'));
  assert.deepEqual(ug.map((c) => [c.yearCode, c.status]), [['2526', 'past'], ['2627', 'current']]);
  assert.equal(ug[0].pageUrl, 'https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2025-2026');
  assert.deepEqual(grad.map((c) => [c.term, c.label, c.yearCode, c.status]), [
    ['1245', 'Spring 2024', '2324', 'past'],
    ['1249', 'Fall 2024', '2425', 'past'],
    ['1251', 'Winter 2025', '2425', 'past'],
    ['1269', 'Fall 2026', '2627', 'current'],
    ['1271', 'Winter 2027', '2627', 'future'],
  ]);
  assert.equal(grad[0].pageUrl, 'https://uwaterloo.ca/academic-calendar/graduate-studies/catalog/archive/spring-2024');
  assert.equal(grad[3].pageUrl, 'https://uwaterloo.ca/academic-calendar/graduate-studies/catalog');
});

test('404 page script survives templating (regexes, archive fetch)', async () => {
  const { notFoundPage } = await import('./lib/render.mjs');
  const html = notFoundPage({ meta: { years: [], current: '2627', gradTerms: [], subjects: [] }, builtAt: new Date(), version: 'x' });
  assert.ok(html.includes('/^[0-9]{4}$/.test(year'), 'year check intact');
  assert.ok(html.includes('fetch(`/archive/${year}.json`)'), 'archive fetch intact');
  assert.ok(!/[^\\]\/\^d\{/.test(html), 'no regex lost its backslash');
});

test('outline link uses the outline site\'s own encoding', async () => {
  const { outlineUrl } = await import('./lib/render.mjs');
  assert.equal(outlineUrl('ECON', '221'), 'https://outline.uwaterloo.ca/viewer/?q=econ%2520221');
  assert.equal(outlineUrl('CS', '136L'), 'https://outline.uwaterloo.ca/viewer/?q=cs%2520136l');
});

test('router: scanned years with OCR text go to their uwloo pages', () => {
  const m = { ...meta, pdfPages: { 9495: { _courses: 323, CS: 353, CS241: 354, _text: { cs: 'cs', am: 'am', amath: 'am' } } } };
  assert.equal(resolve('/9495/CS', m).to, '/9495/cs/');
  assert.equal(resolve('/9495/cs241', m).to, '/9495/cs/#CS241');
  assert.equal(resolve('/9495/cs/241', m).to, '/9495/cs/#CS241');
  assert.equal(resolve('/9495/amath231', m).to, '/9495/am/#AM231');
  // subjects without a text page still open the PDF
  assert.equal(resolve('/9495/xyz', m).to, 'http://www.ucalendar.uwaterloo.ca/6394/1994-95.pdf#page=323');
});

test('archive text: files are well-formed and pages render', async () => {
  const { loadArchiveText, archiveSubjectPage, textMap } = await import('./lib/archive.mjs');
  const docs = await loadArchiveText(new URL('../data/archive-text', import.meta.url).pathname);
  for (const doc of docs.values()) {
    assert.match(doc.year, /^\d{4}$/);
    assert.ok(doc.pdf.endsWith('.pdf'), `${doc.year}: pdf`);
    const ids = new Set();
    for (const s of doc.subjects) {
      assert.match(s.code, /^[A-Z]{2,8}$/, `${doc.year}: subject ${s.code}`);
      assert.ok(Number.isInteger(s.page), `${doc.year} ${s.code}: page`);
      for (const c of s.courses) {
        assert.ok(Number.isInteger(c.page) && Array.isArray(c.paras), `${doc.year} ${c.label}`);
        if (c.id) {
          assert.ok(c.id.startsWith(s.code), `${doc.year}: ${c.id} under ${s.code}`);
          assert.ok(!ids.has(c.id), `${doc.year}: duplicate anchor ${c.id}`);
          ids.add(c.id);
        }
      }
    }
    assert.ok(Object.keys(textMap(doc)).length >= doc.subjects.length);
  }
  const doc = docs.get('9495');
  if (doc) {
    const cs = doc.subjects.find((s) => s.code === 'CS');
    const html = archiveSubjectPage({ doc, s: cs, index: { CS999: 360 }, today: new Set(['CS241']), builtAt: new Date(), version: 'x' });
    assert.match(html, /<section class="entry" id="CS241">/);
    assert.match(html, /href="\/cs241\/">CS 241 today</);
    assert.match(html, /1994-95\.pdf#page=\d+">Scanned page/);
    assert.ok(html.includes("id.replace(/^([A-Z]+)([0-9])/, '$1 $2')"), 'missing-course script intact');
    assert.ok(!/<script>[\s\S]*[^\\]\(d\)[\s\S]*<\/script>/.test(html), 'no regex in the page script lost its backslash');
    assert.ok(html.includes("/^[A-Z]+$/.test(el.id.slice(id.length))"), 'suffix-variant check intact');
    assert.ok(html.includes('"CS999":360'), 'fallback page for a course the text missed');
    // The note for a course that isn't on the page is written as HTML from the address: only a course code gets in.
    const { runInNewContext } = await import('node:vm');
    const script = /<script>\n\(\(\) => \{[\s\S]*?<\/script>/.exec(html)[0].replace(/^<script>|<\/script>$/g, '');
    const note = (hash) => {
      const box = { hidden: true, innerHTML: '' };
      const document = { getElementById: (id) => (id === 'missing' ? box : null), querySelectorAll: () => [] };
      runInNewContext(script, { location: { hash }, document, addEventListener() {}, decodeURIComponent, parseInt, Boolean });
      return box;
    };
    assert.match(note('#CS999').innerHTML, /^CS 999 is in the 1994–95 calendar/);
    assert.match(note('#cs998').innerHTML, /^CS 998 isn’t in the 1994–95 calendar/);
    for (const hash of ['#<img src=x onerror=alert(1)>', '#%3Cimg%20src%3Dx%20onerror%3D%26%2397%3Blert(1)%3E', '#CS999<img src=x onerror=alert(1)>', '#%E0%A4%A', '#"><svg onload=alert(1)>']) {
      const box = note(hash);
      assert.ok(!/[<>"]/.test(box.innerHTML.replace(/<a href="[^"<>]*">[^<>]*<\/a>/g, '')), `nothing but the note’s own links for ${hash}: ${box.innerHTML.slice(0, 80)}`);
    }
    assert.equal(note('#<img src=x onerror=alert(1)>').hidden, true);
  }
});

test('reddit: removals drop comments, posts, starters and users', async () => {
  const { parseRemovals, applyRemovals } = await import('./lib/reddit.mjs');
  const entries = [
    { in: 'comment', post: 'p1', comment: 'c1', author: 'alice', starter: 's1', starter_author: 'bob', starter_text: 'hi', t: 3 },
    { in: 'comment', post: 'p2', comment: 'c2', author: 'carol', t: 2 },
    { in: 'post', post: 'p3', post_author: 'Dave', post_text: 'x', t: 1 },
  ];
  const r = parseRemovals('# comment\nt1_c2\n\nu/dave\nbob\n');
  assert.deepEqual([...r.ids].sort(), ['bob', 'c2']);
  assert.deepEqual([...r.users], ['dave']);
  const kept = applyRemovals(entries, parseRemovals('t1_c2\nu/dave\ns1'));
  assert.deepEqual(kept.map((e) => e.comment ?? e.post), ['c1']);
  assert.equal(kept[0].starter_text, '[deleted]');
  assert.equal(applyRemovals(entries, parseRemovals('t3_p1')).length, 2);
  assert.equal(entries[0].starter_text, 'hi', 'original entries untouched');
});

test('reddit: entries escape quoted text and link the whole thread branch', async () => {
  const { entryHtml, listHtml, termOf, threadUrl } = await import('../site/reddit.js');
  const e = { in: 'comment', post: 'abc', comment: 'c9', starter: 's7', t: 1735365524, title: 'CS 135 <b>help</b>', score: 3, n: 16,
    text: '<script>alert(1)</script> CS 135 is fine', author: 'u_1', starter_text: 'start', starter_author: null, post_text: 'op words' };
  const html = entryHtml(e);
  assert.ok(!html.includes('<script>alert'), 'quoted text is escaped');
  assert.match(html, /&lt;b&gt;help&lt;\/b&gt;/);
  assert.equal(threadUrl(e), 'https://www.reddit.com/r/uwaterloo/comments/abc/_/s7/');
  assert.match(html, /<span class="rd-user">\[deleted\]<\/span>: “start”/);
  assert.match(html, /<a href="https:\/\/www\.reddit\.com\/r\/uwaterloo\/comments\/abc\/_\/s7\/">CS 135/, 'the title goes to the branch that names the course');
  assert.doesNotMatch(html, /View on Reddit|Remove this/, 'one link, not three to the same place');
  assert.equal(termOf(1735365524), 'Fall 2024');
  assert.equal(termOf(Date.UTC(2025, 4, 1) / 1000), 'Spring 2025');
  const list = listHtml([e, { ...e, post: 'old', t: Date.UTC(2024, 1, 1) / 1000 }]);
  assert.deepEqual([...list.matchAll(/<h3 class="rd-term">([^<]+)/g)].map((m) => m[1]), ['Fall 2024', 'Winter 2024']);
});

test('reddit: one card per thread, post first, replies under their thread starter', async () => {
  const { groupThreads, threadHtml } = await import('../site/reddit.js');
  const base = { post: 'p1', title: 'T', score: 5, n: 9, post_text: 'op' };
  const entries = [
    { ...base, in: 'comment', comment: 'c2', starter: 's1', starter_text: 'start', starter_author: 'b', author: 'x', text: 'second', t: 30 },
    { ...base, in: 'post', post_author: 'op_user', t: 10 },
    { ...base, in: 'comment', comment: 'c1', starter: 's1', starter_text: 'start', starter_author: 'b', author: 'y', text: 'first', t: 20 },
    { ...base, in: 'comment', comment: 'c3', author: 'z', text: 'top-level', t: 25 },
  ];
  const [th, ...rest] = groupThreads(entries);
  assert.equal(rest.length, 0);
  assert.equal(th.t, 30);
  assert.ok(th.hit);
  assert.deepEqual(th.branches.map((b) => [b.root?.comment ?? null, b.replies.map((r) => r.comment)]), [[null, ['c1', 'c2']], ['c3', []]]);
  const html = threadHtml(th);
  assert.equal(html.match(/“start”/g).length, 1, 'shared thread starter shown once');
  // a thread starter that names the course itself appears once, highlighted
  const both = groupThreads([
    { ...base, in: 'comment', comment: 's9', author: 'r', text: 'root says CS 135', t: 40 },
    { ...base, in: 'comment', comment: 'c9', starter: 's9', starter_text: 'root says CS 135', starter_author: 'r', author: 'k', text: 'reply', t: 41 },
  ])[0];
  const h2 = threadHtml(both);
  assert.equal(h2.match(/root says CS 135/g).length, 1);
  assert.match(h2, /rd-q rd-hit">.*root says/);
  assert.ok(html.indexOf('“op”') < html.indexOf('“start”') && html.indexOf('“first”') < html.indexOf('“second”'));
  assert.match(html, /u\/op_user/);
});

test('reddit: everything is in a box that scrolls, newest first, and the years above it jump', async () => {
  const { redditSection, SHOWN } = await import('./lib/reddit.mjs');
  const { groupThreads, listHtml, termsOf, yearsOf } = await import('../site/reddit.js');
  const at = (y, m) => Date.UTC(y, m, 5) / 1000;
  const posts = [[2026, 1], [2025, 10], [2025, 8], [2025, 1], [2019, 6], [2011, 3]].map(([y, m], i) => ({ post: `p${i}`, t: at(y, m), title: `CS 135 ${y}`, score: 1, n: 0, in: 'post' }));
  const meta = { through: at(2026, 1), posts_through: at(2025, 11), comments_through: at(2025, 11) };
  const html = redditSection('CS135', posts, meta, { slug: 'cs135', version: 'v' });
  assert.match(html, /<p class="t">6 posts and comments, April 2011 to February 2026 \(comments to December 2025\)\. <a href="https:\/\/www\.reddit\.com\/r\/uwaterloo\/search\//, 'since the first one, and how far each goes');
  assert.match(html, /<div id="reddit-list" class="rd-box" data-src="\/reddit\/cs135\.json" tabindex="0" role="region" aria-label="[^"]+">/, 'the keyboard can scroll it');
  assert.deepEqual([...html.matchAll(/<button type="button">(\d+)<\/button>/g)].map((m) => +m[1]), [2026, 2025, 2019, 2011]);
  assert.equal(html.match(/<article class="rd">/g).length, SHOWN, 'the newest few are in the page itself');
  assert.deepEqual(yearsOf(posts), [2026, 2025, 2019, 2011]);
  assert.deepEqual(termsOf(groupThreads(posts)).map((x) => [x.name, x.threads.length]), [['Winter 2026', 1], ['Fall 2025', 2], ['Winter 2025', 1], ['Spring 2019', 1], ['Winter 2011', 1]]);
  assert.match(listHtml(posts), /<div class="rd-t" style="--n:2"><h3 class="rd-term">Fall 2025<\/h3>/);
  // Few enough to be all in the page: nothing to load, no years.
  const few = redditSection('CS135', posts.slice(0, SHOWN), meta, { slug: 'cs135', version: 'v' });
  assert.doesNotMatch(few, /data-src|rd-years|<script/);
  assert.match(few, /<div id="reddit-list" class="rd-box"><div class="rd-t"/);
  assert.match(redditSection('CS135', posts.slice(1, 2), { through: at(2026, 1) }, { slug: 'cs135' }), /<p class="t">One post, from November 2025\. /);
  // A post known by its title alone says so when the title doesn't name the course.
  assert.match(listHtml([{ ...posts[0], title: 'am i cooked', title_only: 'text' }]), /am i cooked<\/a>[\s\S]*Names this course in its text\./);
  assert.doesNotMatch(listHtml([{ ...posts[0], title_only: 'title' }]), /Names this course/);
});

test('reddit: what\u2019s new is added to what\u2019s there, and nothing is lost when the archive is down', async (t) => {
  const { spawn, spawnSync } = await import('node:child_process');
  if (spawnSync('python3', ['--version']).status !== 0) return t.skip('no Python here');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { createServer } = await import('node:http');
  const dir = mkdtempSync(`${(await import('node:os')).tmpdir()}/reddit-`);
  const day = 86400;
  const last = 1767200000; // where the last run stopped
  const post = (id, t, title, more = {}) => ({ id, created_utc: t, title, selftext: '', author: `a_${id}`, score: 2, num_comments: 1, ...more });
  const comment = (id, t, link, parent, body, more = {}) => ({ id, created_utc: t, link_id: `t3_${link}`, parent_id: parent, body, author: `b_${id}`, score: 3, ...more });
  const P = [
    post('old', last - 90 * day, 'Which electives?', { selftext: 'Asking for a friend.' }),
    post('gone', last - day, 'CS 135 rant', { selftext: '[deleted]', author: '[deleted]' }),
    post('title', last + day, 'CS 135 midterm', { selftext: 'It was fine.' }),
    post('new', last + 2 * day, 'am i cooked', { selftext: 'Got a 46 on CS 135.' }),
    post('taken', last + 3 * day, 'MATH 135 help', { selftext: 'Please.', _meta: { was_deleted_later: true } }),
  ];
  const C = [
    comment('c0', last - 80 * day, 'old', 't3_old', 'Take a bird course.'),
    comment('c1', last + day, 'old', 't1_c0', 'CFM 101 is one.'),
    comment('c2', last + 2 * day, 'new', 't3_new', 'Everyone fails cs135 once.'),
    comment('c3', last + 2 * day, 'new', 't3_new', 'CS 135? [removed]', { _meta: { was_deleted_later: true } }),
  ];
  const have = {
    CS135: [
      { post: 'title', t: last + day, title: 'CS 135 midterm', score: 0, n: 0, in: 'post', title_only: 'title' },
      { post: 'gone', t: last - day, title: 'CS 135 rant', score: 9, n: 4, in: 'post', post_text: 'I said too much', post_author: 'a_gone' },
      { post: 'x1', t: 1300000000, title: 'First CS 135 post ever', score: 1, n: 0, in: 'post' },
    ],
  };
  const meta = { source: 's', text: 'snippet', through: last + 59 * day, posts_through: last, comments_through: last, courses: 1, mentions: 3 };
  const put = () => { writeFileSync(`${dir}/CS.json`, JSON.stringify(have)); writeFileSync(`${dir}/_meta.json`, JSON.stringify(meta)); };
  const names = [];
  let answer;
  const server = createServer((req, res) => {
    names.push(req.headers['user-agent']);
    const u = new URL(req.url, 'http://x');
    const [, , kind, what] = u.pathname.split('/');
    const all = kind === 'posts' ? P : C;
    const rows = what === 'ids' ? all.filter((o) => u.searchParams.get('ids').split(',').includes(o.id)) : all.filter((o) => o.created_utc > +u.searchParams.get('after')).slice(0, 2);
    const [code, body] = answer ? answer(kind, what) : [200, { data: rows }];
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body ?? { data: rows }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const run = () => new Promise((r) => {
    const p = spawn('python3', ['-I', '-B', new URL('../tools/reddit/update.py', import.meta.url).pathname, '--api', `http://127.0.0.1:${server.address().port}`, '--pause', '0', '--dir', dir]);
    let said = '';
    p.stdout.on('data', (d) => { said += d; });
    p.stderr.on('data', () => {});
    p.on('close', (code) => r({ code, said: said.trim() }));
  });
  const read = (f) => JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8'));
  try {
    // Down, or told no: everything as it was, and the job still ends well.
    for (const no of [500, 403]) {
      put();
      answer = () => [no, { error: 'no' }];
      assert.deepEqual(await run(), { code: 0, said: '' });
      assert.deepEqual([read('CS'), read('_meta')], [have, meta]);
    }
    answer = null;
    names.length = 0;
    const { code, said } = await run();
    assert.equal(code, 0);
    assert.match(said, /^r\/uwaterloo to 2026-01-02: \+4 posts and comments$/, 'the commit\u2019s message');
    assert.ok(names.every((n) => n === 'uwloo.ca-reddit/1.0 (+https://uwloo.ca)'), 'under its own name');
    const cs = read('CS').CS135;
    assert.deepEqual(cs.map((e) => e.comment ?? e.post), ['new', 'c2', 'title', 'gone', 'x1'], 'newest first, the first one still there');
    assert.deepEqual([cs[0].post_text, cs[0].post_author], ['Got a 46 on CS 135.', 'a_new']);
    assert.deepEqual([cs[2].title_only, cs[2].post_text, cs[2].score], [undefined, 'It was fine.', 2], 'a title alone gives way to the post');
    assert.deepEqual([cs[3].post_text, cs[3].post_author], [undefined, undefined], 'deleted since: its words come out');
    const cfm = read('CFM').CFM101[0];
    assert.deepEqual([cfm.comment, cfm.title, cfm.starter, cfm.starter_text], ['c1', 'Which electives?', 'c0', 'Take a bird course.'], 'a new reply in an old thread, with what it answers');
    assert.deepEqual(read('MATH').MATH135.map((e) => [e.post, e.post_text]), [['taken', undefined]]);
    const now = read('_meta');
    assert.deepEqual([now.posts_through, now.comments_through, now.mentions, now.courses], [last + 3 * day, last + 2 * day, 7, 3]);
    // The next run finds nothing more to change.
    const before = read('CS');
    await run();
    assert.deepEqual(read('CS'), before);
  } finally {
    server.close();
    (await import('node:fs')).rmSync(dir, { recursive: true, force: true });
  }
});

test('reddit: data files are well-formed', async () => {
  const { loadReddit } = await import('./lib/reddit.mjs');
  const { map, meta } = await loadReddit(new URL('../data/reddit', import.meta.url).pathname);
  if (!map.size) return;
  assert.ok(meta?.through >= 1772322050 && meta.posts_through >= 1767223240 && meta.comments_through >= 1767224434, 'how far it goes, never less than before');
  let checked = 0;
  // Everything since the subreddit's start stays: what's added daily never pushes the old out.
  const upTo2025 = [...map.values()].flat().filter((e) => e.t < 1767225600).length;
  assert.ok(upTo2025 > 139500, `${upTo2025} from 2009 to 2025`);
  assert.equal(new Date(map.get('CS135').at(-1).t * 1000).getUTCFullYear(), 2011);
  assert.ok(map.get('PD11')?.length > 100, 'PD courses have one- or two-digit numbers');
  for (const [code, entries] of map) {
    assert.match(code, /^([A-Z]{2,6}\d{3}[A-Z]?|PD\d{1,2})$/, code);
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      assert.ok(/^[a-z0-9]+$/.test(e.post) && Number.isInteger(e.t), `${code}: entry ${i}`);
      assert.ok(e.in === 'post' || (e.in === 'comment' && e.comment && typeof e.text === 'string'), `${code}: ${e.post}`);
      if (i) assert.ok(entries[i - 1].t >= e.t, `${code}: newest first`);
    }
    if (++checked > 400) break;
  }
});

// ---------- course resources ----------

const pdfPart = (n, over = {}) => ({ n, file: `${String(n).repeat(12).slice(0, 12)}.pdf`, pages: 10, ...over });
const resource = (over = {}) => ({
  id: '8ac91f576377', codes: ['CS341'], slug: '1249-notes', kind: 'notes', title: 'CS 341 course notes', by: 'Prof. X', term: '1249',
  permission: 'Shared by the author, October 2026', note: 'Covers everything; see CS 240.\n\nAlso https://en.wikipedia.org/wiki/Master_theorem_(analysis_of_algorithms).',
  parts: [{ n: 1, file: '8ac91f576377.pdf', pages: 10, page_notes: { 4: 'Typo in <Lemma 2>', 8: 'Dijkstra starts here.' } }], added: '2026-10-10', ...over,
});
const set = (over = {}) => resource({
  parts: [
    pdfPart(1, { title: 'Chapter 1' }),
    pdfPart(2, { title: 'Chapter 2', page_notes: { 3: 'A typo' } }),
    pdfPart(6, { title: 'Chapter 3' }),
    { n: 4, title: 'Course website', url: 'https://example.com/~x/cs341/' },
    pdfPart(3, { title: 'Chapter 10', url: 'https://example.com/~x/ch10.pdf' }),
  ],
  ...over,
});

test('resources: catalogue entries are checked', async () => {
  const { validate } = await import('./lib/resources.mjs');
  assert.deepEqual(validate(resource()), []);
  assert.deepEqual(validate(set()), []);
  assert.deepEqual(validate(resource({ permission: undefined, parts: [{ n: 1, url: 'https://example.com/n.pdf' }] })), []);
  const bad = (over) => validate(resource(over)).join(' | ');
  assert.match(bad({ permission: '' }), /permission/);
  assert.match(bad({ parts: [{ n: 1 }] }), /needs a file \(hosted\) or a url/);
  assert.match(bad({ parts: [] }), /at least one/);
  assert.match(bad({ slug: '1251-notes' }), /slug’s term/);
  assert.match(bad({ slug: 'Notes' }), /slug must/);
  assert.match(bad({ kind: 'lecture' }), /kind must/);
  assert.match(bad({ codes: ['cs341'] }), /codes/);
  assert.match(bad({ parts: [{ n: 1, file: 'other.pdf' }] }), /file must be/);
  assert.match(bad({ parts: [{ n: 1, file: '8ac91f576377.pdf', pages: 10, page_notes: { 11: 'past the end' } }] }), /page_notes\["11"\]/);
  assert.match(bad({ term: '1248' }), /term must/);
  assert.match(validate(set({ parts: [pdfPart(1, { title: 'A' }), pdfPart(2)] })).join(), /parts\[1\]\.title is required/);
  assert.match(validate(set({ parts: [pdfPart(1, { title: 'A' }), pdfPart(1, { title: 'B', file: 'bbbbbbbbbbbb.pdf' })] })).join(), /same n/);
  assert.match(validate(set({ parts: [pdfPart(1, { title: 'A' }), pdfPart(2, { title: 'B', file: '111111111111.pdf' })] })).join(), /same file is in two parts/);
  assert.match(bad({ parts: [{ n: 1, url: 'https://x.y', pages: 3 }] }), /for hosted PDFs/);
});

test('resources: the catalogue as it stands, and MATH 135’s practice by topic', async () => {
  const { loadResources, validate, resourcesSection } = await import('./lib/resources.mjs');
  const { entries, errors } = await loadResources(new URL('../data/resources', import.meta.url).pathname);
  assert.deepEqual(errors, []);
  for (const e of entries) assert.deepEqual(validate(e), [], e.slug);
  const e = entries.find((x) => x.codes.includes('MATH135') && x.slug === '1159-final');
  assert.ok(e, 'the Fall 2000 final, worked question by question');
  assert.equal(e.parts.length, 9);
  assert.ok(e.parts.every((p, i) => p.n === i + 1 && p.title.startsWith(`Q${i + 1} · `) && p.url === `https://cs.uwaterloo.ca/~cbruni/Math135Resources/F2000Q${i + 1}dtt.php` && !p.file), 'links to the instructor’s own pages, nothing hosted');
  assert.match(e.parts[2].title, /Strong induction/);
  // Two more sets of links: how to arrange a reading course, and where a fund's tools are.
  const r = entries.find((x) => x.codes[0] === 'CS499R');
  assert.deepEqual([r.kind, r.parts.length, r.parts.every((p) => p.url.startsWith('https://cs.uwaterloo.ca/current/courses/course_descriptions/cDescr/CS499R'))], ['other', 2, true]);
  const lab = entries.find((x) => x.slug === 'labs');
  assert.deepEqual(lab.codes, ['AFM328', 'AFM329', 'AFM428', 'AFM429'], 'one entry, on all four courses’ pages');
  assert.ok(lab.parts.every((p) => /^https:\/\/(uwaterloo\.ca\/school-of-accounting-and-finance\/|artslab\.uwaterloo\.ca\/)/.test(p.url)));
  assert.ok(entries.every((x) => x.parts.every((p) => !p.file)), 'links only so far: nothing hosted, so no permission to record');
  assert.match(e.parts[6].title, /Rational Roots/);
  const html = resourcesSection('MATH135', [e], { known: { has: () => false, href: () => null }, repo: 'UmarPatel77/uwloo.ca', found: [] });
  assert.match(html, /Q3 · Strong induction: prove a closed form for a recurrence<\/a>/);
  assert.equal(html.match(/<li><a href="https:\/\/cs\.uwaterloo\.ca\/~cbruni\/Math135Resources\/F2000Q\ddtt\.php">/g).length, 9, 'all nine on the course page: a set of links has no page of its own');
});

test('resources: loader skips bad entries and catches clashes', async () => {
  const { mkdtemp, writeFile: wf } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { loadResources } = await import('./lib/resources.mjs');
  const dir = await mkdtemp(`${tmpdir()}/res-`);
  await wf(`${dir}/CS.json`, JSON.stringify([
    resource(),
    resource({ id: '111111111111', parts: [pdfPart(1, { file: '111111111111.pdf' })] }), // same /cs341/1249-notes
    resource({ id: '222222222222', codes: ['MATH239'], slug: 'notes', term: undefined, parts: [pdfPart(1, { file: '222222222222.pdf' })] }), // wrong file
    resource({ slug: '1249-notes-2', parts: [pdfPart(1, { file: '333333333333.pdf' })] }), // same id twice
    resource({ id: '444444444444', slug: '1249-notes-3' }), // a PDF that's already in another entry
  ]));
  const { entries, errors } = await loadResources(dir);
  assert.deepEqual(entries.map((e) => e.id), ['8ac91f576377']);
  assert.equal(errors.length, 4);
  assert.match(errors.join('\n'), /cs341\/1249-notes is already used/);
  assert.match(errors.join('\n'), /belongs in MATH\.json/);
  assert.match(errors.join('\n'), /id 8ac91f576377 is used twice/);
  assert.match(errors.join('\n'), /8ac91f576377\.pdf is already in cs341\/1249-notes/);
  assert.deepEqual(await loadResources(`${dir}/none`), { entries: [], errors: [] });
});

test('resources: course page section and the notes-then-PDF page', async () => {
  const { resourcesSection, resourcePage, citation, noteHtml } = await import('./lib/resources.mjs');
  const known = new Set(['CS341', 'CS240']);
  const hosted = resource({ title: 'Notes <b>bold</b>' });
  const linked = resource({ id: 'd5ecbee25209', slug: '1251-notes', term: '1251', permission: undefined, parts: [{ n: 1, url: 'https://www.example.com/~a/cs341/' }], title: 'Summaries', note: 'One page per lecture.' });
  const sec = resourcesSection('CS341', [hosted, linked], { known, repo: 'me/repo' });
  assert.ok(sec.indexOf('Summaries') < sec.indexOf('Notes &lt;b&gt;'), 'newest term first');
  assert.ok(!sec.includes('<b>bold'), 'titles escaped');
  assert.match(sec, /href="\/cs341\/1249-notes\/"/);
  assert.match(sec, /href="\/files\/8ac91f576377\.pdf" download="CS341-1249-notes\.pdf"/);
  assert.match(sec, /Fall 2024 · Prof\. X · 10 pages/);
  assert.match(sec, /Open on example\.com/);
  assert.match(sec, /<a class="cc" href="\/cs240\/">CS 240<\/a>/);
  assert.match(sec, /github\.com\/me\/repo\/issues\/new\?title=Resource%20for%20CS%20341/);
  assert.equal(resourcesSection('CS341', [], { known, repo: 'r' }), '');
  assert.match(noteHtml('a https://en.wikipedia.org/wiki/X_(y). b', known), /href="https:\/\/en\.wikipedia\.org\/wiki\/X_\(y\)">[^<]+<\/a>\. b/);

  const page = resourcePage({ e: hosted, course: { title: 'Algorithms' }, known, text: 'Page one text\fPage two\f', repo: 'me/repo', builtAt: new Date(), version: 'v' });
  assert.ok(page.indexOf('class="res-notes"') < page.indexOf('id="viewer"'), 'notes sit above the PDF');
  assert.ok(!page.includes('In this set'), 'one PDF: no parts list');
  assert.match(page, /<a href="#page=4" data-page="4">p\. 4<\/a> <span>Typo in &lt;Lemma 2&gt;<\/span>/);
  assert.match(page, /data-src="\/files\/8ac91f576377\.pdf" data-pdfjs="\/vendor\/pdfjs-[\d.]+\/pdf\.min\.js" data-pages="10"/);
  assert.match(page, /Shared by the author, October 2026/);
  assert.match(page, /<h3 id="text-p2">Page 2<\/h3>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/uwloo\.ca\/cs341\/1249-notes\/">/);
  assert.equal(citation(resource()), 'Prof. X. “CS 341 course notes.” University of Waterloo, CS 341, Fall 2024. https://uwloo.ca/cs341/1249-notes/');
  assert.equal(citation(linked), 'Prof. X. “Summaries.” University of Waterloo, CS 341, Winter 2025. https://www.example.com/~a/cs341/');
});

test('resources: a set of PDFs and links', async () => {
  const { resourcesSection, resourcePage, entryPages, citation, available, partPath } = await import('./lib/resources.mjs');
  const known = new Set(['CS341']);
  const e = set();
  // Pages: the first PDF at the entry's address, the others at /{n}/ (n never changes), /1/ redirects.
  assert.deepEqual(entryPages(e).map(([path, p]) => [path, p?.title ?? null]), [
    ['/cs341/1249-notes/', 'Chapter 1'], ['/cs341/1249-notes/2/', 'Chapter 2'], ['/cs341/1249-notes/6/', 'Chapter 3'], ['/cs341/1249-notes/3/', 'Chapter 10'], ['/cs341/1249-notes/1/', null],
  ]);
  const sec = resourcesSection('CS341', [e], { known, repo: 'me/repo' });
  assert.match(sec, /Fall 2024 · Prof\. X · 4 PDFs · 1 link/);
  assert.deepEqual([...sec.matchAll(/<li>(<a [^>]+>[^<]+<\/a>)/g)].map((m) => /href="([^"]+)"/.exec(m[1])[1]),
    ['/cs341/1249-notes/', '/cs341/1249-notes/2/', '/cs341/1249-notes/6/', 'https://example.com/~x/cs341/', '/cs341/1249-notes/3/']);
  assert.ok(!sec.includes('download='), 'a set has no single download');
  // Ten PDFs: the card lists eight and points to the rest.
  const big = set({ parts: Array.from({ length: 10 }, (_, i) => pdfPart(i + 1, { title: `Lecture ${i + 1}`, file: `${String(i).padStart(12, 'a')}.pdf` })) });
  assert.match(resourcesSection('CS341', [big], { known, repo: 'r' }), /<li class="more-parts"><a href="\/cs341\/1249-notes\/">2 more<\/a><\/li>/);

  const p3 = e.parts.find((p) => p.title === 'Chapter 3');
  const page = resourcePage({ e, p: p3, course: { title: 'Algorithms' }, known, text: '', repo: 'me/repo', builtAt: new Date(), version: 'v' });
  assert.ok(page.indexOf('class="res-notes"') < page.indexOf('In this set') && page.indexOf('In this set') < page.indexOf('id="viewer"'));
  assert.match(page, /<details class="res-set" open><summary><h2>In this set<\/h2> <span class="t">4 PDFs · 1 link<\/span>/);
  assert.match(resourcePage({ e: big, p: big.parts[0], known, repo: 'r', builtAt: new Date(), version: 'v' }), /<details class="res-set"><summary>/);
  assert.match(page, /<a aria-current="page" href="\/cs341\/1249-notes\/6\/">Chapter 3<\/a>/);
  assert.match(page, /<h2><span class="pn">3<\/span> Chapter 3<\/h2>/);
  assert.match(page, /href="\/cs341\/1249-notes\/2\/" rel="prev">← Previous.*href="\/cs341\/1249-notes\/3\/" rel="next">Next →/);
  assert.match(page, /download="CS341-1249-notes-6\.pdf">Download this PDF/);
  assert.match(page, /<link rel="canonical" href="https:\/\/uwloo\.ca\/cs341\/1249-notes\/6\/">/);
  assert.match(page, /<title>Chapter 3, CS 341 course notes, CS 341 \| uwloo<\/title>/);
  assert.ok(!page.includes('Page notes'), 'page notes belong to their own PDF');
  const p2 = resourcePage({ e, p: e.parts[1], known, repo: 'r', builtAt: new Date(), version: 'v' });
  assert.match(p2, /Page notes <span class="t">for Chapter 2<\/span>/);
  const p10 = resourcePage({ e, p: e.parts[4], known, repo: 'r', builtAt: new Date(), version: 'v' });
  assert.match(p10, /Original on example\.com/);
  assert.equal(citation(e, p3), 'Prof. X. “CS 341 course notes: Chapter 3.” University of Waterloo, CS 341, Fall 2024. https://uwloo.ca/cs341/1249-notes/6/');
  assert.equal(partPath(e, e.parts[0]), '/cs341/1249-notes/');
  // A PDF not uploaded yet drops out; the rest stay.
  const some = available(e, new Set(['222222222222.pdf']));
  assert.deepEqual(some.parts.map((p) => p.title), ['Chapter 2', 'Course website']);
  assert.equal(partPath(some, some.parts[0]), '/cs341/1249-notes/');
  assert.equal(available(resource(), new Set()), null);
});

test('resources: PDF.js files the viewer loads are all there', async () => {
  const { existsSync } = await import('node:fs');
  const src = readFileSync(new URL('./lib/resources.mjs', import.meta.url), 'utf8');
  const dir = new URL(`../site${/const PDFJS = '([^']+)'/.exec(src)[1].replace(/pdf\.min\.js$/, '')}`, import.meta.url);
  for (const f of ['pdf.min.js', 'pdf.worker.min.js', 'wasm/jbig2.wasm', 'wasm/openjpeg.wasm', 'standard_fonts/FoxitDingbats.pfb', 'cmaps/UniJIS-UTF16-H.bcmap', 'LICENSE']) {
    assert.ok(existsSync(new URL(f, dir)), f);
  }
  const viewer = readFileSync(new URL('../site/viewer.js', import.meta.url), 'utf8');
  for (const opt of ['wasmUrl', 'standardFontDataUrl', 'cMapUrl', 'iccUrl']) assert.ok(viewer.includes(opt), opt);
});

test('network: the build’s time budget, a host that is down, and spreading the weekly refresh', async () => {
  const http = await import('node:http');
  const { getJson, SkipError, HttpError, setNetBudget, resetHosts, hostsDown, refreshDue } = await import('./lib/http.mjs');
  let hits = 0;
  let status = 500;
  const server = http.createServer((req, res) => {
    hits++;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(status === 200 ? '{"ok":true}' : '{}');
  });
  await new Promise((r) => server.listen(0, r));
  const url = (p) => `http://localhost:${server.address().port}${p}`;
  const quiet = console.warn;
  console.warn = () => {};
  try {
    // Out of network time: nothing is asked, and the caller gets a SkipError to fall back on its cached copy.
    setNetBudget(0);
    hits = 0;
    await assert.rejects(getJson(url('/a')), (e) => e instanceof SkipError && /out of network time/.test(e.message));
    assert.equal(hits, 0, 'no request made once the time is up');
    setNetBudget(Infinity);

    // A host that fails 10 times in a row is given up on: the 11th request isn't made.
    resetHosts();
    hits = 0;
    for (let i = 0; i < 10; i++) await assert.rejects(getJson(url(`/f${i}`), { retries: 0 }), (e) => e instanceof HttpError && e.status === 500);
    assert.equal(hits, 10);
    assert.deepEqual(hostsDown(), [`localhost:${server.address().port}`]);
    await assert.rejects(getJson(url('/f10'), { retries: 0 }), (e) => e instanceof SkipError && /is down/.test(e.message));
    assert.equal(hits, 10, 'a host that is down is not asked again');

    // Any answer shows the host is up again: nine failures, a success, nine more, and it's still asked.
    resetHosts();
    for (let i = 0; i < 9; i++) await assert.rejects(getJson(url('/g'), { retries: 0 }));
    status = 200;
    assert.deepEqual(await getJson(url('/ok'), { retries: 0 }), { ok: true });
    status = 500;
    for (let i = 0; i < 9; i++) await assert.rejects(getJson(url('/h'), { retries: 0 }));
    assert.deepEqual(hostsDown(), [], 'a success resets the count');

    // A 429 asks to slow down; it isn't a host being down.
    resetHosts();
    status = 429;
    for (let i = 0; i < 12; i++) await assert.rejects(getJson(url('/s'), { retries: 0 }), (e) => e instanceof HttpError && e.status === 429);
    assert.deepEqual(hostsDown(), []);
  } finally {
    console.warn = quiet;
    setNetBudget(Infinity);
    resetHosts();
    server.close();
  }

  // The weekly refresh, spread: each course comes due on its own day, once a week, about a seventh a day.
  const DAY = 86_400_000;
  const t0 = Date.UTC(2026, 11, 1, 9, 17);
  const at = new Map(Array.from({ length: 700 }, (_, i) => [`pid${i}`, new Date(t0).toISOString()]));
  const perDay = [];
  const times = new Map();
  for (let d = 1; d <= 14; d++) {
    const now = t0 + d * DAY;
    let n = 0;
    for (const [k, f] of at) {
      if (!refreshDue(k, f, 7, now)) continue;
      at.set(k, new Date(now).toISOString());
      times.set(k, (times.get(k) ?? 0) + 1);
      n++;
    }
    perDay.push(n);
  }
  assert.ok([...times.values()].every((n) => n === 2), 'every course refreshed exactly once in each week');
  assert.ok(perDay.every((n) => n >= 60 && n <= 140), `about a seventh a day, not all at once: ${perDay}`);
  assert.equal(refreshDue('x', null, 7, t0), true, 'no date: due');
  assert.equal(refreshDue('x', new Date(t0 - 8 * DAY).toISOString(), 7, t0), true, 'past a week: due');
  assert.equal(refreshDue('x', new Date(t0 - 0.5 * DAY).toISOString(), 7, t0), false, 'fetched today: not due');
  assert.equal(refreshDue('x', new Date(t0 - 3000 * DAY).toISOString(), 100000, t0), false, 'a local build (KUALI_MAX_AGE_DAYS=100000) goes by age alone');
});

test('open data: sections daily while a term enrolls, weekly after, and a read cut short keeps the old copy', async () => {
  const http = await import('node:http');
  const { spawn } = await import('node:child_process');
  const { mkdtemp, mkdir: md, writeFile: wf, readFile: rf, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { enrolling } = await import('./lib/opendata.mjs');
  const now = new Date('2026-12-05T09:17:00Z');
  assert.equal(enrolling('1271', now), true, 'Winter 2027 has not started');
  assert.equal(enrolling('1269', now), false, 'Fall 2026 has settled');
  assert.equal(enrolling('1269', new Date('2026-09-20T12:00:00Z')), true, 'three weeks into Fall');
  assert.equal(enrolling('1269', new Date('2026-10-07T12:00:00Z')), false);

  const asked = [];
  let odd = {};
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const m = /ClassSchedules\/(\d+)\/([A-Z]+)\/(\d+)/.exec(req.url);
    const how = m && odd[m[3]]?.shift();
    if (how) {
      res.writeHead(how === 'none' ? 404 : 400);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(m ? [{ classNumber: Number(m[3]), courseComponent: 'LEC', classSection: 1, maxEnrollmentCapacity: 90, enrolledStudents: 88, scheduleData: [] }] : []));
  });
  await new Promise((r) => server.listen(0, r));
  const dir = await mkdtemp(`${tmpdir()}/sections-`);
  const lib = new URL('./lib/', import.meta.url).href;
  // A child process, so Open Data's address and key are read from these settings.
  const run = (code) =>
    new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, env: { ...process.env, OPENDATA_BASE: `http://localhost:${server.address().port}/v3`, OPENDATA_REST_MS: '5', UW_API_KEY: 'test', NET_BUDGET_MIN: '' } });
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (err += d));
      p.on('close', (c) => (c ? reject(new Error(err)) : resolve(JSON.parse(out.trim().split('\n').at(-1)))));
    });
  const rows = (term) => Array.from({ length: 30 }, (_, i) => ({ id: String(i), subject: 'CS', number: String(100 + i) }));
  const offerings = (term) => JSON.stringify({ rows: { [term]: rows(term) } });
  const known = JSON.stringify(Array.from({ length: 30 }, (_, i) => `CS${100 + i}`));
  const call = (term, extra = '') => `
    import { loadSections } from '${lib}opendata.mjs';
    import { setNetBudget } from '${lib}http.mjs';
    ${extra}
    console.log = () => {}; console.warn = () => {};
    const data = await loadSections('${term}', ${offerings(term)}, new Set(${known}), new Date('${now.toISOString()}'));
    process.stdout.write(JSON.stringify(Object.keys(data)) + '\\n');`;
  try {
    await md(`${dir}/.cache/opendata`, { recursive: true });
    const old = (term, days) => wf(`${dir}/.cache/opendata/sections3-${term}.json`, JSON.stringify({ fetchedAt: new Date(now - days * 86_400_000).toISOString(), data: Object.fromEntries(rows(term).map((r) => [`CS${r.number}`, [{ old: true }]])) }));

    // A settled term read three days ago is still good; an enrolling one read a day ago is read again.
    await old('1269', 3);
    await old('1271', 1);
    asked.length = 0;
    await run(call('1269'));
    assert.equal(asked.length, 0, 'Fall 2026 (settled): weekly, so no requests');
    const keys = await run(call('1271'));
    assert.equal(asked.length, 30, 'Winter 2027 (enrolling): read again');
    assert.deepEqual(keys, rows('1271').map((r) => `CS${r.number}`), 'in row order, the same every build');

    // Out of network time partway: the courses not reached keep their previous sections, and it's marked to be read in full next build.
    await old('1271', 1);
    await run(call('1271', 'setNetBudget(0);'));
    const kept = JSON.parse(await rf(`${dir}/.cache/opendata/sections3-1271.json`, 'utf8'));
    assert.equal(kept.partial, true);
    assert.equal(Object.keys(kept.data).length, 30, 'every course still has sections');
    assert.ok(Object.values(kept.data).every((v) => v[0].old), 'the previous ones, since none was reached');
    asked.length = 0;
    await run(call('1271'));
    assert.equal(asked.length, 30, 'a partial copy is read in full next build');
    assert.equal(JSON.parse(await rf(`${dir}/.cache/opendata/sections3-1271.json`, 'utf8')).partial, undefined);

    // Open Data turns some courses away for a moment: they're asked for again. CS 105 answers the second time, CS 106
    // says "no classes" once though the listing has some, CS 107 never answers, and CS 108 has none and isn't listed.
    await old('1271', 1);
    odd = { 105: ['fail'], 106: ['none'], 107: Array(9).fill('fail'), 108: Array(9).fill('none') };
    const listed = `{ listed: new Set(['CS105', 'CS106', 'CS107', 'CS109']) }`;
    asked.length = 0;
    const got = await run(call('1271').replace("Z'));", `Z'), ${listed});`));
    const saved = JSON.parse(await rf(`${dir}/.cache/opendata/sections3-1271.json`, 'utf8'));
    assert.deepEqual([got.length, got.includes('CS105'), got.includes('CS106'), got.includes('CS107'), got.includes('CS108')], [29, true, true, true, false]);
    assert.ok(saved.data.CS107[0].old && !saved.data.CS105[0].old, 'one that never answers keeps its last copy');
    assert.deepEqual(saved.missing, ['CS107']);
    assert.equal(asked.filter((x) => x.endsWith('/108')).length, 1, 'no classes, and none listed: that’s an answer');
    // The next build has a fresh copy, and asks only for the one it lacks.
    await wf(`${dir}/.cache/opendata/sections3-1271.json`, JSON.stringify({ ...saved, fetchedAt: now.toISOString() }));
    odd = {};
    asked.length = 0;
    await run(call('1271'));
    assert.deepEqual(asked.map((x) => x.split('/').at(-1)), ['107']);
    const whole = JSON.parse(await rf(`${dir}/.cache/opendata/sections3-1271.json`, 'utf8'));
    assert.deepEqual([whole.missing, whole.data.CS107[0].old, Object.keys(whole.data).join()], [undefined, undefined, Object.keys(saved.data).join()]);
    // So does one whose copy is from before this was kept track of: the listing knows what it lacks.
    const { CS109: _gone, ...short } = whole.data;
    await wf(`${dir}/.cache/opendata/sections3-1271.json`, JSON.stringify({ fetchedAt: now.toISOString(), data: short }));
    asked.length = 0;
    const back = await run(call('1271').replace("Z'));", `Z'), ${listed});`));
    assert.deepEqual([asked.map((x) => x.split('/').at(-1)), back], [['109'], Object.keys(whole.data)]);
  } finally {
    server.close();
    await rmr(dir, { recursive: true, force: true });
  }
});

test('resources: files come from the release and must match their id', async () => {
  const http = await import('node:http');
  const { createHash } = await import('node:crypto');
  const { mkdtemp, readdir: rd } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { syncFiles, publishFiles } = await import('./lib/resources.mjs');
  const good = Buffer.from('%PDF-1.4 good');
  const goodName = `${createHash('sha256').update(good).digest('hex').slice(0, 12)}.pdf`;
  const server = http.createServer((req, res) => {
    const base = `http://localhost:${server.address().port}`;
    if (req.url.startsWith('/repos/me/repo/releases?')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify([
        { tag_name: 'files', assets: [{ name: goodName, url: `${base}/a/1` }, { name: 'aaaaaaaaaaaa.pdf', url: `${base}/a/2` }] },
        { tag_name: 'v1', assets: [{ name: 'bbbbbbbbbbbb.pdf', url: `${base}/a/3` }] },
      ]));
    }
    res.writeHead(200);
    res.end(req.url === '/a/1' ? good : 'not the same file');
  });
  await new Promise((r) => server.listen(0, r));
  const cacheDir = await mkdtemp(`${tmpdir()}/files-`);
  const warnings = [];
  try {
    const entries = ['', 'aaaaaaaaaaaa.pdf', 'bbbbbbbbbbbb.pdf', 'cccccccccccc.pdf'].map((f, i) => ({ id: String(i), parts: [{ n: 1, file: f || goodName }] }));
    const have = await syncFiles([...entries, { id: 'link', parts: [{ n: 1, url: 'https://x' }] }], { repo: 'me/repo', cacheDir, api: `http://localhost:${server.address().port}`, log: { warn: (m) => warnings.push(m) } });
    assert.deepEqual([...have], [goodName]);
    assert.match(warnings.join('\n'), /aaaaaaaaaaaa\.pdf: contents don’t match/);
    assert.match(warnings.join('\n'), /hidden: aaaaaaaaaaaa\.pdf, bbbbbbbbbbbb\.pdf, cccccccccccc\.pdf/);
    const out = `${cacheDir}/out`;
    assert.equal(await publishFiles(have, { cacheDir, out }), good.length);
    assert.deepEqual(await rd(out), [goodName]);
    // Cached files aren't fetched again.
    server.close();
    assert.deepEqual([...(await syncFiles(entries.slice(0, 1), { repo: 'me/repo', cacheDir, api: 'http://localhost:1' }))], [goodName]);
  } finally {
    server.close();
  }
});

test('router: resource pages in any case', () => {
  assert.equal(to('/CS341/1249-Notes'), '/cs341/1249-notes/');
  assert.equal(to('/cs-341/cheatsheet'), '/cs341/cheatsheet/');
  assert.equal(to('/CS341/1249-NOTES/6'), '/cs341/1249-notes/6/');
  assert.equal(resolve('/cs341/1249-notes/6/', meta).type, 'notfound');
  assert.equal(resolve('/cs341/1249-notes/', meta).type, 'notfound');
  assert.equal(to('/cs/135'), '/cs135/');
});

test('resources: data files are well-formed', async () => {
  const { loadResources } = await import('./lib/resources.mjs');
  const { errors } = await loadResources(new URL('../data/resources', import.meta.url).pathname);
  assert.deepEqual(errors, []);
});

// ---------- link finder ----------

test('links: robots.txt', async () => {
  const { parseRobots, robotsAllows, robotsDelay } = await import('./lib/links.mjs');
  const g = parseRobots('User-agent: *\nDisallow: /private/\nAllow: /private/ok.html\nDisallow: /*.pdf$\nCrawl-delay: 2\n\nUser-agent: uwloo-links\nUser-agent: other\nDisallow: /no-uwloo/\n');
  assert.equal(robotsAllows(g, '/private/x', 'Googlebot'), false);
  assert.equal(robotsAllows(g, '/private/ok.html', 'Googlebot'), true);
  assert.equal(robotsAllows(g, '/a/b.pdf', 'Googlebot'), false);
  assert.equal(robotsAllows(g, '/a/b.pdfx', 'Googlebot'), true);
  assert.equal(robotsDelay(g, 'Googlebot'), 2);
  // A group naming uwloo-links replaces the * group for it.
  assert.equal(robotsAllows(g, '/no-uwloo/a'), false);
  assert.equal(robotsAllows(g, '/private/x'), true);
  assert.equal(robotsAllows(parseRobots(''), '/anything'), true);
  assert.equal(robotsAllows(parseRobots('User-agent: *\nDisallow:\n'), '/x'), true);
});

test('links: course codes in addresses and text', async () => {
  const { urlCodes, textCodes, courseHome, skipReason, looksLikeAnswers, classify, termIn, cleanTitle } = await import('./lib/links.mjs');
  const known = new Set(['CS245', 'STAT330', 'CS480', 'CS341', 'CO350', 'CS240', 'ECE428', 'CS136L', 'CS136', 'CS349']);
  assert.deepEqual(urlCodes('https://student.cs.uwaterloo.ca/~cs245/assign5.html', known), ['CS245']);
  assert.deepEqual(urlCodes('https://www.richardwu.ca/notes/stat330-notes.pdf', known), ['STAT330']);
  assert.deepEqual(urlCodes('https://cs.uwaterloo.ca/~zsheikhb/CS480-winter2020.html', known), ['CS480']);
  assert.deepEqual(urlCodes('https://example.com/cs/341/', known), ['CS341']);
  assert.deepEqual(urlCodes('https://example.com/cs136l/lab1', known), ['CS136L']);
  assert.deepEqual(urlCodes('https://example.com/page123', known), []);
  assert.deepEqual(textCodes('CS 341 and C&O 350, but not cs 240', known), ['CS341', 'CO350']);
  assert.deepEqual(courseHome('http://www.student.cs.uwaterloo.ca/~cs245/w17/assign5.html', known), { url: 'https://student.cs.uwaterloo.ca/~cs245/', code: 'CS245' });
  assert.equal(courseHome('https://cs.uwaterloo.ca/~zsheikhb/x.html', known), null);
  assert.match(skipReason('https://web.stanford.edu/class/cs107/'), /skipped/);
  assert.match(skipReason('https://www.coursehero.com/x'), /skipped/);
  assert.match(skipReason('https://uwflow.com/course/cs341'), /skipped/);
  assert.match(skipReason('https://uwloo.ca/cs341/'), /uwloo/);
  assert.equal(skipReason('https://www.youtube.com/playlist?list=x'), null);
  assert.equal(skipReason('https://sites.google.com/site/emmfis/teaching/amath-475'), null, 'Google Sites pages are web pages');
  assert.match(skipReason('https://drive.google.com/file/d/x/view'), /skipped/);
  assert.match(skipReason('https://www.google.com/url?q=https://www.dropbox.com/s/x/Block1.pdf'), /skipped/);
  const { canonical, homepageIn, teachingLinks } = await import('./lib/links.mjs');
  assert.equal(canonical('https://sites.google.com/site/emmfis/teaching/amath-475?authuser=0'), 'https://sites.google.com/site/emmfis/teaching/amath-475');
  // A professor's Google Site: profile → homepage → teaching page → one page per course.
  const g = 'https://sites.google.com/site/emmfis';
  assert.equal(homepageIn({ links: [{ href: 'https://uwaterloo.ca/applied-mathematics/profiles/x', text: 'Profile' }, { href: `${g}/homepage`, text: 'Personal website' }] }, 'https://uwaterloo.ca/applied-mathematics/profiles/x'), `${g}/homepage`);
  assert.deepEqual(teachingLinks({ links: [{ href: `${g}/research`, text: 'Research' }, { href: `${g}/teaching`, text: 'Teaching' }] }, `${g}/homepage`), [`${g}/teaching`]);
  assert.deepEqual(urlCodes(`${g}/teaching/amath-475`, new Set(['AMATH475'])), ['AMATH475']);
  assert.equal(skipReason('https://github.com/a/b'), null);
  assert.ok(looksLikeAnswers('https://x.ca/cs240/a2-solutions.pdf'));
  assert.ok(looksLikeAnswers('CS 341 Assignment 3'));
  assert.ok(!looksLikeAnswers('https://x.ca/notes/cs341.pdf', 'CS 341 course notes'));
  assert.equal(termIn('https://ece.uwaterloo.ca/~cath/ece428w12/'), '1121');
  assert.equal(termIn('CS 341 Fall 2019'), '1199');
  assert.equal(termIn('https://cs.uwaterloo.ca/~z/CS480-winter2020.html'), '1201');
  assert.equal(termIn('https://student.cs.uwaterloo.ca/~cs349/s20/'), '1205');
  assert.equal(termIn('https://x.ca/cs341/1249/'), '1249');
  assert.equal(termIn('https://x.ca/cs341/'), null);
  assert.equal(classify({ url: 'https://x.ca/stat330-notes.pdf' }).kind, 'notes');
  assert.equal(classify({ url: 'https://www.youtube.com/playlist?list=x', title: 'CS 341 lectures' }).kind, 'videos');
  assert.equal(classify({ url: 'https://student.cs.uwaterloo.ca/~cs341/', home: true }).kind, 'site');
  assert.equal(classify({ url: 'https://x.ca/cs341/midterm-w19.pdf' }).kind, 'midterm');
  assert.equal(cleanTitle('CS 341: Algorithms | Cheriton School of Computer Science', 'https://x'), 'CS 341: Algorithms');
  assert.equal(cleanTitle('CS 341 – Algorithms', 'https://x'), 'CS 341 – Algorithms');
  assert.equal(cleanTitle('', 'https://x.ca/notes/cs341.pdf'), 'x.ca/notes/cs341.pdf');
  assert.equal(cleanTitle('GitHub - shinew/cs341: CS 341 notes', 'https://github.com/shinew/cs341'), 'CS 341 notes');
  assert.equal(cleanTitle('notes-uwaterloo/co487/classnotes.pdf at master · mtahmed/notes-uwaterloo · GitHub', 'https://github.com/x'), 'notes-uwaterloo/co487/classnotes.pdf');
  const { codeHostReason, isForumDump } = await import('./lib/links.mjs');
  assert.equal(codeHostReason('https://github.com/shinew/cs341', 'CS 341 notes'), null);
  assert.equal(codeHostReason('https://github.com/billxinli/cs350', 'CS350 Fall of 2010'), 'code, not notes');
  assert.equal(codeHostReason('https://github.com/topics/cs452'), 'not a repository');
  assert.equal(codeHostReason('https://github.com/Dakkers/UW-Course-Notes/blob/master/MATH%20136/Course%20Notes.pdf'), null);
  assert.equal(codeHostReason('https://example.com/cs350'), null);
  assert.ok(isForumDump('https://github.com/foxfriends/cs348-piazza'));
});

test('links: webrings, directories, profiles, link lists', async () => {
  const { webringMembers, directoryProfiles, homepageIn, readHtml, readMarkdown, teachingLinks } = await import('./lib/links.mjs');
  // The three webrings' formats: JSON in index.html, a JS array, a JS array with bare keys.
  assert.deepEqual(webringMembers('const webringData = {"sites": [{"name": "Justin Gu","year": 2026,"website": "https://justin.run"}]}'), [{ name: 'Justin Gu', url: 'https://justin.run' }]);
  assert.deepEqual(webringMembers('const allSites = [\n {\n "name": "A B",\n "year": 2025,\n "website": "https://ab.me/"\n }\n];'), [{ name: 'A B', url: 'https://ab.me/' }]);
  assert.deepEqual(webringMembers('var ece_students = [ { name: "S K", website: "https://sk.github.io/", year: "2024" } ]'), [{ name: 'S K', url: 'https://sk.github.io/' }]);
  const dir = `<ul><li><a href="/pure-mathematics/contacts/ann-a">Ann A</a> <p>Associate Professor</p></li>
    <li><a href="/pure-mathematics/contacts/bob-b">Bob B</a> <p>Graduate Student</p></li>
    <li><a href="/pure-mathematics/contacts?group=faculty">Faculty</a></li><li><a href="/pure-mathematics/news">News</a></li></ul>`;
  assert.deepEqual(directoryProfiles(dir, 'https://uwaterloo.ca/pure-mathematics/contacts'), ['https://uwaterloo.ca/pure-mathematics/contacts/ann-a']);
  const prof = readHtml('<body><a href="/pure-mathematics/">Home</a><a href="https://uwaterloo.ca/about">About</a><h2>Links</h2><p>Link to personal webpage: <a href="https://melczer.ca">https://melczer.ca</a></p><a href="https://scholar.google.com/x">Scholar</a></body>', 'https://uwaterloo.ca/pure-mathematics/contacts/x');
  assert.equal(homepageIn(prof, 'https://uwaterloo.ca/pure-mathematics/contacts/x'), 'https://melczer.ca/');
  const tilde = readHtml('<a href="https://cs.uwaterloo.ca/~mli/">Ming Li</a>', 'https://cs.uwaterloo.ca/about/people/mli');
  assert.equal(homepageIn(tilde, 'https://cs.uwaterloo.ca/about/people/mli'), 'https://cs.uwaterloo.ca/~mli/');
  const home = readHtml('<a href="teaching.html">Teaching</a><a href="pubs.html">Papers</a><a href="https://other.ca/courses">x</a>', 'https://melczer.ca/');
  assert.deepEqual(teachingLinks(home, 'https://melczer.ca/'), ['https://melczer.ca/teaching.html']);
  const md = readMarkdown('# Links\n- https://general.ca/\n### CS 341 - Algorithms\n- https://student.cs.uwaterloo.ca/~cs341/\n- [Visualizer](https://vis.ca/bfs)\n### Co-op\n- https://coop.ca/', 'https://raw.githubusercontent.com/a/b/master/README.md', new Set(['CS341']));
  assert.deepEqual(md.map((l) => [l.href, l.codes]), [
    ['https://general.ca/', []], ['https://student.cs.uwaterloo.ca/~cs341/', ['CS341']], ['https://vis.ca/bfs', ['CS341']], ['https://coop.ca/', []],
  ]);
});

test('links: the finder end to end, against a local site', async () => {
  const http = await import('node:http');
  const { Fetcher, findLinks } = await import('./find-links.mjs');
  let port;
  const html = (title, body = '') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
  const routes = {
    '/robots.txt': [200, 'text/plain', 'User-agent: *\nDisallow: /secret/\n'],
    '/ring.js': [200, 'text/plain', () => `const allSites = [{"name": "Ana Lee", "year": 2025, "website": "http://localhost:${port}/ana/"}];`],
    '/ana/': [200, 'text/html', html('Ana Lee', '<a href="notes/">My notes</a> <a href="cs341-notes.pdf">CS 341 notes (PDF)</a>')],
    '/ana/notes/': [200, 'text/html', html('Notes', '<a href="cs240.html">CS 240 notes</a> <a href="cs240-a2-solutions.html">CS 240 A2 solutions</a>')],
    '/ana/notes/cs240.html': [200, 'text/html', html('CS 240 notes | Ana', '<h1>CS 240</h1>')],
    '/ana/notes/cs240-a2-solutions.html': [200, 'text/html', html('CS 240 A2 solutions')],
    '/ana/cs341-notes.pdf': [200, 'application/pdf', '%PDF-1.4'],
    '/dir/': [200, 'text/html', html('People', '<a href="/dir/prof-x">Prof X</a> <span>Associate Professor</span> <a href="/dir/grad">Grad Y</a> <span>Graduate Student</span>')],
    '/dir/prof-x': [200, 'text/html', () => html('Prof X | People', `<h1>Prof X</h1><p>Link to personal webpage: <a href="http://127.0.0.1:${port}/~px/">site</a></p>`)],
    '/~px/': [200, 'text/html', html('Prof X', '<a href="teaching.html">Teaching</a>')],
    '/~px/teaching.html': [200, 'text/html', html('Teaching', '<a href="cs341f24/">CS 341, Fall 2024</a>')],
    '/~px/cs341f24/': [200, 'text/html', html('CS 341: Algorithms, Fall 2024')],
    '/~cs341/': [200, 'text/html', html('CS 341: Algorithms', '<h1>CS 341</h1>')],
    '/secret/cs240.html': [200, 'text/html', html('CS 240')],
    '/hub/': [200, 'text/html', html('Study notes', '<a href="math135.html">MATH 135</a> <a href="https://www.coursehero.com/cs240">CS 240</a>')],
    '/hub/math135.html': [200, 'text/html', html('MATH 135 notes')],
    '/list.md': [200, 'text/plain', () => `### CS 341 - Algorithms\n- http://localhost:${port}/vis/\n`],
    '/vis/': [200, 'text/html', html('Graph search visualizer')],
    '/wayback': [200, 'application/json', null],
  };
  const hits = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    hits.push(u.pathname);
    if (u.pathname === '/gh/search/repositories') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ items: u.searchParams.get('page') === '1' ? [
        { full_name: 'ana/cs341-notes', name: 'cs341-notes', html_url: 'https://github.com/ana/cs341-notes', description: 'My UWaterloo CS 341 notes', owner: { login: 'ana' } },
        { full_name: 'bob/cs341-a3', name: 'cs341-a3', html_url: 'https://github.com/bob/cs341-a3', description: 'UWaterloo CS 341 assignment 3', owner: { login: 'bob' } },
        { full_name: 'cal/cs341', name: 'cs341', html_url: 'https://github.com/cal/cs341', description: 'Algorithms notes (Stanford)', owner: { login: 'cal' } },
      ] : [] }));
    }
    if (u.pathname === '/wayback') {
      const gone = u.searchParams.get('url').endsWith('/gone/cs341-old.html');
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ archived_snapshots: gone ? { closest: { available: true, status: '200', url: 'http://web.archive.org/web/20160301000000/x', timestamp: '20160301000000' } } : {} }));
    }
    const r = routes[u.pathname];
    if (!r) {
      res.writeHead(404, { 'content-type': 'text/html' });
      return res.end('not found');
    }
    res.writeHead(r[0], { 'content-type': r[1] });
    res.end(typeof r[2] === 'function' ? r[2]() : r[2]);
  });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
  const base = `http://localhost:${port}`;
  try {
    const known = new Set(['CS240', 'CS341', 'MATH135']);
    const fetcher = new Fetcher({ delay: 0, log: { warn() {} } });
    const { links, dropped } = await findLinks({
      known,
      fetcher,
      log: { warn() {} },
      wayback: `${base}/wayback`,
      github: { token: '', api: `${base}/gh` },
      sources: {
        github_search: ['uwaterloo notes'],
        lists: [{ name: 'A list', url: `${base}/list.md` }],
        webrings: [{ name: 'CS webring', list: `${base}/ring.js` }],
        directories: [{ name: 'Dept', url: `${base}/dir/` }],
        course_sites: [{ subjects: ['CS'], url: `${base}/~{code}/` }],
      },
      seeds: {
        reddit: {
          seeds: [
            { url: `${base}/gone/cs341-old.html`, kind: 'link', codes: ['CS341'], n: 2, first: 1456790400, thread: { post: 'abc' } },
            { url: `${base}/secret/cs240.html`, kind: 'link', codes: ['CS240'], n: 1, first: 1456790400, thread: { post: 'def' } },
            { url: `${base}/hub/`, kind: 'hub', codes: ['MATH135'], n: 3, first: 1456790400, thread: { post: 'ghi' } },
          ],
        },
      },
    });
    const by = Object.fromEntries(links.map((l) => [l.url.replace(base, '').replace(`http://127.0.0.1:${port}`, '@'), l]));
    assert.deepEqual(Object.keys(by).sort(), ['/~cs341/', '/ana/cs341-notes.pdf', '/ana/notes/cs240.html', '/gone/cs341-old.html', '/hub/math135.html', '/vis/', '@/~px/cs341f24/', 'https://github.com/ana/cs341-notes'].sort());
    assert.equal(by['https://github.com/ana/cs341-notes'].kind, 'notes');
    assert.equal(by['https://github.com/ana/cs341-notes'].via[0].name, 'ana');
    assert.equal(by['/~cs341/'].kind, 'site');
    assert.deepEqual(by['/ana/notes/cs240.html'].via[0], { type: 'webring', ring: 'CS webring', name: 'Ana Lee', url: `${base}/ana/` });
    assert.equal(by['/ana/notes/cs240.html'].title, 'CS 240 notes');
    assert.equal(by['/ana/cs341-notes.pdf'].kind, 'notes');
    assert.equal(by['@/~px/cs341f24/'].term, '1249');
    assert.equal(by['@/~px/cs341f24/'].via[0].type, 'faculty');
    assert.equal(by['@/~px/cs341f24/'].via[0].name, 'Prof X');
    assert.equal(by['/gone/cs341-old.html'].status, 'archived');
    assert.equal(by['/gone/cs341-old.html'].archived, 'https://web.archive.org/web/20160301000000/x');
    assert.equal(by['/hub/math135.html'].via[0].type, 'reddit');
    assert.equal(by['/vis/'].via[0].type, 'list');
    assert.ok(dropped['assignments or solutions'] >= 1);
    assert.ok(dropped['robots.txt'] >= 1);
    assert.ok(!hits.includes('/secret/cs240.html'), 'robots.txt was respected');
    assert.ok(!hits.includes('/dir/grad'), 'only teaching staff profiles are opened');
    // A second run reuses the cached pages, and keeps what it can't recheck.
    const before = hits.length;
    const again = await findLinks({ known, fetcher, log: { warn() {} }, wayback: `${base}/wayback`, previous: { links }, removed: [`${base}/vis/`], sources: { lists: [{ name: 'A list', url: `${base}/list.md` }] } });
    assert.ok(hits.length - before <= 2, `cached (${hits.length - before} new requests)`);
    assert.ok(!again.links.some((l) => l.url === `${base}/vis/`), 'removed on request');
    assert.ok(again.links.some((l) => l.url.endsWith('/ana/notes/cs240.html')), 'unchecked finds stay');
  } finally {
    server.close();
  }
});

test('links: found links render on course pages', async () => {
  const { resourcesSection } = await import('./lib/resources.mjs');
  const found = [
    { url: 'https://example.com/cs341/', codes: ['CS341'], kind: 'notes', title: 'CS 341 <notes>', term: '1201', via: [{ type: 'webring', ring: 'CS webring', name: 'Ana Lee', url: 'https://example.com/' }], status: 'ok' },
    { url: 'https://student.cs.uwaterloo.ca/~cs341/', codes: ['CS341'], kind: 'site', title: 'CS 341: Algorithms', via: [{ type: 'course' }], status: 'ok' },
    { url: 'http://old.ca/cs341.html', codes: ['CS341'], kind: 'other', title: 'old.ca/cs341.html', via: [{ type: 'reddit', post: 'abc', t: 1456790400 }], status: 'archived', archived: 'https://web.archive.org/web/2016/x', archived_on: '2016-03-01' },
  ];
  const sec = resourcesSection('CS341', [], { known: new Set(['CS341']), repo: 'me/repo', found });
  assert.doesNotMatch(sec, /Around the web|>Remove</, 'a list alone needs no second heading; one line at the end of the page takes requests');
  assert.match(sec, /Links are from uwloo’s <a href="\/about\/links\/">link finder<\/a>\./);
  assert.ok(sec.indexOf('CS 341: Algorithms') < sec.indexOf('CS 341 &lt;notes&gt;'), 'the course website first');
  assert.match(sec, /from <a href="https:\/\/example\.com\/">Ana Lee’s site<\/a>, CS webring/);
  assert.match(sec, /posted on <a href="https:\/\/www\.reddit\.com\/r\/uwaterloo\/comments\/abc\/">r\/uwaterloo<\/a> Mar 2016/);
  assert.match(sec, /<a class="found-title" href="https:\/\/web\.archive\.org\/web\/2016\/x">/);
  assert.match(sec, /gone now; <a href="https:\/\/web\.archive\.org\/web\/2016\/x">archived copy<\/a> from Mar 2016/);
  assert.equal(resourcesSection('CS341', [], { known: new Set(), repo: 'r', found: [] }), '');
});

test('links: data files are well-formed', async () => {
  const seeds = JSON.parse(readFileSync(new URL('../data/links/seeds/reddit.json', import.meta.url), 'utf8'));
  assert.ok(seeds.seeds.length > 100);
  for (const s of seeds.seeds.slice(0, 500)) assert.ok(/^https?:\/\//.test(s.url) && ['link', 'hub'].includes(s.kind) && s.codes.length, s.url);
  const sources = JSON.parse(readFileSync(new URL('../data/links/sources.json', import.meta.url), 'utf8'));
  assert.ok(sources.webrings.length && sources.directories.length && sources.course_sites.length);
  let found = null;
  try {
    found = JSON.parse(readFileSync(new URL('../data/links/found.json', import.meta.url), 'utf8'));
  } catch {}
  for (const l of found?.links ?? []) assert.ok(l.url && l.codes.length && l.title && l.via?.length && ['ok', 'archived'].includes(l.status), l.url);
});

// ---------- courses no longer offered ----------

test('history: catalog terms fold into one record per course', async () => {
  const { addTerm } = await import('./lib/history.mjs');
  const h = { done: {}, codes: {} };
  const row = (id, n, title, extra = {}) => ({ courseId: id, subjectCode: 'MSCI', catalogNumber: n, title, description: `${title} description`, requirementsDescription: 'Prereq: MSCI 211.', associatedAcademicCareer: 'UG', associatedAcademicGroupCode: 'ENG', ...extra });
  addTerm(h, '1161', [row('7', '452', 'Decision Making Under Uncertainty')], ['7']);
  addTerm(h, '1149', [row('7', '452', 'Decision Making')], []);
  addTerm(h, '1159', [row('7', '452', 'Decision Making Under Uncertainty')], ['7']);
  addTerm(h, '1151', [{ courseId: 'x', subjectCode: '', catalogNumber: '' }], []);
  const e = h.codes.MSCI452;
  assert.deepEqual([e.first, e.last, e.ran, e.title, e.detail], ['1149', '1161', ['1159', '1161'], 'Decision Making Under Uncertainty', '1161']);
  assert.equal(e.requirements, 'Prereq: MSCI 211.');
  assert.equal(Object.keys(h.codes).length, 1);
  // PD courses have one- or two-digit numbers; other subjects don't.
  addTerm(h, '1201', [row('8', '2', 'Critical Reflection', { subjectCode: 'PD' }), row('9', '1', 'Not a course', { subjectCode: 'COOP' })], ['8']);
  assert.deepEqual(Object.keys(h.codes).sort(), ['MSCI452', 'PD2']);
});

test('course codes: PD 1 to PD 99, and nothing else with short numbers', async () => {
  const { codesIn, linkCodes, isCode } = await import('./lib/requisites.mjs');
  assert.deepEqual(codesIn('Antireq: PD 11 or PD1; CS 135, PD 120'), ['PD11', 'PD1', 'CS135', 'PD120']);
  assert.deepEqual(codesIn('Grade 12 U Physics, STAT 2, XPD 11, PD 11A'), []);
  assert.equal(linkCodes('Take PD 1 first', { has: (c) => c === 'PD1' }), 'Take <a class="cc" href="/pd1/">PD 1</a> first');
  assert.ok(isCode('PD11') && isCode('CS136L') && !isCode('CS1') && !isCode('PD'));
  assert.equal(to('/PD1'), '/pd1/');
  assert.equal(to('/pd-11'), '/pd11/');
  assert.equal(to('/pd/20'), '/pd20/');
  assert.equal(to('/2627/pd/1'), '/2627/pd/#PD1');
  assert.equal(resolve('/cs1', meta).type, 'notfound');
  // An older calendar numbers some with one or two digits in any subject: read as codes after a year, and linked on
  // its pages when that year has them.
  const old = { ...meta, years: ['0708', ...meta.years] };
  assert.deepEqual(['/0708/che35', '/0708/che/35', '/0708/GENE21A', '/0506/coop1'].map((x) => resolve(x, old).to), ['/0708/che/#CHE35', '/0708/che/#CHE35', '/0708/gene/#GENE21A', 'https://ucalendar.uwaterloo.ca/0506/COURSE/course-COOP.html#COOP1']);
  const has = { has: (c) => c === 'CHE35' };
  assert.equal(linkCodes('Prereq: CHE 35, CHE 36; 4A', { ...has, short: true }), 'Prereq: <a class="cc" href="/che35/">CHE 35</a>, CHE 36; 4A');
  assert.equal(linkCodes('Prereq: CHE 35, CHE 36; 4A', has), 'Prereq: CHE 35, CHE 36; 4A');
});

test('router: a subject a hosted year doesn’t have says so, and links the year and the subject today', () => {
  const m = { years: ['0708', '2627'], current: '2627', subjects: ['cs', 'mse'] };
  assert.deepEqual(resolve('/0708/mse/', m), { type: 'notfound', query: 'mse', message: 'The 2007–08 calendar has no MSE courses.', links: [['/0708/', 'Every subject in 2007–08'], ['/2627/mse/', 'MSE today']] });
  assert.deepEqual(resolve('/0708/dance/', m).links, [['/0708/', 'Every subject in 2007–08']], 'one that’s gone today too');
  assert.deepEqual(resolve('/2627/xyz/', m).links, [['/2627/', 'Every subject in 2026–27']]);
  assert.equal(resolve('/0708/mse', m).to ?? resolve('/0708/mse', m).message, 'The 2007–08 calendar has no MSE courses.');
});

test('history: fetched newest first, a few terms per build, until Open Data runs out', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { loadHistory } = await import('./lib/history.mjs');
  const dir = await mkdtemp(`${tmpdir()}/hist-`);
  const asked = [];
  // Open Data has 1199 (Fall 2019) on; nothing older. CS 134 ran every term; 1249's schedule read fails once.
  const fetch = async (t) => {
    asked.push(t);
    const glitch = t === '1249' && asked.filter((x) => x === t).length === 1;
    return Number(t) >= 1199 ? { rows: [{ courseId: '1', subjectCode: 'CS', catalogNumber: '134', title: 'Old CS' }], scheduled: glitch ? [] : ['1'] } : { rows: [], scheduled: [] };
  };
  const log = { log() {} };
  const path = `${dir}/h.json`;
  let h = await loadHistory('1269', { maxNew: 10, fetch, path, log });
  assert.deepEqual(asked, ['1265', '1261', '1259', '1255', '1251', '1249', '1245', '1241', '1239', '1235']);
  assert.equal(h.floor, null);
  assert.deepEqual(h.unscheduled, ['1249'], 'a catalog with no schedule is a failed read, kept to ask again');
  assert.ok(!h.codes.CS134.ran.includes('1249'));
  h = await loadHistory('1269', { maxNew: 10, fetch, path, log });
  assert.equal(asked.filter((x) => x === '1249').length, 2, 'asked again the next build');
  assert.ok(h.codes.CS134.ran.includes('1249'), 'and folded in once its schedule comes back');
  assert.deepEqual(h.unscheduled, []);
  for (let i = 0; i < 4; i++) h = await loadHistory('1269', { maxNew: 10, fetch, path, log });
  assert.equal(h.floor, '1199');
  assert.equal(h.codes.CS134.first, '1199');
  assert.equal(h.codes.CS134.ran.length, 21, 'every term from 1199 to 1265');
  const n = asked.length;
  await loadHistory('1269', { maxNew: 10, fetch, path, log });
  assert.equal(asked.length, n, 'nothing is asked for again once the floor is known');
  assert.ok(asked.length <= 31, `stopped soon after the records end (${asked.length} terms asked)`);
  // Next term, only the newly finished one is fetched.
  await loadHistory('1271', { maxNew: 10, fetch, path, log });
  assert.deepEqual(asked.slice(n), ['1269']);
  // Open Data trouble stops the run without marking anything.
  const flaky = await loadHistory('1275', { maxNew: 10, fetch: async () => null, path, log });
  assert.equal(flaky.done['1271'], undefined);
});

test('retired: a scanned-only course shows its text, version by version, with each year’s scan', async () => {
  const { archiveAppearances, retiredCourses, retiredPage, scanVersions, readSpec } = await import('./lib/retired.mjs');
  assert.deepEqual(readSpec('W 3C,1T 0.5'), { terms: ['Winter'], hours: '3 class, 1 tutorial', weight: '0.5' });
  assert.deepEqual(readSpec('F,S 3c 0.5'), { terms: ['Fall', 'Spring'], hours: '3 class', weight: '0.5' });
  assert.equal(readSpec('Y 1.0 fidlab'), null, 'anything unclear: not decoded');
  const energy = 'An analysis of the economics of conservation, especially the adequacy of the market mechanism as an allocator of resource use over time.';
  const v1 = `${energy} The political economy of the world’s supply of and demand for energy resources and major issues in Canadian energy policy will be considered.`;
  const v2 = `${energy} Issues concerning the economic behaviour of Canada’s fishery, forest, fuel and nonfuel mineral industries will be considered.`;
  const year = (y, start, c) => [y, { year: y, label: `${start}–${String(start + 1).slice(2)}`, start, pdf: `http://example.test/${y}.pdf`, subjects: [{ code: 'ECON', slug: 'econ', courses: [{ id: 'ECON355', page: start - 1600, ...c }] }] }];
  const docs = new Map([
    year('6364', 1963, { title: 'International Economics', paras: ['Balance of payments statistics; the economic basis of trade and investment; foreign exchange rates and commercial policy.'] }),
    year('6465', 1964, { title: 'International Economics', paras: ['Balance of payments statistics; the economic basis of trade and investment; foreign exchange rates and commercial policy.'] }),
    year('7475', 1974, { title: 'Economics of Energy and Natural Resources', spec: 'W 3C 0.5', paras: [v1, 'Prereq: ECON 201'] }),
    year('7576', 1975, { title: 'Economics of Energy and Natural Resources', spec: 'W 3C 0.5', paras: [v1.replace('world’s', 'worid’s').replace('policy', 'po1icy'), 'Prereq: ECON 201'] }),
    year('7677', 1976, { title: 'Mechanics of Deformable Solids', paras: ['A general treatment of stress and strain in structural components, Mohr circle, beams and columns.'] }),
    year('7778', 1977, { title: 'Economics of Energy and Natural Resources', spec: 'W 3C 0.5', paras: [v1, 'Prereq: ECON 201'] }),
    year('7879', 1978, { title: 'Economics of Energy and National Resources', listed: 'COURSES NOT OFFERED 1978-79', paras: [] }),
    year('8485', 1984, { title: 'Economics of Energy and Natural Resources', spec: 'W 3C 0.5', paras: [v2, 'Prereq: ECON 201'] }),
    year('8586', 1985, { title: 'Economics of Energy and Natural', spec: 'W 3C 0.5', paras: [`Resources : ${v2.replace('concerning', 'conceming')}`, 'Prereq: ECON 201'] }),
  ]);
  const arch = archiveAppearances(docs);
  const vs = scanVersions(arch.get('ECON355').years);
  assert.deepEqual(vs.map((v) => v.years.map((y) => y.year)), [['6364', '6465'], ['7475', '7576', '7677', '7778', '7879'], ['8485', '8586']], 'OCR noise, a misread year and a year without text don’t split a version; a rewrite does');
  assert.ok(!vs[1].desc.join(' ').includes('Mohr'), 'the misread year’s text isn’t the one shown');
  assert.deepEqual(vs[2].reqs, ['Prereq: ECON 201']);
  const retired = retiredCourses({ history: { codes: {} }, archive: arch, current: new Set(['ECON201']) });
  const known = { has: (c) => c === 'ECON201', href: (c) => `/${c.toLowerCase()}/`, retired };
  const page = retiredPage({ r: retired.get('ECON355'), known, mentions: new Map(), builtAt: new Date(), version: 'v' });
  assert.match(page, /scanned calendars from 1974–75 to 1985–86 \(before that, 1963–64 to 1964–65 used the number for International Economics\)/);
  assert.match(page, /<p class="facts">0\.5 credit <span aria-hidden="true">·<\/span> (?:Arts <span aria-hidden="true">·<\/span> )?Winter <span aria-hidden="true">·<\/span> Last listed 1985–86<\/p>/);
  assert.match(page, /<p class="desc">An analysis of the economics of conservation.*fishery/);
  assert.match(page, /As printed in the 1984–85 to 1985–86 calendars, read by OCR; <a href="http:\/\/example\.test\/8485\.pdf#page=384">the scanned page<\/a>/);
  assert.match(page, /Prereq: <a class="cc" href="\/econ201\/">ECON 201<\/a>/);
  assert.match(page, /<a href="\/7879\/econ\/#ECON355" title="listed as not offered">1978–79<\/a>/);
  assert.match(page, /<a class="pdf" href="http:\/\/example\.test\/7475\.pdf#page=374"/);
  assert.match(page, /Another title:<\/b> International Economics, probably a different course/);
  const scans = page.slice(page.indexOf('id="scan-h"'));
  const order = ['1984–85 to 1985–86', '1974–75 to 1978–79', 'Not in the 1965–66 to 1973–74 calendars', '1963–64 to 1964–65'].map((t) => scans.indexOf(t));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), `newest first, the gap between the versions it separates: ${order}`);
  assert.ok(!page.includes('outline.uwaterloo.ca') || page.includes('1995–96'), 'outline links only when it may have run past 1994–95');
  // No title read in any year: still a page.
  const bare = archiveAppearances(new Map([year('9394', 1993, { id: 'ECON356', title: '', paras: [] }), year('9495', 1994, { id: 'ECON356', title: '', paras: [] })].map(([y, d]) => [y, { ...d, subjects: [{ ...d.subjects[0], courses: [{ ...d.subjects[0].courses[0], id: 'ECON356' }] }] }])));
  const r2 = retiredCourses({ history: { codes: {} }, archive: bare, current: new Set() });
  assert.match(retiredPage({ r: r2.get('ECON356'), known, mentions: new Map(), builtAt: new Date(), version: 'v' }), /scanned calendars from 1993–94 to 1994–95/);
});

test('retired: pages for courses no calendar has, linked from today’s calendar', async () => {
  const { retiredCourses, mentionsOf, retiredPage, academicYearOf, archiveAppearances } = await import('./lib/retired.mjs');
  assert.equal(academicYearOf('1159'), 2015);
  assert.equal(academicYearOf('1161'), 2015);
  assert.equal(academicYearOf('1165'), 2015);
  const archive = archiveAppearances(new Map([
    ['9394', { year: '9394', label: '1993–94', start: 1993, subjects: [{ code: 'MSCI', slug: 'msci', courses: [{ id: 'MSCI452', title: 'Decision Making' }, { id: 'MSCI999', title: 'OCR noise' }] }] }],
    ['9495', { year: '9495', label: '1994–95', start: 1994, subjects: [{ code: 'MSCI', slug: 'msci', courses: [{ id: 'MSCI452', title: 'Decision Making' }, { id: 'MSCI261', title: 'Engineering Economics' }, { id: 'MSCI300', title: 'Gone' }] }] }],
    ['9293', { year: '9293', label: '1992–93', start: 1992, subjects: [{ code: 'MSCI', slug: 'msci', courses: [{ id: 'MSCI300', title: 'Gone' }] }] }],
  ]));
  const history = { floor: '1135', codes: { MSCI452: { first: '1135', last: '1161', ran: ['1149', '1159'], title: 'Decision Making Under Uncertainty', description: 'Topics in decision analysis. See MSCI 261.', requirements: 'Prereq: MSCI 211.', career: 'UG', group: 'ENG', detail: '1161' } } };
  const current = new Set(['MSCI261', 'MSCI446']);
  const retired = retiredCourses({ history, archive, current });
  assert.deepEqual([...retired.keys()].sort(), ['MSCI300', 'MSCI452'], 'one year in the scans alone (MSCI 999) isn’t enough');
  assert.ok(retired.get('MSCI452').arch, 'Open Data and scanned years together');
  const primary = new Map([['MSCI446', { course: { antireq: [{ type: 'text', text: 'MSCI 452' }], prereq: [], coreq: [], notesHtml: '', description: '' } }]]);
  const mentions = mentionsOf(primary, retired);
  assert.deepEqual([...mentions.get('MSCI452')], [['MSCI446', 'antirequisite']]);
  const known = { has: (c) => current.has(c) || retired.has(c), href: (c) => `/${c.toLowerCase()}/`, retired };
  const page = retiredPage({ r: retired.get('MSCI452'), known, mentions, floor: '1135', builtAt: new Date(), version: 'v' });
  assert.match(page, /uwflow\.com\/course\/msci452/);
  assert.doesNotMatch(retiredPage({ r: retired.get('MSCI452'), known, mentions, unrated: true, builtAt: new Date(), version: 'v' }), /uwflow\.com/, 'UW Flow has nothing for it: no link to a page that isn’t there');
  assert.match(page, /No longer offered\. It was in Waterloo’s course catalog since at least Spring 2013 \(as far back as Open Data goes\) to Winter 2016 and last ran in Fall 2015\./);
  assert.match(page, /ucalendar\.uwaterloo\.ca\/1516\/COURSE\/course-MSCI\.html#MSCI452/);
  assert.match(page, /<a class="cc" href="\/msci446\/">MSCI 446<\/a> <span class="t">lists it as an antirequisite<\/span>/);
  assert.match(page, /<a class="cc" href="\/msci261\/">MSCI 261<\/a>/);
  assert.match(page, /<a href="\/9495\/msci\/#MSCI452">1994–95<\/a>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/uwloo\.ca\/msci452\/">/);
  const old = retiredPage({ r: retired.get('MSCI300'), known, mentions, builtAt: new Date(), version: 'v' });
  assert.match(old, /scanned calendars from 1992–93 to 1994–95/);
  // Today's pages link a retired antirequisite, marked.
  const { linkCodes } = await import('./lib/requisites.mjs');
  assert.equal(linkCodes('Antireq: MSCI 452', known), 'Antireq: <a class="cc gone" href="/msci452/" title="No longer offered">MSCI 452</a>');
});

test('found links: one folder of PDFs is one entry, under its course site when found', async () => {
  const { groupFound, tidyTitle, partTitle, resourcesSection } = await import('./lib/resources.mjs');
  const via = [{ type: 'faculty', name: 'Prof A', url: 'https://a.ca/' }];
  const link = (url, title, kind = 'notes', extra = {}) => ({ url, codes: ['CS466'], kind, title, via, status: 'ok', ...extra });
  const found = [
    link('https://a.ca/courses/cs466-f24/', 'CS 466 (Fall 2024)', 'site', { term: '1249' }),
    ...[1, 2, 10].map((n) => link(`https://a.ca/courses/cs466-f24/Lectures/lec${n}.pdf`, `[lec${n}]`)),
    ...[1, 2].map((n) => link(`https://b.me/assets/notes/CS466-${n}.pdf`, `Module ${n}`)),
    link('http://b.me/assets/notes/CS466-1.pdf', 'Module 1'),
    link('https://c.dev/notes/cs466.pdf', 'Algorithms Algorithms'),
  ];
  const g = groupFound(found);
  assert.equal(g.length, 3);
  const site = g.find((x) => x.lead);
  assert.equal(site.title, 'CS 466 (Fall 2024)');
  assert.deepEqual(site.items.map((x) => x.title), ['[lec1]', '[lec2]', '[lec10]'], 'in number order');
  assert.equal(site.noun, '3 PDFs');
  const set = g.find((x) => x.group && !x.lead);
  assert.equal(set.items.length, 2, 'http and https copies are one link');
  assert.equal(set.title, 'Course notes, 2 PDFs');
  assert.equal(tidyTitle('Logic and Computation Logic and Computation'), 'Logic and Computation');
  assert.equal(tidyTitle('[lec4]'), 'lec4');
  assert.equal(partTitle({ url: 'https://x.notion.site/CS-246-7a97ec0fce9245798ab12', title: 'Notion' }), 'CS 246 (Notion page)');
  assert.equal(partTitle({ url: 'https://x.ca/static/CS_246_CN.pdf', title: '**https://x.ca/static/CS\\_246\\_CN.pdf**' }), 'CS 246 CN');
  const html = resourcesSection('CS466', [], { known: new Set(['CS466']), repo: 'r', found });
  assert.equal((html.match(/<li class="found-set">/g) ?? []).length, 2);
  assert.match(html, /<a class="found-title" href="https:\/\/a\.ca\/courses\/cs466-f24\/">CS 466 \(Fall 2024\)<\/a>.*<summary>3 PDFs from this site<\/summary>/s);
  assert.match(html, /<li><a href="https:\/\/a\.ca\/courses\/cs466-f24\/Lectures\/lec1\.pdf">lec1<\/a><\/li>/);
  assert.match(html, />Algorithms<\/a>/);
});

// ---------------- older Graduate Calendars ----------------

const gaFixture = (f) => readFileSync(new URL(`./fixtures/grad-archive/${f}`, import.meta.url));

test('grad archive: course pages in list and table layouts', async () => {
  const { parseCoursePage, parseHeader, htmlLines, courseLinkText } = await import('./lib/gradarchive.mjs');
  const { decodeBody } = await import('./grad-archive.mjs');
  assert.deepEqual(parseHeader('CS 642 Principles of Programming Languages (0.50) LEC Course ID: 000599'), {
    subject: 'CS', number: '642', title: 'Principles of Programming Languages', units: 0.5, comp: 'LEC', id: '000599',
  });
  assert.equal(parseHeader('CO 739 Topics in Combinatorics (Advanced) (0.50) LEC Course ID: 000300').title, 'Topics in Combinatorics (Advanced)');
  assert.equal(parseHeader('ECE 602 Thesis (0.00) Course ID: 1234').units, 0);
  assert.equal(parseHeader('CS 798 Research Topics LEC,SEM Course ID: 011950').comp, 'LEC,SEM');
  assert.equal(parseHeader('Prereq: CS 241'), null);
  assert.deepEqual(htmlLines('<p>a <i>b c d e f</i></p><h3>X</h3><hr>').map((l) => [l.kind, l.text, l.italic]), [['text', 'a b c d e f', true], ['heading', 'X', false], ['rule', '', false]]);
  assert.deepEqual(courseLinkText('Combinatorics & Optimization (CO) Courses'), { dept: 'Combinatorics & Optimization', code: 'CO' });
  assert.deepEqual(parseCoursePage('<p><b>CO 601 A (0.50)</b> LEC Course ID: 000001</p><p>Text.</p><p><b>CO 700s</b></p><p>Stray.</p>').courses[0].d, ['Text.'], 'a section line that isn’t a heading still ends the entry');

  const co = parseCoursePage(decodeBody(new Uint8Array(gaFixture('GRDcourse-CO.html')), 'text/html'));
  assert.deepEqual(co.courses.map((c) => c.code), ['CO601', 'CO602', 'CO639', 'CO839']);
  assert.equal(co.ids, 4);
  assert.deepEqual(co.courses[1].x, ['(Cross-listed with CM 740)'], 'italic notes, wherever they sit');
  assert.deepEqual(co.courses[1].d, ['Linear, combinatorial and continuous optimization; duality and the simplex method.']);
  assert.deepEqual(co.courses[2].x, ['1 Quantum Error Correction', '3 Quantum Cryptography']);
  assert.deepEqual(co.courses[3], { code: 'CO839', subject: 'CO', number: '839', title: 'Seminar in Graph Theory', units: 0.5, comp: 'SEM', id: '000332', d: [], x: ['Department Consent Required'] });

  const cs = parseCoursePage(decodeBody(new Uint8Array(gaFixture('GRDcourse-CS.html')), 'text/html'));
  assert.deepEqual(cs.courses.map((c) => [c.code, c.units, c.comp, c.id]), [['CS642', 0.5, 'LEC,TUT', '000599'], ['CS798', null, 'LEC', '011950']]);
  assert.deepEqual(cs.courses[0].d, ['Survey of language design. [Note: Offered in Fall only.]', 'Second paragraph about CS 646.']);
  assert.deepEqual(cs.courses[0].x, ['Prereq: CS 241; Antireq: CS 442']);
  assert.match(cs.courses[1].d[0], /^Théorie des langages, with a note in italics/, 'Windows-1252, and a mostly plain line stays description');
  assert.equal(cs.courses[1].d.length, 1, 'a header it can’t read, and the footer, aren’t added to the last course');
  assert.deepEqual(cs.missed, ['CS 700 Readings, see the Course ID listing']);
});

test('grad archive: the crawler end to end, against a local copy', async () => {
  const http = await import('node:http');
  const { mkdtemp, readFile: rf, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { main, Polite } = await import('./grad-archive.mjs');
  const { readStore, loadGradArchive, PARSER } = await import('./lib/gradarchive.mjs');
  const T = '/gsac-archive/2010/fall';
  const G = `${T}/gradcalendar.uwaterloo.ca`;
  const C = `${T}/www.ucalendar.uwaterloo.ca/SA/GRAD/1011`;
  const page = (body) => `<html><body>${body}</body></html>`;
  const routes = {
    '/robots.txt': [200, 'text/plain', 'User-agent: *\nDisallow: /aca/\nDisallow: /gsac-archive/2010/fall/gradcalendar.uwaterloo.ca/page/Secret.html\n'],
    [`${G}/group/Gen-Info-Regs.html`]: [200, 'text/html', page(`<a href="../page/Faculty-of-Mathematics.html">Math</a> <a href="../page/printable/1.html">Print</a> <a href="/gsac-archive/gradcalendar.uwaterloo.ca/page/Archived-Calendars.html">Archives</a> <a href="../page/Secret.html">x</a>`)],
    [`${G}/page/Faculty-of-Mathematics.html`]: [200, 'text/html', page(`<a href="../group/Combinatorics-Optimization.html">C&amp;O</a> <a href="../group/Computer-Science.html">CS</a> <a href="../page/CO-Programs.html">Programs</a>`)],
    [`${G}/group/Combinatorics-Optimization.html`]: [200, 'text/html', page(`<a href="${C}/GRDcourse-CO.html">Combinatorics &amp; Optimization (CO) Courses</a> <a href="${C}/GRDcourse-QIC.html">Combinatorics &amp; Optimization (QIC) Courses</a> <a href="/gsac-archive/2010/spring/www.ucalendar.uwaterloo.ca/SA/GRAD/0910/GRDcourse-PMATH.html">old</a>`)],
    [`${G}/group/Computer-Science.html`]: [200, 'text/html', page(`<a href="${C}/GRDcourse-CS.html">Computer Science (CS) Courses</a> <a href="../group/Combinatorics-Optimization.html">C&amp;O</a>`)],
    [`${C}/GRDcourse-CO.html`]: [200, 'text/html; charset=utf-8', gaFixture('GRDcourse-CO.html')],
    [`${C}/GRDcourse-CS.html`]: [200, 'text/html', gaFixture('GRDcourse-CS.html')],
  };
  const hits = [];
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    hits.push(path);
    const r = routes[path];
    res.writeHead(r ? r[0] : 404, { 'content-type': r ? r[1] : 'text/html' });
    res.end(r ? r[2] : 'nope');
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(`${tmpdir()}/ga-`);
  const quiet = { log() {}, warn() {} };
  const urls = { gsac: `${base}/gsac-archive`, aca: `${base}/aca` };
  const odRows = [
    { associatedAcademicCareer: 'GRD', subjectCode: 'CS', catalogNumber: '646', title: 'Software  Design', description: 'Design. See CS 642.', requirementsDescription: 'Prereq: CS 445', courseId: '13085' },
    { associatedAcademicCareer: 'UG', subjectCode: 'CS', catalogNumber: '135', title: 'Undergrad' },
  ];
  try {
    const opts = { dir: `${dir}/data`, urls, log: quiet, od: async (term) => (term === '1201' ? odRows : null), polite: new Polite({ delay: 0, cacheDir: `${dir}/cache`, log: quiet }) };
    const run = await main(['--terms', '1109,1179,1201', '--minutes', '5'], opts);
    assert.equal(run.left, 0);
    assert.ok(!hits.some((h) => h.startsWith('/aca/')), 'robots.txt keeps it out of /aca/');
    assert.ok(!hits.includes(`${G}/page/Secret.html`), 'robots.txt rules for single pages too');
    assert.ok(!hits.some((h) => /printable|Archived-Calendars|spring|CO-Programs/.test(h)), 'only this term’s faculty and department pages');
    const store = await readStore(`${dir}/data`);
    assert.deepEqual(Object.keys(store.terms).sort(), ['1109', '1201']);
    const t = store.terms['1109'];
    assert.equal(t.source, 'calendar');
    assert.equal(t.parser, PARSER);
    assert.deepEqual(t.subjects.map((x) => [x.code, x.dept, x.courses.length]), [['CO', null, 4], ['CS', 'Computer Science', 2]], 'QIC’s page is missing; a department with two subjects doesn’t name either');
    assert.equal(store.terms['1201'].source, 'opendata');
    const report = JSON.parse(await rf(`${dir}/data/report.json`, 'utf8'));
    assert.equal(report.aca.robots, 'robots');
    assert.equal(report.terms['1109'].missed.length, 1);
    assert.ok((await rf(`${dir}/data/samples/1109-GRDcourse-CS.html`, 'utf8')).includes('CS 642'));
    const entries = (await rf(`${dir}/data/entries.json`, 'utf8')).split('\n');
    assert.ok(entries[1].startsWith('"CO601~'), 'one entry per line, in code order');

    // Again: nothing to do, nothing fetched.
    const before = hits.length;
    const again = await main(['--terms', '1109,1179,1201', '--minutes', '5'], { ...opts, polite: new Polite({ delay: 0, cacheDir: `${dir}/cache`, log: quiet }) });
    assert.equal(again.changed, 0);
    assert.equal(hits.length, before, 'done terms are skipped, and the aca check waits a month');

    // The same course text in two terms is stored once.
    const { saveTerm } = await import('./lib/gradarchive.mjs');
    const s2 = await readStore(`${dir}/data`);
    const co = s2.terms['1109'].subjects[0].courses;
    await saveTerm(s2, { term: '1111', label: 'Winter 2011', source: 'calendar', from: 'x', parser: PARSER }, [{ code: 'CO', dept: null, url: 'u', courses: [{ code: 'CO601', title: 'Fundamentals of Enumerative Combinatorics', units: 0.5, comp: 'LEC', id: '012175', d: ['Counting, generating series, integer partitions & linear recurrences. See also CO 630.'], x: [] }] }], `${dir}/data`);
    assert.equal((await readStore(`${dir}/data`)).terms['1111'].subjects[0].courses[0], co[0]);

    const cats = await loadGradArchive({ dir: `${dir}/data`, names: (x) => ({ CO: 'Combinatorics and Optimization' })[x] ?? null });
    assert.deepEqual(cats.map((c) => [c.term, c.source, c.courses.size]), [['1109', 'calendar', 6], ['1111', 'calendar', 1], ['1201', 'opendata', 1]]);
    assert.equal(cats[0].names.get('CO'), 'Combinatorics and Optimization');
    assert.equal(cats[0].names.get('CS'), 'Computer Science', 'the department’s name when today’s calendars don’t have one');
    assert.equal(cats[2].courses.get('CS646').title, 'Software Design');
  } finally {
    server.close();
    await rmr(dir, { recursive: true, force: true });
  }
});

test('grad archive: term pages, the older-terms grid, versions and retired courses', async () => {
  const { mkdtemp, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { saveTerm, readStore, loadGradArchive, gradAppearances, oldTermSubjectPage, oldTermIndexPage, oldTerms, PARSER } = await import('./lib/gradarchive.mjs');
  const { termNav } = await import('./lib/render.mjs');
  const { retiredCourses, retiredPage } = await import('./lib/retired.mjs');
  const dir = await mkdtemp(`${tmpdir()}/ga-`);
  try {
    const store = await readStore(dir);
    const c = (code, title, d, x = []) => ({ code, title, units: 0.5, comp: 'LEC', id: '000001', d, x });
    const url = 'https://uwaterloo.ca/gsac-archive/2015/fall/www.ucalendar.uwaterloo.ca/SA/GRAD/1516/GRDcourse-CS.html';
    await saveTerm(store, { term: '1159', label: 'Fall 2015', source: 'calendar', from: 'https://uwaterloo.ca/gsac-archive/2015/fall/gradcalendar.uwaterloo.ca/group/Gen-Info-Regs.html', parser: PARSER }, [
      { code: 'CS', dept: null, url, courses: [c('CS642', 'Principles of Programming Languages', ['Uses CS 646 ideas.'], ['Prereq: CS 641', '1 Types']), c('CS641', 'Old Course', ['Gone now.'], ['Antireq: CS 642'])] },
    ], dir);
    await saveTerm(store, { term: '1169', label: 'Fall 2016', source: 'calendar', from: 'f', parser: PARSER }, [
      { code: 'CS', dept: null, url, courses: [c('CS642', 'Principles of Programming Languages', ['Uses CS 646 ideas.'], ['Prereq: CS 640']), c('CS641', 'Old Course', ['Gone now.'], ['Antireq: CS 642'])] },
    ], dir);
    const cats = await loadGradArchive({ dir, names: () => 'Computer Science' });
    const current = new Set(['CS642', 'CS646']);
    const ga = gradAppearances(cats);
    const retired = retiredCourses({ history: { codes: {} }, archive: new Map(), current, grad: ga });
    assert.deepEqual([...retired.keys()], ['CS641']);
    const linkable = { has: (x) => current.has(x) || retired.has(x), href: (x) => (current.has(x) || retired.has(x) ? `/${x.toLowerCase()}/` : null), retired };

    const grad = [{ term: '1245', label: 'Spring 2024', subjects: new Set(['CS']), status: 'past' }, { term: '1249', label: 'Fall 2024', subjects: new Set(['CS']), status: 'current' }];
    const have = new Set(cats.map((k) => k.term));
    const nav = [...cats, ...oldTerms().filter((t) => !have.has(t.term)).map((t) => ({ term: t.term, label: t.label, kind: 'link', href: t.official })), ...grad].sort((a, b) => a.term - b.term);
    const html = oldTermSubjectPage({ cat: cats[0], nav: termNav(nav, cats[0], 'CS'), subject: 'CS', courses: cats[0].bySubject.get('CS'), linkable, builtAt: new Date(), version: 'v' });
    assert.match(html, /<h1>Computer Science \(CS\)<\/h1>/);
    assert.match(html, /<section class="entry" id="CS642">/);
    assert.match(html, /<a class="cc" href="\/cs642\/">CS 642<\/a> <span>Principles of Programming Languages<\/span><span class="u">0\.50 units<\/span>/);
    assert.match(html, /<p><i>Prereq: <a class="cc" href="\/1159\/cs\/#CS641">CS 641<\/a><\/i><\/p>/, 'codes in the same term link within it, unmarked');
    assert.match(html, /Uses <a class="cc" href="\/cs646\/">CS 646<\/a> ideas/, 'others link to their page today');
    assert.match(html, /<ul class="topics"><li>1 Types<\/li><\/ul>/);
    assert.match(html, /<a href="https:\/\/uwaterloo\.ca\/gsac-archive\/2015\/fall\/www\.ucalendar[^"]+GRDcourse-CS\.html">Archived page<\/a>/);
    assert.match(html, /<details class="older"><summary>Older calendars, Fall 2006 to Winter 2024<\/summary>/);
    assert.match(html, /<p class="tstep"><a href="\/1169\/cs\/" rel="next">Fall 2016 →<\/a><\/p>/, 'step to the next term uwloo has');
    assert.match(html, /2 graduate courses in the Fall 2015 Graduate Calendar, from <a href="https:\/\/uwaterloo\.ca\/gsac-archive\/2015\/fall\/gradcalendar[^"]+">Waterloo’s archived copy<\/a>\./);
    assert.match(html, /<tr><th scope="row">2015–16<\/th><td><a href="\/1159\/cs\/" aria-current="page">Fall<\/a><\/td><td><a class="ext" href="https:\/\/academic-calendar-archive\.uwaterloo\.ca\/graduate-studies\/2016\/winter\/[^"]+" title="Winter 2016, in Waterloo’s archive">Winter<\/a><\/td>/);
    assert.match(html, /<tr><th scope="row">2023–24<\/th><td><a class="ext"[^>]*>Fall<\/a><\/td><td><a class="ext"[^>]*>Winter<\/a><\/td><td><a href="\/1245\/cs\/">Spring<\/a><\/td><\/tr>/, 'Spring 2024 is Kuali, in the same row');
    assert.match(html, /<link rel="canonical" href="https:\/\/uwloo\.ca\/1159\/cs\/">/);
    const idx = oldTermIndexPage({ cat: cats[0], nav: termNav(nav, cats[0]), builtAt: new Date(), version: 'v' });
    assert.match(idx, /2 graduate courses in 1 subject/);
    assert.match(idx, /<a class="cc" href="\/1159\/cs\/">CS<\/a>/);
    // Kuali pages: the pills, then the grid, closed.
    const kn = termNav(nav, grad[1], 'CS');
    assert.match(kn, /<li><a href="\/1249\/cs\/" aria-current="page">Fall 2024<\/a><\/li><\/ul><details class="older"><summary>/);
    assert.ok(!/Winter 2024 and earlier/.test(kn));

    // Retired: only in older Graduate Calendars.
    const page = retiredPage({ r: retired.get('CS641'), known: linkable, mentions: new Map(), oldHave: have, builtAt: new Date(), version: 'v' });
    assert.match(page, /It’s in the archived Graduate Calendars from Fall 2015 to Fall 2016\. The calendars after Fall 2016 aren’t on uwloo, so it may have been listed a little longer\./);
    assert.match(page, /<p class="desc">Gone now\.<\/p>/);
    assert.match(page, /Notes, as last listed<\/h2><div class="notes"><p><i>Antireq: <a class="cc" href="\/cs642\/">CS 642<\/a><\/i><\/p>/);
    assert.match(page, /<a href="\/1169\/cs\/#CS641">Fall 2016<\/a>/);
    assert.match(page, /<p class="facts">Graduate <span aria-hidden="true">·<\/span> (?:\w+ <span aria-hidden="true">·<\/span> )?Last listed Fall 2016<\/p>/);

    // Course pages: "Older Graduate Calendars", with the requisites change marked.
    const { coursePage } = await import('./lib/render.mjs');
    const hist = (k) => ({ cat: k, href: `/${k.term}/cs/#CS642` });
    const course = { code: 'CS642', subject: 'CS', number: '642', subjectName: 'Computer Science', title: 'Principles of Programming Languages', units: 0.5, crossListed: [], prereq: null, antireq: null, coreq: null, description: '', notesHtml: '' };
    const cp = coursePage({ course, cat: { level: 'grad', label: 'Fall 2024', status: 'current', pageUrl: 'https://x/' }, known: linkable, leadsTo: [], history: { ug: [], grad: [], old: [hist(cats[0]), { ...hist(cats[1]), changed: cats[0].courses.get('CS642').signature !== cats[1].courses.get('CS642').signature }] }, strip: null, hint: null, sectionsByTerm: [], curTerm: '1269', subjectHref: '/1249/cs/', builtAt: new Date(), version: 'v' });
    assert.doesNotMatch(cp, /deg-tie/, 'graduate courses aren’t planned in Pathways');
    const ug = coursePage({ course: { ...course, code: 'CS135', number: '135', title: 'Designing Functional Programs' }, cat: { level: 'ug', label: '2026–27', status: 'current', pageUrl: 'https://x/' }, known: linkable, leadsTo: [], history: { ug: [], grad: [], old: [] }, strip: null, hint: null, sectionsByTerm: [], curTerm: '1269', subjectHref: '/2627/cs/', builtAt: new Date(), version: 'v' });
    assert.match(ug, /<p class="deg-tie" data-code="CS135"><a class="plan-btn" href="\/pathways\/#course=CS135"[^>]*>See in Pathways<\/a>/, 'a current course opens on Pathways’ card');
    const past = coursePage({ course: { ...course, code: 'CS135', number: '135' }, cat: { level: 'ug', label: '2023–24', status: 'past', pageUrl: 'https://x/' }, known: linkable, leadsTo: [], history: { ug: [], grad: [], old: [] }, strip: null, hint: null, sectionsByTerm: [], curTerm: '1269', subjectHref: '/2324/cs/', builtAt: new Date(), version: 'v' });
    assert.doesNotMatch(past, /deg-tie/, 'not for a course no longer in the calendar');
    assert.match(cp, /<h3 class="ver-h">Older Graduate Calendars<\/h3><details class="ver-old" open><summary>In 2 terms, Fall 2015 to Fall 2016<\/summary><ul class="versions"><li><a href="\/1159\/cs\/#CS642">Fall 2015<\/a><\/li><li><a href="\/1169\/cs\/#CS642">Fall 2016<\/a> <span class="changed">requisites changed<\/span><\/li>/);
  } finally {
    await rmr(dir, { recursive: true, force: true });
  }
});

test('grad archive: data files are well-formed', async () => {
  const { readStore, oldTerms } = await import('./lib/gradarchive.mjs');
  const { entries, terms } = await readStore();
  const valid = new Set(oldTerms().map((t) => t.term));
  for (const [term, t] of Object.entries(terms)) {
    assert.ok(valid.has(term), `${term}: not a term from Fall 2006 to Winter 2024`);
    assert.ok(['calendar', 'opendata'].includes(t.source), `${term}: source`);
    for (const s of t.subjects) {
      assert.match(s.code, /^[A-Z]{2,8}$/);
      for (const k of s.courses) assert.ok(entries[k], `${term} ${s.code}: ${k} missing from entries.json`);
    }
  }
  for (const [k, e] of Object.entries(entries)) {
    assert.match(k, /^[A-Z]{2,8}\d{3}[A-Z]{0,2}~[0-9a-f]{8}$/);
    assert.ok(Array.isArray(e.d) && Array.isArray(e.x), k);
  }
});

test('year pages: links to other years skip subjects those years don’t have; any other year can be typed', async () => {
  const { yearSubjectPage } = await import('./lib/render.mjs');
  const y = (start, subs) => ({ start, yearCode: `${String(start % 100).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`, label: `${start}–${String((start + 1) % 100).padStart(2, '0')}`, level: 'ug', status: 'past', pageUrl: 'https://x/', pageSubjects: new Set(subs) });
  const cats = [y(2024, ['CS']), y(2025, ['CS', 'PD'])];
  const c = { code: 'PD11', subject: 'PD', number: '11', title: 'Report Writing', units: 0.5, crossListed: [], prereq: null, coreq: null, antireq: null, description: '', notesHtml: '', pid: 'p' };
  const html = yearSubjectPage({ cat: cats[1], catalogs: cats, gradCat: null, gradCatalogs: [], subject: 'PD', subjectName: 'Professional Development', ugCourses: [c], gradCourses: [], known: new Set(['PD11']), builtAt: new Date(), version: 'v' });
  assert.match(html, /<ul class="years"><li><a href="\/2526\/pd\/" aria-current="page">2025–26<\/a><\/li><li><a href="\/2425\/" class="no" title="No PD courses in 2024–25">2024–25<\/a><\/li><\/ul><form class="yr" data-c="20"/, 'newest first, then the boxes for any other');
  // Any year, typed: a row a century, each half with its century in it, and where the subject starts.
  const { setYears, yearBoxes, yearNav, yearPage } = await import('./lib/render.mjs');
  setYears({ own: 2019, since: new Map([['GBDA', 2011]]) });
  const row = (c, about, hint) => `<form class="yr" data-c="${c}" data-own="2019"${about}><label>${c}<input inputmode="numeric" maxlength="2" placeholder="__" autocomplete="off" aria-label="Starts in ${c}__: its last two digits"></label>–<label>${c}<input inputmode="numeric" maxlength="2" placeholder="__" autocomplete="off" aria-label="Ends in ${c}__: its last two digits"></label><button>Go</button><small role="status">${hint}</small></form>`;
  assert.equal(yearBoxes('PD'), row(20, ' data-s="pd"', 'Type any year') + row(19, ' data-s="pd"', 'From 1963–64'));
  assert.equal(yearBoxes('GBDA'), row(20, ' data-s="gbda" data-from="2011"', 'Type any year') + row(19, ' data-s="gbda" data-from="2011"', 'From 1963–64'));
  assert.ok(yearPage({ cat: cats[1], catalogs: cats, gradCat: null, subjects: [], builtAt: new Date(), version: 'v' }).includes(yearBoxes()), 'a year’s own page has no subject to go to');
  // The links stop at 2020–21; a year before that has its own only on its own pages.
  const all = [2019, 2020, 2021].map((n) => y(n, ['CS']));
  const listed = (at) => [...yearNav(all, at).matchAll(/<li><a href="\/(\d{4})\/"/g)].map((x) => x[1]);
  assert.deepEqual([listed(all[2]), listed(all[0])], [['2122', '2021'], ['2122', '2021', '1920']]);
});

// ---------------- older undergraduate years ----------------

test('ug archive: ucalendar’s course pages', async () => {
  const { parseCoursePage } = await import('./lib/gradarchive.mjs');
  const r = parseCoursePage(readFileSync(new URL('./fixtures/ug-archive/course-CS.html', import.meta.url), 'utf8'));
  assert.deepEqual(r.courses.map((c) => [c.code, c.title, c.units, c.comp, c.id]), [
    ['CS135', 'Designing Functional Programs', 0.5, 'LAB,LEC,TST,TUT', '004380'],
    ['CS136L', 'Tools and Techniques for Software Development', 0.25, 'LAB', '017090'],
    ['CS241', 'Foundations of Sequential Programs', 0.5, 'LEC,TUT', '004397'],
  ]);
  assert.deepEqual(r.courses[0].x, ['Prereq: Not open to General Mathematics students.', 'Antireq: CS 115, 121, 122, 137, 145']);
  assert.match(r.courses[0].d[0], /\[Note: Offered: F,W,S\]$/);
  assert.deepEqual(r.courses[2].d, ['The relationship between high-level languages and the computer architecture.'], 'the subject’s notes (#CS999) aren’t the last course’s');
  assert.equal(r.ids, 3);
});

test('ug archive: reads the years ucalendar allows, Open Data before, pages and links', async () => {
  const http = await import('node:http');
  const { mkdtemp, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { main, Polite } = await import('./grad-archive.mjs');
  const { readStore } = await import('./lib/gradarchive.mjs');
  const { loadUgArchive, ugOldSubjectPage, oldYears } = await import('./lib/ugarchive.mjs');
  const { yearNav } = await import('./lib/render.mjs');
  const page = readFileSync(new URL('./fixtures/ug-archive/course-CS.html', import.meta.url));
  const routes = {
    '/robots.txt': 'User-agent: *\nDisallow: /ucal/2122/\n',
    '/aca/undergraduate-studies/2023-2024/page/Course-Descriptions-Index.html': () =>
      `<a href="${base}/ucal/2324/COURSE/course-CS.html#CS100S">CS</a> <a href="${base}/ucal/2324/COURSE/course-CS.html#CS999">notes</a> <a href="${base}/ucal/1920/COURSE/course-MATH.html">old</a>`,
    '/ucal/2324/COURSE/course-CS.html': page,
  };
  const hits = [];
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    hits.push(p);
    const r = routes[p];
    res.writeHead(r ? 200 : 404, { 'content-type': p.endsWith('.txt') ? 'text/plain' : 'text/html' });
    res.end(r ? (typeof r === 'function' ? r() : r) : 'nope');
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(`${tmpdir()}/ug-`);
  const quiet = { log() {}, warn() {} };
  const rows = (term) => [
    { associatedAcademicCareer: 'UG', subjectCode: 'CS', catalogNumber: '135', title: term === '1225' ? 'Designing Functional Programs' : 'Old title', description: 'Functional programming.', courseId: '4380' },
    { associatedAcademicCareer: 'UG', subjectCode: 'PD', catalogNumber: '11', title: 'Report Writing', courseId: '1' },
    { associatedAcademicCareer: 'GRD', subjectCode: 'CS', catalogNumber: '646', title: 'Grad' },
  ];
  try {
    const opts = { dir: `${dir}/grad`, ugDir: `${dir}/ug`, ugUrls: { ucal: `${base}/ucal`, aca: `${base}/aca/undergraduate-studies` }, log: quiet, od: async (t) => rows(t), polite: new Polite({ delay: 0, cacheDir: `${dir}/cache`, log: quiet }) };
    await main(['--terms', '2324,2223,2122', '--minutes', '5'], opts);
    assert.ok(!hits.some((h) => h.startsWith('/ucal/1920/')), 'only the year’s own course pages');
    const store = await readStore(`${dir}/ug`);
    assert.deepEqual(Object.keys(store.terms).sort(), ['2122', '2324'], '2022–23’s index isn’t there; 2021–22 from Open Data');
    assert.deepEqual(store.terms['2324'].subjects.map((x) => [x.code, x.courses.length]), [['CS', 3]]);
    assert.deepEqual(store.terms['2122'].subjects.map((x) => [x.code, x.courses.length]), [['CS', 1], ['PD', 1]], 'undergrad rows only, PD 11 included');
    const cats = await loadUgArchive({ dir: `${dir}/ug`, names: (x) => ({ CS: 'Computer Science' })[x] ?? null });
    assert.equal(cats[0].courses.get('CS135').title, 'Designing Functional Programs', 'the year’s newest wording');
    const y = cats.find((c) => c.yearCode === '2324');
    const kuali = [{ start: 2024, yearCode: '2425', label: '2024–25', pageSubjects: new Set(['CS']) }];
    const nav = yearNav([...cats, ...kuali], y, 'CS');
    assert.match(nav, /<ul class="years"><li><a href="\/2425\/cs\/">2024–25<\/a><\/li><li><a href="\/2324\/cs\/" aria-current="page">2023–24<\/a>/);
    assert.match(nav, /<a href="\/2122\/" class="no" title="No CS courses in 2021–22">|<a href="\/2122\/cs\/">2021–22/);
    const linkable = { has: (c) => c === 'CS135' || c === 'CS136', href: (c) => `/${c.toLowerCase()}/`, retired: new Set() };
    const html = ugOldSubjectPage({ cat: y, nav, subject: 'CS', courses: y.bySubject.get('CS'), linkable, builtAt: new Date(), version: 'v' });
    assert.match(html, /<h1>Computer Science \(CS\)<\/h1>\s*<p>3 courses in the <span class="nb">2023–24<\/span> Undergraduate Calendar\. Original: <a href="https:\/\/ucalendar\.uwaterloo\.ca\/2324\/COURSE\/course-CS\.html">ucalendar\.uwaterloo\.ca\/2324\/COURSE\/course-CS\.html<\/a><\/p>/);
    assert.match(html, /<section class="entry" id="CS135">/);
    assert.match(html, /<a href="https:\/\/ucalendar\.uwaterloo\.ca\/2324\/COURSE\/course-CS\.html#CS135">On ucalendar<\/a><a href="\/cs135\/">CS 135 today<\/a>/);
    assert.match(html, /Coreq: <a class="cc" href="\/cs136\/">CS 136<\/a>/);
    assert.match(html, /<link rel="canonical" href="https:\/\/uwloo\.ca\/2324\/cs\/">/);
    const od = ugOldSubjectPage({ cat: cats[0], nav: '', subject: 'PD', courses: cats[0].bySubject.get('PD'), linkable, builtAt: new Date(), version: 'v' });
    assert.match(od, /1 course in Waterloo’s course catalog for <span class="nb">2021–22<\/span> \(Fall 2021, Winter 2022, Spring 2022\), from <a href="https:\/\/openapi\.data\.uwaterloo\.ca\/api-docs">UW Open Data<\/a>\. ucalendar asks programs not to read that year’s calendar, so this stands in for it\. Original: <a href="https:\/\/ucalendar\.uwaterloo\.ca\/2122\/COURSE\/course-PD\.html">/);
    // The router: a year uwloo hosts is a page; anything older is ucalendar.
    const m = { ...meta, years: ['2021', '2122', '2324', ...meta.years] };
    assert.equal(resolve('/2324/CS', m).to, '/2324/cs/');
    assert.equal(resolve('/2324/cs135', m).to, '/2324/cs/#CS135');
    assert.equal(resolve('/1920/cs135', m).to, 'https://ucalendar.uwaterloo.ca/1920/COURSE/course-CS.html#CS135');
    const plan = oldYears();
    assert.deepEqual(plan.find((x) => x.yearCode === '1920').terms, ['1201', '1205'], 'Open Data starts at Winter 2020');
    assert.deepEqual(plan.find((x) => x.yearCode === '2021').terms, ['1209', '1211', '1215']);
    assert.deepEqual(plan.slice(-5).map((x) => [x.yearCode, x.kind]), [['1920', 'opendata'], ['2021', 'opendata'], ['2122', 'opendata'], ['2223', 'ucal'], ['2324', 'ucal']]);
    assert.deepEqual([plan[0].yearCode, plan.at(-6).yearCode, new Set(plan.slice(0, -5).map((x) => x.kind))], ['0708', '1819', new Set(['pdf'])], 'the years before come from PDFs a person downloads');
  } finally {
    server.close();
    await rmr(dir, { recursive: true, force: true });
  }
});

test('ug archive: data files are well-formed', async () => {
  const { readStore } = await import('./lib/gradarchive.mjs');
  const { oldYears, UG_DIR } = await import('./lib/ugarchive.mjs');
  const { entries, terms } = await readStore(UG_DIR);
  const valid = new Set(oldYears().map((y) => y.yearCode));
  for (const [year, t] of Object.entries(terms)) {
    assert.ok(valid.has(year), `${year}: not a year uwloo hosts`);
    assert.ok(['calendar', 'opendata'].includes(t.source), `${year}: source`);
    for (const s of [...t.subjects, ...(t.catalog?.subjects ?? [])]) for (const k of s.courses) assert.ok(entries[k], `${year} ${s.code}: ${k} missing from entries.json`);
    if (!/\.pdf$/.test(t.from)) continue;
    // Read from the year's PDF: every course has its header's facts, and the count the reader reported.
    const keys = t.subjects.flatMap((s) => s.courses);
    assert.equal(keys.length, t.stats.courses, `${year}: courses`);
    assert.equal(new Set(keys.map((k) => k.split('~')[0])).size, keys.length, `${year}: a code twice`);
    // (The two printed books have no course IDs.)
    for (const k of keys) assert.ok(entries[k].t && entries[k].u != null && (t.printed ? entries[k].id === null : /^\d{6}$/.test(entries[k].id)), `${year}: ${k} lacks a title, its units or its ID`);
    // No heading, header or phone number of whoever ran things that year ended up in a course or a note.
    for (const k of keys) assert.ok(![entries[k].t, ...entries[k].d, ...entries[k].x].some((x) => /(?:\b[A-Z] ){5}|&nbsp|^Notes?:?$|Course ID: \d|, ext\. \d/.test(x)), `${year}: ${k} has something of another part of the page in it`);
    for (const x of t.subjects.flatMap((s) => s.notes ?? [])) assert.doesNotMatch(x.t, /, ext\. \d/, `${year}: a note with someone’s number`);
  }
});

// ---------------- a calendar's course PDF ----------------

/** pdftohtml's XML for [page, top, left, text, style] lines: 'b' bold, 'i' italic, 'h' a level's heading. */
const pdfXml = (rows) => {
  const FONTS = '<fontspec id="0" size="14" family="Times" color="#000000"/><fontspec id="1" size="16" family="Helvetica" color="#000000"/>';
  let page = 0;
  let out = '<pdf2xml>';
  for (const [p, top, left, text, style = ''] of rows) {
    if (p !== page) out += `${page ? '</page>' : ''}<page number="${p}" position="absolute" top="0" left="0" height="1188" width="918">${page ? '' : FONTS}`;
    page = p;
    const esc = text.replace(/&/g, '&amp;').replace(/"/g, '&#34;').replace(/</g, '&lt;');
    const html = /[bh]/.test(style) ? `<b>${esc}</b>` : /i/.test(style) ? `<i>${esc}</i>` : esc.replace(/\|(.*)/, '<i>$1</i>');
    // As wide as Times sets it, near enough: a line the calendar wrapped runs to the right margin (829).
    out += `<text top="${top}" left="${left}" width="${/w/.test(style) ? 829 - left : Math.min(600, text.length * 6)}" height="12" font="${/h/.test(style) ? 1 : 0}">${html}</text>\n`;
  }
  return `${out}</page></pdf2xml>`;
};
const PDF_ROWS = [
  [1, 58, 54, 'C O M P U T E R   S C I E N C E '],
  [1, 90, 54, 'Notes', 'b'],
  [1, 123, 108, 'The phrase "Computer Science students" refers to students enrolled in any Honours plan', 'iw'],
  [1, 123, 94, '1. '], // (a list's number is written after its text)
  [1, 139, 108, 'offered through the School.', 'i'],
  [1, 160, 108, 'A paragraph that goes on with note 1.', 'i'],
  [1, 181, 108, 'Two streams:', 'i'],
  [1, 181, 94, '2. '],
  [1, 197, 162, 'the first', 'i'],
  [1, 197, 148, '• '],
  [1, 246, 54, 'CS 100s', 'hb'],
  [1, 317, 143, 'CS 135 LAB,LEC,TST,TUT 0.50', 'b'],
  [1, 316, 726, 'Course ID: 012040'],
  [1, 338, 143, 'Designing Functional', 'b'],
  [1, 354, 143, 'Programs', 'b'],
  [1, 375, 143, 'An introduction to the fundamentals of computer science through the application of elementary', 'w'],
  [1, 391, 143, 'programming patterns. [Offered: F,W]'],
  [1, 412, 143, '[Offered: F]'], // (a paragraph of its own)
  [1, 438, 143, 'Antireq: BME 121, CS 115, 137, and every course that has ever taught anybody how to', 'iw'],
  [2, 58, 143, 'program', 'i'],
  [2, 79, 143, '(Cross-listed with SE 135)', 'i'],
  [2, 150, 143, 'PD 11 LEC 0.50', 'b'],
  [2, 150, 726, 'Course ID: 013000'],
  [2, 171, 143, 'Processes for Technical Report Writing', 'b'],
  [2, 192, 143, 'Reports.'],
  [2, 260, 54, 'P L A N N I N G '],
  [2, 292, 54, 'Note', 'b'],
  [2, 325, 54, 'See the Schedule of Classes.', 'i'],
  [2, 374, 54, 'PLAN 200s', 'hb'],
  [2, 445, 143, 'PLAN 210 LEC 0.50', 'b'],
  [2, 445, 726, 'Course ID: 007500'],
  [2, 466, 143, 'Data & Cities', 'b'],
  // Laurier's courses, which the calendar has no name for, come under the last subject's name and notes again.
  [2, 540, 54, 'P L A N N I N G '],
  [2, 572, 54, 'Note', 'b'],
  [2, 605, 54, 'See the Schedule of Classes.', 'i'],
  [2, 654, 54, 'PLCG 200s', 'hb'],
  [2, 725, 143, 'PLCG 200W LEC 0.50', 'b'],
  [2, 725, 726, 'Course ID: 015791'],
  [2, 746, 143, 'Police Psychology (WLU)', 'b'],
  [2, 772, 143, 'Department Consent Required', 'i'],
  [2, 850, 54, 'B U S I N E S S'],
  [2, 866, 54, '(W I L F R I D   L A U R I E R   U N I V E R S I T Y)'],
  [2, 920, 54, 'BUS 00s', 'hb'],
  [2, 990, 143, 'BUS ----- LEC 0.00', 'b'],
  [2, 990, 726, 'Course ID: 013926'],
  [2, 1011, 143, 'Business Courses Taught at Laurier', 'b'],
];

test('ug pdf: reads a calendar’s course chapter', async () => {
  const { checkRead, pdfSubjects, pdfYear, readCoursePdf, titleName, unspace } = await import('./lib/ugpdf.mjs');
  const r = readCoursePdf(pdfXml(PDF_ROWS));
  const by = Object.fromEntries(r.subjects.map((s) => [s.code, s]));
  assert.deepEqual(r.subjects.map((s) => [s.code, s.name, s.courses.map((c) => c.code)]), [
    ['CS', 'COMPUTER SCIENCE', ['CS135', 'PD11']],
    ['PLAN', 'PLANNING', ['PLAN210']],
    ['PLCG', null, ['PLCG200W']],
    ['BUS', 'BUSINESS (WILFRID LAURIER UNIVERSITY)', []],
  ], 'a subject under the last one’s name again has none of its own; "BUS -----" isn’t a course');
  assert.deepEqual(by.PLCG.notes, []);
  const cs = by.CS.courses[0];
  assert.deepEqual([cs.title, cs.units, cs.comp, cs.id, cs.page], ['Designing Functional Programs', 0.5, 'LAB,LEC,TST,TUT', '012040', 1]);
  assert.deepEqual(cs.d, ['An introduction to the fundamentals of computer science through the application of elementary programming patterns. [Offered: F,W]', '[Offered: F]']);
  assert.deepEqual(cs.x, ['Antireq: BME 121, CS 115, 137, and every course that has ever taught anybody how to program', '(Cross-listed with SE 135)'], 'a line goes on over the page');
  assert.equal(by.PLAN.courses[0].title, 'Data & Cities');
  const kept = pdfSubjects(r.subjects);
  assert.deepEqual(kept[0].notes, [{ m: '1', t: 'The phrase "Computer Science students" refers to students enrolled in any Honours plan offered through the School.\nA paragraph that goes on with note 1.' }, { m: '2', t: 'Two streams:' }, { m: '•', d: 1, t: 'the first' }]);
  assert.deepEqual(kept.map((s) => s.dept), ['Computer Science', 'Planning', null], 'a subject with no courses and no notes isn’t kept');
  // What it checks before a year is saved.
  assert.deepEqual(r.report.stand, ['BUS -----: Business Courses Taught at Laurier']);
  const ok = checkRead(r, [{ term: '1920', ids: new Map([['CS135', '012040'], ['PLAN210', '007501']]) }]);
  assert.deepEqual([ok.near[0].both, ok.near[0].off], [2, ['PLAN210']]);
  assert.deepEqual(ok.problems, ['page 2: a PD course under CS: PD 11 LEC 0.50 Course ID: 013000']);
  const bad = readCoursePdf(pdfXml([...PDF_ROWS.slice(0, 11), [1, 317, 143, 'CS 13X? LEC', 'b'], [1, 317, 726, 'Course ID: 012040']]));
  assert.match(checkRead(bad).problems.join('; '), /1 course IDs, but 0 headers read; page 1: a header it couldn't read: CS 13X\? LEC/);
  assert.deepEqual(['2019-02-01', '2020-02-02', '2018-11-30'].map(pdfYear), [2018, 2019, 2018], 'made again until the next year’s goes up in February');
  // A name with a note on its own line, one with a stray "&nbsp", and whose number to call that year (dropped).
  const w = readCoursePdf(pdfXml([
    ...PDF_ROWS.slice(0, 20),
    [3, 58, 54, 'W O R K - T E R M   R E P O R T| Associate Dean of Engineering Undergraduate Studies'],
    [3, 74, 54, 'J.Q. Public, CPH 1000, ext. 30000'],
    [3, 123, 54, 'WKRPT 100s', 'hb'],
    [3, 194, 143, 'WKRPT 100 PRJ 0.13', 'b'],
    [3, 194, 726, 'Course ID: 009046'],
    [3, 215, 143, 'Work-term Report', 'b'],
    [3, 1097, 54, 'D I G I T A L '], // (a name in two lines, over the page)
    [4, 58, 54, 'A R T S   A N D   S O   O N&nbsp'],
    [4, 90, 54, 'Note', 'b'],
    [4, 123, 54, 'For questions, ask W.M. Someone, EIT 2000, ext. 30001', 'i'],
    [4, 160, 54, 'DAC 200s', 'hb'],
    [4, 194, 143, 'DAC 201 LEC 0.50', 'b'],
    [4, 194, 726, 'Course ID: 011111'],
    [4, 215, 143, 'Digital Things', 'b'],
  ]));
  assert.deepEqual(w.subjects.map((s) => [s.code, s.name, s.notes.map((n) => n.text)]).slice(1), [['WKRPT', 'WORK-TERM REPORT', []], ['DAC', 'DIGITAL ARTS AND SO ON', ['For questions, ask']]]);
  assert.deepEqual(w.subjects[0].courses[0].x.length, 1, 'and none of it in the course before');
  assert.deepEqual(checkRead(w).problems, []);
  const slipped = { ...r, subjects: [{ ...by.CS, courses: [{ ...cs, d: ['W O R K - T E R M R E P O R T Associate Dean'] }] }], report: { ...r.report, headers: 1, ids: 1, odd: [], stand: [] } };
  assert.match(checkRead(slipped).problems.join('; '), /a subject's heading inside: CS135/);
  assert.equal(unspace('C O - O P E R A T I V E  W O R K   T E R M '), 'CO-OPERATIVE WORK TERM');
  assert.deepEqual(['CO-OPERATIVE WORK TERM', "WOMEN'S STUDIES", 'ENGLISH FOR ACADEMIC SUCCESS', 'FRENCH STUDIES/ÉTUDES FRANÇAISES'].map(titleName), ['Co-operative Work Term', "Women's Studies", 'English for Academic Success', 'French Studies/Études Françaises']);
});

// ---------------- the two printed calendars ----------------

/** scripts/pdf-runs.py's page for [top, left, right, text, style, size] rows: a run's first word ends in proportion. */
const bookPage = (rows, size) => ({
  w: 504,
  h: 720,
  runs: rows.map(([top, left, right, text, look = '', at = size]) => [top, left, right, left + ((right - left) * text.trim().split(' ')[0].length) / text.trim().length, at, look, text]),
});
const intro = [{ w: 504, h: 720, runs: [] }, { w: 504, h: 720, runs: [] }];

test('ug book: 2007–08’s three columns, its type, and the words it broke', async () => {
  const { BOOKS, bookYear, checkBook, mend, readBookPdf, wordsIn } = await import('./lib/ugbook.mjs');
  const { pdfSubjects } = await import('./lib/ugpdf.mjs');
  const list = bookPage([[142, 40, 48, 'CS'], [142, 94, 150, 'Computer Science '], [142, 262, 280, 'PLAN'], [142, 316, 350, 'Plan'], [142, 350, 362, 'ning']], 9);
  const page = bookPage([
    [43, 40, 55, '13:4', '', 8],
    [43, 188, 250, 'COURSE DESCRIPTIONS', 'b', 8],
    [700, 134, 460, 'Refer to the online Schedule of Classes', '', 7],
    [104, 40, 137, 'Computer', '', 16],
    [125, 40, 130, 'Science ', '', 16],
    [145, 40, 54, 'Notes', 'b'],
    [154.5, 40, 45, '1.', 'i'],
    [154.5, 48, 170, 'The School of Computer Science has two dis-', 'i'],
    [162.2, 160.7, 163, '1', 'i', 5.2], // a footnote's number stands above its line
    [164, 48, 160.7, 'tinct streams, both with CS 241', 'i'],
    [164, 163, 170, ', 246', 'i'],
    [173.5, 48, 110, 'and nothing else. ', 'i'],
    [183, 56, 168, '“Any” student may apply, as long as they', 'i'],
    [192.5, 48, 100, 'say so.', 'i'],
    [202, 40, 45, '2.', 'i'],
    [202, 48, 120, 'The codes are:', 'i'],
    [211.5, 48, 52, '•', ''],
    [211.5, 56, 130, 'even for the A term', 'i'],
    [221, 56, 60, '1.', 'i'],
    [221, 68, 130, 'laboratories', 'i'],
    [240, 40, 60, 'CS 100', 'b'],
    [240, 66, 84, 'LAB,LEC', 'b'],
    [240, 91, 102, '0.50', 'b'],
    [249.5, 40, 168, 'Introduction to Computer Usage and Com-', 'b'],
    [259, 40, 100, 'puter Science', 'b'],
    [268.5, 40, 170, 'Word processing, first- and second-order think-', ''],
    [278, 40, 168, 'ing, long-term storage, a well-', ''],
    [287.5, 40, 170, 'known self- and peer-review of property/', ''],
    [297, 40, 150, 'casualty insurance. A student’s', ''],
    [306.5, 40, 60, 'own.', ''],
    [316, 48, 90, '[Offered: F]', 'i'],
    [325.5, 48, 168, 'Prereq: Not open to Honours Mathematics', 'i'],
    [335, 40, 80, 'students', 'i'],
    // The second column goes on from the first.
    [90.9, 186.3, 230, 'Antireq: CS 121', ''], // (set in roman by mistake)
    [110, 186.3, 206, 'CS 102W', 'b'],
    [110, 212, 222, 'LEC', 'b'],
    [110, 230, 241, '0.50', 'b'],
    [119.5, 186.3, 240, 'Microcomputers', ''], // (so is this title)
    [129, 186.3, 250, 'WLU cross registration', ''],
    [160, 332.7, 380, 'Planning', '', 16],
    [175, 332.7, 352, 'PLAN 200', 'b'],
    [175, 360, 370, 'LEC', 'b'],
    [175, 380, 391, '0.50', 'b'],
    [184.5, 332.7, 380, 'Cities', 'b'],
  ], 7.5);
  const words = wordsIn(['A distinct computer', 'thinking of well-known things', 'computer science']);
  const r = readBookPdf([...intro, list, page], BOOKS['0708'], { words });
  const [cs, plan] = r.subjects;
  assert.deepEqual([cs.name, cs.code, plan.name, plan.code], ['Computer Science', 'CS', 'Planning', 'PLAN']);
  assert.deepEqual(cs.courses.map((c) => [c.code, c.title, c.comp, c.units, c.id]), [['CS100', 'Introduction to Computer Usage and Computer Science', 'LAB,LEC', 0.5, null], ['CS102W', 'Microcomputers', 'LEC', 0.5, null]]);
  assert.deepEqual(cs.courses[0].d, ["Word processing, first- and second-order thinking, long-term storage, a well-known self- and peer-review of property/casualty insurance. A student's own."]);
  assert.deepEqual(cs.courses[0].x, ['[Offered: F]', 'Prereq: Not open to Honours Mathematics students', 'Antireq: CS 121']);
  assert.deepEqual(cs.courses[1].d, ['WLU cross registration']);
  assert.deepEqual(pdfSubjects(r.subjects)[0].notes, [
    { m: '1', t: 'The School of Computer Science has two distinct streams, both with CS 241¹, 246 and nothing else.\n"Any" student may apply, as long as they say so.' },
    { m: '2', t: 'The codes are:' },
    { m: '•', d: 1, t: 'even for the A term' },
    { m: '1', d: 2, t: 'laboratories' },
  ]);
  // Nothing on the page was lost, and the chapter's own list of subjects is all there.
  assert.equal(r.report.ink.pages, r.report.ink.read);
  assert.deepEqual([...r.report.list], [['CS', 'Computer Science'], ['PLAN', 'Planning']]);
  assert.deepEqual(checkBook(r).problems, []);
  // Which hyphens are the typesetter's.
  const known = wordsIn(['long-term', 'concepts', 'concepts', 'snow', 'pack', 'readily']);
  const m = (a, b) => mend(a, b, known);
  assert.deepEqual([m('some con-', 'cepts of'), m('and long-', 'term storage'), m('first-', 'and second-year'), m('MATH 137-', '138')], [{ join: '', sure: true }, { join: '-', sure: true }, { join: '- ', sure: true }, { join: '-', sure: true }]);
  assert.deepEqual([m('Franco-', 'Prussian war'), m('read-', 'ily-available'), m('snow-', 'pack'), m('psycholin-', 'guistic')], [{ join: '-', sure: true }, { join: '', sure: true }, { join: '-', sure: false }, { join: '', sure: false }], 'and which someone should look at');
  // What it checks before a year is saved: its own list, the order, headers it couldn't read, last year's titles.
  const bad = { subjects: [{ code: 'CS', courses: [{ ...cs.courses[1] }, { ...cs.courses[0], d: ['CS 115 LAB,LEC 0.50 is inside'] }] }], report: { ...r.report, ink: { pages: 9, read: 8 }, unread: [{ page: 4, text: 'CS 13X?' }] } };
  assert.deepEqual(checkBook(bad).problems, ["page 4: a header it couldn't read: CS 13X?", '9 characters in the columns, but 8 read', "in the chapter's list of subjects, but not read: PLAN", 'out of order: CS100', "another course's header inside: CS100"]);
  const last = new Map(Array.from({ length: 60 }, (_, i) => [`CS${100 + i}`, `Title ${i}`]));
  const many = { subjects: [{ code: 'CS', courses: [...last].map(([code, title], i) => ({ code, number: code.slice(2), title: i < 8 ? 'Another' : title, d: [], x: [] })) }], report: { ...r.report, list: new Map([['CS', '']]) } };
  assert.match(checkBook(many, [{ term: '0809', titles: last }]).problems.join(), /^8 of 60 titles differ from 0809's/);
  assert.deepEqual(['2007-02-05', '2008-04-07', '2006-11-20'].map(bookYear), [2007, 2008, 2007], 'made for the year that starts next');
});

test('ug book: 2008–09, made in Word, with two headers run into the course before', async () => {
  const { BOOKS, checkBook, readBookPdf } = await import('./lib/ugbook.mjs');
  const list = bookPage([[122, 126, 140, 'PLAN '], [122, 199, 240, 'Planning ']], 9);
  // Word's columns are further in on a page with an odd number.
  const page = (x) => bookPage([
    [68, x, x + 15, '13:4 ', 'b', 9],
    [89, x, x + 60, 'Planning ', 'b', 12],
    [115, x, x + 18, 'Notes ', '', 9],
    [130, x + 4, x + 112, 'Please view the Schedule of Classes to see ', 'i', 8],
    [139, x - 0.5, x + 80, 'when courses are offered. ', 'i', 8],
    [160, x, x + 83, 'PLAN 480      LEC,TST      0.5 ', 'b', 8],
    [169, x, x + 60, 'Theory of Planning ', 'b'],
    [177, x, x + 119, 'A full-time course of decision-making and long- ', ''],
    [185, x, x + 90, 'term thinking. ', ''],
    [193, x, x + 40, '[Offered: F,W] ', ''],
    [201, x + 8.5, x + 110, 'Prereq: Level at least 3A Planning ', 'i'],
    [210, x - 0.5, x + 70, 'studentsPLAN 490      ESS      1.0 ', 'i'],
    [218, x, x + 60, 'Senior Honours Essay ', 'b'],
    [226, x, x + 100, 'Practical experience in research. ', ''],
  ], 7);
  for (const [pages, x] of [[[...intro, list, page(89.8)], 89.8], [[...intro, list, { w: 612, h: 792, runs: [] }, page(126.3)], 126.3]]) {
    const r = readBookPdf(pages, BOOKS['0809']);
    const [s] = r.subjects;
    assert.deepEqual(s.notes.map((n) => n.text), ['Please view the Schedule of Classes to see when courses are offered.']);
    assert.deepEqual(s.courses.map((c) => [c.code, c.title, c.units, c.d, c.x]), [
      ['PLAN480', 'Theory of Planning', 0.5, ['A full-time course of decision-making and long-term thinking. [Offered: F,W]'], ['Prereq: Level at least 3A Planning students']],
      ['PLAN490', 'Senior Honours Essay', 1, ['Practical experience in research.'], []],
    ], `columns at ${x}`);
    assert.deepEqual(checkBook(r).problems, []);
  }
});

test('ug archive: a year read from its PDF, beside Open Data’s list of the same year', async () => {
  const { mkdtemp, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { saveTerm } = await import('./lib/gradarchive.mjs');
  const { loadUgArchive, subjectNotes, ugAppearances, ugOldSubjectPage, ugOldYearPage, yearSpans } = await import('./lib/ugarchive.mjs');
  const { diffAll } = await import('./lib/changes.mjs');
  const { retiredCourses, retiredPage } = await import('./lib/retired.mjs');
  const course = (code, title, units, id, more = {}) => ({ code, title, units, comp: 'LEC', id, d: ['Words about it.'], x: [], ...more });
  const dir = await mkdtemp(`${tmpdir()}/ugp-`);
  try {
    const store = { entries: {}, terms: {} };
    const cal = (term, label, subjects, more = {}) => saveTerm(store, { term, label, source: 'calendar', from: `https://x/${term}.pdf`, asOf: '2019-02-01', ...more }, subjects, dir);
    const od = (term, label, subjects) => saveTerm(store, { term, label, source: 'opendata', from: 'od' }, subjects, dir);
    await cal('1819', '2018–19', [{ code: 'WS', dept: "Women's Studies", notes: [{ m: '1', t: 'See Note 2.' }], courses: [course('WS101', 'Women', 0.5, '009029'), course('WS202', 'Gone', 1, '009030')] }, { code: 'FILM', dept: null, courses: [course('FILM246W', 'German Film (WLU)', 0.5, '015001')] }]);
    // Open Data's 2019–20 first, as it was; then the calendar's PDF with that list kept beside it.
    await od('1920', '2019–20', [{ code: 'GSJ', courses: [course('GSJ101', 'Gender', null, '009029')] }, { code: 'FILM', courses: [course('FILM246W', 'German Film (WLU)', null, '015001')] }]);
    await cal('1920', '2019–20', [{ code: 'GSJ', dept: 'Gender and Social Justice', courses: [course('GSJ101', 'Gender', 0.5, '009029')] }], { catalog: { from: 'od', subjects: store.terms['1920'].subjects } });
    await od('2021', '2020–21', [{ code: 'GSJ', courses: [course('GSJ101', 'Gender', null, '009029'), course('GSJ102', 'New', null, '009031')] }, { code: 'FILM', courses: [course('FILM246W', 'German Film (WLU)', null, '015001')] }]);
    const cats = await loadUgArchive({ dir });
    const [y18, y19, y20] = cats;
    assert.ok(store.terms['1920'].catalog.subjects.every((s) => s.courses.every((k) => store.entries[k])), 'the list beside it keeps its entries');
    assert.deepEqual([...y19.courses.values()].map((c) => [c.code, Boolean(c.unprinted), c.units]), [['GSJ101', false, 0.5], ['FILM246W', true, null]]);
    assert.deepEqual([y18.names.get('WS'), y20.names.get('GSJ')], ["Women's Studies", 'Gender and Social Justice'], 'a year with no names of its own borrows the nearest one’s');
    // Calendar against calendar, then Open Data against Open Data: like with like on both sides of 2019–20.
    const [a, b] = diffAll(cats);
    assert.deepEqual([a.from, a.to, b.from, b.to], [y18, y19, y19, y20]);
    assert.deepEqual([...a.items.values()].map((e) => [e.code, e.state, e.to ?? e.was ?? null]), [['WS101', 'gone', ['GSJ101']], ['WS202', 'gone', null], ['GSJ101', 'new', ['WS101']]], 'FILM 246W is in the catalog still: not gone');
    assert.deepEqual([b.listing, ...b.items.values()].map((e) => e.code ?? e), [true, 'GSJ102']);
    // The pages.
    const linkable = { has: () => false, href: () => null, retired: new Set() };
    const args = { nav: '', linkable, builtAt: new Date(), version: 'v' };
    const ws = ugOldSubjectPage({ ...args, cat: y18, subject: 'WS', courses: y18.bySubject.get('WS') });
    assert.match(ws, /<h1>Women&#39;s Studies \(WS\)<\/h1>|<h1>Women's Studies \(WS\)<\/h1>/);
    assert.match(ws, /2 courses in the <span class="nb">2018–19<\/span> Undergraduate Calendar, as of February 1, 2019\./);
    assert.match(ws, /<li id="note-1"><span class="nm">1\.<\/span> See Note 2\.<\/li>/);
    const film = ugOldSubjectPage({ ...args, cat: y19, subject: 'FILM', courses: y19.bySubject.get('FILM') });
    assert.match(film, /1 course in Waterloo’s course catalog for Winter 2020 and Spring 2020, from <a [^>]*>UW Open Data<\/a>\. The <span class="nb">2019–20<\/span> calendar didn’t print them\./);
    assert.match(ugOldYearPage({ ...args, cat: y19 }), /1 course in 1 subject in the <span class="nb">2019–20<\/span> Undergraduate Calendar, as of February 1, 2019\. 1 more course is only in Waterloo’s course catalog\./);
    assert.match(subjectNotes([{ t: 'First.' }, { m: '1', t: 'a\nb' }, { m: '•', d: 1, t: 'c' }, { m: '2', t: 'd' }], linkable), /<p>First\.<\/p><ul><li id="note-1"><span class="nm">1\.<\/span> a<br>b<ul><li><span class="nm">•<\/span> c<\/li><\/ul><\/li><li id="note-2"><span class="nm">2\.<\/span> d<\/li><\/ul><\/details>/);
    // A course that left before Open Data's records still has a page: its last calendar entry.
    const ug = ugAppearances(cats);
    const gone = retiredCourses({ history: null, archive: new Map(), current: new Set(['GSJ101', 'GSJ102']), ug });
    assert.deepEqual([...gone.keys()].sort(), ['FILM246W', 'WS101', 'WS202']);
    const page = retiredPage({ r: gone.get('WS202'), known: linkable, mentions: new Map(), builtAt: new Date(), version: 'v' });
    assert.match(page, /No longer offered\. It was last in the 2018–19 Undergraduate Calendar\./);
    assert.match(page, /1\.00 units/);
    assert.match(page, /<h2 id="ug-h">In older Undergraduate Calendars<\/h2><ul class="versions"><li><a href="\/1819\/ws\/#WS202">2018–19<\/a><\/li><\/ul>/);
    assert.equal(yearSpans([1995, 1996, 1997, 2012]), '1995–96 to 1997–98 and 2012–13');
  } finally {
    await rmr(dir, { recursive: true, force: true });
  }
});

test('reddit: the section folds from its heading', async () => {
  const { redditSection } = await import('./lib/reddit.mjs');
  const html = redditSection('CS135', [{ post: 'abc', t: 1.73e9, title: 'CS 135 help', score: 3, n: 2, in: 'post' }], { through: 1.74e9 }, { slug: 'cs135' });
  assert.match(html, /^<section class="reddit" aria-labelledby="reddit-h"><details class="rd-fold" data-fold="reddit" open>\s*<summary><h2 id="reddit-h">On r\/uwaterloo<\/h2><\/summary>/);
  assert.match(html, /<\/details><\/section>$/);
});

test('not found: a code that doesn’t exist suggests its nearest neighbours, same hundred first', async () => {
  const { nearby } = await import('../site/route.js');
  const rows = ['CS100', 'CS135', 'CS341', 'CS418', 'CS431', 'CS432', 'CS440', 'CS480', 'CS486', 'CS499T', 'CS519', 'MATH421'].map((c) => [c, '']);
  rows.push(['CS420', 'Old', 1]);
  rows.push(['CS422', 'Current', 0]);
  assert.deepEqual(nearby('cs421', rows, 6).map((r) => r[0]), ['CS422', 'CS418', 'CS431', 'CS432', 'CS440', 'CS480'], 'still offered first');
  assert.equal(nearby('cs421', rows, 20).at(-1)[0], 'CS420', 'no longer offered: after every current one');
  assert.deepEqual(nearby('CS 199', rows, 3).map((r) => r[0]), ['CS135', 'CS100', 'CS341']);
  assert.deepEqual(nearby('cs-9', rows, 2).map((r) => r[0]), ['CS100', 'CS135']);
  assert.deepEqual(nearby('database', rows), []);
  assert.deepEqual(nearby('xyz421', rows), []);
});

// ---------------- UW Flow ----------------

test('uwflow: ratings and reviews from the GraphQL API, paged, cached a week, removals honoured', async () => {
  const http = await import('node:http');
  const { mkdtemp, writeFile: wf, readFile: rf, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const none = { liked: null, easy: null, useful: null, filled_count: 0, comment_count: 0 };
  const rated = { cs135: { liked: 0.781, easy: 0.452, useful: 0.8, filled_count: 1234, comment_count: 456 }, mse211: { liked: 0.5, easy: 0.25, useful: 1, filled_count: 2, comment_count: 0 } };
  const courses = Array.from({ length: 1001 }, (_, i) => ['cs135', 'mse211'][i] ?? `zz${100 + (i % 800)}`).map((code) => ({ code, rating: rated[code] ?? none }));
  const base = { liked: 1, course_easy: 4, course_useful: 0, course_review_rating: null, prof: null, course: { code: 'cs135' } };
  const reviews = [
    { ...base, id: 1, created_at: '2019-01-05T10:00:00Z', course_comment: 'Old but helpful.', course_review_rating: { upvote_count: 30 } },
    { ...base, id: 2, created_at: '2025-03-02T10:00:00Z', liked: 0, course_easy: 1, course_useful: 2, course_comment: 'Racket   is\r\n\r\n\r\nfine', prof: { code: 'ann_lee', name: 'Ann Lee' } },
    { ...base, id: 3, created_at: '2025-04-02T10:00:00Z', course_comment: 'Take it.' },
    { ...base, id: 4, created_at: '2025-04-02T10:00:00Z', course_comment: 'Of a course UW Flow has no page for.', course: { code: 'yy999' } },
    { ...base, id: 5, created_at: '2026-01-02T10:00:00Z', course_comment: 'https://pastebin.com/abc' },
    { ...base, id: 6, created_at: '2025-05-02T10:00:00Z', course_comment: 'meh' },
  ];
  const ofProfs = [{ id: 2, created_at: '2025-03-02T10:00:00Z', course: { code: 'cs135' } }, { id: 7, created_at: '2026-02-02T10:00:00Z', course: { code: 'cs135' } }, { id: 8, created_at: '2012-02-02T10:00:00Z', course: { code: 'mse211' } }];
  const renamed = [{ code: 'msci211', course: { code: 'mse211' } }];
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const ch of req) body += ch;
    const { query, variables } = JSON.parse(body);
    const [key, name, all] = query.includes('course_alias(') ? ['course_alias', 'renamed', renamed] : query.includes('prof_comment') ? ['review', 'of profs', ofProfs] : query.includes('review(') ? ['review', 'review', reviews] : ['course', 'course', courses];
    calls.push([name, variables.offset]);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ data: { [key]: all.slice(variables.offset, variables.offset + variables.limit) } }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  process.env.UWFLOW_GRAPHQL = `http://127.0.0.1:${server.address().port}/graphql`;
  const dir = await mkdtemp(`${tmpdir()}/flow-`);
  const quiet = { log() {}, warn() {} };
  try {
    const { loadFlow, flowLine, flowOf, flowSection } = await import(`./lib/uwflow.mjs?${Date.now()}`);
    const path = `${dir}/flow.json`;
    await wf(`${dir}/removed.txt`, '# taken down\n3\n');
    const now = Date.parse('2026-11-09T12:00:00Z');
    const flow = await loadFlow({ path, now, pause: 0, log: quiet, removedPath: `${dir}/removed.txt`, enabled: true });
    assert.deepEqual(calls, [['course', 0], ['course', 1000], ['review', 0], ['of profs', 0], ['renamed', 0]], 'two pages of courses, then what was written');
    assert.deepEqual(Object.keys(flow.courses), ['CS135', 'MSE211'], 'only courses someone rated or reviewed');
    const c = flow.courses.CS135;
    assert.equal(c.ratings, 1234);
    assert.equal(c.reviews, 4, 'every one with words in it, those of a prof alone too, each once; not a bare link, nor one taken down');
    assert.equal(c.newest, '2026-02-02', 'the newest of them all');
    assert.deepEqual(c.top.map((t) => t.id), [2, 1], 'newest first; one taken down and a word or two aren’t shown');
    assert.equal(c.top[0].text, 'Racket is\n\nfine');
    assert.doesNotMatch(await rf(path, 'utf8'), /author|full_name|prof_comment/, 'no names of who wrote them, nor what they said of a prof');
    // A week later than the copy: fetched again. Within the week: not. One of another shape: fetched again too.
    calls.length = 0;
    await loadFlow({ path, now: now + 3 * 86_400_000, pause: 0, log: quiet, enabled: true });
    assert.equal(calls.length, 0, 'cached for a week');
    const before = { fetchedAt: new Date(now).toISOString(), courses: { CS135: { liked: 0.5, easy: 0.5, useful: 0.5, ratings: 10, comments: 3, top: [{ id: 1, text: 'x' }] } } };
    await wf(`${dir}/before.json`, JSON.stringify(before));
    await loadFlow({ path: `${dir}/before.json`, now, pause: 0, log: quiet, enabled: true });
    assert.equal(calls.length, 5);
    server.close();
    const stale = await loadFlow({ path, now: now + 9 * 86_400_000, pause: 0, log: quiet, enabled: true });
    assert.equal(stale.courses.CS135.ratings, 1234, 'UW Flow down: the last copy is used');
    assert.equal(await loadFlow({ path: `${dir}/none.json`, now, pause: 0, log: quiet, enabled: true }), null, 'no copy and no UW Flow: nothing');
    await wf(`${dir}/before.json`, JSON.stringify(before));
    const older = await loadFlow({ path: `${dir}/before.json`, now, pause: 0, log: quiet, enabled: true });
    assert.deepEqual([older.courses.CS135.ratings, older.courses.CS135.reviews, flowSection(flowOf(older, 'CS135'))], [10, 0, ''], 'UW Flow down and only a copy of the old shape: its ratings, and no reviews');

    // The numbers go under the course's name, and lead to what people wrote.
    const f = flowOf(flow, 'CS135');
    assert.equal(flowLine(f), '<p class="rate" data-own><a href="#flow-h"><span><b>78%</b> liked</span> <span><b>45%</b> easy</span> <span><b>80%</b> useful</span></a> <a class="rate-go" href="#flow-h">Read 4 reviews</a> <span class="t">1,234 ratings on UW Flow</span></p>');
    assert.match(flowLine({ ...f, reviews: 0 }), /^<p class="rate" data-own><a href="https:\/\/uwflow\.com\/course\/cs135">(?!.*Read)/, 'nothing written: to UW Flow itself');
    assert.equal(flowOf(flow, 'CS999'), null);
    assert.equal(flowLine(null) + flowSection(null), '');
    assert.equal(flowOf(null, 'CS135'), null, 'without UW Flow, nothing');

    const html = flowSection(f, { now, ran: () => 4, version: 'v1' });
    assert.match(html, /^<section class="uwflow" aria-labelledby="flow-h" data-codes="CS135" data-newest="2026-02-02" data-out="3"><details class="rd-fold" data-fold="uwflow" open>\s*<summary><h2 id="flow-h">Reviews on UW Flow<\/h2><\/summary>/);
    assert.doesNotMatch(html, /78%/, 'not said twice');
    assert.match(flowSection(f, { stats: true }), /<b>78%<\/b> liked[\s\S]*From 1,234 ratings\./, 'a page without them under its name says them here');
    assert.match(html, /The newest of 4, as written\./);
    assert.match(html, /<time datetime="2025-03-02">Mar 2, 2025<\/time> · Ann Lee<\/p>\s*<p class="fr-q">Racket is<br>fine<\/p>\s*<p class="fr-f">didn’t like it · easy 2\/5 · useful 3\/5<\/p>/, 'its date and prof, its words, then the five steps as UW Flow draws them');
    assert.match(html, /liked it · easy 5\/5 · useful 1\/5 · 30 found this helpful/);
    assert.match(html, /<a class="more" href="https:\/\/uwflow\.com\/course\/cs135">Read all 4<\/a>/, 'without a script it goes to UW Flow');
    assert.match(html, /<script type="module" src="\/reviews\.js\?v=v1">/);
    // Writing one: straight to its button there.
    assert.match(html, /Taken it\?<\/span> <a class="more" href="https:\/\/uwflow\.com\/course\/cs135\?review#:~:text=Add%20your%20review" target="_blank" rel="noopener">Review CS 135 on UW Flow<\/a>/);
    assert.doesNotMatch(html, /Nobody’s written/, 'a fresh one: nothing about how old it is');
    assert.match(flowSection(f, { now: Date.parse('2028-01-01'), ran: () => 1 }), /Nobody’s written one since February 2026, and it has run once since\. <\/span>Taken it\?/);
    assert.doesNotMatch(flowSection(f, { now: Date.parse('2028-01-01'), ran: () => 0 }), /Nobody’s written/, 'nobody could have');

    // One course under two codes, and one renamed since.
    const pair = flowOf(flow, 'MSCI211', ['CS135', 'MSE211', 'NOPE1']);
    assert.deepEqual([pair.code, pair.own.ratings, pair.also.map(([x]) => x), pair.reviews], ['MSE211', 2, ['CS135'], 5], 'under its new name, once; a code UW Flow has nothing for is left out');
    assert.match(flowLine(pair), /Read 5 reviews, 4 as CS 135<\/a> <span class="t">2 ratings on UW Flow/, 'whose they are, when there are more of them than ratings');
    const two = flowSection(pair, { now });
    assert.match(two, /data-codes="MSE211 CS135"/);
    assert.match(two, /CS 135 is the same course: 78% liked, 45% easy, 80% useful there, from 1,234 ratings\./, 'their numbers stay apart');
    assert.match(two, /Mar 2, 2025<\/time> · for CS 135 · Ann Lee/, 'and each review says which it was for');
    const twin = flowOf({ courses: { CS135: c }, renamed: {} }, 'SE135', ['CS135']);
    assert.equal(flowLine(twin), '<p class="rate"><a class="rate-go" href="#flow-h">Read 4 reviews</a> <span class="t">of CS 135, the same course, on UW Flow</span></p>', 'rated only under its other code');
    assert.match(flowSection(flowOf(flow, 'MSE211'), { now }), /One, about the prof\.[\s\S]*>Read it<\/a>/, 'only a prof’s: said, and a tap away');
  } finally {
    server.close();
    delete process.env.UWFLOW_GRAPHQL;
    await rmr(dir, { recursive: true, force: true });
  }
});

test('reviews: what UW Flow answers, narrowed by prof, topic and words, and drawn', async () => {
  const { TOPICS, finder, itemHtml, narrow, profsOf, rateHtml, readAnswer, topicsOf, writeUrl } = await import('../site/reviews.js');
  const row = (id, o = {}) => ({ id, created_at: '2026-01-01T00:00:00Z', liked: null, course_easy: null, course_useful: null, course_comment: null, course_review_rating: { upvote_count: 0 }, prof: null, prof_clear: null, prof_engaging: null, prof_comment: null, prof_review_rating: { upvote_count: 0 }, ...o });
  const ann = { code: 'ann_lee', name: 'Ann Lee' };
  const bo = { code: 'bo_wu', name: 'Bo Wu' };
  const got = readAnswer(
    [
      { code: 'sci252', rating: { liked: 1, easy: 0.25, useful: 0.75, filled_count: 2 }, reviews: [row(1, { created_at: '2024-04-23T09:00:00Z', liked: 1, course_easy: 1, course_useful: 3, course_comment: 'No midterm. Don’t skip the finals week; the final project is fun', course_review_rating: { upvote_count: 2 }, prof: ann, prof_clear: 4, prof_engaging: 3, prof_comment: 'Clear!' }), row(2, { created_at: '2026-04-23T09:00:00Z', liked: 0, course_comment: 'Start early: the art of the final exam', prof: bo }), row(3, { liked: 1, prof: ann, prof_clear: 2 }), row(4, { course_comment: ' \n ' }), row(5, { course_comment: 'taken down' })] },
      { code: 'phil252', rating: { liked: 0.5, easy: 0.75, useful: 0, filled_count: 2 }, reviews: [row(6, { created_at: '2020-02-19T00:00:00Z', liked: 0, course_comment: 'Quite boring', prof: ann, prof_review_rating: { upvote_count: 5 } })] },
    ],
    new Set([5]),
  );
  assert.deepEqual(got.list.map((r) => [r.id, r.course]), [[2, 'SCI252'], [1, 'SCI252'], [6, 'PHIL252']], 'newest first; an empty one, a rating alone and one taken down aren’t in it');
  assert.equal(got.rows.length, 5, 'though a rating still counts towards its prof');
  assert.deepEqual(got.ratings.PHIL252, { liked: 0.5, easy: 0.75, useful: 0, ratings: 2 });

  const ids = (at) => narrow(got.list, at).map((r) => r.id);
  assert.deepEqual(ids(), [2, 1, 6]);
  assert.deepEqual(ids({ view: 'helpful' }), [6, 1, 2], 'votes on either half');
  assert.deepEqual(ids({ view: 'liked' }), [1]);
  assert.deepEqual(ids({ view: 'not', prof: 'Ann Lee' }), [6]);
  assert.deepEqual(ids({ topic: 'final' }), [2, 1], '“finals week”, not “final project”');
  assert.deepEqual(ids({ q: 'art' }), [2], 'a word’s start: not “start”');
  assert.deepEqual(ids({ q: 'FINAL don\'t' }), [1], 'every word, any case, either apostrophe');
  assert.deepEqual(ids({ q: 'lee' }), [1, 6], 'a prof’s name');
  assert.deepEqual(ids({ q: 'phil 252' }), [6], 'the other code');
  assert.deepEqual(ids({ q: 'nothing like it' }), []);
  assert.ok(topicsOf(got.list[1]).has('midterm') && topicsOf(got.list[1]).has('projects') && !topicsOf(got.list[1]).has('attendance'));
  assert.ok(!topicsOf({ text: 'Finally over. The curve-ball question. My final grade was fine', onProf: '' }).size, 'not “finally”, a curve ball or a final grade');
  assert.ok(TOPICS.every(([, re]) => re.flags.includes('g') && re.flags.includes('i')));

  const [a, b] = profsOf(got.rows, '2023-12-31');
  assert.deepEqual([a.name, a.n, a.lately, a.ratings, a.liked, a.clear, a.engaging], ['Ann Lee', 2, 1, 3, 2 / 3, 0.75, 0.75]);
  assert.deepEqual([b.name, b.clear], ['Bo Wu', null], 'nobody rated how clear: nothing said');
  assert.deepEqual(profsOf([...got.rows, { ...got.list[0], prof: 'Ann Lee', profCode: 'ann_lee_2' }], '2023-12-31').map((p) => [p.name, p.code, p.n]), [['Ann Lee', 'ann_lee', 3], ['Bo Wu', 'bo_wu', 1]], 'one UW Flow has twice is one here');

  // Drawn as it was written, and only as text.
  const one = itemHtml(got.list[1], { page: 'SCI252', find: finder({ topic: 'final', q: 'cl' }) });
  assert.match(one, /<p class="fr-h"><time datetime="2024-04-23">Apr 23, 2024<\/time> · Ann Lee<\/p>/);
  assert.match(one, /the <mark>finals<\/mark> week; the final project/);
  assert.match(one, /<b>The prof:<\/b> <mark>Cl<\/mark>ear!/);
  assert.match(one, /liked it · easy 2\/5 · useful 4\/5 · clear 5\/5 · engaging 4\/5 · 2 found this helpful/);
  assert.match(itemHtml(got.list[2], { page: 'SCI252' }), /· for PHIL 252 · Ann Lee/);
  const nasty = itemHtml({ ...got.list[0], text: '<img src=x onerror=alert(1)>', prof: '<b>x</b>', date: '"><script>' }, { find: finder({ q: 'img' }) });
  assert.doesNotMatch(nasty, /<img|<script|<b>x/);
  assert.match(nasty, /&lt;<mark>img<\/mark> src=x/);
  const long = { ...got.list[0], text: `${'word '.repeat(300)}the end` };
  assert.match(itemHtml(long), /word<span class="fr-cut">… <button type="button">the rest<\/button><\/span><span hidden> word[\s\S]*the end<\/span><\/p>/, 'a long one is cut at a word, with the rest a tap away');
  assert.doesNotMatch(itemHtml(long, { find: finder({ q: 'end' }) }), /fr-cut/, 'but not when what was looked for is past the cut');
  assert.doesNotMatch(itemHtml({ ...long, text: 'word '.repeat(150) }), /fr-cut/, 'nor for a few words');
  assert.deepEqual(finder({ topic: 'midterm', q: 'mid' })('No midterm, mid-term.'), [[3, 10], [12, 20]], 'marks that overlap run together');
  assert.equal(rateHtml(got.ratings.SCI252, 1, '#flow-h'), '<a href="#flow-h"><span><b>100%</b> liked</span> <span><b>25%</b> easy</span> <span><b>75%</b> useful</span></a> <a class="rate-go" href="#flow-h">Read the review</a> <span class="t">2 ratings on UW Flow</span>');
  assert.equal(writeUrl('SCI252'), 'https://uwflow.com/course/sci252?review#:~:text=Add%20your%20review');
});


test('schedules: a finished course is asked about only in terms it could have run', async () => {
  const { plan } = await import('./schedules.mjs');
  const gone = await plan({ current: new Set(['CS135']) });
  const span = (code) => [gone.get(code)?.[0], gone.get(code)?.at(-1)];
  assert.deepEqual(span('AFM228'), ['1045', '1115'], 'last in the 2009–10 calendar: to a year after it');
  assert.deepEqual(span('GEOG416'), ['1045', '1201'], 'in a calendar uwloo had already asked about: as before');
  assert.equal(gone.has('CS135'), false);
});

test('schedules: WClasses pages for current courses, its API for gone ones, checks first, failures asked again', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { main } = await import('./schedules.mjs');
  const { loadSchedules, mainSections } = await import('./lib/schedules.mjs');
  const cls = (type, num, cap, tot, inst, start = 10) => ({ section: { type, num }, enrolCap: cap, enrolTotal: tot, instructor: inst, time: { startTime: { hours: start, mins: 0 }, endTime: { hours: start + 1, mins: 20 }, days: ['T', 'Th'] } });
  assert.deepEqual(mainSections([cls('TUT', '101', 30, 20, ''), cls('LEC', '002', 90, 80, 'B'), cls('LEC', '001', 90, 85, 'A')]).map((r) => r[0]), ['LEC 001', 'LEC 002']);
  const { row } = await import('./lib/schedules.mjs');
  assert.deepEqual(row({ ...cls('LEC', '001', 60, 61, 'Insley,Margaret'), time: { startTime: { hours: 10, mins: 30 }, endTime: { hours: 11, mins: 20 }, days: ['MWFRCH'] } }).slice(3), ['10:30-11:20 MWF', 'Insley,Margaret', 'RCH'], 'a building read into the days moves to the room');
  assert.deepEqual(row({ ...cls('LEC', '001', 60, 60, 'Li'), buildingCode: 'AL', roomNumber: '116' }).at(-1), 'AL 116');
  assert.deepEqual(mainSections([cls('SEM', '001', 15, 12, 'C', 13)]), [['SEM 001', 15, 12, '13:00-14:20 TTh', 'C', '']]);
  const nextPage = (schedule) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { schedule: JSON.stringify(schedule) } } })}</script></html>`;
  const asked = [];
  let flaky = 3; // every retry in one run
  const fetchImpl = async (url) => {
    const u = new URL(url);
    asked.push(u.pathname + u.search);
    const q = u.searchParams;
    const res = (status, body) => ({ status, text: async () => body });
    if (u.pathname === '/api/get-schedule') {
      if (q.get('subjectCode') === 'ECON' && q.get('catalogNumber') === '355' && q.get('term') === '1159') return res(200, JSON.stringify({ 1159: [cls('LEC', '001', 60, 60, 'Li, Hongxiu')] }));
      if (q.get('catalogNumber') === '355' && q.get('term') === '1079') return res(200, JSON.stringify({ 1079: [cls('LEC', '001', 60, 60, 'Insley, Margaret')] }));
      if (q.get('term') === '1089' && flaky-- > 0) return res(500, 'oops');
      return res(200, '{}');
    }
    if (q.get('subjectCode') === 'cs' && q.get('catalogNumber') === '135') return res(200, nextPage({ 1159: [cls('LEC', '001', 100, 99, 'Doe, Jane'), cls('TUT', '101', 50, 40, '')], 1161: [] }));
    return res(404, 'not found');
  };
  const dir = await mkdtemp(`${tmpdir()}/sched-`);
  const log = { log() {}, warn() {} };
  const opts = { fetchImpl, log, dir, pause: 0, workers: 1, currentCodes: new Set(['CS135']) };
  let out = await main(['--only', 'CS135,ECON355'], opts);
  assert.ok(asked[0].includes('ECON') && asked[0].includes('1159'), 'the checks come first');
  let s = await loadSchedules(dir);
  assert.deepEqual(s.get('CS135'), { v: 2, via: 'page', read: s.get('CS135').read, terms: { 1159: [['LEC 001', 100, 99, '10:00-11:20 TTh', 'Doe, Jane', '']] } });
  assert.deepEqual(s.get('ECON355').terms, { 1079: [['LEC 001', 60, 60, '10:00-11:20 TTh', 'Insley, Margaret', '']], 1159: [['LEC 001', 60, 60, '10:00-11:20 TTh', 'Li, Hongxiu', '']] });
  assert.ok(!s.get('ECON355').asked.includes('1089'), 'a failed request isn’t "nothing that term"');
  assert.ok(s.get('ECON355').asked.includes('1091'), 'an empty answer is recorded as asked');
  assert.equal(out.failed, 1);
  const before = asked.length;
  out = await main(['--only', 'ECON355'], opts);
  assert.ok(asked.slice(before).some((x) => x.includes('term=1089')), 'asked again next run');
  assert.ok(!asked.slice(before).some((x) => x.includes('term=1091')), 'not the ones already answered');
  // Checks failing: nothing saved, the run fails.
  const bad = await mkdtemp(`${tmpdir()}/sched-`);
  const prev = process.exitCode;
  out = await main([], { ...opts, dir: bad, fetchImpl: async () => ({ status: 200, text: async () => '{}' }) });
  assert.equal(out.error, 'checks failed');
  assert.equal(process.exitCode, 1);
  process.exitCode = prev;
  assert.equal((await loadSchedules(bad)).size, 0);
});

test('offerings: every term since 2001, clickable, Taught by, one-student sections with their professor', async () => {
  const { summarize, offeringsSection, personName, termsWithData } = await import('./lib/offerings.mjs');
  const { calendarInstructor } = await import('./lib/retired.mjs');
  assert.equal(personName('Insley,Margaret Caren'), 'Margaret Insley');
  assert.equal(personName('Li,Hongxiu'), 'Hongxiu Li');
  const e = {
    v: 2,
    terms: {
      1051: [['LEC 001', 60, 61, '10:30-11:20 MWF', 'Insley,Margaret', 'AL']],
      1105: [['LEC 001', 1, 1, '', 'Insley,Margaret Caren', '']],
      1109: [['LEC 001', 60, 59, '13:00-14:20 TTh', 'Insley,Margaret Caren', 'AL 116'], ['LEC 002', 1, 1, '', '', '']],
      1129: [['LEC 001', 60, 42, '13:00-14:20 TTh', 'Jefferson,Robert', '']],
      1159: [['LEC 001', 60, 60, '10:00-11:20 TTh', 'Li,Hongxiu', 'AL 116']],
    },
  };
  const s = summarize(e);
  assert.deepEqual(s.ran.map((t) => t.term), ['1051', '1109', '1129', '1159'], 'a term with only a one-student section isn’t "ran"');
  assert.deepEqual(s.taughtBy, [['Margaret Insley', 2], ['Hongxiu Li', 1], ['Robert Jefferson', 1]]);
  assert.equal(s.usual, '3 Fall, 1 Winter');
  const html = offeringsSection('ECON355', e, { current: false });
  assert.match(html, /Ran in 4 terms, Winter 2005 to Fall 2015: 3 Fall, 1 Winter\./);
  assert.match(html, /<a class="og on" href="#t1159"[^>]*>1<\/a>/);
  assert.match(html, /<a class="og solo" href="#t1105"/);
  assert.match(html, /Individual arrangements \(one student\): <a href="#t1105">S10<\/a> with Margaret Insley · <a href="#t1109">F10<\/a>\./);
  assert.match(html, /id="t1109"[\s\S]*LEC 002[\s\S]*individual arrangement, 1 student/);
  assert.match(html, /<td>TTh 10:00–11:20<\/td><td>AL 116<\/td><td>Hongxiu Li/);
  assert.ok(html.indexOf('og-y">2015') < html.indexOf('og-y">2005'), 'newest year first');
  assert.ok(!html.includes('og-y">2016'), 'a course that’s gone stops at its last year');
  assert.ok(offeringsSection('CS135', e).includes('og-y">2026'), 'a current course runs to now');
  assert.equal(offeringsSection('X', { terms: {} }), '');
  assert.deepEqual([...termsWithData(e)].sort(), ['1051', '1105', '1109', '1129', '1159']);
  assert.equal(calendarInstructor(['3 hours per week (Winter term) Instructor: Dutt, Schuster Purpose: To understand how to sim']), 'Dutt, Schuster');
  assert.equal(calendarInstructor(['3 hours per week, Fall term Instructor: to be announced']), null);
  assert.equal(calendarInstructor(['Prereq: Consent of Instructor']), null);
});

test('term archive: Open Data terms saved like data/schedules, finished terms once, the grid carries on past WClasses', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { main, toRows, loadOdTerms } = await import('./term-archive.mjs');
  const { offeringsSection } = await import('./lib/offerings.mjs');
  const sec = (comp, s, cap, enrl, start, end, days) => ({ comp, sec: s, cap, enrl, meets: start ? [{ days, start, end, date: null }] : [] });
  assert.deepEqual(toRows([sec('TUT', '101', 30, 20, '13:30', '14:20', 'F'), sec('LEC', '002', 90, 80, '08:30', '09:50', 'TTh'), sec('LEC', '001', 90, 88, '10:00', '11:20', 'TTh')]), [
    ['LEC 001', 90, 88, '10:00-11:20 TTh', '', ''],
    ['LEC 002', 90, 80, '8:30-9:50 TTh', '', ''],
  ]);
  const dir = await mkdtemp(`${tmpdir()}/tod-`);
  const offerings = { terms: { 1265: { published: true }, 1269: { published: true }, 1259: { published: false } }, rows: { 1265: [{ subject: 'CS', number: '135' }], 1269: [{ subject: 'CS', number: '135' }, { subject: 'CS', number: '136' }] } };
  const asked = [];
  const fetchClasses = async (term, r) => {
    asked.push(`${term} ${r.number}`);
    return r.number === '135' ? [{ courseComponent: 'LEC', classSection: 1, maxEnrollmentCapacity: 100, enrolledStudents: term === '1265' ? 97 : 60, scheduleData: [{ classMeetingStartTime: '2026-01-01T10:30:00', classMeetingEndTime: '2026-01-01T11:20:00', classMeetingWeekPatternCode: 'YNYNYNN' }] }] : null;
  };
  const log = { log() {}, warn() {} };
  const now = new Date('2026-11-16T12:00:00Z');
  await main(['--terms', '1265,1269'], { now, dir, fetchClasses, offerings, log });
  const od = await loadOdTerms(dir);
  assert.deepEqual(od.get('1265'), { term: '1265', read: '2026-11-16', final: true, source: 'UW Open Data', courses: { CS135: [['LEC 001', 100, 97, '10:30-11:20 MWF', '', '']] } });
  assert.equal(od.get('1269').final, false, 'the term in progress');
  asked.length = 0;
  await main([], { now, dir, fetchClasses, offerings: { ...offerings, terms: { ...offerings.terms } }, log });
  assert.ok(!asked.some((x) => x.startsWith('1265')), 'a finished term already read isn’t read again');
  assert.ok(asked.some((x) => x.startsWith('1269')), 'the term in progress is');
  // The grid: an Open Data Spring 2026 replaces WClasses’ early read, and Fall 2026 is a term like any other.
  const entry = { terms: { 1261: [['LEC 001', 100, 99, '', 'Doe,Jane', '']], 1265: [['LEC 001', 100, 97, '10:30-11:20 MWF', '', '']], 1269: [['LEC 001', 100, 60, '10:30-11:20 MWF', '', '']] } };
  const whole = new Set(['1265', '1269']);
  const html = offeringsSection('CS135', entry, { through: '1269', whole, now });
  assert.match(html, /href="#t1269"/);
  assert.ok(!html.includes('before enrolment settled'), 'no "not final" note when the term came from Open Data');
  assert.match(html, /href="#t1261"/);
  const older = offeringsSection('CS135', { ...entry, terms: { ...entry.terms, 1259: [['LEC 001', 100, 98, '', '', '']] } }, { through: '1269', now });
  assert.match(older, /aria-label="Winter 2025: nothing on WClasses"/, 'before the last term read: "nothing", not "no data"');
  assert.match(offeringsSection('CS135', { terms: { 1259: entry.terms[1261], 1269: entry.terms[1269] } }, { through: '1269', whole, now }), /aria-label="Spring 2026: didn’t run"/, 'a term read whole says so');
});

// ---------------- the timetable planner (uwloo.ca/timetable) ----------------

const P = await import('../site/timetable/solve.js');
const { run: planRun } = await import('../site/timetable/run.js');
const { icsFile } = await import('../site/timetable/ics.js');
const { plannerData, plannerMoved, plannerPage } = await import('./lib/planner.mjs');
const { runInNewContext: runScript } = await import('node:vm');
const TERM = { from: '2027-01-06', to: '2027-04-06' };
const MWF = 1 | 4 | 16;
const TTh = 2 | 8;
// [comp, sec, assoc, class, cap, enrolled, meets]
const lec = (sec, assoc, cls, mask, s, e, enrl = 10, cap = 100) => ['LEC', sec, assoc, cls, cap, enrl, [[mask, s, e]]];
const tut = (sec, assoc, cls, mask, s, e, enrl = 10, cap = 30) => ['TUT', sec, assoc, cls, cap, enrl, [[mask, s, e]]];
const plan = (entries, prefs = {}) => Object.assign(planRun(P, TERM, entries, { ...P.DEFAULTS, ...prefs }), { prefs: { ...P.DEFAULTS, ...prefs } });
const picked = (res, entries, i = 0) =>
  res.schedules[i].picks.map(([ci, comp, oi]) => {
    const code = Object.keys(entries)[ci];
    const built = P.buildCourse(code, entries[code], TERM, res.prefs ?? P.DEFAULTS);
    return `${code} ${comp} ${built.opts[comp][oi].section.sec}`;
  });

test('planner: a tutorial goes with its own lecture, or any lecture when its number is 99', () => {
  const entries = {
    CS136: ['Elementary Algorithm Design', [lec('001', 1, 5001, MWF, 510, 560), lec('002', 2, 5002, MWF, 630, 680), tut('101', 1, 5101, 1, 870, 920), tut('102', 2, 5102, 2, 870, 920)]],
    MATH138: ['Calculus 2', [lec('001', 1, 6001, MWF, 690, 740), tut('101', 99, 6101, 4, 900, 950)]],
  };
  const res = plan(entries);
  assert.equal(res.schedules.length, 2, 'two CS 136 lectures, each with only its own tutorial');
  for (let i = 0; i < 2; i++) {
    const p = picked(res, entries, i);
    const l = p.find((x) => x.startsWith('CS136 LEC')).slice(-1);
    assert.ok(p.includes(`CS136 TUT 10${l}`), `LEC 00${l} brings TUT 10${l}`);
    assert.ok(p.includes('MATH138 TUT 101'), 'the 99 tutorial goes with any lecture');
  }
  assert.ok(res.all && res.complete);
});

test('planner: clashing sections never pair; days off and start times rank the rest', () => {
  const entries = {
    A100: ['', [lec('001', 1, 1, MWF, 510, 560), lec('002', 2, 2, TTh, 600, 680)]],
    B200: ['', [lec('001', 1, 3, MWF, 510, 560), lec('002', 2, 4, MWF, 870, 920)]],
  };
  const res = plan(entries);
  for (const s of res.schedules) {
    const p = picked({ schedules: [s], prefs: res.prefs }, entries);
    assert.ok(!(p.includes('A100 LEC 001') && p.includes('B200 LEC 001')), '8:30 MWF twice');
  }
  assert.equal(res.schedules.length, 3);
  assert.deepEqual(picked(plan(entries, { start: 600 }), entries).sort(), ['A100 LEC 002', 'B200 LEC 002'], 'start after 10: nothing at 8:30');
  const fri = plan(entries, { off: 2 | 8 });
  assert.ok(picked(fri, entries).includes('A100 LEC 001'), 'Tuesday and Thursday off: A100 moves to MWF');
});

test('planner: full sections are skipped unless they’re all that’s left; locks and busy times', () => {
  const entries = { C300: ['', [lec('001', 1, 11, MWF, 510, 560, 100, 100), lec('002', 2, 12, MWF, 600, 650), lec('003', 3, 13, TTh, 600, 680)]] };
  const all = plan(entries);
  assert.ok(!all.schedules.some((s) => picked({ schedules: [s], prefs: all.prefs }, entries)[0] === 'C300 LEC 001'), 'the full one is left out');
  assert.equal(plan(entries, { skipFull: false }).schedules.length, 3);
  const only = plan({ D400: ['', [lec('001', 1, 21, MWF, 510, 560, 100, 100)]] });
  assert.equal(only.schedules.length, 1, 'every section full: they’re shown anyway');
  assert.match(only.notes[0][1], /full/);
  const locked = plan(entries, { locks: [13] });
  assert.deepEqual(picked(locked, entries), ['C300 LEC 003']);
  assert.equal(locked.schedules.length, 1);
  const busy = plan(entries, { blocks: [{ mask: 4, s: 540, e: 720 }] });
  assert.deepEqual(picked(busy, entries), ['C300 LEC 003'], 'Wednesday 9–noon busy');
  const none = plan(entries, { blocks: [{ mask: 31, s: 480, e: 1200 }] });
  assert.equal(none.schedules.length, 0);
  assert.deepEqual(none.problems, [['C300', 'blocked:LEC']]);
});

test('online classes: one rule and one mark, on a course’s page, in a term’s list, in the Timetable, in Pathways and in the past', async () => {
  const { deliveryOf, onlineBy, onlineIn, onlineTag, pastOnline, tagOnline } = await import('./lib/online.mjs');
  const { offeringsSection } = await import('./lib/offerings.mjs');
  const { onlineTerms } = await import('./lib/pathways.mjs');
  assert.deepEqual(['ONLN ONLINE', 'ONLNR ONLINE', 'ONLN GUELPH', 'ONLNL WLUOC', 'BLND U', 'BLND ONLINE', 'BLNDJ J', 'UW U', 'STJ J', 'OFF ONTARIO', '', undefined].map(deliveryOf), ['online', 'online', 'online', 'online', 'part', 'part', 'part', '', '', '', '', '']);
  // Distance Education, as the old terms' listings have it.
  assert.deepEqual(['DE HOME', 'DEJ WEB', 'DE ONLINE'].map(deliveryOf), ['distance', 'distance', 'online']);
  assert.deepEqual(['UW UWWEB', 'WLU WLUOC', 'WLU WLUDE', 'ONLNR MULTIMODAL', 'OFF WATERLOO'].map(deliveryOf), ['online', 'online', 'distance', 'part', '']);
  const kinds = (...locs) => {
    const list = locs.map((loc) => ({ loc }));
    const on = onlineIn(list);
    return list.map((s) => on.get(s));
  };
  // AFM 112, Winter 2027: "Lecture is online, tutorial and midterm are in person."
  assert.deepEqual(kinds('BLND ONLINE', 'BLND U', 'BLND U'), ['online', '', '']);
  // ACC 607's lectures, part online every week; a course that's mostly online (SWREN 431R): neither says which part.
  assert.deepEqual(kinds('BLND U', 'BLND U'), ['part', 'part']);
  assert.deepEqual(kinds('BLNDR ONLINE'), ['part']);
  assert.deepEqual(kinds('UW U', 'ONLN ONLINE', undefined), ['', 'online', '']);
  // The past: the listing's word for a term it has or that's been read (data/online), or the class's number.
  assert.deepEqual([onlineBy('LEC 081', '1095'), onlineBy('LEC 081', '1091'), onlineBy('LEC 001', '1251'), onlineBy('LEC 181', '1251')], ['online', 'distance', '', '']);
  const then = pastOnline({
    read: new Map([['1205', new Map([['CS136 LEC 001', 'online'], ['CS136 LEC 081', '']])]]),
    listings: new Map([['1269', { courses: { AFM112: { s: [['LEC 001', 1, 'BLND ONLINE'], ['TUT 101', 2, 'BLND U']] } } }]]),
  });
  assert.deepEqual([then('CS136', '1205', 'LEC 001'), then('CS136', '1205', 'LEC 002'), then('CS136', '1205', 'LEC 081'), then('AFM112', '1269', 'LEC 001'), then('CO331', '1251', 'LEC 081')], ['online', '', '', 'part', 'online']);
  assert.equal(onlineTag('online'), '<i class="onl">Online</i>');
  assert.equal(onlineTag('part') + onlineTag(''), '<i class="onl part">Part online</i>');
  assert.equal(tagOnline('M 1:00–2:20 pm part online or online'), 'M 1:00–2:20 pm <i class="onl part">Part online</i> or <i class="onl">Online</i>');

  // (A course's page: in "course page: permission first" below.) The past: on the row, by the listing or the number.
  const list = [
    { comp: 'LEC', sec: '001', cls: 1, cap: 150, enrl: 144, loc: 'UW U', meets: [{ days: 'MWF', start: '11:30', end: '12:20' }] },
    { comp: 'LEC', sec: '003', cls: 2, cap: 120, enrl: 66, loc: 'ONLN ONLINE', meets: [] },
    { comp: 'TUT', sec: '101', cls: 3, cap: 80, enrl: 70, loc: 'ONLN ONLINE', meets: [{ days: 'T', start: '13:00', end: '13:50' }] },
  ];
  const past = offeringsSection('CO331', { terms: { 1081: [['LEC 081', 90, 80, '12:00-12:00', '', '']], 1211: [['LEC 041', 90, 80, '', '', '']], 1261: [['LEC 081', 140, 130, '', '', '']], 1269: [['LEC 003', 120, 66, '', '', '']] } }, { current: false, onlineOf: (t, sec) => (t === '1269' || t === '1211' ? 'online' : onlineBy(sec, t)) });
  assert.match(past, /id="t1261"[\s\S]*?<th scope="row">LEC 081 <i class="onl">Online<\/i><\/th>/);
  assert.match(past, /id="t1269"[\s\S]*?<th scope="row">LEC 003 <i class="onl">Online<\/i><\/th>/, 'the listing’s word, where there is one');
  assert.match(past, /id="t1081"[\s\S]*?<th scope="row">LEC 081 <i class="onl part">Distance ed<\/i><\/th><td>80 \/ 90<\/td><td><span class="t">—<\/span><\/td>/, '12:00–12:00 isn’t a time');
  assert.match(past, /id="t1211"[\s\S]*?<th scope="row">LEC 041 <i class="onl">Online<\/i><\/th>/);

  // The Timetable's file and search: an online lecture is its own choice, and one with no time and no word stays apart from it.
  const file = plannerData('1271', { MATH239: list, ANTH391: [{ comp: 'RDG', sec: '001', loc: 'UW U', meets: [] }] });
  assert.deepEqual([file.w, file.c.MATH239[1].map((r) => r[7]?.o)], [1, [undefined, 1, 1]]);
  assert.equal(plannerData('1271', { X100: [{ comp: 'LEC', sec: '001', meets: [] }] }).w, undefined, 'no listing: it can’t say which is which');
  const built = P.buildCourse('X', ['', [['LEC', '001', 1, 1, 50, 0, []], ['LEC', '081', 1, 2, 50, 0, [], { o: 1 }]]], TERM, P.DEFAULTS);
  assert.deepEqual(built.opts.LEC.map((o) => o.section.on), ['', 'online']);
  const picks = [{ code: 'MATH239', comp: 'TUT', opt: { section: P.readSection(file.c.MATH239[1][2], TERM), meets: P.readSection(file.c.MATH239[1][2], TERM).meets } }];
  assert.equal(P.metrics(picks).online, 1);
  // A day of nothing but online classes isn't a day on campus, in the count or in the search for fewer of them.
  assert.deepEqual([P.metrics(picks).days, P.metrics(picks).first], [0, 780]);
  const row = (sec, cls, day, more) => ['LEC', sec, 1, cls, 50, 0, [[day, 600, 680]], ...(more ? [more] : [])];
  const two = (o) => [P.buildCourse('A1', ['', [row('001', 1, 1)]], TERM, P.DEFAULTS), P.buildCourse('B1', ['', [row('001', 2, 4, o), row('002', 3, 2)]], TERM, P.DEFAULTS)];
  const few = (o) => P.solve(two(o), { ...P.DEFAULTS, fewerDays: true }).schedules[0].picks;
  assert.deepEqual([few({ o: 1 })[1].opt.section.cls, P.metrics(few({ o: 1 })).days], [2, 1], 'the online one');
  assert.equal(P.metrics(few({ o: 2 })).days, 2, 'part of it’s in person');
  assert.match(icsFile(picks, 'Winter 2027', { dayBit: P.dayBit }).text, /\r\nLOCATION:Online\r\n/);

  // A term's filter: online at a set time counts, and has to suit the hours asked for.
  const T = await import('../site/terms/filter.js');
  const live = { code: 'chem720', text: ' chem 720', d: [0, -1, -1, -1, 0, 50, 0, 5, [[1, 3, 4, 1080, 1250]]] };
  assert.ok(T.matches(live, { ...T.EMPTY, online: 1 }));
  assert.ok(!T.matches(live, { ...T.EMPTY, online: 1, to: 1020 }));

  // Topics: an online section apart from the ones in person, though they share a topic.
  const { topicsPage, topicsSection } = await import('./lib/topics.mjs');
  const offered = new Map([['1271', ['LEC 001', 'LEC 002', 'LEC 081'].map((sec) => ({ sec, t: 'Food and Culture', src: 'soc' }))]]);
  assert.match(topicsSection('ANTH389', offered, { curTerm: '1269', onlineOf: (t, sec) => onlineBy(sec, t) }), /<td>LEC 001, LEC 002<\/td><td class="tp">Food and Culture<\/td><\/tr><tr><td>LEC 081 <i class="onl">Online<\/i><\/td>/);
  const all = topicsPage({ topics: new Map([['ANTH389', offered]]), curTerm: '1269', onlineOf: (c, t, sec) => onlineBy(sec, t), titleOf: () => 'Special Topics', facultyOf: () => null, builtAt: new Date(), version: 'v' });
  assert.match(all, /<span class="t">LEC 081 <i class="onl">Online<\/i><\/span>/);
  assert.match(all, /2 offerings of 1 course</);

  // Pathways: only online, or online too.
  const doc = { courses: { CO331: { s: [['LEC 081', 1, 'ONLN ONLINE']] }, MATH239: { s: [['LEC 001', 1, 'UW U'], ['LEC 003', 2, 'ONLN ONLINE'], ['TUT 101', 3, 'UW U']] }, CS135: { s: [['LEC 001', 1, 'UW U']] }, GONE1: { s: [['LEC 001', 1, 'ONLN ONLINE']] } } };
  assert.deepEqual(onlineTerms(new Map([['1271', doc]]), { CO331: 1, MATH239: 1, CS135: 1 }), { 1271: { CO331: 1, MATH239: 2 } });
});

test('planner: when nothing fits in sections with room, full ones count; a clash is when every section overlaps', () => {
  // A100's one lecture that B200 leaves free is full: that's the timetable, marked, and not "can't be taken together".
  const B200 = ['', [lec('001', 1, 3, TTh, 870, 950)]];
  const A100 = ['', [lec('001', 1, 1, TTh, 780, 860, 100, 100), lec('002', 2, 2, TTh, 870, 950)]];
  const res = plan({ A100, B200 });
  assert.equal(res.full, true);
  assert.equal(res.why, null);
  assert.deepEqual(picked({ ...res, prefs: { ...res.prefs, skipFull: false } }, { A100, B200 }), ['A100 LEC 001', 'B200 LEC 001']);
  // Where something with room fits, the full one stays out of it.
  const room = plan({ A100, B200: ['', [lec('001', 1, 3, MWF, 870, 920)]] });
  assert.equal(room.full, false);
  assert.deepEqual(room.schedules.map((_, i) => picked(room, { A100, B200 }, i)[0]), ['A100 LEC 002']);
  // Full or not, every section of both at the same time: a clash.
  const clash = plan({ A100: ['', [lec('001', 1, 1, TTh, 870, 950, 100, 100), lec('002', 2, 2, TTh, 900, 980)]], B200 });
  assert.equal(clash.full, false);
  assert.deepEqual(clash.why.pairs, [['A100', 'B200']]);
  // The same around a busy time: a full lecture outside it, before "every LEC is in a time you blocked off".
  const busy = plan({ A100 }, { blocks: [{ mask: 2, s: 870, e: 950 }] });
  assert.deepEqual(busy.problems, []);
  assert.deepEqual(picked(busy, { A100 }), ['A100 LEC 001']);
  assert.match(busy.notes[0][1], /busy times.*full/);
});

test('planner: weeks and one-day meetings; why nothing fits; other choices', () => {
  // Same time, different halves of the term: no clash.
  const a = P.readSection(['LEC', '001', 1, 1, 50, 0, [[MWF, 600, 650, '2027-01-06', '2027-02-14']]], TERM);
  const b = P.readSection(['LEC', '001', 1, 2, 50, 0, [[MWF, 600, 650, '2027-02-24', '2027-04-06']]], TERM);
  const c = P.readSection(['LEC', '001', 1, 3, 50, 0, [[1, 600, 650]]], TERM);
  assert.equal(P.clash(a.meets[0], b.meets[0]), false);
  assert.equal(P.clash(a.meets[0], c.meets[0]), true);
  const t = P.readSection(['TST', '201', 99, 4, 400, 0, [[0, 1140, 1250, '2027-02-25']]], TERM);
  assert.equal(t.meets[0].mask, 8, 'a test on Thursday Feb 25');
  assert.ok(t.meets[0].one);
  // A test overlapping a class costs, but doesn't rule the timetable out.
  const entries = {
    E500: ['', [lec('001', 1, 31, TTh, 1140, 1250), lec('002', 2, 32, TTh, 600, 680)]],
    F600: ['', [lec('001', 1, 41, MWF, 600, 650), ['TST', '201', 99, 42, 400, 0, [[0, 1140, 1250, '2027-02-25']]]]],
  };
  const res = plan(entries);
  assert.equal(res.schedules.length, 2);
  assert.ok(picked(res, entries).includes('E500 LEC 002'), 'the one without the overlap ranks first');
  const built = Object.entries(entries).map(([k, v]) => P.buildCourse(k, v, TERM, P.DEFAULTS));
  const second = res.schedules[1].picks.map(([ci, comp, oi]) => ({ code: built[ci].code, comp, opt: built[ci].opts[comp][oi] }));
  assert.equal(P.metrics(second).overlaps, 1);
  // Nothing fits: name the pair.
  const stuck = plan({ G1: ['', [lec('001', 1, 51, MWF, 510, 560)]], H2: ['', [lec('001', 1, 52, 1, 530, 580)]], I3: ['', [lec('001', 1, 53, TTh, 510, 560)]] });
  assert.equal(stuck.schedules.length, 0);
  assert.deepEqual(stuck.why.pairs, [['G1', 'H2']]);
  // Three that clash only all together: say which one to leave out.
  const tri = plan({
    J1: ['', [lec('001', 1, 61, 1, 510, 560), lec('002', 2, 62, 2, 510, 560)]],
    K2: ['', [lec('001', 1, 63, 1, 510, 560), lec('002', 2, 64, 2, 510, 560)]],
    L3: ['', [lec('001', 1, 65, 1, 510, 560), lec('002', 2, 66, 2, 510, 560)]],
  });
  assert.deepEqual(tri.why, { pairs: [], drop: ['J1', 'K2', 'L3'] });
  // Same-time sections are one choice; alternatives say what a swap would clash with.
  const same = P.buildCourse('M1', ['', [lec('001', 1, 71, MWF, 510, 560, 90), lec('002', 1, 72, MWF, 510, 560, 20), lec('003', 3, 73, MWF, 600, 650)]], TERM, P.DEFAULTS);
  assert.equal(same.opts.LEC.length, 2);
  assert.equal(same.opts.LEC[0].section.sec, '002', 'the one with more seats left');
  const other = P.buildCourse('N2', ['', [lec('001', 1, 81, MWF, 600, 650)]], TERM, P.DEFAULTS);
  const s = P.solve([same, other], P.DEFAULTS).schedules[0];
  const alts = P.alternatives([same, other], s.picks, 0);
  assert.equal(alts[0].opt, s.picks[0].opt, 'the current choice first');
  assert.equal(alts[1].clash.code, 'N2');
});

test('planner: a search too big to finish says so', () => {
  const entries = {};
  for (let k = 0; k < 8; k++) entries[`Z${k}`] = ['', Array.from({ length: 12 }, (_, i) => lec(String(i + 1).padStart(3, '0'), i + 1, k * 100 + i, [1, 2, 4, 8, 16][i % 5], 480 + 60 * (i % 10), 530 + 60 * (i % 10)))];
  const courses = Object.entries(entries).map(([k, v]) => P.buildCourse(k, v, TERM, P.DEFAULTS));
  const res = P.solve(courses, P.DEFAULTS, { budget: 2000 });
  assert.equal(res.complete, false);
  assert.equal(res.all, false);
  const full = P.solve(courses, P.DEFAULTS);
  assert.ok(full.schedules.length > 0 && full.schedules.length <= 60);
  for (let i = 1; i < full.schedules.length; i++) assert.ok(full.schedules[i].cost >= full.schedules[i - 1].cost, 'best first');
});

test('planner: term file from Open Data sections; calendar file; page', () => {
  const sec = (over) => ({ cls: 5001, comp: 'LEC', sec: '001', cap: 100, enrl: 90, assoc: 1, meets: [{ days: 'MWF', start: '08:30', end: '09:20', date: null, from: '2027-01-06', to: '2027-04-06' }], ...over });
  const data = plannerData(
    '1271',
    {
      CS136: [sec(), sec({ cls: 5101, comp: 'TUT', sec: '101', meets: [{ days: 'Th', start: '14:30', end: '15:20', date: null, from: '2027-01-14', to: '2027-04-01' }] }), sec({ cls: 5201, comp: 'TST', sec: '201', assoc: 99, meets: [{ days: 'Th', start: '19:00', end: '20:50', date: '2027-02-25', from: '2027-02-25', to: '2027-02-25' }] })],
      MATH138: [sec({ cls: 6001, meets: [{ days: 'TTh', start: '10:00', end: '11:20', date: null, from: '2027-01-06', to: '2027-04-06' }] }), sec({ cls: 6002, sec: '002', meets: [] })],
    },
    { asOf: '2026-11-18T10:00:00Z', titleOf: (c) => ({ CS136: 'Elementary Algorithm Design and Data Abstraction' })[c] },
  );
  assert.equal(data.name, 'Winter 2027');
  assert.equal(data.from, '2027-01-06');
  assert.deepEqual(data.c.CS136[1][0], ['LEC', '001', 1, 5001, 100, 90, [[MWF, 510, 560]]], 'the usual weeks are left out');
  assert.deepEqual(data.c.CS136[1][1][6], [[8, 870, 920, '2027-01-14', '2027-04-01']], 'other weeks are written out');
  assert.deepEqual(data.c.CS136[1][2][6], [[8, 1140, 1250, '2027-02-25']]);
  assert.deepEqual(data.c.MATH138[1][1][6], [], 'online');
  assert.equal(data.c.MATH138[0], '');
  const res = planRun(P, { from: data.from, to: data.to }, data.c, P.DEFAULTS);
  assert.equal(res.schedules.length, 2, 'MATH 138 in person or online');
  const built = Object.entries(data.c).map(([k, v]) => P.buildCourse(k, v, data, P.DEFAULTS));
  const picks = res.schedules[0].picks.map(([ci, comp, oi]) => ({ code: built[ci].code, comp, opt: built[ci].opts[comp][oi] }));
  const { text } = icsFile(picks, 'Winter 2027', { dayBit: P.dayBit });
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(text, /DTSTART;TZID=America\/Toronto:20270106T083000\r\nDTEND;TZID=America\/Toronto:20270106T092000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20270407T045959Z/);
  assert.match(text, /DTSTART;TZID=America\/Toronto:20270114T143000/, 'the first Thursday on or after the tutorials start');
  assert.match(text, /SUMMARY:CS 136 TST 201\r\nDTSTART;TZID=America\/Toronto:20270225T190000\r\nDTEND;TZID=America\/Toronto:20270225T205000\r\nDESCRIPTION/, 'a test is one event');
  const html = plannerPage({ terms: [{ term: '1269', name: 'Fall 2026', asOf: null, from: '2026-09-02', courses: 1 }, { term: '1271', name: data.name, asOf: data.asOf, from: data.from, courses: 2 }], builtAt: new Date('2026-11-19T12:00:00Z'), version: 'abc12345' });
  assert.match(html, /<link rel="canonical" href="https:\/\/uwloo\.ca\/timetable\/">/);
  assert.match(html, /data-terms="\[\{&quot;term&quot;:&quot;1269&quot;/);
  assert.match(html, /src="\/timetable\/planner\.js\?v=abc12345"/);
  assert.match(html, /<button type="button" data-term="1271" aria-pressed="true">Winter 2027<\/button>/);
  assert.doesNotMatch(plannerPage({ terms: [], builtAt: new Date(), version: 'x' }), /planner\.js/);
  // The old address, /calendar/, sends people on with whatever their link carried.
  const moved = plannerMoved();
  assert.match(moved, /<link rel="canonical" href="https:\/\/uwloo\.ca\/timetable\/">/);
  assert.match(moved, /<meta name="robots" content="noindex">/);
  const went = [];
  const location = { search: '?t=1271&c=CS136,MATH136', hash: '#x', replace: (u) => went.push(u) };
  runScript(/<script>([\s\S]*?)<\/script>/.exec(moved)[1], { location });
  assert.deepEqual(went, ['/timetable/?t=1271&c=CS136,MATH136#x']);
});

test('planner: an associated-class number of 0 (Open Data’s, for now) pairs with anything; dated labs are classes', () => {
  const entries = {
    ECE106: ['', [lec('001', 0, 1, MWF, 510, 560), lec('002', 0, 2, MWF, 630, 680), tut('101', 0, 3, 1, 870, 920)]],
  };
  assert.equal(plan(entries).schedules.length, 2, 'either lecture with the tutorial');
  // A lab on three Tuesdays: it clashes with a weekly Tuesday class at that time, but not with one on other weeks.
  const lab = P.readSection(['LAB', '201', 0, 9, 48, 0, [[0, 510, 680, '2027-01-19'], [0, 510, 680, '2027-02-02'], [0, 510, 680, '2027-02-16']]], TERM);
  assert.equal(lab.meets.length, 1);
  assert.deepEqual(lab.meets[0].dates, ['2027-01-19', '2027-02-02', '2027-02-16']);
  assert.equal(lab.meets[0].one, false);
  const weekly = P.readSection(['LEC', '001', 0, 10, 50, 0, [[2, 540, 590]]], TERM);
  const later = P.readSection(['LEC', '001', 0, 11, 50, 0, [[2, 540, 590, '2027-03-01', '2027-04-06']]], TERM);
  const otherLab = P.readSection(['LAB', '202', 0, 12, 48, 0, [[0, 510, 680, '2027-01-26']]], TERM);
  assert.equal(P.clash(lab.meets[0], weekly.meets[0]), true);
  assert.equal(P.clash(weekly.meets[0], lab.meets[0]), true);
  assert.equal(P.clash(lab.meets[0], later.meets[0]), false, 'the lecture starts after the last lab');
  assert.equal(P.clash(lab.meets[0], otherLab.meets[0]), false, 'different Tuesdays');
  const res = plan({ ECE124: ['', [['LAB', '201', 0, 9, 48, 0, [[0, 510, 680, '2027-01-19'], [0, 510, 680, '2027-02-02']]]]], X1: ['', [lec('001', 0, 20, 2, 540, 590), lec('002', 0, 21, 4, 540, 590)]] });
  assert.equal(res.schedules.length, 1, 'only the Wednesday lecture fits around the lab');
  const built = [P.buildCourse('ECE124', [['LAB', '201', 0, 9, 48, 0, [[0, 510, 680, '2027-01-19'], [0, 510, 680, '2027-02-02']]]], TERM, P.DEFAULTS)];
  const { text } = icsFile([{ code: 'ECE124', comp: 'LAB', opt: built[0].opts.LAB[0] }], 'Winter 2027', { dayBit: P.dayBit });
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2, 'one event per date');
  assert.doesNotMatch(text, /RRULE:FREQ=WEEKLY/);
  assert.equal(P.metrics([{ code: 'ECE124', comp: 'LAB', opt: built[0].opts.LAB[0] }]).days, 1, 'a dated lab is a day on campus');
});

test('planner: saved plans per term; the course page button; the header link', async () => {
  const Plans = await import('../site/timetable/plans.js');
  const terms = [
    { term: '1269', from: '2026-09-08' },
    { term: '1271', from: '2027-01-11' },
  ];
  assert.equal(Plans.defaultTerm(terms), '1271', 'Fall started long ago: plan Winter');
  assert.equal(Plans.defaultTerm([{ term: '1271', from: new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10) }, { term: '1275', from: null }]), '1271', 'Winter started 5 days ago: still Winter');
  assert.equal(Plans.defaultTerm([{ term: '1271', from: '2027-01-11' }]), '1271');
  assert.equal(Plans.chooseTerm({ last: '1269', terms: {} }, terms), '1271', 'a plan for a past term isn’t picked up');
  assert.equal(Plans.chooseTerm({ last: '1271', terms: {} }, terms), '1271');
  assert.equal(Plans.chooseTerm(null, terms), '1271');
  const all = { last: null, terms: { 1271: 'c=CS136&off=16' } };
  assert.deepEqual(Plans.toggleCourse(all, '1271', 'MATH138'), ['CS136', 'MATH138']);
  assert.equal(all.terms['1271'], 'c=CS136,MATH138&off=16', 'preferences kept');
  assert.equal(all.last, '1271');
  assert.deepEqual(Plans.toggleCourse(all, '1271', 'CS136'), ['MATH138']);
  assert.deepEqual(Plans.toggleCourse(all, '1271', 'MATH138'), []);
  assert.equal(all.terms['1271'], 'off=16');
  const full = { terms: { 1271: 'c=A1,A2,A3,A4,A5,A6,A7,A8' } };
  assert.equal(Plans.toggleCourse(full, '1271', 'B1'), null);
  assert.deepEqual(Plans.codesOf('c=CS136,MATH138&s=600'), ['CS136', 'MATH138']);

  const { planButton } = await import('./lib/render.mjs');
  assert.equal(planButton('CS135', null), '');
  assert.equal(planButton('CS135', [{ t: '1269', n: 'Fall 2026', f: '2026-09-08', h: 0 }]), '');
  const btn = planButton('CS136', [
    { t: '1269', n: 'Fall 2026', f: '2026-09-08', h: 1 },
    { t: '1271', n: 'Winter 2027', f: '2027-01-11', h: 1 },
  ]);
  assert.match(btn, /<a class="plan-btn" href="\/timetable\/\?t=1271&amp;c=CS136">Add to a Winter 2027 timetable<\/a>/);
  assert.match(btn, /data-plan="\[\{&quot;term&quot;:&quot;1269&quot;,&quot;name&quot;:&quot;Fall 2026&quot;,&quot;from&quot;:&quot;2026-09-08&quot;,&quot;has&quot;:true\}/);
  const page = plannerPage({ terms: [{ term: '1271', name: 'Winter 2027', asOf: null, from: '2027-01-11', courses: 1 }], builtAt: new Date(), version: 'v1' });
  assert.match(page, /<a class="nav-plan" href="\/timetable\/" aria-current="page">Timetable<span class="nav-count" aria-hidden="true"><\/span><\/a>/);
  assert.match(page, /<\/a><a class="nav-plan" href="\/pathways\/">Pathways<\/a>/, 'Pathways sits beside it in the header');
  assert.match(page, /<p class="support">uwloo is free and has no ads\. If it’s useful to you: <span class="give-set"><a class="give give-gh" href="https:\/\/github\.com\/sponsors\/UmarPatel77"[\s\S]*?<a class="give give-bmc" href="https:\/\/buymeacoffee\.com\/umarhq"[\s\S]*?<\/span><\/p>/, 'every page’s footer says how to chip in');
});

// ---------------- programs (/programs/, "Counts toward") ----------------

const PR = await import('./lib/programs.mjs');
// Trimmed from the 2026–27 calendar's Public Policy Specialization and Aging Studies Option.
const course = (id, code, title, units = '0.50') => `<li><span><a href="#/courses/view/${id}" target="_blank">${code}</a> <!-- -->-<!-- --> <!-- -->${title}<!-- --> <span style="margin-left:5px">(${units})</span></span></li>`;
const PUBLIC_POLICY = `<div><section><header data-test="grouping-0-header"><div><h2 data-testid="grouping-label"><span>Required Courses</span></h2></div><div><div><button aria-label="Collapse"><i></i></button></div></div></header><div><div><ul><li><span>Complete <!-- -->all<!-- --> of the following</span><ul><li data-test="ruleView-A"><div data-test="ruleView-A-result">Complete all the following: <div><ul style="margin-top:5px;margin-bottom:5px">${course('a1', 'ECON361', 'Cost-Benefit Analysis and Project Evaluation')}${course('a2', 'ECON441', 'Public Economics')}</ul></div></div></li><li data-test="ruleView-B"><div data-test="ruleView-B-result">Complete <span>2</span> of the following: <div><ul>${course('b1', 'ECON351', 'Labour Economics')}${course('b2', 'ECON363', 'The Economics of Social Problems')}${course('b3', 'ECON366', 'Gender and Economics')}</ul></div></div></li></ul></li></ul></div><div></div></div></section></div>`;
const AGING = `<div><section><header data-test="grouping-1-header"><div><h2 data-testid="grouping-label"><span>Approved Courses List</span></h2></div><div><span>2.5</span><span>Units to Complete</span></div></header><div><div><ul><li data-test="ruleView-A"><div data-test="ruleView-A-result"><div>Complete 5 courses from List 1 and List 2, with no more than 1 course from List 2.</div></div></li></ul></div><div><section><div><header><div><h2>List 1</h2></div><div></div></header><div><div><ul><li data-test="ruleView-B"><div data-test="ruleView-B-result">Choose any of the following: <div><ul>${course('c1', 'BIOL355', 'Biology of Human Aging')}${course('c2', 'GERON218', 'Psychology of Death and Dying')}</ul></div></div></li></ul></div></div></div></section><section><div><header><div><h2>List 2</h2></div></header><div><div><ul><li data-test="ruleView-C"><div data-test="ruleView-C-result">Complete no more than <span>1</span> from the following: <div><ul>${course('d1', 'STAT202', 'Introductory Statistics for Scientists')}</ul></div></div></li></ul></div></div></div></section></div></div></section></div>`;
const progEntry = (pid, id, code, title, type, field) => ({ pid, id, code, title, undergraduateCredentialType: { name: type }, fieldOfStudy: { name: field } });

test('programs: requirement sections, lists, and what each course is for', () => {
  const [s] = PR.sectionsOf(PUBLIC_POLICY);
  assert.equal(s.heading, 'Required Courses');
  assert.equal(s.tree[0].type, 'group');
  assert.deepEqual(s.tree[0].items.map((n) => n.lead), ['Complete all the following:', 'Complete 2 of the following:']);
  const [a] = PR.sectionsOf(AGING);
  assert.equal(a.heading, 'Approved Courses List');
  assert.equal(a.units, 2.5);
  assert.equal(a.tree[0].type, 'text', 'the rule sentence stays in the calendar’s words');
  assert.deepEqual(a.lists.map((l) => l.heading), ['List 1', 'List 2']);
  const progs = PR.readPrograms(
    [progEntry('p1', 'v1', 'ECON-Public Policy Specialization', 'Public Policy Specialization', 'Specialization', 'Economics'), progEntry('p2', 'v2', 'Aging Studies Option', 'Aging Studies Option', 'Option', 'Options: Faculty of Health')],
    new Map([
      ['p1', { pid: 'p1', courseRequirementsNoUnits: PUBLIC_POLICY, specializationIsAvailableForStudentsInTheFollowingMajorsRules: '<div><ul><li data-test="ruleView-A"><div data-test="ruleView-A-result"><span><a href="#/programs/view/v9">H-Economics</a></span></div></li></ul></div>' }],
      ['p2', { pid: 'p2', courseListsNew: AGING, systemsOfStudy: { regular: true } }],
    ]),
  );
  const pp = progs.bySlug.get('econ-public-policy-specialization');
  assert.equal(pp.name, 'Public Policy Specialization (Economics)');
  assert.deepEqual(pp.availableTo, [{ id: 'v9', name: 'H-Economics' }]);
  assert.deepEqual([...PR.courseRoles(pp)], [
    ['ECON361', ['Required']],
    ['ECON441', ['Required']],
    ['ECON351', ['Choose 2 of 3']],
    ['ECON363', ['Choose 2 of 3']],
    ['ECON366', ['Choose 2 of 3']],
  ]);
  const aging = progs.bySlug.get('aging-studies-option');
  assert.deepEqual(Object.fromEntries(PR.courseRoles(aging)), { BIOL355: ['List 1'], GERON218: ['List 1'], STAT202: ['List 2: At most 1 from a list'] });
  const counts = PR.countsToward(progs);
  assert.deepEqual(counts.get('ECON351').map((x) => [x.p.slug, x.roles]), [['econ-public-policy-specialization', ['Choose 2 of 3']]]);
  const html = PR.countsSection('ECON351', counts.get('ECON351'), { label: '2026–27' });
  assert.match(html, /<h3>Specializations <span class="t">1<\/span><\/h3>/);
  assert.match(html, /<a href="\/programs\/econ-public-policy-specialization\/">Public Policy Specialization \(Economics\)<\/a> <span class="t">Choose 2 of 3<\/span>/);
  assert.equal(PR.countsSection('CS999', undefined, { label: '2026–27' }), '');
  assert.equal(PR.programSlug('H-Geography & Environmental Management'), 'h-geography-and-environmental-management');
  assert.equal(PR.programSlug('Degree Reqs: BSc (Science)'), 'degree-reqs-bsc-science');
});

test('programs: invalid credential combinations, matched to programs', () => {
  const list = [
    progEntry('a', 'va', 'H-Accounting & Financial Management', 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)', 'Major', 'Accounting and Financial Management'),
    progEntry('b', 'vb', 'Management Studies Minor', 'Management Studies Minor', 'Minor', 'Management Studies'),
    progEntry('c', 'vc', 'H-Data Science (BCS)', 'Data Science (Bachelor of Computer Science - Honours)', 'Major', 'Data Science'),
    progEntry('d', 'vd', 'H-Data Science (BMath)', 'Data Science (Bachelor of Mathematics - Honours)', 'Major', 'Data Science'),
    progEntry('e', 've', 'GEM-Aviation Specialization', 'Aviation Specialization', 'Specialization', 'Geography and Environmental Management'),
    progEntry('f', 'vf', 'CEC-Aviation Specialization', 'Aviation Specialization', 'Specialization', 'Climate and Environmental Change'),
    progEntry('g', 'vg', 'Gerontology Minor', 'Gerontology Minor', 'Minor', 'Gerontology'),
    progEntry('h', 'vh', 'Gerontology Diploma', 'Diploma in Gerontology', 'Diploma', 'Gerontology'),
    progEntry('i', 'vi', 'Aging Studies Option', 'Aging Studies Option', 'Option', 'Options: Faculty of Health'),
    progEntry('j', 'vj', 'ECON-Finance Specialization', 'Finance Specialization', 'Specialization', 'Economics'),
    progEntry('k', 'vk', 'ECON-Public Policy Specialization', 'Public Policy Specialization', 'Specialization', 'Economics'),
    progEntry('l', 'vl', 'ECON-Intensive Economics Specialization', 'Intensive Economics Specialization', 'Specialization', 'Economics'),
    progEntry('m', 'vm', '4G-Communication Studies', 'Communication Studies (Bachelor of Arts - Four-Year General)', 'Major', 'Communication Studies'),
  ];
  const progs = PR.readPrograms(list, new Map(list.map((e) => [e.pid, { pid: e.pid }])));
  const td = (s) => `<td style="width: 30%;">${s}</td>`;
  const icc = PR.parseCombinations(`<p>Minors are normally open to all undergraduate students.</p><ul><li>No student may enrol in or graduate from: <ul><li>Multiple “topic” specializations offered by the same major in the following majors: <ul><li>Economics (maximum of one topic specialization)</li><li>Mathematical Economics, BA (maximum of one topic specialization)</li></ul></li></ul></li></ul>
<table border="1"><caption>List</caption><thead><tr><th>Active Plan/Program</th><th>Faculty</th><th>Cannot be Combined With</th></tr></thead><tbody>
<tr>${td('Accounting and Financial Management, Bachelor of')}${td('Arts')}${td('Arts and Business;<br />Management Studies Minor;<br />Any stand-alone major')}</tr>
<tr>${td('Aging Studies Option')}${td('Health')}${td('Gerontology, Diploma in;<br />Gerontology Minor')}</tr>
<tr>${td('Gerontology Minor or Diploma')}${td('Health')}${td('Aging Studies Option')}</tr>
<tr>${td('Aviation Minor')}${td('Science')}${td('Aviation Specialization (Climate and Environmental Change major; Geography and Environmental Management major)')}</tr>
<tr>${td('Latin American Studies, Diploma in;')}${td('Arts')}${td('Communications Studies major*')}</tr>
</tbody></table>`);
  assert.equal(icc.rows.length, 5);
  assert.deepEqual(icc.rows[0].cannot, ['Arts and Business', 'Management Studies Minor', 'Any stand-alone major']);
  assert.deepEqual(icc.rows[3].cannot, ['Aviation Specialization (Climate and Environmental Change major; Geography and Environmental Management major)'], 'not split inside parentheses');
  assert.equal(icc.rows[4].plan, 'Latin American Studies, Diploma in', 'stray semicolon dropped');
  assert.doesNotMatch(PR.richText(icc.rulesHtml, { known: new Set() }), /<table/, 'the table is taken out of the rules');
  const idx = PR.nameIndex(progs);
  const codes = (name) => PR.matchName(name, idx, progs).map((p) => p.code).sort();
  assert.deepEqual(codes('Accounting and Financial Management, Bachelor of'), ['H-Accounting & Financial Management']);
  assert.deepEqual(codes('Data Science (BCS)'), ['H-Data Science (BCS)'], 'a degree in parentheses narrows it');
  assert.deepEqual(codes('Data Science major (BCS or BMath)'), ['H-Data Science (BCS)', 'H-Data Science (BMath)']);
  assert.deepEqual(codes('Aviation Specialization (Climate and Environmental Change major; Geography and Environmental Management major)'), ['CEC-Aviation Specialization', 'GEM-Aviation Specialization']);
  assert.deepEqual(codes('Gerontology Minor or Diploma'), ['Gerontology Diploma', 'Gerontology Minor']);
  assert.deepEqual(codes('Gerontology, Diploma in'), ['Gerontology Diploma']);
  assert.deepEqual(codes('Communications Studies major*'), ['4G-Communication Studies'], 'a spelling slip');
  assert.deepEqual(codes('Any stand-alone major'), []);
  const { byProgram, stats } = PR.combosFor(icc.rows, progs, icc.rulesHtml);
  assert.deepEqual(stats, { rows: 5, plans: 3, names: 8, matched: 7 }, 'a group counts as matched');
  const of = (code) => byProgram.get(progs.list.find((p) => p.code === code).pid).map((o) => [o.text, o.to.map((p) => p.code).sort()]);
  assert.deepEqual(of('H-Accounting & Financial Management'), [['Arts and Business', []], ['Management Studies Minor', ['Management Studies Minor']], ['Any stand-alone major', ['4G-Communication Studies', 'H-Data Science (BCS)', 'H-Data Science (BMath)']]], '"Any stand-alone major": every other major');
  assert.ok(byProgram.get(progs.list.find((p) => p.code === 'H-Accounting & Financial Management').pid).find((o) => o.text === 'Any stand-alone major').group);
  assert.deepEqual(of('H-Data Science (BCS)'), [['Programs that take no other major', ['H-Accounting & Financial Management']]], 'and each of those majors says so once');
  assert.deepEqual(of('Management Studies Minor'), [['Accounting and Financial Management, Bachelor of', ['H-Accounting & Financial Management']]], 'both ways round');
  assert.deepEqual(of('Aging Studies Option'), [['Gerontology, Diploma in', ['Gerontology Diploma']], ['Gerontology Minor', ['Gerontology Minor']]], '"Minor or Diploma" collapses into the two it names');
  assert.deepEqual([...PR.topicMajors(icc.rulesHtml)], ['economics', 'mathematical economics']);
  assert.deepEqual(of('ECON-Public Policy Specialization'), [['Another Economics topic specialization: one at most', ['ECON-Finance Specialization']]]);
  assert.deepEqual(of('ECON-Intensive Economics Specialization'), [], 'the intensive one isn’t a topic specialization');
});

test('programs: prose links, and the pages', () => {
  const list = [progEntry('p1', 'v1', 'Economics Minor', 'Economics Minor', 'Minor', 'Economics'), progEntry('p2', 'v2', 'H-Economics', 'Economics (Bachelor of Arts - Honours)', 'Major', 'Economics'), progEntry('p3', 'v3', '4G-Economics', 'Economics (Bachelor of Arts - Four-Year General)', 'Major', 'Economics')];
  const progs = PR.readPrograms(list, new Map([['p1', { pid: 'p1', declarationRequirements: '<p>Before declaring, see <a href="#/policy/S17gweg46">invalid credential combinations</a>, the <a href="#/programs/view/v2">H-Economics</a> plan, <a href="#/courses/view/x">ECON101</a>, <a href="#/policy/abc">Course Load</a> and <a href="https://uwaterloo.ca/economics">the department</a>.</p><h5>Note</h5>' }]]));
  const cat = { label: '2026–27', pageUrl: 'https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog' };
  const known = new Set(['ECON101']);
  const minor = progs.bySlug.get('economics-minor');
  const prose = PR.richText(minor.text.declarationRequirements, { known, byId: progs.byId, cat });
  assert.match(prose, /<a href="\/programs\/combinations\/">invalid credential combinations<\/a>/);
  assert.match(prose, /<a href="\/programs\/h-economics\/">H-Economics<\/a>/);
  assert.match(prose, /<a class="cc" href="\/econ101\/">ECON 101<\/a>/);
  assert.match(prose, /<a href="https:\/\/uwaterloo\.ca\/academic-calendar\/undergraduate-studies\/catalog#\/policy\/abc">Course Load<\/a>/);
  assert.match(prose, /<a href="https:\/\/uwaterloo\.ca\/economics">the department<\/a>/);
  assert.match(prose, /<h4>Note<\/h4>/);
  const page = PR.programPage({ p: minor, programs: progs, combos: new Map(), cat, known, builtAt: new Date('2026-11-25T12:00:00Z'), version: 'v' });
  assert.match(page, /<link rel="canonical" href="https:\/\/uwloo\.ca\/programs\/economics-minor\/">/);
  assert.match(page, /<h2 id="dec-h">Declaring<\/h2>/);
  assert.match(page, /<p class="none">Nothing listed\. The <a href="\/programs\/combinations\/">general rules<\/a> still apply/);
  assert.match(page, /catalog#\/programs\/p1">Economics Minor<\/a>/);
  const index = PR.programsIndexPage({ programs: progs, cat, builtAt: new Date(), version: 'v' });
  assert.match(index, /<span class="pbase">Economics<\/span> <a class="pv" href="\/programs\/4g-economics\/" title="Economics \(Bachelor of Arts - Four-Year General\)">Four-Year General<\/a> · <a class="pv" href="\/programs\/h-economics\/" title="Economics \(Bachelor of Arts - Honours\)">Honours<\/a>/);
  assert.match(index, /<p>Requirements for every undergrad program, [^<]+\.<\/p>/);
});

test('programs: degree names, renamed specializations, and the "and Financial Management" rule', () => {
  const list = [
    progEntry('a', 'va', 'Degree Reqs: BMath', 'Bachelor of Mathematics Degree Requirements', 'Degree Requirements', 'Degree Requirements'),
    progEntry('b', 'vb', 'H-BBA & BCS Double Degree', 'Business Administration and Computer Science Double Degree (Bachelor of Business Administration and Bachelor of Computer Science - Honours)', 'Major', 'Computer Science'),
    progEntry('c', 'vc', 'BME-Biomechanical & Rehabilitation Engineering Specialization', 'Biomechanical and Rehabilitation Engineering Specialization', 'Specialization', 'Biomedical Engineering'),
    progEntry('d', 'vd', 'BME-Biomedical Artificial Intelligence Specialization', 'Biomedical Artificial Intelligence Specialization', 'Specialization', 'Biomedical Engineering'),
    progEntry('e', 've', 'H-Accounting & Financial Management', 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)', 'Major', 'Accounting and Financial Management'),
    progEntry('f', 'vf', 'H-Computing & Financial Management', 'Computing and Financial Management (Bachelor of Computing and Financial Management - Honours)', 'Major', 'Computing and Financial Management'),
    progEntry('g', 'vg', 'SE-Business Specialization', 'Business Specialization', 'Specialization', 'Software Engineering'),
  ];
  const progs = PR.readPrograms(list, new Map(list.map((e) => [e.pid, { pid: e.pid }])));
  const idx = PR.nameIndex(progs);
  const codes = (name) => PR.matchName(name, idx, progs).map((p) => p.code).sort();
  assert.deepEqual(codes('Mathematics, Bachelor of'), ['Degree Reqs: BMath']);
  assert.deepEqual(codes('Business Administration and BCS double degree'), ['H-BBA & BCS Double Degree']);
  assert.deepEqual(codes('Biomechanics and Rehabilitation Specialization (Biomedical Engineering major)'), ['BME-Biomechanical & Rehabilitation Engineering Specialization'], 'renamed since');
  assert.deepEqual(codes('Business Specialization (Computer Science major, BCS or BMath; Software Engineering. Bachelor of)'), ['SE-Business Specialization'], 'a full stop where a comma should be');
  const rules = '<ul><li>No student may enrol in or graduate from: <ul><li>Any two “and Financial Management” bachelor’s degrees.</li></ul></li></ul>';
  const { byProgram } = PR.combosFor([], progs, rules);
  const afm = progs.list.find((p) => p.code === 'H-Accounting & Financial Management');
  assert.deepEqual(byProgram.get(afm.pid).map((o) => [o.text, o.to.map((p) => p.code), o.rule]), [['Another “and Financial Management” degree', ['H-Computing & Financial Management'], true]]);
  assert.deepEqual(PR.combosFor([], progs, '<p>Nothing about degrees.</p>').byProgram.get(afm.pid), [], 'only when the rules say so');
  const page = PR.programPage({ p: afm, programs: progs, combos: new Map([[afm.pid, [{ text: 'Chemical Physics major', to: [] }, { text: 'Geomatics major*', to: [] }, { text: 'Any stand-alone major', to: [] }]]]), cat: { label: '2026–27', pageUrl: 'x' }, known: new Set(), builtAt: new Date(), version: 'v' });
  assert.match(page, /<li>Chemical Physics major <span class="t">\(not in the 2026–27 calendar by this name\)<\/span><\/li>/);
  assert.match(page, /<li>Geomatics major <span class="t">\(no longer offered\)<\/span><\/li>/);
  assert.match(page, /<li>Any stand-alone major<\/li>/);
  const twoMajors = progs.list.filter((q) => q.type === 'Major' && q !== afm).slice(0, 2);
  const grouped = PR.programPage({ p: afm, programs: progs, combos: new Map([[afm.pid, [{ text: 'Any stand-alone major', to: twoMajors, group: true }]]]), cat: { label: '2026–27', pageUrl: 'x' }, known: new Set(), builtAt: new Date(), version: 'v' });
  assert.match(grouped, /<li>Any stand-alone major <span class="t">\(2 majors: every one but joint honours plans\)<\/span><\/li>/, 'as the calendar words it, not 190 links');
});

test('programs: the combinations table’s groups ("Any other stand-alone Arts major")', () => {
  const fac = (e, name) => ({ ...e, facultyCalendarDisplay: { name } });
  const list = [
    fac(progEntry('a', 'va', 'H-Liberal Studies', 'Liberal Studies (Bachelor of Arts - Honours)', 'Major', 'Liberal Studies'), 'Faculty of Arts'),
    fac(progEntry('b', 'vb', 'H-Economics', 'Economics (Bachelor of Arts - Honours)', 'Major', 'Economics'), 'Faculty of Arts'),
    fac(progEntry('c', 'vc', 'H-French', 'French (Bachelor of Arts - Honours)', 'Major', 'French'), 'Faculty of Arts'),
    fac(progEntry('d', 'vd', 'FR-French Teaching Specialization', 'French Teaching Specialization', 'Specialization', 'French'), 'Faculty of Arts'),
    fac(progEntry('e', 've', 'H-Pure Mathematics', 'Pure Mathematics (Bachelor of Mathematics - Honours)', 'Major', 'Pure Mathematics'), 'Faculty of Mathematics'),
    fac(progEntry('f', 'vf', 'H-Mathematical Studies', 'Mathematical Studies (Bachelor of Mathematics - Honours)', 'Major', 'Mathematical Studies'), 'Faculty of Mathematics'),
    fac(progEntry('g', 'vg', 'JH-Statistics', 'Statistics (Joint Honours)', 'Major', 'Statistics'), 'Faculty of Mathematics'),
    fac(progEntry('h', 'vh', 'JH-Biology', 'Biology (Joint Honours)', 'Major', 'Biology'), 'Faculty of Science'),
    fac(progEntry('i', 'vi', 'Economics Minor', 'Economics Minor', 'Minor', 'Economics'), 'Faculty of Arts'),
    fac(progEntry('j', 'vj', 'H-Arts & Business', 'Arts and Business (Bachelor of Arts - Honours)', 'Major', 'Arts and Business'), 'Faculty of Arts'),
  ];
  const details = new Map(list.map((e) => [e.pid, { pid: e.pid }]));
  details.set('j', { pid: 'j', graduationRequirements: '<p>Complete the requirements for a Faculty of Arts honours major or Honours Liberal Studies.</p>' });
  const progs = PR.readPrograms(list, details);
  const one = (code) => progs.list.filter((p) => p.code === code);
  const codes = (text, row) => PR.groupOf(text, one(row), progs).map((p) => p.code).sort();
  assert.deepEqual(codes('Any stand-alone major', 'H-Economics'), ['H-French', 'H-Liberal Studies', 'H-Mathematical Studies', 'H-Pure Mathematics'], 'majors only, and joint honours plans aren’t stand-alone');
  assert.deepEqual(codes('Any other stand-alone Arts major', 'H-Liberal Studies'), ['H-Economics', 'H-French'], 'its faculty’s, and not Arts and Business: it’s taken with another major (Honours Liberal Studies, for one)');
  assert.deepEqual(codes('Any other stand-alone or Mathematics Joint plan', 'H-Mathematical Studies'), ['H-Economics', 'H-French', 'H-Liberal Studies', 'H-Pure Mathematics', 'JH-Statistics'], 'and the Faculty of Mathematics’ joint plans');
  assert.deepEqual(codes('Any other stand-alone major', 'FR-French Teaching Specialization'), ['H-Economics', 'H-Liberal Studies', 'H-Mathematical Studies', 'H-Pure Mathematics'], '“other”: not the French major it’s part of');
  assert.deepEqual(codes('Any plan similar to one appearing on the student’s Laurier academic record transcript', 'H-Economics'), [], 'a group it can’t read stays as written');
});

test('programs: whole degrees, renamed programs and "any second" in the combinations table', () => {
  const list = [
    progEntry('a', 'va', 'Degree Reqs: BMath', 'Bachelor of Mathematics Degree Requirements', 'Degree Requirements', 'Degree Requirements'),
    progEntry('b', 'vb', 'H-Pure Mathematics', 'Pure Mathematics (Bachelor of Mathematics - Honours)', 'Major', 'Pure Mathematics'),
    progEntry('c', 'vc', '3G-Mathematics', 'Mathematics (Bachelor of Mathematics, Three-Year General)', 'Major', 'Mathematics'),
    progEntry('d', 'vd', 'H-BBA & BMath Double Degree', 'Business Administration and Mathematics Double Degree (Bachelor of Business Administration and Bachelor of Mathematics - Honours)', 'Major', 'Mathematics and Business'),
    progEntry('e', 've', 'H-Science & Financial Management', 'Science and Financial Management (Bachelor of Science and Financial Management - Honours)', 'Major', 'Science and Financial Management'),
    progEntry('f', 'vf', 'H-Biology', 'Biology (Bachelor of Science - Honours)', 'Major', 'Biology'),
    progEntry('g', 'vg', 'Mathematics Minor', 'Mathematics Minor', 'Minor', 'Mathematics'),
    progEntry('h', 'vh', 'H-Sport & Recreation Management', 'Sport and Recreation Management (Bachelor of Arts - Honours)', 'Major', 'Sport and Recreation Management'),
    progEntry('i', 'vi', 'JH-Sport & Recreation Management', 'Sport and Recreation Management (Joint Honours)', 'Major', 'Sport and Recreation Management'),
    progEntry('j', 'vj', 'Technical & Professional Writing Minor', 'Technical and Professional Writing Minor', 'Minor', 'English'),
    progEntry('k', 'vk', 'H-English - Literature', 'English - Literature (Bachelor of Arts - Honours)', 'Major', 'English'),
    progEntry('l', 'vl', 'H-English - Rhetoric', 'English - Rhetoric, Media, and Professional Communication (Bachelor of Arts - Honours)', 'Major', 'English'),
  ];
  const progs = PR.readPrograms(list, new Map(list.map((e) => [e.pid, { pid: e.pid }])));
  const idx = PR.nameIndex(progs);
  const codes = (name) => PR.matchName(name, idx, progs).map((p) => p.code).sort();
  const bmath = ['3G-Mathematics', 'Degree Reqs: BMath', 'H-BBA & BMath Double Degree', 'H-Pure Mathematics'];
  assert.deepEqual(codes('Mathematics, Bachelor of'), bmath, 'every plan that leads to the degree, and its requirements');
  assert.deepEqual(codes('Science, Bachelor of'), ['H-Biology'], 'not the Bachelor of Science and Financial Management');
  assert.deepEqual(codes('Recreation and Sport Business major'), ['H-Sport & Recreation Management', 'JH-Sport & Recreation Management'], 'renamed since');
  assert.equal(PR.renamedTo('Technical Writing Minor'), 'technical and professional writing minor');
  assert.deepEqual(codes('Technical Writing Minor'), ['Technical & Professional Writing Minor']);
  const rows = [
    { plan: 'English majors', faculty: 'Arts', cannot: ['any second English major', 'Technical Writing Minor'] },
    { plan: 'Mathematics, Bachelor of', faculty: 'Mathematics', cannot: ['Mathematics Minor'] },
    { plan: 'Mathematics Minor', faculty: 'Mathematics', cannot: ['Students who have completed a Diploma in Math'] },
  ];
  const { byProgram, stats } = PR.combosFor(rows, progs);
  assert.deepEqual(stats, { rows: 3, plans: 3, names: 4, matched: 3 });
  const of = (code) => byProgram.get(progs.list.find((p) => p.code === code).pid).map((o) => [o.text, o.to.map((p) => p.code).sort()]);
  assert.deepEqual(of('H-English - Literature'), [['any second English major', ['H-English - Rhetoric']], ['Technical Writing Minor', ['Technical & Professional Writing Minor']]], 'each English major: the others');
  assert.deepEqual(of('Mathematics Minor'), [['Mathematics, Bachelor of', bmath], ['Students who have completed a Diploma in Math', []]], 'BMath students can’t take the Mathematics Minor');
  // Pathways: the pairs, and what the table says in words for the plan's panel.
  const minor = PW.pathwaysPrograms({ programs: progs, combos: byProgram }).find((p) => p.c === 'Mathematics Minor');
  assert.deepEqual(minor.cant.sort(), ['3g-mathematics', 'degree-reqs-bmath', 'h-bba-and-bmath-double-degree', 'h-pure-mathematics']);
  assert.deepEqual(minor.cn, ['Students who have completed a Diploma in Math']);
});

test('programs and pathways: the calendar’s general rules on combining credentials', () => {
  const pl = (s, n, t, fi, f = '', extra = {}) => ({ s, n, t, fi, f, ...extra });
  const anth = pl('h-anthropology', 'Anthropology (Bachelor of Arts - Honours)', 'Major', 'Anthropology', 'Faculty of Arts');
  const anthMinor = pl('anthropology-minor', 'Anthropology Minor', 'Minor', 'Anthropology', 'Faculty of Arts');
  const se = pl('h-software-engineering', 'Software Engineering (Bachelor of Software Engineering - Honours)', 'Major', 'Software Engineering', 'Faculty of Engineering');
  const seOpt = pl('software-engineering-option', 'Software Engineering Option', 'Option', 'Options: Faculty of Engineering', 'Faculty of Engineering', { deg: ['Bachelor of Applied Science', 'Bachelor of Architectural Studies'] });
  const aiOpt = pl('artificial-intelligence-option', 'Artificial Intelligence Option', 'Option', 'Options: Faculty of Engineering', 'Faculty of Engineering', { deg: ['Bachelor of Applied Science', 'Bachelor of Software Engineering'] });
  const cmwMinor = pl('church-music-and-worship-minor', 'Church Music and Worship Minor', 'Minor', 'Church Music and Worship', 'Faculty of Arts');
  const cmwDip = pl('church-music-and-worship-diploma', 'Diploma in Church Music and Worship', 'Diploma', 'Church Music and Worship', 'Faculty of Arts');
  const jp1 = pl('japanese-language-i-diploma', 'Diploma in Japanese Language I', 'Diploma', 'Japanese', 'Faculty of Arts');
  const jp2 = pl('japanese-language-ii-diploma', 'Diploma in Japanese Language II', 'Diploma', 'Japanese', 'Faculty of Arts');
  const ko1 = pl('korean-language-i-diploma', 'Diploma in Korean Language I', 'Diploma', 'Korean', 'Faculty of Arts');
  const bas = pl('h-architectural-studies', 'Architectural Studies (Bachelor of Architectural Studies - Honours)', 'Major', 'Architectural Studies', 'Faculty of Engineering');
  const bmsc = pl('h-medical-sciences', 'Medical Sciences (Bachelor of Medical Sciences - Honours)', 'Major', 'Medical Sciences', 'Faculty of Science');
  const chemMinor = pl('chemistry-minor', 'Chemistry Minor', 'Minor', 'Chemistry', 'Faculty of Science');
  const econMinor = pl('economics-minor', 'Economics Minor', 'Minor', 'Economics', 'Faculty of Arts');
  const jhstat = pl('jh-statistics', 'Statistics (Joint Honours)', 'Major', 'Statistics', 'Faculty of Mathematics');
  const jhbio = pl('jh-biology', 'Biology (Joint Honours)', 'Major', 'Biology', 'Faculty of Science');
  const dsbcs = pl('h-data-science-bcs', 'Data Science (Bachelor of Computer Science - Honours)', 'Major', 'Data Science', 'Faculty of Mathematics');
  const dsbmath = pl('h-data-science-bmath', 'Data Science (Bachelor of Mathematics - Honours)', 'Major', 'Data Science', 'Faculty of Mathematics');
  const bbabcs = pl('h-bba-and-bcs-double-degree', 'Business Administration and Computer Science Double Degree (Bachelor of Business Administration and Bachelor of Computer Science - Honours)', 'Major', 'Computer Science', 'Faculty of Mathematics');
  const pmath = pl('h-pure-mathematics', 'Pure Mathematics (Bachelor of Mathematics - Honours)', 'Major', 'Pure Mathematics', 'Faculty of Mathematics', { co: 1, re: 1 });
  const phil = pl('h-philosophy', 'Philosophy (Bachelor of Arts - Honours)', 'Major', 'Philosophy', 'Faculty of Arts', { re: 1 });
  assert.equal(PE.planClash(anth, anthMinor), 'a minor in the same subject as a major');
  assert.equal(PE.planClash(seOpt, se), 'an option in the same subject as a major', 'either way round');
  assert.equal(PE.planClash(cmwMinor, cmwDip), 'a minor and a diploma in the same subject');
  assert.equal(PE.planClash(jp1, jp2), 'two diplomas in the same language');
  assert.equal(PE.planClash(jp1, ko1), '');
  assert.equal(PE.planClash(bas, aiOpt), 'a BAS student takes only the Faculty of Engineering options that allow it');
  assert.equal(PE.planClash(bas, seOpt), '', 'the Software Engineering Option says it’s for BAS students');
  assert.equal(PE.planClash(bmsc, chemMinor), 'a BMSc student takes no Faculty of Science minor or option');
  assert.equal(PE.planClash(bmsc, econMinor), '', 'another faculty’s minor is fine');
  assert.equal(PE.planClash(jhstat, jhbio), 'a BMath joint honours plan doesn’t combine with another faculty’s joint honours plan');
  assert.equal(PE.planClash(dsbmath, pmath), 'Data Science doesn’t combine with another Faculty of Mathematics honours plan');
  assert.equal(PE.planClash(dsbcs, bbabcs), '', 'the BCS (Data Science) can be the BBA and BCS double degree’s BCS half');
  assert.equal(PE.planClash(pmath, phil), '', 'outside co-op');
  assert.equal(PE.planClash(pmath, phil, { coop: true }), 'in co-op, a BCS or BMath honours plan doesn’t combine with an honours plan that has no co-op');
  assert.equal(PE.planClash(pmath, { ...phil, co: 1 }, { coop: true }), '', 'one with co-op too is fine');
  // On the program pages: one line per rule, and not in Pathways' pairs (its app applies the rules).
  const list = [progEntry('a', 'va', 'H-Economics', 'Economics (Bachelor of Arts - Honours)', 'Major', 'Economics'), progEntry('b', 'vb', '3G-Economics', 'Economics (Bachelor of Arts - Three-Year General)', 'Major', 'Economics'), progEntry('c', 'vc', 'Economics Minor', 'Economics Minor', 'Minor', 'Economics')];
  const progs = PR.readPrograms(list, new Map(list.map((e) => [e.pid, { pid: e.pid }])));
  const byProgram = PR.addGeneralCombos(new Map(), progs, PW.pathwaysPrograms({ programs: progs, combos: new Map() }), (x, y) => PE.planClash(x, y));
  const minor = progs.list.find((p) => p.code === 'Economics Minor');
  assert.deepEqual(byProgram.get(minor.pid).map((o) => [o.text, o.to.map((q) => q.code).sort(), o.general]), [['A minor in the same subject as a major', ['3G-Economics', 'H-Economics'], true]]);
  assert.match(PR.programPage({ p: minor, programs: progs, combos: byProgram, on: { name: 'Winter 2027', href: '/2627w/' }, cat: { label: '2026–27', pageUrl: 'x' }, known: new Set(), builtAt: new Date(), version: 'v' }), /<a class="plan-btn" href="\/2627w\/\?p=[a-z-]+" title="What counts toward it in Winter 2027">Winter 2027 courses<\/a>/);
  const page = PR.programPage({ p: minor, programs: progs, combos: byProgram, cat: { label: '2026–27', pageUrl: 'x' }, known: new Set(), builtAt: new Date(), version: 'v' });
  assert.match(page, /<li>A minor in the same subject as a major <span class="t">\(<a href="\/programs\/h-economics\/">Economics \(Bachelor of Arts - Honours\)<\/a>, <a href="\/programs\/3g-economics\/">/);
  assert.match(page, /From the calendar’s <a href="\/programs\/combinations\/">general rules<\/a>\. Confirm with an advisor/);
  assert.equal(PW.pathwaysPrograms({ programs: progs, combos: byProgram }).find((p) => p.c === 'Economics Minor').cant, undefined);
});

// ---------------- pathways (/pathways/) ----------------

const PE = await import('../site/pathways/engine.js');
const PW = await import('./lib/pathways.mjs');

test('pathways: leads, words and co-op charts become rules the grid can check', () => {
  assert.deepEqual(PW.kindOf('Complete all the following:'), ['all']);
  assert.deepEqual(PW.kindOf('Must have completed at least 1 of the following:'), ['n', 1]);
  assert.deepEqual(PW.kindOf('Earned a minimum grade of 60% in each of the following:'), ['all']);
  assert.deepEqual(PW.kindOf('Not completed nor concurrently enrolled in any of the following:'), ['not']);
  assert.deepEqual(PW.kindOf('Complete no more than 1 from the following:'), ['max', 1]);
  assert.deepEqual(PW.kindOf('Choose any of the following:'), ['any']);
  assert.deepEqual(PW.kindOf('Must have completed or be concurrently enrolled in the following:'), ['all']);
  assert.deepEqual(PW.kindOf('Must have completed or be concurrently enrolled in at least 1 of the following:'), ['n', 1]);
  assert.deepEqual(PW.hints('Students must be in level 3A or higher'), { t: 'Students must be in level 3A or higher', lv: '3A' });
  assert.equal(PW.hints('Enrolled in H-Software Engineering').en, 'H-Software Engineering');
  assert.deepEqual(PW.hints('Complete 1.5 additional units of ECON courses at the 300-level or above'), { t: 'Complete 1.5 additional units of ECON courses at the 300-level or above', u: 1.5, subj: ['ECON'], min: 3 });
  assert.deepEqual(PW.hints('Complete 1 additional course at the 300- or 400-level from: ACTSC, AMATH, CO').subj, ['ACTSC', 'AMATH', 'CO']);
  assert.equal(PW.hints('Complete 1 additional course at the 300- or 400-level from: ACTSC, AMATH, CO').min, 3);
  assert.deepEqual(PW.hints('Complete 1 additional CS course chosen from CS340-CS398, CS440-CS489').rg, [['CS', 340, 398], ['CS', 440, 489]]);
  assert.equal(PW.hints('Complete 4 approved electives').pl, 1);
  assert.equal(PW.hints('See Additional Constraints when selecting courses.').info, 1);
  assert.equal(PW.hints('Complete a total of seven courses according to the requirements below.').info, 1);
  const tree = [{ type: 'group', lead: 'Complete 1 of the following', items: [{ type: 'rule', lead: 'Must have completed the following:', courses: [{ code: 'CS136' }] }, { type: 'text', text: 'Students must be in level 2A or higher' }] }];
  assert.deepEqual(PW.compact(tree), [{ g: 'n', n: 1, i: [{ r: 'all', c: ['CS136'] }, { t: 'Students must be in level 2A or higher', lv: '2A' }] }]);
  assert.deepEqual(PW.totalUnits('<ul><li>Complete a total of 20.0 units:</li></ul>'), { u: 20 });
  assert.deepEqual(PW.totalUnits('<p>Complete a total of 4.0 units of GSJ courses.</p>'), { u: 4, subj: ['GSJ'] });
  assert.deepEqual(PW.totalUnits('<p>Three-year: a total of 15.0 units, with … Honours: a total of 20.0 units.</p>', { all: true }), [15, 20]);
  assert.deepEqual(PW.totalUnits('<p>General degree: Complete a minimum of 15.0 units</p><p>Honours degree: Complete a minimum of 20.0 units, exceptions noted below. A minimum of 12.5 units must be at the 200-level.</p>', { all: true }), [15, 20]);
  assert.equal(PW.totalUnits('<p>Complete a minimum of 2.0 units at the 300-level.</p>'), null, 'a program’s own total says "a total of"');
  const seq = PW.sequences('<table><thead><tr><th>Sequence</th><th>F</th><th>W</th><th>S</th><th>F</th></tr></thead><tbody><tr><td>1</td><td>1A</td><td>1B</td><td>WT</td><td>2A</td></tr></tbody></table><table><tr><th>Key</th><th>Description</th></tr></table>');
  assert.deepEqual(seq, [{ label: '1', start: 'F', terms: ['1A', '1B', 'WT', '2A'] }]);
});

test('pathways: requisites against earlier terms, levels and plans', () => {
  assert.deepEqual(PE.levels([{ kind: 'study' }, { kind: 'study' }, { kind: 'off' }, { kind: 'study' }, { kind: 'coop' }]), ['1A', '1B', null, '2A', null]);
  assert.equal(PE.nextTerm('1269'), '1271');
  assert.equal(PE.nextTerm('1275'), '1279');
  assert.equal(PE.termName('1271'), 'Winter 2027');
  const pre = [{ g: 'all', i: [{ r: 'n', n: 1, c: ['ECON101', 'MSE263'] }, { t: 'Students must be in level 3A or higher', lv: '3A' }] }];
  assert.equal(PE.holds(pre, new Set(['ECON101']), { level: '3A' }), true);
  assert.equal(PE.holds(pre, new Set(['ECON101']), { level: '2B' }), false, 'too early');
  assert.equal(PE.holds(pre, new Set(), { level: '3A' }), false);
  assert.deepEqual(PE.missing(pre, new Set(), { level: '3A' }), ['ECON101', 'MSE263']);
  assert.equal(PE.holds(pre, new Set(['MSE263']), {}), null, 'no level known: can’t tell');
  const enr = [{ g: 'n', n: 1, i: [{ t: 'Enrolled in H-Software Engineering', en: 'H-Software Engineering' }, { t: 'Enrolled in an Honours Mathematics program', en: 'an Honours Mathematics program' }] }];
  assert.equal(PE.holds(enr, new Set(), { plans: [] }), null);
  assert.equal(PE.holds(enr, new Set(), { plans: [{ code: 'H-Software Engineering', faculty: 'Faculty of Engineering', name: 'Software Engineering' }] }), true);
  assert.equal(PE.holds(enr, new Set(), { plans: [{ code: 'H-Pure Mathematics', faculty: 'Faculty of Mathematics', name: 'Pure Mathematics' }] }), true);
  assert.equal(PE.holds([{ r: 'all', c: ['CS136'] }], new Set(['CS136'])), true);
  assert.equal(PE.holds([{ r: 'all', c: ['CS135'] }], new Set(['CS145']), { equiv: new Map([['CS135', ['CS145']]]) }), true, 'a cross-listed course counts');
  assert.equal(PE.holds([{ r: 'not', c: ['MATH229'] }], new Set(['MATH229'])), false);
});

test('pathways: a program’s progress, and what’s still open', () => {
  const pp = { s: 'econ-pp', n: 'Public Policy Specialization (Economics)', t: 'Specialization', req: [{ h: 'Required Courses', r: [{ g: 'all', i: [{ r: 'all', c: ['ECON361', 'ECON441'] }, { r: 'n', n: 2, c: ['ECON351', 'ECON363', 'ECON366'] }] }], l: [] }] };
  const minor = {
    s: 'econ-minor',
    n: 'Economics Minor',
    t: 'Minor',
    req: [
      { h: 'Required Courses', r: [{ r: 'all', c: ['ECON101', 'ECON102'] }], l: [] },
      { h: 'Electives', r: [{ t: 'Complete 1.0 additional units of ECON courses at the 300-level or above', u: 1, subj: ['ECON'], min: 3 }, { t: 'See Additional Constraints when selecting courses.', info: 1 }, { t: 'Complete one course from an approved list', nc: 1 }], l: [] },
    ],
  };
  const planned = new Map(['ECON101', 'ECON102', 'ECON361', 'ECON351', 'ECON363'].map((c) => [c, { units: 0.5 }]));
  const a = PE.evaluate(pp, planned);
  assert.deepEqual([a.need, a.have], [4, 3]);
  assert.deepEqual([...a.used].sort(), ['ECON351', 'ECON361', 'ECON363']);
  const b = PE.evaluate(minor, planned);
  assert.deepEqual([b.need, b.have], [4, 4], 'two required, and 1.0 unit of 300-level ECON from the rest');
  assert.equal(b.unknown, true, 'a rule in words is left to tick');
  assert.equal(b.rows.find((r) => r.kind === 'units').got.length, 2);
  const ticked = PE.evaluate(minor, planned, { ticked: new Set(['econ-minor:s1.2']) });
  assert.equal(ticked.unknown, false);
  const n1 = { s: 'x', n: 'X', t: 'Minor', req: [{ h: '', r: [{ g: 'n', n: 1, i: [{ r: 'all', c: ['A1', 'A2'] }, { r: 'all', c: ['B1'] }] }], l: [] }] };
  const e = PE.evaluate(n1, new Map([['B1', { units: 0.5 }]]));
  assert.deepEqual([e.need, e.have], [1, 1], 'a group takes the option furthest along');
  assert.equal(e.rows.filter((r) => r.kind === 'all').length, 1, 'trying options leaves no rows behind');
  const open = PE.directions([pp, minor, n1], planned, { chosen: [], cant: new Map([['econ-minor', new Set(['econ-pp'])]]) });
  assert.deepEqual(open.map((x) => [x.p.s, x.left]), [['econ-minor', 0], ['econ-pp', 1], ['x', 1]]);
  const chosen = PE.directions([pp, minor, n1], planned, { chosen: ['econ-pp'], cant: new Map([['econ-minor', new Set(['econ-pp'])]]) });
  assert.deepEqual(chosen.map((x) => [x.p.s, x.blocked]), [['x', []], ['econ-minor', ['econ-pp']]], 'ones that can’t combine go last');
});

test('pathways: plans named short for chips and the list, by faculty', () => {
  const parts = (n, t) => PE.planParts({ n, t });
  assert.deepEqual(parts('Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)', 'Major'), { name: 'Accounting and Financial Management', kind: 'BAFM Honours', of: 'Bachelor of Accounting and Financial Management' });
  assert.equal(parts('Computer Science (Bachelor of Mathematics - Joint Honours)', 'Major').kind, 'BMath Joint Honours', 'the degree tells a BCS from a BMath');
  assert.equal(parts('Psychology (Bachelor of Science - Honours)', 'Major').kind, 'BSc Honours');
  assert.equal(parts('Social Development Studies and Social Work Double Degree (Bachelor of Arts - Three-Year General and Bachelor of Social Work - Honours)', 'Major').kind, 'BA Three-Year General and BSW Honours');
  assert.equal(parts('Business Administration and Mathematics Double Degree (Bachelor of Business Administration and Bachelor of Mathematics - Honours)', 'Major').kind, 'BBA and BMath Honours');
  assert.equal(parts('Science and Financial Management (Bachelor of Science and Financial Management - Honours)', 'Major').kind, 'Honours', 'not a BSc');
  assert.equal(parts('Pharmacy (Doctor of Pharmacy)', 'Major').kind, 'PharmD');
  assert.deepEqual(parts('Biology (Joint Honours)', 'Major'), { name: 'Biology', kind: 'Joint Honours', of: '' });
  assert.deepEqual(parts('Arts and Business', 'Major'), { name: 'Arts and Business', kind: 'Major', of: '' });
  assert.deepEqual(parts('Artificial Intelligence Specialization (Software Engineering)', 'Specialization'), { name: 'Artificial Intelligence', kind: 'Specialization', of: 'Software Engineering' });
  assert.deepEqual(parts('Economics Minor', 'Minor'), { name: 'Economics', kind: 'Minor', of: '' });
  assert.equal(parts('Diploma in Business and Entrepreneurship', 'Diploma').name, 'Business and Entrepreneurship');
  assert.equal(parts('Certificate in Experiential Education (EDGE)', 'Certificate').name, 'Experiential Education (EDGE)');
  assert.deepEqual(parts('Bachelor of Arts Degree Requirements (Health)', 'Degree Requirements'), { name: 'Bachelor of Arts', kind: 'Degree requirements', of: 'Health' });
  const fac = (f) => PE.facultyOf({ f });
  assert.deepEqual(fac('Faculty of Arts with Renison University College'), { group: 'Arts', college: 'Renison' });
  assert.deepEqual(fac("Faculty of Arts with St. Jerome's University"), { group: 'Arts', college: "St. Jerome's" });
  assert.deepEqual(fac('Renison University College'), { group: 'Arts', college: 'Renison' }, 'Social Work');
  assert.deepEqual(fac('Faculties of Arts, Health, and Science'), { group: 'Arts, Health and Science', college: null });
  assert.deepEqual(fac(''), { group: '', college: null }, 'EDGE, university-wide');
  const order = ['', 'Engineering and Mathematics', 'Science', 'Arts', 'Mathematics'].sort((a, b) => PE.facultyRank(a) - PE.facultyRank(b));
  assert.deepEqual(order, ['Arts', 'Mathematics', 'Science', 'Engineering and Mathematics', '']);
});

test('pathways: every plan by faculty and field, and what each is taken with', () => {
  const plan = (s, n, t, fi, extra = {}) => ({ s, n, t, fi, f: 'Faculty of Arts', ...extra });
  const programs = [
    plan('econ-pp', 'Public Policy Specialization (Economics)', 'Specialization', 'Economics', { open: ['h-econ', '4g-econ'] }),
    plan('h-econ', 'Economics (Bachelor of Arts - Honours)', 'Major', 'Economics'),
    plan('econ-minor', 'Economics Minor', 'Minor', 'Economics'),
    plan('4g-econ', 'Economics (Bachelor of Arts - Four-Year General)', 'Major', 'Economics'),
    plan('arbus', 'Arts and Business', 'Major', 'Arts and Business', { cant: ['h-afm'] }),
    plan('h-afm', 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)', 'Major', 'Accounting and Financial Management'),
    plan('h-sds', 'Social Development Studies (Bachelor of Arts - Honours)', 'Major', 'Social Development Studies', { f: 'Faculty of Arts with Renison University College' }),
    plan('ba-reqs', 'Bachelor of Arts Degree Requirements (Arts)', 'Degree Requirements', 'Arts'),
    plan('h-pmath', 'Pure Mathematics (Bachelor of Mathematics - Honours)', 'Major', 'Pure Mathematics', { f: 'Faculty of Mathematics' }),
    plan('jh-pmath', 'Pure Mathematics (Joint Honours)', 'Major', 'Pure Mathematics', { f: 'Faculty of Mathematics' }),
    plan('ai-option', 'Artificial Intelligence Option', 'Option', 'Options: Faculty of Engineering', { f: 'Faculty of Engineering', open: ['h-ce'] }),
  ];
  const laid = PE.byField(programs);
  assert.deepEqual(laid.map((g) => g.group), ['Arts', 'Engineering', 'Mathematics']);
  const econ = laid[0].rows.find((r) => r.field === 'Economics');
  assert.deepEqual(econ.plans.map((p) => p.s), ['h-econ', '4g-econ', 'econ-minor', 'econ-pp'], 'honours, general, minor, then its specializations');
  assert.equal(laid[0].rows.find((r) => r.field === 'Social Development Studies').college, 'Renison');
  assert.ok(!laid.flatMap((g) => g.rows).some((r) => r.plans.some((p) => p.t === 'Degree Requirements')));
  assert.deepEqual(laid[1].rows.map((r) => r.field), ['Options'], 'a faculty’s options share a row');
  assert.deepEqual(laid[2].rows[0].plans.map((p) => p.s), ['h-pmath', 'jh-pmath']);
  const arbus = PE.takenWith(programs.find((p) => p.s === 'arbus'), programs);
  assert.match(arbus.text, /Faculty of Arts honours major/);
  assert.deepEqual(arbus.plans.map((p) => p.s), ['h-econ', 'h-sds'], 'Arts honours majors, not general ones or ones it can’t go with');
  assert.deepEqual(PE.takenWith(programs[0], programs).plans.map((p) => p.s), ['h-econ', '4g-econ'], 'a specialization, with its majors');
  assert.deepEqual(PE.takenWith(programs.find((p) => p.s === 'jh-pmath'), programs).plans, [], 'a joint major names none');
  assert.equal(PE.takenWith(programs.find((p) => p.s === 'econ-minor'), programs), null);
  assert.deepEqual(PE.openTo(programs.find((p) => p.s === 'h-econ'), programs).map((p) => p.s), ['econ-pp']);
  const older = PE.byField([...programs, { s: 'old-spec', n: 'Sustainability Specialization (Economics)', t: 'Specialization', fi: 'Economics' }]);
  assert.ok(older[0].rows.find((r) => r.field === 'Economics').plans.some((p) => p.s === 'old-spec'), 'a plan with no faculty goes with its field’s');
});

test('every plan’s rules in words, as courses: program, course and subject pages', async () => {
  const { fittingCodes, wordsFits, subjectPlans, hints } = await import('./lib/pathways.mjs');
  const { fitsHtml, countsSection } = await import('./lib/programs.mjs');
  const { subjectPlansSection } = await import('./lib/render.mjs');
  const { renderTree } = await import('./lib/requisites.mjs');
  const codes = ['ECON101', 'ECON201', 'ECON361', 'ECON490', 'CS341', 'CS450', 'PSYCH101'];
  assert.deepEqual(fittingCodes(hints('Complete 2.0 additional units of ECON courses at the 200-level or above'), codes), ['ECON201', 'ECON361', 'ECON490']);
  assert.deepEqual(fittingCodes(hints('Complete 1.0 unit from CS340-CS398, CS440-CS489'), codes), ['CS341', 'CS450']);
  assert.deepEqual(fittingCodes({ subj: ['ECON', 'PSYCH'], nos: ['PSYCH'] }, codes), ['ECON101', 'ECON201', 'ECON361', 'ECON490'], 'a breadth rule’s subjects left out');

  const minor = { s: 'economics-minor', t: 'Minor', req: [{ h: 'Required Courses', r: [{ r: 'all', c: ['ECON101', 'ECON102', 'ECON201'] }, { t: 'Complete 2.0 additional units of ECON courses at the 200-level or above', u: 2, subj: ['ECON'], min: 2 }], l: [] }] };
  const major = { s: 'h-cs', t: 'Major', req: [{ h: '', r: [{ r: 'all', c: ['CS135', 'CS136', 'CS341', 'MATH135', 'MATH136'] }], l: [{ h: 'List', r: [{ t: 'Complete 1.0 unit from CS340-CS398, CS440-CS489', u: 1, rg: [['CS', 340, 398], ['CS', 440, 489]] }], l: [] }] }] };
  const degree = { s: 'ba', t: 'Degree Requirements', req: [{ h: '', r: [{ r: 'all', c: ['ECON101', 'ECON102'] }], l: [] }] };
  const fits = wordsFits([minor, major, degree], codes);
  assert.deepEqual(fits.get('ECON361'), [{ s: 'economics-minor', t: ['Complete 2.0 additional units of ECON courses at the 200-level or above'] }]);
  assert.deepEqual(fits.get('CS450').map((x) => x.s), ['h-cs']);
  assert.equal(fits.get('ECON101'), undefined, 'below the level');
  const bySubject = subjectPlans([minor, major, degree]);
  assert.deepEqual(bySubject.get('ECON'), [{ s: 'economics-minor', named: 3, words: ['Complete 2.0 additional units of ECON courses at the 200-level or above'] }], 'degree requirements left out');
  assert.deepEqual(bySubject.get('MATH').map((x) => x.s), ['h-cs'], 'names two MATH courses');
  assert.deepEqual(bySubject.get('CS')[0], { s: 'h-cs', named: 3, words: ['Complete 1.0 unit from CS340-CS398, CS440-CS489'] });

  const courses = new Map(codes.map((c) => [c, { title: `Title of ${c}` }]));
  const html = fitsHtml('Complete 2.0 additional units of ECON courses at the 200-level or above', { courses, subjects: new Set(['ECON']), yearCode: '2627' });
  assert.match(html, /3 courses fit/);
  assert.match(html, /href="\/econ361\/" title="Title of ECON361">ECON 361</);
  assert.match(html, /href="\/2627\/econ\/">Every ECON course/);
  assert.equal(fitsHtml('Complete all of the following', { courses, subjects: new Set(), yearCode: '2627' }), '');
  const tree = [{ type: 'text', text: 'Complete 2.0 additional units of ECON courses at the 200-level or above' }];
  assert.match(renderTree(tree, new Set(), null, { words: (t) => `<i>${t.length}</i>` }), /<li class="x">.*<i>\d+<\/i><\/li>/);

  const prog = (slug, name, type) => ({ slug, name, type });
  const counts = countsSection('ECON361', [], { label: '2026–27' }, [{ p: prog('economics-minor', 'Economics Minor', 'Minor'), rules: ['Complete 2.0 additional units of ECON courses at the 200-level or above'] }]);
  assert.match(counts, /Fits a rule in <span class="t">1<\/span>/);
  assert.match(counts, /Economics Minor<\/a> <span class="t">Minor · Complete 2.0/);
  assert.equal(countsSection('ECON999', [], { label: '2026–27' }, []), '');
  const sp = subjectPlansSection('ECON', [{ p: prog('economics-minor', 'Economics Minor', 'Minor'), named: 3, words: ['Complete 2.0 additional units of ECON courses at the 200-level or above'] }]);
  assert.match(sp, /Programs built on ECON courses<\/h2> <span class="t">1<\/span>/);
  assert.match(sp, /names 3 ECON courses; 2.0 additional units/);
  assert.match(sp, /href="\/pathways\/#show=economics-minor"/);
});

test('counts toward: programs that share a title are told apart by what is in brackets', async () => {
  const { countsSection } = await import('./lib/programs.mjs');
  const cat = { label: '2026–27' };
  const p = (slug, name) => ({ slug, name, title: 'Business Specialization', type: 'Specialization', field: '', faculty: '' });
  const html = countsSection('ECON101', [p('cs-business-specialization', 'Business Specialization (Computer Science)'), p('se-business-specialization', 'Business Specialization (Software Engineering)')].map((x) => ({ p: x, roles: ['Approved Courses List'] })), cat);
  assert.match(html, /<span class="pbase">Business Specialization<\/span> <a class="pv" href="\/programs\/cs-business-specialization\/"[^>]*>Computer Science<\/a> · <a class="pv" href="\/programs\/se-business-specialization\/"[^>]*>Software Engineering<\/a> <span class="t">Approved Courses List<\/span>/);
  assert.doesNotMatch(html, /data-s=/, 'nothing filters this list');
});

test('graduate programs: names, pages, counts toward, Pathways’ list', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { readPrograms, countsSection } = await import('./lib/programs.mjs');
  const G = await import('./lib/gradprograms.mjs');
  assert.deepEqual(G.gradParts('Master of Mathematics (MMath) in Computer Science - Co-operative Program (transfer entry)'), { degree: 'MMath', subject: 'Computer Science', variant: 'Co-operative Program (transfer entry)' });
  assert.deepEqual(G.gradParts('Graduate Diploma (GDip) in Business and Entrepreneurship (Type 3/Direct-entry)'), { degree: 'GDip', subject: 'Business and Entrepreneurship', variant: 'Type 3/Direct-entry' });
  assert.deepEqual(G.gradParts("Accelerated Master's Program in Biostatistics"), { degree: 'Accelerated master’s', subject: 'Biostatistics', variant: '' });
  assert.deepEqual(G.gradParts('Master of Business, Entrepreneurship and Technology (MBET)'), { degree: 'MBET', subject: '', variant: '' });
  assert.deepEqual(G.gradParts('Doctor of Philosophy (PhD) in Earth Sciences - Water'), { degree: 'PhD', subject: 'Earth Sciences', variant: 'Water' });
  assert.deepEqual(G.gradParts("OD-Accelerated Master's Program in Vision Science"), { degree: 'OD and accelerated master’s', subject: 'Vision Science', variant: '' });

  // The probe's real Fall 2026 Graduate Calendar records (data/probe/samples).
  const dir = new URL('../data/probe/samples/', import.meta.url);
  const samples = readdirSync(dir).filter((f) => f.startsWith('programs-fall-2026-gr-')).map((f) => JSON.parse(readFileSync(new URL(f, dir))));
  assert.ok(samples.length >= 5);
  const grad = readPrograms(samples.map((x) => x.indexEntry), new Map(samples.map((x) => [x.indexEntry.pid, x.record])));
  assert.equal(grad.list.length, samples.length);
  assert.ok(grad.list.every((p) => p.level === 'grad' && p.slug && p.name));
  const phd = grad.list.find((p) => /PhD\) in Applied Economics$/.test(p.title));
  assert.equal(phd.type, 'PhD');
  assert.equal(phd.field, 'Economics');
  assert.ok(phd.unit.length > 0 && phd.admit.length > 0);
  const acc = grad.list.find((p) => /Accelerated Master/.test(p.title));
  assert.match(acc.slug, /^accelerated-master-s-program-in-actuarial-science$/, 'no code: slugged by its title');
  const ma = grad.list.find((p) => /Political Science/.test(p.title));
  assert.ok(ma.options.length >= 1);

  const counts = G.gradCounts(grad);
  assert.ok([...counts.values()].flat().some((x) => x.p === phd), 'the PhD names courses');
  const known = { has: () => true, href: (c) => `/${c.toLowerCase()}/`, retired: new Set() };
  const html = G.gradProgramPage({ p: phd, programs: grad, ugPrograms: { list: [{ slug: 'h-economics', name: 'Economics (BA Honours)', type: 'Major', field: 'Economics', level: 'ug' }] }, cat: { label: 'Fall 2026', pageUrl: 'https://example.org/catalog' }, known, builtAt: new Date(), version: 't' });
  assert.match(html, /<h1><span class="title">Doctor of Philosophy \(PhD\) in Applied Economics<\/span><\/h1>/);
  assert.match(html, /<dt>Unit<\/dt>/);
  assert.match(html, /Economics as an undergraduate/);
  assert.match(html, /href="\/programs\/h-economics\/"/);
  assert.match(html, /https:\/\/example\.org\/catalog#\/programs\//);
  assert.match(html, new RegExp(`<a class="plan-btn" href="/pathways/#grad=${phd.slug}"[^>]*>See it in Pathways</a>`), 'into Pathways, with the plans that lead to it');
  const index = G.gradProgramsIndexPage({ programs: grad, cat: { label: 'Fall 2026' }, builtAt: new Date(), version: 't' });
  assert.match(index, /href="\/programs\/grad\/[a-z0-9-]+\/"/);
  const { list, ct } = G.gradPathways(grad, (c) => `Title ${c}`);
  assert.equal(list.length, grad.list.length);
  assert.ok(list.some((g) => g.ad && g.ad.length <= 262), 'admission in a sentence or two');
  assert.ok(list.every((g) => g.s && g.n && g.t && g.d));
  assert.ok(Object.values(ct).every((t) => t.startsWith('Title ')));
  const one = [...counts.entries()][0];
  assert.match(countsSection(one[0], one[1], { label: 'Fall 2026' }, [], { grad: true }), /By the Fall 2026 Graduate Calendar\./);
  assert.match(countsSection('ECON101', [{ p: { slug: 'h-economics', name: 'Economics (BA Honours)', type: 'Major' }, roles: ['Required'] }], { label: '2026–27' }), /By the 2026–27 calendar\. <a href="\/pathways\/">Pathways<\/a> shows what it finishes for you\./);
});

test('pathways: overrides — counts as, what overlaps, who to ask', () => {
  // [title, units, prereq, coreq, antireq, seasons, cross-listed, gone]
  const one = (...c) => [{ g: 'all', i: [{ r: 'n', n: 1, c }] }];
  const C = {
    MATH117: ['Calculus 1 for Engineering', 0.5, 0, 0, ['MATH127', 'MATH137', 'MATH147'], [4, 0, 0]],
    MATH137: ['Calculus 1 for Honours Mathematics', 0.5, 0, 0, ['MATH117', 'MATH127', 'MATH147'], [4, 4, 4]],
    MATH147: ['Calculus 1 (Advanced Level)', 0.5, 0, 0, 0, [4, 0, 0]],
    MATH138: ['Calculus 2 for Honours Mathematics', 0.5, one('MATH137', 'MATH147'), 0, 0, [4, 4, 4]],
    MATH135: ['Algebra for Honours Mathematics', 0.5, 0, 0, ['MATH145'], [4, 4, 4]],
    MATH145: ['Algebra (Advanced Level)', 0.5, 0, 0, 0, [4, 0, 0]],
    MATH146: ['Linear Algebra 1 (Advanced Level)', 0.5, [{ g: 'all', i: [{ r: 'all', c: ['MATH145'] }] }], 0, ['MATH136'], [0, 4, 0]],
    SOC327: ['x', 0.5, 0, 0, 0, [4, 0, 0], ['LS327']],
  };
  // Antirequisites either way round are overlaps: where an override is usually asked for.
  assert.ok(PE.overlap('MATH135', 'MATH145', C) && PE.overlap('MATH145', 'MATH135', C));
  assert.deepEqual(PE.overlapsOf('MATH137', C).sort(), ['MATH117', 'MATH127', 'MATH147']);
  assert.deepEqual(PE.typicalFor(['MATH145'], new Set(['MATH135', 'CS135']), C), [{ have: 'MATH135', for: 'MATH145' }], 'MATH 146 asks for 145; you have 135');
  assert.deepEqual(PE.typicalFor(['MATH145'], new Set(['MATH145', 'MATH135']), C), [], 'nothing to ask for when you have it');
  // "MATH 117 counts as MATH 137": one course under either code, like a cross-listing.
  assert.equal(PE.aliasCourses(C, []), C, 'no pairs, no copy');
  const CE = PE.aliasCourses(C, [['MATH117', 'MATH137'], ['BUS127W', 'MATH135'], ['MATH1XX#2', 'MATH147']]);
  assert.deepEqual(CE.MATH137[6], ['MATH117']);
  assert.deepEqual(CE.MATH117[6], ['MATH137']);
  assert.equal(C.MATH137[6], undefined, 'the calendar’s own courses are untouched');
  assert.deepEqual(CE.BUS127W, ['', 0.5, 0, 0, 0, [0, 0, 0], ['MATH135'], 1], 'a course from elsewhere: a bare entry, marked gone');
  assert.deepEqual(CE.MATH147[6], ['MATH1XX#2'], 'a second placeholder, under its own key');
  const equiv = PE.equivOf(CE);
  assert.deepEqual(equiv.get('SOC327'), ['LS327'], 'cross-listings as before');
  assert.equal(PE.holds(C.MATH138[2], new Set(['MATH117']), { equiv: PE.equivOf(C) }), false);
  assert.equal(PE.holds(C.MATH138[2], new Set(['MATH117']), { equiv }), true, 'as a prerequisite');
  const plan = { s: 'p', n: 'P', t: 'Major', req: [{ h: 'Required Courses', r: [{ r: 'all', c: ['MATH137'] }, { r: 'all', c: ['MATH135'] }] }] };
  const planned = new Map([['MATH117', { units: 0.5 }], ['BUS127W', { units: 0.5 }]]);
  assert.equal(PE.evaluate(plan, planned, { courses: C }).have, 0);
  const ev = PE.evaluate(plan, planned, { courses: CE });
  assert.equal(ev.have, 2, 'toward a plan');
  assert.deepEqual([...ev.used].sort(), ['BUS127W', 'MATH117'], 'under the course that’s in the grid');
  assert.deepEqual(ev.rows.filter((r) => r.kind === 'all').map((r) => r.got), [['MATH137'], ['MATH135']]);
  // Who decides, in the Registrar's words, and where each faculty says to ask.
  const h = PE.overrideHelp('pre', 'MATH146', 'mat');
  assert.equal(h.error, 'Requisites have not been met');
  assert.match(h.how, /Override Requisites/);
  assert.match(h.note, /MATH courses aren’t normally given/);
  assert.equal(h.faculty.name, 'Mathematics');
  assert.match(h.faculty.url, /^https:\/\/uwaterloo\.ca\/math\//);
  assert.equal(PE.overrideHelp('pre', 'ECON301', 'art').note, '');
  assert.match(PE.overrideHelp('anti', 'ECON221', 'art').how, /academic advisor/);
  assert.equal(PE.overrideHelp('load').error, 'Term maximum exceeded');
  assert.equal(PE.overrideHelp('pre', 'XX101', 'zzz').faculty, null);
  for (const f of Object.values(PE.FACULTY_OVERRIDES)) assert.match(f.url, /^https:\/\/uwaterloo\.ca\//);
});

test('pathways: every rule wording in the 2026–27 calendar has a kind', () => {
  // From a census of all 4,344 course pages and 505 programs (Nov 2026): [lead, kind, n].
  const leads = [
    // prerequisites and corequisites
    ['Complete all of the following', 'all'],
    ['Complete 1 of the following', 'n', 1],
    ['Must have completed the following:', 'all'],
    ['Must have completed at least 1 of the following:', 'n', 1],
    ['Earned a minimum grade of 60% in each of the following:', 'all'],
    ['Earned a minimum grade of 60% in at least 1 of the following:', 'n', 1],
    ['Completed or concurrently enrolled in:', 'all'], // 105 corequisites that nothing used to check
    ['Completed or concurrently enrolled in at least 1 of the following:', 'n', 1],
    ['Completed or concurrently enrolled in the following:', 'all'],
    ['Must have completed:', 'all'],
    ['Must have completed 1 of the following:', 'n', 1],
    ['Must have completed one of the following:', 'n', 1],
    ['Must have complete the following:', 'all'],
    ['Must have complete at least 2 of the following:', 'n', 2],
    // antirequisites
    ['Not completed nor concurrently enrolled in any of the following:', 'not'],
    ['Not completed any of the following:', 'not'],
    ['Not completed nor concurrently enrolled in:', 'not'],
    ['Not completed nor concurrently enrolled in the following:', 'not'],
    ['Not completed:', 'not'],
    ['Not completed nor currently enrolled in:', 'not'],
    ['Not completed or currently enrolled in:', 'not'],
    ['Not completed any the following:', 'not'],
    ['Not completed any of the of the following:', 'not'],
    // programs
    ['Complete 2 of the following:', 'n', 2],
    ['Complete all the following:', 'all'],
    ['Choose any of the following:', 'any'],
    ['Complete no more than 2 from the following:', 'max', 2],
    ['The following cannot be used towards this academic plan:', 'not'],
    ['Choose any course from the following:', 'any'],
    ['Complete 1 course from the following:', 'n', 1],
    ['Complete 1 additional course from:', 'n', 1],
    ['Complete 2 additional courses from:', 'n', 2],
    ['Complete at least 1 course from:', 'n', 1],
    ['Complete of the following:', 'n', 1],
    ['Note:', 'list'],
  ];
  for (const [lead, kind, n] of leads) assert.deepEqual(PW.kindOf(lead), n == null ? [kind] : [kind, n], lead);
  // Which antirequisite wordings take in the same term: all but the ones with no enrolment in them.
  const anti = (lead) => PW.antireqCodes([{ type: 'rule', lead, courses: [{ code: 'X100' }] }]).done.length === 0;
  for (const lead of ['Not completed nor concurrently enrolled in any of the following:', 'Not completed nor concurrently enrolled in:', 'Not completed nor currently enrolled in:', 'Not completed or currently enrolled in:']) assert.ok(anti(lead), lead);
  for (const lead of ['Not completed any of the following:', 'Not completed:', 'Not completed any the following:', 'Not completed any of the of the following:']) assert.ok(!anti(lead), lead);
});

test('pathways: corequisites, exact levels and rules for one program’s students', () => {
  const rule = (lead, ...codes) => ({ type: 'rule', lead, courses: codes.map((code) => ({ code })) });
  const text = (t) => ({ type: 'text', text: t });
  const group = (lead, ...items) => ({ type: 'group', lead, items });
  const kin = { code: 'H-Kinesiology', faculty: 'Faculty of Health', name: 'Kinesiology' };
  const cs = { code: 'H-Computer Science', faculty: 'Faculty of Mathematics', name: 'Computer Science' };
  const che = { code: 'H-Chemical Engineering', faculty: 'Faculty of Engineering', name: 'Chemical Engineering' };

  // ACTSC 232: "Completed or concurrently enrolled in: MTHEL131". Met in the same term or before, not after.
  const co = PW.compact([rule('Completed or concurrently enrolled in:', 'MTHEL131')]);
  assert.deepEqual(co, [{ r: 'all', c: ['MTHEL131'], cc: 1 }]);
  assert.equal(PE.holds(co, new Set(['ACTSC232', 'MTHEL131']), {}), true);
  assert.equal(PE.holds(co, new Set(['ACTSC232']), {}), false);
  assert.deepEqual(PE.missing(co, new Set(['ACTSC232']), {}), ['MTHEL131']);
  // The same wording inside prerequisites (AMATH 350): the course's own term counts.
  assert.equal(PE.holds(co, new Set(), { same: new Set(['MTHEL131']) }), true);
  assert.equal(PE.holds(co, new Set(), { same: new Set(['AMATH350']) }), false);
  assert.equal(PE.holds(PW.compact([rule('Must have completed the following:', 'MTHEL131')]), new Set(), { same: new Set(['MTHEL131']) }), false, 'a plain prerequisite wants it earlier');
  // The short and odd wordings that nothing used to check.
  assert.equal(PE.holds(PW.compact([rule('Must have completed:', 'SYDE112')]), new Set(), {}), false);
  assert.equal(PE.holds(PW.compact([rule('Must have completed 1 of the following:', 'BUS127W', 'BUS227W')]), new Set(['BUS227W']), {}), true);
  assert.equal(PE.holds(PW.compact([rule('Must have completed one of the following:', 'AMATH231', 'AMATH373')]), new Set(), {}), false);

  // KIN 104: "Corequisite is for H-Kinesiology students only" beside the lab.
  const kin104 = PW.compact([group('Complete all of the following', text('Corequisite is for H-Kinesiology students only'), rule('Completed or concurrently enrolled in:', 'KIN104L'))]);
  assert.equal(kin104[0].only, 'H-Kinesiology');
  assert.equal(PE.holds(kin104, new Set(['KIN104']), { plans: [kin] }), false, 'a Kinesiology student needs the lab');
  assert.equal(PE.holds(kin104, new Set(['KIN104', 'KIN104L']), { plans: [kin] }), true);
  assert.equal(PE.holds(kin104, new Set(['KIN104']), { plans: [cs] }), true, 'nobody else does');
  assert.equal(PE.holds(kin104, new Set(['KIN104']), {}), null, 'no plan picked: can’t tell');
  assert.deepEqual(PE.missing(kin104, new Set(['KIN104']), { plans: [kin] }), ['KIN104L']);
  // CHEM 262: "…for students enrolled in Chemical Engineering only:"
  const chem262 = PW.compact([group('Complete all of the following', text('Corequisite is for students enrolled in Chemical Engineering only:'), rule('Completed or concurrently enrolled in:', 'CHEM262L'))]);
  assert.equal(chem262[0].only, 'Chemical Engineering');
  assert.equal(PE.holds(chem262, new Set(), { plans: [che] }), false);
  assert.equal(PE.holds(chem262, new Set(), { plans: [cs] }), true);

  // "Students must be in level 1A": that level, not a later one. "…in at least level 2A" is a floor.
  const lx = PW.compact([text('Students must be in level 1A')]);
  assert.deepEqual(lx, [{ t: 'Students must be in level 1A', lx: '1A' }]);
  assert.equal(PE.holds(lx, new Set(), { level: '1A' }), true);
  assert.equal(PE.holds(lx, new Set(), { level: '2A' }), false);
  assert.equal(PE.holds(lx, new Set(), {}), null);
  assert.deepEqual(PE.why(lx, new Set(), { level: '2A' }).exact, ['1A']);
  const either = PW.compact([group('Complete 1 of the following', text('Students must be in level 1A'), text('Students must be in level 1B'))]);
  assert.equal(PE.holds(either, new Set(), { level: '1B' }), true);
  assert.equal(PE.holds(either, new Set(), { level: '2A' }), false);
  assert.equal(PW.hints('Students must be in at least level 2A').lv, '2A');
  assert.equal(PW.hints('Students must be in level 3A or higher').lv, '3A');
  assert.equal(PW.hints('Students must be in level 3A or higher').lx, undefined);

  // "Enrolled in a program offered by Faculty of Engineering": by the plan's faculty.
  assert.equal(PE.enrolled('a program offered by Faculty of Engineering', [che]), true);
  assert.equal(PE.enrolled('a program offered by Faculty of Engineering', [cs]), false, 'a Mathematics major isn’t in one');
  assert.equal(PE.enrolled('a program offered by Faculty of Engineering', []), null, 'no plans: no telling');

  // A "Not completed…" rule inside prerequisites isn't something the course builds on.
  const C = { B200: ['', 0.5, [{ r: 'not', c: ['A100'] }, { r: 'all', c: ['Z100'] }], 0, 0, [1, 1, 1]], A100: ['', 0.5, 0, 0, 0, [1, 1, 1]], Z100: ['', 0.5, 0, 0, 0, [1, 1, 1]] };
  assert.ok(PE.buildsOn('B200', 'Z100', C) && !PE.buildsOn('B200', 'A100', C));
});

test('pathways: who a course is for (majors answer a kind of program, minors only a list that names them)', () => {
  // Plans as the calendar has them: code, faculty, full name, type.
  const P = (code, faculty, name, type = 'Major') => ({ code, faculty, name, type });
  const afm = P('H-Accounting & Financial Management', 'Faculty of Arts', 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)');
  const mathMinor = P('Mathematics Minor', 'Faculty of Mathematics', 'Mathematics Minor', 'Minor');
  const actscMinor = P('Actuarial Science Minor', 'Faculty of Mathematics', 'Actuarial Science Minor', 'Minor');
  const cs = P('H-Computer Science (BCS)', 'Faculty of Mathematics', 'Computer Science (Bachelor of Computer Science - Honours)');
  const stat = P('H-Statistics', 'Faculty of Mathematics', 'Statistics (Bachelor of Mathematics - Honours)');
  const math3 = P('3G-Mathematics', 'Faculty of Mathematics', 'Mathematics (Bachelor of Mathematics, Three-Year General)');
  const jhActsc = P('JH-Actuarial Science', 'Faculty of Mathematics', 'Actuarial Science (Joint Honours)');
  const bio = P('H-Biology', 'Faculty of Science', 'Biology (Bachelor of Science - Honours)');
  const ce = P('H-Computer Engineering', 'Faculty of Engineering', 'Computer Engineering (Bachelor of Applied Science - Honours)');
  const se = P('H-Software Engineering', 'Faculties of Engineering and Mathematics', 'Software Engineering (Bachelor of Software Engineering - Honours)');
  const cfm = P('H-Computing & Financial Management', 'Faculties of Arts and Mathematics', 'Computing and Financial Management (Bachelor of Computing and Financial Management - Honours)');
  const meBA = P('H-Mathematical Economics (BA)', 'Faculties of Arts and Mathematics', 'Mathematical Economics (Bachelor of Arts - Honours)');
  const meBMath = P('H-Mathematical Economics (BMath)', 'Faculties of Arts and Mathematics', 'Mathematical Economics (Bachelor of Mathematics - Honours)');
  const sfm = P('H-Sustainability & Financial Management', 'Faculties of Arts and Environment', 'Sustainability and Financial Management (Bachelor of Sustainability and Financial Management - Honours)');
  const kin = P('H-Kinesiology', 'Faculty of Health', 'Kinesiology (Bachelor of Science - Honours)');
  const healthSci = P('H-Health Sciences', 'Faculty of Health', 'Health Sciences (Bachelor of Science - Honours)');
  const artsBus = P('Arts & Business', 'Faculty of Arts', 'Arts and Business');
  const econ = P('H-Economics', 'Faculty of Arts', 'Economics (Bachelor of Arts - Honours)');
  const pharm = P('Pharmacy', 'Faculty of Science', 'Pharmacy (Doctor of Pharmacy)');
  const sw = P('H-Social Work', 'Renison University College', 'Social Work (Bachelor of Social Work - Honours)');
  const sdsBsw = P('H-BA (SDS) & H-BSW Double Degree', 'Faculty of Arts with Renison University College', 'Social Development Studies and Social Work Double Degree (Bachelor of Arts - Honours and Bachelor of Social Work - Honours)');
  const psychRI = P('PSYCH-Research Intensive Specialization', 'Faculty of Arts', 'Research Intensive Specialization (Psychology)', 'Specialization');
  const psych = P('H-Psychology (BA)', 'Faculty of Arts', 'Psychology (Bachelor of Arts - Honours)');
  const every = [afm, mathMinor, actscMinor, cs, stat, math3, jhActsc, bio, ce, se, cfm, meBA, meBMath, sfm, kin, healthSci, artsBus, econ, pharm, sw, sdsBsw, psychRI, psych];
  // Every plan in the calendar, by code and by name: how a list is read as plans and nothing else.
  const codes = [...every.flatMap((p) => [p.code, p.name.replace(/\s*\([^()]*\)\s*$/, '')]), 'H-Actuarial Science', 'H-Mathematical Physics (BSc)', 'H-Mathematical Physics (BMath)', 'H-Electrical Engineering', 'H-Recreation, Leadership & Health', 'JH-Mathematics', 'H-Science', 'H-Chemical Engineering', 'H-Applied Mathematics with Scientific Computing & Scientific Machine Learning', 'H-Applied Mathematics', 'H-Knowledge Integration', 'Knowledge Integration Minor', 'H-Psychology (BSc)'];
  const who = (...plans) => Object.assign(plans, { codes });
  const is = (text, plans, want, note) => assert.equal(PE.enrolled(text, who(...plans)), want, `${text} · ${plans.map((p) => p.code).join(' + ')}${note ? ` · ${note}` : ''}`);
  const Y = true;
  const N = false;
  const Q = null;

  // The report: STAT 231 asks for "an Honours Mathematics program". A Mathematics Minor isn't one.
  const HM = 'an Honours Mathematics program';
  is(HM, [afm, mathMinor], N, 'the minor doesn’t make an Accounting student a Mathematics one');
  is(HM, [mathMinor], Q, 'no major picked yet: the degree isn’t known');
  for (const p of [cs, stat, jhActsc, cfm, meBMath]) is(HM, [p], Y);
  for (const p of [math3, bio, ce, kin, artsBus, pharm, afm]) is(HM, [p], N);
  is(HM, [math3], N, 'a General degree isn’t Honours');
  is(HM, [se], Q, 'shared with Engineering, whose degree it is: MATH 135 lists it beside Honours Mathematics');
  is(HM, [meBA], Q, 'shared with Arts, and a BA');
  is(HM, [sw], Q, 'a college with no faculty named');
  is('Honours Mathematics', [cs], Y, 'the kind of program, not a plan called H-Mathematics');
  is('an Honours Mathematics program or Mathematics/BASE', [afm, mathMinor], N);
  is('an Honours Mathematics program or Mathematics/BASE', [stat], Y);
  // A list that names the minor is answered by the minor.
  is('H-Actuarial Science, JH-Actuarial Science, or Actuarial Science Minor', [afm, actscMinor], Y);
  is('H-Actuarial Science, JH-Actuarial Science, or Actuarial Science Minor', [afm, mathMinor], N);
  is('H-Knowledge Integration, or Knowledge Integration Minor', [bio], N);
  is('PSYCH-Research Intensive Specialization, or H-Psychology (BSc)', [psych, psychRI], Y);
  is('PSYCH-Research Intensive Specialization, or H-Psychology (BSc)', [psych], N);

  // A faculty, by a major in it: the minor's faculty never counts.
  is('a program offered by Faculty of Engineering', [ce], Y);
  is('a program offered by the Faculty of Engineering', [se], Y, 'its degree is Engineering’s');
  is('a program offered by Faculty of Engineering', [afm, mathMinor], N);
  is('a program offered by the Faculties of Arts, Environment, or Health', [afm], Y);
  is('a program offered by the Faculties of Arts, Environment, or Health', [kin], Y);
  is('a program offered by the Faculties of Arts, Environment, or Health', [sfm], Y, 'both of its faculties are named');
  is('a program offered by the Faculties of Arts, Environment, or Health', [cs], N);
  is('a program offered by the Faculties of Arts, Environment, or Health', [bio, P('Economics Minor', 'Faculty of Arts', 'Economics Minor', 'Minor')], N);
  is('a program offered by the Faculties of Arts, Environment, or Health', [cfm], Q);
  is('a program offered by the Faculties of Engineering, Mathematics, or Science', [bio], Y, 'not a list of plans named Mathematics and Science');
  is('a program offered by the Faculties of Engineering, Mathematics, or Science', [afm], N);
  is('a program in Faculties of Mathematics or Science', [pharm], Y);
  is('a Faculty of Science program', [bio], Y);
  is('a Faculty of Science program', [kin], N, 'a BSc in the Faculty of Health');
  is('an Honours Faculty of Mathematics or a Faculty of Science program', [math3], N);
  is('an Honours Faculty of Mathematics or a Faculty of Science program', [pharm], Y);
  is('a Faculty of Engineering program or an Honours Science program', [bio], Y);
  is('a Faculty of Engineering program or an Honours Science program', [pharm], N);
  is('an Honours Science plan', [bio], Y);
  is('an Engineering program', [ce], Y);
  is('an Engineering program', [cs], N);
  // Honours or not.
  is('an Honours program', [afm], Y);
  is('an Honours program', [math3], N);
  is('an Honours program', [pharm], N);
  is('an Honours program', [artsBus], Q, 'it goes with an Honours major that isn’t picked yet');
  is('an Honours program', [artsBus, econ], Y);
  // A degree, from the major's name; a Joint Honours major takes the other major's.
  is('a BASc program', [ce], Y);
  is('a BASc program', [se], N);
  is('Bachelor of Applied Science or Bachelor of Software Engineering', [se], Y);
  is('a Bachelor of Applied Science program', [cs], N);
  is('Bachelor of Computer Science or Bachelor of Mathematics programs', [cs], Y);
  is('Bachelor of Computer Science or Bachelor of Mathematics programs', [math3], Y);
  is('Bachelor of Computer Science or Bachelor of Mathematics programs', [cfm], N);
  is('Bachelor of Computer Science or Bachelor of Mathematics programs', [jhActsc], Q);
  is('Bachelor of Computer Science or Bachelor of Mathematics programs', [jhActsc, stat], Y);
  is('a BASc program', [jhActsc, stat], N);
  is('a Bachelor of Science program in the Faculty of Science', [bio], Y);
  is('a Bachelor of Science program in the Faculty of Science', [kin], N);
  is('an undergraduate degree program or MATH/ELAS', [afm], Y);
  // What the grid can't see.
  is('a co-operative program', [cs], Q);
  is('Math/Business plans', [cs], Q);
  // Names that aren't plans in this calendar: not yours, unless one of yours may be it under another name.
  is('Make-up Psychology', [psych], N);
  is('H-Biotechnology/Chartered Professional Accountancy', [afm], N);
  is('Health Studies', [healthSci], Q, 'Health Sciences now');
  is('Health Studies', [kin], N);
  is('H-Applied Mathematics with Scientific Computing', [P('H-Applied Mathematics', 'Faculty of Mathematics', 'Applied Mathematics (Bachelor of Mathematics - Honours)')], Q);
  is('H-Applied Mathematics with Scientific Computing', [cs], N);
  // Someone following an older calendar has the plan's old name.
  const old = P('H-Recreation & Leisure Studies', 'Faculty of Health', 'Recreation and Leisure Studies (Bachelor of Arts - Honours)');
  is('H-Recreation, Leadership & Health', [old], Q);
  is('H-Recreation, Leadership & Health', [kin], N);
  // By name, and "Joint Honours X" for JH-X.
  is('Social Development Studies and Social Work Double Degree', [sdsBsw], Y);
  is('Social Development Studies and Social Work Double Degree', [econ], N);
  is('Chemical Engineering', [ce], N);
  is('Joint Honours Actuarial Science', [jhActsc], Y);
  // The whole sentence works too.
  is('Students enrolled in H-Statistics', [stat], Y);

  // "Not open to students enrolled in …" (antirequisites): the same reading.
  for (const t of ['Faculty of Mathematics programs', 'programs offered by Faculty of Mathematics', 'a Faculty of Mathematics program', 'the Faculty of Mathematics', 'Faculty of Mathematics program']) {
    is(t, [cs], Y);
    is(t, [math3], Y, 'General degrees too');
    is(t, [afm, mathMinor], N, 'open to a minor’s student');
    is(t, [se], Q);
  }
  is('Faculty of Arts or Faculty of Environment programs', [afm], Y);
  is('Faculty of Arts or Faculty of Environment programs', [sfm], Y);
  is('Faculty of Arts or Faculty of Environment programs', [stat], N);
  is('programs offered by the Faculty of Science', [pharm], Y);
  is('Pharmacy', [pharm], Y);
  is('Arts & Business', [artsBus, econ], Y);
  is('3G-Mathematics', [math3], Y);
  is('3G-Mathematics', [stat], N);

  // The build keeps who a course is closed to, and whose an antirequisite list is.
  const rule = (lead, ...list) => ({ type: 'rule', lead, courses: list.map((code) => ({ code })) });
  const text = (t) => ({ type: 'text', text: t });
  const group = (...items) => ({ type: 'group', lead: 'Complete all of the following', items });
  const NOT = 'Not completed nor concurrently enrolled in any of the following:';
  // ACTSC 221, as the calendar has it.
  const actsc221 = [group(rule(NOT, 'ACTSC231'), text('Not open to students enrolled in H-Actuarial Science, or JH-Actuarial Science'), group(text('The following antirequisites are only for students in the Faculty of Mathematics.'), rule(NOT, 'CIVE392')))];
  assert.deepEqual(PW.antireqCodes(actsc221), { all: ['ACTSC231', 'CIVE392'], done: [], closed: ['H-Actuarial Science, or JH-Actuarial Science'], only: [['the Faculty of Mathematics', ['CIVE392']]] });
  // From the calendar's own markup (as CS 341's "Enrolled in" is written): the sentence with its links.
  const a = (id, t) => `<a href="#/programs/view/${id}" target="_blank">${t}</a>`;
  const kuali = '<div><div><div><ul><li><span>Complete all of the following</span><ul>' +
    '<li data-test="ruleView-A"><div data-test="ruleView-A-result">Not completed nor concurrently enrolled in any of the following: <div><ul style="margin-top:5px;margin-bottom:5px"><li><span><a href="#/courses/view/1" target="_blank">ACTSC231</a> <!-- -->-<!-- --> Introductory Financial Mathematics <span style="margin-left:5px">(0.50)</span></span></li></ul></div></div></li>' +
    `<li data-test="ruleView-B"><div data-test="ruleView-B-result">Not open to students enrolled in <span>${a('68a4', 'H-Actuarial Science')}, or ${a('69b9', 'JH-Actuarial Science')}</span></div></li>` +
    '<div><span class="rules_groupHeader_37"></span><li><span>Complete all of the following</span><ul>' +
    '<li data-test="ruleView-C"><div data-test="ruleView-C-result">The following antirequisites are only for students in the Faculty of Mathematics.</div></li>' +
    '<li data-test="ruleView-D"><div data-test="ruleView-D-result">Not completed nor concurrently enrolled in any of the following: <div><ul style="margin-top:5px;margin-bottom:5px"><li><span><a href="#/courses/view/2" target="_blank">CIVE392</a> <!-- -->-<!-- --> Economics and Life Cycle Cost Analysis <span style="margin-left:5px">(0.50)</span></span></li></ul></div></div></li>' +
    '</ul></li></div></ul></li></ul></div></div></div>';
  const parsed = PW.antireqCodes(kualiToTree(kuali));
  assert.deepEqual(parsed, { all: ['ACTSC231', 'CIVE392'], done: [], closed: ['H-Actuarial Science, or JH-Actuarial Science'], only: [['the Faculty of Mathematics', ['CIVE392']]] });
  // Ability isn't a plan: "Not open to students with native, near-native, or similar advanced ability", "… fluent writers of English".
  assert.deepEqual(PW.antireqCodes([text('Not open to students with native, near-native, or similar advanced ability'), text('Not open to fluent writers of English'), text('Not open to students in a Faculty of Mathematics program'), text('Not open to students enrolled in Faculty of Mathematics programs')]).closed, ['a Faculty of Mathematics program', 'Faculty of Mathematics programs']);
  const course = (title, antireq, prereq = null) => ({ title, units: 0.5, prereq, coreq: null, antireq });
  const catalog = { label: '2026–27', courses: new Map([['ACTSC221', course('Introductory Financial Mathematics (Non-Specialist Level)', actsc221)], ['CIVE392', course('Economics', null)], ['ACTSC231', course('Introductory Financial Mathematics', null)], ['CS105', course('Introduction to Computer Programming 1', [text('Not open to students enrolled in programs offered by Faculty of Mathematics')])], ['X100', course('Plain', null)]]) };
  const d = PW.pathwaysData({ programs: { list: [] }, combos: new Map(), catalog, schedules: new Map(), curTerm: '1269' });
  assert.deepEqual(d.courses.ACTSC221.slice(4), [['ACTSC231', 'CIVE392'], [0, 0, 0], [], 0, 0, ['H-Actuarial Science, or JH-Actuarial Science'], [['the Faculty of Mathematics', ['CIVE392']]]]);
  assert.deepEqual(d.courses.CS105.slice(4), [0, [0, 0, 0], [], 0, 0, ['programs offered by Faculty of Mathematics']]);
  assert.equal(d.courses.X100.length, 6, 'nothing extra on a course with none of it');
  const C = structuredClone(d.courses);
  assert.deepEqual(PE.closedTo('CS105', C, who(cs)), ['programs offered by Faculty of Mathematics']);
  assert.deepEqual(PE.closedTo('CS105', C, who(afm, mathMinor)), [], 'a minor’s student can take it');
  assert.deepEqual(PE.closedTo('CS105', C, who()), []);
  assert.deepEqual(PE.closedTo('ACTSC221', C, who(jhActsc, stat)), ['H-Actuarial Science, or JH-Actuarial Science']);
  // ACTSC 221's CIVE 392 is an antirequisite for Mathematics students alone.
  assert.equal(PE.antiFor(C, who(ce)), true);
  assert.deepEqual(C.ACTSC221[4], ['ACTSC231'], 'not for an Engineering student');
  assert.equal(PE.antiLists('ACTSC221', 'CIVE392', C), false);
  assert.equal(PE.antiFor(C, who(ce)), false, 'nothing to change the second time');
  assert.equal(PE.antiFor(C, who(stat)), true);
  assert.deepEqual(C.ACTSC221[4], ['ACTSC231', 'CIVE392']);
  PE.antiFor(C, who(ce));
  PE.antiFor(C, who());
  assert.deepEqual(C.ACTSC221[4], ['ACTSC231', 'CIVE392'], 'no plans: it stays');
  PE.antiFor(C, who(se));
  assert.deepEqual(C.ACTSC221[4], ['ACTSC231', 'CIVE392'], 'no telling: it stays');

  // Requisite wordings that used to be read as notes.
  const pre = (...nodes) => PW.compact(nodes);
  // PSYCH 391: "Enrolled in: Make-up Psychology" (with a colon) beside the real list.
  assert.equal(PW.hints('Enrolled in: Make-up Psychology').en, 'Make-up Psychology');
  const psych391 = pre({ type: 'group', lead: 'Complete 1 of the following', items: [text('Enrolled in H-Psychology (BSc), or PSYCH-Research Intensive Specialization'), text('Enrolled in: Make-up Psychology')] });
  assert.equal(PE.holds(psych391, new Set(), { plans: who(psych, psychRI) }), true);
  assert.equal(PE.holds(psych391, new Set(), { plans: who(psych) }), false, 'used to be "can’t tell" for everyone');
  // COMMST 225: "The following prerequisites are applicable to students enrolled in a Faculty of Mathematics program".
  const commst225 = pre(group(text('The following prerequisites are applicable to students enrolled in a Faculty of Mathematics program'), rule('Complete 1 of the following:', 'COMMST100', 'ENGL109')));
  assert.equal(commst225[0].only, 'a Faculty of Mathematics program');
  assert.equal(PE.holds(commst225, new Set(), { plans: who(cs) }), false, 'a Mathematics student needs one');
  assert.equal(PE.holds(commst225, new Set(['ENGL109']), { plans: who(cs) }), true);
  assert.equal(PE.holds(commst225, new Set(), { plans: who(afm, mathMinor) }), true, 'nobody else does');
  assert.equal(PE.holds(commst225, new Set(), { plans: who(se) }), null);
  assert.equal(PE.holds(commst225, new Set(), {}), null);
  // COMMST 228: COMMST 101, or (for Mathematics students) one of the others. Everyone else needs COMMST 101.
  const commst228 = pre({ type: 'group', lead: 'Complete 1 of the following', items: [rule('Must have completed the following:', 'COMMST101'), group(text('The following prerequisites are applicable to students enrolled in a Faculty of Mathematics program'), rule('Complete 1 of the following:', 'COMMST100', 'ENGL109'))] });
  assert.equal(PE.holds(commst228, new Set(['ENGL109']), { plans: who(cs) }), true);
  assert.equal(PE.holds(commst228, new Set(['ENGL109']), { plans: who(afm) }), false, 'not a way through for an Accounting student');
  assert.deepEqual(PE.missing(commst228, new Set(['ENGL109']), { plans: who(afm) }), ['COMMST101']);
  assert.equal(PE.holds(commst228, new Set(['COMMST101']), { plans: who(afm) }), true);
  assert.equal(PE.holds(commst228, new Set(['ENGL109']), { plans: who(se) }), null);

  // STAT 231, as the calendar has it, and what follows from it.
  const en = (t) => ({ t: `Enrolled in ${t}`, en: t });
  const stat231 = [{ g: 'all', i: [{ r: 'n', n: 1, c: ['MATH128', 'MATH138'] }, { r: 'n', n: 1, c: ['STAT220', 'STAT230'] }, { g: 'n', n: 1, i: [en('H-Mathematical Physics (BSc), or H-Mathematical Physics (BMath)'), en(HM)] }] }];
  const S = {
    STAT231: ['Statistics', 0.5, stat231, 0, ['STAT221'], [4, 4, 4]],
    STAT221: ['Statistics (Non-Specialist Level)', 0.5, [{ g: 'all', i: [{ r: 'n', n: 1, c: ['MATH128', 'MATH138'] }, { r: 'n', n: 1, c: ['STAT220', 'STAT230'] }] }], 0, ['STAT231'], [4, 4, 4]],
    STAT230: ['Probability', 0.5, [{ g: 'all', i: [{ r: 'n', n: 1, c: ['MATH128', 'MATH138'] }, { g: 'n', n: 1, i: [en(HM)] }] }], 0, ['STAT220'], [4, 4, 4]],
    STAT220: ['Probability (Non-Specialist Level)', 0.5, [{ r: 'n', n: 1, c: ['MATH128', 'MATH138'] }], 0, ['STAT230'], [4, 4, 4]],
    STAT322: ['Sampling', 0.5, [{ r: 'n', n: 1, c: ['STAT221', 'STAT231'] }], 0, 0, [4, 4, 4]],
    MATH128: ['Calculus 2 for the Sciences', 0.5, 0, 0, ['MATH138'], [4, 4, 4]],
    MATH138: ['Calculus 2 for Honours Mathematics', 0.5, 0, 0, ['MATH128'], [4, 4, 4]],
    CS105: ['Introduction to Computer Programming 1', 0.5, 0, 0, 0, [4, 4, 4], [], 0, 0, ['programs offered by Faculty of Mathematics']],
    MATH117: ['Calculus 1 for Engineering', 0.5, [{ g: 'all', i: [en('H-Computer Engineering, H-Electrical Engineering, or H-Software Engineering')] }], 0, 0, [4, 4, 4]],
  };
  const have = new Set(['MATH128', 'STAT220']);
  assert.equal(PE.holds(stat231, have, { plans: who(afm, mathMinor) }), false);
  assert.deepEqual(PE.why(stat231, have, { plans: who(afm, mathMinor) }).plans, ['H-Mathematical Physics (BSc), or H-Mathematical Physics (BMath)', HM]);
  assert.equal(PE.holds(stat231, have, { plans: who(stat) }), true);
  assert.equal(PE.holds(stat231, have, { plans: who(mathMinor) }), null);
  assert.equal(PE.barred('STAT231', S, who(afm, mathMinor)), true, 'whatever else is planned');
  assert.equal(PE.barred('STAT231', S, who(stat)), false);
  assert.equal(PE.barred('STAT231', S, who(mathMinor)), false, 'no telling without a major');
  assert.equal(PE.barred('STAT221', S, who(afm, mathMinor)), false);
  assert.deepEqual(PE.barredFor(stat231, who(afm, mathMinor)), ['H-Mathematical Physics (BSc), or H-Mathematical Physics (BMath)', HM]);
  // The auto-fill: a minor that asks for STAT 322 gets there through the courses its student can take.
  const minor = { s: 'm', n: 'Mathematics Minor', t: 'Minor', f: 'Faculty of Mathematics', c: 'Mathematics Minor', req: [{ h: 'Required Courses', r: [{ r: 'all', c: ['STAT322'] }, { r: 'n', n: 1, c: ['CS105', 'MATH128'] }], l: [] }] };
  const faculty = { STAT: 'mat', MATH: 'mat', CS: 'mat' };
  const picks = (plans) => PE.optimize([minor], new Map(), { courses: S, faculty, ctx: { plans } }).map((x) => x.code);
  const forAfm = picks(who(afm, mathMinor));
  assert.ok(forAfm.includes('STAT221') && forAfm.includes('STAT220') && !forAfm.includes('STAT231') && !forAfm.includes('STAT230'), `Accounting: the non-specialist pair (${forAfm})`);
  const forStat = picks(who(stat, mathMinor));
  assert.ok(forStat.includes('STAT231') && forStat.includes('STAT230') && !forStat.includes('STAT221'), `Statistics: the regular pair (${forStat})`);
  assert.ok(!forStat.includes('CS105') && forStat.includes('MATH128'), `and not CS 105, which is closed to Mathematics students (${forStat})`);
  assert.ok(!forAfm.includes('MATH138'), `the calculus for the Sciences over the one for Honours Mathematics: the minor isn’t the degree (${forAfm})`);
  // The ready list leaves out what the plans can't enrol in.
  const need = new Map([['STAT231', [{ k: 0, kind: 'choice', label: '' }]], ['STAT221', [{ k: 0, kind: 'choice', label: '' }]], ['CS105', [{ k: 0, kind: 'choice', label: '' }]]]);
  const ready = (plans) => PE.readyNow({ courses: S, planned: new Map([['MATH128', { units: 0.5, row: 0 }], ['STAT220', { units: 0.5, row: 0 }]]), before: have, season: 'F', year: 2, plans, need, faculty, row: 1 }).map((x) => x.code);
  assert.deepEqual(ready(who(afm, mathMinor)), ['STAT221', 'CS105']);
  assert.deepEqual(ready(who(stat)), ['STAT231', 'STAT221'], 'the regular version first for a Mathematics student, and no CS 105');

  // A program's own required course is its students' to take, whatever list the course gives (Biomedical
  // Engineering requires MATH 117, which names four other programs): "can't tell", not "no".
  const bme = P('H-Biomedical Engineering', 'Faculty of Engineering', 'Biomedical Engineering (Bachelor of Applied Science - Honours)');
  const bmeProgram = { req: [{ h: 'Required', r: [{ g: 'all', i: [{ r: 'all', c: ['MATH117'] }, { r: 'n', n: 1, c: ['STAT231', 'STAT221'] }] }], l: [{ h: 'List', r: [{ r: 'all', c: ['CS105'] }], l: [] }] }] };
  assert.deepEqual([...PE.namedOutright(bmeProgram)], ['MATH117', 'CS105'], 'not the ones it offers as a choice');
  const mine = Object.assign(who(bme), { own: PE.namedOutright(bmeProgram) });
  assert.equal(PE.barred('MATH117', S, who(bme)), true);
  assert.equal(PE.barred('MATH117', S, mine), false);
  assert.equal(PE.holds(S.MATH117[2], new Set(), PE.ownCtx('MATH117', { plans: mine })), null);
  assert.equal(PE.holds(S.MATH117[2], new Set(), PE.ownCtx('MATH117', { plans: who(bme) })), false);
  assert.equal(PE.barred('STAT231', S, mine), true, 'a choice it lists is still for Mathematics students');
  // …unless every option of the choice is closed to them: then the program means one of them for its students.
  const coMinor = { req: [{ h: 'Required', r: [{ r: 'n', n: 1, c: ['STAT230', 'STAT231'] }, { r: 'n', n: 1, c: ['STAT231', 'STAT221'] }], l: [] }] };
  assert.deepEqual([...PE.namedOutright(coMinor, S, who(afm))], ['STAT230', 'STAT231']);
  assert.deepEqual([...PE.namedOutright(coMinor, S, who(stat))], [], 'nothing closed to a Statistics student');
});

test('pathways: when a course runs (every other year, new, stopped) and what the build keeps of it', () => {
  // The window: Fall 2022 to Winter 2027 (14 terms), as the build makes it.
  const window = [];
  for (let t = '1229'; window.length < 14; t = PE.nextTerm(t)) window.push(t);
  assert.equal(window.at(-1), '1271');
  const bits = (...terms) => PW.ranBits(new Set(terms), window);
  // Every year in each season it runs: nothing to keep.
  assert.equal(bits('1229', '1239', '1249', '1259', '1269'), null);
  assert.equal(PW.ranBits(new Set(), window), null);
  const C = {
    ODD: ['Odd Falls', 0.5, 0, 0, 0, [2, 0, 0]],
    NEW: ['New', 0.5, 0, 0, 0, [0, 1, 0]],
    STOP: ['Stopped', 0.5, 0, 0, 0, [2, 0, 0]],
    GAP: ['Every Fall, one missing from the record', 0.5, 0, 0, 0, [4, 0, 0]],
    TWO: ['Ran the last two Winters', 0.5, 0, 0, 0, [0, 2, 0]],
    SOME: ['Now and then', 0.5, 0, 0, 0, [2, 0, 0]],
    ALL: ['Every term', 0.5, 0, 0, 0, [5, 5, 4]],
    NONE: ['Never lately', 0.5, 0, 0, 0, [0, 0, 0]],
  };
  const ran = { from: '1229', n: 14, c: { ODD: bits('1239', '1259'), NEW: bits('1271'), STOP: bits('1229', '1239'), GAP: bits('1229', '1239', '1259', '1269'), TWO: bits('1261', '1271'), SOME: bits('1229', '1259') } };
  const v = (code, term) => PE.expected(code, term, C, ran).v;
  // AMATH 343: odd Falls.
  assert.equal(v('ODD', '1279'), 'yes');
  assert.equal(v('ODD', '1289'), 'no');
  assert.match(PE.expected('ODD', '1289', C, ran).why, /every other Fall \(2023, 2025\)/);
  assert.equal(v('ODD', '1281'), 'no', 'not in Winter at all');
  // AMATH 446: first ran Winter 2027.
  assert.equal(v('NEW', '1281'), 'maybe');
  assert.match(PE.expected('NEW', '1281', C, ran).why, /new: first ran Winter 2027/);
  assert.equal(v('NEW', '1271'), 'yes', 'in the published schedule');
  assert.equal(v('STOP', '1279'), 'no');
  assert.match(PE.expected('STOP', '1279', C, ran).why, /since Fall 2023/);
  assert.equal(v('GAP', '1279'), 'yes', 'a gap in the record isn’t a pattern');
  assert.equal(v('TWO', '1281'), 'yes');
  assert.equal(v('SOME', '1279'), 'maybe');
  assert.equal(v('ALL', '1275'), 'yes');
  assert.equal(v('NONE', '1279'), 'no');
  assert.equal(v('ALL', '1275'), PE.expected('ALL', '1275', C, null).v, 'no record: by season');
  assert.equal(PE.expected('ODD', '1279', C, null).v, 'yes');
  // pathwaysData writes the window and the bits.
  const course = (title) => ({ title, units: 0.5, prereq: null, coreq: null, antireq: null });
  const catalog = { label: '2026–27', courses: new Map([['AMATH343', course('Discrete Models')], ['CS135', course('Designing Functional Programs')]]) };
  const schedules = new Map([['AMATH343', { terms: { 1239: [{}], 1259: [{}] } }], ['CS135', { terms: Object.fromEntries(window.slice(0, 13).map((t) => [t, [{}]])) }]]);
  const d = PW.pathwaysData({ programs: { list: [] }, combos: new Map(), catalog, schedules, published: { 1271: new Set(['CS135']) }, curTerm: '1269' });
  assert.deepEqual(d.ran, { from: '1229', n: 14, c: { AMATH343: bits('1239', '1259') } });
  assert.deepEqual(d.courses.AMATH343[5], [2, 0, 0]);
  // A term the record has little of (Fall 2024 here: three courses where Falls have a dozen) isn't a pattern:
  // a course that ran the Falls round it ran then too, unless what it shows is every other year.
  const falls = (...t) => ({ terms: Object.fromEntries(t.map((x) => [x, [{}]])) });
  const gappy = new Map([...schedules, ...Array.from({ length: 10 }, (_, k) => [`EVERY${k}`, k < 2 ? falls('1229', '1239', '1249', '1259', '1269') : falls('1229', '1239', '1259', '1269')]), ['ODDF', falls('1239', '1259')], ['EVENF', falls('1229', '1269')], ['NEWF', falls('1259', '1269')]]);
  const cat2 = { ...catalog, courses: new Map([...catalog.courses, ...[...gappy.keys()].filter((c) => !catalog.courses.has(c)).map((c) => [c, course(c)])]) };
  const d2 = PW.pathwaysData({ programs: { list: [] }, combos: new Map(), catalog: cat2, schedules: gappy, published: { 1271: new Set(['CS135']) }, curTerm: '1269' });
  assert.deepEqual(d2.ran.c, { AMATH343: bits('1239', '1259'), ODDF: bits('1239', '1259'), EVENF: bits('1229', '1249', '1269'), NEWF: bits('1259', '1269') });
});

test('pathways: laying a route out in terms (deadlines, seasons, room)', () => {
  const one = (...c) => ({ r: 'n', n: 1, c });
  const row = (title, pre = 0, seasons = [4, 4, 4], co = 0) => [title, 0.5, pre, co, 0, seasons];
  const C = {
    A: row('Calculus 1'),
    B: row('Calculus 2', [one('A')]),
    M: row('Methods', [one('B')]),
    W: row('Winter only, needs Methods', [one('M')], [0, 4, 0]),
    F1: row('Fall only 1', 0, [4, 0, 0]),
    F2: row('Fall only 2', 0, [4, 0, 0]),
    F3: row('Fall only 3', 0, [4, 0, 0]),
    L: row('Lecture', 0, [4, 4, 4], [one('LL')]),
    LL: row('Lab', 0, [4, 4, 4], [one('L')]),
    NEW: row('New', 0, [0, 1, 0]),
  };
  // Winter 2027 to Winter 2028, three seats a term.
  const rows = ['1271', '1275', '1279', '1281'].map((term) => ({ kind: 'study', term, codes: [] }));
  const at = (s) => Object.fromEntries(s.placed.map((p) => [p.code, rows[p.row].term]));
  // M has to be in Fall 2027 for W to make Winter 2028, so it beats the Fall-only courses to a seat there (and
  // the least of them waits for a later Fall, which isn't in these terms).
  const s = PE.schedule(rows, ['A', 'B', 'M', 'W', 'F1', 'F2', 'F3'], { courses: C, per: 3, max: 3, weight: new Map([['W', 0.9], ['F1', 0.8], ['F2', 0.7], ['F3', 0.1]]) });
  assert.deepEqual(at(s), { A: '1271', B: '1275', M: '1279', W: '1281', F1: '1279', F2: '1279' });
  assert.deepEqual(s.left, ['F3']);
  assert.ok(s.placed.find((p) => p.code === 'F1').last, 'the only Fall in these terms');
  // A lab goes with its lecture; room counts what's there.
  const s2 = PE.schedule([{ kind: 'study', term: '1271', codes: ['X1', 'X2', 'X3', 'X4'] }, { kind: 'study', term: '1275', codes: [] }], ['L', 'LL'], { courses: C, per: 5, max: 5 });
  assert.deepEqual(at(s2), { L: '1275', LL: '1275' }, 'one seat in Winter: not enough for the pair');
  // A course that can't fit these terms is late, and doesn't take a seat from one that can.
  const short = rows.slice(0, 2);
  const s3 = PE.schedule(short, ['A', 'B', 'M', 'W'], { courses: C, per: 3, max: 3 });
  assert.deepEqual(s3.late.sort(), ['M', 'W']);
  // A new course goes in only where it might run, and says so.
  const ran = { from: '1229', n: 14, c: { NEW: 1 << 13 } };
  const s4 = PE.schedule([{ kind: 'study', term: '1281', codes: [] }], ['NEW'], { courses: C, ran });
  assert.deepEqual(s4.placed, [{ code: 'NEW', row: 0, last: false, maybe: true }]);
  // Terms before `from`, work terms and off terms take nothing.
  const s5 = PE.schedule([{ kind: 'study', term: '1269', codes: [] }, { kind: 'coop', term: '1271', codes: [] }, { kind: 'study', term: '1275', codes: [] }], ['A'], { courses: C, from: 1 });
  assert.deepEqual(s5.placed.map((p) => p.row), [2]);
});

test('pathways: a route that fits the terms, and the field a goal names', () => {
  const one = (...c) => ({ r: 'n', n: 1, c });
  const row = (title, pre = 0, seasons = [4, 4, 4]) => [title, 0.5, pre, 0, 0, seasons];
  const C = {
    A101: row('Physics 1'),
    A201: row('Physics 2', [one('A101')]),
    A301: row('Stars', [one('A201')]),
    A401: row('Cosmology', [one('A301')]),
    B301: row('Galaxies'),
    B302: row('Telescopes'),
  };
  const plans = [{ code: 'H-History', faculty: 'Faculty of Arts', name: 'History (Bachelor of Arts - Honours)', type: 'Major' }];
  const fit = new Map([['A301', 0.8], ['A401', 0.95], ['B301', 0.5], ['B302', 0.4]]);
  const rows = (n) => ['1271', '1275', '1279', '1281', '1285'].slice(0, n).map((term) => ({ kind: 'study', term, codes: [] }));
  // Four terms: the whole chain. Two: Cosmology can't make it, so it waits, and its chain isn't filler.
  const all = PE.deepPlan({ courses: C, plans, fit, rows: rows(4), per: 2, max: 2 });
  assert.ok(all.order.includes('A401') && all.later.length === 0);
  const two = PE.deepPlan({ courses: C, plans, fit, rows: rows(2), per: 2, max: 2 });
  assert.deepEqual(two.later, ['A401', 'A301']);
  assert.ok(!two.order.includes('A101') && !two.order.includes('A201'), `no stepping stones to nothing (${two.order})`);
  assert.deepEqual(two.summits.map((x) => x.code).sort(), ['B301', 'B302']);
  for (const p of two.placed) assert.ok(two.order.includes(p.code));
  // Averages: the build names them, and so does the engine.
  assert.deepEqual(PE.gatesOf([{ t: 'Earned a minimum cumulative overall average of 60' }]), [{ av: 60, of: 'cumulative', text: 'Earned a minimum cumulative overall average of 60' }]);
  assert.equal(PE.gatesOf([{ t: 'Earned a minimum Psychology major average of 75.0%' }])[0].of, 'psychology');
  assert.deepEqual([PW.hints('Earned a minimum major average of 73%').av, PW.hints('Earned a minimum major average of 73%').of], [73, 'major']);
  assert.equal(PW.hints('Earned a minimum grade of 60% in CS136').av, undefined);
  // The field a goal names.
  const P = (c, n, t) => ({ c, n, t, req: [] });
  const programs = [P('Astrophysics Minor', 'Astrophysics Minor', 'Minor'), P('H-Physics & Astronomy', 'Physics and Astronomy (Bachelor of Science - Honours)', 'Major'), P('H-Chemistry', 'Chemistry (Bachelor of Science - Honours)', 'Major'), P('Chemistry Minor', 'Chemistry Minor', 'Minor'), P('H-Pure Mathematics', 'Pure Mathematics (Bachelor of Mathematics - Honours)', 'Major'), P('CS-Artificial Intelligence Specialization', 'Artificial Intelligence Specialization (Computer Science)', 'Specialization')];
  const top = (t) => PE.fieldPlans(t, programs).map((x) => x.p.c);
  assert.deepEqual(top('astrophysics'), ['Astrophysics Minor']);
  assert.deepEqual(top('Organic Chemistry'), ['Chemistry Minor', 'H-Chemistry']);
  assert.deepEqual(top('pure math'), ['H-Pure Mathematics']);
  assert.deepEqual(top('machine learning'), ['CS-Artificial Intelligence Specialization']);
  assert.equal(top('physics & astronomy')[0], 'H-Physics & Astronomy', 'the field named whole first');
  assert.deepEqual(top('xy'), []);
  assert.equal(PE.fieldName(programs[1]), 'Physics and Astronomy');
  const minor = { req: [{ h: 'Required', r: [{ r: 'all', c: ['A101', 'A201'] }, { r: 'n', n: 1, c: ['A301', 'OLD999'] }], l: [{ h: 'More', r: [{ r: 'all', c: ['B301'] }], l: [] }] }] };
  assert.deepEqual([...PE.fieldAnchors([minor], C)].sort(), ['A201', 'A301', 'B301'], 'second year up, in the calendar');
});

test('pathways: a pause that moves the program up, seats filled only where asked, and routes kept with the plan', () => {
  const one = (...c) => ({ r: 'n', n: 1, c });
  const row = (title, pre = 0, seasons = [4, 4, 4], anti = 0) => [title, 0.5, pre, 0, anti, seasons];
  const plans = [{ code: 'H-History', faculty: 'Faculty of Arts', name: 'History (Bachelor of Arts - Honours)', type: 'Major' }];
  // Two terms put in (rows 1 and 2) with the route in them; the program's courses after them move up where they can.
  const C = { X101: row('Intro'), P201: row('Two', [one('X101')]), P202: row('Fall only', 0, [4, 0, 0]), P301: row('Three', [one('P201')]), P302: row('Four', [one('P301')]), R301: row('Route 1'), R302: row('Route 2') };
  const rows = [
    { kind: 'study', term: '1269', codes: ['X101'] },
    { kind: 'study', term: '1271', codes: ['R301'] },
    { kind: 'study', term: '1275', codes: ['R302'] },
    { kind: 'study', term: '1279', codes: ['P201', 'P202', 'P301'] },
    { kind: 'study', term: '1281', codes: ['P302'] },
  ];
  const pull = (courses, more = {}) => PE.pullForward(rows, { into: [1, 2], room: new Map([[1, 2], [2, 1]]), courses, plans, ...more });
  // P201 has what it needs; P202 runs only in Fall; P301 waits for P201, so it goes a term later; P302 then has no seat.
  assert.deepEqual(pull(C), [{ code: 'P201', from: 3, to: 1 }, { code: 'P301', from: 3, to: 2 }]);
  assert.deepEqual(pull(C, { skip: new Set(['P201']) }), [], 'a course kept where it is holds back what builds on it');
  assert.deepEqual(pull({ ...C, P201: row('Two', [one('X101')], [4, 4, 4], ['R301']) }), [], 'not beside or after an antirequisite');
  // The fill-in pass: off, everywhere, or only before a row (terms added only for room stay as light as they can).
  const D = { A101: row('Physics 1'), A201: row('Physics 2', [one('A101')]), A301: row('Stars', [one('A201')]), A401: row('Cosmology', [one('A301')]), B301: row('Galaxies'), B302: row('Telescopes') };
  const fit = new Map([['A301', 0.8], ['A401', 0.95], ['B301', 0.5], ['B302', 0.4]]);
  const terms = ['1271', '1275', '1279', '1281'].map((term) => ({ kind: 'study', term, codes: [] }));
  const plan = (o) => PE.deepPlan({ courses: D, plans, fit, rows: terms, per: 2, max: 2, most: 1, ...o });
  const tops = (o) => plan(o).summits.map((x) => x.code).sort();
  assert.deepEqual(tops({ pack: false }), ['A301', 'A401']);
  assert.deepEqual(tops({}), ['A301', 'A401', 'B301', 'B302']);
  const early = plan({ packTo: 1 });
  assert.deepEqual(early.summits.map((x) => x.code).sort(), ['A301', 'A401', 'B301']);
  assert.equal(early.placed.find((p) => p.code === 'B301').row, 0);
  // Routes saved with the plan (and in a shared link): plain words, real codes, the newest four.
  const clean = (deep) => PE.cleanState({ v: 1, rows: [], deep }, { slots: 7, types: [] }).deep;
  assert.deepEqual(clean([{ q: 'astro<b>', d: ['PHYS375', 'x"y', 'PHYS375'], c: ['PHYS375', 'MATH137', 5, 'x', 'PHYS375'] }, { q: '', c: ['MATH137'] }, { q: 'none', c: [] }, 5, null]), [{ q: 'astrob', d: ['PHYS375'], c: ['PHYS375', 'MATH137'] }]);
  assert.deepEqual(clean(['a', 'b', 'c', 'd', 'e'].map((q) => ({ q, c: ['MATH137'] }))).map((x) => x.q), ['b', 'c', 'd', 'e']);
  assert.equal(clean('x'), undefined);
});

test('pathways: a choice the calendar writes one course a line is one choice', () => {
  // STAT 331: "1 of: STAT 241; STAT 231 (60%); SYDE 212 (70%)", beside MATH 235 or 245.
  const tree = [{ g: 'all', i: [{ r: 'n', n: 1, c: ['MATH235', 'MATH245'] }, { g: 'n', n: 1, i: [{ r: 'all', c: ['STAT241'] }, { r: 'all', c: ['STAT231'], mg: 60 }, { r: 'all', c: ['SYDE212'], mg: 70 }] }] }];
  const w = PE.why(tree, new Set(), {});
  assert.deepEqual(w.groups, [['MATH235', 'MATH245'], ['STAT241', 'STAT231', 'SYDE212']], 'not "STAT 241; STAT 231; SYDE 212"');
  // A grade too low on one of them: still one choice, and the grade is reported.
  const g = PE.why(tree, new Set(['MATH235', 'STAT231']), { grades: new Map([['STAT231', 55]]) });
  assert.deepEqual(g.groups, [['STAT241', 'STAT231', 'SYDE212']]);
  assert.deepEqual(g.low, [{ code: 'STAT231', need: 60, got: 55 }]);
  // A choice between whole sets stays as it was: each set its own line.
  const sets = [{ g: 'n', n: 1, i: [{ r: 'all', c: ['A1', 'A2'] }, { r: 'all', c: ['B1'] }] }];
  assert.deepEqual(PE.why(sets, new Set(), {}).groups, [['A1'], ['A2'], ['B1']]);
  // The auto-fill takes one course for it, not all three.
  const C = { STAT331: ['Regression', 0.5, tree, 0, 0, [4, 4, 4]], MATH235: ['Linear Algebra 2', 0.5, 0, 0, 0, [4, 4, 4]], MATH245: ['Linear Algebra 2 (Advanced Level)', 0.5, 0, 0, 0, [4, 0, 0]], STAT241: ['Statistics (Advanced Level)', 0.5, 0, 0, 0, [0, 4, 0]], STAT231: ['Statistics', 0.5, 0, 0, 0, [4, 4, 4]], SYDE212: ['Probability and Statistics', 0.5, 0, 0, 0, [4, 4, 4]] };
  const plan = { s: 'x', n: 'X', t: 'Minor', f: 'Faculty of Mathematics', req: [{ h: 'Required', r: [{ r: 'all', c: ['STAT331'] }], l: [] }] };
  const add = PE.optimize([plan], new Map(), { courses: C }).map((x) => x.code);
  assert.equal(add.filter((c) => ['STAT241', 'STAT231', 'SYDE212'].includes(c)).length, 1, `one of the three (${add})`);
});

test('pathways: going deep in a field (destinations, what they take first, walls and keys)', () => {
  const P = (code, faculty, name, type = 'Major') => ({ code, faculty, name, type });
  const arts = [P('H-History', 'Faculty of Arts', 'History (Bachelor of Arts - Honours)')];
  const sci = [P('H-Physics', 'Faculty of Science', 'Physics (Bachelor of Science - Honours)')];
  const one = (...c) => ({ r: 'n', n: 1, c });
  const all = (...c) => ({ r: 'all', c });
  const en = (t) => ({ t: `Enrolled in ${t}`, en: t });
  const row = (title, pre = 0, anti = 0, more = []) => [title, 0.5, pre, 0, anti, [4, 4, 0], ...more];
  const C = {
    A100: row('Stars for Everyone'),
    A101: row('Physics 1'),
    A201: row('Physics 2', [all('A101')]),
    A301: row('Stellar Structure', [all('A201')]),
    A401: row('Cosmology', [{ g: 'all', i: [all('A301'), one('B200', 'B210')] }]),
    B200: row('Mathematical Methods', [{ g: 'all', i: [en('an Honours Science program')] }]),
    B210: row('Mathematical Methods (Non-Specialist Level)'),
    F150: row('Astronomy in Film'),
    F350: row('Topics in Something Else'),
    G300: row('Galaxies', [{ g: 'all', i: [en('an Honours Science program')] }]),
    G250: row('Observing', [{ g: 'all', i: [en('an Honours Science program')] }]),
    H300: row('Instruments', [all('G250')]),
    K300: row('Planets', 0, ['T100']),
    T100: row('Earth Science'),
    M300: row('Radiation', [{ g: 'n', n: 1, i: [{ r: 'all', c: ['P201'], mg: 70 }, { r: 'all', c: ['P202'], mg: 60 }] }]),
    P201: row('Waves A'),
    P202: row('Waves B'),
    X301: row('Relativity A', 0, ['X302']),
    X302: row('Relativity B', 0, ['X301']),
    L300: ['Lab Methods', 0.5, 0, [{ r: 'all', c: ['L300L'], cc: 1 }], 0, [4, 4, 0]],
    L300L: ['Lab Methods Laboratory', 0.25, 0, [{ r: 'all', c: ['L300'], cc: 1 }], 0, [4, 4, 0]],
    R499: row('Research Project', [all('A101')]),
    Q300: row('Old Course', 0, 0, [[], 1]),
    N300: ['Never Runs', 0.5, 0, 0, 0, [0, 0, 0]],
    HS300: row('Spectra', [{ t: 'Must have completed: 4U Physics' }]),
  };
  const fit = new Map([['A301', 0.9], ['A401', 0.95], ['F150', 0.99], ['F350', 0.2], ['G300', 0.9], ['H300', 0.8], ['K300', 0.7], ['M300', 0.6], ['X301', 0.5], ['X302', 0.45], ['L300', 0.5], ['R499', 0.9], ['Q300', 0.9], ['N300', 0.9], ['A100', 0.9], ['HS300', 0.4]]);
  const have = new Map([['T100', { units: 0.5, row: 0 }]]);
  const r = PE.route({ courses: C, plans: arts, have, fit });
  const tops = r.summits.map((s) => s.code);
  // The deepest that fits first; what it needs comes with it, the side door for the gated one (B210 for B200).
  assert.equal(tops[0], 'A401');
  assert.deepEqual(r.summits[0].adds, ['A101', 'A201', 'A301', 'B210', 'A401']);
  assert.ok(tops.includes('A301'), 'a destination that came in under another is one too');
  assert.deepEqual([...r.spine.find((x) => x.code === 'A201').for].sort(), ['A301', 'A401']);
  // No filler: a first-year elective that fits the words, a poor fit, a project, a retired or dormant course.
  for (const c of ['F150', 'A100', 'F350', 'R499', 'Q300', 'N300']) assert.ok(!r.order.includes(c), `${c} isn’t in it`);
  // Everything in it is a destination or needed by one, and prerequisites come first.
  for (const x of r.spine) assert.ok(x.for.length, `${x.code} is needed by something`);
  assert.ok(r.order.indexOf('A101') < r.order.indexOf('A201') && r.order.indexOf('A301') < r.order.indexOf('A401'));
  // The lower grade asked is the one counted on.
  assert.ok(r.order.includes('P202') && !r.order.includes('P201'));
  assert.deepEqual(r.assume, [{ code: 'P202', mg: 60, for: 'M300' }]);
  // One of a pair that rule each other out; a lab with its lecture.
  assert.ok(r.order.includes('X301') && !r.order.includes('X302'));
  assert.ok(r.order.indexOf('L300L') === r.order.indexOf('L300') + 1);
  // A rule the grid can't confirm is taken as met, and said.
  assert.deepEqual(r.check, [{ code: 'HS300', text: 'Must have completed: 4U Physics' }]);
  // Walls, with what stops each: another program's course, the same one further down, a course already taken.
  const wall = (code) => r.walls.find((w) => w.code === code);
  assert.deepEqual([wall('G300').kind, wall('G300').text, wall('G300').blocks], ['other', 'an Honours Science program', ['G300']]);
  assert.deepEqual(wall('G250').blocks, ['H300']);
  assert.deepEqual([wall('K300').kind, wall('K300').text], ['anti', 'T100']);
  assert.deepEqual([wall('X302').kind, wall('X302').text], ['anti', 'X301']);
  // Keys: what one override would open, the most worth first.
  assert.deepEqual(r.keys, [{ code: 'G300', opens: ['G300'] }, { code: 'G250', opens: ['H300'] }]);
  assert.ok(PE.route({ courses: C, plans: arts, have, fit, open: new Set(['G250']) }).order.includes('H300'), 'tried as an override');
  // A Physics student takes the regular one, and nothing is closed.
  const p = PE.route({ courses: C, plans: sci, have: new Map(), fit, faculty: { B: 'sci' } });
  assert.ok(p.order.includes('B200') && !p.order.includes('B210') && p.order.includes('G300') && p.order.includes('H300'));
  assert.deepEqual(p.walls.map((w) => w.code), ['X302']);
  // A budget: the most worth for each course it costs.
  const small = PE.route({ courses: C, plans: arts, have, fit, budget: 3 });
  assert.ok(small.order.length <= 3 && small.summits.length >= 2 && !small.order.includes('A401'), `cheap destinations within 3 (${small.order})`);
  // The field's own plan names its destinations, whatever the words score; and a taken-out course stays out.
  const named = PE.route({ courses: C, plans: arts, have, fit: new Map(), anchors: new Set(['A201', 'A301']) });
  assert.deepEqual(named.order, ['A101', 'A201', 'A301']);
  assert.ok(!PE.route({ courses: C, plans: arts, have, fit, exclude: new Set(['A401']) }).order.includes('A401'));
  // The same question, the same answer.
  assert.deepEqual(PE.route({ courses: C, plans: arts, have, fit }), r);
});

test('pathways: changing which terms are work terms (an 8-month work term, a switch, terms already done)', () => {
  const kinds = (rows) => rows.map((r) => r.k).join('');
  const at = (rows) => rows.map((r) => r.c.join('+') || '-').join(' ');
  // Sequence-like: F25 W26 [S26 work] F26 [W27 work] S27 [F27 work] W28 [S28 work] F28 [W29 work] S29 F29.
  const seq = 'sscscscscscss'.split('');
  const plan = ['A', 'B', 'PD1', 'C', '', 'D', '', 'E', '', 'F', '', 'G', 'H'];
  const rows = seq.map((k, i) => ({ k, c: plan[i] ? [plan[i]] : [] }));
  rows[7].g = { 0: 88 };
  // An 8-month work term: Winter 2028 too. The study terms after it move back one, each with its courses (and
  // grade), and one is added at the end so the degree still has its eight.
  const ks = seq.slice();
  ks[7] = 'c';
  const a = PE.relayout(rows, ks, { same: true, start: '1259' });
  assert.equal(kinds(a.rows), 'sscscscccscsss');
  assert.equal(at(a.rows), 'A B PD1 C - D - - - E - F G H');
  assert.deepEqual(a.rows[9].g, { 0: 88 }, 'the grade goes with its course');
  assert.deepEqual(a.moved, [{ from: 7, to: 9 }, { from: 9, to: 11 }, { from: 11, to: 12 }, { from: 12, to: 13 }]);
  // Then Spring 2028 a study term instead: E comes back to it, and the term added at the end goes.
  const ks2 = a.rows.map((r) => r.k);
  ks2[8] = 's';
  const b = PE.relayout(a.rows, ks2, { same: true, start: '1259', keep: 8 });
  assert.equal(kinds(b.rows), 'sscscsccsscss');
  assert.equal(at(b.rows), 'A B PD1 C - D - - E F - G H');
  // Terms already done keep their own courses: Spring 2026 made a work term sets its courses aside (nothing after
  // it moves), and gets them back as a study term.
  const past = [{ k: 's', c: ['A'] }, { k: 's', c: ['B'] }, { k: 's', c: ['X1', 'X2'], g: { 1: 75 } }, { k: 's', c: ['C'] }];
  const c = PE.relayout(past, ['s', 's', 'c', 's'], { fixed: 3, same: true });
  assert.equal(at(c.rows), 'A B - C');
  assert.deepEqual(c.rows[2].stash, { s: { c: ['X1', 'X2'], g: { 1: 75 } } });
  assert.deepEqual(c.aside, [2]);
  const d = PE.relayout(c.rows, ['s', 's', 's', 's'], { fixed: 3, same: true });
  assert.deepEqual(d.rows[2], { k: 's', c: ['X1', 'X2'], g: { 1: 75 } });
  // Work terms keep theirs in order; with fewer of them, the rest go back to be placed.
  const w = [{ k: 's', c: ['A'] }, { k: 'c', c: ['PD1'] }, { k: 's', c: ['B'] }, { k: 'c', c: ['PD2'] }, { k: 's', c: ['C'] }];
  const e = PE.relayout(w, ['s', 'c', 'c', 's', 's', 's'], {});
  assert.equal(at(e.rows), 'A PD1 PD2 B C -');
  const f = PE.relayout(w, ['s', 'c', 's', 's', 's'], {});
  assert.equal(at(f.rows), 'A PD1 B C -');
  assert.deepEqual(f.left, [{ code: 'PD2' }]);
  // A regular degree (no Spring study term): a Fall made off adds a study term at the end, past the Spring.
  const reg = [{ k: 's', c: ['A'] }, { k: 's', c: ['B'] }, { k: 'o', c: [] }, { k: 's', c: ['C'] }, { k: 's', c: ['D'] }];
  const g = PE.relayout(reg, ['o', 's', 'o', 's', 's'], { same: true, start: '1269' });
  assert.equal(kinds(g.rows), 'osossos');
  assert.equal(at(g.rows), '- A - B C - D');
  // Courses an older grid set aside on a term still to come go back to be placed.
  const h = PE.relayout([{ k: 's', c: ['A'] }, { k: 'c', c: [], stash: { s: { c: ['Z'] } } }], ['s', 'c'], {});
  assert.deepEqual(h.left, [{ code: 'Z' }]);
  assert.equal(h.rows[1].stash, undefined);
});

test('pathways: overloads faculty by faculty (none in 1A; in 1B only on an average, in Mathematics and Science)', () => {
  // No faculty gives a first-term student one.
  for (const f of ['Arts', 'Engineering', 'Environment', 'Health', 'Mathematics', 'Science', '']) assert.equal(PE.overloadRule(f, '1A').can, false, f);
  // 1B: Mathematics and Science on 80% from 1A; Arts not before 10 completed courses; the rest only by asking.
  assert.deepEqual(['Arts', 'Engineering', 'Environment', 'Health', 'Mathematics', 'Science'].map((f) => PE.overloadRule(f, '1B').can), [false, 'ask', 'ask', 'ask', 'avg', 'avg']);
  assert.equal(PE.overloadRule('Mathematics', '1B').avg, 80);
  assert.deepEqual(['Arts', 'Engineering', 'Mathematics', 'Science'].map((f) => PE.overloadRule(f, '3A').avg), [75, 75, 80, 80]);
  assert.equal(PE.overloadRule('Environment', '3A').can, 'ask');
  assert.match(PE.overloadRule('Arts', '2A').text, /75% on at least 10 completed courses/);
  // The faculty a joint program's students go by.
  const fac = (f, n) => PE.homeFaculty({ f, n });
  assert.equal(fac('Faculty of Science', 'Psychology (Bachelor of Science - Honours)'), 'Science');
  assert.equal(fac('Faculties of Engineering and Mathematics', 'Software Engineering (Bachelor of Software Engineering - Honours)'), 'Engineering');
  assert.equal(fac('Faculties of Arts and Mathematics', 'Computing and Financial Management (Bachelor of Computing and Financial Management - Honours)'), 'Mathematics');
  assert.equal(fac('Faculties of Arts and Mathematics', 'Mathematical Economics (Bachelor of Mathematics - Honours)'), 'Mathematics');
  assert.equal(fac('Faculties of Arts and Mathematics', 'Mathematical Economics (Bachelor of Arts - Honours)'), 'Arts');
  assert.equal(fac('Faculties of Arts and Environment', 'Sustainability and Financial Management (Bachelor of Sustainability and Financial Management - Honours)'), 'Arts');
  assert.equal(fac('Faculty of Arts with Renison University College', 'Social Development Studies (Bachelor of Arts - Honours)'), 'Arts');
  assert.equal(PE.homeFaculty(null), '');
  // A term's load: labs ride along with their lectures, PD courses aren't in it, a placeholder is a course.
  const C = { A: ['', 0.5], B: ['', 0.5], C: ['', 0.5], D: ['', 0.5], E: ['', 0.5], F: ['', 0.5], L1: ['', 0.25], L2: ['', 0.25], L3: ['', 0.25], PD1: ['', 0.5] };
  assert.deepEqual(PE.termLoad(['A', 'B', 'L1', 'PD1', 'ELECTIVE', '', 'MATH1XX'], C), { n: 5, lec: 4, units: 2.25 });
  const over = (codes, o) => PE.overload(PE.termLoad(codes, C), o);
  const five = ['A', 'B', 'C', 'D', 'E'];
  assert.equal(over([...five, 'L1', 'L2'], { faculty: 'Science' }), 0, 'five lectures and two labs: 3.0 units, a usual Science term');
  assert.equal(over([...five, 'L1', 'L2', 'L3'], { faculty: 'Science' }), 0, '3.25 units is the cap, not over it');
  assert.equal(over([...five, 'F'], { faculty: 'Science' }), 1, 'a sixth lecture course');
  assert.equal(over([...five, 'L1'], { faculty: 'Mathematics' }), 0, '2.75 units');
  assert.equal(over([...five, 'L1', 'L2'], { faculty: 'Mathematics' }), 1, '3.0 units is past the 2.75 Mathematics gives without asking');
  assert.equal(over([...five, 'L1', 'L2'], { faculty: 'Arts' }), 0, 'Arts counts courses: labs ride along');
  assert.equal(over([...five, 'F', 'ELECTIVE'], { faculty: 'Arts' }), 2);
  // A term-by-term program's own number (Engineering's six or seven) counts every course.
  assert.equal(over([...five, 'L1', 'L2'], { normal: 7, fixed: true }), 0);
  assert.equal(over([...five, 'F', 'L1', 'L2'], { normal: 7, fixed: true }), 1);
});

test('pathways: after a pause the program closes up behind it (no empty terms in the middle)', () => {
  const one = (...c) => ({ r: 'n', n: 1, c });
  const row = (title, pre = 0, co = 0, seasons = [4, 4, 4]) => [title, 0.5, pre, co, 0, seasons];
  const plans = [{ code: 'H-History', faculty: 'Faculty of Arts', name: 'History (Bachelor of Arts - Honours)', type: 'Major' }];
  const study = (term, codes) => ({ kind: 'study', term, codes });
  const at = (cells) => cells.map((c) => c.join('+') || '-').join(' ');
  // Two terms put in (rows 0, 1), each with a route course and two seats; then four program terms of three.
  // B2 needs A2, C1 needs B1: a chain can't fold into one term.
  const C = {
    R1: row('Route 1'), R2: row('Route 2'),
    A1: row('A1'), A2: row('A2'), A3: row('A3'),
    B1: row('B1'), B2: row('B2', [one('A2')]), B3: row('B3'),
    C1: row('C1', [one('B1')]), C2: row('C2'), C3: row('C3'),
    D1: row('D1'), D2: row('D2'), D3: row('D3'),
  };
  const rows = [study('1269', ['R1']), study('1271', ['R2']), study('1275', ['A1', 'A2', 'A3']), study('1279', ['B1', 'B2', 'B3']), study('1281', ['C1', 'C2', 'C3']), study('1285', ['D1', 'D2', 'D3'])];
  const p = PE.pause(rows, { into: [0, 1], room: new Map([[0, 2], [1, 2]]), courses: C, plans });
  // A1, A2 go into the first; A3 and B1 into the second (B2 waits: A2 isn't a term back yet). Then each program
  // term fills to its three from the ones after: the first takes B2, B3 and C1 (A2 and B1 are behind them by
  // then), and so on, until the last term is empty and comes off.
  assert.equal(at(p.cells), 'R1+A1+A2 R2+A3+B1 B2+B3+C1 C2+C3+D1 D2+D3 -');
  assert.equal(p.keep, 5, 'the term it emptied at the end comes off');
  assert.equal(p.moves.length, 12);
  assert.deepEqual(p.moves.slice(0, 4), [{ code: 'A1', from: 2, to: 0 }, { code: 'A2', from: 2, to: 0 }, { code: 'A3', from: 2, to: 1 }, { code: 'B1', from: 3, to: 1 }]);
  // pullForward alone stops at the terms put in (what the table shows as moved up).
  assert.equal(PE.pullForward(rows, { into: [0, 1], room: new Map([[0, 2], [1, 2]]), courses: C, plans }).length, 4);
  // A term that was light stays light, and one that was empty before stays (it's yours, not something this emptied).
  const light = [study('1269', ['R1']), study('1271', ['A1', 'A2']), study('1275', ['B3']), study('1279', ['C2', 'C3']), study('1281', [])];
  const q = PE.pause(light, { into: [0], room: new Map([[0, 2]]), courses: C, plans });
  assert.equal(at(q.cells), 'R1+A1+A2 B3+C2 C3 - -');
  assert.equal(q.keep, 5, 'the last term was empty before: nothing comes off past it');
  // With spare (the plan was whole without them), the terms that were empty at the end come off too.
  assert.equal(PE.pause(light, { into: [0], room: new Map([[0, 2]]), courses: C, plans, spare: true }).keep, 3);
  // Co-op: work terms stay, and a study term with a work term after it can't come off (nor the one the last
  // work term leads into), so those share what's left: the last isn't left standing empty.
  const coop = [study('1269', ['R1']), study('1271', ['A1', 'A2']), { kind: 'coop', term: '1275', codes: ['PD1'] }, study('1279', ['B1', 'B3']), { kind: 'coop', term: '1281', codes: [] }, study('1285', ['C2', 'C3'])];
  const w = PE.pause(coop, { into: [0], room: new Map([[0, 2]]), courses: { ...C, PD1: row('PD 1') }, plans });
  assert.equal(at(w.cells), 'R1+A1+A2 B1+B3 PD1 C2 - C3');
  assert.equal(w.keep, 6);
  const coop3 = [study('1269', ['R1']), study('1271', ['A1', 'A2', 'A3']), { kind: 'coop', term: '1275', codes: [] }, study('1279', ['B1', 'B2', 'B3']), { kind: 'coop', term: '1281', codes: [] }, study('1285', ['C1', 'C2', 'C3'])];
  const w3 = PE.pause(coop3, { into: [0], room: new Map([[0, 3]]), courses: C, plans });
  assert.equal(at(w3.cells), 'R1+A1+A2+A3 B1+B2 - B3+C1 - C2+C3', 'two a term over the three that stay, not three, three and none');
  // The terms put in share too: with four seats and four courses left for two terms that stay, they take two.
  const roomy = [study('1269', ['R1']), study('1271', ['A1', 'A2']), { kind: 'coop', term: '1275', codes: [] }, study('1279', ['B1', 'B3'])];
  assert.equal(at(PE.pause(roomy, { into: [0], room: new Map([[0, 4]]), courses: C, plans }).cells), 'R1+A1+A2 B1 - B3');
  // A term that stays and would end up empty keeps the last of its own courses: here the open elective would
  // move up out of the Fall term, and the Spring-only courses after it can't move in to take its place.
  const S = { ...C, S1: row('Spring only 1', 0, 0, [0, 0, 4]), S2: row('Spring only 2', 0, 0, [0, 0, 4]) };
  const locked = [study('1269', ['R1']), study('1271', ['A1', 'A3']), { kind: 'coop', term: '1275', codes: [] }, study('1279', ['ELECTIVE']), { kind: 'coop', term: '1281', codes: [] }, study('1285', ['S1', 'S2'])];
  const lk = PE.pause(locked, { into: [0], room: new Map([[0, 2]]), courses: S, plans });
  assert.equal(at(lk.cells), 'R1+A1 A3 - ELECTIVE - S1+S2');
  // Nothing was taken from them: they stay as they are, an empty last term included.
  const still = [study('1269', ['R1', 'R2']), study('1271', ['A1', 'A2']), { kind: 'coop', term: '1275', codes: [] }, study('1279', ['B1']), { kind: 'coop', term: '1281', codes: [] }, study('1285', [])];
  const w0 = PE.pause(still, { into: [0], room: new Map([[0, 0]]), courses: C, plans, spare: true });
  assert.equal(at(w0.cells), 'R1+R2 A1+A2 - B1 - -');
  assert.equal(w0.keep, 6, 'a term a work term leads into never comes off');
  // The route's courses stand in for open electives: those come out from the end of the plan back, the program
  // closes up, and the plan ends a term sooner.
  const E3 = ['ELECTIVE', 'ELECTIVE'];
  const el = [study('1269', ['R1', 'R2']), study('1271', ['A1', 'A2', 'ELECTIVE']), study('1275', ['B1', ...E3]), study('1279', ['C2', ...E3])];
  const d = PE.pause(el, { into: [0], room: new Map([[0, 1]]), drop: E3, courses: C, plans });
  assert.deepEqual(d.dropped, [{ code: 'ELECTIVE', row: 3 }, { code: 'ELECTIVE', row: 3 }]);
  assert.equal(at(d.cells), 'R1+R2+A1 A2+ELECTIVE+B1 ELECTIVE+ELECTIVE+C2 -');
  assert.equal(d.keep, 3);
  assert.ok(!d.moves.some((x) => x.from === 3 && x.code === 'ELECTIVE' && x.to === 0), 'what was dropped doesn’t move');
  // More asked for than there are: only what's there comes out. A placeholder of the course's own kind can too.
  const few = PE.pause([study('1269', ['R1']), study('1271', ['A1', 'MUSIC2XX']), study('1275', ['ELECTIVE'])], { into: [0], room: new Map([[0, 0]]), drop: ['MUSIC2XX', 'ELECTIVE', 'ELECTIVE'], courses: C, plans });
  assert.deepEqual(few.dropped, [{ code: 'MUSIC2XX', row: 1 }, { code: 'ELECTIVE', row: 2 }]);
  assert.equal(at(few.cells), 'R1 A1 -');
  assert.equal(few.keep, 2);
  // Where the terms stay (work terms between them), what's dropped comes from the fullest, never the last course
  // of one: three electives asked for, and the term that holds nothing else keeps one.
  const stays = [study('1269', ['R1', 'R2', 'R3']), study('1271', ['A1', 'A2', 'ELECTIVE']), { kind: 'coop', term: '1275', codes: [] }, study('1279', ['ELECTIVE', 'ELECTIVE']), { kind: 'coop', term: '1281', codes: [] }, study('1285', ['C2', 'C3'])];
  const st = PE.pause(stays, { into: [0], room: new Map([[0, 0]]), drop: ['ELECTIVE', 'ELECTIVE', 'ELECTIVE'], courses: C, plans });
  assert.deepEqual(st.dropped, [{ code: 'ELECTIVE', row: 1 }, { code: 'ELECTIVE', row: 3 }]);
  assert.equal(at(st.cells), 'R1+R2+R3 A1+A2 - ELECTIVE+C2 - C3', 'and the five left are shared two, two and one');
  assert.equal(st.keep, 6);
  // A lecture and the lab it's taken with move together, or not at all.
  const L = { ...C, LEC: row('Lecture', 0, [one('LAB')]), LAB: row('Lab', 0, [one('LEC')]) };
  const pair = (seats) => at(PE.pause([study('1269', ['R1']), study('1271', ['LEC', 'LAB', 'A1'])], { into: [0], room: new Map([[0, seats]]), courses: L, plans }).cells);
  assert.equal(pair(2), 'R1+LEC+LAB A1');
  assert.equal(pair(1), 'R1+A1 LEC+LAB');
  // A credit held before 1A (had) is a prerequisite met: B2 can move into the first term.
  const h = PE.pause([study('1269', ['R1']), study('1271', ['B2'])], { into: [0], room: new Map([[0, 1]]), courses: C, plans, had: ['A2'] });
  assert.equal(at(h.cells), 'R1+B2 -');
  assert.equal(PE.pause([study('1269', ['R1']), study('1271', ['B2'])], { into: [0], room: new Map([[0, 1]]), courses: C, plans }).moves.length, 0);
});

test('pathways: streams a school recommends that aren’t plans (AFM’s Analytics Stream), by start year', async () => {
  const { STREAMS, streamsFor } = await import('../site/pathways/streams.js');
  const afm = [{ s: 'h-accounting-and-financial-management' }];
  // Class of 2030 (a Fall 2025 start): CS 115 or 135 as a 1A elective, ECON 101 and 102 a year later.
  const [now] = streamsFor(afm, 2025);
  assert.equal(now.id, 'afm-analytics');
  assert.equal(now.late, false);
  assert.deepEqual(now.terms.map((x) => `${x.at}:${x.one.join('/')}`), ['1A:CS115/CS135', '1B:AFM127', '2A:AFM272', '2A:ECON101', '2B:ECON102']);
  // Class of 2028: CS 115 or 135 counts as AFM 112.
  const [old] = streamsFor(afm, 2023);
  assert.equal(old.terms[0].sub, 'AFM112');
  // A start SAF hasn't posted for: the last version, marked so; before the stream: none; other programs: none.
  assert.equal(streamsFor(afm, 2026)[0].late, true);
  assert.deepEqual(streamsFor(afm, 2022), []);
  assert.deepEqual(streamsFor([{ s: 'h-economics' }], 2025), []);
  // Every course a stream names is a real code, and each line is a term.
  for (const st of STREAMS) for (const x of st.terms) assert.ok(/^[1-4][AB]$/.test(x.at) && x.one.every((c) => /^[A-Z]{2,8}\d{3}[A-Z]?$/.test(c)), JSON.stringify(x));
  // Kept with the plan: switched-on streams and "CS and STAT where there's a choice".
  const clean = (o) => PE.cleanState({ v: 1, rows: [], ...o }, { slots: 7, types: [] });
  assert.deepEqual(clean({ streams: ['afm-analytics', 'afm-analytics', '<x>', 5], lean: 1 }).streams, ['afm-analytics']);
  // (An older grid's "CS and STAT where there's a choice" switch is gone: it isn't kept.)
  assert.equal(clean({ lean: 1 }).lean, undefined);
  assert.equal(clean({ lean: 'yes', streams: 'x' }).streams, undefined);
});

test('pathways: a course under three subjects is one destination, and a wall at the edge of the goal isn’t one', () => {
  const arts = [{ code: 'H-History', faculty: 'Faculty of Arts', name: 'History (Bachelor of Arts - Honours)', type: 'Major' }];
  const row = (title, pre = 0, more = []) => [title, 0.5, pre, 0, 0, [4, 4, 4], ...more];
  const music = Array.from({ length: 12 }, (_, k) => `MUSIC3${10 + k}`);
  const C = {
    MUSIC363: row('The Church’s Song', 0, [['CMW363', 'RCS357']]),
    CMW363: row('The Church’s Song', 0, [['MUSIC363', 'RCS357']]),
    RCS357: row('The Church’s Song', 0, [['MUSIC363', 'CMW363']]),
    MTE300: row('Seminar', [{ g: 'all', i: [{ t: 'Enrolled in H-Mechatronics Engineering', en: 'H-Mechatronics Engineering' }] }]),
    ...Object.fromEntries(music.map((c, k) => [c, row(`Music ${k}`)])),
  };
  // The search scores the Church Music listing higher, but the field (its minor names MUSIC courses) says MUSIC.
  const fit = new Map([['MUSIC363', 0.7], ['CMW363', 0.85], ['RCS357', 0.65], ['MTE300', 0.63], ...music.map((c) => [c, 0.8])]);
  const r = PE.route({ courses: C, plans: arts, have: new Map(), fit, anchors: new Set(['MUSIC310']), most: 20 });
  const tops = r.summits.map((x) => x.code);
  assert.ok(tops.includes('MUSIC363') && !tops.includes('CMW363') && !tops.includes('RCS357'), tops.join(' '));
  assert.equal(tops.length, 13);
  // A mechatronics seminar the words happen to match is closed to a History student: not worth saying.
  assert.ok(!r.walls.some((w) => w.code === 'MTE300'));
  const few = PE.route({ courses: C, plans: arts, have: new Map(), fit: new Map([['MTE300', 0.9]]), most: 20 });
  assert.deepEqual(few.walls.map((w) => w.code), ['MTE300'], 'when it is what the goal is about, it is');
});

test('pathways: a level named without "or above" is that level and none higher', () => {
  const h = (t) => PW.hints(t);
  assert.deepEqual([h('Complete 1.0 unit of ENGL courses at the 100-level').min, h('Complete 1.0 unit of ENGL courses at the 100-level').max], [1, 1]);
  assert.deepEqual([h('Complete 0.5 unit of BIOL courses at the 100- or 200-level').min, h('Complete 0.5 unit of BIOL courses at the 100- or 200-level').max], [1, 2]);
  for (const t of ['Complete 2.0 additional units of ANTH courses at the 300-level or above', 'Complete 1.5 additional units of GEOG courses at the 300-level or higher', 'Complete 3.0 units of ANTH courses at the 300-level or above, 0.5 unit of which must be at the 400-level', 'Complete 2 additional ACTSC courses at the 400-level', 'Complete 1 additional course at the 300- or 400-level from: ACTSC, AMATH', 'Complete 1 additional CS course at the 100-, 200-, 300-, or 400-level']) assert.equal(h(t).max, undefined, t);
  // What fits, and what the checklist counts.
  const codes = ['ENGL101A', 'ENGL109', 'ENGL210E', 'ENGL309A', 'ENGL408A'];
  assert.deepEqual(PW.fittingCodes(h('Complete 1.0 unit of ENGL courses at the 100-level'), codes), ['ENGL101A', 'ENGL109']);
  assert.deepEqual(PW.fittingCodes(h('Complete 1.0 unit of ENGL courses at the 300-level or above'), codes), ['ENGL309A', 'ENGL408A']);
  const C = Object.fromEntries(codes.map((c) => [c, ['', 0.5, 0, 0, 0, [1, 1, 1]]]));
  const plan = { s: 'p', n: 'P', t: 'Major', req: [{ h: '', r: [h('Complete 1.0 unit of ENGL courses at the 100-level')], l: [] }] };
  const done = (have) => { const e = PE.evaluate(plan, new Map(have.map((c) => [c, { units: 0.5 }])), { courses: C }); return [e.have, e.need]; };
  assert.deepEqual(done(['ENGL309A', 'ENGL408A']), [0, 2], 'upper-year English isn’t 100-level English');
  assert.deepEqual(done(['ENGL101A', 'ENGL309A']), [1, 2]);
  assert.deepEqual(done(['ENGL101A', 'ENGL109']), [2, 2]);
  // The same in what's still open for the plan.
  const open = PE.pools(plan, new Map(), { courses: C }).flatMap((x) => x.codes);
  assert.deepEqual(open.sort(), ['ENGL101A', 'ENGL109']);
});

test('pathways: rules in words that used to be a tick box', () => {
  const h = (t) => PW.hints(t);
  // Pointers and headings ask for nothing themselves.
  for (const t of ['The following are the requirements to complete in Year One.', 'The following are the requirements to complete in Year Three. Year Three begins in the spring term immediately after Year Two.', 'Complete the List 1 requirement below', 'Complete the List 1 and List 2 requirements below']) assert.equal(h(t).info, 1, t);
  assert.equal(h('Complete 1.0 unit from the following list of courses').info, undefined);
  // The calendar's odd phrasings.
  assert.deepEqual(h('Complete 1 additional 0.5-unit BUS or COMM course at the 300- or 400-level'), { t: 'Complete 1 additional 0.5-unit BUS or COMM course at the 300- or 400-level', nc: 1, subj: ['BUS', 'COMM'], min: 3 });
  assert.deepEqual(h('Complete 0.5 additional BIOL courses at the 200-level'), { t: 'Complete 0.5 additional BIOL courses at the 200-level', u: 0.5, subj: ['BIOL'], min: 2, max: 2 });
  assert.deepEqual(h('Complete one additional BIOL 0.5 unit, any level'), { t: 'Complete one additional BIOL 0.5 unit, any level', u: 0.5, subj: ['BIOL'] });
  assert.deepEqual(h('Complete 1 course (at least 0.50 unit) of BIOL or KIN at the 200-level or above').subj, ['BIOL', 'KIN']);
  assert.equal(h('Complete 2 additional BIOL courses at the 200-level').nc, 2, 'a whole number of courses is still a count');
  // "Complete a total of 2 lecture courses (see Additional Constraints)" with its list right after: from that list.
  const group = PW.compact([{ type: 'group', lead: 'Complete all of the following', items: [{ type: 'text', text: 'Complete a total of 2 lecture courses (see Additional Constraints)' }, { type: 'rule', lead: 'Choose any of the following:', courses: [{ code: 'BIOL110' }, { code: 'CHEM123' }] }] }]);
  assert.equal(group[0].i[0].pl, 1);
  const alone = PW.compact([{ type: 'group', lead: 'Complete all of the following', items: [{ type: 'text', text: 'Complete 3 additional courses' }, { type: 'rule', lead: 'Complete all the following:', courses: [{ code: 'BIOL110' }] }] }]);
  assert.equal(alone[0].i[0].pl, undefined, 'only a list to choose from is a pool');
});

test('pathways: a rule that names what it leaves out isn’t a list of those courses', () => {
  const li = (inner) => `<ul><li><div data-test="ruleView-A-result"><div>${inner}</div></div></li></ul>`;
  // Honours Science: the two courses in brackets are the exceptions, not the choices.
  const sci = 'Complete 2 math courses from the following subject codes: ACTSC, AMATH, CO, CS, MATH, PMATH, STAT (excluding CS100 and MATH103)';
  const tree = kualiToTree(li(sci));
  assert.deepEqual(tree, [{ type: 'text', text: sci }]);
  assert.deepEqual(PW.compact(tree), [{ t: sci, nc: 2, no: ['CS100', 'MATH103'], subj: ['ACTSC', 'AMATH', 'CO', 'CS', 'MATH', 'PMATH', 'STAT'] }]);
  assert.deepEqual(PW.fittingCodes(PW.compact(tree)[0], ['CS100', 'CS115', 'MATH103', 'MATH127', 'BIOL130']), ['CS115', 'MATH127']);
  // An inactive course after a colon is still a list ("Must have completed the following: BUS127W").
  assert.deepEqual(kualiToTree(li('Must have completed the following: BUS127W')), [{ type: 'rule', lead: 'Must have completed the following:', courses: [{ code: 'BUS127W', title: '', units: null }] }]);
  assert.equal(kualiToTree(li('Complete at least 1 course from: PSYCH (excluding PSYCH101/PSYCH101R)'))[0].type, 'text');
  // The other shapes of the same thing.
  assert.deepEqual(PW.hints('Complete at least 1 course from: PSYCH (excluding PSYCH101/PSYCH101R)'), { t: 'Complete at least 1 course from: PSYCH (excluding PSYCH101/PSYCH101R)', nc: 1, no: ['PSYCH101', 'PSYCH101R'], subj: ['PSYCH'] });
  assert.deepEqual(PW.hints('Complete at least 1 course from: SOC').subj, ['SOC']);
  assert.deepEqual(PW.hints('Complete 0.5 unit of BIOL courses at the 100- or 200-level (exclusive of BIOL225 and BIOL280)').no, ['BIOL225', 'BIOL280']);
  const av = PW.hints('Complete a 0.5 unit math course from the following subject codes: ACTSC, AMATH, CO, CS, MATH, PMATH, STAT (excluding CS100)');
  assert.deepEqual([av.u, av.no, av.subj.length], [0.5, ['CS100'], 7]);
  const bba = PW.hints('Complete 3 additional 0.5-unit math courses from the following subject codes: ACTSC, AMATH, CO, CS, MATBUS, MATH, PMATH, STAT');
  assert.deepEqual([bba.nc, bba.subj.length], [3, 8]);
  // Church Music: "…from MUSIC , excluding:" and a list of what's excluded.
  const music = PW.compact([{ type: 'rule', lead: 'Complete at least 2 courses from MUSIC , excluding:', courses: [{ code: 'MUSIC216' }, { code: 'MUSIC217' }] }]);
  assert.deepEqual(music, [{ t: 'Complete at least 2 courses from MUSIC, excluding: MUSIC 216, MUSIC 217', nc: 2, subj: ['MUSIC'], no: ['MUSIC216', 'MUSIC217'] }]);
});

test('pathways: a shared link is checked field by field before it’s used', () => {
  const types = ['Major', 'Minor', 'Option'];
  const X = '"><img src=x onerror=alert(1)>';
  const clean = (s) => PE.cleanState(s, { slots: 7, types });
  // A plan the grid wrote comes through as it was.
  const good = {
    v: 1, wt: 1, start: '1269',
    rows: [{ k: 's', c: ['FR152', '', 'MATH1XX', 'ELECTIVE'], g: { 0: 85, 2: 'CR' }, o: { 0: { w: 1 }, 2: { a: 'MATH137' } }, lo: 1 }, { k: 'c', c: ['PD1'] }, { k: 'o', c: [], stash: { s: { c: ['CS135'], g: { 0: 49 } } } }],
    plans: ['french-minor', 'h-computer-science-bcs'], ticked: ['french-minor:0.2.1', 'h-computer-science-bcs:1.l0.3'], cut: -1, dir: 'Minor', exview: 'grad', exorder: 'near', exfac: 'Arts', goal: 'data science', live: 0,
  };
  assert.deepEqual(clean(structuredClone(good)), good);
  // Not a plan at all.
  for (const bad of [null, 5, 'x', [], {}, { v: 2, rows: [] }, { v: 1 }, { v: 1, rows: 'nope' }]) assert.equal(clean(bad), null);
  // Markup anywhere a string can go: dropped, never passed on.
  const hostile = clean({
    v: 1, start: X, cut: X, dir: X, exview: X, exorder: X, exfac: `Arts${X}`, goal: `ai${X}`, live: X, wt: X,
    rows: [
      { k: X, c: [`CS135${X}`, 'CS136', X, 5, null, { a: 1 }, ['CS135']], g: { 1: X, 0: 85, [X]: 90 }, o: { 1: { a: X, w: 1 }, [X]: { w: 1 }, 0: { w: 1 } }, lo: X, stash: { s: { c: [X, 'CS246'], g: { 1: X } }, [X]: { c: ['CS135'] } } },
      null, 5, 'x', { k: 's', c: 'x' }, { k: 's' },
    ],
    plans: [X, 'french-minor', 'french-minor', 5, null], ticked: [X, `french-minor:${X}`, 'french-minor:0.1', {}],
  });
  // No angle bracket or quote survives; what's left of the free-text fields is plain words, and the page escapes them.
  assert.ok(!/[<>`]|\\"/.test(JSON.stringify(hostile)), JSON.stringify(hostile));
  assert.deepEqual(hostile.rows[0], { k: 's', c: ['', 'CS136'], o: { 1: { w: 1 } }, lo: 1, stash: { s: { c: ['', 'CS246'] } } });
  assert.deepEqual(hostile.rows.slice(1), [{ k: 's', c: [] }, { k: 's', c: [] }, { k: 's', c: [] }, { k: 's', c: [] }, { k: 's', c: [] }]);
  assert.deepEqual([hostile.start, hostile.cut, hostile.dir, hostile.exview, hostile.exorder, hostile.live], [null, -1, 'Minor', undefined, undefined, undefined]);
  assert.deepEqual([hostile.plans, hostile.ticked, hostile.exfac, hostile.goal], [['french-minor'], ['french-minor:0.1'], 'Artsimg src=x onerror=alert(1)', 'aiimg src=x onerror=alert(1)']);
  // Size is bounded: a link can't make the page lay out thousands of terms.
  const big = clean({ v: 1, rows: Array.from({ length: 500 }, () => ({ k: 's', c: Array(50).fill('CS135') })), plans: Array.from({ length: 100 }, (_, i) => `p-${i}`) });
  assert.deepEqual([big.rows.length, big.rows[0].c.length, big.plans.length], [60, 7, 24]);
});

test('pathways: antirequisites run one way (FR 152 then FR 192A is the usual sequence)', () => {
  const one = (...c) => [{ g: 'all', i: [{ r: 'n', n: 1, c }] }];
  const C = {
    // The French ladder, as the calendar has it: each level lists the ones above it, none lists one below.
    FR151: ['Basic French 1', 0.5, 0, 0, ['FR152', 'FR192A', 'FR192B'], [4, 4, 4]],
    FR152: ['Basic French 2', 0.5, one('FR151'), 0, ['FR192A', 'FR192B'], [4, 4, 4]],
    FR192A: ['French Language 1: Module 1', 0.5, one('FR152'), 0, ['FR192B'], [4, 4, 4]],
    FR192B: ['French Language 1: Module 2', 0.5, one('FR192A'), 0, 0, [4, 4, 4]],
    // CS 116 lists CS 136, which has it as a prerequisite; MSCI 240 stops CS 116 only once completed.
    CS116: ['Introduction to Computer Science 2', 0.5, one('CS115'), 0, ['CS136', 'CS146', 'MSCI240'], [4, 4, 4], [], 0, ['MSCI240']],
    CS136: ['Elementary Algorithm Design', 0.5, one('CS116', 'CS135'), 0, ['CS146'], [4, 4, 4]],
    CS146: ['Elementary Algorithm Design (Advanced)', 0.5, 0, 0, ['CS136'], [0, 4, 0]],
    MSCI240: ['Algorithms and Data Structures', 0.5, 0, 0, 0, [4, 4, 4]],
    // Twins for two programs, listed one way and with no prerequisite between them.
    AE104: ['Mechanics 1', 0.5, 0, 0, ['CIVE104'], [4, 0, 0]],
    CIVE104: ['Mechanics 1', 0.5, 0, 0, 0, [4, 0, 0]],
    // Listed both ways.
    MATH135: ['Algebra', 0.5, 0, 0, ['MATH145'], [4, 4, 4]],
    MATH145: ['Algebra (Advanced)', 0.5, 0, 0, ['MATH135'], [4, 0, 0]],
    // An antirequisite named by one of its cross-listed codes.
    AFM272: ['Corporate Finance', 0.5, 0, 0, 0, [4, 4, 4], ['ACTSC291']],
    ACTSC291: ['Corporate Finance', 0.5, 0, 0, 0, [4, 4, 4], ['AFM272']],
    ECON371: ['Business Finance 1', 0.5, 0, 0, ['AFM272'], [4, 4, 4]],
  };
  assert.ok(PE.antiLists('FR152', 'FR192A', C) && !PE.antiLists('FR192A', 'FR152', C));
  assert.ok(PE.antiLists('ECON371', 'ACTSC291', C), 'a cross-listed code is the same course');
  assert.ok(PE.buildsOn('FR192A', 'FR152', C) && PE.buildsOn('FR192B', 'FR151', C), 'through the courses between');
  assert.ok(!PE.buildsOn('FR151', 'FR152', C) && !PE.buildsOn('CIVE104', 'AE104', C) && !PE.buildsOn('FR152', 'FR152', C));

  // The report: FR 192A and FR 192B after FR 152 are fine; FR 152 after either isn't.
  assert.equal(PE.antiAfter('FR152', 'FR192A', C), '');
  assert.equal(PE.antiAfter('FR152', 'FR192B', C), '');
  assert.equal(PE.antiAfter('FR151', 'FR192B', C), '');
  assert.equal(PE.antiAfter('FR192A', 'FR152', C), 'bad');
  assert.equal(PE.antiAfter('CS116', 'CS136', C), '', 'CS 116 is a prerequisite of CS 136');
  assert.equal(PE.antiAfter('CS136', 'CS116', C), 'bad');
  assert.equal(PE.antiAfter('AE104', 'CIVE104', C), 'check', 'allowed in this order, but they overlap');
  assert.equal(PE.antiAfter('CIVE104', 'AE104', C), 'bad');
  assert.deepEqual([PE.antiAfter('MATH135', 'MATH145', C), PE.antiAfter('MATH145', 'MATH135', C)], ['bad', 'bad'], 'mutual: the later one, either way');

  // Where a course sits: stopped by what it lists before it or beside it, never by what comes after.
  const at = (code, before, same = [code]) => PE.antiIssues(code, new Set(before), new Set(same), C);
  assert.deepEqual(at('FR192A', ['FR152']), { after: [], with: [], check: [] });
  assert.deepEqual(at('FR152', []), { after: [], with: [], check: [] }, 'FR 192A in a later term isn’t its business');
  assert.deepEqual(at('FR152', ['FR192A']), { after: ['FR192A'], with: [], check: [] });
  assert.deepEqual(at('FR152', [], ['FR152', 'FR192A']), { after: [], with: ['FR192A'], check: [] });
  assert.deepEqual(at('FR192A', [], ['FR152', 'FR192A']), { after: [], with: [], check: [] }, 'in one term, the course whose list it is');
  assert.deepEqual(at('MATH145', ['MATH135']), { after: ['MATH135'], with: [], check: [] });
  assert.deepEqual(at('MATH135', []), { after: [], with: [], check: [] }, 'the earlier of a mutual pair is clean');
  assert.deepEqual(at('CIVE104', ['AE104']), { after: [], with: [], check: ['AE104'] });
  assert.deepEqual(at('ECON371', ['ACTSC291']), { after: ['ACTSC291'], with: [], check: [] });
  // "Not completed any of the following": the same term is allowed, afterwards isn't.
  assert.ok(PE.antiWith('CS116', 'CS136', C) && !PE.antiWith('CS116', 'MSCI240', C));
  assert.deepEqual(at('CS116', [], ['CS116', 'MSCI240']), { after: [], with: [], check: [] });
  assert.deepEqual(at('CS116', ['MSCI240']), { after: ['MSCI240'], with: [], check: [] });

  // Adding a course next to one in the grid: -1 the other is earlier, 0 the same term, 1 later.
  assert.equal(PE.antiClash('FR192A', 'FR152', -1, C), false);
  assert.equal(PE.antiClash('FR151', 'FR152', 1, C), false, 'the course before it, in a term before it');
  assert.equal(PE.antiClash('FR151', 'FR152', -1, C), true);
  assert.equal(PE.antiClash('FR192A', 'FR152', 0, C), true);
  assert.equal(PE.antiClash('CIVE104', 'AE104', -1, C), true, 'a twin isn’t worth suggesting');

  // A sequence isn't an overlap, so no "FR 151 could stand in for FR 152" hint; a mutual pair still is.
  assert.deepEqual(PE.overlapsOf('FR152', C), []);
  assert.deepEqual(PE.overlapsOf('CS116', C).sort(), ['CS146', 'MSCI240']);
  assert.deepEqual(PE.overlapsOf('MATH135', C), ['MATH145']);
  assert.deepEqual(PE.overlapsOf('CIVE104', C), ['AE104']);

  // What's ready for a term: the next level up, not the one below.
  const need = new Map(Object.keys(C).map((k) => [k, [{ k: 0, kind: 'choice', label: '1 of these' }]]));
  const ready = (grid, row) => {
    const planned = new Map(grid.map(([code, r]) => [code, { units: 0.5, row: r }]));
    const before = new Set(grid.filter(([, r]) => r < row).map(([code]) => code));
    return PE.readyNow({ courses: C, planned, before, season: 'W', year: 1, need, row }).map((x) => x.code);
  };
  const afterFr152 = ready([['FR152', 0]], 1);
  assert.ok(afterFr152.includes('FR192A'), 'FR 192A is what FR 152 leads to');
  assert.ok(!afterFr152.includes('FR151') && !afterFr152.includes('FR192B'), 'not the level below, nor one whose prerequisite is missing');
  assert.ok(ready([['CS116', 0]], 1).includes('CS136'));
  assert.ok(!ready([['MATH135', 0]], 1).includes('MATH145'));
  assert.ok(!ready([['AE104', 0]], 1).includes('CIVE104'));
  assert.ok(ready([['FR152', 3]], 1).includes('FR151'), 'the level below, in a term before it');
  assert.ok(!ready([['FR152', 1]], 1).includes('FR151'), 'not in the same term');
});

test('pathways: the auto-fill picks the next course of a sequence, not the level below or a twin', () => {
  const one = (...c) => [{ g: 'all', i: [{ r: 'n', n: 1, c }] }];
  const C = {
    FR151: ['Basic French 1', 0.5, 0, 0, ['FR152', 'FR192A'], [4, 4, 4]],
    FR152: ['Basic French 2', 0.5, one('FR151'), 0, ['FR192A'], [4, 4, 4]],
    FR192A: ['French Language 1: Module 1', 0.5, one('FR152'), 0, 0, [4, 4, 4]],
    AE104: ['Mechanics 1', 0.5, 0, 0, ['XX104'], [4, 4, 4]],
    XX104: ['Mechanics 1', 0.5, 0, 0, 0, [4, 4, 4]],
    MATH135: ['Algebra', 0.5, 0, 0, ['MATH145'], [4, 4, 4]],
    MATH145: ['Algebra, the other one', 0.5, 0, 0, ['MATH135'], [4, 4, 4]],
  };
  const plan = (c) => ({ s: 'p', n: 'P', t: 'Minor', req: [{ h: '', r: [{ r: 'all', c }], l: [] }] });
  const pick = (c, have) => PE.optimize([plan(c)], new Map(have.map((x) => [x, { units: 0.5 }])), { courses: C }).map((x) => x.code);
  assert.deepEqual(pick(['FR192A'], ['FR152']), ['FR192A'], 'FR 152 lists it, but it builds on FR 152');
  assert.deepEqual(pick(['FR151'], ['FR152']), [], 'not the level below one you hold');
  assert.deepEqual(pick(['XX104'], ['AE104']), [], 'not a twin of one you hold');
  assert.deepEqual(pick(['MATH145'], ['MATH135']), []);
});

test('pathways: which antirequisites count only once completed', () => {
  const tree = [
    { type: 'group', lead: 'Complete all of the following', items: [
      { type: 'rule', lead: 'Not completed nor concurrently enrolled in any of the following:', courses: [{ code: 'CS114' }, { code: 'CS136' }, { code: 'NE111' }] },
      { type: 'text', text: 'Not completed: Ontario Grade 12 French' },
    ] },
    { type: 'rule', lead: 'Not completed any of the following:', courses: [{ code: 'MSCI240' }, { code: 'PHYS239' }, { code: 'CS136' }] },
  ];
  assert.deepEqual(PW.antireqCodes(tree), { all: ['CS114', 'CS136', 'NE111', 'MSCI240', 'PHYS239'], done: ['MSCI240', 'PHYS239'], closed: [], only: [] }, 'listed both ways: the stricter one');
  assert.deepEqual(PW.antireqCodes(null), { all: [], done: [], closed: [], only: [] });
  assert.deepEqual(PW.antireqCodes([{ type: 'rule', lead: 'Some other wording:', courses: [{ code: 'X100' }] }]), { all: ['X100'], done: [], closed: [], only: [] });
  const course = (antireq, crossListed) => ({ title: 'T', units: 0.5, prereq: null, coreq: null, antireq, crossListed });
  const catalog = { label: '2026–27', courses: new Map([['CS116', course(tree)], ['FR152', course([tree[0]], ['XX152'])], ['CS100', course(null)]]) };
  const d = PW.pathwaysData({ programs: { list: [] }, combos: new Map(), catalog, schedules: new Map(), curTerm: '1269' });
  assert.deepEqual(d.courses.CS116.slice(4), [['CS114', 'CS136', 'NE111', 'MSCI240', 'PHYS239'], [0, 0, 0], [], 0, ['MSCI240', 'PHYS239']]);
  assert.deepEqual(d.courses.FR152.slice(4), [['CS114', 'CS136', 'NE111'], [0, 0, 0], ['XX152']]);
  assert.equal(d.courses.CS100.length, 6);
  // The build log's count of how antirequisites run.
  const C = { A1: ['', 0.5, 0, 0, ['B1', 'C1', 'GONE1', 'OLD1'], [1, 1, 1]], B1: ['', 0.5, 0, 0, ['A1'], [1, 1, 1]], C1: ['', 0.5, 0, 0, 0, [1, 1, 1]], OLD1: ['', 0.5, 0, 0, ['A1'], [0, 0, 0], [], 1] };
  assert.deepEqual(PW.antireqStats(C), { listings: 5, mutual: 2, oneWay: 1, gone: 2, courses: 2, closed: 0, only: 0 });
  C.C1.push([], 0, 0, ['Faculty of Mathematics programs']);
  assert.equal(PW.antireqStats(C).closed, 1);
});

test('pathways: what can go in a term next (the open nodes)', () => {
  const pre = (...c) => [{ g: 'all', i: [{ r: 'all', c }] }];
  const C = {
    CS135: ['Designing Functional Programs', 0.5, 0, 0, ['CS115'], [4, 4, 4]],
    CS115: ['Introduction to Computer Science 1', 0.5, 0, 0, 0, [4, 4, 4]],
    CS136: ['Elementary Algorithm Design', 0.5, pre('CS135'), 0, 0, [4, 4, 4]],
    CS240: ['Data Structures', 0.5, pre('CS136'), 0, 0, [4, 4, 4]],
    CS241: ['Sequential Programs', 0.5, pre('CS136'), 0, 0, [4, 4, 4]],
    CS246: ['Object-Oriented Software Development', 0.5, pre('CS136'), 0, 0, [4, 0, 4]],
    MATH135: ['Algebra', 0.5, 0, 0, 0, [4, 4, 4]],
    MATH136: ['Linear Algebra 1', 0.5, pre('MATH135'), 0, 0, [4, 4, 4]],
    MATH239: ['Combinatorics', 0.5, pre('MATH135'), 0, 0, [4, 4, 4]],
    ECON101: ['Microeconomics', 0.5, 0, 0, 0, [4, 4, 4]],
    ECON401: ['Advanced', 0.5, 0, 0, 0, [4, 4, 4]],
    PHIL145: ['Critical Thinking', 0.5, 0, 0, 0, [4, 4, 4]],
    STAT230: ['Probability', 0.5, [{ g: 'all', i: [{ r: 'all', c: ['MATH135'] }, { en: 'Enrolled in an Honours Mathematics program' }] }], 0, 0, [4, 4, 4]],
    OLD100: ['Gone', 0.5, 0, 0, 0, [4, 4, 4], 0, 1],
    NORUN1: ['Never runs', 0.5, 0, 0, 0, [0, 0, 0]],
  };
  const leadsOf = new Map();
  for (const [k, c] of Object.entries(C)) for (const n of c[2]?.[0]?.i ?? []) for (const x of n.c ?? []) leadsOf.set(x, [...(leadsOf.get(x) ?? []), k]);
  const leads = (c) => leadsOf.get(c) ?? [];
  const need = new Map([
    ['CS136', [{ k: 0, kind: 'required', label: 'Required' }]],
    ['CS240', [{ k: 0, kind: 'required', label: 'Required' }]],
    ['CS241', [{ k: 0, kind: 'required', label: 'Required' }]],
    ['CS246', [{ k: 0, kind: 'required', label: 'Required' }]],
    ['MATH136', [{ k: 0, kind: 'choice', label: '1 of these' }]],
    ['ECON101', [{ k: 1, kind: 'words', label: '1.0 unit of ECON' }]],
    ['ECON401', [{ k: 1, kind: 'words', label: '1.0 unit of ECON' }]],
    ['OLD100', [{ k: 0, kind: 'required', label: 'Required' }]],
    ['NORUN1', [{ k: 0, kind: 'required', label: 'Required' }]],
    ['CS115', [{ k: 0, kind: 'choice', label: '1 of these' }]],
  ]);
  const planned = new Map([['CS135', { units: 0.5, row: 0 }], ['MATH135', { units: 0.5, row: 0 }]]);
  const before = new Set(planned.keys());
  const run = (more = {}) => PE.readyNow({ courses: C, planned, before, season: 'W', year: 1, need, leads, fresh: before, ...more });
  const list = run();
  assert.deepEqual(list.map((x) => x.code), ['CS136', 'MATH136', 'ECON101', 'MATH239', 'STAT230'], 'required, a choice, a rule in words, then what the term before opened that no plan asks for');
  const cs136 = list[0];
  assert.deepEqual([cs136.kind, cs136.k, cs136.by, cs136.opens.sort(), cs136.sure], ['required', 0, ['CS135'], ['CS240', 'CS241', 'CS246'], true]);
  assert.equal(list.find((x) => x.code === 'STAT230').sure, false, 'a prerequisite that names a plan: to check');
  assert.ok(!list.some((x) => ['CS240', 'CS241', 'CS246'].includes(x.code)), 'not before their prerequisite');
  assert.ok(!list.some((x) => x.code === 'CS115'), 'not an antirequisite of what’s in the grid');
  assert.ok(!list.some((x) => ['OLD100', 'NORUN1', 'CS135', 'ECON401'].includes(x.code)), 'not gone, never run, in the grid already, or years ahead');
  // The term after: CS 136 in, its three open; CS 246 doesn't run in Winter.
  const p2 = new Map([...planned, ['CS136', { units: 0.5, row: 1 }]]);
  const next = PE.readyNow({ courses: C, planned: p2, before: new Set(p2.keys()), season: 'W', year: 2, need, leads, fresh: new Set(['CS136']) });
  assert.deepEqual(next.slice(0, 2).map((x) => x.code), ['CS240', 'CS241']);
  assert.ok(!next.some((x) => x.code === 'CS246'), 'only what runs that season');
  assert.ok(PE.readyNow({ courses: C, planned: p2, before: new Set(p2.keys()), season: 'S', year: 2, need, leads }).some((x) => x.code === 'CS246'));
  assert.equal(run({ limit: 2 }).length, 2);
  // The regular version before the advanced one; the one for your faculty before another's.
  const C2 = {
    MATH137: ['Calculus 1 for Honours Mathematics', 0.5, 0, 0, 0, [4, 4, 4]],
    MATH147: ['Calculus 1 (Advanced Level)', 0.5, 0, 0, 0, [4, 4, 4]],
    MATH127: ['Calculus 1 for the Sciences', 0.5, 0, 0, 0, [4, 4, 4]],
  };
  const oneOf = new Map(Object.keys(C2).map((c) => [c, [{ k: 0, kind: 'choice', label: '1 of these' }]]));
  const calc = (plans) => PE.readyNow({ courses: C2, planned: new Map(), before: new Set(), season: 'F', year: 1, need: oneOf, plans }).map((x) => x.code);
  assert.deepEqual(calc([{ code: 'H-Computer Science', faculty: 'Faculty of Mathematics', name: 'Computer Science' }]), ['MATH137', 'MATH127', 'MATH147']);
  assert.deepEqual(calc([{ code: 'H-Biology', faculty: 'Faculty of Science', name: 'Biology' }]), ['MATH127', 'MATH137', 'MATH147']);
  // "Counts as": CS 115 standing for CS 135 opens CS 136 too.
  const CE = PE.aliasCourses(C, [['CS115', 'CS135']]);
  const p3 = new Map([['CS115', { units: 0.5, row: 0 }]]);
  assert.ok(PE.readyNow({ courses: CE, planned: p3, before: new Set(['CS115']), season: 'W', year: 1, need, leads: (c) => [...leads(c), ...(c === 'CS115' ? leads('CS135') : [])], equiv: PE.equivOf(CE) }).some((x) => x.code === 'CS136'));
});

test('pathways: where students talk about overrides', async () => {
  const { overrideTalk } = await import('./lib/reddit.mjs');
  const e = (post, title, text, t, extra = {}) => ({ post, title, text, t, in: 'comment', ...extra });
  const map = new Map([
    ['CS240', [
      e('a1', 'Course selection', 'you could ask for an override into it', 300),
      e('a2', 'Override CS240 without CS245', 'has anyone done it', 100),
      e('a3', 'MATH 245 Override', 'I did CS 240 first', 200),
      e('a4', 'Is CS 240 hard?', 'yes', 400),
    ]],
    // One passing mention isn't a pattern; a post's own text counts only when the post is the mention.
    ['ECON101', [e('b1', 'First year', 'maybe you can override', 50), e('b2', 'Electives', 'take it', 60, { post_text: 'override?' })]],
    ['PSYCH101', [e('c1', 'Overriding into PSYCH 207', 'without psych 101', 70)]],
    ['STAT230', [e('d1', 'x', 'override', 1), e('d1', 'x', 'overrode it', 2), e('d2', 'y', 'overridden', 3)]],
  ]);
  const o = overrideTalk(map);
  // The thread that names the course first, then other override threads, then the newest mention.
  assert.deepEqual(o.CS240, [3, [['Override CS240 without CS245', 'a2', 100], ['MATH 245 Override', 'a3', 200]]]);
  assert.equal(o.ECON101, undefined);
  assert.deepEqual(o.PSYCH101, [1, [['Overriding into PSYCH 207', 'c1', 70]]]);
  assert.deepEqual(o.STAT230, [3, [['y', 'd2', 3], ['x', 'd1', 2]]]);
  assert.equal(overrideTalk(map, { threads: 1 }).CS240[1].length, 1);
});

test('pathways: the substitutions a plan’s text names', () => {
  const html = `<ol> <li>Students may only complete one course from any cross-listed set.</li>
<li>Students currently or previously enrolled in the Business Administration and Mathematics double degree academic plan may substitute: <ol> <li>BUS121W for MTHEL131.</li> <li>BUS127W/BUS227W for AFM101.</li> </ol> </li>
<li>List of not acceptable substitutions: <ol> <li>STAT334 is not an acceptable substitute for STAT330 or STAT333.</li> </ol> </li>
<li>St. Jerome's University students may take PHIL 218J instead of PHIL 221.</li>
<li>Students majoring in Honours Communication Studies may replace COMMST204 by completing both COMMST100 and COMMST227.</li>
<li>CS497 may be substituted for CS492, depending on the topic of the course.</li>
<li>Students who wish to take AFM127/ACTSC127 in place of AFM121 must take CS115 or CS135.</li>
<li>INTEG340 can be substituted with an alternative research methods course with approval from the School's associate director.</li>
<li>Students admitted from other programs may substitute the statistics requirement with one of the following statistics courses: ENVS278, STAT202.</li> </ol>`;
  const subs = PW.substitutions(html);
  const of = (re) => subs.find((x) => re.test(x.t));
  assert.equal(subs.length, 9, 'not the line about cross-listed sets');
  assert.deepEqual([of(/BUS121W/).a, of(/BUS121W/).b], [['BUS121W'], ['MTHEL131']]);
  assert.match(of(/BUS121W/).t, /^Students currently or previously enrolled in the Business Administration and Mathematics double degree academic plan may substitute: BUS121W for MTHEL131\.$/, 'a list’s lead-in stays with each item');
  assert.deepEqual([of(/BUS227W/).a, of(/BUS227W/).b], [['BUS127W', 'BUS227W'], ['AFM101']]);
  assert.deepEqual([of(/STAT334/).a, of(/STAT334/).b, of(/STAT334/).no], [['STAT334'], ['STAT330', 'STAT333'], 1]);
  assert.deepEqual([of(/PHIL/).a, of(/PHIL/).b, of(/PHIL/).no], [['PHIL218J'], ['PHIL221'], undefined]);
  assert.deepEqual([of(/COMMST204/).a, of(/COMMST204/).b, of(/COMMST204/).all], [['COMMST100', 'COMMST227'], ['COMMST204'], 1]);
  assert.deepEqual([of(/CS497/).a, of(/CS497/).b], [['CS497'], ['CS492']]);
  assert.deepEqual([of(/AFM127/).a, of(/AFM127/).b], [['AFM127', 'ACTSC127'], ['AFM121']], 'not the courses it must be taken with');
  assert.deepEqual([of(/INTEG340/).a, of(/INTEG340/).b], [[], ['INTEG340']], 'no course named on one side: the sentence still shows');
  assert.deepEqual([of(/statistics requirement/).a, of(/statistics requirement/).b], [['ENVS278', 'STAT202'], []]);
  assert.deepEqual(PW.substitutions('<p>Students must complete MATH 135.</p>'), []);
});

test('pathways: graduate programs in the plan box, and the plans that lead to one', () => {
  const g = (s, n, t, d, su, fi, f, extra = {}) => ({ s, n, t, d, su, fi, f, ...extra });
  const list = [
    g('ma-in-economics', 'Master of Arts (MA) in Economics', "Master's", 'MA', 'Economics', 'Economics', 'Faculty of Arts', { req: [{ h: 'Courses', c: ['ECON601', 'ECON602', 'ECON611'] }] }),
    g('phd-in-economics', 'Doctor of Philosophy (PhD) in Economics', 'PhD', 'PhD', 'Economics', 'Economics', 'Faculty of Arts'),
    g('mmath-in-computer-science', 'Master of Mathematics (MMath) in Computer Science', "Master's", 'MMath', 'Computer Science', 'Computer Science', 'Faculty of Mathematics', { req: [{ h: 'Courses', c: ['CS686', 'CS761', 'CS798'] }] }),
    g('mmath-in-pure-mathematics', 'Master of Mathematics (MMath) in Pure Mathematics', "Master's", 'MMath', 'Pure Mathematics', 'Pure Mathematics', 'Faculty of Mathematics'),
    g('gdip-in-climate-change', 'Graduate Diploma (GDip) in Climate Change (Type 2/Concurrent)', 'Graduate Diploma', 'GDip', 'Climate Change', 'Climate Change', 'Faculty of Environment'),
    g('accelerated-master-s-program-in-statistics', "Accelerated Master's Program in Statistics", "Master's", 'Accelerated master’s', 'Statistics', 'Statistics', 'Faculty of Mathematics'),
  ];
  const names = (q) => PE.gradHits(list, q).hits.map((x) => x.s);
  assert.deepEqual(PE.gradHits(list, 'master'), { hits: PE.gradHits(list, 'master').hits, grad: true });
  assert.deepEqual(names('master'), ['ma-in-economics', 'mmath-in-computer-science', 'mmath-in-pure-mathematics', 'accelerated-master-s-program-in-statistics'], 'master’s, accelerated ones last');
  assert.deepEqual(names('Doctor'), ['phd-in-economics']);
  assert.deepEqual(names('phd'), ['phd-in-economics']);
  assert.ok(PE.gradHits(list, 'doc').grad, 'the start of a word for them asks for them too');
  assert.deepEqual(names('mmath cs'), ['mmath-in-computer-science'], 'initials, as plans');
  assert.deepEqual(names('ma economics'), ['ma-in-economics']);
  assert.equal(PE.gradHits(list, 'ma').grad, false, '“ma” alone starts “math” too');
  assert.equal(PE.gradHits(list, 'economics').grad, false, 'a subject alone: undergraduate plans first');
  assert.deepEqual(names('economics'), ['ma-in-economics', 'phd-in-economics']);
  assert.deepEqual(names('graduate diploma'), ['gdip-in-climate-change']);
  assert.deepEqual(names('econ'), ['ma-in-economics', 'phd-in-economics'], 'a course subject’s letters');
  assert.deepEqual(names('afm'), []);
  const major = (s, n, fi, t = 'Major') => ({ s, n, t, fi });
  const P = [major('h-economics', 'Economics (Bachelor of Arts - Honours)', 'Economics'), major('4g-economics', 'Economics (Bachelor of Arts - Four-Year General)', 'Economics'), major('economics-minor', 'Economics Minor', 'Economics', 'Minor'), major('h-history', 'History (Bachelor of Arts - Honours)', 'History'), { s: 'econ-dr', n: 'Bachelor of Arts Degree Requirements (Arts)', t: 'Degree Requirements', fi: 'Economics' }];
  assert.deepEqual(PE.gradLeads(list[0], P).map((p) => p.s), ['h-economics', '4g-economics', 'economics-minor'], 'majors (honours first), then minors; not degree requirements');
});

test('pathways: two majors that can’t be taken together, beyond the calendar’s table', () => {
  const major = (s, n, fi) => ({ s, n, t: 'Major', fi });
  const econ = major('h-economics', 'Economics (Bachelor of Arts - Honours)', 'Economics');
  const econ4 = major('4g-economics', 'Economics (Bachelor of Arts - Four-Year General)', 'Economics');
  const hist = major('h-history', 'History (Bachelor of Arts - Honours)', 'History');
  const hist3 = major('3g-history', 'History (Bachelor of Arts - Three-Year General)', 'History');
  const cpa = major('h-mathematics-chartered-professional-accountancy', 'Mathematics/Chartered Professional Accountancy (Bachelor of Mathematics - Honours)', 'Mathematics/Chartered Professional Accountancy');
  const afm = major('h-accounting-and-financial-management', 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)', 'Accounting and Financial Management');
  const jhstat = major('jh-statistics', 'Statistics (Joint Honours)', 'Statistics');
  assert.equal(PE.majorsClash(econ, econ4), 'two versions of Economics');
  assert.equal(PE.majorsClash(econ, hist3), 'a BA combines two honours majors only, not a general one');
  assert.equal(PE.majorsClash(econ4, hist), 'a BA combines two honours majors only, not a general one', 'either way round');
  assert.equal(PE.majorsClash(econ, hist), '', 'two honours BA majors: a double major');
  assert.equal(PE.majorsClash(econ, jhstat), '', 'joint honours plans pair across faculties');
  assert.equal(PE.majorsClash(cpa, afm), '', 'different degrees alone aren’t a reason (the calendar’s table has AFM’s rule)');
  assert.equal(PE.majorsClash(econ, { s: 'economics-minor', n: 'Economics Minor', t: 'Minor', fi: 'Economics' }), '', 'majors only');
  const bcs = major('h-computer-science-bcs', 'Computer Science (Bachelor of Computer Science - Honours)', 'Computer Science');
  const pmath = major('h-pure-mathematics', 'Pure Mathematics (Bachelor of Mathematics - Honours)', 'Pure Mathematics');
  const jhstatm = { ...jhstat, f: 'Faculty of Mathematics' };
  const jhcs = major('jh-computer-science-bcs', 'Computer Science (Bachelor of Computer Science - Joint Honours)', 'Computer Science');
  assert.equal(PE.majorsClash(bcs, pmath), 'a stand-alone BCS doesn’t combine with any BMath plan');
  assert.equal(PE.majorsClash(jhstatm, bcs), 'a stand-alone BCS doesn’t combine with any BMath plan', 'including Math’s joint honours plans');
  assert.equal(PE.majorsClash(jhcs, pmath), '', 'a BCS joint honours plan isn’t stand-alone');
  const req = (code) => [{ h: 'Required Courses', r: [{ r: 'all', c: [code] }] }];
  const found = PE.directions([{ ...afm, req: req('AFM101') }, { ...hist, req: req('HIST101') }], new Map(), { chosen: [cpa.s], clash: (a, b) => (a === afm.s && b === cpa.s ? 'AFM takes no other major' : '') });
  assert.deepEqual(found.map((x) => [x.p.s, x.blocked]), [['h-history', []], [afm.s, [cpa.s]]], 'directions takes the clash check, and what can’t go with yours comes last');
});

test('pathways: who a plan is for, options by degree, entry programs, other names', () => {
  // What the calendar says when declaring (2026–27's own sentences).
  const el = (fields, audience = []) => PW.eligibility({ text: fields, audience });
  assert.deepEqual(el({ declarationRequirements: '<p>This credential is only open to students enrolled in a Faculty of Mathematics academic plan.</p>' }), { lim: 'Mathematics', who: 'This credential is only open to students enrolled in a Faculty of Mathematics academic plan.' });
  assert.equal(el({ declarationRequirements: '<p>Before declaring, see the table. This credential is open to students enrolled in any degree program in the Faculty of Mathematics.</p>' }).lim, 'Mathematics');
  assert.equal(el({ declarationRequirements: '<p>This credential is open to all Honours students and is generally not available to students outside the Faculty of Mathematics because it includes several restricted courses.</p>' }).soft, 'Mathematics');
  assert.equal(el({ declarationRequirements: '<p>The Joint Honours Mathematics academic plan is only open to non-math students enrolled in an Honours program.</p>' }).notf, 'Mathematics');
  assert.equal(el({ specialNotice: '<p>As a result, the Diploma in Future Cities is currently paused and is not open to new entrants.</p>' }).paused, 1);
  assert.equal(el({}, ['This credential is open to students enrolled in any non- or post-degree academic plan.']).nd, 1);
  assert.deepEqual(el({}, ['This credential is open to students enrolled in degree programs or any non- or post-degree academic plan.']), {}, 'open to everyone');
  assert.deepEqual(el({ declarationRequirements: '<p>Before declaring this academic plan, see invalid credential combinations.</p>' }), {});

  const major = (s, n, f, fi) => ({ s, n, t: 'Major', f, fi });
  const meche = major('h-me', 'Mechanical Engineering (Bachelor of Applied Science - Honours)', 'Faculty of Engineering', 'Mechanical Engineering');
  const kin = major('h-kin', 'Kinesiology (Bachelor of Science - Honours)', 'Faculty of Health', 'Kinesiology');
  const bio = major('h-bio', 'Biology (Bachelor of Science - Honours)', 'Faculty of Science', 'Biology');
  const psychBA = major('h-psych-ba', 'Psychology (Bachelor of Arts - Honours)', 'Faculty of Arts', 'Psychology');
  const psychBSc = major('h-psych-bsc', 'Psychology (Bachelor of Science - Honours)', 'Faculty of Science', 'Psychology');
  const option = (s, n, deg) => ({ s, n, t: 'Option', f: 'Faculty of Engineering', fi: 'Options: Faculty of Engineering', deg });
  const programs = [meche, kin, bio, psychBA, psychBSc, option('mech-opt', 'Mechatronics Option', ['Bachelor of Applied Science', 'Bachelor of Software Engineering']), option('micro-opt', 'Microbiology Option', ['Bachelor of Science (Science)']), option('aging-opt', 'Aging Studies Option', ['Bachelor of Science (Health)', 'Bachelor of Public Health'])];
  assert.deepEqual(PE.degreeNames(kin), ['Bachelor of Science', 'Bachelor of Science (Health)']);
  assert.deepEqual(PE.optionsFor(meche, programs).map((p) => p.s), ['mech-opt']);
  assert.deepEqual(PE.optionsFor(bio, programs).map((p) => p.s), ['micro-opt'], 'a BSc in Science');
  assert.deepEqual(PE.optionsFor(kin, programs).map((p) => p.s), ['aging-opt'], 'a BSc in Health');

  const minor = { s: 'stat-minor', n: 'Statistics Minor', t: 'Minor', lim: 'Mathematics', who: 'Only Math.' };
  assert.deepEqual(PE.whoFor(minor, []), { ok: true, tag: 'Math students only', why: 'Only Math.' }, 'tagged with no major picked');
  assert.equal(PE.whoFor(minor, [bio]).ok, false);
  assert.equal(PE.whoFor(minor, [{ ...bio, f: 'Faculty of Mathematics' }]).ok, true);
  assert.equal(PE.whoFor({ paused: 1 }, []).ok, false);
  assert.equal(PE.whoFor({ notf: 'Mathematics' }, [{ ...bio, f: 'Faculty of Mathematics' }]).ok, false);

  const life = PE.entryProgram('Life Sciences', programs);
  assert.deepEqual(life.majors.map((p) => p.s), ['h-bio', 'h-psych-bsc'], 'Psychology’s BSc, not its BA');
  assert.ok(life.has({ t: 'Minor', fi: 'Biology' }) && !life.has(psychBA));
  assert.deepEqual(PE.entryProgram('Honours Arts', programs).majors.map((p) => p.s), ['h-psych-ba']);
  assert.equal(PE.entryProgram('Nope', programs), null);
  // Honours Arts and Business is the one entry program that is also a plan: picking it adds its own courses.
  assert.equal(PE.ENTRY_PROGRAMS.find((e) => e.name === 'Honours Arts and Business').plan, 'arts-and-business');
  assert.ok(PE.ENTRY_PROGRAMS.filter((e) => e.plan).length === 1, 'only Arts and Business has its own plan');

  // Which faculty's degree requirements a major belongs to.
  const dreq = (n, f) => ({ s: `dr-${n}`, n: `${n} Degree Requirements`, t: 'Degree Requirements', f });
  const reqs = [dreq('Bachelor of Arts', 'Faculty of Arts'), dreq('Bachelor of Science (Science)', 'Faculty of Science'), dreq('Bachelor of Mathematics', 'Faculty of Mathematics'), dreq('Bachelor of Computer Science', 'Faculty of Mathematics')];
  const mj = (n, f) => ({ s: n, n, t: 'Major', f });
  const reqFor = (majors) => PE.degreeReqsFor(majors, [...reqs, ...majors])?.n ?? null;
  assert.equal(reqFor([mj('Economics (Bachelor of Arts - Honours)', 'Faculty of Arts')]), 'Bachelor of Arts Degree Requirements');
  assert.equal(reqFor([mj('Mathematics (Bachelor of Mathematics, Three-Year General)', 'Faculty of Mathematics')]), 'Bachelor of Mathematics Degree Requirements', 'the comma form names a degree too');
  assert.equal(reqFor([mj('Arts and Business', 'Faculty of Arts')]), 'Bachelor of Arts Degree Requirements', 'names no degree: its faculty has one set');
  assert.equal(reqFor([mj('Biology (Joint Honours)', 'Faculty of Science')]), 'Bachelor of Science (Science) Degree Requirements');
  assert.equal(reqFor([mj('Statistics (Joint Honours)', 'Faculty of Mathematics')]), null, 'BMath or BCS: undecided');
  assert.equal(reqFor([mj('Optometry (Doctor of Optometry)', 'Faculty of Science')]), null, 'a professional degree has no set, and takes no BSc');
  assert.equal(reqFor([mj('SDS and Social Work Double Degree (Bachelor of Arts - Honours and Bachelor of Social Work - Honours)', 'Faculty of Arts')]), 'Bachelor of Arts Degree Requirements', 'a double degree: the first with a set');
  assert.equal(reqFor([mj('Arts and Business', 'Faculty of Arts'), mj('Economics (Bachelor of Arts - Honours)', 'Faculty of Arts')]), 'Bachelor of Arts Degree Requirements');
  assert.equal(PE.degreeReqsFor([{ t: 'Degree Requirements', n: 'picked' }], reqs), null, 'one picked already');
  // Two sets for one degree, as the calendar names them: "Bachelor of Science Degree Requirements (Health)" has the word
  // Science in it too, and isn't a Science major's.
  const bsc = [{ s: 'h', n: 'Bachelor of Science Degree Requirements (Health)', t: 'Degree Requirements', f: 'Faculty of Health' }, { s: 's', n: 'Bachelor of Science Degree Requirements (Science)', t: 'Degree Requirements', f: 'Faculty of Science' }];
  const bscFor = (f) => PE.degreeReqsFor([mj('X (Bachelor of Science - Honours)', f)], bsc)?.s ?? null;
  assert.deepEqual(['Faculty of Science', 'Faculty of Health', 'Faculty of Environment'].map(bscFor), ['s', 'h', null]);

  assert.deepEqual(PE.planQueries('Geomatics minor'), [['geomatics', 'minor'], ['geospatial', 'data', 'science', 'minor']]);
  assert.equal(PE.planQueries('economics').length, 1);
  const arbus = { s: 'arbus', n: 'Arts and Business', t: 'Major', req: [] };
  const gbda = { s: 'gbda', n: 'Global Business and Digital Arts (Bachelor of Global Business and Digital Arts - Honours)', t: 'Major', req: [] };
  const q = PE.planQueries('honours arts and business');
  assert.ok(PE.planBest(arbus, q) > PE.planBest(gbda, q), 'the name it’s known by first');
});

test('pathways: the data file and the page', () => {
  const sec = PR.sectionsOf(PUBLIC_POLICY);
  const programs = { list: [{ pid: 'p1', slug: 'econ-pp', name: 'Public Policy Specialization (Economics)', type: 'Specialization', faculty: 'Faculty of Arts', field: 'Economics', code: 'ECON-Public Policy Specialization', sections: sec, availableTo: [], text: { graduationRequirements: '<p>Complete a total of 2.0 units.</p>', coOperativeRequirementsUndergraduate: '' } }], byId: new Map() };
  const catalog = { label: '2026–27', courses: new Map([['ECON351', { title: 'Labour Economics', units: 0.5, prereq: [{ type: 'rule', lead: 'Must have completed the following:', courses: [{ code: 'ECON101' }] }], coreq: null, antireq: null, crossListed: [] }]]) };
  const schedules = new Map([['ECON351', { terms: { 1229: [['001']], 1239: [['001']], 1241: [['001']], 1189: [['001']] } }]]);
  const d = PW.pathwaysData({ programs, combos: new Map(), catalog, schedules, published: { 1271: new Set(['ECON351']) }, curTerm: '1269' });
  assert.deepEqual(d.courses.ECON351, ['Labour Economics', 0.5, [{ r: 'all', c: ['ECON101'] }], 0, 0, [2, 2, 0]], 'two Falls and two Winters in the last four years, counting next term');
  assert.equal(d.courses.ECON361[7], 1, 'a course the program names that isn’t in this calendar');
  assert.equal(d.courses.ECON361[0], 'Cost-Benefit Analysis and Project Evaluation');
  assert.deepEqual(d.programs[0].req[0].r[0].i.map((n) => n.r), ['all', 'n']);
  assert.equal(d.programs[0].tu, 2);
  const g = PE.evaluate({ s: 'g', n: 'GSJ Minor', t: 'Minor', req: [], tsub: { u: 1.5, subj: ['GSJ'] } }, new Map([['GSJ101', { units: 0.5 }], ['GSJ205', { units: 0.5 }], ['ECON101', { units: 0.5 }]]));
  assert.deepEqual([g.need, g.have], [3, 2], 'a total in one subject is counted');
  assert.deepEqual(PE.why([{ g: 'all', i: [{ r: 'n', n: 1, c: ['ECON101', 'MSE263'] }, { t: 'level', lv: '3A' }] }], new Set(), { level: '2A' }), { codes: ['ECON101', 'MSE263'], groups: [['ECON101', 'MSE263']], level: '3A', plans: [] });
  assert.deepEqual(PE.why([{ r: 'n', n: 1, c: ['MATH128', 'MATH138'] }, { r: 'all', c: ['MATH136', 'CS136'] }], new Set(['CS136'])).groups, [['MATH128', 'MATH138'], ['MATH136']], 'each unmet list on its own');
  const page = PW.pathwaysPage({ cat: { label: '2026–27' }, builtAt: new Date(), version: 'v9', curTerm: '1269' });
  assert.match(page, /<link rel="canonical" href="https:\/\/uwloo\.ca\/pathways\/">/);
  assert.match(page, /src="\/pathways\/app\.js\?v=v9"/);
  assert.match(page, /href="\/pathways\/app\.css\?v=v9"/);
});

test('pathways: placeholders, and a course counts toward two plans at most', () => {
  assert.equal(PW.hints('Complete 1 CS course at the 200-, 300-, or 400-level').min, 2);
  assert.equal(PW.hints('Complete 1 additional CS course at the 100-, 200-, 300-, or 400-level').min, 1);
  assert.equal(PW.hints('Complete 1.0 unit of courses, in any combination, chosen from the Faculty of Arts, or from the following subject codes: BET, BUS, COMM, STV.').fa, 1);
  assert.ok(PE.isPlaceholder('PMATH4XX') && PE.isPlaceholder('ECONXXX') && PE.isPlaceholder('ELECTIVE'));
  assert.ok(!PE.isPlaceholder('ECON101') && !PE.isPlaceholder('CS136L'));
  const m = new Map();
  assert.deepEqual([PE.addPlanned(m, 'PMATH4XX'), PE.addPlanned(m, 'PMATH4XX'), PE.addPlanned(m, 'ECON101')], ['PMATH4XX', 'PMATH4XX#2', 'ECON101']);
  const pm = { s: 'pm', n: 'Pure Mathematics', t: 'Major', req: [{ h: 'Required Courses', r: [{ g: 'all', i: [{ r: 'all', c: ['PMATH347'] }, { t: 'Complete 3 additional PMATH courses at the 400-level', nc: 3, subj: ['PMATH'], min: 4 }, { t: 'Complete 1.0 unit from the Faculty of Arts', u: 1, fa: 1 }, { t: 'Complete 1 additional ECON course', nc: 1, subj: ['ECON'] }] }], l: [] }] };
  const planned = new Map();
  for (const c of ['PMATH347', 'PMATH4XX', 'PMATH4XX', 'PMATH3XX', 'ELECTIVE', 'ELECTIVE', 'ECONXXX']) PE.addPlanned(planned, c);
  const ev = PE.evaluate(pm, planned);
  assert.deepEqual([ev.need, ev.have], [7, 6], '2 of 3 PMATH 400-level (a 300-level one doesn’t count), 2 electives for the Arts unit, ECONXXX for the ECON course');
  assert.ok(!ev.used.has('PMATH3XX'));
  const major = { s: 'mj', n: 'Economics', t: 'Major', req: [{ h: '', r: [{ r: 'all', c: ['ECON101', 'ECON102'] }], l: [] }] };
  const spec = { s: 'sp', n: 'Public Policy Specialization', t: 'Specialization', req: [{ h: '', r: [{ r: 'all', c: ['ECON101'] }], l: [] }] };
  const minor = (s) => ({ s, n: `Minor ${s}`, t: 'Minor', req: [{ h: '', r: [{ r: 'all', c: ['ECON101', 'ECON102'] }], l: [] }] });
  const deg = { s: 'dg', n: 'Degree Requirements', t: 'Degree Requirements', req: [{ h: '', r: [{ r: 'all', c: ['ECON101'] }], l: [] }] };
  const two = new Map(['ECON101', 'ECON102'].map((c) => [c, { units: 0.5 }]));
  const r = PE.evaluateAll([minor('a'), major, minor('b'), spec, deg], two);
  assert.deepEqual(r.evals.map((e) => e.have), [2, 2, 0, 1, 1], 'the major counts first, then the specialization (one use with the major), then the first minor; the second minor gets nothing');
  assert.deepEqual(r.capped.get('ECON101'), ['Minor b']);
  assert.ok(!r.avail[2].has('ECON102') && r.avail[0].has('ECON102'));
});

test('pathways: co-op study/work sequences, from each chart to each major', () => {
  const head = (n) => `<tr><th>Plan</th><th>S/S</th>${'<th>F</th><th>W</th><th>S</th>'.repeat(n)}</tr>`;
  const bmath = `<table>${head(2)}<tr><td rowspan="2">*Computer Science; Data Science</td><td>1</td><td>1A</td><td>1B</td><td>WT</td><td>2A</td><td>WT</td><td>2B</td></tr><tr><td>2</td><td>1A</td><td>1B</td><td>WT</td><td>2A</td><td>2B</td><td>WT</td></tr><tr><td rowspan="2">Business Administration and Computer Science double degree</td><td></td><td>1A</td><td>1B</td><td>WT</td><td>2A</td><td>WT</td><td>2B</td></tr><tr><td></td><td>1A</td><td>1B</td><td>WT</td><td>2A</td><td>2B</td><td>WT</td></tr><tr><td>Mathematics/Teaching</td><td>1</td><td>1A</td><td>1B</td><td>WT</td><td>2A</td><td>†</td><td>†</td></tr><tr><td>*All other majors for the Bachelor of Mathematics</td><td>1</td><td>1A</td><td>1B</td><td>off</td><td>2A</td><td>WT</td><td>2B</td></tr></table>`;
  const rows = PW.sequences(bmath);
  assert.deepEqual(rows.map((r) => [r.plans, r.label, r.terms.length, r.cut ?? 0]), [
    ['Computer Science; Data Science', '1', 6, 0],
    ['Computer Science; Data Science', '2', 6, 0],
    ['Business Administration and Computer Science double degree', '', 6, 0],
    ['Business Administration and Computer Science double degree', '', 6, 0],
    ['Mathematics/Teaching', '1', 4, 1],
    ['All other majors for the Bachelor of Mathematics', '1', 6, 0],
  ], 'a Plan cell spanning rows names each of them; a chart that turns to † stops there');
  const basc = PW.sequences(`<table>${head(2)}<tr><td>Management, Mechanical, Mechatronics</td><td>8X</td><td>1A</td><td>1B</td><td>WT</td><td>2A</td><td>WT</td><td>2B</td></tr><tr><td>Environmental, Mechanical</td><td>4</td><td>1A</td><td>WT</td><td>1B</td><td>WT</td><td>2A</td><td>2B</td></tr></table>`);
  const arts = PW.sequences(`<table><tr><th>Plan</th>${'<th>F</th><th>W</th><th>S</th>'.repeat(2)}</tr><tr><td>Arts and Business; Honours Arts co-op majors of Economics, English</td><td>1A</td><td>1B</td><td>off</td><td>2A</td><td>WT</td><td>2B</td></tr><tr><td>Honours Arts co-op plans (excluding majors in Economics, English)</td><td>1A</td><td>1B</td><td>off</td><td>2A</td><td>2B</td><td>WT</td></tr></table>`);
  const list = [
    { s: 'bcs', n: 'Bachelor of Computer Science Degree Requirements', t: 'Degree Requirements', f: 'Faculty of Mathematics', seq: rows },
    { s: 'basc', n: 'Bachelor of Applied Science Degree Requirements', t: 'Degree Requirements', f: 'Faculty of Engineering', seq: basc },
    { s: 'ba', n: 'Bachelor of Arts Degree Requirements (Arts)', t: 'Degree Requirements', f: 'Faculty of Arts', seq: arts },
    { s: 'cs', n: 'Computer Science (Bachelor of Computer Science - Honours)', t: 'Major', f: 'Faculty of Mathematics', fi: 'Computer Science', co: 1, re: 1 },
    { s: 'bbacs', n: 'Business Administration and Computer Science Double Degree (Bachelor of Business Administration and Bachelor of Computer Science - Honours)', t: 'Major', f: 'Faculty of Mathematics', fi: 'Computer Science', co: 1 },
    { s: 'pm', n: 'Pure Mathematics (Joint Honours)', t: 'Major', f: 'Faculty of Mathematics', fi: 'Pure Mathematics', co: 1 },
    { s: 'me', n: 'Mechanical Engineering (Bachelor of Applied Science - Honours)', t: 'Major', f: 'Faculty of Engineering', fi: 'Mechanical Engineering', co: 1 },
    { s: 'econ', n: 'Economics (Bachelor of Arts - Honours)', t: 'Major', f: 'Faculty of Arts', fi: 'Economics', co: 1, re: 1 },
    { s: 'hist', n: 'History (Bachelor of Arts - Honours)', t: 'Major', f: 'Faculty of Arts', fi: 'History', co: 1, re: 1 },
    { s: 'anth', n: 'Anthropology (Bachelor of Arts - Four-Year General)', t: 'Major', f: 'Faculty of Arts', fi: 'Anthropology', re: 1 },
    { s: 'afm', n: 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)', t: 'Major', f: 'Faculty of Arts', co: 1, seq: [{ label: '1', start: 'F', terms: ['1A', '1B', 'off', '2A'] }, { label: '2', start: 'F', terms: ['1A', '1B', 'WT', '2A'] }] },
  ];
  const got = PW.coopSequences(list);
  const show = (s) => got.get(s)?.map((q) => `${q.label}:${q.terms.join(',')}`);
  assert.deepEqual(show('cs'), ['Sequence 1:1A,1B,WT,2A,WT,2B', 'Sequence 2:1A,1B,WT,2A,2B,WT']);
  assert.deepEqual(show('bbacs'), ['Sequence 1:1A,1B,WT,2A,WT,2B', 'Sequence 2:1A,1B,WT,2A,2B,WT'], 'its own rows, not Computer Science’s');
  assert.deepEqual(show('pm'), ['Sequence 1:1A,1B,off,2A,WT,2B'], 'joint honours: the faculty’s “all other majors”');
  assert.deepEqual(show('me'), ['Stream 8X:1A,1B,WT,2A,WT,2B', 'Stream 4:1A,WT,1B,WT,2A,2B'], 'engineering charts list streams; “Mechanical” is Mechanical Engineering');
  assert.deepEqual(show('econ'), ['Co-op:1A,1B,off,2A,WT,2B']);
  assert.deepEqual(show('hist'), ['Co-op:1A,1B,off,2A,2B,WT'], 'the row for majors the other row leaves out');
  assert.equal(got.get('anth'), undefined, 'no co-op, no sequence');
  assert.deepEqual(show('afm'), ['Sequence 1:1A,1B,off,2A', 'Sequence 2:1A,1B,WT,2A'], 'its own chart');
});

test('pathways: what each open requirement could still take', () => {
  const prog = {
    s: 'ec',
    n: 'Economics',
    t: 'Major',
    req: [
      { h: 'Required Courses', r: [{ g: 'all', i: [{ r: 'all', c: ['ECON101', 'ECON102'] }, { t: 'Complete 2 ECON courses at the 300-level or above', nc: 2, subj: ['ECON'], min: 3 }, { r: 'not', c: ['ECON371'] }] }], l: [] },
      { h: 'List 1', r: [{ r: 'n', n: 2, c: ['ECON301', 'ECON302', 'ECON303'] }], l: [] },
      { h: 'Electives', r: [{ t: 'Complete 1 additional course from List 1.', nc: 1, pl: 1 }], l: [] },
    ],
  };
  const courses = { ECON101: ['A', 0.5, 0, 0, 0, [1, 1, 1]], ECON301: ['B', 0.5, 0, 0, 0, [1, 0, 0]], ECON302: ['C', 0.5, 0, 0, 0, [0, 0, 0]], ECON371: ['D', 0.5, 0, 0, 0, [1, 1, 1]], ECON450: ['E', 0.5, 0, 0, 0, [1, 1, 0]], ECON290: ['F', 0.5, 0, 0, 0, [1, 1, 1]], ECON399: ['G', 0.5, 0, 0, 0, [0, 0, 0], [], 1] };
  const planned = new Map([['ECON101', { units: 0.5 }], ['ECON303', { units: 0.5 }]]);
  const got = PE.pools(prog, planned, { courses });
  assert.deepEqual(got.map((x) => [x.where, x.label, x.left, x.codes, x.kind]), [
    ['Required Courses', 'All of these', 1, ['ECON102'], 'required'],
    // ECON 303 is kept for the list that names it (List 1), not taken first by the rule in words above it.
    ['Required Courses', 'Complete 2 ECON courses at the 300-level or above', 2, ['ECON301', 'ECON302', 'ECON450'], 'words'],
    ['List 1', '2 of these', 1, ['ECON301', 'ECON302'], 'choice'],
    ['Electives', 'Complete 1 additional course from List 1.', 1, ['ECON301', 'ECON302'], 'words'],
  ], 'ECON303 counts once, toward the first section’s words; ECON371 can’t count; a gone course is left out; "from List 1" is List 1 wherever it is');
  const f = PE.fillItems(prog, planned, { courses });
  assert.deepEqual(f.words.find((w) => w.key === 's2.0').cands, ['ECON301'], 'picking from a list: courses that have run lately');
  const term = { s: 'me', n: 'ME', t: 'Major', req: [{ h: '1B Term', r: [{ g: 'all', i: [{ r: 'all', c: ['ME101', 'ME115'] }, { t: 'Complete 1 approved elective', nc: 1, pl: 1 }] }], l: [] }] };
  assert.deepEqual(PE.pools(term, new Map(), { courses }).map((x) => x.label), ['All of these'], 'a term’s approved elective doesn’t draw from the courses that term requires');
});

test('pathways: grades in prerequisites, breadth and units by level', () => {
  const pre = [{ r: 'all', c: ['CS136'], mg: 60 }];
  assert.equal(PE.holds(pre, new Set(['CS136']), { grades: new Map([['CS136', 72]]) }), true);
  assert.equal(PE.holds(pre, new Set(['CS136']), { grades: new Map([['CS136', 55]]) }), false, '55% isn’t the 60% it asks for');
  assert.equal(PE.holds(pre, new Set(['CS136']), {}), true, 'no grade yet: assume it’ll be enough');
  assert.deepEqual(PE.why(pre, new Set(['CS136']), { grades: new Map([['CS136', 55]]) }).low, [{ code: 'CS136', need: 60, got: 55 }]);
  const ba = {
    s: 'ba',
    n: 'BA',
    t: 'Degree Requirements',
    req: [
      { h: 'Breadth Requirements', r: [{ t: 'Social Sciences', u: 1, subj: ['ANTH', 'ECON', 'PSYCH'], ms: 0.5 }, { t: 'Transdisciplinary', u: 0.5, subj: ['PACS'], of: 'art', nos: ['PD'] }], l: [] },
      { h: '200-level', only: { type: 'Honours', other: ['Liberal Studies'] }, r: [{ t: 'A minimum of 1.0 units at the 200-level or above', u: 1, min: 2, any: 1, ov: 1 }], l: [] },
      { h: '200-level', only: { type: 'Honours', major: 'Liberal Studies' }, r: [{ t: 'A minimum of 1.5 units at the 200-level or above', u: 1.5, min: 2, any: 1, ov: 1 }], l: [] },
    ],
  };
  const econ = { s: 'ec', n: 'Economics (Bachelor of Arts - Honours)', t: 'Major', fi: 'Economics' };
  const p = PE.forPlans(ba, [econ, ba]);
  assert.deepEqual(p.req.map((x) => Boolean(x.skip)), [false, false, true], 'the Liberal Studies line is for Liberal Studies');
  const planned = new Map(['ECON101', 'ECON102', 'PSYCH101', 'ECON201', 'PD1', 'MATH135'].map((c) => [c, { units: 0.5 }]));
  const ev = PE.evaluate(p, planned, { faculty: { MATH: 'mat', ECON: 'art', PD: 'mat' } });
  const rows = ev.rows.filter((r) => r.kind === 'units');
  assert.deepEqual(rows[0].got, ['ECON101', 'PSYCH101'], 'at most 0.5 units from one discipline');
  assert.deepEqual(rows[1].got, ['MATH135'], 'a course from another faculty counts; PD doesn’t');
  assert.deepEqual([rows[2].sum, rows[2].got], [0.5, ['ECON201']], 'the 200-level total counts courses other rules used');
  const f = PE.fillItems(p, new Map(), { courses: {} });
  assert.deepEqual(f.words.map((w) => [w.count, w.phs ?? w.ph]), [[2, ['ANTHXXX', 'ECONXXX']], [1, 'PACSXXX']], 'no placeholders for a total over other courses; a capped rule spreads over subjects');
  // Work terms: a PD course goes on one, one a term.
  const rows2 = [
    { kind: 'study', season: 'F', codes: [] },
    { kind: 'study', season: 'W', codes: [] },
    { kind: 'coop', season: 'S', codes: [] },
    { kind: 'study', season: 'F', codes: [] },
    { kind: 'coop', season: 'W', codes: [] },
  ];
  const res = PE.arrange(rows2, [{ code: 'PD1' }, { code: 'PD20' }, { code: 'CS135' }], { courses: {} });
  assert.deepEqual(Object.fromEntries(res.placed.map((x) => [x.code, x.row])), { CS135: 0, PD1: 2, PD20: 4 });
});

test('pathways: a section with named exceptions', () => {
  const secs = PW.compactSections([
    { heading: 'Additional Requirements', tree: [{ type: 'text', text: 'All Bachelor of Mathematics students, with the exceptions of Mathematical Studies and Mathematics/Chartered Professional Accountancy, must complete the following List A courses.' }], lists: [{ heading: 'List A', tree: [{ type: 'rule', lead: 'Complete 1 of the following:', courses: [{ code: 'MATH235' }, { code: 'MATH245' }] }], lists: [] }] },
    { heading: 'Communication', tree: [{ type: 'rule', lead: 'Complete 1 of the following:', courses: [{ code: 'ENGL109' }, { code: 'COMMST100' }] }], lists: [] },
  ]);
  assert.equal(secs[0].ex, 'Mathematical Studies and Mathematics/Chartered Professional Accountancy');
  assert.equal(secs[0].r[0].info, 1, 'the sentence is a note, not a box to tick');
  const deg = { s: 'bmath', n: 'Bachelor of Mathematics Degree Requirements', t: 'Degree Requirements', req: secs };
  const cpa = { s: 'cpa', n: 'Mathematics/Chartered Professional Accountancy (Bachelor of Mathematics - Honours)', t: 'Major', fi: 'Mathematics/Chartered Professional Accountancy' };
  const pm = { s: 'pm', n: 'Pure Mathematics (Bachelor of Mathematics - Honours)', t: 'Major', fi: 'Pure Mathematics' };
  const mathJ = { s: 'mj', n: 'Mathematics (Joint Honours)', t: 'Major', fi: 'Mathematics' };
  const asCpa = PE.forPlans(deg, [cpa, deg]);
  assert.equal(asCpa.req.length, 2, 'sections keep their places');
  assert.deepEqual(asCpa.req[0].r, [{ t: 'Not required for Mathematics/Chartered Professional Accountancy students.', info: 1 }]);
  assert.deepEqual([PE.evaluate(asCpa, new Map()).need, PE.fillItems(asCpa, new Map()).picks.length], [1, 1], 'only the communication course is left');
  assert.equal(PE.forPlans(deg, [pm, deg]), deg);
  assert.equal(PE.forPlans(deg, [mathJ, deg]), deg, '“Mathematics” alone isn’t Mathematics/Chartered Professional Accountancy');
});

test('pathways: filling in a plan, and where its courses go', () => {
  const prog = {
    s: 'me',
    n: 'Mechanical',
    t: 'Major',
    req: [
      { h: '1A Term', r: [{ r: 'all', c: ['MATH115', 'ME100'] }], l: [] },
      { h: '1B Term', r: [{ g: 'all', i: [{ r: 'all', c: ['ME101'] }, { t: 'Complete 1 approved elective', nc: 1, pl: 1 }] }], l: [] },
      { h: 'Required Courses', r: [{ g: 'all', i: [{ r: 'n', n: 1, c: ['MATH135', 'MATH145'] }, { r: 'n', n: 2, c: ['ME321', 'ME322'] }, { g: 'n', n: 1, i: [{ r: 'n', n: 1, c: ['CS114', 'CS116'] }, { r: 'all', c: ['CS136', 'CS136L'] }] }, { t: 'Complete 2 additional ME courses at the 300-level', nc: 2, subj: ['ME'], min: 3 }] }], l: [] },
      { h: 'Technical Electives List', r: [{ t: 'Complete a total of 6 Technical Electives.', nc: 6, pl: 1 }], l: [{ h: 'List 1', r: [{ r: 'n', n: 4, c: ['ME423', 'ME435', 'ME436', 'ME452', 'ME456'] }], l: [] }] },
    ],
  };
  const courses = { ME340: ['Heat', 0.5, 0, 0, 0, [1, 1, 0]], ME354: ['Fluids', 0.5, 0, 0, 0, [1, 0, 0]], ME200A: ['Seminar', 0.5, 0, 0, 0, [0, 0, 0]], ME321: ['Gone', 0.5, 0, 0, 0, [1, 1, 1], [], 1] };
  const f = PE.fillItems(prog, new Map([['MATH145', { units: 0.5 }], ['ME100', { units: 0.5 }]]), { courses });
  assert.deepEqual(f.must, [{ code: 'MATH115', at: '1A' }, { code: 'ME101', at: '1B' }, { code: 'ME321', at: null }, { code: 'ME322', at: null }], 'planned ones and met choices are left out; 2 of 2 is all');
  assert.deepEqual(f.picks.map((p) => [p.n, p.options.map((o) => o.codes.join('+'))]), [[1, ['CS114', 'CS116', 'CS136+CS136L']], [4, ['ME423', 'ME435', 'ME436', 'ME452', 'ME456']]]);
  assert.deepEqual(f.words.map((w) => [w.count, w.ph, w.at]), [[1, 'ELECTIVE', '1B'], [2, 'ME3XX', null], [2, 'ELECTIVE', null]], 'a total of 6 technical electives is 4 from List 1 and 2 more');
  assert.deepEqual(f.words[1].cands, ['ME340', 'ME354'], 'courses that fit and have run lately, not gone ones');

  // A regular four years from Fall 2026: Fall and Winter study terms, Spring off.
  const rows = [];
  let t = '1269';
  for (let i = 0; i < 12; i++) {
    rows.push({ kind: PE.seasonOf(t) === 'S' ? 'off' : 'study', season: PE.seasonOf(t), codes: [] });
    t = PE.nextTerm(t);
  }
  rows[0].codes = ['ECON101'];
  const C = {
    MATH135: ['Algebra', 0.5, 0, 0, 0, [1, 1, 1]],
    MATH136: ['Linear Algebra', 0.5, [{ r: 'n', n: 1, c: ['MATH135', 'MATH145'] }], 0, 0, [1, 1, 1]],
    MATH239: ['Combinatorics', 0.5, [{ g: 'all', i: [{ r: 'all', c: ['MATH136'] }, { t: 'level', lv: '2A' }] }], 0, 0, [1, 1, 1]],
    CS136: ['Elementary Algorithm Design', 0.5, [{ r: 'n', n: 1, c: ['CS135', 'CS145'] }], 0, 0, [1, 1, 1]],
    CS136L: ['Tools', 0.25, 0, [{ r: 'all', c: ['CS136'] }], 0, [1, 1, 1]],
    STAT231: ['Statistics', 0.5, [{ r: 'all', c: ['STAT230'] }], 0, 0, [0, 1, 0]],
    STAT230: ['Probability', 0.5, 0, 0, 0, [1, 1, 1]],
  };
  const want = ['MATH239', 'CS136L', 'MATH136', 'STAT231', 'MATH135', 'CS136', 'PMATH4XX', 'ELECTIVE', 'STAT230'].map((code) => ({ code })).concat([{ code: 'ME100', at: '1B' }]);
  const res = PE.arrange(rows, want, { courses: C, load: 3 });
  const where = Object.fromEntries(res.placed.map((p) => [p.code, PE.levels(rows)[p.row]]));
  // A lab (a quarter unit) rides along with its lecture: a term's load is its courses of half a unit or more.
  assert.deepEqual(where, { ME100: '1B', MATH135: '1A', CS136: '1A', MATH136: '1B', CS136L: '1A', MATH239: '2A', STAT230: '2A', STAT231: '2B', ELECTIVE: '1B', PMATH4XX: '4A' });
  assert.deepEqual(res.left, []);
  // No overload where a faculty gives none (caps: 1A at 2 here), whatever the load asked for; and a credit held
  // before 1A (had) meets a prerequisite: MATH 136 can go in 1A.
  const capped = PE.arrange(rows, want.filter((w) => w.code !== 'MATH135'), { courses: C, load: 3, caps: new Map([[0, 2]]), had: ['MATH135'] });
  const at = Object.fromEntries(capped.placed.map((p) => [p.code, PE.levels(rows)[p.row]]));
  assert.equal(rows[0].codes.length + capped.placed.filter((p) => p.row === 0 && C[p.code]?.[1] !== 0.25).length, 2, '1A stops at its cap');
  assert.equal(at.MATH136, '1A', JSON.stringify(at));
  const afm = { s: 'afm', n: 'AFM', t: 'Major', tu: 3, req: [{ h: '', r: [{ r: 'all', c: ['AFM101', 'AFM102'] }], l: [] }] };
  const deg = { ...afm, tu: 20 };
  const some = new Map(['AFM101', 'ECON101', 'ELECTIVE'].map((c) => [c, { units: 0.5 }]));
  assert.deepEqual([PE.evaluate(afm, some).need, PE.evaluate(afm, some).have], [6, 2], 'a major’s own total (3.0 units) counts only its courses, and an Elective standing in for one');
  assert.deepEqual([PE.evaluate(afm, new Map([['AFM101', {}], ['ECON101', {}], ['AFM273', {}]])).have, PE.evaluate(afm, new Map([['AFM101', {}], ['ECON101', {}]])).have], [2, 1], 'another AFM course is one of its own; ECON 101 isn’t');
  const whole = PE.evaluate(deg, some);
  assert.deepEqual([whole.need, whole.have, whole.used.has('ECON101')], [40, 3, false], 'a whole degree’s total (20.0 units) counts every other course, without using it');
  assert.deepEqual(PE.fillItems(deg, some).words.map((w) => [w.key, w.count, w.ph]), [['total', 36, 'ELECTIVE']], 'AFM102 is named; 36 more make 40');
  const later = PE.arrange(rows, [{ code: 'MATH135' }, { code: 'ME100', at: '1A' }], { courses: C, from: 3 });
  assert.deepEqual(later.placed.map((p) => PE.levels(rows)[p.row]), ['2A', '2A'], 'nothing goes before the term it fills from');
});

test('pathways: minimum averages, breadth tables and units by level from the calendar’s prose', async () => {
  const { averages, degreeProse } = await import('./lib/pathways.mjs');
  const strip = (list) => list.map(({ t, ...a }) => a);
  assert.deepEqual(strip(averages('<p>A minimum cumulative overall average of 60.0%. A minimum cumulative major average of 70.0%: all math courses.</p>')), [
    { k: 'overall', min: 60 },
    { k: 'fac', min: 70, fac: 'mat', label: 'major' },
  ]);
  assert.deepEqual(strip(averages('<p>A minimum cumulative major average of 60.0% in two or more of the following courses: CS136, CS138; CS240-299; AMATH242.</p>')), [{ k: 'codes', min: 60, c: ['CS136', 'CS138', 'AMATH242'], rg: [['CS', 240, 299]], n: 2, label: 'major' }]);
  assert.deepEqual(strip(averages('<p>A minimum average of 60.0% in the specialization courses.</p><p>A minimum term average of 60.0%.</p>')), [
    { k: 'plan', min: 60, label: 'specialization' },
    { k: 'term', min: 60 },
  ]);
  assert.deepEqual(strip(averages('<p>A minimum cumulative Computer Science average of 60.0%.</p>')), [{ k: 'subj', min: 60, subj: ['CS'] }]);
  const html = `<p>Three-Year General degrees: Complete 15.0 units, with a minimum of 8.0 units at the 200-level or above.</p>
<p>Honours degrees:</p><p>Liberal Studies major: A minimum of 12.5 units must be at the 200-level or above.</p><p>All other Arts majors: A minimum of 8.0 units must be at the 200-level or above.</p>
<table><tr><th>Requirement</th><th>Units Required</th><th>Subject Codes</th></tr>
<tr><td>Humanities</td><td>1.0 unit</td><td>CLAS, ENGL, HIST</td></tr>
<tr><td>Social Sciences</td><td>2.0 units</td><td>ECON, PSYCH, SOC</td></tr>
<tr><td>Transdisciplinary Studies</td><td>0.5 units</td><td>ARTS, PACS. Also any course taken in another University of Waterloo faculty.</td></tr></table>
<p>No more than 1.0 unit in the same discipline may count towards the Social Sciences requirement.</p>
<p>Arts First courses (ARTS160 and ARTS160E) do not fulfil any of the breadth requirements. Professional Development (PD) courses do not fulfil any of the breadth requirements.</p>`;
  const secs = degreeProse(html, 'art');
  // Each faculty's communication requirement, as its degree says it.
  const comm = (t) => degreeProse(`<h2>Undergraduate Communication Requirement</h2><p>${t}</p>`, 'art').find((s) => /Communication/.test(s.h))?.r ?? null;
  assert.deepEqual(comm('All Bachelor of Arts students must meet the Undergraduate Communication Requirement by successfully completing an Arts First course, either ARTS160 or ARTS160E. The Arts First program fosters …'), [{ r: 'n', n: 1, c: ['ARTS160', 'ARTS160E'] }]);
  assert.deepEqual(comm('All Bachelor of Arts students must meet the Undergraduate Communication Requirement by successfully completing Arts First courses, ARTS130 and ARTS140.'), [{ r: 'all', c: ['ARTS130', 'ARTS140'] }], '2024–25: both');
  assert.deepEqual(comm('Students are required to complete one course to meet the Undergraduate Communication Requirement: HEALTH107'), [{ r: 'all', c: ['HEALTH107'] }]);
  assert.deepEqual(comm('Students are required to complete one course to meet the Undergraduate Communication Requirement: COMMST193/ENGL193'), [{ r: 'n', n: 1, c: ['COMMST193', 'ENGL193'] }]);
  assert.deepEqual(comm('Students working towards a Bachelor of Environmental Studies are required to complete ENVS131, with a grade of 60% or higher.'), [{ r: 'all', c: ['ENVS131'] }]);
  assert.equal(comm('The Arts Undergraduate Communication Requirement courses (ARTS160 or ARTS160E) do not fulfil any of the breadth requirements.'), null);
  assert.deepEqual(secs.filter((s) => s.only).map((s) => [s.only, s.r[0].u]), [
    [{ type: 'Three-Year General' }, 8],
    [{ type: 'Honours', major: 'Liberal Studies' }, 12.5],
    [{ type: 'Honours', other: ['Liberal Studies'] }, 8],
  ]);
  const br = secs.find((s) => s.h === 'Breadth Requirements').r;
  assert.deepEqual(br.map((r) => [r.u, r.subj, r.ms ?? null, r.of ?? null]), [
    [1, ['CLAS', 'ENGL', 'HIST'], null, null],
    [2, ['ECON', 'PSYCH', 'SOC'], 1, null],
    [0.5, ['ARTS', 'PACS'], null, 'art'],
  ]);
  assert.deepEqual([br[0].no, br[0].nos], [['ARTS160', 'ARTS160E'], ['PD']]);
});

test('search: words, stems and pairs, the same at build time and in the browser', async () => {
  const { stem, terms } = await import('../site/search/text.js');
  // Porter's own examples.
  for (const [w, s] of Object.entries({ caresses: 'caress', ponies: 'poni', agreed: 'agre', motoring: 'motor', hopping: 'hop', relational: 'relat', conditional: 'condit', vietnamization: 'vietnam', electrical: 'electr', adjustment: 'adjust', controll: 'control', networks: 'network', learning: 'learn' })) assert.equal(stem(w), s, w);
  assert.deepEqual(terms('Red-black trees, and C++. CS 135 in 2026!'), ['red', 'black', 'red black', 'tree', 'black tree', 'cplusplu', 'cs']);
});

test('search: an index from a few courses ranks by words, pairs and what courses are about', async () => {
  const { searchIndex, searchDocs } = await import('./lib/search.mjs');
  const { queryTerms, rank, loadVec, respell } = await import('../site/search/rank.js');
  const { shardOf } = await import('../site/search/text.js');
  const course = (code, title, description, subjectName) => [code, { cat: { level: 'ug' }, course: { title, description, subject: /^[A-Z]+/.exec(code)[0], subjectName } }];
  const topics = ['graph algorithms shortest paths greedy', 'linear algebra matrices eigenvalues vectors', 'latin grammar roman authors translation', 'fourier series transforms signals', 'game theory strategic equilibrium auctions'];
  const list = [];
  topics.forEach((t, k) => {
    for (let i = 0; i < 6; i++) list.push(course(`S${k}X${100 + i}`, `${t.split(' ').slice(0, 2).join(' ')} ${i}`, `This course covers ${t}. ${t.split(' ').reverse().join(' ')} and more on ${t.split(' ')[i % 4]}.`, `Subject ${k}`));
  });
  list.push(course('CS341', 'Algorithms', 'Dynamic programming, greedy algorithms, graph algorithms and shortest paths.', 'Computer Science'));
  const docs = searchDocs({ primary: new Map(list), reddit: new Map([['CS341', [{ title: 'CS 341 tips', text: 'dynamic programming is the hardest part' }]]]) });
  const { files } = searchIndex(docs);
  const get = (p) => JSON.parse(files.find(([f]) => f === p)[1]);
  const d = get('search/docs.json');
  const vec = loadVec(get('search/vec.json'));
  const ask = (q) => {
    const qt = queryTerms(q);
    const entries = new Map([...qt.words, ...qt.pairs].map((x) => [x.t, get(`search/t/${shardOf(x.t)}.json`)[x.t]]));
    return rank(qt, entries, d, vec);
  };
  const top = ask('dynamic programming');
  assert.equal(d.codes[top.results[0].i], 'CS341');
  assert.ok(top.results[0].mask & 4 && top.results[0].mask & 16, 'matched in its description and on Reddit');
  assert.ok(ask('eigenvalues').results.slice(0, 6).every((x) => d.codes[x.i].startsWith('S1')));
  assert.equal(respell('eigenvaleus', get('search/vocab.json'))?.[0], 'eigenvalues');
  // Every course's fit for a goal, 0 to 1, for Pathways.
  const { relevance } = await import('../site/search/rank.js');
  const qt = queryTerms('latin translation');
  const fit = relevance(qt, new Map([...qt.words, ...qt.pairs].map((x) => [x.t, get(`search/t/${shardOf(x.t)}.json`)[x.t]])), d, vec);
  const best = [...fit].sort((a, b) => b[1] - a[1]);
  assert.equal(best[0][1], 1);
  assert.ok(best.slice(0, 6).every(([c]) => c.startsWith('S2')), 'the Latin courses fit best');
  assert.ok((fit.get('CS341') ?? 0) < 0.3);
});

test('pathways: finding a plan the way people say it', () => {
  const plan = (s, n, t, subjects = [], c = n) => ({ s, n, t, c, req: [{ h: 'Required', r: [{ r: 'all', c: subjects.flatMap((x) => [`${x}101`, `${x}102`, `${x}201`]) }], l: [] }] });
  const plans = [
    plan('cpa', 'Mathematics/Chartered Professional Accountancy (Bachelor of Mathematics - Honours)', 'Major', ['AFM', 'MATH']),
    plan('cpa-fin', 'Finance Specialization (Mathematics/Chartered Professional Accountancy)', 'Specialization', ['AFM'], 'CPA-Finance Specialization'),
    plan('cs', 'Computer Science (Bachelor of Computer Science - Honours)', 'Major', ['CS']),
    plan('clas', 'Classical Studies (Bachelor of Arts - Honours)', 'Major', ['CLAS']),
    plan('syde', 'Systems Design Engineering (Bachelor of Applied Science - Honours)', 'Major', ['SYDE']),
    plan('co', 'Combinatorics and Optimization (Bachelor of Mathematics - Honours)', 'Major', ['CO']),
    plan('mech', 'Mechanical Engineering (Bachelor of Applied Science - Honours)', 'Major', ['ME']),
    plan('medchem', 'Medicinal Chemistry (Bachelor of Science - Honours)', 'Major', ['CHEM']),
  ];
  const find = (q) =>
    plans
      .map((p) => [p.s, PE.planScore(p, PE.planTokens(q))])
      .filter(([, x]) => x > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([s]) => s);
  assert.equal(find('math/cpa')[0], 'cpa', 'a slash between words, initials for the rest');
  assert.deepEqual(find('math cpa').slice(0, 2), ['cpa', 'cpa-fin']);
  assert.deepEqual(find('chartered').sort(), ['cpa', 'cpa-fin']);
  assert.equal(find('cs')[0], 'cs', 'CS courses make it Computer Science before Classical Studies');
  assert.ok(find('cs').includes('clas'));
  assert.equal(find('syde')[0], 'syde');
  assert.equal(find('c&o')[0], 'co');
  assert.equal(find('mech')[0], 'mech', 'a word’s start before pieces of two words (Medicinal CHemistry)');
  assert.deepEqual(find('zzz'), []);
});

test('planner: the term’s dates and final exams from Open Data, in the calendar file', async () => {
  const { termDates, termExams, examDate, examTime, examMinutes } = await import('./lib/planner.mjs');
  const row = (name, type, details, extra = {}) => ({ name, importantDateType: type, description: extra.d ?? '', audiences: extra.a ?? ['Undergraduate students'], details: details.map(([termName, startDate, endDate = null]) => ({ termName, startDate: `${startDate}T00:00:00`, endDate: endDate && `${endDate}T00:00:00` })) });
  const all = [
    row('Classes begin', 'Academic', [['Winter 2027', '2027-01-06']]),
    row('Family Day', 'University closure', [['Winter 2027', '2027-02-15']]),
    row('Reading Week', 'Academic', [['Winter 2027', '2027-02-13', '2027-02-21']]),
    row('Good Friday', 'University closure', [['Winter 2027', '2027-03-26']]),
    row('Make-up day for Good Friday', 'Academic', [['Winter 2027', '2027-04-06']], { d: '<p>The loss of a Friday class on March 26 will be made up by following a  <strong>Friday schedule</strong>  on Tuesday, April 6.</p>' }),
    row('Final examinations begin', 'Academic', [['Winter 2027', '2027-04-09']]),
    row('Final examinations end', 'Academic', [['Winter 2027', '2027-04-23']]),
    row('Drop with WD ends', 'Academic', [['Winter 2027', '2027-03-19']]),
    row('Convocation - spring 2027', 'Event', [['Winter 2027', '2027-06-10']]),
    row('Thesis deadline', 'Academic', [['Winter 2027', '2027-04-01']], { a: ['Graduate students'] }),
    row('Thanksgiving Day', 'University closure', [['Fall 2026', '2026-10-12']]),
  ];
  const dates = termDates(all, '1271');
  assert.deepEqual(dates, [
    ['Classes begin', '', '2027-01-06', '2027-01-06', ''],
    ['Reading Week', 'off', '2027-02-13', '2027-02-21', ''],
    ['Family Day', 'off', '2027-02-15', '2027-02-15', ''],
    ['Drop with WD ends', '', '2027-03-19', '2027-03-19', ''],
    ['Good Friday', 'off', '2027-03-26', '2027-03-26', ''],
    ['Make-up day for Good Friday', 'makeup', '2027-04-06', '2027-04-06', '4'],
    ['Final examinations', 'exam', '2027-04-09', '2027-04-23', ''],
  ], 'this term’s, for undergraduates, not convocation; the exam period is one row');
  assert.deepEqual([examDate('2027-04-12T00:00:00'), examDate('4/12/2027'), examDate('Monday, April 12, 2027'), examDate('TBA')], ['2027-04-12', '2027-04-12', '2027-04-12', null]);
  assert.deepEqual([examTime('09:00:00'), examTime('7:30 PM'), examTime('12:30 PM'), examTime('')], [540, 1170, 750, null]);
  assert.deepEqual([examMinutes('02:30:00'), examMinutes('150'), examMinutes('2.5 hours'), examMinutes('')], [150, 150, 150, null]);
  const exams = termExams([
    { examDisplayName: 'CS 136', sections: '001,002', examWindowStartDate: '2027-04-12T00:00:00', examWindowStartTime: '09:00:00', examDuration: '02:30:00', location: 'PAC', isOnlineDescription: 'In person' },
    { examDisplayName: 'CS 136', sections: '003', examWindowStartDate: '2027-04-13T00:00:00', examWindowStartTime: '19:30:00', examDuration: '150', location: 'TBA' },
    { examDisplayName: 'MATH 138', sections: null, examWindowStartDate: 'April 20, 2027', examWindowStartTime: null, examDuration: null, location: '', notes: 'Online' },
    { examDisplayName: 'ECON 101', sections: '001', examWindowStartDate: null, notes: 'See instructor' },
  ]);
  assert.deepEqual(exams, {
    CS136: [
      [['001', '002'], '2027-04-12', 540, 150, 'PAC', ''],
      [['003'], '2027-04-13', 1170, 150, 'TBA', ''],
    ],
    MATH138: [[null, '2027-04-20', null, null, '', 'Online']],
  });
  // The calendar file: Monday-Wednesday-Friday CS 136 lecture 001, and a Tuesday-Thursday course.
  const entries = {
    CS136: ['', [lec('001', 1, 5001, MWF, 510, 560), lec('003', 3, 5003, MWF, 630, 680)]],
    MATH138: ['', [lec('001', 1, 6001, TTh, 690, 760)]],
  };
  const built = Object.entries(entries).map(([k, v]) => P.buildCourse(k, v, TERM, P.DEFAULTS));
  const picks = [
    { code: 'CS136', comp: 'LEC', opt: built[0].opts.LEC.find((o) => o.section.sec === '001') },
    { code: 'MATH138', comp: 'LEC', opt: built[1].opts.LEC[0] },
  ];
  const plain = icsFile(picks, 'Winter 2027', { dayBit: P.dayBit });
  assert.doesNotMatch(plain.text, /EXDATE/, 'without dates, as before');
  const res = icsFile(picks, 'Winter 2027', { dayBit: P.dayBit, dates, exams, withDates: true });
  const ev = res.text.split('BEGIN:VEVENT').slice(1);
  const cs = ev.find((e) => /SUMMARY:CS 136 LEC 001/.test(e) && /RRULE/.test(e));
  // Days off on Monday, Wednesday or Friday in its weeks: Reading Week's three, Family Day (also in it), Good Friday.
  assert.match(cs, /EXDATE;TZID=America\/Toronto:20270215T083000,20270217T083000,20270219T083000,20270326T083000\r\n/);
  const math = ev.find((e) => /SUMMARY:MATH 138 LEC 001/.test(e) && /RRULE/.test(e));
  assert.match(math, /EXDATE;TZID=America\/Toronto:20270216T113000,20270218T113000,20270406T113000\r\n/, 'Tuesday April 6 follows a Friday schedule: no Tuesday class');
  assert.ok(ev.some((e) => /SUMMARY:CS 136 LEC 001/.test(e) && /DTSTART;TZID=America\/Toronto:20270406T083000/.test(e) && !/RRULE/.test(e)), 'the Friday class meets on the make-up day');
  assert.match(res.text, /SUMMARY:CS 136 final exam\r\nDTSTART;TZID=America\/Toronto:20270412T090000\r\nDTEND;TZID=America\/Toronto:20270412T113000\r\nLOCATION:PAC/, 'lecture 001’s exam, not 003’s');
  assert.doesNotMatch(res.text, /20270413T193000/);
  assert.match(res.text, /SUMMARY:MATH 138 final exam\r\nDTSTART;VALUE=DATE:20270420\r\nDTEND;VALUE=DATE:20270421/, 'a day with no time: an all-day event');
  assert.match(res.text, /SUMMARY:Final examinations\r\nDTSTART;VALUE=DATE:20270409\r\nDTEND;VALUE=DATE:20270424\r\nTRANSP:TRANSPARENT/);
  assert.deepEqual([res.exams, res.dates, res.off], [2, 7, true]);
  assert.equal(icsFile(picks, 'Winter 2027', { dayBit: P.dayBit, dates, exams, withDates: false }).dates, 0, 'term dates only when asked for');
  const file = plannerData('1271', { CS136: [{ comp: 'LEC', sec: '001', meets: [{ days: 'MWF', start: '08:30', end: '09:20', from: '2027-01-06', to: '2027-04-06' }] }] }, { dates, exams });
  assert.deepEqual([file.d.length, Object.keys(file.x)], [7, ['CS136']], 'exams only for courses in the file');
});

// The saved calendars, read once for the tests that need them.
let archived = null;
const archiveYears = () => (archived ??= import('./lib/archiveprograms.mjs').then((m) => m.loadArchivePrograms(new URL('../data/archive-programs', import.meta.url).pathname)));

test('archive programs: a page’s own part, without the site around it', async () => {
  const { mainPart } = await import('./lib/archiveprograms.mjs');
  const html = '<html><head><script>x()</script></head><body><div>Menu</div><h1>Mathematical Optimization</h1><!-- note --><h2>Degree Requirements</h2><ul><li>One of <ul><li>MATH 237</li></ul></li></ul><p>Office of the Registrar<br />University of Waterloo<br />200 University Avenue West</p></body></html>';
  assert.equal(mainPart(html), '<h1>Mathematical Optimization</h1><h2>Degree Requirements</h2><ul><li>One of <ul><li>MATH 237</li></ul></li></ul><p>');
});

test('archive programs: lines and lists of the older calendars as rules', async () => {
  const { lineNodes, listNodes, wordsRule, proseRules } = await import('./lib/archiveprograms.mjs');
  const { parseHtml, find } = await import('./lib/requisites.mjs');
  const list = (html) => listNodes(find(parseHtml(html), (n) => n.tag === 'ul' || n.tag === 'ol'));
  // Lines: counts before courses, cross-listed courses, ranges with a course, labels, "either … or".
  assert.deepEqual(lineNodes('one of ECON 406, ECON 407'), [{ r: 'n', n: 1, c: ['ECON406', 'ECON407'] }]);
  assert.deepEqual(lineNodes('GERON 201/HLTH 201'), [{ r: 'n', n: 1, c: ['GERON201', 'HLTH201'] }]);
  assert.deepEqual(lineNodes('CO 342, 351, 353'), [{ r: 'all', c: ['CO342'] }, { r: 'all', c: ['CO351'] }, { r: 'all', c: ['CO353'] }]);
  assert.deepEqual(lineNodes('Four additional courses from CS 200-CS 299, CS 300-CS 398, COMM 432')[0].rg, [['CS', 200, 299], ['CS', 300, 398], ['COMM', 432, 432]]);
  assert.deepEqual(lineNodes('Criticism: ENGL 251'), [{ r: 'all', c: ['ENGL251'] }]);
  assert.deepEqual(lineNodes('Literatures Romantic to Modern: two of ENGL 313, ENGL 325, ENGL 342'), [{ r: 'n', n: 2, c: ['ENGL313', 'ENGL325', 'ENGL342'] }]);
  assert.deepEqual(lineNodes('either a medieval HIST 450 or two of HIST 421 and/or HIST 422'), [{ g: 'n', n: 1, i: [{ r: 'all', c: ['HIST450'] }, { r: 'n', n: 2, c: ['HIST421', 'HIST422'] }] }]);
  assert.deepEqual(lineNodes('1.5 units at the 400-level from HIST 421, HIST 422, HIST 450'), [{ r: 'n', n: 3, c: ['HIST421', 'HIST422', 'HIST450'] }]);
  assert.deepEqual(lineNodes('(0.5 unit) fourth-year seminar course: HLTH 421, HLTH 427, HLTH 430'), [{ r: 'n', n: 1, c: ['HLTH421', 'HLTH427', 'HLTH430'] }]);
  assert.deepEqual(lineNodes('FR 192B, FR 251, and one other course taught in French at the 200-level or above.').at(-1), { t: 'one other course taught in French at the 200-level or above.', nc: 1, min: 2 });
  assert.deepEqual(lineNodes('Successful completion of 20 academic course units with a minimum cumulative overall average of 60%.'), [{ tu: 20 }]);
  // Words: units of a subject at a level, any subject, a category of subjects; what the grid can't count is ticked.
  assert.deepEqual(wordsRule('1.0 BIOL elective unit, 400-level'), { t: '1.0 BIOL elective unit, 400-level', u: 1, subj: ['BIOL'], min: 4 });
  assert.equal(wordsRule('8.0 units: Elective').any, 1);
  assert.equal(wordsRule('5.5 units chosen from any subject, with a maximum of 1.5 lab units').any, 1);
  assert.deepEqual(wordsRule('A fine or performing arts course: FINE, MUSIC, THPERF'), { t: 'A fine or performing arts course: FINE, MUSIC, THPERF', nc: 1, subj: ['FINE', 'MUSIC', 'THPERF'] });
  assert.deepEqual(wordsRule('four 300-level HIST courses'), { t: 'four 300-level HIST courses', nc: 4, subj: ['HIST'], min: 3, max: 3 });
  // Computer Science's depth requirement, either way of meeting it, is checked (pathways' hints).
  assert.deepEqual(wordsRule('1.5 units with the same subject forming a prerequisite chain of length three'), { t: '1.5 units with the same subject forming a prerequisite chain of length three', u: 1.5, dp: 'chain', ov: 1 });
  assert.deepEqual(wordsRule('1.5 units with the same subject, including at least 0.5 unit at 300-level or higher'), { t: '1.5 units with the same subject, including at least 0.5 unit at 300-level or higher', u: 1.5, dp: 'level', du: 0.5, min: 3, ov: 1 });
  // Lists: an item's courses stay together, "X, or" items are alternatives, "one course in each of three fields".
  assert.deepEqual(list('<ul><li>One of <ul><li>CS 116</li><li>CS 136 and CS 136L</li></ul></li></ul>'), [{ g: 'n', n: 1, i: [{ r: 'all', c: ['CS116'] }, { r: 'all', c: ['CS136', 'CS136L'] }] }]);
  assert.deepEqual(list('<ul><li>One of <ul><li>CS 115</li><li>CS 135</li></ul></li><li>All of <ul><li>CS 240</li><li>CS 241</li></ul></li></ul>'), [{ r: 'n', n: 1, c: ['CS115', 'CS135'] }, { r: 'all', c: ['CS240', 'CS241'] }]);
  assert.deepEqual(list('<ul><li>1.5 units with the same subject, including at least 0.5 unit at 300-level or higher, <b>or</b></li><li>1.5 units with the same subject forming a prerequisite chain of length three</li></ul>')[0].g, 'n');
  const fields = list('<ul><li>one course in each of three fields: <ul><li>Canadian: HIST 253, HIST 254</li><li>American: HIST 257, HIST 258</li><li>European: HIST 260/MEDVL 260, HIST 262</li><li>International: HIST 268</li></ul></li></ul>');
  assert.deepEqual(fields, [{ g: 'n', n: 3, i: [{ r: 'n', n: 1, c: ['HIST253', 'HIST254'] }, { r: 'n', n: 1, c: ['HIST257', 'HIST258'] }, { r: 'n', n: 1, c: ['HIST260', 'MEDVL260', 'HIST262'] }, { r: 'n', n: 1, c: ['HIST268'] }] }]);
  // "Recreation courses (minimum of 10.5 units):" adds up what's under it; "four of the following categories".
  const rec = list('<ol><li>Recreation courses (minimum of 10.5 units): <ul><li>Required recreation courses (1.0 unit): REC 100, REC 101</li><li>Recreation elective courses (minimum of 6.5 units): Any additional REC courses</li></ul></li><li>Restricted elective courses (2.0 units): Students must complete a total of four courses from the following 12 subject categories. <ul><li>An English course: ENGL</li><li>A sociology course: SOC</li></ul></li></ol>');
  assert.deepEqual(rec[0], { r: 'all', c: ['REC100', 'REC101'] });
  assert.deepEqual(rec[1], { t: 'Recreation elective courses (minimum of 6.5 units): Any additional REC courses', u: 6.5, subj: ['REC'] });
  assert.equal(rec[2].g, 'n');
  assert.equal(rec[2].n, 4);
  // Lines of courses under "n of" are choices; a list of approved courses is a list others draw on.
  assert.deepEqual(list('<ul><li>four approved language courses (all in one language): <ul><li>ASL 101R, ASL 102R, ASL 201R</li><li>DUTCH 101, DUTCH 102, DUTCH 201</li></ul></li></ul>'), [{ r: 'n', n: 4, c: ['ASL101R', 'ASL102R', 'ASL201R', 'DUTCH101', 'DUTCH102', 'DUTCH201'] }]);
  assert.deepEqual(list('<ul><li>list of Medieval Studies approved courses: <ol><li>English: ENGL 200A, ENGL 208H</li><li>Latin: LAT 101, LAT 102</li></ol></li></ul>'), [{ r: 'list', c: ['ENGL200A', 'ENGL208H', 'LAT101', 'LAT102'] }]);
  // A plan in words.
  const subjects = new Map([['philosophy', 'PHIL'], ['classical studies', 'CLAS'], ['greek', 'GRK'], ['latin', 'LAT']]);
  assert.deepEqual(proseRules('Students may pursue a minor. The Classical Studies Minor requires successful completion of a minimum of four academic course units (eight courses) in Classical Studies, Greek, or Latin with a minimum cumulative minor average of 65%.', subjects), [{ t: 'The Classical Studies Minor requires successful completion of a minimum of four academic course units (eight courses) in Classical Studies, Greek, or Latin.', u: 4, subj: ['CLAS', 'GRK', 'LAT'] }]);
  assert.deepEqual(proseRules('The Option consists of seven courses selected from specified lists.'), [{ t: 'The Option consists of seven courses selected from specified lists.' }]);
});

test('archive programs: pages become plans with the later calendars’ names', async () => {
  const { archivePrograms, pageSections, readArchivePage } = await import('./lib/archiveprograms.mjs');
  const page = (path, title, content, section = '') => ({ url: `https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2022-2023/page/${path}.html`, html: `<span id="ctl00_contentMain_lblPageTitle">${title}</span><span id="ctl00_contentMain_lblBottomTitle">${section}</span><span id="ctl00_contentMain_lblContent">${content}</span>` });
  const econ = page(
    'ARTS-Honours-Economics',
    'Honours Economics',
    '<p>Continuation in this academic plan requires a minimum cumulative overall average of 60%.</p><ol><li>Economics plan-level requirements: <ul><li>a minimum cumulative Economics major average of 70%</li><li>at least eight academic course units (16 courses) in Economics, including: <ul><li>ECON 101, ECON 102, ECON 201</li><li>one of ECON 406, ECON 407</li><li>five additional ECON courses at the 300-level or above</li></ul></li></ul></li></ol><h3>Notes</h3><ol><li>ECON 201 is recommended: ECON 999</li></ol><h3>Intensive Specialization</h3><p>Students must achieve a minimum cumulative Economics major average of 75%.</p><ul><li>Successful completion of two additional courses from: <ul><li>ECON 421</li><li>ECON 472</li><li>ECON 491</li></ul></li></ul>',
  );
  const me = page(
    'ENG-Mechanical-Engineering',
    'Mechanical Engineering',
    '<h4>Credit Courses</h4><ul><li>ME 201 Advanced Calculus</li><li>ME 202 Statistics</li></ul><h4>Term-by-Term Curriculum</h4><ul><li>Term 1A (Fall): <ul><li>CHE 102, MATH 115</li></ul></li><li>Term 2A (Fall/Winter): <ul><li>ME 201, ME 202</li><li>One CSE</li><li>WKRPT 100 (stream 4)</li></ul></li><li>Term 4A (Fall/Spring): <ul><li>Three Technical Electives</li></ul></li></ul><h3>Electives</h3><h4>Technical Electives</h4><p>Seven technical electives (TEs) are required in addition to the core courses listed above.</p><h5>Fluid Mechanics</h5><ul><li>ME 562 Experimental Methods in Fluids</li><li>ME 563 Turbomachines</li></ul>',
  );
  // 2021–22's Mathematics pages: lists in blockquotes under a paragraph.
  const cs = page('MATH-Bachelor-of-Computer-Science-1', 'Bachelor of Computer Science', '<p>Students in this plan must fulfil all the requirements:</p><p>One of</p><blockquote> CS 115 Introduction to Computer Science 1<br /> CS 135 Designing Functional Programs <br /></blockquote><p>All of</p><blockquote> CS 240 Data Structures<br /> CS 241 Foundations <br /></blockquote>', 'Plan Requirements');
  const generic = page('ARTS-BAFM-Degree-Requirements', 'Degree Requirements', '<ol><li>AFM 101, AFM 102</li></ol>', 'Bachelor of Accounting and Financial Management');
  const regs = page('ARTS-Co-op-Regulations', 'Co-op Regulations and Requirements', '<ul><li>COOP 1, PD 1</li></ul>');
  const known = [
    { s: 'h-economics', n: 'Economics (Bachelor of Arts - Honours)', t: 'Major', f: 'Faculty of Arts', fi: 'Economics', c: 'H-Economics', req: [], co: 1, re: 1, seq: [{ label: 'Co-op', start: 'F', terms: ['1A'] }], cant: ['h-mathematical-economics-ba', 'econ-intensive-economics-specialization'] },
    { s: 'econ-intensive-economics-specialization', n: 'Intensive Economics Specialization', t: 'Specialization', f: 'Faculty of Arts', fi: 'Economics', c: 'ECON-Intensive', req: [] },
    { s: 'h-computer-science-bcs', n: 'Computer Science (Bachelor of Computer Science - Honours)', t: 'Major', f: 'Faculty of Mathematics', fi: 'Computer Science', c: 'H-CS', req: [] },
    { s: 'h-computer-science-bmath', n: 'Computer Science (Bachelor of Mathematics - Honours)', t: 'Major', f: 'Faculty of Mathematics', fi: 'Computer Science', c: 'H-CS (BMath)', req: [] },
  ];
  const plans = archivePrograms([econ, me, cs, generic, regs], { known });
  const by = Object.fromEntries(plans.map((p) => [p.s, p]));
  assert.deepEqual(Object.keys(by).sort(), ['econ-intensive-economics-specialization', 'h-accounting-and-financial-management', 'h-computer-science-bcs', 'h-economics', 'h-mechanical-engineering']);
  // Honours Economics: the later calendar's name and slug, its total in ECON, averages, what's carried over.
  const e = by['h-economics'];
  assert.equal(e.n, 'Economics (Bachelor of Arts - Honours)');
  assert.deepEqual([e.tsub.u, e.tsub.subj, /^at least eight academic course units/.test(e.tsub.at)], [8, ['ECON'], true], 'with the calendar’s line, for the view beside its words');
  assert.deepEqual(e.req[0].r, [{ r: 'all', c: ['ECON101', 'ECON102', 'ECON201'] }, { r: 'n', n: 1, c: ['ECON406', 'ECON407'] }, { t: 'five additional ECON courses at the 300-level or above', nc: 5, subj: ['ECON'], min: 3 }]);
  assert.deepEqual(e.avg.map((a) => [a.k, a.min]), [['overall', 60], ['plan', 70]]);
  assert.equal(e.seq.length, 1);
  assert.deepEqual(e.cant, ['econ-intensive-economics-specialization']);
  assert.equal(JSON.stringify(e).includes('ECON999'), false, 'notes are left out');
  // Its specialization, a plan of its own, open to the major.
  const spec = by['econ-intensive-economics-specialization'];
  assert.deepEqual(spec.req[0].r, [{ r: 'n', n: 2, c: ['ECON421', 'ECON472', 'ECON491'] }]);
  assert.deepEqual(spec.open, ['h-economics']);
  assert.equal(spec.avg[0].min, 75);
  // Mechanical Engineering: terms as the later calendars' sections, no work-term reports, the summary gone, lists to
  // choose from under the count their heading gives.
  const m = by['h-mechanical-engineering'];
  assert.deepEqual(m.req.map((x) => x.h), ['1A Term', '2A Term', '4A Term', 'Technical Electives']);
  assert.deepEqual(m.req[1].r, [{ r: 'all', c: ['ME201', 'ME202'] }, { t: 'One CSE', nc: 1 }]);
  assert.deepEqual(m.req[3].r, [{ t: 'Seven technical electives (TEs) are required in addition to the core courses listed above', nc: 7, pl: 1 }]);
  assert.deepEqual(m.req[3].l, [{ h: 'Fluid Mechanics', r: [{ r: 'list', c: ['ME562', 'ME563'] }], l: [] }]);
  // A blockquote page, and "Degree Requirements" named by its section.
  assert.deepEqual(by['h-computer-science-bcs'].req[0].r, [{ r: 'n', n: 1, c: ['CS115', 'CS135'] }, { r: 'all', c: ['CS240', 'CS241'] }]);
  assert.equal(by['h-accounting-and-financial-management'].n, 'Accounting and Financial Management (Bachelor of Accounting and Financial Management - Honours)');
  assert.equal(readArchivePage(regs.html).title, 'Co-op Regulations and Requirements');
  assert.equal(pageSections(null, 'x').sections.length, 0);
});

test('pathways: the optimal plan picks courses that count twice, with what they need', () => {
  // A cross-listed course is one course under each code: SOC 327 meets "LS 327" and LS words.
  const X = { SOC327: ['Policing', 0.5, 0, 0, 0, [1, 1, 1], ['LS327']], LS327: ['Policing', 0.5, 0, 0, 0, [1, 1, 1], ['SOC327']] };
  const ls = { s: 'ls', n: 'Legal Studies Minor', t: 'Minor', req: [{ h: '', r: [{ t: 'Complete 0.5 units of LS courses', u: 0.5, subj: ['LS'] }], l: [] }] };
  const named = { s: 'x', n: 'X Minor', t: 'Minor', req: [{ h: '', r: [{ r: 'all', c: ['LS327'] }], l: [] }] };
  const soc = new Map([['SOC327', { units: 0.5 }]]);
  assert.deepEqual([PE.evaluate(ls, soc, { courses: X }).have, PE.evaluate(named, soc, { courses: X }).have], [1, 1]);
  assert.equal(PE.evaluate(ls, soc, { courses: {} }).have, 0, 'not without the cross-listing');

  // Two minors: the course both can use first; a prerequisite comes along; arranged and advanced courses last.
  const C = {
    SOC101: ['Introduction to Sociology', 0.5, 0, 0, 0, [2, 2, 2]],
    SOC201: ['Sociology A', 0.5, 0, 0, 0, [2, 2, 2]],
    SOC306: ['Juvenile Justice', 0.5, [{ r: 'all', c: ['SOC101'] }], 0, 0, [1, 1, 0], ['LS306']],
    LS306: ['Juvenile Justice', 0.5, [{ r: 'all', c: ['SOC101'] }], 0, 0, [1, 1, 0], ['SOC306']],
    LS201: ['Legal A', 0.5, 0, 0, 0, [2, 2, 2]],
    LS202: ['Legal B', 0.5, 0, 0, 0, [2, 2, 2]],
    SOC499A: ['Senior Honours Essay', 0.5, 0, 0, 0, [3, 3, 3]],
    MATH237: ['Calculus 3 for Honours Mathematics', 0.5, 0, 0, 0, [2, 2, 2]],
    MATH247: ['Calculus 3 (Advanced Level)', 0.5, 0, 0, 0, [2, 2, 2]],
    OLD101: ['Gone', 0.5, 0, 0, 0, [1, 1, 1], [], 1],
  };
  const sm = { s: 'sm', n: 'Sociology Minor', t: 'Minor', req: [{ h: '', r: [{ r: 'all', c: ['SOC101'] }, { t: 'Complete 1.0 units of SOC courses at the 200-level or above', u: 1, subj: ['SOC'], min: 2 }], l: [] }] };
  const lm = { s: 'lm', n: 'Legal Studies Minor', t: 'Minor', req: [{ h: '', r: [{ t: 'Complete 1.0 units of LS courses', u: 1, subj: ['LS'] }, { r: 'n', n: 1, c: ['OLD101', 'LS201'] }], l: [] }] };
  const math = { s: 'm', n: 'Math', t: 'Major', req: [{ h: '', r: [{ r: 'n', n: 1, c: ['MATH237', 'MATH247'] }], l: [] }] };
  const have = new Map([['SOC101', { units: 0.5 }]]);
  const add = PE.optimize([sm, lm, math], have, { courses: C });
  assert.ok(['SOC306', 'LS306'].includes(add[0].code) && add[0].plans.join() === '0,1', 'Juvenile Justice counts toward both minors (as SOC 306 and LS 306)');
  const codes = add.map((a) => a.code);
  assert.ok(!(codes.includes('LS306') && codes.includes('SOC306')), 'not the same course twice');
  assert.ok(!codes.includes('OLD101'), 'not a course that’s no longer offered');
  assert.ok(codes.includes('MATH237') && !codes.includes('MATH247'), 'the regular section over the advanced one');
  assert.ok(codes.indexOf('SOC201') >= 0 && !codes.includes('SOC499A'), 'a lecture before an honours essay');
  const all = new Map([...have, ...codes.map((c) => [c, { units: 0.5 }])]);
  assert.deepEqual(PE.evaluateAll([sm, lm, math], all, { courses: C }).evals.map((e) => e.have === e.need), [true, true, true]);
  // A course with a prerequisite brings it, ahead of it.
  const pre = PE.optimize([sm], new Map(), { courses: { ...C, SOC201: ['Sociology A', 0.5, [{ r: 'all', c: ['SOC101'] }], 0, 0, [2, 2, 2]] }, exclude: new Set(['SOC306', 'LS306']) });
  assert.deepEqual(pre.slice(0, 2).map((a) => [a.code, a.for ?? null]), [['SOC101', null], ['SOC201', null]], 'SOC 101 counts on its own and comes first');
  const exclude = PE.optimize([sm, lm], have, { courses: C, exclude: new Set(['SOC306', 'LS306']) }).map((x) => x.code);
  assert.ok(!exclude.includes('SOC306') && !exclude.includes('LS306'), 'a course taken out stays out');

  // With early, what has no room in its year can go in an earlier term with room: a 200-level course in 1B.
  const rows = ['F', 'W', 'F', 'W'].map((season) => ({ kind: 'study', season, codes: [] }));
  const want = ['A101', 'A201', 'A202', 'A203', 'A204', 'A205'].map((code) => ({ code }));
  const byYear = PE.arrange(rows, want, { courses: {}, load: 2 });
  assert.deepEqual(byYear.left, ['A205'], 'second year is full');
  const early = PE.arrange(rows, want, { courses: {}, load: 2, early: true });
  assert.deepEqual(early.left, []);
  assert.deepEqual(early.placed.find((p) => p.code === 'A205').row, 0, 'into the first term with room');
  const chain = { A205: ['x', 0.5, [{ r: 'all', c: ['A204'] }], 0, 0, [1, 1, 1]] };
  assert.deepEqual(PE.arrange(rows, want, { courses: chain, load: 2, early: true }).left, ['A205'], 'not before its prerequisite');
});

test('pathways: a goal for the optimal plan', async () => {
  const { goalQuery } = await import('../site/pathways/goals.js');
  const { goalTopics } = await import('../site/pathways/goals.js');
  assert.deepEqual(goalTopics('optimization, numerical computation and machine learning'), ['optimization', 'numerical computation', 'machine learning']);
  assert.deepEqual(goalTopics('music theory and composition'), ['music theory', 'composition'], 'music’s theory, not theory and proofs');
  assert.deepEqual(goalTopics('theory and proofs').slice(0, 2), ['theory', 'proofs']);
  assert.equal(goalTopics('SWE')[0], 'software engineering');
  assert.deepEqual(goalTopics(''), []);
  // A career stands for its topics; a topic or a textbook's contents is searched as it is; roles drop out.
  const swe = goalQuery('non-math student still swe');
  assert.deepEqual(swe.names, ['software engineering']);
  assert.match(swe.query, /^software engineering, software design, algorithms/);
  assert.doesNotMatch(swe.query, /math|student/);
  assert.deepEqual(goalQuery('classics professor').names, ['classics']);
  assert.doesNotMatch(goalQuery('classics professor').query, /professor/);
  assert.deepEqual(goalQuery('Latin and Greek').names, ['classical languages']);
  assert.deepEqual(goalQuery('latin american studies'), { query: 'latin american studies', names: [] });
  assert.deepEqual(goalQuery('machine learning'), { query: 'machine learning', names: [] });
  assert.doesNotMatch(goalQuery('high school teacher').query, /high|school/);
  const toc = 'Introduction to Algorithms: sorting, heaps, hash tables, binary search trees, dynamic programming, greedy algorithms, graph algorithms, NP-completeness';
  assert.deepEqual(goalQuery(toc), { query: toc, names: [] });
  assert.deepEqual(goalQuery('  '), { query: '', names: [] });

  // With a goal, a requirement's choice goes to the course that fits it, and free electives come from it, up to
  // the degree's units, not from another program's own courses.
  const C = {
    ECON101: ['Microeconomics', 0.5, 0, 0, 0, [2, 2, 2]],
    ECON301: ['Labour Economics', 0.5, 0, 0, 0, [2, 2, 2]],
    ECON302: ['Economics of Technology and Software', 0.5, 0, 0, 0, [2, 2, 2]],
    CS230: ['Introduction to Computers', 0.5, 0, 0, 0, [2, 2, 2]],
    CS330: ['Management Information Systems', 0.5, [{ r: 'all', c: ['CS230'] }], 0, 0, [2, 2, 2]],
    CS430: ['Applications Software Engineering', 0.5, [{ r: 'all', c: ['CS330'] }], 0, 0, [2, 2, 2]],
    SE101: ['Introduction to Methods of Software Engineering', 0.5, 0, 0, 0, [2, 2, 2]],
    HIST101: ['History', 0.5, 0, 0, 0, [2, 2, 2]],
  };
  const econ = { s: 'e', n: 'Economics', t: 'Major', req: [{ h: '', r: [{ r: 'all', c: ['ECON101'] }, { r: 'n', n: 1, c: ['ECON301', 'ECON302'] }], l: [] }] };
  const goal = new Map([['SE101', 1], ['CS430', 0.95], ['CS330', 0.6], ['ECON302', 0.4], ['CS230', 0.3], ['ECON301', 0.05]]);
  const have = new Map([['ECON101', { units: 0.5 }]]);
  assert.deepEqual(PE.optimize([econ], have, { courses: C }).map((a) => a.code), ['ECON301'], 'without one, the first that does');
  const add = PE.optimize([econ], have, { courses: C, goal, total: 3 });
  assert.equal(add[0].code, 'ECON302', 'the choice that fits the goal');
  assert.deepEqual(
    add.slice(1).map((a) => [a.code, a.for ?? null]),
    [['CS230', 'CS430'], ['CS330', 'CS430'], ['CS430', null]],
    'an elective that fits, with its prerequisites ahead of it',
  );
  assert.ok(!add.some((a) => a.code === 'SE101'), 'not a program’s own course');
  assert.ok(add.every((a) => typeof a.goal === 'number'));
  const units = [...have.values(), ...add].length * 0.5;
  assert.ok(units <= 3, 'no more than the degree takes');
});

test('pathways: credits coming in (AP, IB, A Level, CAPE) as each faculty takes them', async () => {
  const K = await import('../site/pathways/credits.js');
  const PE = await import('../site/pathways/engine.js');
  const who = (faculty, program = '', requires = () => false) => ({ faculty, program, requires });
  const got = (id, w, held) => K.creditFor(K.examOf(id), w, held);

  // The tables are well formed: an id a shared link can carry, real-looking codes, a page to check each against.
  assert.ok(K.EXAMS.length > 120);
  assert.equal(new Set(K.EXAMS.map((e) => e.id)).size, K.EXAMS.length, 'no two alike');
  for (const e of K.EXAMS) {
    assert.match(e.id, /^[A-Z]{2,4}:[a-z0-9-]{1,60}$/, e.id);
    assert.ok(K.SYSTEMS[e.sys]?.url.startsWith('https://uwaterloo.ca/'), e.id);
    for (const c of e.give) assert.ok(PE.isPlaceholder(c) || /^[A-Z]{2,8}\d{3}[A-Z]?$/.test(c), `${e.id} gives ${c}`);
  }
  assert.equal(K.examOf('AP:nope'), null);

  // AP Calculus: MATH 127 for most with a 4 or 5; Mathematics takes only BC, as MATH 137, with a 5.
  assert.deepEqual(got('AP:calculus-bc', who('Arts', 'History')).codes, ['MATH127']);
  assert.equal(got('AP:calculus-bc', who('Arts', 'History')).min, 'a 4 or 5');
  const bc = got('AP:calculus-bc', who('Mathematics', 'Pure Mathematics'));
  assert.deepEqual([bc.codes, bc.min], [['MATH137'], 'a 5']);
  assert.match(bc.note, /declining math credits/, 'the faculty’s own advice comes along');
  for (const id of ['AP:calculus-ab', 'AP:statistics', 'AP:computer-science-a']) {
    assert.deepEqual(got(id, who('Mathematics')).codes, [], id);
    assert.match(got(id, who('Mathematics')).none, /Faculty of Mathematics gives no credit/, id);
  }
  assert.deepEqual(got('AP:statistics', who('Arts')).codes, ['STAT202']);
  assert.deepEqual(got('AP:biology', who('Health', 'Kinesiology')).codes.sort(), ['BIOL130L', 'BIOL239']);
  assert.deepEqual(got('AP:chemistry', who('Arts')).codes, ['CHEM120', 'CHEM120L', 'CHEM123', 'CHEM123L']);

  // Science: calculus counts with a 5; nothing for physics or chemistry where the program takes its own first year
  // of them; Mathematical Physics takes no Calculus AB.
  assert.equal(got('AP:calculus-ab', who('Science', 'Biology')).min, 'a 5');
  assert.deepEqual(got('AP:calculus-ab', who('Science', 'Biology')).codes, ['MATH127']);
  assert.deepEqual(got('AP:calculus-ab', who('Science', 'Mathematical Physics')).codes, []);
  const takes = (list) => (codes) => codes.some((c) => list.includes(c));
  assert.deepEqual(got('AP:physics-c-mechanics', who('Science', 'Biology')).codes, ['PHYS111']);
  assert.match(got('AP:physics-c-mechanics', who('Science', 'Physics', takes(['PHYS121']))).none, /takes PHYS 121/);
  assert.match(got('AP:chemistry', who('Science', 'Chemistry', takes(['CHEM125']))).none, /takes CHEM 121/);

  // Engineering: no first-year exemptions; Architecture, one elective.
  assert.match(got('AP:calculus-bc', who('Engineering', 'Mechanical Engineering')).none, /no first-year exemptions/);
  assert.deepEqual(got('AP:calculus-bc', who('Engineering', 'Architecture')).codes, ['ELECTIVE']);
  assert.match(got('AP:calculus-bc', who('Engineering', 'Architectural Engineering')).none, /no first-year exemptions/);

  // The other systems, and a result with nothing in the table.
  assert.deepEqual(got('IB:psychology', who('Arts')).codes, ['PSYCH101', 'PSYCH1XX']);
  assert.equal(got('IB:psychology', who('Arts')).min, 'a 5 or more at Higher Level');
  assert.deepEqual(got('AL:geography', who('Environment')).codes, ['GEOG101', 'GEOG102']);
  assert.equal(got('AL:geography', who('Environment')).min, 'a B or better');
  assert.match(got('AP:precalculus', who('Arts')).none, /Waterloo gives no credit/);
  // Both units of CAPE Literatures in English: the second gives its other credit, not ENGL 101A again.
  const lit = K.EXAMS.filter((e) => e.sys === 'CAPE' && /Literatures in English/.test(e.name));
  assert.equal(lit.length, 2);
  const first = K.creditFor(lit[0], who('Arts'));
  const second = K.creditFor(lit[1], who('Arts'), new Set(first.codes));
  assert.ok(first.codes.length && second.codes.length && !second.codes.some((c) => first.codes.includes(c)));

  // How much each faculty takes.
  const cap = (f, p) => K.creditCap(who(f, p)).units;
  assert.deepEqual(
    [cap('Mathematics'), cap('Science'), cap('Arts', 'History'), cap('Arts', 'Accounting and Financial Management'), cap('Arts', 'Global Business and Digital Arts'), cap('Environment', 'Geomatics'), cap('Environment', 'Planning'), cap('Health', 'Kinesiology'), cap('Health', 'Recreation and Leisure Studies'), cap('Engineering', 'Civil Engineering'), cap('Engineering', 'Architecture'), cap('')],
    [1.5, 3, 4, 2, 2.5, 4, 1, 3, 4, 0, 0.5, null],
  );

  // Found the way people type them.
  const find = (t) => K.findCredits(t).map((e) => e.id);
  assert.equal(find('ap calc bc')[0], 'AP:calculus-bc');
  assert.equal(find('calc bc')[0], 'AP:calculus-bc');
  assert.equal(find('ib chem')[0], 'IB:chemistry');
  assert.equal(find('a level maths')[0].slice(0, 3), 'AL:');
  assert.ok(find('cape pure math 2')[0].startsWith('CAPE:'));
  assert.ok(find('ap').every((id) => id.startsWith('AP:')));
  assert.deepEqual(find('zzzz'), []);

  // In a saved plan or a link: only a well-formed result id or a course code, each once.
  const clean = (pre) => PE.cleanState({ v: 1, rows: [], pre }, { slots: 7, types: [] }).pre;
  assert.deepEqual(clean([{ x: 'AP:calculus-bc' }, { c: 'MATH137' }, { c: 'PSCI1XX' }, { x: 'AP:calculus-bc' }, { c: 'MATH137' }]), [{ x: 'AP:calculus-bc' }, { c: 'MATH137' }, { c: 'PSCI1XX' }]);
  assert.equal(clean([{ x: '<img src=x onerror=alert(1)>' }, { c: '"><script>' }, 5, null, 'AP:calculus-bc', { x: 'ap:calc' }, {}]), undefined);
  assert.equal(clean('AP:calculus-bc'), undefined);
  assert.deepEqual(clean([{ x: 'IB:chemistry', c: '<b>', extra: '<script>' }]), [{ x: 'IB:chemistry' }], 'nothing else rides along');
  assert.equal(clean(Array.from({ length: 80 }, (_, i) => ({ c: `MATH${100 + i}` }))).length, 40);
});

test('pathways: a course can take an open elective\u2019s seat (standsFor, schedule with swap)', async () => {
  const PE = await import('../site/pathways/engine.js');
  assert.ok(PE.standsFor('ELECTIVE', 'MUSIC270'));
  assert.ok(PE.standsFor('MUSIC2XX', 'MUSIC270'));
  assert.ok(PE.standsFor('MUSICXXX', 'MUSIC270'));
  assert.ok(PE.standsFor('CS4XX', 'CS480'));
  assert.ok(!PE.standsFor('MUSIC3XX', 'MUSIC270'), 'another level');
  assert.ok(!PE.standsFor('CS4XX', 'CSE480'), 'another subject');
  assert.ok(!PE.standsFor('ELECTIVE', 'ELECTIVE') && !PE.standsFor('MUSIC270', 'MUSIC270') && !PE.standsFor('ELECTIVE', 'MUSIC2XX'), 'a course, for a placeholder');

  const one = (...c) => ({ r: 'n', n: 1, c });
  const row = (title, pre = 0, units = 0.5) => [title, units, pre, 0, 0, [4, 4, 4]];
  const C = { X1: row('X1'), X2: row('X2'), X3: row('X3'), MUSIC270: row('Theory 1'), MUSIC271: row('Theory 2', [one('MUSIC270')]), PHIL201: row('Philosophy'), LAB1: row('Lab', 0, 0.25) };
  const study = (term, codes) => ({ kind: 'study', term, codes });
  const rows = [study('1269', ['X1', 'ELECTIVE', 'ELECTIVE']), study('1271', ['X2', 'MUSIC2XX', 'ELECTIVE']), study('1275', [])];
  const want = ['MUSIC270', 'MUSIC271', 'PHIL201'];
  const lay = (o) => {
    const r = PE.schedule(rows, want, { courses: C, per: 5, max: 3, ...o });
    return { ...r, placed: [...r.placed].sort((a, b) => a.row - b.row || a.code.localeCompare(b.code)) };
  };
  // Full terms: without swap everything waits for the empty one, and the second theory course has no term after.
  const plain = lay({});
  assert.deepEqual(plain.placed.map((p) => [p.code, p.row]), [['MUSIC270', 2], ['PHIL201', 2]]);
  assert.deepEqual(plain.left, ['MUSIC271']);
  // With it, each takes an open seat in place: an elective, or a placeholder of its own subject and level first.
  const s = lay({ swap: true });
  assert.deepEqual(s.placed.map((p) => [p.code, p.row, p.takes]), [['MUSIC270', 0, 'ELECTIVE'], ['PHIL201', 0, 'ELECTIVE'], ['MUSIC271', 1, 'MUSIC2XX']]);
  assert.deepEqual(s.left, []);
  assert.deepEqual([...s.open], [[0, 0], [1, 1], [2, 3]], 'what is still open: the second term\u2019s elective, the third term\u2019s three seats');
  assert.deepEqual([...s.free], [[0, 0], [1, 0], [2, 3]], 'and what is empty');
  // Only from the term asked: a placeholder before it stays.
  assert.deepEqual(lay({ swap: true, from: 1 }).placed.map((p) => [p.code, p.row, p.takes]), [['MUSIC270', 1, 'MUSIC2XX'], ['PHIL201', 1, 'ELECTIVE'], ['MUSIC271', 2, undefined]]);
  // A lab doesn't hold a lecture's seat: a term of two lectures and a lab has a third seat at three a term.
  const withLab = PE.schedule([study('1269', ['X1', 'X2', 'LAB1'])], ['PHIL201', 'MUSIC270'], { courses: C, per: 5, max: 3 });
  assert.deepEqual(withLab.placed.map((p) => p.code), ['PHIL201']);
  // Never more than the grid has cells for.
  const tight = PE.schedule([study('1269', ['X1', 'LAB1', 'LAB1', 'LAB1', 'LAB1', 'LAB1'])], ['PHIL201', 'MUSIC270'], { courses: C, per: 5, max: 5, slots: 7 });
  assert.equal(tight.placed.length, 1);
});

// ---------------- what changed between calendars (scripts/lib/changes.mjs, changelog.mjs) ----------------

// A Kuali course record and an older calendar's, as the build has them.
const chgSubject = (code) => /^[A-Z]+/.exec(code)[0];
const kCourse = (code, title, o = {}) => ({ code, subject: chgSubject(code), number: code.slice(chgSubject(code).length), title, units: 0.5, crossListed: [], prereq: null, coreq: null, antireq: null, notesHtml: '', description: '', ...o });
const oCourse = (code, title, cid, o = {}) => ({ code, subject: chgSubject(code), number: code.slice(chgSubject(code).length), title, units: 0.5, cid, notes: [], description: '', ...o });
const chgCat = (label, start, courses, o = {}) => ({ label, start, yearCode: `${String(start).slice(2)}${String(start + 1).slice(2)}`, level: 'ug', status: 'past', courses: new Map(courses.map((c) => [c.code, c])), ...o });
const oldCat = (label, start, source, courses) => chgCat(label, start, courses, { kind: 'oldug', source });
const needs = (...codes) => [{ type: 'rule', lead: 'Must have completed the following:', courses: codes.map((code) => ({ code })) }];

test('changes: a year’s changes as data (/changes/2627.json)', async () => {
  const { diffCatalogs, exportChanges } = await import('./lib/changes.mjs');
  const { changesIndexPage, changesYearPage } = await import('./lib/changelog.mjs');
  const prev = chgCat('2025–26', 2025, [
    kCourse('MSCI261', 'Engineering Economics', { pid: 'p1' }),
    kCourse('ENGL244', 'Black Writing'),
    kCourse('BIOL120', 'Introduction to Plant Structure'),
    kCourse('AVIA416', 'Aviation Sustainability', { units: 1, crossListed: ['GEOG416'] }),
    kCourse('GEOG416', 'Aviation Sustainability', { units: 1, crossListed: ['AVIA416'] }),
    kCourse('CS100', 'Computing Through Applications'),
    kCourse('CS135', 'Designing Functional Programs', { prereq: needs('MATH135') }),
    kCourse('CS136', 'Algorithm Design'),
  ]);
  const next = chgCat('2026–27', 2026, [
    kCourse('MSE261', 'Engineering Economics', { pid: 'p1' }),
    kCourse('ENGL328', 'Black Writing in Canada', { notesHtml: '<p>[Note: Formerly ENGL 244]</p>' }),
    kCourse('BIOL220', 'Introduction to Plant Structure'),
    kCourse('AVIA416', 'Aviation Sustainability'),
    kCourse('CS135', 'Designing Functional Programs', { prereq: needs('MATH137') }),
    kCourse('CS136', 'Elementary Algorithm Design'),
    kCourse('CS200', 'Something New'),
  ]);
  const d = diffCatalogs(prev, next);
  const out = exportChanges(d, { site: 'https://uwloo.ca', built: '2026-12-08' });
  assert.deepEqual([out.page, out.fields, out.built], ['https://uwloo.ca/changes/2627/', 'https://uwloo.ca/changes/#data-h', '2026-12-08']);
  assert.deepEqual([out.from, out.to], [{ calendar: '2025–26', year: '2526', records: 'kuali' }, { calendar: '2026–27', year: '2627', records: 'kuali' }]);
  assert.deepEqual(out.compares, { new_and_gone: true, requisites: true });
  assert.deepEqual(out.counts, d.stats);
  const by = Object.fromEntries(out.courses.map((c) => [c.code, c]));
  assert.deepEqual(out.courses.map((c) => c.code), [...out.courses.map((c) => c.code)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), 'in order');
  // A code that's gone: where it carries on, and how uwloo knows.
  assert.deepEqual(by.MSCI261, { code: 'MSCI261', subject: 'MSCI', title: 'Engineering Economics', change: 'gone', now: ['MSE261'], how: 'renumbered', basis: 'course id', page: 'https://uwloo.ca/msci261/' });
  assert.deepEqual([by.ENGL244.now, by.ENGL244.how, by.ENGL244.basis], [['ENGL328'], 'renumbered', 'formerly'], 'the new course says so');
  assert.deepEqual([by.BIOL120.now, by.BIOL120.how, by.BIOL120.basis], [['BIOL220'], 'renumbered', 'title'], 'only a matching title: an inference, and said to be');
  assert.deepEqual(by.GEOG416, { code: 'GEOG416', subject: 'GEOG', title: 'Aviation Sustainability', change: 'gone', now: ['AVIA416'], how: 'listing', page: 'https://uwloo.ca/geog416/' }, 'a listing dropped: no basis to give');
  assert.deepEqual(by.CS100, { code: 'CS100', subject: 'CS', title: 'Computing Through Applications', change: 'gone', now: [], page: 'https://uwloo.ca/cs100/' });
  // New codes, and courses that stayed and changed.
  assert.deepEqual([by.MSE261.change, by.MSE261.was], ['new', ['MSCI261']]);
  assert.deepEqual([by.CS200.change, by.CS200.was], ['new', undefined]);
  assert.deepEqual(by.AVIA416, { code: 'AVIA416', subject: 'AVIA', title: 'Aviation Sustainability', change: 'changed', units: [1, 0.5], listings_lost: ['GEOG416'], page: 'https://uwloo.ca/avia416/' });
  assert.deepEqual([by.CS135.change, by.CS135.requisites_changed], ['changed', ['pre']]);
  assert.deepEqual([by.CS136.change, by.CS136.title_was], ['changed', 'Algorithm Design']);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(out)));
  // Across an Open Data year and a real calendar, new and gone don't compare, and the file says so.
  const od = diffCatalogs(oldCat('2021–22', 2021, 'opendata', [oCourse('CS100', 'A', 1)]), oldCat('2022–23', 2022, 'calendar', [oCourse('CS100', 'A', 1)]));
  assert.deepEqual(exportChanges(od).compares, { new_and_gone: false, requisites: false });
  assert.deepEqual(exportChanges(od).from.records, 'opendata');
  // The pages say where the data is and what's in it.
  const ctx = { builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' };
  const index = changesIndexPage({ ...ctx, diffs: [d] });
  assert.match(index, /<h2 id="data-h">As data<\/h2>/);
  assert.match(index, /<a href="\/changes\/2627\.json">2026–27<\/a>/);
  // Every field a course can carry is explained on the page.
  for (const f of new Set([...out.courses.flatMap((c) => Object.keys(c)), 'listing_of', 'listings_gained'])) assert.match(index, new RegExp(`<code>${f}</code>`), `${f} is explained`);
  const known = { has: () => true, href: (c) => `/${c.toLowerCase()}/` };
  assert.match(changesYearPage({ ...ctx, diff: d, diffs: [d], known }), /This page as data: <a href="\/changes\/2627\.json">2627\.json<\/a> · <a href="\/changes\/#data-h">what’s in it<\/a>/);
});

test('changes: a course worth fewer units that lost one of its codes (AVIA 416 and GEOG 416)', async () => {
  const { diffCatalogs, phrases, compactChanges } = await import('./lib/changes.mjs');
  const { entryText, statWords } = await import('./lib/changelog.mjs');
  const prev = chgCat('2025–26', 2025, [
    kCourse('AVIA416', 'Aviation Sustainability', { units: 1, crossListed: ['GEOG416'] }),
    kCourse('GEOG416', 'Aviation Sustainability', { units: 1, crossListed: ['AVIA416'] }),
    kCourse('GEOG408', 'Earth’s Future Climates', { units: 1 }),
    kCourse('GEOG101', 'Human Geographies'),
  ]);
  const next = chgCat('2026–27', 2026, [kCourse('AVIA416', 'Aviation Sustainability'), kCourse('GEOG408', 'Earth’s Future Climates'), kCourse('GEOG101', 'Human Geographies')]);
  const d = diffCatalogs(prev, next);
  assert.deepEqual([...d.items.keys()].sort(), ['AVIA416', 'GEOG408', 'GEOG416'], 'a course that didn’t change isn’t listed');
  const avia = d.items.get('AVIA416');
  assert.equal(avia.state, 'same');
  assert.deepEqual(avia.units, [1, 0.5]);
  assert.deepEqual(avia.lost, ['GEOG416']);
  assert.equal(entryText(avia), '0.50 units (was 1.00); no longer also GEOG 416');
  // The code that went isn't a course that went: it carries on under the listing that stayed.
  const geog = d.items.get('GEOG416');
  assert.deepEqual([geog.state, geog.how, geog.to], ['gone', 'listing', ['AVIA416']]);
  assert.deepEqual(phrases(geog), ['this listing dropped; the course carries on as AVIA416']);
  assert.deepEqual(d.stats, { new: 0, renumbered: 0, gone: 0, units: 2, listings: 2, named: 0, consent: 0, reqs: 0, courses: 3 });
  assert.deepEqual(statWords(d), ['2 courses worth different units', '2 cross-listings added or dropped']);
  assert.deepEqual(d.skipped, []);
  // The listing that stayed saying "Formerly" of the one that went doesn't make it a new code.
  const noted = chgCat('2026–27', 2026, [kCourse('AVIA416', 'Aviation Sustainability', { notesHtml: '<p>(Formerly AVIA 416/GEOG 416)</p>' }), kCourse('GEOG408', 'Earth’s Future Climates'), kCourse('GEOG101', 'Human Geographies')]);
  assert.deepEqual([diffCatalogs(prev, noted).items.get('GEOG416').how, diffCatalogs(prev, noted).items.get('GEOG416').to], ['listing', ['AVIA416']]);
  // What Pathways gets: units, the listing lost, and where the dropped code went.
  assert.deepEqual(compactChanges(d), { AVIA416: { u: [1, 0.5], l: ['GEOG416'] }, GEOG408: { u: [1, 0.5] }, GEOG416: { t: ['AVIA416'] } });
});

test('changes: a code that changed is the same course, by its title, a "Formerly" note or its course ID', async () => {
  const { diffCatalogs, formerCodes, codesAfter, compactChanges } = await import('./lib/changes.mjs');
  const { entryText } = await import('./lib/changelog.mjs');
  assert.deepEqual(codesAfter('AVIA/GEOG 315'), ['AVIA315', 'GEOG315']);
  assert.deepEqual(codesAfter('MSCI 211 and 311, CS 134'), ['MSCI211', 'MSCI311', 'CS134']);
  assert.deepEqual(formerCodes({ code: 'MSE211', notesHtml: '<p>Formerly MSCI 211.</p>' }), ['MSCI211']);
  assert.deepEqual(formerCodes({ code: 'AVIA315', notes: ['[Note: Formerly AVIA/GEOG 315]'] }), ['GEOG315'], 'not its own code');
  const prev = chgCat('2025–26', 2025, [
    kCourse('GEOG281', 'Introduction to Geographic Information Systems (GIS)', { crossListed: ['PLAN281'] }),
    kCourse('PLAN281', 'Introduction to Geographic Information Systems (GIS)', { crossListed: ['GEOG281'] }),
    kCourse('PLAN381', 'Advanced GIS', { prereq: needs('GEOG281') }),
    kCourse('MSCI211', 'Organizational Behaviour', { units: 1 }),
    kCourse('CS136', 'Elementary Algorithm Design', { prereq: needs('CS135') }),
    kCourse('HIST298', 'Special Topics'),
    kCourse('HIST299', 'Special Topics'),
    kCourse('PSYCH101', 'Introductory Psychology'),
  ]);
  const next = chgCat('2026–27', 2026, [
    kCourse('GDS281', 'Introduction to Geographic Information Systems (GIS)', { crossListed: ['PLAN281'] }),
    kCourse('PLAN281', 'Introduction to Geographic Information Systems (GIS)', { crossListed: ['GDS281'] }),
    kCourse('PLAN381', 'Advanced GIS', { prereq: needs('GDS281') }),
    kCourse('MSE211', 'Organizational Behaviour and Teams', { notesHtml: '<p>Formerly MSCI 211.</p>' }),
    kCourse('CS136', 'Elementary Algorithm Design', { prereq: needs('CS135', 'CS115'), antireq: needs('CS146') }),
    kCourse('HIST300', 'Special Topics'),
    kCourse('PSYCH101', 'Introduction to Psychology'),
    kCourse('AVIA470', 'Airline Planning'),
  ]);
  const d = diffCatalogs(prev, next);
  const e = (code) => d.items.get(code);
  // Same title, same number, another subject: one of the two listings moved, and the other still has its partner.
  assert.deepEqual([e('GEOG281').how, e('GEOG281').to], ['renumbered', ['GDS281']]);
  assert.deepEqual(e('GDS281').was, ['GEOG281']);
  assert.equal(e('PLAN281'), undefined, 'a partner under a new code is the same partner');
  assert.equal(e('PLAN381'), undefined, 'and a prerequisite that names it by its new code hasn’t changed');
  // The new course says what it was; its units and title are compared with that one.
  assert.deepEqual([e('MSCI211').how, e('MSCI211').to], ['renumbered', ['MSE211']]);
  assert.equal(entryText(e('MSE211')), 'was MSCI 211; 0.50 units (was 1.00); renamed from “Organizational Behaviour”');
  // Two courses gone with one title and one new one: nothing says which it was.
  assert.equal(e('HIST298').how, undefined);
  assert.equal(e('HIST299').how, undefined);
  assert.equal(e('HIST300').was, undefined);
  assert.deepEqual(e('CS136').reqs, ['pre', 'anti']);
  assert.equal(entryText(e('CS136')), 'prerequisites and antirequisites changed');
  assert.deepEqual(e('PSYCH101').named, ['Introductory Psychology', 'Introduction to Psychology']);
  assert.equal(entryText(e('AVIA470')), 'new');
  assert.deepEqual(d.stats, { new: 2, renumbered: 2, gone: 2, units: 1, listings: 0, named: 2, consent: 0, reqs: 1, courses: 10 });
  assert.deepEqual(Object.fromEntries(d.renamed), { GEOG281: 'GDS281', MSCI211: 'MSE211' });
  const c = compactChanges(d);
  assert.deepEqual(c.GEOG281, { t: ['GDS281'], r: 1 });
  assert.deepEqual(c.MSE211, { u: [1, 0.5], w: ['MSCI211'] });
  assert.deepEqual(c.HIST299, { t: [] });
  assert.equal(c.CS136, undefined, 'a plan doesn’t feel requisites or titles');
  // Kuali's own ID for a listing under a new code, between two of its years: sure whatever the title. (The same
  // ID on a code that was already there says nothing.)
  const p1 = chgCat('2025–26', 2025, [kCourse('ECE150', 'Fundamentals of Programming', { pid: 'p1' }), kCourse('ECE250', 'Algorithms', { pid: 'p2' }), kCourse('ECE106', 'Electricity', { pid: 'p3' })]);
  const p2 = chgCat('2026–27', 2026, [kCourse('ECE151', 'Programming for Engineers', { pid: 'p1' }), kCourse('ECE250', 'Algorithms', { pid: 'p3' })]);
  const pd = diffCatalogs(p1, p2);
  assert.deepEqual([pd.items.get('ECE150').how, pd.items.get('ECE150').to], ['renumbered', ['ECE151']]);
  assert.deepEqual(pd.items.get('ECE151').named, ['Fundamentals of Programming', 'Programming for Engineers']);
  assert.equal(pd.items.get('ECE106').how, undefined);
  // The registrar's course ID under a new code, in the older calendars: sure whatever the title.
  const o1 = oldCat('2022–23', 2022, 'calendar', [oCourse('SPCOM100', 'Interpersonal Communication', '011', { notes: ['Prereq: None'] }), oCourse('SPCOM223', 'Public Speaking', '012')]);
  const o2 = oldCat('2023–24', 2023, 'calendar', [oCourse('COMMST100', 'Communication Between People', '011', { notes: ['Prereq: None'] }), oCourse('COMMST223', 'Public Speaking', '012')]);
  const od = diffCatalogs(o1, o2);
  assert.deepEqual(od.items.get('SPCOM100').to, ['COMMST100']);
  assert.deepEqual(od.items.get('COMMST100').named, ['Interpersonal Communication', 'Communication Between People']);
  assert.equal(od.stats.renumbered, 2);
  assert.equal(od.stats.new + od.stats.gone, 0);
});

test('changes: a code another course took over, and calendars that print no course IDs', async () => {
  const { diffCatalogs, exportChanges, phrases } = await import('./lib/changes.mjs');
  const bare = (code, title, more) => oCourse(code, title, null, more);
  // Religious Studies in 2008–09: nearly every number went to another of its courses.
  const a = oldCat('2007–08', 2007, 'calendar', [
    bare('RS203', 'Jewish Responses to the Holocaust', { notes: ['(Cross-listed with JS 203)'] }),
    bare('JS203', 'Jewish Responses to the Holocaust', { notes: ['(Cross-listed with RS 203)'] }),
    bare('RS211', 'Sikhism'),
    bare('RS213', 'Hinduism'),
    bare('RS222', 'Fundamentalism 1: Christian'),
    bare('RS272', 'Sacred Places'),
    bare('RS100', 'Religions of the East', { notes: ['Prereq: RS 203, MATH 237/247'] }),
    bare('RS398', 'Directed Readings'),
    bare('RS399', 'Directed Readings'),
    bare('RS400', 'Senior Seminar'),
  ]);
  const b = oldCat('2008–09', 2008, 'calendar', [
    bare('RS203', 'Hinduism'),
    bare('JS203', 'Jewish Responses to the Holocaust', { notes: ['(Cross-listed with RS 211)'] }),
    bare('RS211', 'Jewish Responses to the Holocaust', { notes: ['(Cross-listed with JS 203)'] }),
    bare('RS202', 'Sikhism'),
    bare('RS222', 'Sacred Places'),
    bare('RS100', 'Religions of the East', { notes: ['Prereq: RS 211, MATH 237 or 247'] }),
    bare('RS398', 'Directed Studies'), // (which of two with one title it was, nothing says: renamed)
    bare('RS399', 'Directed Readings'),
    bare('RS400', 'Senior Honours Seminar'),
  ]);
  const d = diffCatalogs(a, b);
  const said = (code) => phrases(d.items.get(code)).join('; ');
  assert.equal(said('RS203'), 'was RS213; the RS203 before it, “Jewish Responses to the Holocaust”, is RS211 now');
  assert.equal(said('RS211'), 'was RS203; the RS211 before it, “Sikhism”, is RS202 now');
  assert.equal(said('RS222'), 'was RS272; the RS222 before it, “Fundamentalism 1: Christian”, left the calendar');
  assert.equal(said('RS202'), 'was RS211');
  assert.equal(d.items.get('RS100'), undefined, 'a prerequisite under its new code, and "237/247" said as "237 or 247", are no change');
  assert.equal(d.items.get('JS203'), undefined, 'nor is a partner under its new code');
  assert.deepEqual([d.items.get('RS398').named, d.items.get('RS400').named], [['Directed Readings', 'Directed Studies'], ['Senior Seminar', 'Senior Honours Seminar']]);
  assert.deepEqual([d.stats.renumbered, d.stats.gone, d.stats.new, d.stats.named], [4, 1, 0, 2]);
  assert.deepEqual(exportChanges(d).courses.find((c) => c.code === 'RS222'), { code: 'RS222', subject: 'RS', title: 'Sacred Places', change: 'new', was: ['RS272'], code_was: { title: 'Fundamentalism 1: Christian', now: [] }, page: 'https://uwloo.ca/rs222/' });
  // With course IDs, they decide: PDARCH 1 and 2 changed places, and a new ID under nearly the same title is a rename.
  const e = diffCatalogs(
    oldCat('2013–14', 2013, 'calendar', [oCourse('PDARCH1', 'Co-op Fundamentals', '1'), oCourse('PDARCH2', 'Portfolio Development', '2'), oCourse('AE392', 'Economics and Life Cycle Costing', '3'), oCourse('SYDE212', 'Probability', '5'), oCourse('GBDA304', 'Whole Systems', '6')]),
    oldCat('2014–15', 2014, 'calendar', [oCourse('PDARCH1', 'Portfolio Development', '2'), oCourse('PDARCH2', 'Co-op Fundamentals', '1'), oCourse('AE392', 'Economics and Life Cycle Analysis', '4'), oCourse('SYDE212', 'Mathematics', '5'), oCourse('GBDA304', 'Marketing', '7')]),
  );
  assert.equal(phrases(e.items.get('PDARCH1')).join('; '), 'was PDARCH2; the PDARCH1 before it, “Co-op Fundamentals”, is PDARCH2 now');
  assert.deepEqual([e.items.get('AE392').before, e.items.get('SYDE212').before], [undefined, undefined], 'the same course, by its ID or its title');
  assert.equal(phrases(e.items.get('GBDA304')).join('; '), 'new; the GBDA304 before it, “Whole Systems”, left the calendar');
  // A calendar without IDs against one with them: a listing only a shared ID says isn't one that was added.
  const f = diffCatalogs(
    oldCat('2008–09', 2008, 'calendar', [bare('FINE250', 'Film 1'), bare('DRAMA356', 'Film 1')]),
    oldCat('2009–10', 2009, 'calendar', [oCourse('FINE250', 'Film 1', '9'), oCourse('DRAMA356', 'Film 1', '9')]),
  );
  assert.equal(f.items.size, 0);
});

test('changes: cross-listings in an older calendar, and what compares across kinds of calendar', async () => {
  const { diffCatalogs, crossLists, kindOf, diffAll } = await import('./lib/changes.mjs');
  // A note on one side and a shared course ID both make a listing, read both ways.
  const cal = oldCat('2023–24', 2023, 'calendar', [
    oCourse('AVIA416', 'Aviation Sustainability', '015833', { units: 1, notes: ['Prereq: AVIA 100', '(Cross-listed with GEOG 416)'] }),
    oCourse('GEOG416', 'Aviation Sustainability', '015833', { units: 1 }),
    oCourse('SOC327', 'Policing', '020', { notes: ['(Cross-listed with LS 327)'] }),
    oCourse('LS327', 'Policing', '021'),
    oCourse('ENGL101', 'Literature', '030', { notes: ['Prereq: None'] }),
  ]);
  const x = crossLists(cal);
  assert.deepEqual(x.get('GEOG416'), ['AVIA416']);
  assert.deepEqual(x.get('LS327'), ['SOC327'], 'named from the other side only');
  assert.deepEqual(x.get('ENGL101'), []);
  assert.equal(kindOf(cal), 'calendar');
  assert.equal(kindOf({ kind: 'oldug', source: 'opendata' }), 'opendata');
  assert.equal(kindOf({}), 'kuali');
  // The old calendar against Kuali: units and listings compare, requisites (written another way) don't.
  const k = chgCat('2024–25', 2024, [
    kCourse('AVIA416', 'Aviation Sustainability', { units: 1, crossListed: ['GEOG416'], prereq: needs('AVIA100') }),
    kCourse('GEOG416', 'Aviation Sustainability', { units: 1, crossListed: ['AVIA416'] }),
    kCourse('SOC327', 'Policing', { units: 0.25 }),
    kCourse('LS327', 'Policing'),
    kCourse('ENGL101', 'Literature', { prereq: needs('ENGL100') }),
  ]);
  const d = diffCatalogs(cal, k);
  assert.deepEqual([d.listing, d.reqs], [true, false]);
  assert.deepEqual([...d.items.keys()].sort(), ['LS327', 'SOC327']);
  assert.deepEqual(d.items.get('SOC327'), { code: 'SOC327', subject: 'SOC', title: 'Policing', state: 'same', units: [0.5, 0.25], lost: ['LS327'] });
  assert.deepEqual(d.items.get('LS327').lost, ['SOC327']);
  // Open Data's catalog standing in for a calendar: it has no units, and lists courses the calendar didn't print,
  // so against a real calendar only a code that changed (the course ID says so) is news.
  const od = oldCat('2021–22', 2021, 'opendata', [
    oCourse('SPCOM100', 'Interpersonal Communication', '011', { units: null }),
    oCourse('AVIA416', 'Aviation Sustainability', '015833', { units: null }),
    oCourse('GEOG416', 'Aviation Sustainability', '015833', { units: null }),
    oCourse('OLD900', 'Never Printed', '099', { units: null }),
    oCourse('ENGL101', 'Literature and You', '030', { units: null }),
  ]);
  const c22 = oldCat('2022–23', 2022, 'calendar', [
    oCourse('COMMST100', 'Interpersonal Communication', '011'),
    oCourse('AVIA416', 'Aviation Sustainability', '015833', { units: 1 }),
    oCourse('ENGL101', 'Literature', '030'),
    oCourse('NEW100', 'Printed', '100'),
  ]);
  const b = diffCatalogs(od, c22);
  assert.deepEqual([b.listing, b.reqs], [false, false]);
  assert.deepEqual([...b.items.keys()].sort(), ['COMMST100', 'ENGL101', 'SPCOM100']);
  assert.deepEqual(b.items.get('ENGL101').named, ['Literature and You', 'Literature']);
  assert.equal(b.items.get('AVIA416'), undefined, 'no units to compare, and a partner missing from one list didn’t leave');
  // Every calendar against the one before, oldest first.
  const all = diffAll([od, c22, cal, k]);
  assert.deepEqual(all.map((y) => [y.from.label, y.to.label]), [['2021–22', '2022–23'], ['2022–23', '2023–24'], ['2023–24', '2024–25']]);
});

test('changes: a record that didn’t load, units that vary, and differences too many to be changes', async () => {
  const { diffCatalogs } = await import('./lib/changes.mjs');
  const prev = chgCat('2025–26', 2025, [
    kCourse('AAA100', 'One', { units: 1, crossListed: ['BBB100'], prereq: needs('AAA001') }),
    kCourse('BBB100', 'One', { units: 1, crossListed: ['AAA100'] }),
    kCourse('CCC100', 'Studio', { units: 2.5, unitsVary: true }),
    kCourse('DDD100', 'Thesis', { units: 0.5 }),
  ]);
  const next = chgCat('2026–27', 2026, [
    // The list has it, its details didn't load: nothing to compare but its title.
    kCourse('AAA100', 'One', { units: null, detailMissing: true }),
    kCourse('BBB100', 'One', { units: 1, crossListed: ['AAA100'] }),
    kCourse('CCC100', 'Studio', { units: 1.5, unitsVary: true }),
    kCourse('DDD100', 'Thesis', { units: 1, unitsVary: true }),
  ]);
  const d = diffCatalogs(prev, next);
  assert.equal(d.items.size, 0);
  // The old calendar printed 0.00 where Kuali leaves units blank: not a number to compare either.
  const zero = diffCatalogs(oldCat('2023–24', 2023, 'calendar', [oCourse('EARTH490', 'Field Course', '040', { units: 0 })]), chgCat('2024–25', 2024, [kCourse('EARTH490', 'Field Course')]));
  assert.equal(zero.items.size, 0);
  // A hundred courses of two hundred worth other units is the data, not the calendar: left out, and said.
  const many = (units) => Array.from({ length: 200 }, (_, i) => kCourse(`AAA${100 + i}`, `Course ${i}`, { units: i < 100 ? units : 0.5 }));
  const big = diffCatalogs(chgCat('2025–26', 2025, [...many(1), kCourse('ZZZ100', 'Real', { crossListed: ['ZZZ200'] }), kCourse('ZZZ200', 'Real', { crossListed: ['ZZZ100'] })]), chgCat('2026–27', 2026, [...many(0.5), kCourse('ZZZ100', 'Real')]));
  assert.deepEqual(big.skipped, [{ kind: 'units', n: 100 }]);
  assert.equal(big.stats.units, 0);
  assert.deepEqual([...big.items.keys()].sort(), ['ZZZ100', 'ZZZ200'], 'the rest of the year still shows');
  // Nearly every course gone and others new: the lists don't line up.
  const lists = diffCatalogs(chgCat('2025–26', 2025, Array.from({ length: 400 }, (_, i) => kCourse(`AAA${100 + i}`, `Old ${i}`))), chgCat('2026–27', 2026, Array.from({ length: 400 }, (_, i) => kCourse(`BBB${100 + i}`, `New ${i}`))));
  assert.deepEqual(lists.skipped, [{ kind: 'courses', n: 800 }]);
  assert.equal(lists.items.size, 0);
});

test('changelog: a course page’s note, a subject’s list and the year’s page', async () => {
  const { diffCatalogs } = await import('./lib/changes.mjs');
  const { courseChangeNote, carriedOnNote, subjectChangesSection, changesYearPage, changesIndexPage, statWords, yearChangesLink, programChangesSection } = await import('./lib/changelog.mjs');
  const prev = chgCat('2025–26', 2025, [
    kCourse('AVIA416', 'Aviation Sustainability', { units: 1, crossListed: ['GEOG416'] }),
    kCourse('GEOG416', 'Aviation Sustainability', { units: 1, crossListed: ['AVIA416'] }),
    kCourse('MSCI211', 'Organizational Behaviour'),
    kCourse('HIST299', 'Things Gone'),
  ]);
  const next = chgCat('2026–27', 2026, [kCourse('AVIA416', 'Aviation Sustainability'), kCourse('MSE211', 'Organizational Behaviour'), kCourse('AVIA470', 'Airline <Planning>')], { status: 'current', pageSubjects: new Set(['AVIA', 'MSE']) });
  const d = diffCatalogs(prev, next);
  const known = new Set(['AVIA416', 'GEOG416', 'MSE211', 'MSCI211', 'AVIA470']);
  const into = courseChangeNote({ code: 'AVIA416', into: d.items.get('AVIA416'), intoDiff: d, known });
  assert.match(into, /<b>Changed in 2026–27:<\/b> 0\.50 units \(was 1\.00\); no longer also <a class="cc" href="\/geog416\/">GEOG 416<\/a>\./);
  assert.match(into, /href="\/changes\/2627\/#AVIA416"/);
  assert.match(courseChangeNote({ code: 'GEOG416', out: d.items.get('GEOG416'), outDiff: d, known }), /<b>Left the calendar in 2026–27\.<\/b> The course carries on as <a class="cc" href="\/avia416\/">AVIA 416<\/a>: this listing of it was dropped\./);
  assert.match(courseChangeNote({ code: 'MSCI211', out: d.items.get('MSCI211'), outDiff: d, known }), /It’s now <a class="cc" href="\/mse211\/">MSE 211<\/a>\./);
  assert.match(courseChangeNote({ code: 'HIST299', out: d.items.get('HIST299'), outDiff: d, known }), /<b>Left the calendar in 2026–27\.<\/b> <a/);
  assert.match(courseChangeNote({ code: 'AVIA470', into: d.items.get('AVIA470'), intoDiff: d, known }), /<b>New in 2026–27\.<\/b>/);
  assert.equal(courseChangeNote({ code: 'CS135', known }), '');
  assert.match(carriedOnNote('MSCI211', { entry: d.items.get('MSCI211'), diff: d }, known), /<b>It’s <a class="cc" href="\/mse211\/">MSE 211<\/a> now<\/b>, renumbered in 2026–27\./);
  assert.equal(carriedOnNote('HIST299', { entry: d.items.get('HIST299'), diff: d }, known), '');
  // From April, when a calendar is published, to September 1, when it takes effect, its changes are still to come.
  d.pending = true;
  assert.match(courseChangeNote({ code: 'AVIA416', into: d.items.get('AVIA416'), intoDiff: d, known }), /<b>Changing in 2026–27 \(in effect September 1, 2026\):<\/b>/);
  assert.match(courseChangeNote({ code: 'GEOG416', out: d.items.get('GEOG416'), outDiff: d, known }), /<b>Leaves the calendar in 2026–27 \(in effect September 1, 2026\)\.<\/b>/);
  assert.match(changesIndexPage({ diffs: [d], builtAt: new Date('2026-05-01'), version: 'v' }), /in effect September 1, 2026/);
  assert.match(changesYearPage({ diff: d, diffs: [d], known, builtAt: new Date('2026-05-01'), version: 'v' }), /<h1>What Changes in 2026–27<\/h1>/);
  d.pending = false;
  const subj = subjectChangesSection(d, 'AVIA', known);
  assert.match(subj, /Changed in 2026–27<\/h2> <span class="t">2 courses, against 2025–26/);
  assert.match(subj, /Airline &lt;Planning&gt;/);
  // A subject nothing changed for still points at the year; a year with nothing before it has nothing to point at.
  assert.equal(subjectChangesSection(d, 'CS', known), '<p class="chg-link t">Nothing uwloo compares changed for CS in 2026–27. <a href="/changes/2627/">What changed in other subjects</a></p>');
  assert.equal(subjectChangesSection(null, 'CS', known), '');
  // The line a year's own page carries, with its numbers.
  assert.equal(yearChangesLink(d), '<p class="chg-link"><a href="/changes/2627/">What changed in 2026–27</a> <span class="t">1 course worth different units, 2 cross-listings added or dropped</span></p>');
  assert.equal(yearChangesLink(null), '');
  // A program's page lists its own courses that changed in a way a plan can feel, and links the year either way.
  const prog = programChangesSection(d, ['AVIA416', 'GEOG416', 'AVIA470', 'MSE211', 'CS135', 'AVIA416'], known);
  assert.match(prog, /<h2 id="pc-h">3 courses it names changed in 2026–27<\/h2>/);
  assert.match(prog, /<li class="key"[^>]*><a class="cc" href="\/avia416\/">AVIA 416<\/a> <span class="ct">Aviation Sustainability<\/span> <span class="cw">0\.50 units \(was 1\.00\); no longer also /);
  assert.match(prog, /GEOG 416<\/a> <span class="ct">Aviation Sustainability<\/span> <span class="cw">this listing dropped/);
  assert.match(prog, /MSE 211<\/a> <span class="ct">Organizational Behaviour<\/span> <span class="cw">was /);
  assert.doesNotMatch(prog, /AVIA 470/, 'a new course is nothing to check');
  assert.match(prog, /<a href="\/changes\/2627\/">What changed in 2026–27<\/a>/);
  assert.equal(programChangesSection(d, ['CS135'], known), '', 'nothing changed for it: nothing said');
  assert.match(programChangesSection(d, ['AVIA416', 'GEOG416', 'MSE211'], known, 2), /And 1 more\. /);
  assert.equal(programChangesSection(null, ['AVIA416'], known), '');
  const page = changesYearPage({ diff: d, diffs: [d], names: (s) => ({ AVIA: 'Aviation', GEOG: 'GEOG' })[s], facultyOf: (s) => ({ AVIA: 'env', GEOG: 'env', MSCI: 'eng', MSE: 'eng' })[s] ?? null, known, builtAt: new Date('2026-12-01'), version: 'v' });
  assert.match(page, /<h1>What Changed in 2026–27<\/h1>/);
  assert.match(page, /Check these against your plan/);
  assert.match(page, /<li id="GEOG416" class="moved"/);
  assert.match(page, /<li id="HIST299" class="gone"[^>]*><span class="cc">HIST 299<\/span> <span class="ct">Things Gone<\/span> <span class="cw"><\/span><\/li>/, 'gone is said by its tag');
  assert.match(page, /<section class="chg-subj" id="AVIA"><h3><a class="cc" href="\/2627\/avia\/">AVIA<\/a> Aviation <span/);
  assert.match(page, /<section class="chg-subj" id="GEOG"><h3><span class="cc">GEOG<\/span>  <span/, 'a subject with no page this year, and a name that is only its code');
  // By faculty, in the site's order, then the subjects no faculty claims.
  assert.deepEqual([...page.matchAll(/<h2 class="chg-fach" id="fac-\w+">([^<]+)</g)].map((m) => m[1]), ['Engineering', 'Environment', 'Other subjects']);
  // The filter comes before both lists and covers both (the courses to check first too); each subject has a link to it.
  assert.ok(page.indexOf('data-find=') < page.indexOf('id="key-h"') && page.indexOf('id="key-h"') < page.indexOf('id="all-h"'));
  assert.match(page, /data-find="\.chg li" data-groups="\.chg-keys, \.chg-fac, \.chg-subj"/, 'the site’s own list filter (app.js), over both');
  assert.match(page, /<nav class="jumps" aria-label="Faculties"><a href="#fac-eng">Engineering <span class="t">\d+<\/span><\/a><a href="#fac-env">Environment/);
  assert.match(page, /<ul class="chg chg-key"><li[^>]* data-s="[^"]+/, 'so those have their words to match as well');
  assert.deepEqual([...page.matchAll(/<nav class="chg-jump"[^>]*>(.*?)<\/nav>/g)].flatMap((m) => [...m[1].matchAll(/href="#(\w+)"/g)].map((x) => x[1])), [...page.matchAll(/<section class="chg-subj" id="(\w+)"/g)].map((m) => m[1]).sort());
  // Courses whose requisites changed and nothing else share one line in their subject, each code its own anchor.
  const before = chgCat('2025–26', 2025, [kCourse('AFM100', 'One', { prereq: needs('AFM001') }), kCourse('AFM101', 'Two', { antireq: needs('AFM001') }), kCourse('AFM102', 'Three', { prereq: needs('AFM001') }), kCourse('AFM103', 'Four')]);
  const after = chgCat('2026–27', 2026, [kCourse('AFM100', 'One', { prereq: needs('AFM002') }), kCourse('AFM101', 'Two', { antireq: needs('AFM002') }), kCourse('AFM102', 'Three, Renamed', { prereq: needs('AFM002') }), kCourse('AFM103', 'Four')]);
  const rq = diffCatalogs(before, after);
  const rqPage = changesYearPage({ diff: rq, diffs: [rq], known: new Set(['AFM100']), builtAt: new Date('2026-12-01'), version: 'v' });
  assert.match(rqPage, /<li id="AFM102" data-s="[^"]*">.*?renamed from “Three”; prerequisites changed<\/span><\/li><li class="reqs" data-s="afm100 afm 100 afm101 afm 101 requisites[^"]*"><span class="ct">Requisites changed, nothing else<\/span> <span class="cw"><a id="AFM100" title="One: prerequisites changed" class="cc" href="\/afm100\/">AFM 100<\/a>, <span id="AFM101" title="Two: antirequisites changed" aria-label="AFM 101" class="cc">101<\/span><\/span><\/li><\/ul>/, 'the subject said once; the full code for a screen reader');
  assert.match(subjectChangesSection(rq, 'AFM', new Set()), /<li class="reqs"[^>]*><span class="ct">Requisites changed, nothing else<\/span> <span class="cw"><span title="One: prerequisites changed" class="cc">AFM 100<\/span>, /, 'no anchors on a subject page');
  // A year with nothing changed still has its page, and says so.
  const still = diffCatalogs(next, chgCat('2027–28', 2027, [...next.courses.values()]));
  assert.equal(still.items.size, 0);
  assert.deepEqual(statWords(still), []);
  const quiet = changesYearPage({ diff: still, diffs: [d, still], known, builtAt: new Date('2027-12-01'), version: 'v' });
  assert.match(quiet, /Course by course, against 2026–27\. Nothing that uwloo compares changed\./);
  assert.doesNotMatch(quiet, /Check these against your plan/);
  assert.match(changesIndexPage({ diffs: [d, still], builtAt: new Date('2027-12-01'), version: 'v' }), /2027–28<\/a> <span class="t">nothing uwloo compares changed/);
  // Kinds left out are said on the page.
  d.skipped = [{ kind: 'listings', n: 900 }];
  assert.match(changesYearPage({ diff: d, diffs: [d], known, builtAt: new Date('2026-12-01'), version: 'v' }), /Not compared for this year: cross-listings\./);
});

test('pathways: what changed since the calendar a plan follows', async () => {
  const PE = await import('../site/pathways/engine.js');
  // As the build writes it (changes.mjs's compactChanges), by the year each calendar took effect.
  const ch = {
    2022: { SPCOM100: { t: ['COMMST100'], r: 1 }, COMMST100: { w: ['SPCOM100'] }, OLD100: { t: [] } },
    2024: { COMMST100: { t: ['COMM100'], r: 1 }, COMM100: { w: ['COMMST100'], u: [0.5, 0.25] }, AVIA416: { g: ['ENVS416'] }, PHIL250: { u: [0.5, 1] } },
    2026: {
      AVIA416: { u: [1, 0.5], l: ['GEOG416', 'ENVS416'] },
      GEOG416: { t: ['AVIA416'] },
      GEOG408: { u: [1, 0.5] },
      GEOG281: { t: ['GDS281'], r: 1 },
      GDS281: { w: ['GEOG281'] },
      HIST299: { t: [] },
      PHIL250: { u: [1, 0.5] },
      SOC327: { l: ['LS327'] },
      LS327: { l: ['SOC327'] },
    },
  };
  assert.equal(PE.fallOf(2026), 1269);
  const since = (y, code) => PE.changesSince(ch, y, code);
  const fmt = (c) => c.replace(/^([A-Z]+)/, '$1 ');
  const words = (y, code) => PE.changeWords(since(y, code), fmt).join('; ');
  // The course that's worth less and lost a code, from each of its codes.
  assert.deepEqual(since(2023, 'AVIA416'), { code: 'AVIA416', when: { units: 2026, lost: 2026, gained: 2024 }, units: [1, 0.5], lost: ['GEOG416'] });
  assert.equal(words(2023, 'AVIA416'), 'worth 0.50 units from Fall 2026 (1.00 before); no longer also GEOG 416', 'a listing gained and lost again since isn’t news');
  assert.deepEqual(since(2025, 'AVIA416').lost, ['ENVS416', 'GEOG416']);
  assert.deepEqual(since(2023, 'GEOG416'), { code: 'GEOG416', when: { units: 2026, lost: 2026 }, left: 2026, how: 'listing', now: ['AVIA416'], units: [1, 0.5], lost: ['ENVS416'] });
  assert.equal(PE.changeWords({ ...since(2025, 'GEOG416'), lost: undefined }, fmt).join('; '), 'dropped as a code from Fall 2026: the course carries on as AVIA 416; now worth 0.50 units (1.00 before)');
  // Nothing after the calendar you follow is nothing.
  assert.equal(since(2026, 'AVIA416'), null);
  assert.equal(since(2023, 'CS135'), null);
  assert.equal(PE.changesSince({}, 2020, 'CS135'), null);
  assert.equal(PE.changesSince(undefined, 2020, 'CS135'), null);
  // Renumbered, then renumbered again and worth less: followed to what it is today.
  assert.deepEqual(since(2021, 'SPCOM100'), { code: 'SPCOM100', when: { units: 2024 }, left: 2022, how: 'renumbered', now: ['COMM100'], units: [0.5, 0.25] });
  assert.equal(words(2021, 'SPCOM100'), 'now COMM 100, from Fall 2022; now worth 0.25 units (0.50 before)');
  assert.equal(words(2023, 'COMMST100'), 'now COMM 100, from Fall 2024; now worth 0.25 units (0.50 before)');
  assert.equal(since(2023, 'SPCOM100'), null, 'it had already gone by then: COMMST 100 is what a 2023–24 plan names');
  assert.equal(words(2025, 'HIST299'), 'left the calendar in Fall 2026');
  assert.equal(words(2025, 'GEOG281'), 'now GDS 281, from Fall 2026');
  // Units that went up and came back down haven't changed for someone from before both.
  assert.equal(since(2023, 'PHIL250'), null);
  assert.deepEqual(since(2024, 'PHIL250').units, [1, 0.5]);
  // Two courses that stopped being one: each lost the other, and both stay.
  assert.equal(words(2025, 'SOC327'), 'no longer also LS 327');
  // Every code that left, and what it is today; a number in use again today isn't the one that left.
  const gone = PE.leavers(ch, (c) => c === 'OLD100');
  assert.deepEqual([...gone.keys()].sort(), ['COMMST100', 'GEOG281', 'GEOG416', 'HIST299', 'SPCOM100']);
  assert.deepEqual(gone.get('SPCOM100'), { left: 2022, now: ['COMM100'], how: 'renumbered' });
  assert.deepEqual(gone.get('GEOG416'), { left: 2026, now: ['AVIA416'], how: 'listing' });
  assert.deepEqual(gone.get('HIST299'), { left: 2026, now: [], how: 'gone' });
  assert.equal(PE.leavers(undefined).size, 0);
  // An older plan read with today's codes: its lists, the courses its rules in words leave out, its substitutions.
  const live = (title) => [title, 0.5, 0, 0, 0, [4, 4, 4]];
  const rows = { COMM100: live('Communication'), AVIA416: live('Aviation Sustainability'), GDS281: live('GIS'), CS135: live('Programs'), ENVS416: [...live('Old'), [], 1] };
  const plan = {
    s: 'x',
    req: [
      {
        h: 'Required',
        r: [
          { r: 'all', c: ['SPCOM100', 'CS135'] },
          { r: 'n', n: 1, c: ['AVIA416', 'GEOG416'] },
          { g: 'n', n: 1, i: [{ r: 'all', c: ['GEOG281'] }, { r: 'all', c: ['HIST299'] }] },
          { t: 'Two COMMST courses, excluding COMMST 100', nc: 2, subj: ['COMMST'], no: ['COMMST100'] },
        ],
        l: [{ h: 'More', r: [{ r: 'not', c: ['GEOG416', 'CS135'] }], l: [] }],
      },
    ],
    sub: [{ t: 'SPCOM 100 in place of CS 135', a: ['SPCOM100'], b: ['CS135'] }],
  };
  const untouched = JSON.stringify({ r: 'all', c: ['CS135'] });
  const other = { req: [{ h: 'x', r: [JSON.parse(untouched)], l: [] }] };
  assert.deepEqual(PE.codesToday(plan, gone, rows), { COMM100: 'SPCOM100', AVIA416: 'GEOG416', GDS281: 'GEOG281' });
  assert.deepEqual(plan.req[0].r[0].c, ['COMM100', 'CS135'], 'followed through both of its new codes');
  assert.deepEqual(plan.req[0].r[1], { r: 'n', n: 1, c: ['AVIA416'] }, 'two codes of one course are one');
  assert.deepEqual(plan.req[0].r[2].i.map((n) => n.c), [['GDS281'], ['HIST299']], 'a course that’s gone keeps its code');
  assert.deepEqual(plan.req[0].r[3].no, ['COMM100']);
  assert.deepEqual(plan.req[0].l[0].r[0].c, ['AVIA416', 'CS135']);
  assert.deepEqual(plan.sub[0].a, ['COMM100']);
  assert.deepEqual(PE.codesToday(other, gone, rows), {});
  assert.equal(JSON.stringify(other.req[0].r[0]), untouched);
  assert.deepEqual(PE.codesToday({}, gone, rows), {});
  // A course is worth what it was worth in the term it's taken, and is the codes it had then.
  assert.equal(PE.unitsAt(ch, 'AVIA416', '1261', 0.5), 1, 'Winter 2026, before the 2026–27 calendar');
  assert.equal(PE.unitsAt(ch, 'AVIA416', '1269', 0.5), 0.5);
  assert.equal(PE.unitsAt(ch, 'AVIA416', '1271', 0.5), 0.5);
  assert.equal(PE.unitsAt(ch, 'PHIL250', '1239', 0.5), 0.5, 'before it went up');
  assert.equal(PE.unitsAt(ch, 'PHIL250', '1249', 0.5), 1);
  assert.equal(PE.unitsAt(ch, 'CS135', '1239', 0.5), 0.5);
  assert.equal(PE.unitsAt({}, 'CS135', '1239', 0.5), 0.5);
  assert.deepEqual(PE.listedAt(ch, 'AVIA416', '1261'), ['ENVS416', 'GEOG416']);
  assert.deepEqual(PE.listedAt(ch, 'AVIA416', '1239'), ['GEOG416'], 'before ENVS 416 was added');
  assert.deepEqual(PE.listedAt(ch, 'AVIA416', '1269'), []);
});

test('topics: codes, sections and topic numbers at the start of a line', async () => {
  const { leadingCodes } = await import('./lib/topics.mjs');
  const lc = (s, bare, o) => {
    const r = leadingCodes(s, bare, o);
    return r && [r.codes.join('/'), r.sec, r.num, r.rest];
  };
  assert.deepEqual(lc('CS 886 SEM 001 Adv Topics in AI: Learning Theory'), ['CS886', 'SEM 001', null, 'Adv Topics in AI: Learning Theory']);
  assert.deepEqual(lc('ECE 750 Topic 29 Topics in Software Engineering'), ['ECE750', null, 29, 'Topics in Software Engineering']);
  assert.deepEqual(lc('ECE 750T35 Formal Methods'), ['ECE750', null, 35, 'Formal Methods']);
  assert.deepEqual(lc('PSCI 683-001: Gender and Politics'), ['PSCI683', '001', null, 'Gender and Politics'], 'a hyphen and a lower number: a section');
  assert.deepEqual(lc('GER 601-701 Approaches in Linguistics'), ['GER601/GER701', null, null, 'Approaches in Linguistics'], 'a hyphen and a higher level: two courses');
  assert.deepEqual(lc('HIST 691B Sec 04 Readings'), ['HIST691B', '004', null, 'Readings']);
  assert.deepEqual(lc('ARCH 684_002 Coding Design'), ['ARCH684', '002', null, 'Coding Design']);
  assert.deepEqual(lc('PMATH 433/733 - Model Theory'), ['PMATH433/PMATH733', null, null, 'Model Theory']);
  assert.deepEqual(lc('PD 98 Technical Skills in the Workplace'), ['PD98', null, null, 'Technical Skills in the Workplace']);
  assert.deepEqual(lc('700 - Rhetorical Studies (RCD/XDM/LIT)', 'ENGL'), ['ENGL700', null, null, 'Rhetorical Studies (RCD/XDM/LIT)'], 'English’s bare numbers');
  assert.equal(lc('CS497 is a project-based course in which', null, { strict: true }), null, 'running text isn’t an offering');
});

test('topics: what an offering is about, against the course’s calendar title', async () => {
  const { topicOf, topicList } = await import('./lib/topics.mjs');
  const AI = 'Advanced Topics in Artificial Intelligence';
  assert.equal(topicOf(['Adv Topics in AI: Learning Theory for Modern AI - Transformers and Large Language Models'], AI), 'Learning Theory for Modern AI - Transformers and Large Language Models', 'the abbreviated title is the course’s; its own dash stays');
  assert.equal(topicOf(['Adv Topics in AI: Topics in Language Modelling'], AI), 'Topics in Language Modelling');
  assert.equal(topicOf(['Advanced Topics in Data Structures: Time and Space Efficiency', 'Advanced Topics in Data Structures: Time and Space Efficiency course introduction on YouTube'], 'Advanced Topics in Data Structures'), 'Time and Space Efficiency');
  assert.equal(topicOf(['Special Topics in History', 'Topic: Canada in War and Peace'], 'Special Topics in History'), 'Canada in War and Peace');
  assert.equal(topicOf(['Topics in Combinatorics:', 'Random Graphs'], 'Topics in Combinatorics'), 'Random Graphs', 'C&O: the topic on the line after');
  assert.equal(topicOf(['Structural Dynamics and Earthquake Engineering'], 'Topics in Structural Engineering'), 'Structural Dynamics and Earthquake Engineering', 'a topics course’s whole line');
  assert.equal(topicOf(['Modular Forms - online delivery'], 'Topics in Number Theory'), 'Modular Forms');
  assert.equal(topicOf(['Austen’s Rhetorics (LIT/RCD)'], 'Studies in the Restoration and Eighteenth Century'), 'Austen’s Rhetorics', 'English’s stream tags go');
  assert.equal(topicOf(['Advanced Topics in Software Engineering'], 'Advanced Topics in Software Engineering'), null, 'just the title');
  assert.equal(topicOf(['Topics in Sociolinguistics', 'Prerequisite: previous coursework in linguistics'], 'Topics in Sociolinguistics'), null, 'a note isn’t a topic');
  assert.equal(topicOf(['Topics in Combinatorics', 'TBA'], 'Topics in Combinatorics'), null);
  // Other courses: only what the page marks as the topic.
  assert.equal(topicOf(['Measure Theory', '2:30-3:20MWF MC 4020'], 'Measure Theory'), null, 'when and where it runs');
  assert.equal(topicOf(['Fundamentals of Optimization', 'Hybrid'], 'Fundamentals of Optimization'), null);
  assert.equal(topicOf(['Thesis Research and Design I Studio - Organic & Anorganic Architecture'], 'Thesis Research and Design Studio I'), 'Organic & Anorganic Architecture', 'a studio’s theme after its whole title');
  assert.equal(topicOf(['Advanced Rhetorical Study', 'Topic: Literature for an Ailing Planet'], 'Advanced Rhetorical Study'), 'Literature for an Ailing Planet');
  // The Graduate Calendar's numbered lists.
  assert.deepEqual(topicList('\n<div class="field-item even">1 Probabalistic Methods in Discrete Math<br>\r\n2 Random Structures<br>\r\n13 Graph Spectra &amp\r\nQuantum Walk<br>\r\n2 Again'), [
    { n: 1, t: 'Probabalistic Methods in Discrete Math' },
    { n: 2, t: 'Random Structures' },
    { n: 13, t: 'Graph Spectra & Quantum Walk' },
  ]);
});

test('topics: reading departments’ pages', async () => {
  const { readPage, termLinks } = await import('./lib/topics.mjs');
  const brief = (rows) => rows.map((r) => [r.term, r.codes.join('/'), r.sec, r.num, r.lines.join(' | '), r.people, r.url]);
  // CS: a table per term, a link on the code to the course's own site (anchor and all).
  const cs = readPage(
    `<main><h2>Fall 2026</h2><table><thead><tr><th>Instructor</th><th>Area</th><th>Number</th><th>Title</th></tr></thead><tbody>
    <tr><td>&nbsp;</td><td>Artificial Intelligence</td><td><a href="https://watcl-lab.github.io/cs886-learning-theory/#paper-presentations">CS 886 SEM 001</a></td><td>Adv Topics in AI: Learning Theory for Modern AI</td></tr>
    <tr><td>Wong, A.</td><td>Artificial Intelligence</td><td>CS 886 SEM 002</td><td>Adv Topics in AI: Vision-Language Models</td></tr></tbody></table>
    <h2>Winter 2027</h2><p>CS497 is a project-based course in which students build.</p></main>`,
    { url: 'https://cs.uwaterloo.ca/current-graduate-students/courses/current-course-offerings/fall-2026' },
  );
  assert.deepEqual(brief(cs), [
    ['1269', 'CS886', 'SEM 001', null, 'Adv Topics in AI: Learning Theory for Modern AI', null, 'https://watcl-lab.github.io/cs886-learning-theory/#paper-presentations'],
    ['1269', 'CS886', 'SEM 002', null, 'Adv Topics in AI: Vision-Language Models', 'Wong, A.', null],
  ]);
  // SYDE: a row per topic under the course's.
  const syde = readPage(
    `<main><h1>Winter 2022 Courses</h1><table><tr><td>SYDE 750</td><td>Topics in Systems Modelling</td><td>&nbsp;</td></tr>
    <tr><td>&nbsp;</td><td><a href="/x/syde_750-29.pdf">Topic 29: Non-Linear Systems (PDF)</a></td><td><a href="/systems-design-engineering/profile/eabdel">Eihab Abdel-Rahman</a></td></tr>
    <tr><td>&nbsp;</td><td>Topic 47: Humanoid Robotics</td><td>Katja Mombaur</td></tr>
    <tr><td>SYDE 720</td><td>Topics in Computation</td><td></td></tr><tr><td></td><td>None</td><td></td></tr></table></main>`,
    { url: 'https://uwaterloo.ca/systems-design-engineering/winter-2022-courses' },
  );
  assert.deepEqual(
    brief(syde).map((r) => r.slice(0, 6)),
    [
      ['1221', 'SYDE750', null, null, 'Topics in Systems Modelling', null],
      ['1221', 'SYDE750', null, 29, 'Topics in Systems Modelling | Topic: Non-Linear Systems (PDF)', 'Eihab Abdel-Rahman'],
      ['1221', 'SYDE750', null, 47, 'Topics in Systems Modelling | Topic: Humanoid Robotics', 'Katja Mombaur'],
      ['1221', 'SYDE720', null, null, 'Topics in Computation', null],
    ],
  );
  // German: the term in a sentence; two courses in one cell; a professor in brackets; "Topic title:" as a heading.
  const ger = readPage(
    `<main><p>Below are the seminars available during the Winter 2026 term.</p><h2>GER 613/713: Topics in Discourse Analysis</h2><h3>Topic title: Grammar and Cooperation: Games</h3>
    <h2>Fall 2021 Graduate Seminars</h2><table><tr><td><p>GER 620 / 720</p><p>Topics in German Literature &amp; Culture: Kafka Classical Short Stories</p><p>(Malone)</p><p>GER 600 / 700</p><p>Methods of Research</p><p>(Skidmore)</p></td><td>TBA</td></tr></table></main>`,
    { url: 'https://uwaterloo.ca/germanic-slavic-studies/graduate/graduate-seminars' },
  );
  assert.deepEqual(
    brief(ger).map((r) => r.slice(0, 6)),
    [
      ['1261', 'GER613/GER713', null, null, 'Topics in Discourse Analysis | Topic title: Grammar and Cooperation: Games', null],
      ['1219', 'GER620/GER720', null, null, 'Topics in German Literature & Culture: Kafka Classical Short Stories TBA', 'Malone'].slice(0, 4).concat(brief(ger)[1].slice(4, 6)),
      ['1219', 'GER600/GER700', null, null, brief(ger)[2][4], 'Skidmore'],
    ],
  );
  assert.match(brief(ger)[1][4], /^Topics in German Literature & Culture: Kafka Classical Short Stories/);
  assert.equal(brief(ger)[1][5], 'Malone');
  // Pure Math: a link to someone's page is who teaches it; Political Science: a table's caption is its term.
  const pm = readPage(
    `<main><h2>Spring 2025</h2><ul><li><a href="https://uwaterloo.ca/academic-calendar/x">PMATH 450/650</a>&nbsp;- Measure Theory - <a href="https://uwaterloo.ca/pure-mathematics/contacts/blake-madill">Blake Madill</a></li>
    <li>PMATH 940 - Fermat’s Last Theorem - Instructor: <a href="https://uwaterloo.ca/pure-mathematics/contacts/x">Ann Lee</a></li></ul>
    <table><caption>Spring 2022 graduate courses</caption><thead><tr><th>Course code</th><th>Course name</th></tr></thead><tbody><tr><td>PSCI 672</td><td>Special Topics in Political Science</td></tr></tbody></table></main>`,
    { url: 'https://uwaterloo.ca/pure-mathematics/past-course-offerings' },
  );
  assert.deepEqual(brief(pm).map((r) => r.slice(0, 6)), [
    ['1255', 'PMATH450/PMATH650', null, null, 'Measure Theory', 'Blake Madill'],
    ['1255', 'PMATH940', null, null, 'Fermat’s Last Theorem', 'Ann Lee'],
    ['1225', 'PSCI672', null, null, 'Special Topics in Political Science', null],
  ]);
  // Index pages: links whose text names a term.
  assert.deepEqual(termLinks('<a href="/x/fall-2026">Fall 2026</a> <a href="https://elsewhere.ca/w27">Winter 2027</a> <a href="/x/about">About</a> <a href="/x/w2014">Winter 2014 Courses</a>', 'https://cs.uwaterloo.ca/x/'), [
    { url: 'https://cs.uwaterloo.ca/x/fall-2026', term: '1269' },
    { url: 'https://cs.uwaterloo.ca/x/w2014', term: '1141' },
  ]);
});

test('topics: kept rows, merged by term, and what the site makes of them', async () => {
  const { mergeTerm, toKept, topicsByCourse, officialTopics, topicsSection, topicsPage } = await import('./lib/topics.mjs');
  const row = (codes, sec, num, lines, extra = {}) => ({ term: '1269', codes, sec, num, lines, desc: null, people: null, url: null, ...extra });
  const old = mergeTerm(null, '1269', new Map([['cs-grad', [toKept(row(['CS886'], 'SEM 001', null, ['Adv Topics in AI: Old']), 'cs-grad')]], ['ece-grad', [toKept(row(['ECE750'], null, 29, ['Topics in Software Engineering']), 'ece-grad')]]]), '2026-09-01');
  assert.deepEqual(old.rows[0], { s: 'cs-grad', c: ['CS886'], k: 'SEM 001', x: ['Adv Topics in AI: Old'] });
  assert.equal(toKept(row(['GER615'], null, null, ['Topics in Language Education'], { desc: 'If you have questions, contact James Skidmore (js@uwaterloo.ca) or x.y@gmail.com.' }), 'ger-grad').d, 'If you have questions, contact James Skidmore or.', 'no email addresses kept');
  // A source read again replaces its rows for the term; another's stay.
  const next = mergeTerm(old, '1269', new Map([['cs-grad', [toKept(row(['CS886'], 'SEM 001', null, ['Adv Topics in AI: Learning Theory'], { url: 'https://x.ca/886' }), 'cs-grad'), toKept(row(['CS886'], 'SEM 002', null, ['Adv Topics in AI: Vision-Language Models']), 'cs-grad')]]]), '2026-09-08');
  assert.deepEqual(next.rows.map((r) => `${r.s} ${r.c} ${r.k ?? ''} ${r.x}`), ['cs-grad CS886 SEM 001 Adv Topics in AI: Learning Theory', 'cs-grad CS886 SEM 002 Adv Topics in AI: Vision-Language Models', 'ece-grad ECE750  Topics in Software Engineering']);
  assert.equal(next.read, '2026-09-08');
  assert.equal(mergeTerm(next, '1269', new Map([['cs-grad', next.rows.filter((r) => r.s === 'cs-grad')]]), '2026-09-15').read, '2026-09-08', 'unchanged keeps its date');
  // Numbered offerings take the Graduate Calendar's name for their number.
  const official = officialTopics({ archive: { nodes: { a: { s: 'ECE', cat: '750', topics: '<div>28 Program Analysis<br>29 Automated Program Verification</div>' } } }, entries: { 'CO739~0000aaaa': { x: ['1 Probabilistic Methods', '2 Random Structures'], d: [] } } });
  assert.deepEqual(official.get('ECE750'), [{ n: 28, t: 'Program Analysis' }, { n: 29, t: 'Automated Program Verification' }]);
  assert.equal(official.get('CO739').length, 2);
  const titles = { CS886: 'Advanced Topics in Artificial Intelligence', ECE750: 'Topics in Software Engineering' };
  const topics = topicsByCourse([next], { titleOf: (c) => titles[c] ?? null, official });
  assert.deepEqual(topics.get('CS886').get('1269'), [
    { sec: 'SEM 001', num: null, t: 'Learning Theory', u: 'https://x.ca/886', p: null, d: null, src: 'cs-grad' },
    { sec: 'SEM 002', num: null, t: 'Vision-Language Models', u: null, p: null, d: null, src: 'cs-grad' },
  ]);
  assert.equal(topics.get('ECE750').get('1269')[0].t, 'Automated Program Verification');
  // A course page's Topics.
  const html = topicsSection('CS886', topics.get('CS886'), { curTerm: '1269', official: [] });
  assert.match(html, /<th scope="rowgroup" rowspan="2">Fall 2026<\/th><td>SEM 001<\/td><td class="tp"><a href="https:\/\/x\.ca\/886">Learning Theory<\/a><\/td><\/tr>/);
  assert.doesNotMatch(html, /Taught by/, 'no empty column');
  assert.match(html, /From <a href="https:\/\/cs\.uwaterloo\.ca\/[^"]+">Cheriton School of Computer Science: graduate course offerings<\/a>/);
  const list = topicsSection('ECE750', new Map(), { curTerm: '1269', official: official.get('ECE750') });
  assert.match(list, /<ol class="tp-list"><li value="28">Program Analysis<\/li><li value="29">Automated Program Verification<\/li><\/ol>/);
  assert.match(list, /From the Graduate Calendar’s topic list\. Quest/);
  assert.doesNotMatch(topicsSection('ECE750', new Map(), { curTerm: '1269', official: official.get('ECE750'), gone: true }), /Quest and|Schedule of Classes/, 'no longer offered: nothing to check it against');
  assert.equal(topicsSection('CS135', new Map(), { curTerm: '1269' }), '');
  // /topics/.
  const page = topicsPage({ topics, curTerm: '1269', titleOf: (c) => titles[c], facultyOf: (c) => (c.startsWith('CS') ? 'mat' : 'eng'), sources: { 'cs-grad': { read: '2026-12-01' } }, official, builtAt: new Date(), version: 'v' });
  assert.match(page, /<li><span class="tpc"><a class="cc" href="\/cs886\/#topics-h">CS 886<\/a> <span class="t">SEM 001<\/span><\/span><span class="tpt"><a href="https:\/\/x\.ca\/886">Learning Theory<\/a><small>Advanced Topics in Artificial Intelligence<\/small><\/span><\/li>/);
  assert.match(page, /<h3 class="fac f-eng">Engineering<\/h3>\n<ul class="tpl f-eng">[\s\S]*ECE 750[\s\S]*Topic 29/);
  assert.match(page, /read 2026-12-01/);
  const bySubject = topicsPage({ topics, curTerm: '1269', titleOf: (c) => titles[c], facultyOf: () => null, subjectName: (s) => ({ CS: 'Computer Science' })[s], builtAt: new Date(), version: 'v' });
  assert.match(bySubject, /<h3>CS · Computer Science<\/h3>/, 'by subject when faculties aren’t known');
  assert.doesNotMatch(bySubject, /<h3>Other<\/h3>/);
});

test('topics: a section table names each section’s topic', async () => {
  const { coursePage } = await import('./lib/render.mjs');
  const course = { code: 'CS886', subject: 'CS', number: '886', subjectName: 'Computer Science', title: 'Advanced Topics in Artificial Intelligence', units: 0.5, crossListed: [], prereq: null, antireq: null, coreq: null, description: '', notesHtml: '' };
  const sec = (s, cls) => ({ comp: 'SEM', sec: s, cls, cap: 30, enrl: 10, meets: [] });
  const page = (list, topics) =>
    coursePage({ course, cat: { level: 'grad', label: 'Fall 2026', status: 'current', pageUrl: 'https://x/' }, known: { has: () => false }, leadsTo: [], history: { ug: [], grad: [], old: [] }, strip: null, hint: null, sectionsByTerm: [{ term: '1269', list, topics }], curTerm: '1269', subjectHref: '/1269/cs/', builtAt: new Date(), version: 'v', topics: '<section id="tp"></section>' });
  const two = page([sec('001', 4001), sec('002', 4002)], [{ sec: 'SEM 002', t: 'Vision-Language Models', u: 'https://v.ca/' }, { sec: 'SEM 001', t: 'Learning Theory' }]);
  assert.match(two, /<th scope="col">Section<\/th><th scope="col">Topic<\/th><th scope="col">Class<\/th>/);
  assert.match(two, /<tr><td>SEM 001<\/td><td class="tp">Learning Theory<\/td><td>4001<\/td>/);
  assert.match(two, /<tr><td>SEM 002<\/td><td class="tp"><a href="https:\/\/v\.ca\/">Vision-Language Models<\/a><\/td>/);
  assert.match(two, /<section id="tp"><\/section>\s*<section aria-labelledby="sec-1269">/, 'Topics, then the sections');
  assert.match(page([sec('001', 4001)], [{ sec: null, t: 'Graph Neural Networks' }]), /<td class="tp">Graph Neural Networks<\/td>/, 'one section, one topic');
  const loose = page([sec('001', 4001), sec('002', 4002)], [{ sec: null, t: 'A' }, { sec: null, t: 'B' }]);
  assert.doesNotMatch(loose, /<th scope="col">Topic/);
  assert.match(loose, /Topics this term: A; B \(<a href="#topics-h">which section<\/a> isn’t posted\)\./);
  assert.doesNotMatch(page([sec('001', 4001)], []), /<th scope="col">Topic|class="tp"|Topics this term/);
});

test('topics: the weekly reader follows robots.txt, keeps every term, and reads past terms once', async () => {
  const { mkdtemp, readFile: rf, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { fetcher, main } = await import('./topics.mjs');
  // robots.txt: a disallowed path isn't fetched; a host without one is fine.
  const asked = [];
  const fake = async (url) => {
    asked.push(url);
    if (url === 'https://a.ca/robots.txt') return { ok: true, status: 200, url, text: async () => 'User-agent: *\nDisallow: /private/\n' };
    if (url === 'https://b.ca/robots.txt') return { ok: false, status: 404, url, text: async () => '' };
    return { ok: true, status: 200, url, text: async () => '<main>ok</main>' };
  };
  const get = fetcher({ fetchImpl: fake, pause: 0, log: { warn() {} } });
  assert.equal((await get('https://a.ca/private/x')).status, 'robots');
  assert.equal((await get('https://a.ca/public/x')).status, 200);
  assert.equal((await get('https://b.ca/x')).status, 200);
  assert.ok(!asked.includes('https://a.ca/private/x'));
  // Two runs over a CS-like index: the second sees a term dropped from the page and keeps it.
  const dir = await mkdtemp(`${tmpdir()}/topics-`);
  try {
    const index = 'https://cs.uwaterloo.ca/current-graduate-students/courses/current-course-offerings';
    const page = (term, title) => `<main><h1>${term} course offerings</h1><table><tr><td>CS 886 SEM 001</td><td>Adv Topics in AI: ${title}</td></tr></table></main>`;
    const site = (terms) => {
      const pages = { [index]: `<main>${terms.map(([t]) => `<a href="${index}/${t.toLowerCase().replace(' ', '-')}">${t}</a>`).join(' ')}</main>` };
      for (const [t, title] of terms) pages[`${index}/${t.toLowerCase().replace(' ', '-')}`] = page(t, title);
      return async (url) => (pages[url] ? { status: 200, url, html: pages[url] } : { status: 404, url, html: '' });
    };
    const quiet = { log() {}, warn() {} };
    await main(['--only', 'cs-grad'], { now: new Date('2026-12-04'), dir, get: site([['Fall 2026', 'Learning Theory'], ['Winter 2027', 'Graph Neural Networks']]), log: quiet });
    const f = JSON.parse(await rf(`${dir}/1269.json`, 'utf8'));
    assert.deepEqual(f.rows, [{ s: 'cs-grad', c: ['CS886'], k: 'SEM 001', x: ['Adv Topics in AI: Learning Theory'] }]);
    await main(['--only', 'cs-grad'], { now: new Date('2027-02-04'), dir, get: site([['Winter 2027', 'Graph Neural Networks (changed)']]), log: quiet });
    assert.deepEqual(JSON.parse(await rf(`${dir}/1269.json`, 'utf8')).rows, f.rows, 'Fall 2026 stays after the page drops it');
    assert.match(JSON.parse(await rf(`${dir}/1271.json`, 'utf8')).rows[0].x[0], /\(changed\)/);
    const meta = JSON.parse(await rf(`${dir}/sources.json`, 'utf8'));
    assert.equal(meta['cs-grad'].read, '2027-02-04');
  } finally {
    await rmr(dir, { recursive: true, force: true });
  }
});

test('topics archive: reads saved copies, fills gaps, lets live win', async () => {
  const { mkdtemp, readFile: rf, rm: rmr } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { main, readArchived, cdxUrl, snapshotUrl, parseCdx, pickSnapshots, DEFAULT_ARCHIVE } = await import('./topics-archive.mjs');

  // The two Wayback addresses, built right.
  assert.match(cdxUrl('https://uwaterloo.ca/x', { from: 2015 }), /web\.archive\.org\/cdx\/search\/cdx\?url=https%3A%2F%2Fuwaterloo\.ca%2Fx&.*&from=2015/);
  assert.equal(snapshotUrl('20200101000000', 'https://u/x'), 'https://web.archive.org/web/20200101000000id_/https://u/x');

  // CDX parsing, then one snapshot per distinct content, HTML only, capped and spread.
  const cdx = (orig, caps) => JSON.stringify([['timestamp', 'original', 'statuscode', 'digest', 'mimetype'], ...caps.map(([ts, d, m]) => [ts, orig, '200', d, m ?? 'text/html'])]);
  const parsed = parseCdx(cdx('https://u/x', [['20190101000000', 'A'], ['20190601000000', 'A'], ['20200101000000', 'B'], ['20200601000000', 'C', 'application/pdf']]));
  assert.equal(parsed.length, 4);
  assert.deepEqual(pickSnapshots(parsed, { max: 24 }).map((r) => r.digest), ['A', 'B'], 'dedupe by digest, drop non-HTML');
  const many = parseCdx(cdx('https://u/x', Array.from({ length: 50 }, (_, i) => [String(20000101000000 + i), `D${i}`])));
  assert.equal(pickSnapshots(many, { max: 10 }).length, 10, 'capped');

  // An address another reader has, or none may read, is never looked up on the Wayback Machine.
  const asked = [];
  const spyGet = async (url) => {
    if (/cdx\/search/.test(url)) asked.push(new URL(url).searchParams.get('url'));
    return { status: 200, url, html: JSON.stringify([['timestamp', 'original', 'statuscode', 'digest']]) };
  };
  await readArchived({ id: 'z', name: 'z', pages: ['https://classes.uwaterloo.ca/foo', 'https://outline.uwaterloo.ca/bar', 'https://uwaterloo.ca/ok'] }, spyGet, { budget: { n: 400 }, log: { warn() {}, log() {} } });
  assert.deepEqual(asked, ['https://uwaterloo.ca/ok'], 'those hosts skipped');

  // An index source: it follows the term links a saved copy of the index had, then reads those pages.
  const IDX = 'https://dept.ca/idx';
  const FALL = 'https://dept.ca/fall-2020';
  const idxGet = async (url) => {
    if (/cdx\/search/.test(url)) {
      const o = new URL(url).searchParams.get('url');
      return { status: 200, url, html: cdx(o, [['20201001000000', 'H1']]) };
    }
    if (url === snapshotUrl('20201001000000', IDX)) return { status: 200, url, html: `<main><a href="${FALL}">Fall 2020</a></main>` };
    if (url === snapshotUrl('20201001000000', FALL)) return { status: 200, url, html: '<main><h1>Fall 2020 courses</h1><table><tr><td>CS 886 SEM 001</td><td>Special Topics: Widgets</td></tr></table></main>' };
    return { status: 404, url, html: '' };
  };
  const idxRes = await readArchived({ id: 'y', name: 'y', index: [IDX] }, idxGet, { budget: { n: 400 }, log: { warn() {}, log() {} } });
  assert.ok(idxRes.rows.some((r) => r.term === '1209' && r.codes.includes('CS886')), 'index term page read from the archive');

  // End to end: a live row for one term is kept; an empty term is filled from a saved copy.
  const WIN = 'https://uwaterloo.ca/religious-studies/undergraduate-studies/courses/winter-courses';
  const page = (term, rows) => `<main><h1>${term} course offerings</h1><table><tr><th>RCS Course</th><th>Title</th></tr>${rows.map(([c, t]) => `<tr><td>${c}</td><td>${t}</td></tr>`).join('')}</table></main>`;
  const snaps = {
    [snapshotUrl('20240115000000', WIN)]: page('Winter 2024', [['100', 'Religions of Asia']]),
    [snapshotUrl('20250115000000', WIN)]: page('Winter 2025', [['100', 'Religions of Asia'], ['220', 'Buddhist Traditions']]),
  };
  const get = async (url) => {
    if (/cdx\/search/.test(url)) {
      const o = new URL(url).searchParams.get('url');
      return { status: 200, url, html: o === WIN ? cdx(o, [['20240115000000', 'W1'], ['20250115000000', 'W2']]) : JSON.stringify([['timestamp', 'original', 'statuscode', 'digest']]) };
    }
    return snaps[url] ? { status: 200, url, html: snaps[url] } : { status: 404, url, html: '' };
  };
  const quiet = { log() {}, warn() {} };
  const dir = await mkdtemp(`${tmpdir()}/arc-`);
  try {
    assert.ok(DEFAULT_ARCHIVE.includes('rcs-ug'));
    await import('node:fs/promises').then((fs) => fs.writeFile(`${dir}/1241.json`, JSON.stringify({ term: '1241', read: '2026-12-01', rows: [{ s: 'rcs-ug', c: ['RCS100'], x: ['Religions of Asia (live)'] }] })));
    const r = await main(['--only', 'rcs-ug'], { now: new Date('2026-12-04'), dir, get, log: quiet });
    assert.deepEqual(r, { terms: 2, written: 1, added: 2 });
    // Winter 2024 keeps its live row untouched.
    assert.deepEqual(JSON.parse(await rf(`${dir}/1241.json`, 'utf8')).rows, [{ s: 'rcs-ug', c: ['RCS100'], x: ['Religions of Asia (live)'] }]);
    // Winter 2025 was empty, so the saved copy fills it.
    const w25 = JSON.parse(await rf(`${dir}/1251.json`, 'utf8')).rows;
    assert.deepEqual(w25.map((r) => r.c[0]).sort(), ['RCS100', 'RCS220']);
    // A report is written beside the term files, and isn't itself a term file.
    const rep = JSON.parse(await rf(`${dir}/archive.json`, 'utf8'));
    assert.deepEqual(rep.sources['rcs-ug'].terms, ['1241', '1251']);
    assert.doesNotMatch('archive.json', /^\d{4}\.json$/);
    // Running again changes nothing (the gap is now filled).
    const again = await main(['--only', 'rcs-ug'], { now: new Date('2026-12-05'), dir, get, log: quiet });
    assert.equal(again.written, 0, 'idempotent');
  } finally {
    await rmr(dir, { recursive: true, force: true });
  }
});

test('topics: data files are well-formed', async () => {
  const { readdir: rd, readFile: rf } = await import('node:fs/promises');
  const { sourceById } = await import('./lib/topics.mjs');
  for (const f of (await rd('data/topics')).filter((f) => /^\d{4}\.json$/.test(f))) {
    const d = JSON.parse(await rf(`data/topics/${f}`, 'utf8'));
    assert.equal(d.term, f.slice(0, 4));
    assert.match(d.read, /^\d{4}-\d{2}-\d{2}$/);
    for (const r of d.rows) {
      assert.ok(sourceById.has(r.s), `${f}: source ${r.s}`);
      assert.ok(r.c.length && r.c.every((c) => /^[A-Z]{2,8}\d{1,3}[A-Z]{0,2}$/.test(c)), `${f}: ${r.c}`);
      assert.ok(Array.isArray(r.x), f);
      if (r.u) assert.match(r.u, /^https?:\/\//);
    }
  }
  const meta = JSON.parse(await rf('data/topics/sources.json', 'utf8'));
  for (const id of Object.keys(meta)) assert.ok(sourceById.has(id), id);
  const g = JSON.parse(await rf('data/grad-topics.json', 'utf8'));
  assert.ok(Object.keys(g.nodes).length > 300);
  for (const n of Object.values(g.nodes)) assert.match(`${n.s}${n.cat}`, /^[A-Z]{2,8}\d{3}[A-Z]?$/);
  // Nothing the security rules keep out: no off-limits hosts read, no personal address anywhere.
  for (const s of sourceById.values()) for (const u of [s.home, ...(typeof s.pages === 'function' ? s.pages(new Date()) : (s.pages ?? [])), ...(s.index ?? [])]) assert.doesNotMatch(u, /classes\.uwaterloo|outline\.uwaterloo|ucalendar\.uwaterloo/);
});

test('topics: the Graduate Calendar archive’s subject and course pages', async () => {
  const { nodeTopics, subjectCourses } = await import('./grad-topics.mjs');
  const subject = `<div class="views-row"><div class="field-content"><a name="739"></a><h2><a name="739">Combinatorics &amp; Optimization (CO) 739 </a><a href="../../node/5630.html">Topics in Combinatorics</a> (0.50) LEC</h2>
<div class="course_id">Course ID: 000273</div></div></div><div class="views-row"><div class="field-content"><h2><a name="743">Combinatorics &amp; Optimization (CO) 743 </a><a href="../../node/5631.html">Matroid Theory</a> (0.50) LEC</h2></div></div>`;
  assert.deepEqual(subjectCourses(subject, 'CO'), [
    { num: '739', path: '/graduate-studies/archive-winter-2024/node/5630.html', title: 'Topics in Combinatorics' },
    { num: '743', path: '/graduate-studies/archive-winter-2024/node/5631.html', title: 'Matroid Theory' },
  ]);
  const node = `<div class="field field-name-field-course-catalog-number field-type-text field-label-above"><div class="field-label">Catalog number:&nbsp;</div><div class="field-items"><div class="field-item even">739</div></div></div>
<div class="field field-name-field-course-topic-titles field-type-text-long field-label-above">
      <div class="field-label">Topic titles:&nbsp;</div>
    <div class="field-items">
            <div class="field-item even">1 Probabalistic Methods in Discrete Math<br>\r\n2 Random Structures<br>\r\n13 Graph Spectra &amp\r\nQuantum Walk</div>
      </div>
</div>`;
  const t = nodeTopics(node);
  assert.equal(t.cat, '739');
  const { topicList } = await import('./lib/topics.mjs');
  assert.deepEqual(topicList(t.topics).map((x) => x.n), [1, 2, 13]);
  assert.equal(nodeTopics(node.replace(/1 Probabalistic[\s\S]*Quantum Walk/, 'N/A')), null);
});

test('topics: the colleges’ and more departments’ pages', async () => {
  const { leadingCodes, readPage, termLinks, topicOf } = await import('./lib/topics.mjs');
  const lc = (s) => {
    const r = leadingCodes(s);
    return r && [r.codes.join('/'), r.sec, r.rest];
  };
  assert.deepEqual(lc('PSYCH 470 001'), ['PSYCH470', '001', '']);
  assert.deepEqual(lc('PSYCH 101 004 J'), ['PSYCH101', '004', 'J']);
  assert.deepEqual(lc('PSYCH 389 002/PSYCH 397 001 (PDF)'), ['PSYCH389/PSYCH397', '002', '(PDF)']);
  // What a topic is, in the ways these pages put it.
  assert.equal(topicOf(['Directed Studies - Elective'], 'Directed Studies - Elective'), null, 'the title itself, separator and all');
  assert.equal(topicOf(['Honours Seminar: Developmental Psychology: Being Bilingual'], 'Honours Seminar in Developmental Psychology'), 'Being Bilingual');
  assert.equal(topicOf(['Honours Seminar: Personality & Clinical Psychology'], 'Honours Seminar in Personality and Clinical Psychology'), null, 'only the title’s own words');
  assert.equal(topicOf(['Topics in Creative Writing (Section 002)', 'Topic: Writers on Creative Writing'], 'Topics in Creative Writing'), 'Writers on Creative Writing');
  assert.equal(topicOf(['Topics in Applied Psychology- Shy Children Secret Strength'], 'Special Topics in Applied Psychology'), 'Shy Children Secret Strength');
  assert.equal(topicOf(['Special Topics in Italian Renaissance Art'], 'Topics in Visual Culture'), 'Italian Renaissance Art');
  assert.equal(topicOf(['Topics in Crytography'], 'Topics in Cryptography'), null, 'one word after "Topics in" is the title misspelled, not a topic');
  assert.equal(topicOf(['Topics in Discourse Analysis (Questions and Answers in Social Interaction)'], 'Topics in Discourse Analysis'), 'Questions and Answers in Social Interaction');
  assert.equal(topicOf(['Music Ensemble (by audition only)'], 'Music Ensemble'), null);
  assert.equal(topicOf(['Advanced Topics in Artificial Intelligence; Theoretical Foundations of Clustering'], 'Advanced Topics in Artificial Intelligence'), 'Theoretical Foundations of Clustering');
  assert.equal(topicOf(['Studies in Medieval Philosophy', "St Jerome's"], 'Studies in Medieval Philosophy'), null, 'where it runs');
  assert.equal(topicOf(['Topics in Feminist Philosophy', 'Winter'], 'Topics in Feminist Philosophy'), null, 'when it runs');
  const brief = (rows) => rows.map((r) => [r.term, r.codes.join('/'), r.sec, r.lines.join(' | '), r.people]);
  // St. Jerome's: a table a term, campus and instructor columns.
  const sju = readPage(
    `<main><p>The following courses are offered at St. Jerome's University in the 2026-2027 academic year.</p><h3>Winter 2027</h3>
    <table><thead><tr><th>Course</th><th>Course title</th><th>Campus</th><th>Instructor</th></tr></thead><tbody>
    <tr><td><a href="https://uwaterloo.ca/academic-calendar/x">PSYCH 363</a></td><td>Special Subjects: Criminal Investigations</td><td>STJ</td><td>McArthur</td></tr>
    <tr><td>RCS 220/PSCI 253</td><td>Religion and Politics</td><td>STJ</td><td>Celestini</td></tr></tbody></table></main>`,
    { url: 'https://uwaterloo.ca/st-jeromes/psychology' },
  );
  assert.deepEqual(brief(sju), [
    ['1271', 'PSYCH363', null, 'Special Subjects: Criminal Investigations', 'McArthur'],
    ['1271', 'RCS220/PSCI253', null, 'Religion and Politics', 'Celestini'],
  ]);
  // Physics: a term and topic as headings under the course's; Applied Math: the term in brackets after the topic.
  const phys = readPage(
    `<main><h2>PHYS 490 Special Topics Courses</h2><h3>Winter 2026: Nanoscale and Quantum Biophysics</h3><p><em><strong>Instructor: Zoya Leonenko</strong></em></p><p>This course will introduce advanced topics in biophysics.</p>
    <h3>AMATH 495/900</h3><ul><li><strong>Introduction to the Mathematics of Deep Learning</strong> (next scheduled offering is Winter 2026)<ul><li>Instructor: Professor Jun Liu</li></ul></li></ul></main>`,
    { url: 'https://uwaterloo.ca/physics-astronomy/x', under: true },
  );
  assert.deepEqual(brief(phys), [
    ['1261', 'PHYS490', null, 'Nanoscale and Quantum Biophysics', 'Zoya Leonenko'],
    ['1261', 'AMATH495/AMATH900', null, 'Introduction to the Mathematics of Deep Learning', 'Jun Liu'],
  ]);
  assert.match(readPage(`<main><h2>PHYS 490 Special Topics Courses</h2><h3>Winter 2026: Nanoscale</h3><p>This course will introduce advanced topics.</p></main>`, { url: 'https://x.ca/', under: true })[0].desc, /introduce advanced topics/);
  // Knowledge Integration: a term's table inside another table's caption, then the next term's name.
  const ki = readPage(
    `<main><table><caption><table><caption><p><strong>Fall 2026</strong></p></caption><thead><tr><th>Course</th><th>Instructor</th></tr></thead><tbody>
    <tr><td><a href="/ki/integ-375"><em>INTEG 375: Technology Arts Studio, held with FINE 392 &amp; SYDE 599</em></a></td><td>Matt Borland</td></tr></tbody></table>
    <p><strong>Winter 2027</strong></p></caption><thead><tr><th>Course</th><th>Instructor</th></tr></thead><tbody><tr><td>INTEG 475: Hard Problems</td><td>Vanessa Schweizer</td></tr></tbody></table></main>`,
    { url: 'https://uwaterloo.ca/knowledge-integration/x' },
  );
  assert.deepEqual(brief(ki), [
    ['1269', 'INTEG375', null, 'Technology Arts Studio, held with FINE 392 & SYDE 599', 'Matt Borland'],
    ['1271', 'INTEG475', null, 'Hard Problems', 'Vanessa Schweizer'],
  ]);
  assert.equal(topicOf(brief(ki)[0][3].split(' | '), 'Special Topics in Knowledge Integration'), 'Technology Arts Studio');
  // The same topic from History's page and St. Jerome's is one offering, "&" or "and".
  const { topicsByCourse } = await import('./lib/topics.mjs');
  const twins = topicsByCourse([{ term: '1269', rows: [{ s: 'hist-ug', c: ['HIST422'], k: 'SEM 002', x: ['Special Topics in History', 'Topic: Gender & Writing of History'] }, { s: 'sju', c: ['HIST422'], x: ['Special Topics in History: Gender and Writing of History'], p: 'Nicholas' }] }], { titleOf: () => 'Special Topics in History' });
  assert.deepEqual(twins.get('HIST422').get('1269').map((x) => [x.sec, x.t, x.p]), [['SEM 002', 'Gender & Writing of History', 'Nicholas']]);
  // Psychology's syllabus archive: years under a header of seasons; GEM's "Winter 2026 Course Outlines".
  assert.deepEqual(termLinks('<table><tr><th>Fall</th><th>Winter</th><th>Spring</th></tr><tr><td><a href="/psychology/psychology-course-outlines-fall-2023">2023</a></td><td><a href="/psychology/node/1283">2023</a></td><td>2023</td></tr></table><a href="/gem/winter-2026-course-outlines">Winter 2026 Course Outlines</a>', 'https://uwaterloo.ca/psychology/x'), [
    { url: 'https://uwaterloo.ca/gem/winter-2026-course-outlines', term: '1261' },
    { url: 'https://uwaterloo.ca/psychology/psychology-course-outlines-fall-2023', term: '1239' },
    { url: 'https://uwaterloo.ca/psychology/node/1283', term: '1231' },
  ]);
});

test('topics: Economics, ARTS 160, Religion, Culture and Spirituality, and pages closed to everyone', async () => {
  const { readPage, topicOf, SOURCES } = await import('./lib/topics.mjs');
  const { readSource } = await import('./topics.mjs');
  const brief = (rows) => rows.map((r) => [r.term, r.codes.join('/'), r.sec, r.lines.join(' | '), r.people]);
  // Economics: the topic on a line of its own in the course's cell.
  const econ = readPage(
    `<main><h2>Winter 2027 courses</h2><table><thead><tr><th>Course</th><th># of sections</th><th>Location</th><th>Instructor</th></tr></thead><tbody>
    <tr><td>ECON 406</td><td>1</td><td>In-Person</td><td>Lam</td></tr>
    <tr><td><p>ECON 483<br>Topic: <em>Financial Economics</em></p></td><td>1</td><td>In-Person</td><td>Teeple</td></tr></tbody></table></main>`,
    { url: 'https://uwaterloo.ca/economics/undergraduate/programs/current-course-offerings' },
  );
  assert.deepEqual(brief(econ), [
    ['1271', 'ECON406', null, '', 'Lam'],
    ['1271', 'ECON483', null, 'Topic: Financial Economics', 'Teeple'],
  ]);
  assert.equal(topicOf(econ[1].lines, 'Topics in Economics'), 'Financial Economics');
  // Religion, Culture and Spirituality: numbers without the subject, the title in the same cell.
  const rcs = readPage(
    `<main><h1>Winter 2026 course offerings</h1><h3>RCS 100s</h3><table><thead><tr><th>RCS Course</th><th>Held With</th><th>Mode</th></tr></thead><tbody>
    <tr><td>100 Religions of Asia</td><td></td><td>Online</td></tr><tr><td>102 Introductory Ancient Greek 2</td><td>GRK 102</td><td>Online</td></tr>
    <tr><td>288Health, Medicine, and Spirituality</td><td>HHUM 288</td><td>In Class</td></tr><tr><td>398 Dir Readings: Special Subjects</td><td></td><td></td></tr></tbody></table>
    <p>100 | 200 | 300 | 400</p></main>`,
    { url: 'https://uwaterloo.ca/religious-studies/undergraduate-studies/courses/winter-courses', bare: 'RCS', loose: true },
  );
  assert.deepEqual(brief(rcs), [
    ['1261', 'RCS100', null, 'Religions of Asia', null],
    ['1261', 'RCS102', null, 'Introductory Ancient Greek 2', null],
    ['1261', 'RCS288', null, 'Health, Medicine, and Spirituality', null],
    ['1261', 'RCS398', null, 'Dir Readings: Special Subjects', null],
  ]);
  assert.equal(topicOf(rcs[3].lines, 'Directed Readings'), null, '"Special Subjects" says nothing');
  assert.equal(readPage('<main><h1>Winter 2026</h1><table><tr><td>100 Religions of Asia</td></tr></table></main>', { url: 'https://x.ca/', bare: 'RCS' }).length, 0, 'bare numbers need a separator unless the source says');
  // CS's 2017–2021 pages: the number alone under "Course number"; a number in another column isn't a course.
  const cs = readPage(
    `<main><table><thead><tr><th>Instructor</th><th>Area</th><th>Recommended background</th><th>Course number</th><th>Course title</th></tr></thead><tbody>
    <tr><td>E. Law</td><td>HCI</td><td>300 level</td><td>889</td><td>Advanced Topics in Human-Computer Interaction: Advanced Interaction Design</td></tr></tbody></table></main>`,
    { url: 'https://cs.uwaterloo.ca/computer-science/courses/current-course-offerings/winter-2018-course-offerings', bare: 'CS', loose: true },
  );
  assert.deepEqual(brief(cs), [['1181', 'CS889', null, 'Advanced Topics in Human-Computer Interaction: Advanced Interaction Design', 'E. Law']]);
  // ARTS 160: a topic, then the sections that have it, then what it's about.
  const arts = readPage(
    `<main><h2>Winter 2027 Arts 160 Topics</h2><p><strong>Conspiracy Theories &amp; Social Media</strong></p><ul><li>SEM 002, In-person (Class Number 4015)</li><li>SEM 005, In-person (Class Number 4018)</li></ul>
    <p>How do conspiracy theories spread on social media, and why do they seem so believable?</p><p><strong><em>Student Life: Telling our Story</em></strong></p><ul><li>SEM 001, In-person (Class Number 4014)</li></ul>
    <h2>Spring 2026 Arts 160 Topics</h2><h3>Myths of the Mind</h3><ul><li>Online (class number 4566)</li></ul><h2>About ARTS 160: Inquiry and Knowledge Creation</h2><p>Seminar topics for Fall 2026 will be posted after July 20.</p></main>`,
    { url: 'https://uwaterloo.ca/arts/x', first: 'ARTS160' },
  );
  assert.deepEqual(brief(arts), [
    ['1271', 'ARTS160', 'SEM 002', 'Topic: Conspiracy Theories & Social Media', null],
    ['1271', 'ARTS160', 'SEM 005', 'Topic: Conspiracy Theories & Social Media', null],
    ['1271', 'ARTS160', 'SEM 001', 'Topic: Student Life: Telling our Story', null],
    ['1265', 'ARTS160', null, 'Topic: Myths of the Mind', null],
  ]);
  assert.match(arts[0].desc, /^How do conspiracy theories spread/);
  assert.equal(arts[1].desc, arts[0].desc, 'every section of the topic');
  assert.equal(topicOf(arts[2].lines, 'Inquiry and Knowledge Creation'), 'Student Life: Telling our Story');
  // On the real page what it's about comes first, and a topic can end in "!" or "?".
  const arts2 = readPage(
    `<main><h2>Winter 2027 Arts 160 Topics</h2><p><strong>Improvisation &amp; Creativity</strong><br><br><span>How do we create spontaneously?</span><br> SEM 017 In-person (Class Number 4031)<br> SEM 018 In-person (Class Number 4032)</p>
    <p><strong>PC to the Trashcan of History!</strong></p><p>PC here stands for political correctness.<br><br> SEM 008, In-person (Class Number 4021)</p></main>`,
    { url: 'https://uwaterloo.ca/arts/x', first: 'ARTS160' },
  );
  assert.deepEqual(arts2.map((r) => [r.sec, r.lines[0], r.desc]), [
    ['SEM 017', 'Topic: Improvisation & Creativity', 'How do we create spontaneously?'],
    ['SEM 018', 'Topic: Improvisation & Creativity', 'How do we create spontaneously?'],
    ['SEM 008', 'Topic: PC to the Trashcan of History!', 'PC here stands for political correctness.'],
  ]);
  // A page closed to everyone ("Access denied") isn't the source failing.
  const source = SOURCES.find((s) => s.id === 'rcs-ug');
  const winter = source.pages.find((u) => /winter/.test(u));
  const res = await readSource(source, async (url) => (url === winter ? { status: 200, url, html: '<main><h1>Winter 2026 course offerings</h1><table><tr><th>RCS Course</th></tr><tr><td>100 Religions of Asia</td></tr></table></main>' } : { status: 403, url: url.replace('religious-studies', 'religion-culture-spirituality'), html: '' }), { log: { warn() {} } });
  assert.deepEqual([res.rows.length, res.failed, res.closed], [1, 0, 2]);
});

// ---------------- courses at other universities (scripts/lib/elsewhere.mjs, site/pathways/away.js) ----------------

const MATH_PAGE = `<main><h1>Exchange course equivalencies</h1><p>All of the following listed courses are considered equivalent.</p>
<h2>Quick Navigation</h2><p><a href="#singapore">S</a></p>
<h2>Singapore</h2>
<h2>National University of Singapore (NUS)</h2>
<table><tr><th>Course at Host University</th><th>Waterloo Course</th><th>Date Approved</th></tr>
<tr><td>CS3241 Computer Graphics</td><td>CS 488</td><td>Monday, May 4, 2026</td></tr>
<tr><td>ST3232 Design &amp; Analysis of Experiments</td><td>STAT 430/STAT 332</td><td>Augsut 20, 2026</td></tr>
<tr><td>CS2107 Introduction to Information Security</td><td>CS 2XX (not for CS majors)</td><td>March 3, 2025</td></tr>
<tr><td>CS3241 Computer Graphics</td><td>CS 488</td><td>January 9, 2024</td></tr></table>
<h2>France</h2>
<h2>École Polytechnique</h2>
<h2>École Polytechnique</h2>
<table><tr><td>Course at Host University</td><td>Waterloo Course</td><td>Date Approved</td></tr>
<tr><td>Machine Learning (16498)</td><td>CS 49X</td><td>05-Oct-26</td></tr></table></main>`;
// (The names here are made up: the real pages put a student's name before some terms, and none may be kept.)
const ENG_PAGE = `<main><h1>National University of Singapore (NUS) course packages</h1>
<h2>Computer Engineering</h2>
<table><tr><th>Waterloo course</th><th>NUS course</th></tr>
<tr><td colspan="2"><strong>Jordan Example, August 2022 – December 2022:</strong></td></tr>
<tr><td>ECE 320 - Computer Architecture: technical elective (3B)</td><td>CG3207 - Computer Architecture</td></tr>
<tr><td>GENE 22C - complimentary studies elective (list C)</td><td>GEX1005 - Public Speaking and Critical Reasoning</td></tr>
<tr><td>MSCI 261 - Engineering Economics</td><td>will be taken at Waterloo before graduation</td></tr>
<tr><td colspan="2">Courses taken online from Athabasca University while on exchange:</td></tr>
<tr><td>ECE 356 - Database Systems: technical elective (3B)</td><td>COMP 378 - Introduction to Database Management</td></tr>
<tr><td colspan="2">Janauary 2025 – May 2025:</td></tr>
<tr><td>ECE 320 - Computer Architecture</td><td>CG3207 - Computer Architecture</td></tr>
<tr><td>MSCI 261 - Engineering Economics</td><td>IE2140 - Engineering Economy</td></tr>
<tr><td>ECE 493 lab</td><td></td></tr></table>
<h2>Systems-Design Engineering</h2>
<table><tr><th>Waterloo course</th><th>NUS course</th></tr>
<tr><td colspan="2">Waterloo Engineering students from this program have been to this partner previously, but there are no recent study plans.</td></tr></table></main>`;
const ENG_INDEX = `<main><h1>Engineering course packages</h1><table><tr><th>Country</th><th>Partner</th></tr>
<tr><td rowspan="2">Singapore</td><td><a href="/engineering/nus-course-packages">National University of Singapore (NUS)</a></td></tr>
<tr><td><a href="/engineering/node/9">Nanyang Technological University (NTU)</a></td></tr>
<tr><td rowspan="2">Finland</td></tr><tr><td><a href="/engineering/tut">Tampere University of Technology (TUT)</a></td></tr>
<tr><td>Hong Kong SAR China</td><td><a href="/engineering/hku#top">University of Hong Kong (HKU)</a> <a href="https://www.hku.hk/">(their site)</a></td></tr></table></main>`;

test('elsewhere: dates and terms as the pages type them, and never a name', async () => {
  const L = await import('./lib/elsewhere.mjs');
  assert.equal(L.dateOf('Monday, January 22, 2024'), '2024-01-22');
  assert.equal(L.dateOf('Augsut 20, 2026'), '2026-08-20', 'a slip in a month’s name');
  assert.equal(L.dateOf('Fbarury 26, 2026'), '2026-02-26');
  assert.equal(L.dateOf('Jnauary 8, 2026'), '2026-01-08');
  assert.equal(L.dateOf('May, 24, 2024'), '2024-05-24');
  assert.equal(L.dateOf('March 20,2024'), '2024-03-20');
  assert.equal(L.dateOf('05-Oct-26'), '2026-10-05');
  assert.equal(L.dateOf('August 12, 2204'), '', 'a year that can’t be right is left unread, not guessed');
  assert.equal(L.dateOf('soon'), '');
  assert.equal(L.termLabel('Janauary 2025 – May 2025:'), '2025-01');
  assert.equal(L.termLabel('Jordan Example, September 2022:'), '2022-09', 'the month the term began, and nothing else of the line');
  assert.equal(L.termLabel('Fall 2023'), '2023-09');
  assert.equal(L.termLabel('Waterloo Engineering students from this program have been to this partner previously.'), '');
  assert.equal(L.whenWords('2026-05-04'), 'May 2026');
  assert.equal(L.whenWords('2022-08'), 'August 2022');
  assert.equal(L.whenWords(''), '');
});

test('elsewhere: the Waterloo side and the host’s side of a row', async () => {
  const L = await import('./lib/elsewhere.mjs');
  assert.deepEqual(L.uwCourses('CS 488'), { codes: ['CS488'], note: '' });
  assert.deepEqual(L.uwCourses('AMATH351'), { codes: ['AMATH351'], note: '' });
  assert.deepEqual(L.uwCourses('Cs 480'), { codes: ['CS480'], note: '' });
  assert.deepEqual(L.uwCourses('STAT 443/4XX'), { codes: ['STAT443', 'STAT4XX'], note: '' }, 'the subject carries over a slash');
  assert.deepEqual(L.uwCourses('ACTSC 471/ AFM 476'), { codes: ['ACTSC471', 'AFM476'], note: '' });
  assert.deepEqual(L.uwCourses('CS 2XX (not for CS majors)'), { codes: ['CS2XX'], note: 'not for CS majors' });
  assert.deepEqual(L.uwCourses('CS 2XX, 0.25 unit'), { codes: ['CS2XX'], note: '0.25 unit' });
  assert.deepEqual(L.uwCourses('CS 49X'), { codes: ['CS4XX'], note: 'CS 49X' }, 'a 490s topics course: a 400-level credit, said in the note');
  assert.deepEqual(L.uwCourses('CS 3XX (CS major) or CS 436 (non-CS major)'), { codes: ['CS3XX', 'CS436'], note: 'CS 3XX (CS major) or CS 436 (non-CS major)' });
  const warn = L.uwCourses('STAT 3XX Students who have completed STAT 330 or STAT 331 should not register');
  assert.deepEqual(warn.codes, ['STAT3XX'], 'the courses in a note aren’t what it counts as');
  assert.match(warn.note, /^Students who have completed STAT 330/);
  assert.deepEqual(L.uwCourses('see advisor'), { codes: [], note: 'see advisor' });

  const host = (t) => L.hostCourse(t);
  assert.deepEqual(host('COMP 2300 Computer Organisation and Program Execution'), { code: 'COMP 2300', title: 'Computer Organisation and Program Execution' });
  assert.deepEqual(host('COMP3170 3D Modelling'), { code: 'COMP3170', title: '3D Modelling' }, '“3D” is the title’s');
  assert.deepEqual(host('11410CS 460200 Introduction to quantum computing'), { code: '11410CS 460200', title: 'Introduction to quantum computing' });
  assert.deepEqual(host('G5035 - Software Engineering'), { code: 'G5035', title: 'Software Engineering' });
  assert.deepEqual(host('ST821: Probability'), { code: 'ST821', title: 'Probability' });
  assert.deepEqual(host('Machine Learning (16498)'), { code: '16498', title: 'Machine Learning' }, 'a code after the title');
  assert.deepEqual(host('MAT. 526UF Statistical Methods'), { code: 'MAT. 526UF', title: 'Statistical Methods' });
  assert.deepEqual(host('Forest5035 - Exploring Taiwan'), { code: 'Forest5035', title: 'Exploring Taiwan' });
  assert.deepEqual(host('Basic Japanese 1'), { code: '', title: 'Basic Japanese 1' });
  assert.equal(L.hostKey(host('COMP 2300 Computer Organisation')), 'COMP2300');
  assert.equal(L.hostKey(host('U-LAS30 20031 LE11 Information Network')), 'U-LAS3020031LE11');
  assert.match(L.hostKey(host('Basic Japanese 1')), /^T[0-9A-Z]+$/, 'no code: a key from the title');
  assert.equal(L.hostKey(host('Basic Japanese 1')), L.hostKey(host('Basic Japanese 1')));

  assert.equal(L.schoolName('University of Technology, Sydney (UTS) course packages'), 'University of Technology, Sydney (UTS)');
  assert.equal(L.schoolSlug('National University of Singapore (NUS)'), 'national-university-of-singapore');
  assert.equal(L.schoolSlug('Technische Universität München (TUM) course packages'), L.schoolSlug('Technical University of Munich (TUM)'), 'one school under both faculties’ names');
  assert.equal(L.schoolSlug('Lunds Universitet'), 'lund-university');
  assert.notEqual(L.schoolSlug('Nanyang Technological University (NTU)'), L.schoolSlug('National Taiwan University (NTU)'), 'not by their initials');
  assert.equal(L.schoolSlug('École Polytechnique Fédérale de Lausanne (EPFL)'), 'ecole-polytechnique-federale-de-lausanne');
});

test('elsewhere: reading Mathematics’ and Engineering’s pages', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const math = L.readMath(MATH_PAGE);
  assert.deepEqual(math.map((s) => [s.name, s.country, s.rows.length]), [['National University of Singapore (NUS)', 'Singapore', 4], ['École Polytechnique', 'France', 1]], 'a school’s name set twice isn’t a country');
  assert.deepEqual(math[0].rows[0], ['CS3241 Computer Graphics', 'CS 488', 'Monday, May 4, 2026'], 'the page’s own words');

  const eng = L.readEng(ENG_PAGE);
  assert.equal(eng.name, 'National University of Singapore (NUS)');
  assert.deepEqual(eng.rows, [
    ['Computer Engineering', '2022-08', 'ECE 320 - Computer Architecture: technical elective (3B)', 'CG3207 - Computer Architecture'],
    ['Computer Engineering', '2022-08', 'GENE 22C - complimentary studies elective (list C)', 'GEX1005 - Public Speaking and Critical Reasoning'],
    ['Computer Engineering', '2022-08', 'MSCI 261 - Engineering Economics', 'will be taken at Waterloo before graduation'],
    ['Computer Engineering', '2022-08', 'ECE 356 - Database Systems: technical elective (3B)', 'COMP 378 - Introduction to Database Management', 'Athabasca University'],
    ['Computer Engineering', '2025-01', 'ECE 320 - Computer Architecture', 'CG3207 - Computer Architecture'],
    ['Computer Engineering', '2025-01', 'MSCI 261 - Engineering Economics', 'IE2140 - Engineering Economy'],
  ]);
  assert.doesNotMatch(JSON.stringify(eng), /Jordan|Example/, 'a student’s name beside a term is never kept');

  assert.deepEqual(L.engLinks(ENG_INDEX), [
    { url: 'https://uwaterloo.ca/engineering/nus-course-packages', name: 'National University of Singapore (NUS)', country: 'Singapore' },
    { url: 'https://uwaterloo.ca/engineering/node/9', name: 'Nanyang Technological University (NTU)', country: 'Singapore' },
    { url: 'https://uwaterloo.ca/engineering/tut', name: 'Tampere University of Technology (TUT)', country: 'Finland' },
    { url: 'https://uwaterloo.ca/engineering/hku', name: 'University of Hong Kong (HKU)', country: 'Hong Kong SAR China' },
  ], 'a country spans its partners’ rows; links off the site aren’t partners');
});

test('elsewhere: both faculties’ rows as one list, and what the site shows of it', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const known = new Set(['CS488', 'STAT430', 'STAT332', 'ECE320', 'ECE356', 'MSE261']);
  const resolve = (c) => (known.has(c) ? c : c === 'MSCI261' ? 'MSE261' : '');
  const page = L.readEng(ENG_PAGE);
  const m = L.model({ math: L.readMath(MATH_PAGE), eng: [{ url: 'https://uwaterloo.ca/engineering/nus-course-packages', country: 'Singapore', ...page }] }, { resolve });
  assert.deepEqual([...m.schools.keys()], ['athabasca-university', 'ecole-polytechnique', 'national-university-of-singapore'], 'by country, then name');
  const nus = m.schools.get('national-university-of-singapore');
  assert.deepEqual([nus.country, nus.by, Object.keys(nus.url).sort()], ['Singapore', ['math', 'eng'], ['eng', 'math']]);
  const of = (key) => nus.courses.find((c) => c.key === key);
  assert.deepEqual(of('CS3241').as, [{ n: 2, by: 'math', codes: ['CS488'], label: '', note: '', when: '2026-05-04', progs: [] }], 'approved twice: once, with the latest date');
  assert.deepEqual(of('ST3232').as[0].codes, ['STAT430', 'STAT332']);
  assert.deepEqual(of('CS2107').as[0], { n: 1, by: 'math', codes: ['CS2XX'], label: '', note: 'not for CS majors', when: '2025-03-03', progs: [] });
  assert.deepEqual(of('CG3207').as, [{ n: 2, by: 'eng', codes: ['ECE320'], label: '', note: 'technical elective (3B)', when: '2025-01', progs: ['Computer Engineering'] }]);
  assert.deepEqual(of('GEX1005').as[0], { n: 1, by: 'eng', codes: [], label: 'GENE 22C', note: 'complementary studies elective (list C)', when: '2022-08', progs: ['Computer Engineering'] }, 'no page for the code: the page’s words');
  assert.deepEqual(of('IE2140').as[0].codes, ['MSE261'], 'a course since renumbered goes by today’s code');
  assert.equal(of('IE2140').as[0].note, 'listed as MSCI 261');
  assert.ok(!nus.courses.some((c) => /Waterloo/.test(c.title)), '“will be taken at Waterloo” isn’t a course there');
  const au = m.schools.get('athabasca-university');
  assert.deepEqual([au.country, au.courses.map((c) => [c.code, c.as[0].codes])], ['Canada', [['COMP 378', ['ECE356']]]], 'taken at a third school while away');
  assert.equal(au.via, 'National University of Singapore (NUS)', 'whose page its rows are on');
  assert.match(L.schoolPage(au, { builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' }), /taken online during an exchange at National University of Singapore\. <a href="https:\/\/uwaterloo\.ca\/engineering\/nus-course-packages">Engineering’s page for National University of Singapore<\/a>/);
  assert.deepEqual(m.schools.get('ecole-polytechnique').courses[0].as[0], { n: 1, by: 'math', codes: ['CS4XX'], label: '', note: 'CS 49X', when: '2026-10-05', progs: [] });
  assert.deepEqual(m.byCourse.get('ECE320').map((x) => [x.school.slug, x.course.code]), [['national-university-of-singapore', 'CG3207']]);
  assert.deepEqual(L.countOf(m), { schools: 3, courses: 8, hits: 8 });

  const p = L.packed(m, { math: '2026-12-08' });
  assert.deepEqual(p.schools['national-university-of-singapore'], ['National University of Singapore (NUS)', 'Singapore']);
  assert.deepEqual(p.rows.find((r) => r[1] === 'CS3241'), ['national-university-of-singapore', 'CS3241', 'CS3241', 'Computer Graphics', ['CS488'], '', 'm', '2026-05', []]);
  assert.deepEqual(p.rows.find((r) => r[1] === 'GEX1005').slice(4, 7), [[], 'GENE 22C: complementary studies elective (list C)', 'e']);

  const linkable = { href: (c) => (known.has(c) ? `/${c.toLowerCase()}/` : null) };
  const titleOf = (c) => ({ CS488: 'Introduction to Computer Graphics' })[c] ?? null;
  const sec = L.elsewhereSection('CS488', m.byCourse.get('CS488'));
  assert.match(sec, /id="abroad-h">At other universities/);
  assert.match(sec, /href="\/exchange\/national-university-of-singapore\/">National University of Singapore<\/a>/);
  assert.match(sec, /<b>CS3241<\/b> Computer Graphics/);
  assert.match(sec, /<b class="kd kd-abroad">Abroad<\/b> Mathematics, May 4, 2026/, 'its kind, and the day it was approved');
  assert.equal(L.elsewhereSection('CS135', undefined), '', 'nothing approved: no section');
  const school = L.schoolPage(nus, { known: linkable, titleOf, builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(school, /<h1>National University of Singapore \(NUS\)<\/h1>/);
  assert.match(school, /<a class="cc" href="\/cs488\/">CS 488<\/a> <span class="t">Introduction to Computer Graphics<\/span>/);
  assert.match(school, /<b>CS 2XX<\/b> <span class="t">a 200-level CS credit, no one course<\/span> <span class="t el-note">not for CS majors<\/span>/);
  assert.match(school, /<h3 id="p0">Computer Engineering<\/h3>/);
  assert.match(school, /<b>GENE 22C<\/b> <span class="t el-note">complementary studies elective \(list C\)<\/span>/);
  assert.match(school, /Last taken January 2025, 2 times/);
  const hub = L.elsewherePage({ model: m, read: { math: '2026-12-08' }, builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(hub, /courses Waterloo has accepted from 3 other schools\./);
  assert.match(hub, /<h2 id="c-singapore">Singapore<\/h2>/);
  assert.match(hub, /<span class="kdn"><b class="kd kd-abroad">Abroad<\/b> \d+<\/span>/, 'a school by the kind of route, not by who listed it');
  assert.match(hub, /id="lop-h"/, 'the Letter of Permission, for /cpa/ to point at');
  for (const html of [sec, school, hub]) assert.doesNotMatch(html, /Jordan|undefined|\[object/);
});

test('elsewhere: the monthly reader keeps what it had when a page fails or shrinks', async () => {
  const R = await import('./elsewhere.mjs');
  const L = await import('./lib/elsewhere.mjs');
  const { mkdtemp, readFile: rf, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(`${tmpdir()}/else-`);
  const quiet = { log() {}, warn() {} };
  const nus = 'https://uwaterloo.ca/engineering/nus-course-packages';
  const pages = { [L.MATH_URL]: MATH_PAGE, [L.ENG_URL]: ENG_INDEX, [nus]: ENG_PAGE };
  const seen = [];
  const get = (set) => async (url) => {
    seen.push(url);
    return set[url] ? { status: 200, url, html: set[url] } : { status: 404, url, html: '' };
  };
  try {
    assert.deepEqual(await R.main([], { now: new Date('2026-12-08T10:00:00Z'), dir, get: get(pages), log: quiet }), { written: 2 });
    const math = JSON.parse(await rf(`${dir}/math.json`, 'utf8'));
    const eng = JSON.parse(await rf(`${dir}/eng.json`, 'utf8'));
    assert.deepEqual([math.source, math.read, math.schools.length], [L.MATH_URL, '2026-12-08', 2]);
    assert.deepEqual(eng.pages.map((p) => [p.name, p.country, p.rows.length]), [['National University of Singapore (NUS)', 'Singapore', 6]], 'pages that can’t be read aren’t invented');
    assert.ok(seen.includes('https://uwaterloo.ca/engineering/tut'), 'each partner page is asked for');
    assert.doesNotMatch(JSON.stringify(eng), /Jordan|Example/);
    // The same pages a month on: nothing to write.
    assert.deepEqual(await R.main([], { now: new Date('2027-01-04T10:00:00Z'), dir, get: get(pages), log: quiet }), { written: 0 });
    assert.equal(JSON.parse(await rf(`${dir}/math.json`, 'utf8')).read, '2026-12-08', 'the day it last changed');
    // Mathematics' page comes back nearly empty, Engineering's partner page fails: both keep what they had.
    const bad = { [L.MATH_URL]: '<main><h2>Singapore</h2><h2>National University of Singapore (NUS)</h2><table><tr><td>CS3241 Computer Graphics</td><td>CS 488</td><td>May 4, 2026</td></tr></table></main>', [L.ENG_URL]: ENG_INDEX };
    assert.deepEqual(await R.main([], { now: new Date('2027-02-04T10:00:00Z'), dir, get: get(bad), log: quiet }), { written: 0 });
    assert.equal(JSON.parse(await rf(`${dir}/eng.json`, 'utf8')).pages[0].rows.length, 6);
    assert.equal(JSON.parse(await rf(`${dir}/math.json`, 'utf8')).schools.length, 2);
    // Neither site answers: nothing is lost.
    assert.deepEqual(await R.main([], { now: new Date('2027-03-04T10:00:00Z'), dir, get: get({}), log: quiet }), { written: 0 });
    // A course added to the list is written, with the day.
    const more = { ...pages, [L.MATH_URL]: MATH_PAGE.replace('<h2>France</h2>', '<table><tr><td>CS4248 Natural Language Processing</td><td>CS 4XX</td><td>January 5, 2027</td></tr></table><h2>France</h2>') };
    assert.deepEqual(await R.main(['--only', 'math'], { now: new Date('2027-04-04T10:00:00Z'), dir, get: get(more), log: quiet }), { written: 1 });
    const after = JSON.parse(await rf(`${dir}/math.json`, 'utf8'));
    assert.deepEqual([after.read, after.schools[0].rows.length], ['2027-04-04', 5]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('elsewhere: the data files, and the CPA’s courses', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const read = (f) => JSON.parse(readFileSync(new URL(`../data/elsewhere/${f}`, import.meta.url), 'utf8'));
  const math = read('math.json');
  const eng = read('eng.json');
  assert.equal(math.source, L.MATH_URL);
  assert.ok(math.schools.length > 40 && math.schools.every((s) => s.name && s.country && s.rows.length && s.rows.every((r) => r.length === 3 && r.every((x) => typeof x === 'string'))));
  assert.ok(eng.pages.length > 50);
  for (const p of eng.pages) {
    assert.match(p.url, /^https:\/\/uwaterloo\.ca\/engineering\//);
    for (const r of p.rows) {
      assert.ok(r.length === 4 || r.length === 5, 'program, term, Waterloo course, course there, and a third school now and then');
      assert.match(r[1], /^(\d{4}-(0[1-9]|1[0-2]))?$/, 'a term is its first month, never the page’s line (which can name a student)');
      assert.match(r[2], /^[A-Za-z]{2,8}\s?\d/, 'a Waterloo course starts the row');
    }
  }
  const m = L.model({ math: math.schools, eng: eng.pages });
  const n = L.countOf(m);
  assert.ok(n.schools > 60 && n.courses > 1500, `${n.schools} schools, ${n.courses} courses`);
  assert.ok(m.byCourse.get('CS488')?.length > 5, 'CS 488 has been taken in a few places');
  assert.equal(new Set(m.schools.keys()).size, m.schools.size);
  assert.ok([...m.schools.values()].every((s) => s.country), 'every school has its country');
  for (const s of m.schools.values()) for (const c of s.courses) assert.match(c.key, /^[A-Z0-9.-]{1,24}$/, `${s.slug}: ${c.code} ${c.title}`);

  const cpa = read('cpa.json');
  assert.deepEqual(cpa.courses.map((c) => c.n), ['Intermediate Financial Reporting 1', 'Intermediate Financial Reporting 2', 'Advanced Financial Reporting', 'Corporate Finance', 'Audit and Assurance', 'Taxation', 'Intermediate Management Accounting'], 'the seven CPA Ontario names, in its order');
  assert.equal(cpa.business.n, 8);
  for (const c of cpa.courses) {
    assert.ok(c.uw.length && c.uw.every((x) => /^AFM\d{3}$/.test(x)));
    assert.ok(c.au.length && c.au.every((x) => /^[A-Z]{4} \d{3}$/.test(x.c) && x.t && x.p && typeof x.listed === 'boolean'));
  }
  assert.deepEqual(cpa.courses.flatMap((c) => c.au.filter((x) => x.listed).map((x) => x.c)), ['ACCT 352', 'ACCT 451', 'FNCE 370', 'ACCT 460', 'TAXX 401', 'ACCT 356', 'ACCT 454'], 'the seven courses in CPA Alberta’s guide for Athabasca');
  assert.ok(cpa.sources.every((s) => /^https:\/\//.test(s.url) && s.name));
  const known = { href: (c) => `/${c.toLowerCase()}/` };
  const page = L.cpaPage({ cpa, known, titleOf: (c) => `Title of ${c}`, builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(page, /<h3>Intermediate Management Accounting<\/h3>/);
  assert.match(page, /<a class="cc" href="\/afm382\/">AFM 382<\/a>/);
  assert.match(page, /href="https:\/\/www\.athabascau\.ca\/syllabi\/acct\/acct454\.html"><b>ACCT 454<\/b>/);
  assert.match(page, /not in CPA Alberta’s guide/, 'ACCT 351 is said to be uwloo’s reading');
  assert.match(page, /href="\/exchange\/#lop-h"/);
  assert.doesNotMatch(page, /undefined|\[object/);
});

test('pathways: a course taken at another university (away.js)', async () => {
  const W = await import('../site/pathways/away.js');
  const E = await import('../site/pathways/engine.js');
  assert.equal(W.tagFor('Athabasca University', 'acct 352'), 'athabasca-university:ACCT352');
  assert.equal(W.tagFor('national-university-of-singapore', 'CS3241'), 'national-university-of-singapore:CS3241', 'a slug stays as it is');
  assert.equal(W.tagFor('École Polytechnique Fédérale de Lausanne (EPFL)', 'CS-444'), 'ecole-polytechnique-federale-de-lausanne:CS-444');
  assert.equal(W.tagFor('', 'ACCT 352'), '');
  assert.equal(W.tagFor('Athabasca University', '  '), '');
  assert.deepEqual(W.parseTag('athabasca-university:ACCT352'), { school: 'athabasca-university', key: 'ACCT352' });
  assert.equal(W.parseTag('Athabasca:acct352'), null);
  assert.equal(W.parseTag('<img src=x>:A'), null);
  assert.equal(W.nameOf('university-of-leeds'), 'University of Leeds');
  assert.equal(W.shortOf('National University of Singapore (NUS)'), 'NUS');
  assert.equal(W.shortOf('University of Leeds'), 'Leeds');
  assert.equal(W.shortOf('Lund University'), 'Lund');
  assert.equal(W.shortOf('Athabasca University'), 'Athabasca');
  assert.equal(W.monthOf('2026-05'), 'May 2026');
  assert.equal(W.monthOf(''), '');
  assert.ok(E.AWAY_OK.source === W.TAG.source, 'the engine and the page agree on what a tag is');
  const sup = (g, o) => E.cleanState({ v: 1, rows: [{ k: 's', c: ['ECE105', 'MATH117'], g, o }] }, { slots: 7, types: [] }).rows[0].o;
  assert.deepEqual(sup({ 0: 45 }, { 0: { s: 1 } }), { 0: { s: 1 } }, 'cleared by a supplemental exam');
  assert.deepEqual(sup({ 0: 45 }, { 0: { s: 1, w: 1 }, 1: { s: 1 } }), { 0: { w: 1, s: 1 } }, 'only a course with a failing mark can be');
  assert.deepEqual([sup({ 0: 62 }, { 0: { s: 1 } }), sup({ 0: 'WD' }, { 0: { s: 1 } }), sup(undefined, { 0: { s: 1 } })], [undefined, undefined, undefined]);

  // A saved or shared plan keeps a good tag and drops anything else.
  const clean = (o) => E.cleanState({ v: 1, rows: [{ k: 's', c: ['CS488', 'CS444'], o }] }, { slots: 7, types: [] }).rows[0].o;
  assert.deepEqual(clean({ 0: { x: 'university-of-leeds:COMP3812' } }), { 0: { x: 'university-of-leeds:COMP3812' } });
  assert.deepEqual(clean({ 0: { x: 'university-of-leeds:COMP3812', w: 1, a: 'CS 488' }, 1: { x: 'javascript:alert(1)' } }), { 0: { w: 1, x: 'university-of-leeds:COMP3812' } }, 'a tag that isn’t one goes; so does a “counts as” that isn’t a code');
  assert.equal(clean({ 1: { x: 'Leeds:<b>' } }), undefined);
  assert.equal(clean({ 5: { x: 'university-of-leeds:COMP3812' } }), undefined, 'no course in that cell');

  const data = {
    read: { math: '2026-12-08' },
    schools: { 'university-of-leeds': ['University of Leeds', 'United Kingdom'], 'national-university-of-singapore': ['National University of Singapore (NUS)', 'Singapore'], 'empty-school': ['Empty School', ''] },
    rows: [
      ['university-of-leeds', 'COMP3812', 'COMP3812', 'Computer Graphics', ['CS488'], '', 'm', '2026-09', []],
      ['national-university-of-singapore', 'CS3241', 'CS3241', 'Computer Graphics', ['CS488'], '', 'm', '2026-05', []],
      ['national-university-of-singapore', 'CS3241', 'CS3241', 'Computer Graphics', ['CS488'], 'technical elective', 'e', '2024-08', ['Software Engineering']],
      ['national-university-of-singapore', 'ST3232', 'ST3232', 'Design & Analysis of Experiments', ['STAT430', 'STAT332'], '', 'm', '2026-08', []],
      ['national-university-of-singapore', 'CS2107', 'CS2107', 'Introduction to Information Security', ['CS2XX'], 'not for CS majors', 'm', '2025-03', []],
      ['national-university-of-singapore', 'GEX1005', 'GEX1005', 'Public Speaking', [], 'GENE 22C: complementary studies elective (list C)', 'e', '2022-08', ['Computer Engineering']],
      ['nowhere', 'X1', 'X1', 'Lost', ['CS488'], '', 'm', '', []],
    ],
  };
  const idx = W.indexOf(data);
  assert.equal(idx.schools.get('national-university-of-singapore').rows.length, 5);
  assert.deepEqual(idx.byCode.get('CS488').map((r) => r.school), ['university-of-leeds', 'national-university-of-singapore', 'national-university-of-singapore'], 'a row for a school that isn’t listed is left out');
  assert.deepEqual(W.byCountry(idx).map(([c, l]) => [c, l.map((s) => s.short)]), [['Singapore', ['NUS']], ['United Kingdom', ['Leeds']]], 'schools with courses, by country');
  const d = W.describe(idx, 'national-university-of-singapore:CS3241');
  assert.deepEqual([d.name, d.short, d.code, d.title, d.rows.length, d.listed], ['National University of Singapore (NUS)', 'NUS', 'CS3241', 'Computer Graphics', 2, true]);
  const own = W.describe(idx, 'athabasca-university:ACCT352');
  assert.deepEqual([own.name, own.short, own.code, own.rows.length, own.listed], ['Athabasca University', 'Athabasca', 'ACCT352', 0, false], 'a school the lists don’t have, from its tag');
  assert.deepEqual(W.describe(null, 'athabasca-university:ACCT352').name, 'Athabasca University', 'before the lists are read');
  assert.equal(W.describe(idx, 'not a tag'), null);

  const needed = new Map([['STAT332', [{ k: 0 }]], ['CS2XX', [{ k: 0 }, { k: 1 }]]]);
  const rows = W.finderRows(idx, 'national-university-of-singapore', { needed, have: new Set(['CS488']), isPlaceholder: E.isPlaceholder });
  assert.deepEqual(rows.map((r) => [r.key, r.fills, r.have, r.options.map((o) => o.as)]), [['CS2107', 2, false, ['CS2XX']], ['ST3232', 1, false, ['STAT332', 'STAT430']], ['CS3241', 0, true, ['CS488']], ['GEX1005', 0, false, ['']]], 'what fills something first; a course once, with each answer it got');
  assert.deepEqual(rows[2].options[0], { as: 'CS488', ph: false, words: 'technical elective', by: 'm', bys: ['m', 'e'], when: '2026-05', progs: ['Software Engineering'], fills: 0, have: true, others: 0 }, 'both faculties’ answer once: the latest, with every list that says it');
  assert.equal(rows[0].options[0].ph, true);
  assert.deepEqual(W.finderRows(idx, 'national-university-of-singapore', { q: 'graphics cs 488' }).map((r) => r.key), ['CS3241']);
  assert.deepEqual(W.finderRows(idx, 'national-university-of-singapore', { by: 'e' }).map((r) => r.key), ['CS3241', 'GEX1005']);
  assert.deepEqual(W.finderRows(idx, 'nowhere'), []);
  // The search: a code with or without its space, there or here; a Waterloo course's title; every word has to be found.
  assert.deepEqual(W.queryOf('  AFM 101 '), ['afm101']);
  assert.deepEqual(W.queryOf('math117 Calculus'), ['math117', 'calculus']);
  assert.deepEqual(W.queryOf('São Paulo'), ['sao', 'paulo']);
  assert.equal(W.found(W.queryOf('cs 3241'), 'CS3241 Computer Graphics'), true);
  assert.equal(W.found(W.queryOf('CS488'), 'counts as CS 488'), true);
  assert.equal(W.found(W.queryOf('graphics leeds'), 'CS3241 Computer Graphics'), false);
  const nus = (q, more = {}) => W.finderRows(idx, 'national-university-of-singapore', { q, ...more }).map((r) => r.key);
  assert.deepEqual(nus('cs488'), ['CS3241']);
  assert.deepEqual(nus('cs 3241'), ['CS3241']);
  assert.deepEqual(nus('rendering', { titleOf: (c) => (c === 'CS488' ? 'Introduction to Rendering' : '') }), ['CS3241'], 'by the title of the Waterloo course it counts as');
  assert.deepEqual(nus('zzz'), []);
  // With no school picked, every school is searched; a school's name or country finds its courses.
  const all = W.finderAll(idx, { q: 'singapore graphics' });
  assert.deepEqual(all.map((g) => [g.school.slug, g.items.map((r) => r.key)]), [['national-university-of-singapore', ['CS3241']]]);
  assert.deepEqual(W.finderAll(idx, { q: '' }), [], 'nothing typed: nothing to look for');
  assert.ok(W.finderAll(idx, { q: 'cs488' }).some((g) => g.school.slug === 'national-university-of-singapore'));
  // "CPA" is a list the search knows by name (it used to be a view of its own).
  assert.deepEqual([W.topicsOf('cpa'), W.topicsOf('the CPA at Athabasca'), W.topicsOf('Chartered Professional Accountant'), W.topicsOf('cpap'), W.topicsOf('')], [['cpa'], ['cpa'], ['cpa'], [], []]);

  // The other lists: a letter each; a line that stands for many Waterloo courses offers the ones that matter.
  assert.deepEqual(Object.keys(W.LISTS), ['m', 'e', 'f', 'p', 'c', 'a']);
  const more = W.indexOf({
    schools: { 'athabasca-university': ['Athabasca University', 'Canada'] },
    rows: [
      ['athabasca-university', 'MATH265', 'MATH 265', '', ['MATH107', 'MATH109', 'MATH116', 'MATH117', 'MATH124', 'MATH127', 'MATH137', 'MATH147'], 'Calculus 1', 'p', '', []],
      ['athabasca-university', 'MATH265', 'MATH 265', '', ['MATH137'], '', 'a', '2008-09', []],
      ['athabasca-university', 'MATH265', 'MATH 265', '', ['MATH116', 'MATH117'], '', 'f', '', []],
      ['athabasca-university', 'X1', 'X 1', '', ['CS135'], '', 'z', '', []],
    ],
  });
  assert.deepEqual(more.byCode.get('MATH137').map((r) => r.by), ['p', 'a']);
  assert.equal(more.byTag.get('athabasca-university:X1')[0].by, 'm', 'a letter it doesn’t know is read as the first list');
  assert.deepEqual([...more.byCode.get('MATH137')].sort((a, b) => W.rankOf(a) - W.rankOf(b)).map((r) => r.by), ['a', 'p'], 'a prerequisite eight courses meet alike comes last');
  assert.deepEqual([W.rankOf({ by: 'f', as: ['A', 'B', 'C'] }), W.rankOf({ by: 'm', as: ['A'] }), W.rankOf({ by: 'p', as: ['A', 'B'] }), W.rankOf({ by: 'a', as: ['A'] })], [0, 1, 2, 3]);
  const plain = W.finderRows(more, 'athabasca-university')[0];
  assert.deepEqual(plain.options.map((o) => [o.as, o.bys, o.others]), [['MATH107', ['p'], 7], ['MATH116', ['f'], 0], ['MATH117', ['f'], 0], ['MATH137', ['a'], 0]], 'nothing needed: the first of the eight, and how many others');
  const mine = W.finderRows(more, 'athabasca-university', { needed: new Map([['MATH137', [{ k: 0 }]]]), have: new Set(['MATH117']) })[0];
  assert.deepEqual(mine.options.map((o) => [o.as, o.bys, o.others, o.fills, o.have]), [['MATH137', ['p', 'a'], 6, 1, false], ['MATH116', ['f'], 0, 0, false], ['MATH117', ['p', 'f'], 6, 0, true]], 'the ones your plans need or your grid has, from every list that says so');
  assert.deepEqual(W.finderRows(more, 'athabasca-university', { by: 'f' })[0].options.map((o) => o.as), ['MATH116', 'MATH117']);

  // What kind of route a row is, in the words /exchange/ uses.
  const L = await import('./lib/elsewhere.mjs');
  assert.deepEqual(W.KINDS, Object.fromEntries(Object.entries(L.KINDS).map(([k, v]) => [k, v.name])), 'the page and the site use the same words');
  const kinds = W.indexOf({ schools: { nus: ['National University of Singapore (NUS)', 'Singapore'], 'athabasca-university': ['Athabasca University', 'Canada'] }, rows: [] });
  assert.deepEqual(
    [['m', 'nus'], ['e', 'nus'], ['e', 'athabasca-university'], ['f', 'athabasca-university'], ['p', 'nus'], ['c', 'nus'], ['a', 'athabasca-university']].map(([by, school]) => W.kindOf(kinds, { by, school })),
    ['abroad', 'abroad', 'lop', 'lop', 'prereq', 'college', 'theirs'],
  );
  // What clears a failed course at Waterloo, as the page reads it.
  const cl = W.indexOf({ schools: {}, rows: [], clears: { MATH117: [[['MATH127'], 0, 1, ''], [['MATH137'], 0, 1, '']], ECE105: [[['PHYS121', 'PHYS122'], 1, 0, 'no lab component required'], 'junk', [[], 0, 0, '']], MSE121: [], BAD: 'x' } });
  assert.deepEqual(cl.clears.get('MATH117'), [{ codes: ['MATH127'], both: false, online: true, note: '' }, { codes: ['MATH137'], both: false, online: true, note: '' }]);
  assert.deepEqual(cl.clears.get('ECE105'), [{ codes: ['PHYS121', 'PHYS122'], both: true, online: false, note: 'no lab component required' }]);
  assert.deepEqual([cl.clears.get('MSE121'), cl.clears.has('BAD'), W.indexOf({}).clears.size], [[], false, 0], 'on the table with nothing at Waterloo: still on it');
  // Where a second try goes: an online or outside course in the next work term, a classroom one in the next study term.
  const grid = [{ k: 's', room: true, past: true }, { k: 'c', room: true, past: true }, { k: 's', room: true, past: false }, { k: 'c', room: true, past: false }, { k: 'o', room: false, past: false }, { k: 's', room: true, past: false }];
  assert.equal(W.termFor(grid, 0), 3, 'the first work term still ahead');
  assert.equal(W.termFor(grid, 0, { prefer: 's' }), 2);
  assert.equal(W.termFor(grid, 3), 5, 'no work term after it: the next study term');
  assert.equal(W.termFor(grid.map((r, i) => (i === 3 ? { ...r, room: false } : r)), 0), 2, 'that work term is full: the first term with room');
  assert.equal(W.termFor(grid.map((r) => ({ ...r, past: true })), 0), 1, 'all of it behind you: the first after the failed term');
  assert.equal(W.termFor(grid, 5), -1, 'nothing after it');
  assert.equal(W.termFor([{ k: 's', room: true }, { k: 'o', room: true }], 0), -1, 'a term off holds no courses');
});

// (Made-up pages in the shape of the real ones.)
const PHARM_PAGE = `<main><h1>Required Courses for PharmD Admissions</h1><h2>Universities and their acceptable courses (in alphabetical order):</h2>
<details><summary><h3>Waterloo</h3></summary><ul><li>Biology<ul><li>Cell Biology – BIOL 130</li><li>Genetics – BIOL 239</li></ul></li>
<li>Chemistry<ul><li>General Chemistry 1 – CHEM 120, CHEM 121</li><li>Organic Chemistry 1 – CHEM 264, CHEM 266, CHEM 262</li></ul></li>
<li>Math<ul><li>Calculus 1 – MATH 107, MATH 109, MATH 116, MATH 117, MATH 124, MATH 127, MATH 137, or MATH 147</li></ul></li>
<li>English<ul><li>COMMST 193, EMLS 129, ENGL 100, ENGL 101, ENGL 108, ENGL 109, ENGL 140, ENGL 190, ENGL 193, ENGL 208, or PHIL 121</li></ul></li></ul></details>
<details><summary><h3>Athabasca</h3></summary><ul><li>Biology<ul><li>Cell Biology – BIOL [204 + 205] or BIOL 401</li><li>Genetics – BIOL 341</li></ul></li>
<li>Chemistry<ul><li>General Chemistry 1 – CHEM 217</li><li>Organic Chemistry – CHEM 350</li></ul></li>
<li>Math<ul><li>Calculus 1 - MATH 265</li></ul></li><li>English<ul><li>ENGL 255 or ENGL 177</li></ul></li></ul></details>
<details><summary><h3>Toronto (all campuses)</h3></summary><ul><li>Chemistry<ul><li>General Chemistry 1 – CHM 110H, CHM [135H + 136H], CHM A10H, or CHM 151Y</li></ul></li></ul></details></main>`;
const FIRST_PAGE = `<main><h1>Clearing 1A and 1B failed courses</h1><table><tr><th>1A and 1B Courses</th><th colspan="2">Acceptable Equivalent Courses</th></tr>
<tr><td></td><td>UWaterloo</td><td>Other Universities (Letter of Permission required and to be completed prior to enrolling in the course)</td></tr>
<tr><td>MATH 116, MATH 117</td><td>MATH 127*, 137*</td><td>Athabasca University - MATH 265^</td></tr>
<tr><td>AE / CIVE 115</td><td>MATH 114*, MATH 115</td><td>Athabasca University - Math 270^</td></tr>
<tr><td>MATH 115</td><td>MATH 114*</td><td>Athabasca University - MATH 270^ University of Calgary - MATH 211, 213^ Toronto Metropolitan University - CMTH 108^</td></tr>
<tr><td>MSE 121</td><td>Not available</td><td>Athabasca University - COMP 218^ Toronto Metropolitan University - CCPS 109^, 118^, 125^</td></tr>
<tr><td>CIVE 104</td><td>PHYS 115</td><td>Not available</td></tr></table>
<table><tr><th>Course Acronym</th><th>Meaning</th><th></th></tr><tr><td>AE</td><td>Architectural Engineering</td><td></td></tr></table></main>`;
const COLLEGE_PAGE = `<main><h1>College pathways to Recreation and Leisure Studies</h1><h2>Unofficial course transfer guide</h2><h2>Conestoga College</h2>
<table><tr><th>Conestoga course(s)</th><th>Waterloo course equivalent/transfer credit</th><th>Credit weight</th></tr>
<tr><td>FPLT 1270/FPLT 1200</td><td>REC 253/312*</td><td>0.50</td></tr><tr><td>REC 1090 + REC 2170</td><td>REC 120</td><td>0.50</td></tr>
<tr><td>REC 1060</td><td>SPCOM 1XX</td><td>0.50</td></tr><tr><td>Program and general education electives</td><td>Up to 1.5 units of additional credits</td><td>1.50</td></tr></table></main>`;
const AU_JSON = JSON.stringify({ data: `<tr class="odd"><td class="course_number">MATH 137</td><td class="course_name">Calculus 1 For Honours Math</td><td class="course_credits">MATH 265(3)</td><td class="course_effective">200809</td><td class="course_comments"></td><td class="course_status">Approved</td></tr>
<tr><td class="course_number">CS 137</td><td class="course_name">Programming Principles</td><td class="course_credits">COMP 2XX(3)</td><td class="course_effective">201609</td><td class="course_comments"></td><td class="course_status">Approved</td></tr>
<tr><td class="course_number">ARTS 280</td><td class="course_name">Statistics for Arts</td><td class="course_credits">MATH 215(3) AND  NOT TO TAKE MATH 216(0)</td><td class="course_effective">202209</td><td class="course_comments"></td><td class="course_status">Approved</td></tr>
<tr><td class="course_number">PSYCH 211</td><td class="course_name">Developmental Psychology</td><td class="course_credits"></td><td class="course_effective">198109 - 200508</td><td class="course_comments">Additional information required</td><td class="course_status">Denied</td></tr>`, info: { showsearch: 1 }, debug: '' });

test('elsewhere: Pharmacy’s, First-Year Engineering’s, the colleges’ and Athabasca’s lists, as their pages word them', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const ph = L.readPharm(PHARM_PAGE);
  assert.deepEqual(ph.map((s) => [s.name, s.reqs.length]), [['Waterloo', 6], ['Athabasca', 6], ['Toronto (all campuses)', 1]]);
  assert.deepEqual(ph[1].reqs[0], ['Biology', 'Cell Biology', 'BIOL [204 + 205] or BIOL 401']);
  assert.deepEqual(ph[1].reqs[4], ['Math', 'Calculus 1', 'MATH 265'], 'a hyphen for the dash');
  assert.deepEqual(ph[1].reqs[5], ['English', '', 'ENGL 255 or ENGL 177'], 'English’s list has no name of its own');
  assert.deepEqual(L.pharmAlts('BIOL [204 + 205] or BIOL 401'), ['BIOL 204 + BIOL 205', 'BIOL 401'], 'a pair to take together is one choice');
  assert.deepEqual(L.pharmAlts('BIOC 202, 203, or 304; or BIOL 201 or 311'), ['BIOC 202', 'BIOC 203', 'BIOC 304', 'BIOL 201', 'BIOL 311'], 'a bare number goes with the subject before it');
  assert.deepEqual(L.pharmAlts('[HTH SCI 1I06 + BIOL 1M03], BIOL [1A03 + 1AA3], IBEHS 1EP6 A/B, or MOLBIO 2C03'), ['HTH SCI 1I06 + BIOL 1M03', 'BIOL 1A03 + BIOL 1AA3', 'IBEHS 1EP6 A/B', 'MOLBIO 2C03']);
  assert.deepEqual(L.pharmAlts('CHEM/ENCH [211 + 212], CHEM 280, or CHEM/ENCH 311'), ['CHEM/ENCH 211 + CHEM/ENCH 212', 'CHEM 280', 'CHEM/ENCH 311']);
  assert.deepEqual(L.pharmAlts('CHM 110H, CHM [135H + 136H], CHM A10H, or CHM 151Y'), ['CHM 110H', 'CHM 135H + CHM 136H', 'CHM A10H', 'CHM 151Y']);
  assert.deepEqual(L.pharmAlts('BF 190, CH490, or General Biology II'), ['BF 190', 'CH490', 'General Biology II'], 'what isn’t a code stays as written');

  const first = L.readFirst(FIRST_PAGE);
  assert.equal(first.length, 5, 'the rows that start with a course; not the headings, not the glossary');
  assert.deepEqual(first[0], ['MATH 116, MATH 117', 'MATH 127*, 137*', 'Athabasca University - MATH 265^']);
  assert.deepEqual(L.firstCourses('AE / CIVE / ENVE / GEOE 115'), ['AE115', 'CIVE115', 'ENVE115', 'GEOE115']);
  assert.deepEqual(L.firstCourses('MATH 116, MATH 117'), ['MATH116', 'MATH117']);
  assert.deepEqual(L.firstCourses('ENGL / COMMST 191'), ['ENGL191', 'COMMST191']);
  assert.deepEqual(L.firstOthers('Athabasca University - Math 270^ University of Calgary - MATH 211, 213^ Toronto Metropolitan University - CMTH 108^'), [
    { school: 'Athabasca University', course: 'MATH 270' },
    { school: 'University of Calgary', course: 'MATH 211, 213' },
    { school: 'Toronto Metropolitan University', course: 'CMTH 108' },
  ]);
  assert.deepEqual(L.firstOthers('Athabasca University - COMP 218^ Toronto Metropolitan University - CCPS 109^, 118^, 125^')[1], { school: 'Toronto Metropolitan University', course: 'CCPS 109, 118, 125' });
  assert.deepEqual(L.firstOthers('Not available'), []);
  // The Waterloo courses the office accepts in a failed one's place: the asterisk is "online".
  assert.deepEqual(L.firstStandIns('MATH 127*, 137*'), [{ codes: ['MATH127'], both: false, online: true, note: '' }, { codes: ['MATH137'], both: false, online: true, note: '' }]);
  assert.deepEqual(L.firstStandIns('MATH 119, 128*, 138*').map((o) => [o.codes[0], o.online]), [['MATH119', false], ['MATH128', true], ['MATH138', true]]);
  assert.deepEqual(L.firstStandIns('NE 131, PHYS 115, or (PHYS 121 and 122 - no lab component required)'), [
    { codes: ['NE131'], both: false, online: false, note: '' },
    { codes: ['PHYS115'], both: false, online: false, note: '' },
    { codes: ['PHYS121', 'PHYS122'], both: true, online: false, note: 'no lab component required' },
  ], 'a pair in brackets is both, and the “and” is no subject');
  assert.deepEqual(L.firstStandIns('ECE 105, PHYS 111 (must obtain 70% or higher), 121*'), [
    { codes: ['ECE105'], both: false, online: false, note: '' },
    { codes: ['PHYS111'], both: false, online: false, note: 'must obtain 70% or higher' },
    { codes: ['PHYS121'], both: false, online: true, note: '' },
  ], 'an “or” inside brackets splits nothing');
  assert.deepEqual(L.firstStandIns('EMLS 129R/ENGL 129R, ENGL 109, ENGL / COMMST 192').map((o) => o.codes), [['EMLS129R', 'ENGL129R'], ['ENGL109'], ['ENGL192', 'COMMST192']], 'one course under two codes');
  assert.deepEqual(L.firstStandIns('ECE 140, AE / CIVE / ENVE / GEOE 123')[1].codes, ['AE123', 'CIVE123', 'ENVE123', 'GEOE123']);
  assert.deepEqual([L.firstStandIns('Not available'), L.firstStandIns('Not Available'), L.firstStandIns('')], [[], [], []]);
  // Two courses that stand for one together stay together; a title that starts with "and" is still a title.
  assert.deepEqual(L.hostCourse('MATH 3801 & MATH 3901'), { code: 'MATH 3801 & MATH 3901', title: '' });
  assert.deepEqual(L.hostCourse('COMP 1100 + COMP 1110 Programming'), { code: 'COMP 1100 + COMP 1110', title: 'Programming' });
  assert.deepEqual(L.hostCourse('SOC 2001 and Society'), { code: 'SOC 2001', title: 'and Society' });
  assert.equal(L.hostKey(L.hostCourse('MATH 3801 & MATH 3901')), 'MATH3801MATH3901');
  assert.deepEqual([L.dayWords('2024-01-30'), L.dayWords('2023-05-03'), L.dayWords('2022-08'), L.dayWords('')], ['January 30, 2024', 'May 3, 2023', 'August 2022', '']);

  const college = L.readCollege(COLLEGE_PAGE);
  assert.equal(college.title, 'College pathways to Recreation and Leisure Studies');
  assert.deepEqual(college.colleges.map((c) => [c.name, c.rows.length]), [['Conestoga College', 4]]);
  assert.deepEqual(college.colleges[0].rows[1], ['REC 1090 + REC 2170', 'REC 120', '0.50']);
  assert.deepEqual(
    L.collegeLinks('<main><a href="/future-students/transfer-students/college-pathways-recreation-and-leisure-studies">Rec</a> <a href="/future-students/transfer-students/ssw-to-sds#top">SSW</a> <a href="/future-students/transfer-students/how-apply">How</a> <a href="https://example.com/future-students/transfer-students/a-to-b">Elsewhere</a></main>'),
    ['https://uwaterloo.ca/future-students/transfer-students/college-pathways-recreation-and-leisure-studies', 'https://uwaterloo.ca/future-students/transfer-students/ssw-to-sds'],
  );

  const au = L.readAu(AU_JSON);
  assert.equal(au.length, 4);
  assert.deepEqual(au[0], ['MATH 137', 'Calculus 1 For Honours Math', 'MATH 265(3)', '200809', '', 'Approved']);
  assert.deepEqual(L.readAu(`<main>${AU_JSON}</main>`).length, 4, 'wrapped, as a saved page is');
  assert.deepEqual(L.readAu('<html>Service unavailable</html>'), []);
  assert.deepEqual(L.auCredit('MATH 265(3)'), ['MATH 265']);
  assert.deepEqual(L.auCredit('COMP 2XX(3)'), [], 'a credit in the subject names no course');
  assert.deepEqual(L.auCredit('MATH 215(3) AND  NOT TO TAKE MATH 216(0) AND  NOT TO TAKE MGSC 301(0)'), ['MATH 215']);
  assert.deepEqual(L.auCredit('APST 305(3) OR PHYS 2XX(3)'), ['APST 305']);
});

test('elsewhere: every list in one model, each shown for what it is', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const resolve = (c) => (c === 'SPCOM100' ? 'COMMST100' : /^(?:CS137|CIVE104)$/.test(c) ? '' : c);
  const m = L.model(
    { math: L.readMath(MATH_PAGE), pharm: L.readPharm(PHARM_PAGE), first: L.readFirst(FIRST_PAGE), colleges: [{ url: 'https://uwaterloo.ca/future-students/transfer-students/college-pathways-recreation-and-leisure-studies', ...L.readCollege(COLLEGE_PAGE) }], au: L.readAu(AU_JSON) },
    { resolve },
  );
  const au = m.schools.get('athabasca-university');
  assert.deepEqual([au.name, au.country, au.by.sort()], ['Athabasca University', 'Canada', ['au', 'first', 'pharm']]);
  const of = (s, code) => s.courses.find((c) => c.code === code);
  // One Athabasca course, three lists: Pharmacy's prerequisite, Engineering's failed-course list, Athabasca itself.
  assert.deepEqual(of(au, 'MATH 265').as.map((h) => [h.by, h.codes, h.note, h.when]).sort(), [
    ['au', ['MATH137'], '', '2008-09'],
    ['first', ['MATH116', 'MATH117'], '', ''],
    ['pharm', ['MATH107', 'MATH109', 'MATH116', 'MATH117', 'MATH124', 'MATH127', 'MATH137', 'MATH147'], 'Calculus 1', ''],
  ]);
  assert.deepEqual(of(au, 'MATH 270').as, [{ n: 2, by: 'first', codes: ['AE115', 'CIVE115', 'MATH115'], label: '', note: '', when: '', progs: [] }], 'one course that clears several: one answer, with them all');
  assert.deepEqual(of(au, 'BIOL 204 + BIOL 205').as[0].codes, ['BIOL130']);
  assert.equal(of(au, 'BIOL 204 + BIOL 205').key, 'BIOL204BIOL205');
  assert.deepEqual(of(au, 'CHEM 350').as[0], { n: 1, by: 'pharm', codes: ['CHEM264', 'CHEM266', 'CHEM262'], label: '', note: 'Organic Chemistry', when: '', progs: [] }, '“Organic Chemistry” is Waterloo’s “Organic Chemistry 1”');
  assert.ok(!of(au, 'ENGL 255'), 'English is any writing course, eleven of them here: a category, not an equivalent');
  assert.deepEqual(of(au, 'MATH 215').as[0].codes, ['ARTS280'], 'the course Athabasca names; never the ones it says not to take');
  assert.ok(!au.courses.some((c) => /2XX/.test(c.code)), 'an unspecified Athabasca credit matches nothing');
  assert.ok(!m.byCourse.has('PSYCH211'), 'a request Athabasca denied');
  assert.deepEqual(m.schools.get('university-of-toronto').courses.map((c) => c.code), ['CHM 110H', 'CHM 135H + CHM 136H', 'CHM 151Y', 'CHM A10H'], 'Pharmacy’s “Toronto (all campuses)”');
  assert.deepEqual(m.schools.get('toronto-metropolitan-university').courses.map((c) => [c.code, c.as[0].codes]), [['CCPS 109, 118, 125', ['MSE121']], ['CMTH 108', ['MATH115']]]);
  const con = m.schools.get('conestoga-college');
  assert.deepEqual(con.courses.map((c) => [c.code, c.as[0].codes, c.as[0].note]), [
    ['FPLT 1270/FPLT 1200', ['REC253', 'REC312'], 'Recreation and Leisure Studies'],
    ['REC 1060', ['SPCOM1XX'], 'Recreation and Leisure Studies'],
    ['REC 1090 + REC 2170', ['REC120'], 'Recreation and Leisure Studies'],
  ], 'a rule about electives isn’t a course');
  assert.deepEqual(con.courses.map((c) => c.as[0].how), ['one of these', '', ''], '“REC 253/312” is one or the other');
  // The guides' own "+" (both credits) and "OR" (one of them), and the units when a line is worth more than 0.5.
  const sds = L.model({ colleges: [{ url: 'https://uwaterloo.ca/future-students/transfer-students/ssw-to-sds', title: 'Social Service Worker to Social Development Studies', colleges: [{ name: 'Niagara College', rows: [
    ['SOWK 1105 + SOWK 1205 + SOWK 1305', 'SOCWK 120R + SOCWK 1XX', '1.00'],
    ['COMM 1240', 'ENGL 210F OR ENGL 2XX', '0.50'],
    ['General education electives', 'SOCWK 2XX OR SDS 2XX OR SOC 2XX (up to 1.0 units)', '1.0'],
    ['Program electives (up to 1.0 units) from: SWRK 2092 + SWRK 2058 OR SWRK 2093', 'SOCWK 2XX OR SDS 2XX (up to 1.0 units)', '1.0'],
  ] }] }] }).schools.get('niagara-college');
  assert.deepEqual(sds.courses.map((c) => [c.code || c.title.slice(0, 17), c.as[0].codes, c.as[0].note, c.as[0].how]), [
    ['COMM 1240', ['ENGL210F', 'ENGL2XX'], 'Social Development Studies', 'one of these'],
    ['SOWK 1105 + SOWK 1205 + SOWK 1305', ['SOCWK120R', 'SOCWK1XX'], 'Social Development Studies', 'both, 1.0 unit'],
    ['Program electives', ['SOCWK2XX', 'SDS2XX'], 'Social Development Studies; SOCWK 2XX OR SDS 2XX (up to 1.0 units)', 'one of these'],
  ], 'electives with no course named are a rule; the page’s own words where each has a condition');
  assert.match(L.schoolPage(sds, { known: { href: () => '' }, titleOf: () => '', builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' }), /<b>SOCWK 120R<\/b><br><b>SOCWK 1XX<\/b>[^\n]*?<span class="t el-when">Both, 1\.0 unit<\/span>/);
  assert.equal(L.packed({ schools: new Map([['niagara-college', sds]]) }).rows[1][5], 'Social Development Studies; both, 1.0 unit');
  const fan = L.model({ colleges: [{ url: 'u', title: 'College pathways to Recreation and Leisure Studies', colleges: [{ name: 'Fanshawe College', rows: [['RECN 1037', 'XXX 999', '0.50']] }] }] }).schools.get('fanshawe-college');
  assert.deepEqual([fan.courses[0].as[0].codes, fan.courses[0].as[0].label, fan.courses[0].as[0].note], [[], 'XXX 999', 'Recreation and Leisure Studies; a credit with no subject or course named'], 'a credit that names no course is no course of Waterloo’s');
  // A course's list: what Waterloo approves outright, then the rest; a prerequisite eight courses meet alike, last.
  assert.deepEqual(m.byCourse.get('MATH117').map((x) => [x.school.slug, x.course.code, x.hit.by]), [['athabasca-university', 'MATH 265', 'first'], ['athabasca-university', 'MATH 265', 'pharm']]);
  assert.deepEqual(m.byCourse.get('MATH137').map((x) => x.hit.by), ['au', 'pharm']);
  assert.equal(L.said(m.byCourse.get('MATH137')[0].hit), 'Athabasca’s own decision, the other way round: September 2008');
  assert.equal(L.said(m.byCourse.get('MATH117')[0].hit), 'First-Year Engineering: clears a failed course, on a Letter of Permission');
  assert.equal(L.said(m.byCourse.get('MATH117')[1].hit), 'Pharmacy: meets the same PharmD prerequisite (Calculus 1)');
  assert.equal(L.said(con.courses[0].as[0]), 'College transfer guide: Recreation and Leisure Studies');
  const p = L.packed(m, { pharm: '2026-12-08' });
  assert.deepEqual(p.rows.find((r) => r[0] === 'athabasca-university' && r[2] === 'MATH 265' && r[6] === 'f'), ['athabasca-university', 'MATH265', 'MATH 265', '', ['MATH116', 'MATH117'], '', 'f', '', []]);
  assert.deepEqual([...new Set(p.rows.map((r) => r[6]))].sort(), ['a', 'c', 'f', 'm', 'p']);

  const known = { href: (c) => `/${c.toLowerCase()}/` };
  const page = L.schoolPage(au, { known, titleOf: () => 'A Title', builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  for (const id of ['first-h', 'pharm-h', 'au-h']) assert.match(page, new RegExp(`<h2 id="${id}">`));
  assert.match(page, /Clears a failed<\/th>/);
  assert.match(page, /<b>MATH 270<\/b><\/td><td><a class="cc" href="\/ae115\/">AE 115<\/a>, <a class="cc" href="\/cive115\/">CIVE 115<\/a>, <a class="cc" href="\/math115\/">MATH 115<\/a><\/td>/, 'a run of courses on one line');
  assert.match(page, /<span class="t el-when">PharmD: Calculus 1<\/span>/);
  assert.match(page, /It shows Athabasca sees the two as a match, not that Waterloo will\./);
  assert.match(page, /Decided for courses from September 2008/);
  const sec = L.elsewhereSection('MATH117', m.byCourse.get('MATH117'));
  assert.match(sec, /1 course at 1 school has counted as /, 'one course on two lists is one course');
  assert.equal(sec.match(/<tr><td>/g).length, 1);
  assert.match(sec, /<b>MATH 265<\/b><span class="t el-when"><b class="kd kd-lop">Letter of Permission<\/b> First-Year Engineering: clears a failed course, on a Letter of Permission<\/span><span class="t el-when"><b class="kd kd-prereq">PharmD prerequisite<\/b> Pharmacy: meets the same PharmD prerequisite \(Calculus 1\)<\/span><\/td>/);
  assert.match(sec, /From First-Year Engineering and Pharmacy\./);
  const hub = L.elsewherePage({ model: m, read: { math: '2026-12-08', pharm: '2026-12-08' }, builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(hub, /<h2 id="c-canada">Canada<\/h2>/);
  assert.match(hub, /<b class="kd kd-lop">Letter of Permission<\/b> 3<\/span> <span class="kdn"><b class="kd kd-prereq">PharmD prerequisite<\/b> 6<\/span> <span class="kdn"><b class="kd kd-theirs">Athabasca’s decision<\/b> 2<\/span>/, 'each school by the kinds of route it has');
  assert.match(hub, /id="rules-h">Each faculty’s rules/);
  assert.match(hub, /For any Faculty of Mathematics course, exchange is the way/);
  assert.match(hub, /School of Pharmacy: acceptable courses for PharmD admission<\/a> <span class="t">read 2026-12-08<\/span>/);
  assert.doesNotMatch(hub, /Engineering: course packages/, 'only the lists it has');
  for (const html of [page, sec, hub]) assert.doesNotMatch(html, /undefined|\[object/);

  // What clears a failed course, from First-Year Engineering's table: at Waterloo and elsewhere.
  assert.deepEqual([...m.clears.keys()].sort(), ['AE115', 'CIVE115', 'MATH115', 'MATH116', 'MATH117', 'MSE121']);
  assert.deepEqual(m.clears.get('MATH117'), {
    uw: [{ codes: ['MATH127'], both: false, online: true, note: '' }, { codes: ['MATH137'], both: false, online: true, note: '' }],
    out: [{ slug: 'athabasca-university', name: 'Athabasca University', code: 'MATH 265' }],
  });
  assert.deepEqual(m.clears.get('AE115').uw.map((o) => o.codes[0]), ['MATH114', 'MATH115']);
  assert.deepEqual(m.clears.get('MATH115').uw.map((o) => o.codes[0]), ['MATH114'], 'never itself');
  assert.deepEqual(m.clears.get('MSE121'), { uw: [], out: [{ slug: 'athabasca-university', name: 'Athabasca University', code: 'COMP 218' }, { slug: 'toronto-metropolitan-university', name: 'Toronto Metropolitan University', code: 'CCPS 109, 118, 125' }] });
  assert.ok(!m.clears.has('CIVE104'), 'a course the calendar no longer has (here: one resolve() drops)');
  assert.deepEqual(m.standsFor.get('MATH137'), ['MATH116', 'MATH117']);
  assert.deepEqual(m.standsFor.get('MATH115'), ['AE115', 'CIVE115']);
  assert.deepEqual(p.clears, { MATH116: [[['MATH127'], 0, 1, ''], [['MATH137'], 0, 1, '']], MATH117: [[['MATH127'], 0, 1, ''], [['MATH137'], 0, 1, '']], AE115: [[['MATH114'], 0, 1, ''], [['MATH115'], 0, 0, '']], CIVE115: [[['MATH114'], 0, 1, ''], [['MATH115'], 0, 0, '']], MATH115: [[['MATH114'], 0, 1, '']], MSE121: [] }, 'every course on the table, with what clears it at Waterloo');
  const clear = L.clearSection('MATH117', m, { known });
  assert.match(clear, /<h2 id="clear-h">Failed it\? Ways to clear it<\/h2>/);
  assert.match(clear, /<li><b class="kd kd-exam">Supplemental exam<\/b> <span>No course to take/);
  assert.match(clear, /<li><b class="kd kd-uw">At Waterloo<\/b> <span>MATH 117 again when it next runs, or in its place <a class="cc" href="\/math127\/">MATH 127<\/a> <i class="onl">Online<\/i>, <a class="cc" href="\/math137\/">MATH 137<\/a> <i class="onl">Online<\/i>\. The online ones fit a work term\.<\/span><\/li>/);
  assert.match(clear, /<li><b class="kd kd-lop">Letter of Permission<\/b> <span><a href="\/exchange\/athabasca-university\/">Athabasca University<\/a> <b>MATH 265<\/b>\. Approved before you enrol, and it needs 60% there\.<\/span><\/li>/);
  const stands = L.clearSection('MATH137', m, { known });
  assert.match(stands, /<h2 id="clear-h">Clears a failed course<\/h2>/);
  assert.match(stands, /accepts MATH 137 in place of a failed <a class="cc" href="\/math116\/">MATH 116<\/a> or <a class="cc" href="\/math117\/">MATH 117<\/a>\./);
  const both = L.clearSection('MATH115', m, { known });
  assert.match(both, /Failed it\?/, 'a course on the table that also stands in for another: both said');
  assert.match(both, /accepts MATH 115 in place of a failed/);
  assert.equal(L.clearSection('CS135', m, { known }), '', 'not on the table: nothing');
  assert.match(hub, /<h2 id="fail-h">First-Year Engineering: clearing a 1A or 1B course<\/h2>/);
  assert.match(hub, /<a href="#fail-h">First-year Engineering<\/a>/, 'in the contents');
  assert.match(hub, /<li><span class="tpt"><b>MATH 116<\/b>, <b>MATH 117<\/b><\/span><span class="el-way"><b class="kd kd-uw">At Waterloo<\/b> <b>MATH 127<\/b> <i class="onl">Online<\/i>, <b>MATH 137<\/b> <i class="onl">Online<\/i><\/span><span class="el-way"><b class="kd kd-lop">Letter of Permission<\/b> <a href="\/exchange\/athabasca-university\/">Athabasca University<\/a> MATH 265<\/span><\/li>/, 'the table’s row, each way by its kind');
  assert.match(hub, /<ul class="el-kinds">\n<li><b class="kd kd-abroad">Abroad<\/b> <span>On exchange at a partner university\.<\/span><\/li>/);
  assert.equal((hub.match(/<ul class="el-kinds">[\s\S]*?<\/ul>/)[0].match(/<li>/g) ?? []).length, 8, 'every kind, once');
  assert.doesNotMatch(L.elsewherePage({ model: L.model({ math: L.readMath(MATH_PAGE) }), builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' }), /id="fail-h"/, 'no table read: no section');
  // What kind of route a line is.
  assert.deepEqual(Object.keys(L.KINDS), ['abroad', 'lop', 'laurier', 'uw', 'exam', 'college', 'prereq', 'theirs']);
  assert.deepEqual(
    [['math', {}], ['eng', { country: 'Singapore' }], ['eng', { country: 'Canada' }], ['eng', { via: 'National University of Singapore' }], ['first', {}], ['pharm', {}], ['college', {}], ['au', {}]].map(([by, sch]) => L.kindOf({ by }, sch)),
    ['abroad', 'abroad', 'lop', 'lop', 'lop', 'prereq', 'college', 'theirs'],
    'Engineering’s courses at a Canadian school were taken online during an exchange: a Letter of Permission',
  );
  assert.match(page, /<h2 id="first-h">First-Year Engineering <b class="kd kd-lop">Letter of Permission<\/b> <span class="t">3 courses<\/span><\/h2>/);
  assert.match(page, /<h2 id="au-h">Athabasca <b class="kd kd-theirs">Athabasca’s decision<\/b>/);

  // A course Mathematics lists two ways: both shown with their dates, neither picked, and who to ask.
  const liv = L.model({ math: [{ name: 'University of Liverpool', country: 'United Kingdom', rows: [['COMP111 Introduction to Artificial Intelligence', 'CS 1XX (not for CS majors)', 'May 30, 2023'], ['COMP111 Introduction to Artificial Intelligence', 'CS 486', 'May 3, 2023'], ['COMP122 Object-Oriented Programming', 'CS 2XX', 'October 31, 2024']] }] });
  const livPage = L.schoolPage(liv.schools.get('university-of-liverpool'), { known, titleOf: () => 'A Title', builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(livPage, /<span class="t el-when">Approved May 3, 2023<\/span><span class="t el-when">Mathematics also lists it as CS 1XX \(not for CS majors\), May 30, 2023\. Ask Mathematics which is yours\.<\/span>/);
  assert.match(livPage, /<span class="t el-when">Approved May 30, 2023<\/span><span class="t el-when">Mathematics also lists it as CS 486, May 3, 2023\. Ask Mathematics which is yours\.<\/span>/);
  assert.equal(livPage.match(/Mathematics also lists it/g).length, 2, 'not on a course it lists once');
  const livSec = L.elsewhereSection('CS486', liv.byCourse.get('CS486'));
  assert.match(livSec, /<b class="kd kd-abroad">Abroad<\/b> Mathematics, May 3, 2023<\/span><span class="t el-when el-two">Mathematics also lists it as CS 1XX \(not for CS majors\), May 30, 2023\. Ask Mathematics which is yours\.<\/span>/);
});

test('elsewhere: a course Laurier teaches says how to get into it', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const bus = { code: 'BUS231W', title: 'Business Law (WLU)', description: 'Taught at Wilfrid Laurier University. Refer to WLU Undergraduate Calendar for course description.' };
  const econ = { code: 'ECON120W', title: 'Introduction to Microeconomics (WLU)', description: 'Taught at Wilfrid Laurier University.' };
  assert.deepEqual([bus, econ, { code: 'BUS111W', title: 'Understanding the Business Environment', description: 'Taught at Wilfrid Laurier University.' }, { code: 'CS135', title: 'Designing Functional Programs', description: '' }, { code: 'ARTS130W', title: 'A Seminar', description: 'Writing-intensive.' }, null].map(L.atLaurier), [true, true, true, false, false, false], 'a W on the end and the calendar saying so');
  const sec = L.laurierSection(bus);
  assert.match(sec, /<h2 id="laurier-h">Taught at Laurier: how to get in<\/h2>/);
  assert.match(sec, /<b class="kd kd-laurier">At Laurier<\/b> BUS 231W is Laurier’s BU 231 on your Waterloo record/);
  assert.match(sec, /<li><b>On campus<\/b> <span>Look for it in Waterloo’s Schedule of Classes\. If the course and section are listed, enrol on Quest like any Waterloo course/);
  assert.match(sec, /Section 999 is reserved for double-degree students/);
  assert.match(sec, /<li><b>Online<\/b> <span>Laurier’s Online Learning version goes through the Cross-Registration Form/);
  assert.match(sec, new RegExp(`<a href="${L.XREG_FORM.replace(/[.?]/g, '\\$&')}">The Registrar’s Cross-Registration Form</a>`));
  // Any other subject: the form, on campus or online; nothing about Quest or Laurier's BU numbers.
  const other = L.laurierSection(econ);
  assert.match(other, /ECON 120W is a Laurier course on your Waterloo record\./);
  assert.match(other, /<li><b>On campus or online<\/b> <span>It goes through the Cross-Registration Form: one a term, signed by your academic advisor/);
  assert.doesNotMatch(other, /Schedule of Classes|BU 120|double-degree/);
  assert.equal(L.laurierSection({ code: 'CS135', title: 'Designing Functional Programs', description: '' }), '');
  const m = L.model({ math: L.readMath(MATH_PAGE) });
  const known = { href: (c) => `/${c.toLowerCase()}/` };
  const hub = L.elsewherePage({ model: m, known, laurier: [econ, bus], builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(hub, /<h2 id="laurier-h">At Laurier<\/h2>/);
  assert.match(hub, /a Laurier course ends in W: <a class="cc" href="\/bus231w\/">BUS 231W<\/a>, <a class="cc" href="\/econ120w\/">ECON 120W<\/a>\./, 'the calendar’s Laurier courses, in order');
  assert.match(hub, /<p class="also" id="toc-h">.*<a href="#laurier-h">At Laurier<\/a>/, 'in the contents');
  assert.match(hub, /Laurier courses use cross-registration instead \(<a href="#laurier-h">At Laurier<\/a>\)\./);
  const none = L.elsewherePage({ model: m, known, builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.doesNotMatch(none, /id="laurier-h"|href="#laurier-h"/, 'no Laurier courses given: no section, and no link to one');
  assert.match(none, /Laurier courses use cross-registration instead\./);
});

test('elsewhere: the monthly reader reads the other four lists too', async () => {
  const R = await import('./elsewhere.mjs');
  const L = await import('./lib/elsewhere.mjs');
  const { mkdtemp, readFile: rf, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(`${tmpdir()}/else2-`);
  const quiet = { log() {}, warn() {} };
  const rec = L.COLLEGE_URLS[0];
  const pages = { [L.PHARM_URL]: PHARM_PAGE, [L.FIRST_URL]: FIRST_PAGE, [L.COLLEGE_INDEX]: `<main><a href="${rec}">Recreation</a></main>`, [rec]: COLLEGE_PAGE, [L.AU_URL]: AU_JSON };
  const asked = [];
  const get = (set) => async (url) => {
    asked.push(url);
    return set[url] ? { status: 200, url, html: set[url] } : { status: 404, url, html: '' };
  };
  const read = async (f) => JSON.parse(await rf(`${dir}/${f}.json`, 'utf8'));
  try {
    assert.deepEqual(await R.main([], { now: new Date('2026-12-08T10:00:00Z'), dir, get: get(pages), log: quiet }), { written: 4 }, 'the four whose pages answered');
    assert.deepEqual([(await read('pharm')).schools.length, (await read('first')).rows.length, (await read('colleges')).pages[0].colleges[0].rows.length, (await read('athabasca')).rows.length], [3, 5, 4, 4]);
    assert.deepEqual([(await read('pharm')).source, (await read('athabasca')).source, (await read('athabasca')).read], [L.PHARM_URL, L.AU_PAGE, '2026-12-08']);
    assert.equal(asked.filter((u) => u === L.AU_URL).length, 1, 'Athabasca is asked once, for Waterloo’s whole list');
    // A page that lost Waterloo's own courses (what the others stand for), an error page from Athabasca, a guide gone
    // from its page: each keeps what it had.
    const bad = { ...pages, [L.PHARM_URL]: PHARM_PAGE.replace('<h3>Waterloo</h3>', '<h3>Waterloo campus</h3>'), [L.AU_URL]: 'Service unavailable', [rec]: '<main><h1>College pathways</h1></main>' };
    assert.deepEqual(await R.main([], { now: new Date('2027-01-04T10:00:00Z'), dir, get: get(bad), log: quiet }), { written: 0 });
    assert.deepEqual([(await read('pharm')).schools[0].name, (await read('athabasca')).rows.length, (await read('colleges')).pages.length], ['Waterloo', 4, 1]);
    assert.deepEqual(await R.main(['--only', 'first'], { now: new Date('2027-02-04T10:00:00Z'), dir, get: get({ ...pages, [L.FIRST_URL]: FIRST_PAGE.replace('<tr><td>CIVE 104</td>', '<tr><td>ECE 106</td><td>NE 241</td><td>Athabasca University - PHYS 205^</td></tr><tr><td>CIVE 104</td>') }), log: quiet }), { written: 1 });
    assert.deepEqual([(await read('first')).read, (await read('first')).rows.length], ['2027-02-04', 6]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('elsewhere: the other lists’ data files, and what they add up to', async () => {
  const L = await import('./lib/elsewhere.mjs');
  const read = (f) => JSON.parse(readFileSync(new URL(`../data/elsewhere/${f}.json`, import.meta.url), 'utf8'));
  const [pharm, first, colleges, au] = ['pharm', 'first', 'colleges', 'athabasca'].map(read);
  assert.ok(pharm.schools.length > 25 && pharm.schools.some((s) => s.name === 'Waterloo') && pharm.schools.every((s) => s.reqs.every((r) => r.length === 3)));
  assert.ok(first.rows.length > 20 && first.rows.every((r) => r.length === 3));
  assert.ok(colleges.pages.length >= 2 && colleges.pages.every((p) => /^https:\/\/uwaterloo\.ca\/future-students\//.test(p.url) && p.colleges.length));
  assert.ok(au.rows.length > 50 && au.rows.every((r) => r.length === 6));
  const m = L.model({ math: read('math').schools, eng: read('eng').pages, pharm: pharm.schools, first: first.rows, colleges: colleges.pages, au: au.rows });
  assert.ok(L.countOf(m).schools > 100, `${L.countOf(m).schools} schools`);
  assert.ok([...m.schools.values()].every((s) => s.country), 'every school has its country');
  const ath = m.schools.get('athabasca-university');
  assert.deepEqual(['au', 'eng', 'first', 'pharm'].filter((by) => ath.by.includes(by)), ['au', 'eng', 'first', 'pharm'], 'Athabasca is on four of the lists');
  const forMath117 = m.byCourse.get('MATH117').filter((x) => x.school.slug === 'athabasca-university').map((x) => [x.course.code, x.hit.by]);
  assert.deepEqual(forMath117[0], ['MATH 265', 'first'], 'the failed-course list first');
  assert.ok(m.byCourse.get('BIOL130').some((x) => x.hit.by === 'pharm' && x.school.slug === 'university-of-toronto'));
  assert.ok(!m.byCourse.get('ENGL109')?.some((x) => x.hit.by === 'pharm'), 'Pharmacy’s English list isn’t an equivalent');
  for (const s of m.schools.values()) for (const c of s.courses) assert.match(c.key, /^[A-Z0-9.-]{1,24}$/, `${s.slug}: ${c.code} ${c.title}`);
  assert.deepEqual(m.clears.get('MATH117').uw.map((o) => [o.codes[0], o.online]), [['MATH127', true], ['MATH137', true]]);
  assert.deepEqual(m.clears.get('MATH117').out.map((o) => [o.slug, o.code]), [['athabasca-university', 'MATH 265']]);
  assert.deepEqual(m.clears.get('ECE105').uw.at(-1), { codes: ['PHYS121', 'PHYS122'], both: true, online: false, note: 'no lab component required' });
  assert.ok(m.clears.size >= 35 && [...m.clears.values()].every((c) => c.uw.length || c.out.length), 'every course on the table has a way');
  assert.deepEqual(m.schools.get('university-of-new-south-wales').courses.find((c) => /3801/.test(c.code)).code, 'MATH 3801 & MATH 3901', 'a pair that stands for STAT 333 together');
  const cpa = read('cpa');
  assert.equal(cpa.carleton.rows.length, 17);
  assert.deepEqual(cpa.carleton.rows[0], ['Intermediate Financial Accounting I', 'AFM 291', 'ACCT 351']);
  const page = L.cpaPage({ cpa, known: { href: (c) => `/${c.toLowerCase()}/` }, titleOf: () => 'T', builtAt: new Date('2026-12-08T12:00:00Z'), version: 't' });
  assert.match(page, /id="carleton-h">Another reading: Carleton’s Master of Accounting/);
  assert.match(page, /<a class="cc" href="\/afm382\/">AFM 382<\/a> &amp; <a class="cc" href="\/afm482\/">AFM 482<\/a>/);
  assert.match(page, /SAF doesn’t let AFM core or specialization courses be taken on exchange/);
});

test('pathways: CPA Ontario’s fifteen courses against a grid', async () => {
  const W = await import('../site/pathways/away.js');
  const cpa = JSON.parse(readFileSync(new URL('../data/elsewhere/cpa.json', import.meta.url), 'utf8'));
  assert.equal(W.cpaStatus(null, {}), null);
  const none = W.cpaStatus(cpa, {});
  assert.deepEqual([none.got, none.business.have.length, none.done], [0, 0, false]);
  // Second year of AFM: both intermediate courses, corporate finance, and tax planned at Athabasca in the grid.
  const st = W.cpaStatus(cpa, { planned: ['AFM101', 'AFM102', 'AFM291', 'AFM391', 'AFM273', 'AFM274', 'ECON101', 'CS4XX', 'COMM101'], tags: ['athabasca-university:TAXX401', 'university-of-leeds:ACCT460'], ticked: new Set(['cpa:ACCT356']) });
  const by = Object.fromEntries(st.seven.map((c) => [c.k, c]));
  assert.deepEqual([by.ifr1.done, by.ifr1.here], [true, ['AFM291']]);
  assert.deepEqual([by.fin.done, by.fin.here], [true, ['AFM273', 'AFM274']]);
  assert.deepEqual([by.tax.done, by.tax.away, by.tax.au[0].how], [true, true, 'grid'], 'Athabasca’s course, in the grid');
  assert.deepEqual([by.aud.done, by.aud.au[0].on], [false, false], 'the same code at another school isn’t Athabasca’s');
  assert.deepEqual([by.ima.done, by.ima.au.map((x) => x.how)], [false, ['tick', '']], 'both of its two courses, or neither');
  assert.equal(st.got, 4);
  assert.deepEqual(st.business.have, ['AFM101', 'AFM102', 'AFM274', 'COMM101'], 'business subjects, past the ones the seven use; no placeholders, no ECON');
  assert.equal(st.done, false);
  const all = W.cpaStatus(cpa, { planned: ['AFM291', 'AFM391', 'AFM491', 'AFM275', 'AFM451', 'AFM362', 'AFM382', 'AFM101', 'AFM102', 'AFM111', 'AFM112', 'AFM113', 'AFM121', 'AFM132', 'AFM341'] });
  assert.deepEqual([all.got, all.business.have.length, all.done], [7, 8, true]);
  const ticks = W.cpaStatus(cpa, { ticked: new Set(['cpa:ACCT356', 'cpa:ACCT454', 'cpa:ACCT351']) });
  assert.deepEqual(ticks.seven.filter((c) => c.done).map((c) => c.k), ['ifr1', 'ima']);
});

test('router: courses at other universities, and the CPA', () => {
  assert.equal(to('/exchange/cs488'), '/cs488/#abroad-h', 'a course under /exchange/ is its page’s list');
  assert.equal(to('/exchange/CS/488/'), '/cs488/#abroad-h');
  assert.equal(to('/exchange/a-university-that-isnt-there/'), '/exchange/');
  for (const p of ['/abroad', '/elsewhere/', '/transfer', '/lop', '/exchanges']) assert.equal(to(p), '/exchange/', p);
  assert.equal(to('/cpa/athabasca'), '/cpa/');
  for (const p of ['/failed', '/retake/', '/supplemental', '/supp', '/fail']) assert.equal(to(p), '/exchange/#fail-h', p);
});

// ---- Rules the calendar gives in a sentence (Dec 2026): ranges in a list, one subject, breadth and depth ----

test('Kuali: a range after a colon is not a list of two courses', () => {
  const html =
    '<div><ul><li><span>Complete 1 of the following</span><ul><li data-test="ruleView-A"><div data-test="ruleView-A-result"><div>Complete 1 course from the following: CS440-CS498, any CS course at the 600- or 700-level (see Additional Constraints)</div></div></li><li data-test="ruleView-B"><div data-test="ruleView-B-result">Complete <span>1</span> of the following: <div><ul style="margin-top:5px;margin-bottom:5px"><li><span><a href="#/courses/view/x" target="_blank">CO487</a> - Applied Cryptography <span style="margin-left:5px">(0.50)</span></span></li></ul></div></div></li></ul></li></ul></div>';
  const tree = kualiToTree(html);
  // CS 440 and CS 498 are the ends of a range, not two courses to choose between: the sentence stays in words
  // (which Pathways reads as a range), and the rule beside it keeps its course.
  assert.deepEqual(tree[0].items.map((n) => n.type), ['text', 'rule']);
  assert.equal(tree[0].items[0].text, 'Complete 1 course from the following: CS440-CS498, any CS course at the 600- or 700-level (see Additional Constraints)');
  assert.deepEqual(tree[0].items[1].courses.map((c) => c.code), ['CO487']);
  // Inactive courses listed in words are still read.
  assert.deepEqual([...treeCodes(kualiToTree(fx['BUS247W.prerequisites']))], ['AFM101', 'BUS127W']);
});

test('pathways: rules in words keep their ranges, single subject, levels and totals', () => {
  const h = (t) => {
    const { t: _, ...rest } = PW.hints(t);
    return rest;
  };
  // BCS List 1: every course from CS 440 to CS 498, and CS at the 600 and 700 levels.
  assert.deepEqual(h('Complete 1 course from the following: CS440-CS498, any CS course at the 600- or 700-level (see Additional Constraints)'), { nc: 1, rg: [['CS', 440, 498], ['CS', 600, 699], ['CS', 700, 799]] });
  assert.deepEqual(h('Choose any course from the following: CS440-CS498, any CS course at the 600- or 700-level (see Additional Constraints)'), { rg: [['CS', 440, 498], ['CS', 600, 699], ['CS', 700, 799]], ls: 1 });
  // Courses named beside ranges count too; an exclusion isn't one of them.
  assert.deepEqual(h('Complete 2 additional courses from: CO487, CS251 or CS251E, CS340-CS398, CS440-CS498.'), { nc: 2, rg: [['CS', 340, 398], ['CS', 440, 498]], cs: ['CO487', 'CS251', 'CS251E'] });
  assert.deepEqual(h('Complete 2 additional CS courses chosen from CS440-CS489, CS499T'), { nc: 2, rg: [['CS', 440, 489]], cs: ['CS499T'] });
  assert.deepEqual(h('Complete 3 additional CS courses chosen from CS340-CS398, CS440-CS489 (excluding CS 399)'), { nc: 3, no: ['CS399'], rg: [['CS', 340, 398], ['CS', 440, 489]] });
  assert.deepEqual(h('Complete 3 additional CS courses chosen from CS340-CS398, CS440-CS489'), { nc: 3, rg: [['CS', 340, 398], ['CS', 440, 489]] });
  // Applied Mathematics' subject concentration: the whole list (it used to stop at the first slash), one subject
  // only, a slashed pair counting as one.
  const conc = h('Subject concentration: Complete 4 additional courses, all from any one (and only one) of the following subject codes: AE, BIOL, BME/SYDE, CHE, CHEM, CIVE, EARTH, ECE, ECON, ENVE, GEOE, GEOG, ME/MTE, MNS, MSE, NE, PHYS');
  assert.deepEqual(conc.subj, ['AE', 'BIOL', 'BME', 'SYDE', 'CHE', 'CHEM', 'CIVE', 'EARTH', 'ECE', 'ECON', 'ENVE', 'GEOE', 'GEOG', 'ME', 'MTE', 'MNS', 'MSE', 'NE', 'PHYS']);
  assert.deepEqual([conc.nc, conc.one, conc.sg], [4, 1, [['BME', 'SYDE'], ['ME', 'MTE']]]);
  assert.deepEqual(h('Complete 3 non-math courses, at least one of which is at the 200-, 300-, or 400-level, all from the same subject code, from the following choices: AE, BIOL, BME'), { nc: 3, subj: ['AE', 'BIOL', 'BME'], one: 1, al: { nc: 1, min: 2 } });
  assert.deepEqual(h('Complete 1.0 unit of courses in the same subject from any of the following language and culture subject codes: ARABIC, ASL, CHINA'), { u: 1, subj: ['ARABIC', 'ASL', 'CHINA'], one: 1 });
  // "Some of them at a level" is asked of those, not of all (al); a level for all of them stays (min).
  assert.deepEqual(h('Complete 3.0 units of ANTH courses at the 300-level or above, 0.5 unit of which must be at the 400-level'), { u: 3, subj: ['ANTH'], al: { u: 0.5, min: 4 }, min: 3 });
  assert.deepEqual(h('Complete 3.0 units of CHEM lecture courses, with a minimum of 1.0 unit at the 300-level or above.'), { u: 3, subj: ['CHEM'], al: { u: 1, min: 3 } });
  assert.deepEqual(h('Complete 5 additional AMATH courses, at least 3 courses must be at the 300- or 400-level'), { nc: 5, subj: ['AMATH'], al: { nc: 3, min: 3 } });
  assert.deepEqual(h('Complete nine additional courses from COMMST or DAC, three of which must be at the 400-level'), { nc: 9, subj: ['COMMST', 'DAC'], al: { nc: 3, min: 4 } });
  assert.deepEqual(h('Complete 2.5 units from the list of approved courses, where at least two courses must be at the 200-, 300-, or 400-level'), { u: 2.5, al: { nc: 2, min: 2 }, pl: 1 });
  assert.deepEqual(h('Complete 2 AMATH courses at the 300- or 400-level'), { nc: 2, subj: ['AMATH'], min: 3 });
  // Subject lists after a clause, non-math courses, faculties by name, a cap on one subject, a total over earlier courses.
  assert.deepEqual(h('Complete 2.0 units from the following subject codes, with at least 1.5 units at the 300-level or higher: BIOL, CHEM, EARTH, PHYS, SCI'), { u: 2, subj: ['BIOL', 'CHEM', 'EARTH', 'PHYS', 'SCI'], al: { u: 1.5, min: 3 } });
  assert.deepEqual(h('Complete 5.25 units of Science courses from the following subjects: BIOL, CHEM, EARTH, MNS, PHYS, SCI (see Additional Constraints)'), { u: 5.25, subj: ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'] });
  assert.deepEqual(h('Complete 1.0 unit of additional non-math courses'), { u: 1, nm: 1 });
  assert.deepEqual(h('Complete 1.0 unit of courses, in any combination, chosen from the following Faculties: Environment, Health, Science.'), { u: 1, fa: 1, fac: ['env', 'hea', 'sci'] });
  assert.deepEqual(h('Complete 1.0 unit of courses, in any combination, chosen from the Faculty of Arts, or from the following subject codes: BET, BUS, COMM, STV.'), { u: 1, subj: ['BET', 'BUS', 'COMM', 'STV'], fa: 1, fac: ['art'] });
  assert.equal(h('Complete four electives to be chosen, with no more than two in the same subject, from:').ms, 1);
  assert.deepEqual(h('Complete 10 math courses at the 300- or 400-level from the following subject codes (including any taken to satisfy the above requirements): ACTSC, AMATH, CO'), { nc: 10, subj: ['ACTSC', 'AMATH', 'CO'], min: 3, ov: 1 });
  // Depth, in either wording; and the list-or-subject sentence of Applied Mathematics' specializations.
  assert.deepEqual(h('Complete 1.5 units with the same subject, including a minimum of 0.5 unit at 300-level or above;'), { u: 1.5, dp: 'level', du: 0.5, min: 3, ov: 1 });
  assert.deepEqual(h('or complete 1.5 units with the same subject forming a prerequisite chain of length three.'), { u: 1.5, dp: 'chain', ov: 1 });
  const said = PW.proseRules('<p>Complete a total of 4.0 units, from the list of courses below or any PHYS course. At least 2.0 units must be at the 300- or 400-level.</p>');
  assert.deepEqual(said, [{ t: 'Complete a total of 4.0 units, from the list of courses below or any PHYS course. At least 2.0 units must be at the 300- or 400-level.', u: 4, subj: ['PHYS'], al: { u: 2, min: 3 }, pl: 1 }]);
  assert.deepEqual(PW.proseRules('<p>Complete a total of 4.0 units.</p>'), []);
  assert.deepEqual(PW.mathUnits('<ul><li>Complete a minimum of 13.0 units of math courses.</li><li>Complete a minimum of 5.0 units of non-math courses.</li></ul>'), { mu: 13, nmu: 5 });
  assert.deepEqual(PW.mathUnits('<p>Complete a total of 20.0 units.</p>'), {});
  assert.deepEqual(PW.proseItems('<ul><li>Students may only complete one course from any cross-listed set.</li><li>For the subject concentration requirement, a set of four courses from another academic unit may be eligible:<ul><li>subject to approval by the advisor.</li></ul></li></ul><p>See <a href="#">Course Subjects</a>.</p>'), [
    'Students may only complete one course from any cross-listed set.',
    'For the subject concentration requirement, a set of four courses from another academic unit may be eligible:',
    'subject to approval by the advisor.',
    'See Course Subjects .',
  ]);
  // A course a rule names beside its ranges is one it fits, on course pages too.
  assert.deepEqual(PW.fittingCodes({ rg: [['CS', 440, 489]], cs: ['CS499T'] }, ['CS341', 'CS452', 'CS499R', 'CS499T']), ['CS452', 'CS499T']);
});

test('pathways: Computer Science breadth and depth, from the table under Graduation Requirements', () => {
  const table =
    '<h4>Breadth and Depth Requirement</h4><h5>Breadth Requirement</h5><table><tbody><tr><th>Requirement</th><th>Units Required</th><th>Subject Codes</th></tr><tr><td>Humanities</td><td>1.0 unit</td><td>CLAS, ENGL, PHIL</td></tr><tr><td>Pure Sciences</td><td>0.5 unit</td><td>BIOL, PHYS</td></tr><tr><td>Social Sciences</td><td>1.0 unit</td><td>ECON, PSYCH</td></tr></tbody></table>';
  const notes = '<h5>Additional Constraints</h5><ol><li>No course can satisfy more than one of the breadth requirements.</li><li>Undergraduate Communication Requirement\'s List 1 courses do not satisfy the Humanities breadth requirement.</li></ol>';
  const bcs = PW.breadthDepth(`${table}<h5>Depth Requirement</h5><ul><li>Complete 1 of the following: <div><ul><li>1.5 units with the same subject, including at least 0.5 unit at 300-level or higher</li><li>1.5 units with the same subject forming a prerequisite chain of length three</li></ul></div></li></ul>${notes}`, ['COMMST100', 'ENGL109', 'EMLS101R']);
  assert.deepEqual(bcs.slice(0, 3), [
    { t: 'Humanities: 1.0 unit from CLAS, ENGL, PHIL', u: 1, subj: ['CLAS', 'ENGL', 'PHIL'], no: ['ENGL109'] },
    { t: 'Pure Sciences: 0.5 unit from BIOL, PHYS', u: 0.5, subj: ['BIOL', 'PHYS'] },
    { t: 'Social Sciences: 1.0 unit from ECON, PSYCH', u: 1, subj: ['ECON', 'PSYCH'] },
  ]);
  assert.deepEqual(bcs[3], { g: 'n', n: 1, i: [{ t: '1.5 units with the same subject, including at least 0.5 unit at 300-level or higher', u: 1.5, dp: 'level', du: 0.5, min: 3, ov: 1 }, { t: '1.5 units with the same subject forming a prerequisite chain of length three', u: 1.5, dp: 'chain', ov: 1 }] });
  assert.deepEqual(bcs.slice(4).map((n) => n.info), [1, 1], 'the calendar\'s own conditions, as notes');
  // The BMath plan says depth in one sentence, before the table.
  const bmath = PW.breadthDepth(`<h4>Breadth and Depth Requirement</h4><h5>Depth Requirement</h5><p>Complete 1.5 units with the same subject, including a minimum of 0.5 unit at 300-level or above; or complete 1.5 units with the same subject forming a prerequisite chain of length three.</p>${table.replace('<h4>Breadth and Depth Requirement</h4>', '')}`);
  assert.deepEqual(bmath.at(-1).i.map((n) => n.dp), ['level', 'chain']);
  assert.equal(bmath[0].no, undefined, 'no List 1 note, no exclusion');
  assert.equal(PW.breadthDepth('<p>Complete a total of 20.0 units.</p>'), null);

  // In the grid. Catalog rows: [title, units, prereq tree, …, cross-listed at 6].
  const row = (pre = 0, cross = []) => ['', 0.5, pre, 0, 0, [1, 1, 1], cross, 0];
  const need = (c) => [{ g: 'n', n: 1, i: [{ r: 'n', n: 1, c: [c, 'COMM103'] }] }];
  const C = { ENGL109: row(), PHIL145: row(), CLAS104: row(), PSYCH101: row(), ECON101: row(), ECON201: row(need('ECON101')), ECON301: row(need('ECON201')), ECON371: row(), PHYS121: row(), CS135: row(), PHYS467: row(0, ['CS467']), CS467: row(0, ['PHYS467']) };
  const plan = { s: 'bcs', n: 'BCS', t: 'Major', req: [{ h: 'Required Courses', r: [{ g: 'all', i: [{ t: 'Complete a total of 5.0 units of non-math courses satisfying the Breadth and Depth Requirement', u: 5, nm: 1, ov: 1 }, ...bcs] }], l: [] }] };
  const P = (...codes) => new Map(codes.map((c) => [c, {}]));
  const rows = (ev, re) => ev.rows.find((r) => re.test(r.text ?? ''));
  const ev = PE.evaluate(plan, P('ENGL109', 'PHIL145', 'CLAS104', 'PSYCH101', 'ECON101', 'ECON201', 'ECON301', 'PHYS121', 'CS135', 'PHYS467'), { courses: C });
  assert.deepEqual(rows(ev, /^Humanities/).got, ['CLAS104', 'PHIL145'], 'ENGL 109 is on the Communication Requirement\'s List 1');
  assert.deepEqual(rows(ev, /^Pure Sciences/).got, ['PHYS121'], 'PHYS 467 is cross-listed with CS 467: a math course');
  assert.equal(rows(ev, /^Social Sciences/).sum, 1);
  assert.deepEqual([rows(ev, /300-level or higher/).sum, rows(ev, /300-level or higher/).got], [1.5, ['ECON301', 'ECON201', 'ECON101']]);
  assert.deepEqual(rows(ev, /5\.0 units of non-math/).got, ['ENGL109', 'PHIL145', 'CLAS104', 'PSYCH101', 'ECON101', 'ECON201', 'ECON301', 'PHYS121'], 'CS and cross-listed-with-CS courses are math courses');
  assert.deepEqual([ev.need, ev.have, ev.unknown], [5, 5, true], 'five breadth courses, all planned; the 5.0-unit total is still short');
  // Depth by level needs 0.5 unit at the 300 level; by chain, each course a prerequisite of the next.
  const flat = PE.evaluate(plan, P('ECON101', 'ECON201', 'ECON371'), { courses: { ...C, ECON201: row() } });
  assert.equal(rows(flat, /300-level or higher/).sum, 1.5);
  const low = PE.evaluate({ ...plan, req: [{ h: 'Depth', r: [bcs[3].i[0]], l: [] }] }, P('PSYCH101', 'ECON101', 'ECON201'), { courses: C });
  assert.equal(low.rows[1].sum, 1, 'two ECON courses: 1.0 of the 1.5 units');
  const lowThree = PE.evaluate({ ...plan, req: [{ h: 'Depth', r: [bcs[3].i[0]], l: [] }] }, P('ECON101', 'ECON201', 'ECON202'), { courses: { ...C, ECON202: row() } });
  assert.deepEqual([lowThree.rows[1].sum, lowThree.unknown], [1, true], 'three, none at the 300 level: still short by the 0.5 unit it must have there');
  const chain = PE.evaluate({ ...plan, req: [{ h: 'Depth', r: [bcs[3].i[1]], l: [] }] }, P('ECON101', 'ECON201', 'ECON301', 'ECON371'), { courses: C });
  assert.deepEqual([chain.rows[1].sum, chain.rows[1].got, chain.unknown], [1.5, ['ECON101', 'ECON201', 'ECON301'], false]);
  const noChain = PE.evaluate({ ...plan, req: [{ h: 'Depth', r: [bcs[3].i[1]], l: [] }] }, P('ECON101', 'ECON201', 'ECON371'), { courses: C });
  assert.deepEqual([noChain.rows[1].sum, noChain.unknown], [1, true], 'ECON 371 doesn\'t follow ECON 201');
});

test('pathways engine: one subject only, ranges with named courses, some at a level, a list or a subject', () => {
  const P = (...codes) => new Map(codes.map((c) => [c, {}]));
  const one = (r, planned, opts = {}) => PE.evaluate({ s: 'p', n: 'P', t: 'Major', req: [{ h: 'Rules', r, l: [] }] }, planned, opts);
  const first = (ev) => ev.rows.find((x) => x.kind === 'count' || x.kind === 'units');
  // Applied Mathematics' subject concentration: PHYS counts; two subjects don't add up; BME/SYDE are one.
  const conc = { t: 'Subject concentration', nc: 4, subj: ['BIOL', 'BME', 'SYDE', 'CHEM', 'PHYS'], one: 1, sg: [['BME', 'SYDE']] };
  assert.deepEqual(first(one([conc], P('PHYS121', 'PHYS122', 'PHYS234', 'PHYS256'))).got, ['PHYS121', 'PHYS122', 'PHYS234', 'PHYS256']);
  assert.deepEqual(first(one([conc], P('PHYS121', 'PHYS122', 'CHEM120', 'CHEM123', 'CHEM266'))).got, ['CHEM120', 'CHEM123', 'CHEM266'], 'the subject with the most, and only it');
  assert.equal(first(one([conc], P('BME101', 'BME122', 'SYDE192', 'SYDE252'))).got.length, 4);
  // BCS List 1, and a list given as ranges that another rule draws on.
  const list1 = { t: 'Complete 1 course from the following: CS440-CS498, any CS course at the 600- or 700-level', nc: 1, rg: [['CS', 440, 498], ['CS', 600, 699], ['CS', 700, 799]] };
  for (const c of ['CS486', 'CS698', 'CS798']) assert.deepEqual(first(one([list1], P(c))).got, [c]);
  assert.deepEqual(first(one([list1], P('CS341', 'CS499T'))).got, []);
  const drawn = PE.evaluate({ s: 'p', n: 'P', t: 'Major', req: [{ h: 'Required Courses', r: [{ t: 'Complete 1 additional course from the options in List 1', nc: 1, pl: 1 }], l: [{ h: 'List 1', r: [{ t: 'Choose any course from the following: CS440-CS498', rg: [['CS', 440, 498]], ls: 1 }], l: [] }] }] }, P('CS341', 'CS486'));
  assert.deepEqual([first(drawn).got, drawn.need, drawn.have], [['CS486'], 1, 1]);
  assert.equal(drawn.rows.find((x) => /Choose any course/.test(x.text ?? '')).kind, 'info', 'the list itself asks for nothing');
  // Courses named beside ranges.
  const mixed = { t: 'Complete 2 additional CS courses chosen from CS440-CS489, CS499T', nc: 2, rg: [['CS', 440, 489]], cs: ['CS499T'] };
  assert.deepEqual(first(one([mixed], P('CS499T', 'CS451', 'CS499R'))).got, ['CS451', 'CS499T']);
  // Some of them at a level: those first; short of them, room is left.
  const some = { t: '4.0 units from the list below or any PHYS course, at least 2.0 at the 300- or 400-level', u: 4, pl: 1, subj: ['PHYS'], al: { u: 2, min: 3 } };
  const list = { r: 'any', c: ['AMATH271', 'AMATH373'] };
  assert.equal(first(one([some, list], P('AMATH271', 'PHYS234', 'PHYS256', 'PHYS358', 'AMATH373', 'PHYS334', 'PHYS359', 'PHYS363'))).sum, 4, 'the list and any PHYS course');
  assert.equal(first(one([some, list], P('AMATH271', 'PHYS121', 'PHYS122', 'PHYS234', 'PHYS236', 'PHYS242', 'PHYS256', 'PHYS263'))).sum, 2, 'none at the 300 level: short by those 2.0 units');
  const count = { t: 'Complete 3 non-math courses, at least one of which is at the 200-level, all from the same subject code', nc: 3, subj: ['PHYS', 'CHEM'], one: 1, al: { nc: 1, min: 2 } };
  assert.deepEqual(first(one([count], P('PHYS121', 'PHYS122', 'PHYS234'))).got, ['PHYS234', 'PHYS121', 'PHYS122']);
  assert.deepEqual(first(one([count], P('PHYS111', 'PHYS121', 'PHYS122'))).got, ['PHYS111', 'PHYS121']);
  assert.deepEqual(first(one([count], P('PHYS111', 'PHYS121', 'PHYS122', 'CHEM120', 'CHEM123', 'CHEM266'))).got, ['CHEM266', 'CHEM120', 'CHEM123'], 'the subject that can finish it');
  // A cap on one subject, for a count of courses; a total over courses the rules above already count.
  const capped = { t: 'four electives, with no more than two in the same subject, from:', nc: 4, pl: 1, ms: 1 };
  assert.deepEqual(first(one([capped, { r: 'list', c: ['PSCI252', 'PSCI282', 'PSCI283', 'HIST268', 'ECON231'] }], P('PSCI252', 'PSCI282', 'PSCI283', 'HIST268'))).got, ['PSCI252', 'PSCI282', 'HIST268']);
  const total = one([{ r: 'all', c: ['STAT330', 'CO342'] }, { t: 'Complete 3 math courses at the 300-level (including any taken to satisfy the above requirements)', nc: 3, subj: ['STAT', 'CO', 'PMATH'], min: 3, ov: 1 }], P('STAT330', 'CO342', 'PMATH347'));
  assert.deepEqual([total.need, total.have, total.unknown, total.rows.at(-1).got.length], [2, 2, false, 3]);
  // Faculties, where the build knows each subject's; non-math courses; a Mathematics plan's two minimums.
  const fac = { t: 'Complete 1.0 unit from the following Faculties: Environment, Health, Science.', u: 1, fa: 1, fac: ['env', 'hea', 'sci'] };
  assert.equal(first(one([fac], P('BIOL130', 'KIN100', 'PHIL145'), { faculty: { BIOL: 'sci', KIN: 'hea', PHIL: 'art' } })).sum, 1);
  assert.equal(one([fac], P('BIOL130', 'KIN100')).rows.at(-1).kind, 'text', 'with no map of subjects to faculties it stays a line to tick');
  assert.deepEqual(first(one([{ t: 'Complete 1.0 unit of additional non-math courses', u: 1, nm: 1 }], P('CS135', 'MATH137', 'ECON101', 'MTHEL131', 'COMM101'))).got, ['ECON101', 'MTHEL131'], 'COMM and MTHEL are non-math');
  const mins = PE.evaluate({ s: 'p', n: 'P', t: 'Major', mu: 1.5, nmu: 1, req: [{ h: 'Required', r: [{ r: 'all', c: ['MATH137'] }], l: [] }] }, P('MATH137', 'MATH138', 'ECON101'));
  assert.deepEqual(mins.rows.filter((x) => /^A minimum of/.test(x.text)).map((x) => [x.text, x.sum]), [['A minimum of 1.5 units of math courses', 1], ['A minimum of 1.0 units of non-math courses', 0.5]]);
  assert.equal(mins.unknown, true);
  assert.deepEqual([...PE.MATH_SUBJECTS].sort(), ['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT']);
  // What could still fill a one-subject rule: any of its subjects at first, then more of the one that counts.
  const row = (subj) => ['', 0.5, 0, 0, 0, [1, 1, 1], [], 0];
  const cat = Object.fromEntries(['PHYS121', 'PHYS122', 'PHYS234', 'CHEM120', 'BME101', 'SYDE192'].map((c) => [c, row()]));
  const concPlan = { s: 'p', n: 'P', t: 'Major', req: [{ h: 'Rules', r: [{ ...conc, nc: 2 }], l: [] }] };
  const open = (planned) => PE.pools(concPlan, planned, { courses: cat }).flatMap((x) => x.codes);
  assert.deepEqual(open(P()), ['PHYS121', 'CHEM120', 'PHYS122', 'BME101', 'SYDE192', 'PHYS234'].sort((a, b) => a.slice(-3) - b.slice(-3) || a.localeCompare(b)));
  assert.deepEqual(open(P('PHYS121')), ['PHYS122', 'PHYS234']);
  assert.deepEqual(open(P('BME101')), ['SYDE192'], 'its slashed partner counts as the same subject');
  // A later calendar the plans follow is kept with the grid, when it is a year.
  const kept = (cal) => PE.cleanState({ v: 1, start: '1249', rows: [{ k: 's', c: ['MATH137'] }], plans: [], ticked: [], cal }, { slots: 7, types: ['Major', 'Minor'] })?.cal;
  assert.deepEqual([kept(2025), kept('2025'), kept(12), kept(undefined)], [2025, undefined, undefined, undefined]);
});

test('archive programs: lists a rule draws on, "any PHYS course", exclusions and depth', async () => {
  const { lineNodes, listNodes, finishRules } = await import('./lib/archiveprograms.mjs');
  const { parseHtml } = await import('./lib/requisites.mjs');
  const list = (html) => finishRules(listNodes(parseHtml(html)));
  // "Any PHYS course" is a line of the list; the rule over the list takes every PHYS course too.
  assert.deepEqual(lineNodes('Any PHYS course (see Note 3)'), [{ t: 'Any PHYS course (see Note 3)', anySubj: ['PHYS'] }]);
  const spec = list('<ul><li>4.0 units, at least 2.0 units of which are at the 300- or 400-level, from the following list: <ul><li>AMATH 271</li><li>AMATH 473/PHYS 454</li><li>Any PHYS course (see Note 3)</li></ul></li></ul>');
  assert.deepEqual(spec, [{ t: '4.0 units, at least 2.0 units of which are at the 300- or 400-level, from the following list:', u: 4, al: { u: 2, min: 3 }, pl: 1, subj: ['PHYS'] }, { r: 'list', c: ['AMATH271', 'AMATH473', 'PHYS454'] }]);
  const diploma = list('<ul><li>three courses (1.5 units) from the following: <ul><li>any EASIA course(s) (see Note)</li><li>GEOG 215</li><li>PSCI 259, PSCI 358, PSCI 479</li><li>RS 100, RS 204</li></ul></li></ul>');
  assert.deepEqual(diploma, [{ t: 'three courses (1.5 units) from the following', nc: 3, pl: 1, subj: ['EASIA'] }, { r: 'list', c: ['GEOG215', 'PSCI259', 'PSCI358', 'PSCI479', 'RS100', 'RS204'] }]);
  // A course with its lab under "one course from" stays a pair (no "any … course" line, no subjects in the lead).
  const labs = list('<ul><li>one course from List A: <ul><li>BIOL 201</li><li>KIN 100 and KIN 100L</li></ul></li></ul>');
  assert.deepEqual(labs, [{ g: 'n', n: 1, i: [{ r: 'all', c: ['BIOL201'] }, { r: 'all', c: ['KIN100', 'KIN100L'] }], ln: 'A' }]);
  // Paragraphs of courses after "… to be chosen … from:" are what to choose from, where there are more than asked for.
  const lead = { t: 'four courses to be chosen, with at least two from the 200-level or above, from:', nc: 4, al: { nc: 2, min: 2 } };
  assert.deepEqual(finishRules([lead, { r: 'all', c: ['AFM121'] }, { r: 'n', n: 1, c: ['AFM333', 'ARBUS301'] }, { r: 'all', c: ['ECON231', 'ECON332', 'ECON436'] }]), [{ ...lead, pl: 1 }, { r: 'list', c: ['AFM121', 'AFM333', 'ARBUS301', 'ECON231', 'ECON332', 'ECON436'] }]);
  const three = [{ t: 'Three courses from:', nc: 3 }, { r: 'all', c: ['FR151', 'FR152', 'FR192A'] }];
  assert.deepEqual(finishRules(three), three, 'three of three: required, as written');
  // The courses under "excluding the following:" are left out, not required.
  assert.deepEqual(finishRules([{ t: 'Three additional courses with ACTSC, CO subject codes, excluding the following:', nc: 3, subj: ['ACTSC', 'CO'] }, { r: 'all', c: ['ACTSC221', 'CO380'] }]), [{ t: 'Three additional courses with ACTSC, CO subject codes, excluding the following:', nc: 3, subj: ['ACTSC', 'CO'], no: ['ACTSC221', 'CO380'] }]);
  // The two ways of meeting depth, joined by "or" in the calendar, are one of the two.
  const depth = finishRules([lineNodes('1.5 units with the same subject, including at least 0.5 unit at 300-level or higher'), lineNodes('1.5 units with the same subject forming a prerequisite chain of length three')].flat());
  assert.deepEqual([depth.length, depth[0].g, depth[0].n, depth[0].i.map((n) => n.dp)], [1, 'n', 1, ['level', 'chain']]);
  // "CS 600- or 700-level courses", one of the BCS's choices; "in the same subject" lines are read like the rest.
  assert.deepEqual(lineNodes('CS 600- or 700-level courses'), [{ t: 'CS 600- or 700-level courses', rg: [['CS', 600, 699], ['CS', 700, 799]], nc: 1 }]);
  const same = lineNodes('two courses in the same subject from any of the following language and culture subject codes: ARABIC, CHINA')[0];
  assert.deepEqual([same.nc, same.subj, same.one], [2, ['ARABIC', 'CHINA'], 1]);
});

test('light or dark: a choice is applied before the page is drawn, and the stylesheets obey it', async () => {
  const { shell, THEME_BOOT } = await import('./lib/render.mjs');
  const page = shell({ title: 't', path: '/cs135/', body: '', builtAt: new Date('2026-12-01'), version: 'v' });
  assert.ok(page.includes(THEME_BOOT) && page.indexOf(THEME_BOOT) < page.indexOf('rel="stylesheet"'), 'set before any stylesheet loads, so the other colours never flash');
  assert.match(THEME_BOOT, /localStorage\.getItem\('uwloo\.theme'\)/);
  assert.match(page, /<span class="give-set">.*<button type="button" class="theme" data-theme-flip aria-label="Switch between light and dark colours"/s);
  assert.match(page, /<p class="theme-row">Colours <button type="button" data-theme-set="" aria-pressed="true" title="Same as my device">Auto<\/button> <button type="button" data-theme-set="light" aria-pressed="false">Light<\/button> <button type="button" data-theme-set="dark" aria-pressed="false">Dark<\/button><\/p><\/div><\/details>/, 'all three at the end of More');
  // Every dark rule comes twice with the same declarations: for the device's setting unless Light was picked, and
  // for Dark picked here.
  const decls = (block) => [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => `${m[1]}:${m[2].trim()}`);
  for (const file of ['../site/style.css', '../site/pathways/app.css', '../site/timetable/planner.css']) {
    const css = readFileSync(new URL(file, import.meta.url), 'utf8');
    const device = /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{([^}]*)\}/.exec(css);
    const picked = /^:root\[data-theme="dark"\] \{([^}]*)\}/m.exec(css);
    assert.ok(device && picked, file);
    assert.deepEqual(decls(picked[1]), decls(device[1]), file);
    assert.ok(decls(device[1]).length >= 8, file);
    assert.doesNotMatch(css, /@media \(prefers-color-scheme: dark\) \{\s*(?::root \{|\.)/, `${file}: no dark rule that ignores the choice`);
  }
  const style = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  assert.match(style, /:root\[data-theme="light"\] \{ color-scheme: light; \}/);
  assert.match(style, /:root\[data-theme="dark"\] \{\s*color-scheme: dark;/);
  const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.match(app, /const THEME_KEY = 'uwloo\.theme';/);
});

// ---- Showing the work (Dec 2026): how a rule was read, what's left uncounted, the calendar's own words ----

test('pathways: how a rule in words was read, and the courses a plan leaves uncounted', () => {
  assert.equal(PE.readAs({ nc: 1, rg: [['CS', 440, 498], ['CS', 600, 699], ['CS', 700, 799]] }), '1 course from CS 440 to 498 or CS 600 to 799');
  assert.equal(PE.readAs({ nc: 2, rg: [['CS', 440, 489]], cs: ['CS499T'] }), '2 courses from CS 440 to 489 or CS 499T');
  assert.equal(PE.readAs({ nc: 4, subj: ['AE', 'BIOL', 'BME', 'SYDE', 'PHYS'], one: 1, sg: [['BME', 'SYDE']] }), '4 courses all in one subject, from AE, BIOL, BME/SYDE, PHYS');
  assert.equal(PE.readAs({ nc: 4, subj: ['AE', 'BIOL', 'BME', 'SYDE', 'CHE', 'CHEM', 'CIVE', 'EARTH', 'ECE', 'ECON', 'PHYS'], one: 1, sg: [['BME', 'SYDE']] }), '4 courses all in one subject, from 10 subjects (AE, BIOL, BME/SYDE … PHYS)');
  assert.equal(PE.readAs({ u: 4, subj: ['PHYS'], al: { u: 2, min: 3 }, pl: 1 }), '4.0 units from the lists it names, or any PHYS course, at least 2.0 units of it at the 300 level or above');
  assert.equal(PE.readAs({ u: 1.5, subj: ['ECON'], min: 3 }), '1.5 units from ECON at the 300 level or above');
  assert.equal(PE.readAs({ nc: 3, subj: ['ACTSC', 'CO'], no: ['ACTSC221', 'CO380'] }), '3 courses from ACTSC, CO, not ACTSC 221, CO 380');
  assert.equal(PE.readAs({ nc: 4, pl: 1, ms: 1, al: { nc: 2, min: 2 } }), '4 courses from the lists it names, at least 2 of them at the 200 level or above, at most 1.0 unit from one subject');
  assert.equal(PE.readAs({ u: 5, nm: 1, ov: 1 }), '5.0 units of any course that isn’t math (a total: courses other rules count are counted here too)');
  assert.equal(PE.readAs({ u: 1.5, dp: 'level', du: 0.5, min: 3, ov: 1 }), '1.5 units in one subject that isn’t math, 0.5 unit of it at the 300 level or above');
  assert.equal(PE.readAs({ u: 1.5, dp: 'chain', ov: 1 }), '3 courses in one subject that isn’t math, each a prerequisite of the next');
  assert.equal(PE.readAs({ u: 1, fa: 1, fac: ['env', 'hea', 'sci'] }), '1.0 unit from any subject of Environment, Health, Science');
  assert.equal(PE.readAs({ u: 1, subj: ['BET'], fa: 1, fac: ['art'] }, { faculties: false }), '1.0 unit from BET (its faculties aren’t checked here)');
  // What it doesn't count has no reading: a line to tick, a list of courses, a note.
  assert.deepEqual([PE.readAs({ t: 'Complete the co-op requirements' }), PE.readAs({ r: 'all', c: ['CS135'] }), PE.readAs({ t: 'See Additional Constraints', info: 1 })], [null, null, null]);
  // A checked rule's row carries it, for the checklist and the calendar view.
  const ev = PE.evaluate({ s: 'p', n: 'P', t: 'Major', req: [{ h: 'R', r: [{ t: 'Complete 1 CS course at the 300-level', nc: 1, subj: ['CS'], min: 3, max: 3 }], l: [] }] }, new Map([['CS341', {}]]));
  assert.equal(ev.rows.find((r) => r.kind === 'count').ra, '1 course from CS at the 300 level');
  // Units as the calendar writes them.
  assert.deepEqual([13, 0.5, 14.25, 20.25, 4].map(PE.unitsText), ['13.0', '0.5', '14.25', '20.25', '4.0']);
  // Leftovers: in the plan's own subjects (those it names, not a breadth rule's many), and counted by no rule.
  const plan = { s: 'p', n: 'P', t: 'Specialization', req: [{ h: 'Required', r: [{ r: 'n', n: 1, c: ['PHYS234', 'AMATH271'] }, { t: 'Complete 1.0 unit of ECON courses', u: 1, subj: ['ECON'] }, { t: 'Humanities: 1.0 unit from CLAS, ENGL, PHIL, HIST', u: 1, subj: ['CLAS', 'ENGL', 'PHIL', 'HIST'] }], l: [] }] };
  const grid = new Map(['PHYS234', 'PHYS256', 'ECON101', 'ECON102', 'ECON201', 'PHIL145', 'CS135', 'PHYS3XX'].map((c) => [c, {}]));
  assert.deepEqual([...PE.homeSubjects(plan)].sort(), ['AMATH', 'ECON', 'PHYS']);
  assert.deepEqual(PE.leftovers(plan, grid, PE.evaluate(plan, grid).rows), ['PHYS256', 'ECON201'], 'PHIL 145 counts; CS 135 isn’t this plan’s subject; a placeholder isn’t a course');
});

test('pathways: a plan’s rules set against the calendar’s own lines', () => {
  assert.deepEqual(PE.codesInLine('PD22 - Professionalism (0.50); PD 1, COOP 1, CS 115 and PSYCH 212R/PSYCH 212; level 3A; Fall 2024'), ['PD22', 'PD1', 'COOP1', 'CS115', 'PSYCH212R', 'PSYCH212']);
  const lines = [
    [0, 'Complete all of the following'],
    [1, 'Complete 1 of the following:'],
    [2, 'CS115 - Introduction to Computer Science 1 (0.50)'],
    [2, 'CS135 - Designing Functional Programs (0.50)'],
    [1, 'Complete all the following:'],
    [2, 'MATH135 - Algebra for Honours Mathematics (0.50)'],
    [2, 'MATH137 - Calculus 1 for Honours Mathematics (0.50)'],
    [1, 'Complete 2 additional CS courses chosen from CS440-CS489, CS499T'],
    [1, 'Complete the co-op requirements'],
    [0, 'Notes', 1],
    [0, 'See Additional Constraints.'],
  ];
  const prog = { s: 'p', n: 'P', t: 'Major', req: [{ h: 'Required Courses', r: [{ g: 'all', i: [{ r: 'n', n: 1, c: ['CS115', 'CS135'] }, { r: 'all', c: ['MATH135', 'MATH137'] }, { t: 'Complete 2 additional CS courses chosen from CS440-CS489, CS499T', nc: 2, rg: [['CS', 440, 489]], cs: ['CS499T'] }, { t: 'Complete the co-op requirements' }, { t: 'A rule the calendar words another way', nc: 1, subj: ['STAT'] }] }], l: [] }] };
  const rows = PE.evaluate(prog, new Map(['CS135', 'MATH137', 'CS451'].map((c) => [c, {}]))).rows;
  const al = PE.alignCalendar(lines, rows);
  const kindsAt = (i) => (al.at.get(i) ?? []).map((r) => rows[r].kind);
  // A list of courses sits at its lead; a rule in words at its sentence; a line to tick at its own.
  assert.deepEqual([kindsAt(1), kindsAt(4), kindsAt(7), kindsAt(8)], [['n'], ['all'], ['count'], ['text']]);
  // On each course's line: counted for that rule, or not.
  assert.deepEqual([2, 3, 5, 6].map((i) => [...al.got.get(i)]), [[], ['CS135'], [], ['MATH137']]);
  assert.deepEqual(al.unplaced.map((r) => rows[r].text), ['A rule the calendar words another way'], 'what can’t be found is said, not hidden');
  // A plan read with today's codes finds its course under the code its calendar wrote.
  const old = PE.alignCalendar([[0, 'One of'], [1, 'MSCI 211 Organizational Behaviour'], [1, 'PSYCH 238 Organizational Psychology']], [{ kind: 'n', want: 1, codes: ['MSE211', 'PSYCH238'], got: ['MSE211'] }], { forms: (c) => (c === 'MSE211' ? ['MSE211', 'MSCI211'] : [c]) });
  assert.deepEqual([[...old.at.get(0)], [...old.got.get(1)], old.unplaced], [[0], ['MSCI211'], []]);
  // An older calendar's line can hold two rules.
  const two = PE.alignCalendar([[0, 'PHYS 111 or PHYS 121; PHYS 112 or PHYS 122']], [{ kind: 'n', want: 1, codes: ['PHYS111', 'PHYS121'], got: ['PHYS121'] }, { kind: 'n', want: 1, codes: ['PHYS112', 'PHYS122'], got: [] }]);
  assert.deepEqual([two.at.get(0), [...two.got.get(0)], two.unplaced], [[0, 1], ['PHYS121'], []]);
  // A rule built from a table's row is found by nearly all of its words; each row once.
  const table = PE.alignCalendar([[0, 'Humanities | 1.0 unit | CLAS, ENGL, PHIL'], [0, 'Pure Sciences | 0.5 unit | BIOL, PHYS']], [{ kind: 'units', text: 'Humanities: 1.0 unit from CLAS, ENGL, PHIL' }, { kind: 'units', text: 'Pure Sciences: 0.5 unit from BIOL, PHYS' }]);
  assert.deepEqual([table.at.get(0), table.at.get(1), table.unplaced], [[0], [1], []]);
  // A total the grid adds ("Electives and other courses") isn't a line of the calendar.
  assert.deepEqual(PE.alignCalendar([[0, 'x']], [{ kind: 'count', text: 'Electives and other courses, for 20.0 units in all', free: true }]).unplaced, []);
});

test('calendar view: a plan in the calendar’s own words, and the audit of what the parse left out', async () => {
  const CV = await import('./lib/calendarview.mjs');
  // A rule tree as the calendar prints it.
  assert.deepEqual(CV.treeLines(kualiToTree(fx['BUS247W.prerequisites'])), [
    [0, 'Complete 1 of the following'],
    [1, 'Must have completed the following:'],
    [2, 'AFM101 - Introduction to Financial Accounting (0.50)'],
    [1, 'Must have completed the following:'],
    [2, 'BUS127W'],
  ]);
  // Prose and tables, a line each, nothing reworded; a table that only lays the page out is read through.
  assert.deepEqual(CV.htmlLines('<h4>Depth</h4><p>Complete <b>1</b> of:</p><ul><li>First <a href="#">CS 115</a><ul><li>nested</li></ul></li><li>Second<br>line</li></ul><table><tr><th>Requirement</th><th>Units</th></tr><tr><td>Humanities</td><td>1.0 unit</td></tr></table>'), [
    [0, 'Depth', 1],
    [0, 'Complete 1 of:'],
    [1, 'First CS 115'],
    [2, 'nested'],
    [1, 'Second'],
    [1, 'line'],
    [0, 'Requirement | Units'],
    [0, 'Humanities | 1.0 unit'],
  ]);
  assert.deepEqual(CV.htmlLines('<table><tr><td><p>One</p><ul><li>Two</li></ul></td></tr></table><script>x()</script>'), [[0, 'One'], [1, 'Two']]);
  assert.deepEqual(CV.htmlLines(''), []);
  // A Kuali plan: graduation requirements, its rule sections with their lists, then its additional constraints.
  const parts = CV.kualiParts({
    text: { graduationRequirements: '<ul><li>Complete a total of 4.0 units.</li></ul>', additionalConstraints: '<p>One course from any cross-listed set.</p>', specialNotice: '<p>not a requirement</p>' },
    sections: [{ heading: 'Required Courses', tree: [{ type: 'rule', lead: 'Complete all the following:', courses: [{ code: 'CS135', title: 'Designing Functional Programs', units: '0.50' }] }], lists: [{ heading: 'List 1', tree: [{ type: 'text', text: 'Choose any course from the following: CS440-CS498' }], lists: [] }] }],
  });
  assert.deepEqual(parts, [
    { h: 'Graduation requirements', l: [[1, 'Complete a total of 4.0 units.']] },
    { h: 'Required Courses', l: [[0, 'Complete all the following:'], [1, 'CS135 - Designing Functional Programs (0.50)'], [0, 'List 1', 1], [0, 'Choose any course from the following: CS440-CS498']] },
    { h: 'Additional constraints', l: [[0, 'One course from any cross-listed set.']] },
  ]);
  assert.deepEqual(CV.archiveParts('<html><body><div>menu</div><h1>Physics Specialization</h1><p>4.0 units from the following list:</p><ul><li>AMATH 271</li><li>Any PHYS course</li></ul><p>Office of the Registrar <br> University of Waterloo</p></body></html>'), [{ h: '', l: [[0, 'Physics Specialization', 1], [0, '4.0 units from the following list:'], [1, 'AMATH 271'], [1, 'Any PHYS course']] }]);
  // The audit: a course on a line of its own that no rule accounts for; a sentence with something the parse lost.
  const plan = { s: 'p', req: [{ h: 'Required', r: [{ r: 'n', n: 1, c: ['CS115', 'CS135'] }, { t: 'Complete 1 additional course from: CS440-CS498.', nc: 1, rg: [['CS', 440, 498]] }, { t: 'Complete 2 courses from: CO487, CS340-CS398.', nc: 2, pl: 1 }, { t: 'Complete 3 courses in the same subject', nc: 3 }], l: [] }] };
  const lines = [{ h: 'Required Courses', l: [[0, 'Complete 1 of the following:'], [1, 'CS115 - Intro (0.50)'], [1, 'CS135 - Designing (0.50)'], [1, 'CS145 - Advanced (0.50)'], [1, 'CS486 - AI (0.50)'], [0, 'Students who took CS 999 before 2020 are exempt.']] }];
  assert.deepEqual(CV.auditPlan(plan, lines), [
    { k: 'course', c: 'CS145', t: 'CS145 - Advanced (0.50)' },
    { k: 'words', why: 'a range of courses', t: 'Complete 2 courses from: CO487, CS340-CS398.' },
    { k: 'words', why: '“the same subject”', t: 'Complete 3 courses in the same subject' },
  ]);
  assert.deepEqual(CV.auditPlan(plan, lines, { courseLines: false }).map((f) => f.k), ['words', 'words'], 'an older calendar’s page: its sentences only');
  // Over every plan: what's known is told from what's new.
  const all = CV.auditAll([{ year: 2025, plan, parts: lines, courseLines: true }], PE, {}, ['2025|p|course|CS145']);
  assert.deepEqual(all.years, { 2025: { plans: 1, rules: 4, placed: 1, byHand: 2, courses: 1, words: 2 } });
  assert.deepEqual([all.fresh.map((f) => f.k), all.keys.length], [['words', 'words'], 3]);
  // The findings on file are the build's own (AUDIT_WRITE=1 rewrites them).
  const known = JSON.parse(readFileSync(new URL('../data/pathways-audit.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(known) && known.every((k) => /^\d{4}\|[a-z0-9-]+\|(course|words)\|/.test(k)));
});

test('breadth beyond CS: Engineering’s complementary studies lists, and the rules that ask for them', async () => {
  const B = await import('./lib/breadth.mjs');
  // What a rule asks for: how many, from which lists. Engineering's lists are List A to D, capital L.
  assert.deepEqual(B.cseAsk('One course from List A - Impact Courses.'), { n: 1, letters: ['A'] });
  assert.deepEqual(B.cseAsk('Two courses from List A, C, or D.'), { n: 2, letters: ['A', 'C', 'D'] });
  assert.deepEqual(B.cseAsk('Two more courses from List A, C, or D'), { n: 2, letters: ['A', 'C', 'D'] });
  assert.deepEqual(B.cseAsk('Two from List C (Humanities and Social Sciences Courses)'), { n: 2, letters: ['C'] });
  assert.deepEqual(B.cseAsk('One from any of List A (Impact Courses), List C (Humanities and Social Sciences Courses), or List D (Other Permissible Complementary Studies Courses)'), { n: 1, letters: ['A', 'C', 'D'] });
  assert.deepEqual(B.cseAsk('The two CSE courses must be chosen from List C-Humanities and Social Sciences Courses'), { n: 2, letters: ['C'] });
  assert.equal(B.cseAsk('Two courses from list A (anatomy and physiology of the nervous system):'), null, 'a specialization’s own list');
  assert.equal(B.cseAsk('Two from List A'), null, 'no "courses", and nothing says the lists are Engineering’s');
  // The lists, from the older calendars' page: subjects with what they leave out, courses, and List C without List D.
  const lines = [
    [0, 'List A - Impact Courses', 1],
    [0, 'BET 420 | Entrepreneurship'],
    [0, 'STV 202 | Design and Society'],
    [0, 'List C - Humanities and Social Sciences Courses', 1],
    [0, 'Economics: All ECON, except ECON 211, ECON 221 (may be acceptable at the discretion of the department)'],
    [0, 'History: All HIST, except HIST 400-level courses'],
    [0, 'French: All FR'],
    [0, 'List D - Other Permissible Complementary Studies Courses', 1],
    [0, 'FR 151 | Basic French 1'],
  ];
  const L = B.cseListsFromLines(lines, ['ENGL191']);
  assert.deepEqual(L.A, { subj: [], cs: ['BET420', 'STV202'], no: [], nrg: [] });
  assert.deepEqual([L.C.subj, L.C.no, L.C.nrg], [['ECON', 'HIST', 'FR'], ['ECON211', 'ECON221', 'FR151', 'ENGL191'], [['HIST', 400, 499]]]);
  // Over several lists, a course one of them leaves out counts when another takes it.
  assert.ok(B.cseRule('One course from List C.', L).no.includes('FR151'));
  assert.ok(!B.cseRule('One course from List C or D.', L).no?.includes('FR151'));
  assert.deepEqual(Object.keys(B.cseRule('One course from List A, C, or D.', L)).sort(), ['cs', 'cse', 'nc', 'no', 'nrg', 'subj', 't']);
  // The current calendars' lists, from the BASc degree requirements' sections.
  const basc = [{ h: 'Complementary Studies Electives List', r: [], l: [
    { h: 'List A - Impact Courses', r: [{ r: 'any', c: ['BET420', 'STV202'] }], l: [] },
    { h: 'List C - Humanities and Social Sciences Courses', r: [{ t: 'Eligible subject codes for List C: ECON, HIST', info: 1 }, { r: 'any', c: ['AE101'] }], l: [] },
    { h: 'List D - Other Permissible Complementary Studies Courses', r: [{ r: 'any', c: ['FR151'] }], l: [] },
    { h: 'Exclusions', r: [{ r: 'not', c: ['ECON211'] }], l: [] },
  ] }];
  const K = B.cseListsFromSections(basc, ['ENGL191']);
  assert.deepEqual([K.A.cs, K.C.subj, K.C.cs, K.C.no], [['BET420', 'STV202'], ['ECON', 'HIST'], ['AE101'], ['ECON211', 'FR151', 'ENGL191']]);
  // A major's own sentences in the older calendars.
  const lists = { A: { subj: [], cs: ['BET420'], no: [], nrg: [] }, B: { subj: [], cs: ['MSCI261'], no: [], nrg: [] }, C: { subj: ['ECON'], cs: [], no: [], nrg: [] }, D: { subj: ['FR'], cs: [], no: [], nrg: [] } };
  const read = (...ls) => B.cseFromProse(ls.map((t) => [0, t]), lists)?.r.slice(1).map((r) => `${r.nc} ${r.cse}`);
  assert.deepEqual(read('Complementary Studies Electives', 'Beyond the core courses, mechanical engineering students must take four additional complementary studies elective courses. One course must be chosen from List A, one from List C, and each of the remaining two courses from any of Lists A, C, or D.'), ['1 A', '1 C', '2 ACD']);
  assert.deepEqual(read('Four of the five complementary studies electives (CSEs) are to be chosen to include at least one from List A and at least two from List C in the lists.'), ['1 A', '2 C', '1 ACD']);
  assert.deepEqual(read('A minimum of three complementary studies elective courses must be chosen. Only courses noted in Lists A, B, C, and D are approved complementary studies elective courses. Students must take at least one course from List C.'), ['1 C', '2 ABCD']);
  assert.deepEqual(read('Nanotechnology Engineering students are required to take four complementary studies electives (CSEs). Two of the CSEs are NE 109 and MSCI 261, which are taken as core courses. One CSE must be from List C. Students are free to choose the remaining CSE from Lists A, C, or D.'), ['1 C', '1 ACD']);
  assert.deepEqual(read('Students must complete three complementary studies elective (CSE) courses. The three CSE courses are to be chosen according to the following constraints.', 'Two from List C (Humanities and Social Sciences Courses)', 'One from any of List A (Impact Courses), List C (Humanities and Social Sciences Courses), or List D (Other Permissible Complementary Studies Courses)'), ['2 C', '1 ACD']);
  assert.deepEqual(read('Students entering the plan will take MSCI 261 (a List B CSE course) plus four Complementary Studies Elective courses in other non-technical subjects.'), ['4 ACD']);
  assert.equal(read('The Complementary Studies Requirements give students some breadth of studies.'), undefined, 'nothing counted, nothing asked');
  // Software Engineering: a lead over a line that names a list ("CS 492, Complementary Studies Elective List A").
  const se = { t: 'Major', req: [{ h: 'Linkage Electives', r: [{ t: 'One course on Societal Issues:', nc: 1 }, { r: 'list', c: ['CS492'] }, { t: 'One additional course on Humanities and Social Sciences:', nc: 1 }], l: [] }] };
  const seLines = [[0, 'One course on Societal Issues:'], [1, 'CS 492, Complementary Studies Elective List A'], [0, 'One additional course on Humanities and Social Sciences:'], [1, 'Complementary Studies Elective List C']];
  assert.equal(B.cseItems(se, seLines, lists), 2);
  assert.deepEqual(se.req[0].r.filter((r) => r.cse).map((r) => [r.t, r.cse, r.cs ?? []]), [['One course on Societal Issues', 'A', ['BET420', 'CS492']], ['One additional course on Humanities and Social Sciences', 'C', []]]);
  // Rules already in words get their lists, where they're Engineering's.
  const major = { t: 'Major', req: [{ h: 'Complementary Studies Electives', r: [{ t: 'One course from List A.', nc: 1 }], l: [] }] };
  assert.equal(B.withCse(major, lists, []), true);
  assert.equal(major.req[0].r[0].cse, 'A');
  const spec = { t: 'Specialization', req: [{ h: 'Neural Engineering Specialization', r: [{ t: 'One additional course from either List A or List B', nc: 1 }], l: [] }] };
  assert.equal(B.withCse(spec, lists, []), false);
  assert.equal(spec.req[0].r[0].cse, undefined, 'its own lists A and B');
});

test('breadth beyond CS: plans that share the BCS’s breadth and depth, and the one that waives it', async () => {
  const B = await import('./lib/breadth.mjs');
  assert.ok(B.WAIVES_BD.test('Elective breadth and depth requirements are waived, and'));
  assert.ok(B.WAIVES_BD.test('The breadth and depth requirements for the Computer Science major are waived.'));
  assert.ok(!B.WAIVES_BD.test('Students must complete the breadth and depth requirements.'));
  const bcs = { s: 'h-computer-science-bcs', t: 'Major', n: 'Computer Science', req: [{ h: 'Elective Requirements', r: [
    { t: '1.0 unit of humanities from: CLAS, ENGL', u: 1, subj: ['CLAS', 'ENGL'] },
    { t: '1.0 unit of social sciences from: ECON, PSYCH', u: 1, subj: ['ECON', 'PSYCH'] },
    { g: 'n', n: 1, i: [{ t: '1.5 units with the same subject forming a prerequisite chain of length three', u: 1.5, dp: 'chain', ov: 1 }] },
    { t: 'One additional course', nc: 1 },
  ], l: [] }] };
  const joint = { s: 'jh-computer-science-bcs', t: 'Major', n: 'Joint Computer Science', req: [] };
  const bmath = { s: 'h-computer-science-bmath', t: 'Major', n: 'Computer Science (BMath)', req: [] };
  const text = new Map([[joint, 'Ten non-math courses satisfying the same restrictions as specified for the Bachelor of Computer Science.'], [bmath, 'Elective Requirements\nThe 5.0 non-math units must satisfy the same restrictions as specified for the Bachelor of Computer Science.']]);
  B.shareCsBreadth([bcs, joint, bmath], (p) => text.get(p) ?? '');
  const own = bcs.req[0].r[0];
  assert.deepEqual([own.g, own.bd, own.i.length, own.i[0].u, own.i[0].nm, bcs.req[0].r.at(-1).t], ['all', 1, 4, 5, 1, 'One additional course']);
  assert.equal(joint.req[0].r[0].i[1].at, joint.req[0].r[0].i[0].t, 'the BCS’s lines, placed on the plan’s own sentence');
  assert.deepEqual([joint, bmath].map((p) => [p.req[0].h, p.req[0].r[0].i[0].t, p.req[0].r[0].i.length]), [
    ['Elective breadth and depth', 'Ten non-math courses satisfying the same restrictions as specified for the Bachelor of Computer Science.', 4],
    ['Elective breadth and depth', 'The 5.0 non-math units must satisfy the same restrictions as specified for the Bachelor of Computer Science.', 4],
  ]);
  // A specialization that waives it: the BCS's group, met as a note, in the engine, with the plan that waives it.
  const PE = await import('../site/pathways/engine.js');
  const bio = { s: 'bio', n: 'Bioinformatics Specialization', t: 'Specialization', wv: ['bd'], req: [] };
  const waive = PE.waiversOf([bcs, bio]);
  assert.deepEqual([...waive], [['bd', 'the Bioinformatics Specialization']]);
  const ev = PE.evaluate(bcs, new Map([['CS135', {}]]), { waive });
  assert.ok(ev.rows.some((r) => r.kind === 'info' && r.text === 'Elective breadth and depth: waived, as the Bioinformatics Specialization says'));
  assert.ok(!ev.rows.some((r) => /humanities/.test(r.text ?? '')), 'its rules aren’t asked for');
  assert.ok(PE.evaluate(bcs, new Map([['CS135', {}]])).rows.some((r) => /humanities/.test(r.text ?? '')), 'without it, they are');
});

test('pathways engine: levels a list leaves out, and a rule over the list right after it', () => {
  const plan = (r) => ({ s: 'p', n: 'P', t: 'Major', req: [{ h: 'R', r, l: [] }] });
  const got = (p, codes) => PE.evaluate(p, new Map(codes.map((c) => [c, {}]))).rows.filter((r) => r.kind === 'count').map((r) => r.got);
  // "All HIST, except HIST 400-level courses"
  assert.deepEqual(got(plan([{ t: 'One course from List C', nc: 1, subj: ['HIST'], nrg: [['HIST', 400, 499]], cse: 'C' }]), ['HIST401', 'HIST101']), [['HIST101']]);
  assert.deepEqual(got(plan([{ t: 'One course from List C', nc: 1, subj: ['HIST'], nrg: [['HIST', 400, 499]], cse: 'C' }]), ['HIST401']), [[]]);
  // "One of the following:" draws on its own list, not on the next rule's.
  const two = plan([{ t: 'One of the following:', nc: 1, pl: 1 }, { r: 'list', c: ['ECON101'] }, { t: 'Two of the following:', nc: 2, pl: 1 }, { r: 'list', c: ['HIST101', 'HIST102'] }]);
  assert.deepEqual(got(two, ['ECON101', 'HIST101', 'HIST102']), [['ECON101'], ['HIST101', 'HIST102']]);
  assert.deepEqual(got(two, ['HIST101', 'HIST102']), [[], ['HIST101', 'HIST102']]);
  // Its list in runs, around a pair of cross-listed courses.
  const runs = plan([{ t: 'One of the following CS courses:', nc: 1, pl: 1 }, { r: 'list', c: ['CS360'] }, { r: 'n', n: 1, c: ['CS371', 'AMATH242'] }, { r: 'list', c: ['CS442'] }]);
  assert.deepEqual(got(runs, ['CS442', 'CS492'])[0], ['CS442']);
  // A rule Pathways put in its own words sits on the calendar's line it came from, beside the others from that line.
  const line = 'One course must be chosen from List A, one from List C, and each of the remaining two from any of Lists A, C, or D.';
  const said = plan([{ t: 'One course from List A', nc: 1, subj: ['STV'], cse: 'A', at: line }, { t: 'One course from List C', nc: 1, subj: ['HIST'], cse: 'C', at: line }]);
  const al = PE.alignCalendar([[0, 'Complementary Studies Electives', 1], [0, line]], PE.evaluate(said, new Map([['STV202', {}], ['HIST101', {}]])).rows);
  assert.deepEqual([al.at.get(1)?.length, al.unplaced], [2, []]);
  assert.equal(PE.readAs({ nc: 1, subj: ['ECON', 'HIST'], nrg: [['HIST', 400, 499]], cse: 'C' }), '1 course from ECON, HIST, not HIST 400–499 (Engineering’s List C)');
  assert.equal(PE.readAs({ nc: 2, subj: ['ECON'], cs: ['BET420', 'STV202', 'STV205', 'STV208', 'STV210', 'STV302', 'STV400'], cse: 'ACD' }), '2 courses from ECON or 7 courses listed one by one (Engineering’s Lists A, C, D)');
});

test('archive programs: Knowledge Integration’s breadth lines, and leads that only add up what’s under them', async () => {
  const { lineNodes, listNodes, finishRules } = await import('./lib/archiveprograms.mjs');
  const { parseHtml } = await import('./lib/requisites.mjs');
  const list = (html) => finishRules(listNodes(parseHtml(html)));
  assert.deepEqual(lineNodes('One 100-level or 200-level ENGL course'), [{ t: 'One 100-level or 200-level ENGL course', nc: 1, subj: ['ENGL'], min: 1, max: 2 }]);
  assert.deepEqual(lineNodes('One 400-level ACTSC course'), [{ t: 'One 400-level ACTSC course', nc: 1, subj: ['ACTSC'], min: 4, max: 4 }]);
  // An example isn't a requirement ("For example, KIN 100 and KIN 100L").
  assert.deepEqual(lineNodes('0.5 unit of Natural/Physical Sciences courses. For example, KIN 100 and KIN 100L are one choice.'), [{ t: '0.5 unit of Natural/Physical Sciences courses.', u: 0.5 }]);
  // Two courses in one language: a pair of one language, not all of them. Where the calendar only gives examples, any
  // language's (to tick by hand).
  const lang = lineNodes('Two (1.0 unit) of (must be same second language): FR 151, FR 152, GER 101, GER 102');
  assert.deepEqual(lang.slice(1), [{ g: 'n', n: 1, i: [{ r: 'n', n: 2, c: ['FR151', 'FR152'] }, { r: 'n', n: 2, c: ['GER101', 'GER102'] }] }]);
  assert.equal(lang[0].info, 1);
  assert.deepEqual(lineNodes('Two courses in the same second language (e.g., FR 151 and FR 152 Basic French, GER 101 and GER 102 Elementary German, etc.)').map((n) => [n.nc, n.r]), [[2, undefined]]);
  // "0.5 unit of:" over the line that names what: one rule. "1.5 units Languages from:" over rules that add up to it: a heading.
  assert.deepEqual(list('<ul><li>0.5 unit of: <ul><li>One 100-level or 200-level ENGL course</li></ul></li></ul>'), [{ t: '0.5 unit of: One 100-level or 200-level ENGL course', u: 0.5, subj: ['ENGL'], min: 1, max: 2 }]);
  const ki = list('<ul><li>1.5 units Languages from: <ul><li>0.5 unit of: <ul><li>One 100-level or 200-level ENGL course</li></ul></li><li>1.0 unit from (both courses must have same second language subject code, i.e., FR, GER): <ul><li>FR 151, FR 152</li><li>GER 101, GER 102</li></ul></li></ul></li></ul>');
  assert.deepEqual(ki.map((n) => n.info ?? n.g ?? n.u), [1, 0.5, 1, 'n']);
  // "One of the following CS courses:" over its list chooses from the list, not from every CS course.
  assert.deepEqual(finishRules([{ t: 'One of the following CS courses:', nc: 1, subj: ['CS'] }, { r: 'list', c: ['CS360', 'CS365'] }]), [{ t: 'One of the following CS courses:', nc: 1, pl: 1 }, { r: 'list', c: ['CS360', 'CS365'] }]);
  // "…, including:" over a line with its own count stays two things.
  const psci = list('<ul><li>at least six academic course units (12 courses) in Political Science, including: <ul><li>10 PSCI courses at the 200-level or above with at least four courses at the 300-level or above</li></ul></li></ul>');
  assert.deepEqual(psci.map((n) => (n.tsub ? [n.tsub.u, n.tsub.name] : n.nc)), [[6, 'Political Science'], 10]);
});

test('pathways: the Arts BA’s breadth notes, in the older calendars’ words', async () => {
  const { degreeProse } = await import('./lib/pathways.mjs');
  const html = `<table><tr><th>Requirement</th><th>Units Required</th><th>Subject Codes</th></tr>
<tr><td>Humanities</td><td>1.0 unit</td><td>CLAS, ENGL, HIST</td></tr>
<tr><td>Social Sciences</td><td>2.0 units</td><td>ECON, PSYCH, SOC</td></tr></table>
<p>No more than one academic course unit (two courses) in the same discipline may count towards the Social Sciences requirement.</p>
<p>The Arts Undergraduate Communication Requirement courses (ARTS 130 and ARTS 140) do not fulfil any of the breadth requirements.</p>
<p>Because Professional Development (PD) and Work-Term Report (WKRPT) courses are not regular academic courses, they do not fulfil any of the breadth requirements.</p>`;
  const br = degreeProse(html, 'art').find((s) => s.h === 'Breadth Requirements').r;
  assert.deepEqual(br.map((r) => [r.u, r.ms ?? null, r.no, r.nos]), [
    [1, null, ['ARTS130', 'ARTS140'], ['PD', 'WKRPT']],
    [2, 1, ['ARTS130', 'ARTS140'], ['PD', 'WKRPT']],
  ]);
});

test('a line of thanks at the top of Pathways, Exchange, Calendar Changes and the 1963–64 calendar, with the two buttons', async () => {
  const { giveNote, giveLinks } = await import('./lib/render.mjs');
  assert.equal(giveNote('You’re a Genius'), `<p class="give-note"><span class="give-msg">You’re a Genius</span> <span class="give-set">${giveLinks()}</span></p>`);
  const ctx = { builtAt: new Date('2026-12-01T17:00:00Z'), version: 'v' };
  // Pathways: in its header (on a phone, on the title's own line), so it scrolls away; nothing to click away.
  const pw = (await import('./lib/pathways.mjs')).pathwaysPage({ ...ctx, cat: { label: '2026–27' }, curTerm: '1269' });
  assert.match(pw, /<\/p>\n  <p class="give-note"><span class="give-msg">You’re a Genius<\/span> <span class="give-set"><a class="give give-gh"[\s\S]*?<\/p>\n<\/header>/);
  assert.doesNotMatch(pw.slice(pw.indexOf('give-note'), pw.indexOf('</header>')), /<button/, 'no button to dismiss it');
  // Calendar Changes, with the crying face drawn the same on every device (Noto Emoji's, with its licence beside it).
  const ch = (await import('./lib/changelog.mjs')).changesIndexPage({ ...ctx, diffs: [] });
  assert.match(ch, /<h1>Calendar Changes<\/h1>[\s\S]*<span class="give-msg">Pivot earlier, you can now email your advisor w\/o making a silly mistake in cross-listings and requisites <img class="emoji" src="\/img\/loudly-crying-face\.svg" alt="😭" width="20" height="20"><\/span>/);
  const svg = readFileSync(new URL('../site/img/loudly-crying-face.svg', import.meta.url), 'utf8');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 128 128"/);
  assert.match(svg, /Noto Emoji[\s\S]*SIL Open Font License 1\.1, in noto-emoji-LICENSE\.txt/);
  assert.doesNotMatch(svg, /<script|href|\son\w+=/i, 'shapes only');
  assert.match(readFileSync(new URL('../site/img/noto-emoji-LICENSE.txt', import.meta.url), 'utf8'), /^Copyright 2013 Google LLC\n\nThis Font Software is licensed under the SIL Open Font License, Version 1\.1\./);
  // The first scanned calendar, and only that one.
  const { archiveYearPage } = await import('./lib/archive.mjs');
  const doc = (start) => ({ year: `${String(start % 100).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`, start, label: `${start}–${String((start + 1) % 100).padStart(2, '0')}`, subjects: [], pdf: 'x.pdf' });
  const first = archiveYearPage({ ...ctx, doc: doc(1963) });
  assert.match(first, /<h1>1963–64 Calendar<\/h1>[\s\S]*<span class="give-msg">W preservation of academic history<\/span>/);
  assert.doesNotMatch(archiveYearPage({ ...ctx, doc: doc(1964) }), /give-note/);
  // Exchange: the line under its heading, then what's on the page, in the page's order.
  const L = await import('./lib/elsewhere.mjs');
  const hub = L.elsewherePage({ ...ctx, model: L.model({}) });
  assert.match(hub, /<h1>Exchange and Transfer<\/h1>\n  <p>[^\n]*other schools\.<\/p>\n  <p class="give-note"><span class="give-msg">Hope your time is wondrous and rewarding!<\/span>/);
  assert.match(hub, /<input id="pf" type="search"[^>]* data-find="\.el-schools li"[^>]* data-code="\/exchange\/">/, 'a school or country typed, or a course’s own list');
  const toc = /<p class="also" id="toc-h">.*<\/p>/.exec(hub)[0];
  assert.deepEqual([...toc.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]), ['how-h', 'rules-h', 'lists-h', 'work-h', 'src-h']);
  const at = (id) => hub.indexOf(`id="${id}"`);
  assert.ok(['schools', 'how-h', 'rules-h', 'lists-h', 'work-h', 'src-h'].every((id, i, a) => at(id) > 0 && (i === 0 || at(a[i - 1]) < at(id))), 'sections in that order');
  assert.match(hub, /<h2 id="work-h">On a work term or beside a study term\?<\/h2>\n<p>On a work term, Co-op allows one course besides your PD course/);
  assert.match(hub, /exchange is the way; a failed MATH, CS or STAT course is taken again at Waterloo\./);
});

test('pathways: XX credits count as courses of their subject (non-math, math, depth)', () => {
  // ENGL 1XX (a transfer or high-school credit) is a non-math course; CS 4XX a math one; an Elective is neither.
  const bcs = { s: 'bcs', n: 'CS', t: 'Major', mu: 1, nmu: 1.5, req: [{ h: 'Depth', r: [{ t: '1.5 units with the same subject, including at least 0.5 unit at 300-level or higher', u: 1.5, dp: 'level', du: 0.5, min: 3, ov: 1 }], l: [] }] };
  const planned = new Map();
  for (const c of ['ENGL1XX', 'ENGL1XX', 'ENGL3XX', 'CS4XX', 'MATH135', 'ELECTIVE']) PE.addPlanned(planned, c);
  const rows = Object.fromEntries(PE.evaluate(bcs, planned, { courses: { MATH135: ['Algebra', 0.5] } }).rows.map((r) => [r.key, r]));
  assert.deepEqual([rows.nonmath.sum, rows.nonmath.got], [1.5, ['ENGL1XX', 'ENGL1XX#2', 'ENGL3XX']], 'both ENGL 1XX credits and ENGL 3XX: 1.5 units of non-math courses');
  assert.deepEqual([rows.math.sum, rows.math.got], [1, ['CS4XX', 'MATH135']], 'the Elective is in neither total');
  assert.equal(rows['s0.0'].sum, 1.5, 'depth: three ENGL credits, one of them at the 300 level');
});

test('pathways: Electives stand in where no subject is named, in the checklist and in Fill alike', () => {
  assert.deepEqual([PE.electiveFits({ fa: 1 }), PE.electiveFits({ pl: 1 }), PE.electiveFits({ subj: ['A', 'B', 'C', 'D'] }), PE.electiveFits({ subj: ['ECON'] })], [true, true, true, false]);
  const prog = {
    s: 'e',
    n: 'E',
    t: 'Minor',
    req: [{ h: 'R', r: [{ t: 'Complete 2 courses from the Faculty of Arts', nc: 2, fa: 1, fac: ['art'] }, { t: 'Complete 1 ECON course', nc: 1, subj: ['ECON'] }, { t: 'Four electives, no more than two in the same subject, from the list', nc: 4, pl: 1, ms: 1 }, { r: 'list', c: ['A100', 'A101', 'B100', 'B101'] }], l: [] }],
  };
  const planned = new Map();
  for (let i = 0; i < 7; i++) PE.addPlanned(planned, 'ELECTIVE');
  const got = PE.evaluate(prog, planned).rows.filter((r) => r.kind === 'count').map((r) => r.got.length);
  assert.deepEqual(got, [2, 0, 4], 'Electives fill the faculty rule and the list rule (a cap per subject doesn’t apply to them), not the ECON one');
  // A rule with some of its courses at a level: the placeholders Fill adds say which level.
  const lv = { s: 'l', n: 'L', t: 'Minor', req: [{ h: 'R', r: [{ t: 'Complete 2.5 units of ECON courses, at least 1.0 unit at the 400-level', u: 2.5, subj: ['ECON'], al: { u: 1, min: 4 } }], l: [] }] };
  assert.deepEqual(PE.fillItems(lv, new Map()).words[0].phs, ['ECON4XX', 'ECON4XX', 'ECONXXX', 'ECONXXX', 'ECONXXX']);
});

test('pathways: lists a rule points at, a section’s total, and courses kept for the list that names them', () => {
  // "3B Term: Complete 2 Technical Electives from List 1" shows List 1's courses and asks for none of its own; "a
  // total of 5" over lists that ask for 2 and 2 adds one more.
  const te = {
    s: 't',
    n: 'T',
    t: 'Major',
    req: [
      { h: '3B Term', r: [{ t: 'Complete 2 Technical Electives from List 1', nc: 2, pl: 1 }], l: [] },
      { h: 'Technical Electives', r: [{ t: 'Complete a total of 5 Technical Electives', nc: 5, pl: 1 }], l: [{ h: 'List 1', r: [{ r: 'n', n: 2, c: ['TE101', 'TE102', 'TE103'] }], l: [] }, { h: 'List 2', r: [{ r: 'n', n: 2, c: ['TE201', 'TE202', 'TE203'] }], l: [] }] },
    ],
  };
  const ev = PE.evaluate(te, new Map([['TE101', { units: 0.5 }]]));
  assert.deepEqual([ev.need, ev.have], [5, 1], 'five technical electives in all, not 2 + 5 + 2 + 2');
  const counts = ev.rows.filter((r) => r.kind === 'count');
  assert.deepEqual([counts[0].ref, counts[0].got, counts[1].more], [true, ['TE101'], 1]);
  // A list under a heading the words name, and "any list below".
  const opt = {
    s: 'o',
    n: 'O',
    t: 'Option',
    req: [
      { h: 'Option', r: [{ t: 'At least one introductory programming course', nc: 1, pl: 1 }, { t: 'Two additional courses selected from any list below', nc: 2, pl: 1 }], l: [] },
      { h: 'Introductory Programming', r: [{ r: 'list', c: ['CS115', 'ECE150'] }], l: [] },
      { h: 'Logic', r: [{ r: 'list', c: ['CS245', 'SE212'] }], l: [] },
    ],
  };
  const eo = PE.evaluate(opt, new Map(['ECE150', 'SE212', 'CS245', 'CS115'].map((c) => [c, { units: 0.5 }])));
  assert.deepEqual([eo.need, eo.have, eo.rows.filter((r) => r.kind === 'count').map((r) => r.got)], [3, 3, [['CS115'], ['ECE150', 'CS245']]]);
  // ECON 301 is required by name: a rule in words before it doesn't take it.
  const hold = { s: 'h', n: 'H', t: 'Minor', req: [{ h: 'R', r: [{ g: 'all', i: [{ t: 'Complete 1 ECON course at the 300-level or above', nc: 1, subj: ['ECON'], min: 3 }, { r: 'all', c: ['ECON301'] }] }], l: [] }] };
  const eh = PE.evaluate(hold, new Map([['ECON301', { units: 0.5 }]]));
  assert.deepEqual([eh.need, eh.have, eh.rows.find((r) => r.kind === 'all').got], [2, 1, ['ECON301']]);
});

test('pathways: a plan’s total by subject, with approved courses, a faculty or a cap, and the rest of a plain total', () => {
  const plan = (extra) => ({ s: 'x', n: 'X', t: 'Minor', req: [{ h: 'Required', r: [{ r: 'all', c: ['PACS201'] }], l: [] }, { h: 'Approved Courses List', r: [{ r: 'list', c: ['HIST200', 'ENVS201', 'ENVS202', 'ENVS203'] }], l: [] }], ...extra });
  const planned = new Map(['PACS201', 'PACS301', 'HIST200', 'ENVS201', 'ENVS202', 'ENVS203', 'MATH135'].map((c) => [c, { units: 0.5 }]));
  const faculty = { PACS: 'art', HIST: 'art', ENVS: 'env', MATH: 'mat' };
  const total = (extra) => {
    const ev = PE.evaluate(plan(extra), planned, { faculty });
    const t = ev.rows.find((r) => r.key === 'total');
    return [ev.need, t.text, t.got];
  };
  assert.deepEqual(total({ tsub: { u: 4, subj: ['PACS'] } }), [8, 'A total of 4.0 units of PACS courses', ['PACS201', 'PACS301']]);
  assert.deepEqual(total({ tsub: { u: 4, subj: ['PACS'], pl: 1 } }), [8, 'A total of 4.0 units of PACS courses and the courses it lists', ['PACS201', 'PACS301', 'HIST200', 'ENVS201', 'ENVS202', 'ENVS203']]);
  assert.deepEqual(total({ tsub: { u: 4, subj: ['PACS', 'ENVS'], cap: { ENVS: 1 } } })[2], ['PACS201', 'PACS301', 'ENVS201', 'ENVS202'], 'no more than 1.0 unit of ENVS');
  assert.deepEqual(total({ tsub: { u: 4, fac: ['art'] } }), [8, 'A total of 4.0 units of courses in the Faculty of Arts', ['PACS201', 'PACS301', 'HIST200']]);
  assert.deepEqual(PE.fillItems(plan({ tsub: { u: 4, fac: ['art'] } }), new Map(), { faculty }).words.map((w) => [w.key, w.count, w.ph]), [['total', 7, 'ELECTIVE']], 'Electives stand in for the rest of a faculty total');
  // "Complete a total of 2.0 units" over one required course: three more of the plan's own.
  assert.deepEqual(total({ tu: 2 }), [4, '3 more of its courses, for 2.0 units in all', ['PACS301', 'HIST200', 'ENVS201']]);
});

test('pathways data: totals, sentences and the breakdown of a total, read from the calendar’s words', () => {
  const { hints, totalUnits, gradBreakdown, treeUnits, onceEach } = PW;
  const pick = (t, keys) => Object.fromEntries(Object.entries(hints(t)).filter(([k]) => keys.includes(k)));
  const K = ['u', 'nc', 'subj', 'pl', 'min', 'max', 'fac', 'al'];
  assert.deepEqual(pick('Complete an additional 2.0 units of ENGL courses at the 300-level or above', K), { u: 2, subj: ['ENGL'], min: 3 });
  assert.deepEqual(pick('Complete 2 from this list or any additional AFM course at the 300-level or above.', K), { nc: 2, subj: ['AFM'], min: 3, pl: 1 });
  assert.deepEqual(pick('Complete 4.0 units of additional PACS courses or from the following list of courses (see Additional Constraints)', K), { u: 4, subj: ['PACS'], pl: 1 });
  assert.deepEqual(pick('Complete 1.0 unit of additional BIOL or CHEM or approved courses (see below).', K), { u: 1, subj: ['BIOL', 'CHEM'], pl: 1 });
  assert.deepEqual(pick('Complete 1.0 unit of additional Science lecture or labs, any level', K), { u: 1, fac: ['sci'] });
  assert.deepEqual(pick('Complete 5.25 units of Science courses from the following subjects: BIOL, CHEM', K), { u: 5.25, subj: ['BIOL', 'CHEM'] }, 'subjects named: not the whole faculty');
  assert.deepEqual(pick('Complete 1.5 units of courses from AFM, ENBUS, ENVS, INDENT, SFM at the 300-level or above.', K), { u: 1.5, subj: ['AFM', 'ENBUS', 'ENVS', 'INDENT', 'SFM'], min: 3 });
  // Totals.
  assert.deepEqual(totalUnits('Complete a total of 4.0 units of CLAS, GRK, or LAT courses.'), { u: 4, subj: ['CLAS', 'GRK', 'LAT'] });
  assert.deepEqual(totalUnits('Complete a total of 8.0 units of Classical Studies courses.'), { u: 8, subj: ['CLAS', 'GRK', 'LAT'] });
  assert.deepEqual(totalUnits('Complete a total of 8.0 units in PACS and approved courses.'), { u: 8, subj: ['PACS'], pl: 1 });
  assert.deepEqual(totalUnits('Complete a total of 8.0 units of GSJ courses and approved courses.'), { u: 8, subj: ['GSJ'], pl: 1 });
  assert.deepEqual(totalUnits('Complete a total of 12.5 units in the Faculty of Arts. A minimum of 2.0 units must be at the 300-level.'), { u: 12.5, fac: ['art'] });
  assert.deepEqual(totalUnits('Complete a total of 5.0 units in AVIA, ENVS, GDS, and GEOG courses. Students may use no more than 2.0 units of ENVS courses.'), { u: 5, subj: ['AVIA', 'ENVS', 'GDS', 'GEOG'], cap: { ENVS: 2 } });
  assert.deepEqual(totalUnits('Complete a total of 7.0 units of Arts and Business courses.'), { u: 7 }, 'not a subject: a plain total');
  assert.deepEqual(totalUnits('Complete an additional 2.5 units, as described below, for a total of 10.5 units in Economics courses.'), { u: 2.5 }, 'a specialization is the size of what it adds');
  assert.deepEqual(totalUnits('Complete an additional 2.0 units of ENGL courses at the 300-level or above, for a total of 10.0 units in English courses.').rule.subj, ['ENGL']);
  assert.deepEqual(totalUnits('<p>Complete a total of 15.0 units, or a minimum of 20.0 units for honours: Complete a minimum of 20.0 units.</p>', { all: true }), [15, 20], 'a degree’s totals, each once');
  // The breakdown under a total: what's asked beyond the required courses.
  const geog = gradBreakdown('<ul><li>Complete a total of 20.0 units:<ul><li>Complete 13.5 units of required courses.</li><li>Complete 4.0 units of additional AVIA, GEOG, or PLAN courses:<ul><li>0.5 unit must be at the 200-level or above.</li><li>1.5 units must be at the 300-level or above.</li><li>2.0 units must be at the 400-level.</li></ul></li><li>Complete 2.5 units of approved courses.</li><li>Complete 2.5 units of elective courses.</li></ul></li></ul>');
  assert.deepEqual([geog.total, geog.required, geog.elective, geog.asks.map((a) => [a.kind, a.u])], [20, 13.5, 2.5, [['subject', 4], ['approved', 2.5]]]);
  assert.deepEqual(geog.asks[0].rules.map((r) => [r.t, r.u, r.min, r.at]), [
    ['2.0 units of AVIA, GEOG or PLAN courses at the 400-level', 2, 4, '2.0 units must be at the 400-level.'],
    ['1.5 units of AVIA, GEOG or PLAN courses at the 300-level or above', 1.5, 3, '1.5 units must be at the 300-level or above.'],
    ['0.5 unit of AVIA, GEOG or PLAN courses at the 200-level or above', 0.5, 2, '0.5 unit must be at the 200-level or above.'],
  ], 'the highest level first, each with the calendar’s line it comes from');
  // Levels given in the Additional Constraints it points at.
  const biol = gradBreakdown('<ul><li>Complete a total of 21.5 units:<ul><li>9.0 units of required courses, listed below.</li><li>7.0 additional BIOL units (see Additional Constraints).</li><li>5.5 units of elective courses.</li></ul></li></ul>', '<ul><li>1.5 units must be additional BIOL courses at the 200-level (excluding BIOL201, BIOL225).</li><li>5.5 units must be additional BIOL courses at the 300-level or above; 2.5 units of which must be at the 400-level.</li></ul>');
  assert.deepEqual(biol.asks[0].rules.map((r) => [r.u, r.min, r.max ?? null, r.al ?? null, r.no ?? null]), [[5.5, 3, null, { u: 2.5, min: 4 }, null], [1.5, 2, 2, null, ['BIOL201', 'BIOL225']]]);
  // "A total of 12.0 units of Science courses …, including:" less what its own lines say is listed below.
  const sci = gradBreakdown('<ul><li>Complete a total of 21.0 units:<ul><li>1.5 units of required courses (see below).</li><li>A total of 12.0 units of Science courses from the following subject codes: BIOL, CHEM, SCI, including:<ul><li>2.0 units of required Year One lecture courses (see below).</li><li>6.0 units must be at the 200-level or above.</li><li>4.0 units must be at the 300-level or above (excluding SCI courses).</li></ul></li><li>7.5 units of elective courses.</li></ul></li></ul>');
  assert.deepEqual([sci.required, sci.asks[0].u, sci.asks[0].rules.map((r) => [r.u, r.subj, r.min])], [3.5, 10, [[4, ['BIOL', 'CHEM'], 3], [6, ['BIOL', 'CHEM', 'SCI'], 2]]]);
  assert.equal(gradBreakdown('<ul><li>Complete a total of 24.0 units:<ul><li>12.25 units in math courses taken at Waterloo.</li></ul></li></ul>'), null, 'units given some other way: nothing is guessed');
  // The tree's own sum, for telling whether it already holds what the breakdown asks.
  const tree = [{ heading: 'Required Courses', tree: [{ type: 'group', lead: 'Complete all of the following', items: [{ type: 'rule', lead: 'Complete all the following:', courses: [{ code: 'KIN100', units: '0.50' }, { code: 'KIN100L', units: '0.25' }] }, { type: 'rule', lead: 'Complete 1 of the following:', courses: [{ code: 'PSYCH101', units: '0.50' }, { code: 'PSYCH101R', units: '0.50' }] }, { type: 'text', text: 'Complete 1.0 unit of elective courses' }] }], lists: [] }];
  assert.equal(treeUnits(tree), 1.25);
  // The same six courses required twice are asked for once; inside a choice they're left alone.
  const twice = onceEach([{ h: 'Winter', r: [{ r: 'all', c: ['P1', 'P2', 'P3'] }], l: [] }, { h: 'Spring', r: [{ r: 'all', c: ['P3', 'P2', 'P1'] }, { g: 'n', n: 1, i: [{ r: 'all', c: ['P1', 'P2', 'P3'] }, { r: 'all', c: ['Q1'] }] }], l: [] }]);
  assert.deepEqual([twice[1].r[0].r, twice[1].r[1].i[0].r], ['list', 'all']);
});

test('pathways data: what a breakdown asks is added only when the tree holds the required courses and no more', () => {
  const course = (code, units = '0.50') => ({ code, units });
  const base = (over) => ({ slug: 'p', name: 'P', type: 'Major', faculty: 'Faculty of Health', field: 'P', code: 'P', availableTo: [], text: {}, sections: [], ...over });
  const required = { heading: 'Required Courses', tree: [{ type: 'rule', lead: 'Complete all the following:', courses: ['KIN100', 'KIN101', 'KIN102', 'KIN103'].map((c) => course(c)) }], lists: [] };
  const approved = (lead) => ({ heading: 'Approved Courses List', tree: [{ type: 'rule', lead, courses: ['HLTH201', 'HLTH202', 'HLTH203'].map((c) => course(c)) }], lists: [] });
  const grad = '<ul><li>Complete a total of 20.0 units:<ul><li>2.0 units of required courses.</li><li>3.5 units of additional KIN courses.</li><li>1.0 unit of approved courses.</li><li>13.5 units of elective courses.</li></ul></li></ul>';
  const build = (sections) => PW.pathwaysPrograms({ programs: { list: [base({ sections, text: { graduationRequirements: grad } })], byId: new Map() } })[0];
  // The approved list only lists: both asks are missing from the tree, and go in.
  const a = build([required, approved('Choose any of the following:')]);
  assert.deepEqual(a.req.map((x) => [x.h, x.r.map((n) => n.t ?? n.r)]), [['Required Courses', ['all']], ['Approved Courses List', ['1.0 unit of approved courses.', 'any']], ['Graduation Requirements', ['3.5 units of additional KIN courses.']]]);
  assert.deepEqual([a.req[1].r[0].u, a.req[1].r[0].pl, a.req[2].r[0].subj], [1, 1, ['KIN']]);
  // The approved list asks for its own two courses: that one is there already, the KIN one isn't.
  const b = build([required, approved('Complete 2 of the following:')]);
  assert.deepEqual(b.req.map((x) => x.r.length), [1, 1, 1]);
  // A tree that already asks for more than the required courses: nothing is added.
  const c = build([{ ...required, tree: [...required.tree, { type: 'text', text: 'Complete 3.5 units of additional KIN courses' }] }, approved('Complete 2 of the following:')]);
  assert.deepEqual(c.req.map((x) => x.h), ['Required Courses', 'Approved Courses List']);
  // "Complete the required courses for one theme described below" over a tree that says all of them.
  const theme = (codes) => ({ type: 'group', lead: 'Complete all of the following', items: [{ type: 'rule', lead: 'Complete all the following:', courses: codes.map((x) => course(x)) }] });
  const opt = PW.pathwaysPrograms({ programs: { list: [base({ type: 'Option', text: { graduationRequirements: '<ul><li>Complete the required courses for one theme described below.</li></ul>' }, sections: [{ heading: 'Required Courses', tree: [{ type: 'group', lead: 'Complete all of the following', items: [theme(['A100', 'A101']), theme(['B100', 'B101'])] }], lists: [] }] })], byId: new Map() } })[0];
  assert.deepEqual([opt.req[0].r[0].g, opt.req[0].r[0].n, PE.evaluate(opt, new Map()).need], ['n', 1, 2]);
});

test('archive programs: leads the older calendars put on the line itself', async () => {
  const { lineNodes, listNodes, archivePrograms } = await import('./lib/archiveprograms.mjs');
  const { parseHtml } = await import('./lib/requisites.mjs');
  const list = (html) => listNodes(parseHtml(html).children[0]);
  // A label with its size: that many units of the courses after it, unless they're all required.
  assert.deepEqual(lineNodes('Research methods course (0.5 unit): HLTH 205, HLTH 333, LS 221/SOC 221'), [{ r: 'n', n: 1, c: ['HLTH205', 'HLTH333', 'LS221', 'SOC221'] }]);
  assert.deepEqual(lineNodes('Neuroscience and biology courses (1.0 unit): HLTH 290, HLTH 358').map((n) => n.r), ['all', 'all']);
  assert.deepEqual(lineNodes('Required Kinesiology courses (1.5 units): KIN 100, KIN 100L (0.25), KIN 104, KIN 104L (0.25), KIN 121').map((n) => n.r), ['all', 'all', 'all', 'all', 'all'], 'required, and they add up with their labs');
  assert.deepEqual(lineNodes('Methods/application cluster (1.0 unit): Two of: HLTH 344, HLTH 350, HLTH 433'), [{ r: 'n', n: 2, c: ['HLTH344', 'HLTH350', 'HLTH433'] }], 'the rule after the label is the rule');
  assert.deepEqual(lineNodes('Select 1.0 unit from: KIN 301, KIN 310/GERON 310, KIN 312'), [{ r: 'n', n: 2, c: ['KIN301', 'KIN310', 'GERON310', 'KIN312'] }]);
  assert.deepEqual(lineNodes('four electives to be chosen, with a maximum of two courses from the same subject code, from: CDNST 244/RS 244, ENGL 313, ENGL 315, ENGL 316, ENGL 318')[0].n, 4);
  assert.deepEqual(lineNodes('0.5 BIOL or EARTH elective unit from: BIOL 211, BIOL 241, EARTH 321'), [{ r: 'n', n: 1, c: ['BIOL211', 'BIOL241', 'EARTH321'] }]);
  assert.deepEqual(lineNodes('1.5 BIOL units, 0.5 must be at 400-level, from: BIOL 309, BIOL 310, BIOL 414, BIOL 439')[0], { r: 'n', n: 3, c: ['BIOL309', 'BIOL310', 'BIOL414', 'BIOL439'] });
  // "…; or …" is another way of meeting the part before it.
  const soc = lineNodes('three additional SOC courses at the 400-level; or SOC 499A, SOC 499B, and one additional SOC course at the 400-level');
  assert.deepEqual([soc.length, soc[0].g, soc[0].n, soc[0].i.length], [1, 'n', 1, 2]);
  // Lines a page runs together.
  assert.deepEqual(lineNodes('One of: ENGL 109, ENGL 140R One of: ANTH, ECON, PSCI').map((n) => n.r ?? n.subj), ['n', ['ANTH', 'ECON', 'PSCI']]);
  // A sized lead over lines of courses by topic: that many units of all of them. Over the required ones, all.
  assert.deepEqual(list('<ul><li>Elective courses (1.0 unit):<ul><li>Neuroscience courses: HLTH 458, HLTH 461, PSYCH 335</li><li>Policy courses: HLTH 410, SDS 312R/SWREN 312R</li></ul></li></ul>'), [{ r: 'n', n: 2, c: ['HLTH458', 'HLTH461', 'PSYCH335', 'HLTH410', 'SDS312R', 'SWREN312R'] }]);
  assert.deepEqual(list('<ul><li>Required courses (2.5 units):<ul><li>BIOL 239, BIOL 373, KIN 308, KIN 404</li><li>One of GSJ 380/HLTH 380, PHIL 226</li></ul></li></ul>').map((n) => [n.r, n.n ?? null]), [['all', null], ['n', 1]]);
  // Fewer courses than the lead's units: all of them, and the rest is more of their subject.
  const rec = list('<ul><li>Recreation courses (minimum of 4.0 units):<ul><li>Required recreation courses (1.5 units): REC 100, REC 101, REC 120</li></ul></li></ul>');
  assert.deepEqual([rec[0], rec[1].u, rec[1].subj], [{ r: 'all', c: ['REC100', 'REC101', 'REC120'] }, 2.5, ['REC']]);
  // Environment's specializations, as 2023 and as 2021–22 word them; the Biomechanics Option's lists.
  assert.deepEqual(list('<ul><li>3.0 units, including at least one capstone course, from:<ul><li>AVIA 310 Human Factors</li><li>GEOG 202 Economy</li><li>GEOG 233 Tourism</li><li>GEOG 309 Climatology</li><li>GEOG 311 Fieldwork</li><li>GEOG 318 Spatial</li><li>GEOG 319 Economic</li></ul></li><li>At least 1.0 from:<ul><li>GEOG 340 A</li><li>GEOG 341 B</li><li>GEOG 356 C</li></ul></li></ul>').map((n) => [n.r, n.n, n.c.length]), [['n', 6, 7], ['n', 2, 3]]);
  assert.deepEqual(list('<ul><li>List 1: one course from:<ul><li>CIVE 460/ME 574 Engineering Biomechanics</li><li>BME 588 Special Topics</li></ul></li></ul>'), [{ r: 'n', n: 1, c: ['CIVE460', 'ME574', 'BME588'], ln: '1' }]);
  // Whole pages.
  const page = (path, title, content, section = '') => ({ url: `https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2022-2023/page/${path}.html`, html: `<span id="ctl00_contentMain_lblPageTitle">${title}</span><span id="ctl00_contentMain_lblBottomTitle">${section}</span><span id="ctl00_contentMain_lblContent">${content}</span>` });
  const subjects = new Map([['peace and conflict studies', 'PACS'], ['medieval studies', 'MEDVL'], ['classical studies', 'CLAS'], ['history', 'HIST'], ['legal studies', 'LS']]);
  const major = (name, said, courses) => page(`ARTS-Honours-${name.replace(/ /g, '-')}`, `Honours ${name}`, `<ol><li>${name} plan-level requirements: <ul><li>at least eight academic course units (16 courses) in ${said}, including: <ul><li>${courses}</li></ul></li></ul></li></ol>`);
  const plans = archivePrograms(
    [
      major('Peace and Conflict Studies', 'Peace and Conflict Studies', 'PACS 201, LS 101, LS 102, LS 201'),
      major('Medieval Studies', 'MEDVL and Medieval Studies approved courses', 'MEDVL 115, CLAS 104, CLAS 105, CLAS 251'),
      major('Classical Studies', 'Classical Studies', 'CLAS 100, CLAS 104'),
      // Six courses: four of these, the rest from those or from more.
      page('ARTS-SDS-Specializations', 'Specializations in Social Development Studies', '<h3>Diversity and Equity Specialization</h3><p>The Diversity and Equity Specialization requires successful completion of six courses:</p><ul><li>at least four of:<ul><li>SDS 150R, SDS 215R/SOCWK 215R, SDS 220R, SDS 242R</li><li>SDS 322R, SDS 388R</li></ul></li><li>remaining courses from the courses above or the following courses:<ul><li>ARTS 130</li><li>SDS 205R, SDS 231R</li></ul></li></ul>'),
      // Counts in the lead, then lists under headings of their own.
      page('ENG-Computing-Option', 'Computing Option', '<p>It requires six courses:</p><ul><li>At least one introductory programming course</li><li>At least two topics courses</li><li>Two additional courses selected from any list below</li></ul><ul><li>Three of the courses must be considered elective (that is, not core requirements) in the student\'s academic plan.</li></ul><h4>Introductory Programming</h4><ul><li>AE 121 Computational Methods</li><li>CIVE 121/ENVE 121 Computational Methods</li><li>CS 115 Introduction</li></ul><h4>Logic</h4><ul><li>CS 245 Logic</li><li>SE 212 Logic</li></ul><h4>Databases</h4><ul><li>CS 338 Databases</li><li>ECE 356 Databases</li></ul>'),
    ],
    { subjects },
  );
  const by = Object.fromEntries(plans.map((p) => [p.s, p]));
  const total = ({ at: _line, ...rest }) => rest;
  assert.deepEqual(total(by['h-peace-and-conflict-studies'].tsub), { u: 8, subj: ['PACS'] }, 'one subject’s name, though it has "and" in it; not the subject most of its courses are in');
  assert.deepEqual(total(by['h-medieval-studies'].tsub), { u: 8, subj: ['MEDVL'], pl: 1 }, 'the code in the name, and its approved courses');
  assert.deepEqual(total(by['h-classical-studies'].tsub), { u: 8, subj: ['CLAS', 'GRK', 'LAT'] });
  const sds = plans.find((p) => /diversity/i.test(p.n));
  assert.deepEqual(sds.req[0].r.map((n) => [n.r ?? 'words', n.n ?? n.nc ?? null, n.c?.length ?? null]), [['n', 4, 7], ['words', 2, null], ['list', null, 10]], 'four of the first seven, then two more from all ten');
  assert.equal(PE.evaluate(sds, new Map()).need, 6);
  const opt = plans.find((p) => /computing option/i.test(p.n));
  assert.deepEqual(opt.req.map((x) => [x.h, x.r.map((n) => (n.r ? n.r : n.info ? 'info' : `${n.nc}${n.pl ? ' from lists' : ''}`))]), [
    ['Computing Option', ['1 from lists', '2', '2 from lists', 'info']],
    ['Introductory Programming', ['list']],
    ['Logic', ['list']],
    ['Databases', ['list']],
  ]);
  assert.equal(PE.evaluate(opt, new Map()).need, 3, 'not every course on every list');
});

test('term filters: what matches, all in one section, in what order, and as an address', async () => {
  const F = await import('../site/terms/filter.js');
  // [flags, easy, liked, useful, ratings, units × 100, lists, seats left, sections]
  const row = (key, d, x = {}) => ({ key, code: key.toLowerCase(), text: ` ${key.toLowerCase().replace(/(\d)/, ' $1')} ${x.t ?? ''}`, l: String(Number(/\d+/.exec(key)[0]))[0], f: x.f ?? 'mat', at: x.at ?? 0, d });
  const cs = row('CS135', [F.FLAG.noPre, 72, 60, 90, 400, 50, 1, 5, [[1, 0, 10, 600, 680], [0, 0, 21, 510, 560], [0, 1]]], { t: 'designing functional programs', at: 0 });
  const la = row('LAT101', [0, 100, 100, 100, 1, 50, 2 ** 33, 0, [[1, 2]]], { t: 'introductory latin', f: 'art', at: 1 });
  const go = (r, s, how) => F.matches(r, { ...F.EMPTY, ...s }, how);
  assert.ok(go(cs, { easy: 1 }) && !go(cs, { liked: 1 }) && !go(la, { easy: 1 }), 'one rating of 100% isn’t easy');
  // Everything asked of a section has to be true of the same one.
  assert.ok(go(cs, { open: 1 }) && go(cs, { online: 1 }) && !go(cs, { open: 1, online: 1 }), 'open, and online, but not open online');
  assert.ok(go(cs, { off: 21 }), 'nothing on Monday, Wednesday or Friday: the TTh one');
  assert.ok(go(cs, { off: 31 }) && !go(cs, { off: 31, open: 1 }), 'no day at all: only online, and that’s full');
  assert.ok(go(cs, { from: 600, open: 1 }) && !go(cs, { from: 610, open: 1 }) && !go(cs, { eve: 1, open: 1 }));
  assert.ok(!go(la, { off: 1 }), 'no set time can’t be promised to miss Mondays');
  assert.ok(go(la, { as: ['x'] }, { asBits: 2 ** 33 }) && !go(la, {}, { asBits: 2 ** 32 }) && !go(cs, {}, { asBits: 2 ** 33 }), 'lists past the 31st bit');
  assert.ok(go(cs, { l: ['1', '2'], f: ['mat'], u: [50] }) && !go(la, { f: ['mat', 'sci'] }) && !go(cs, { u: [25] }));
  assert.ok(go(cs, { ready: 1 }, { mine: { ready: new Set(['CS135']) } }) && !go(la, { ready: 1 }, { mine: { ready: new Set(['CS135']) } }) && !go(cs, { fresh: 1 }, { mine: { taken: new Set(['CS135']) } }));
  // Searching: a code from its start, words from theirs.
  const find = (q) => [cs, la].filter((r) => go(r, {}, { find: F.finder(q) })).map((r) => r.key);
  assert.deepEqual([find('cs 1'), find('cs135'), find('func prog'), find('latin'), find('unctional'), find('la')], [['CS135'], ['CS135'], ['CS135'], ['LAT101'], [], ['LAT101']]);
  // Order: one rating doesn't beat four hundred.
  assert.deepEqual(F.ordered([la, cs], 'easy').map((r) => r.key), ['CS135', 'LAT101']);
  assert.deepEqual(F.ordered([la, cs], 'early').map((r) => r.key), ['CS135', 'LAT101']);
  assert.deepEqual(F.ordered([la, cs], '').map((r) => r.key), ['LAT101', 'CS135'], 'as it came');
  // The address, there and back; what it can't read is left out.
  const s = { ...F.EMPTY, q: 'linear algebra', easy: 1, online: 1, l: ['1', '2'], as: ['eng-c'], off: 1 | 16, from: 600, to: 870, u: [25], f: ['mat'], sort: 'easy' };
  const q = F.toQuery(s);
  assert.equal(q, '?q=linear+algebra&easy&online&l=1,2&as=eng-c&off=MF&from=1000&to=1430&u=0.25&f=mat&sort=easy');
  assert.deepEqual(F.fromQuery(q, ['eng-c']), s);
  assert.deepEqual(F.fromQuery('?l=9&as=nope&off=X&from=9999&sort=zz&easy=0&u=<b>', ['eng-c']), F.EMPTY);
  assert.equal(F.toQuery(F.EMPTY), '');
  assert.ok(!F.active(F.EMPTY) && F.active({ ...F.EMPTY, sort: 'easy' }));
});

test('pathways: what could still fill "1.0 unit from the Faculty of Arts" is every course of it', async () => {
  const E = await import('../site/pathways/engine.js');
  const c = (t, gone = 0) => [t, 0.5, 0, 0, 0, [4, 0, 0], [], gone];
  const courses = { HIST110: c('a'), HIST120: c('b', 1), PHIL145: c('c'), BET100: c('d'), BIOL110: c('e'), CS115: c('f'), PD1: c('g') };
  const p = { s: 'x', req: [{ h: 'Electives', r: [{ t: 'Complete 1.0 unit from the Faculty of Arts, or from BET', u: 1, subj: ['BET'], fa: 1, fac: ['art'] }, { t: 'Complete 1.0 unit from the Faculty of Science', u: 1, fa: 1, fac: ['sci'] }], l: [] }] };
  const faculty = { HIST: 'art', PHIL: 'art', PD: 'art', BIOL: 'sci', CS: 'mat' };
  const got = (planned, f = faculty) => E.pools(p, new Map(planned.map((x) => [x, { units: 0.5, row: 0 }])), { courses, faculty: f }).map((x) => [x.left, x.codes.sort().join()]);
  assert.deepEqual(got([]), [[2, 'BET100,HIST110,PHIL145'], [2, 'BIOL110']], 'not one that’s gone, nor work-term courses');
  assert.deepEqual(got(['HIST110']), [[1, 'BET100,PHIL145'], [2, 'BIOL110']]);
  assert.deepEqual(got([], {}), [[2, 'BET100']], 'without the faculties, what it names');
  // "2.0 units of ANTH, ECON, SOC", no more than 1.0 in one: with two ECON courses done, it's not ECON that's left.
  const more = { ECON101: c('h'), ECON102: c('i'), ECON211: c('j'), SOC101: c('k'), ANTH100: c('l'), REC100: c('m') };
  const soc = { s: 'y', req: [{ h: 'Breadth', r: [{ t: 'Social Sciences: 2.0 units of ANTH, ECON, SOC', u: 2, subj: ['ANTH', 'ECON', 'SOC'], ms: 1 }, { t: 'Other: 0.5 units of PHIL, or any course from another faculty', u: 0.5, subj: ['PHIL'], of: 'art' }], l: [] }] };
  const open = (planned) => E.pools(soc, new Map(planned.map((x) => [x, { units: 0.5, row: 0 }])), { courses: { ...courses, ...more }, faculty: { ...faculty, ECON: 'art', SOC: 'art', ANTH: 'art', REC: 'hea' } }).map((x) => [x.left, x.codes.sort().join(), x.full ?? null]);
  assert.deepEqual(open(['ECON101', 'ECON102'])[0], [2, 'ANTH100,SOC101', ['ECON']]);
  assert.deepEqual(open(['ECON101'])[0], [3, 'ANTH100,ECON102,ECON211,SOC101', null]);
  assert.deepEqual(open([])[1], [1, 'BIOL110,CS115,PHIL145,REC100', null], '"or any course from another faculty"');
  // "Any 2 of: 1 course from …; 1 course from …": every course that fits one, and which fit which.
  const areas = { s: 'z', req: [{ h: 'Lists', r: [{ g: 'n', n: 2, i: [{ t: 'Complete at least 1 course from: ANTH, SOC', nc: 1, subj: ['ANTH', 'SOC'] }, { t: 'Complete at least 1 course from: BIOL', nc: 1, subj: ['BIOL'] }, { t: 'Complete at least 1 course from: REC', nc: 1, subj: ['REC'] }] }], l: [] }] };
  const [pool] = E.pools(areas, new Map(), { courses: { ...courses, ...more }, faculty });
  assert.deepEqual([pool.left, pool.codes.length, pool.parts.map((x) => x.codes.length)], [2, 4, [2, 1, 1]]);
});

test('term filters: what a saved degree plan says about each course', async () => {
  const { read } = await import('../site/terms/yours.js');
  const E = await import('../site/pathways/engine.js');
  const K = await import('../site/pathways/credits.js');
  const need = (...c) => [{ r: 'all', c }];
  const c = (title, pre = 0, co = 0, anti = 0) => [title, 0.5, pre, co, anti, [4, 4, 0], [], 0];
  const data = {
    term: '1271',
    year: 2026,
    years: [{ year: 2026, file: null }],
    sf: { CS: 'mat', MATH: 'mat', HIST: 'art', BIOL: 'sci' },
    ch: {},
    courses: {
      CS135: c('One'), CS136: c('Two', need('CS135')), CS240: c('Three', need('CS136')), CS348: c('With 240', 0, need('CS240')), CS349: c('With 136', 0, need('CS136')),
      CS115: c('One, slowly', 0, 0, ['CS135']), MATH135: c('Algebra'), HIST110: c('Rome'), HIST200: c('Upper', [{ t: 'Students must be in level 2A or higher', lv: '2A' }]), BIOL110: c('Cells'), BIOL120: c('Theirs alone', [{ t: 'Enrolled in H-Biology', en: 'H-Biology' }]),
    },
    programs: [
      { s: 'cs', n: 'Computer Science (BCS)', c: 'H-Computer Science (BCS)', t: 'Major', f: 'Mathematics', req: [{ h: 'Required Courses', r: [{ r: 'all', c: ['CS135', 'CS136', 'CS240'] }, { t: 'Complete 1.0 unit chosen from the Faculty of Arts', u: 1, fa: 1, fac: ['art'] }], l: [] }] },
      { s: 'bio', n: 'Biology', c: 'H-Biology', t: 'Major', f: 'Science', req: [] },
    ],
  };
  const state = (over) => ({ v: 1, start: '1269', rows: [{ k: 's', c: ['CS135', 'MATH135'] }, { k: 's', c: [] }, { k: 'o', c: [] }], plans: ['cs'], ticked: [], pre: [], ...over });
  const x = await read(E, K, structuredClone(data), state(), '1271', () => null);
  assert.deepEqual([...x.taken].sort(), ['CS135', 'MATH135']);
  assert.deepEqual([...x.ready].sort(), ['BIOL110', 'CS136', 'CS349', 'HIST110'], 'not CS 240 yet, nor what goes with it; not 2A courses in 1B, one CS 135 rules out, or another program’s');
  assert.deepEqual([...x.counts].sort(), ['CS136', 'CS240', 'HIST110', 'HIST200'], 'what the plan asks for by name, and a whole faculty’s where it says so');
  // The same courses, read for the term they're in: nothing has been taken before it.
  assert.ok(!(await read(E, K, structuredClone(data), state(), '1269', () => null)).ready.has('CS136'));
  // A failed course hasn't been taken; nothing saved says nothing.
  assert.ok(!(await read(E, K, structuredClone(data), state({ rows: [{ k: 's', c: ['CS135'], g: [40] }, { k: 's', c: [] }] }), '1271', () => null)).ready.has('CS136'));
  assert.equal((await read(E, K, structuredClone(data), null, '1271', () => null)).ready.size, 0);
});

test('term filters: "your program" is what its own rules leave to choose', async () => {
  const T = await import('../site/terms/program.js');
  const E = await import('../site/pathways/engine.js');
  const F = await import('../site/terms/filter.js');
  const c = (t, x = []) => [t, 0.5, 0, 0, 0, [4, 0, 0], x, 0];
  const courses = { ECON101: c('a'), ECON102: c('b'), ECON401: c('c'), ECON402: c('d'), PSYCH101: c('e'), SOC101: c('f'), PSCI250: c('g', ['ECON250']), ECON250: c('g', ['PSCI250']), HIST232: c('h', ['PACS203']), PACS203: c('h', ['HIST232']), PHIL145: c('i'), ARTS160: c('j'), ARTS161: c('k'), GERON201: c('l', ['HLTH201']), HLTH201: c('l', ['GERON201']) };
  const programs = [
    { s: 'h-economics', n: 'Economics (Bachelor of Arts - Honours)', c: 'H-Economics', t: 'Major', f: 'Faculty of Arts', fi: 'Economics', req: [{ h: 'Required Courses', r: [{ r: 'all', c: ['ECON101', 'ECON102'] }, { r: 'n', n: 1, c: ['ECON401', 'ECON402'] }, { r: 'n', n: 1, c: ['GERON201', 'HLTH201'] }], l: [] }] },
    { s: 'degree-reqs-ba-arts', n: 'Bachelor of Arts Degree Requirements (Arts)', c: 'x', t: 'Degree Requirements', f: 'Faculty of Arts', req: [{ h: 'Undergraduate Communication Requirement', r: [{ r: 'n', n: 1, c: ['ARTS160', 'ARTS161'] }], l: [] }, { h: 'Breadth Requirements', r: [{ t: 'Humanities: 1.0 unit of HIST, PHIL', u: 1, subj: ['HIST', 'PHIL'] }, { t: 'Social Sciences: 2.0 units of ECON, PSCI, PSYCH, SOC', u: 2, subj: ['ECON', 'PSCI', 'PSYCH', 'SOC'], ms: 1 }], l: [] }] },
    { s: 'economics-minor', n: 'Economics Minor', c: 'y', t: 'Minor', f: 'Faculty of Arts', fi: 'Economics', req: [] },
  ];
  const year = { programs, courses, sf: { ECON: 'art' } };
  assert.deepEqual(T.find(E, programs, 'econ').map((x) => `${x.name}, ${x.kind}`), ['Economics, BA Honours', 'Economics, Minor'], 'majors first, and no degree rules');
  assert.deepEqual(T.find(E, programs, 'econ minor')[0].s, 'economics-minor');
  assert.deepEqual(T.find(E, programs, ' '), []);
  const x = T.listsOf(E, year, ['h-economics']);
  assert.deepEqual(x.lists.map((l) => [l.label, l.left, [...l.codes].sort().join()]), [
    ['Communication: ARTS 160 or ARTS 161', 1, 'ARTS160,ARTS161'],
    ['Humanities', 2, 'HIST232,PACS203,PHIL145'],
    ['Social Sciences, not ECON', 2, 'PSCI250,PSYCH101,SOC101'],
    ['ECON 401 or ECON 402', 1, 'ECON401,ECON402'],
  ], 'the required ECON courses use up ECON’s share; a cross-listed course counts under both its codes');
  assert.deepEqual([...x.named].sort(), ['ECON101', 'ECON102', 'GERON201', 'HLTH201'], 'one course under two codes is required, not a choice');
  assert.equal(new Set(x.lists.map((l) => l.id)).size, x.lists.length);
  // With someone's own courses, what's left after them.
  const mine = T.listsOf(E, year, ['h-economics'], new Map([['ECON101', { units: 0.5, row: 0 }], ['ARTS160', { units: 0.5, row: 0 }], ['PHIL145', { units: 0.5, row: 0 }]]));
  assert.deepEqual(mine.lists.map((l) => [l.label, l.left]), [['Humanities', 1], ['Social Sciences', 3], ['ECON 401 or ECON 402', 1]]);
  assert.ok(!mine.named.has('ECON101') && mine.named.has('ECON102'));
  assert.deepEqual(T.listsOf(E, year, ['nope']).lists, []);
  // What the calendar's sentences are called.
  const says = (label, where = 'Required Courses', codes = Array(9).fill('AA101')) => T.labelOf({ kind: 'words', label, where, codes });
  assert.equal(says('Complete 1 course from the following subject codes: ANTH, ECON, PSCI, PSYCH, SDS, SRF, SOC'), '1 course from ANTH, ECON, PSCI, PSYCH, SDS, SRF, SOC');
  assert.equal(says('Complete 1.0 additional unit of ECON courses at the 400-level'), '1.0 unit of ECON courses at the 400-level');
  assert.equal(says('One course from List C', 'Complementary Studies Electives'), 'One course from Complementary Studies List C');
  assert.equal(says('Complete 1.0 unit of courses, in any combination, chosen from the Faculty of Arts, or from the following subject codes: BET, BUS, COMM, STV.'), '1.0 unit from the Faculty of Arts, or BET, BUS, COMM, STV');
  assert.equal(says('Complete 3 additional CS courses chosen from CS340-CS398, CS440-CS489'), '3 CS courses from CS 340–398, CS 440–489');
  assert.equal(says('Complete 1.5 units from the following list.', 'Approved Courses List'), '1.5 units from Approved Courses');
  assert.equal(says('Complete 1.25 units from the following list'), '1.25 units: AA 101, AA 101 and 7 more');
  // The address carries the program with a requirement asked for, and not otherwise.
  const s = { ...F.EMPTY, p: ['h-economics'], y: 2026, need: ['1.s1.0'] };
  assert.equal(F.toQuery(s), '?p=h-economics&y=2026&need=1.s1.0');
  assert.deepEqual(F.fromQuery(F.toQuery(s)), s);
  assert.equal(F.toQuery({ ...s, need: [] }), '');
  assert.ok(!F.active({ ...s, need: [] }) && F.active(s), 'a program picked narrows nothing by itself');
  assert.deepEqual(F.fromQuery('?need=1.s1&p=<b>'), F.EMPTY);
  const r = { key: 'PHIL145', code: 'phil145', text: '', l: '1', f: 'art', d: [0, -1, -1, -1, 0, 50, 0, 0, []] };
  assert.ok(F.matches(r, s, { needs: new Set(['PHIL145']) }) && !F.matches(r, s, { needs: new Set(['SOC101']) }));
});

test('a course at a glance: what it needs, when it meets, how often it runs, what a term is missing', async () => {
  const F = await import('./lib/coursefacts.mjs');
  const rule = (lead, ...codes) => ({ type: 'rule', lead, courses: codes.map((code) => ({ code })) });
  const text = (t) => ({ type: 'text', text: t });
  const group = (lead, ...items) => ({ type: 'group', lead, items });
  const says = (tree, co) => F.needsOf(tree, co).text;
  assert.deepEqual(F.needsOf([]), { kind: 'none', text: 'No prerequisites' });
  assert.deepEqual(F.needsOf([text('Students must be in level 2A or higher')]), { kind: 'level', text: '2A and up' });
  assert.deepEqual(F.needsOf([text('Enrolled in H-Planning')]), { kind: 'plans', text: 'Enrolled in H-Planning' });
  assert.deepEqual(F.needsOf([text('Must have completed the following: 4U Calculus and Vectors')]), { kind: 'words', text: 'Needs 4U Calculus and Vectors' });
  assert.deepEqual(F.needsOf([rule('Must have completed at least 1 of the following:', 'CS136', 'CS146')]), { kind: 'courses', text: 'Needs CS 136 or CS 146' });
  assert.equal(says([group('Complete all of the following', rule('Must have completed at least 1 of the following:', 'MATH235', 'MATH245'), rule('Must have completed the following:', 'STAT231'), text('Students must be in level 3A or higher'))]), 'Needs MATH 235 or MATH 245; STAT 231 · 3A and up');
  assert.equal(says([rule('Must have completed at least 1 of the following:', 'A1', 'A2', 'A3', 'A4')]), 'Needs one of 4 courses');
  assert.equal(says([rule('Earned a minimum grade of 60% in each of the following:', 'MATH136')]), 'Needs MATH 136 at 60%');
  assert.deepEqual(F.needsOf([group('Complete 1 of the following', text('Students must be in level 2A or higher'), rule('Must have completed the following:', 'BET100'))]), { kind: 'level', text: '2A and up, or BET 100' });
  assert.deepEqual(F.needsOf([group('Complete 1 of the following', rule('Must have completed the following:', 'GER102'), text('Must have completed the following: 4U German'))]), { kind: 'courses', text: 'Needs GER 102, or 4U German' });
  // What's taken with it is asked for too: a lab isn't a course with no prerequisites.
  assert.deepEqual(F.needsOf([], [rule('Completed or concurrently enrolled in:', 'PHYS121')]), { kind: 'courses', text: 'With PHYS 121' });
  // Times.
  const sec = (comp, s, meets, x = {}) => ({ comp, sec: s, cap: 50, enrl: 40, meets, ...x });
  const m = (days, start, end) => ({ days, start, end });
  const list = [sec('LEC', '001', [m('TTh', '10:00', '11:20')]), sec('LEC', '002', [m('MW', '11:30', '12:50'), m('F', '13:00', '13:50')]), sec('LEC', '081', [], { loc: 'ONLN ONLINE', enrl: 50, free: 0 }), sec('TUT', '101', [m('M', '08:30', '09:20')])];
  const meets = F.meetings(list);
  assert.deepEqual(meets.map((x) => [x.slots.length, x.on, x.room]), [[1, '', 10], [2, '', 10], [0, 'online', 0]], 'the lectures, not the tutorials');
  assert.equal(F.whenText(meets), 'TTh 10:00–11:20 am, MW 11:30 am–12:50 pm + F 1:00–1:50 pm or online');
  assert.equal(F.whenText(F.meetings([sec('LEC', '001', [], { loc: 'ONLN ONLINE' })])), 'Online');
  // Online at a set time, part online, and past classes, by their number.
  assert.equal(F.whenText(F.meetings([sec('LEC', '001', [m('W', '18:00', '20:50')], { loc: 'ONLN GUELPH' }), sec('LEC', '002', [], { loc: 'ONLN ONLINE' })])), 'W 6:00–8:50 pm or no set time, all online');
  assert.equal(F.whenText(F.meetings([sec('LEC', '001', [m('W', '18:00', '20:50')], { loc: 'ONLN ONLINE' })])), 'W 6:00–8:50 pm online');
  assert.equal(F.whenText(F.meetings([sec('LEC', '001', [m('T', '10:00', '11:50')], { loc: 'ONLN ONLINE' }), sec('LEC', '002', [m('T', '14:00', '15:50')], { loc: 'ONLN ONLINE' })])), 'T 10:00–11:50 am or T 2:00–3:50 pm, all online');
  assert.equal(F.whenText(F.meetings([sec('LEC', '001', [m('T', '10:00', '11:50')], { loc: 'UW U' }), sec('LEC', '002', [m('T', '14:00', '15:50')], { loc: 'ONLN ONLINE' })])), 'T 10:00–11:50 am or T 2:00–3:50 pm online');
  assert.equal(F.whenText(F.meetings([sec('LEC', '001', [m('M', '13:00', '14:20')], { loc: 'BLND ONLINE' }), sec('TUT', '101', [], { loc: 'BLND U' })])), 'M 1:00–2:20 pm part online', 'its tutorial is in person');
  assert.equal(F.whenText(F.meetingsOfRows([['LEC 001', 90, 80, '8:30-9:50 TTh', '', ''], ['LEC 081', 90, 80, '12:00-12:00', '', '']], (sec) => (sec === 'LEC 081' ? 'online' : ''))), 'TTh 8:30–9:50 am or online');
  assert.equal(F.whenText(F.meetingsOfRows([['LEC 081', 90, 80, '', '', '']], () => 'distance')), 'By distance');
  assert.equal(F.whenText(F.meetingsOfRows([['LEC 001', 90, 80, '8:30-9:50 TTh', '', ''], ['LEC 002', 90, 80, '', '', ''], ['LEC 003', 90, 80, '8:30-9:50 TTh', '', '']])), 'TTh 8:30–9:50 am', 'the same time once');
  // How often.
  const known = ['1229', '1231', '1235', '1239', '1241', '1245', '1249', '1251', '1255', '1259', '1261', '1265', '1269'];
  assert.deepEqual(F.rarity('1271', new Set(['1231', '1241', '1251', '1261', '1271']), known), { kind: 'only', text: 'Only in Winter lately' });
  assert.equal(F.rarity('1271', new Set(['1231', '1245', '1261', '1271']), known), null, 'a Spring too');
  assert.equal(F.rarity('1271', new Set(['1241', '1271']), known).text, 'First time since Winter 2024');
  assert.equal(F.rarity('1271', new Set(['1271']), known).text, 'First time on record');
  assert.equal(F.rarity('1271', new Set(['1271']), known.slice(-4)), null, 'too few terms to say');
  const ran = new Map([['CS1', new Set(['1231', '1241', '1251', '1261'])], ['CS2', new Set(['1231', '1241', '1251', '1261', '1271'])], ['CS3', new Set(['1241', '1261'])], ['CS4', new Set(['1231', '1241', '1251'])], ['CS5', new Set(['1231', '1241', '1251'])]]);
  assert.deepEqual(F.missing('1271', ran, known, (c) => c !== 'CS5'), ['CS1', 'CS4'], 'most Winters, not this one, and still in the calendar');
  assert.deepEqual(F.missing('1271', ran, known, (c) => c !== 'CS5', new Set(['CS4'])), ['CS1'], 'nor one that’s running for one student: PSCI 391');
});

test('term pages: addresses, courses, short terms, the page and the index on /timetable/', async () => {
  const T = await import('./lib/termpages.mjs');
  const { termPagePath } = await import('../site/route.js');
  // /2627f/ Fall 2026, /2627w/ Winter 2027, /2627s/ Spring 2027: the academic year, then the term.
  assert.deepEqual(['1269', '1271', '1275', '1019'].map(T.termSlug), ['2627f', '2627w', '2627s', '0102f']);
  assert.deepEqual(['2627f', '2627w', '2627s', '2628w', 'cs135'].map(T.termOfSlug), ['1269', '1271', '1275', null, null]);
  assert.deepEqual(['1269', '1271', '1275'].map(T.shortSlug), ['f26', 'w27', 's27']);
  for (const [typed, to] of [['2627W', '/2627w/'], ['w27', '/2627w/'], ['winter-2027', '/2627w/'], ['Fall2026', '/2627f/'], ['s27', '/2627s/'], ['2628w', null], ['cs135', null], ['2627', null]]) assert.equal(termPagePath(typed), to, typed);
  assert.deepEqual(resolve('/W27', meta), { type: 'redirect', to: '/2627w/' });
  assert.deepEqual(resolve('/explore', meta), { type: 'redirect', to: '/terms/' });
  assert.deepEqual(resolve('/CS135', meta), { type: 'redirect', to: '/cs135/' }, 'courses still go to their pages');
  // A term's courses: its classes, not a course by individual arrangement only; today's sections over saved rows.
  const schedules = new Map([
    ['CS135', { terms: { 1269: [['LEC 001', 300, 280, '10:00-11:20 TTh', '', ''], ['LEC 002', 150, 150, '', '', '']] } }],
    ['CS499T', { terms: { 1269: [['RDG 001', 1, 1, '', 'Lee,Ann', '']] } }],
    ['MATH135', { terms: { 1269: [['LEC 001', 100, 90, '', '', '']], 1265: [['LEC 001', 80, 40, '', '', '']] } }],
  ]);
  const fall = T.termCourses('1269', schedules);
  assert.deepEqual([fall.courses.map((c) => c.code), fall.solo], [['CS135', 'MATH135'], 1]);
  const live = { MATH135: [{ comp: 'LEC', sec: '001', cap: 120, enrl: 30 }, { comp: 'TUT', sec: '101', cap: 120, enrl: 30 }] };
  assert.deepEqual(T.termCourses('1269', schedules, live).courses.find((c) => c.code === 'MATH135').rows, [['LEC 001', 120, 30, '', '', '']], 'the lectures of today’s sections, not the tutorials');
  // A term with under half what its season usually has says so.
  const counts = new Map([['1239', 2400], ['1249', 650], ['1259', 2300], ['1269', 2200], ['1229', 2350], ['1241', 2500]]);
  assert.match(T.shortNote('1249', counts), /^This term’s record is incomplete: 650 courses, where a fall term usually has about 2,300\./);
  assert.equal(T.shortNote('1269', counts), '');
  // Pages: every term with courses, and the rest of the latest one's year, not out yet.
  const have = T.termsWithPages(['1265', '1269']);
  assert.deepEqual([...have].map(([t, x]) => [t, x.soon]), [['1265', false], ['1269', false], ['1271', true], ['1275', true]]);
  // One seat by itself is a student's own arrangement. One seat held with another course's bigger class is that class.
  const seat = (comp, held) => [{ comp, sec: '001', cap: 1, enrl: 1, meets: [], ...(held ? { held } : {}) }];
  const seats = T.termCourses('1269', new Map(), {
    HLTH352: [{ comp: 'LEC', sec: '001', cap: 120, enrl: 90, meets: [], held: ['GERON352 LEC 001'] }],
    GERON352: seat('LEC', ['HLTH352 LEC 001', 'KIN352 LEC 001']),
    PSCI391: seat('RDG'),
    FINE694: seat('RDG', ['VCULT305 LEC 001']),
    VCULT305: seat('LEC', ['FINE694 RDG 001']),
  });
  assert.deepEqual([seats.courses.map((c) => c.code), seats.solo], [['GERON352', 'HLTH352'], 3]);
  const names = { CS135: 'Designing Functional Programs', MATH135: 'Algebra for Honours Mathematics' };
  const facts = (c) =>
    c === 'CS135'
      ? { meets: [{ slots: [[10, 600, 680]], on: '', room: 20, held: true }, { slots: [], on: 'online', room: 0 }], when: 'TTh 10:00–11:20 am or online', needs: { kind: 'none', text: 'No prerequisites' }, flow: { easy: 0.714, liked: 0.9, useful: 0.8, ratings: 1234 }, units: 0.5, lists: 3, often: null, topics: ['A', 'B', 'C', 'D', 'E'] }
      : { meets: [{ slots: [[21, 510, 560]], on: '', room: 10 }], when: 'MWF 8:30–9:20 am', needs: { kind: 'courses', text: 'Needs MATH 100' }, flow: null, units: 0.25, lists: 0, often: { kind: 'only', text: 'Only in Fall lately' }, topics: [] };
  const groups = [{ id: 'arts', name: 'Arts breadth', who: 'Honours Arts', items: [{ id: 'arts-hum', label: 'Humanities', about: '1.0 unit', set: new Set(['CS135']) }, { id: 'arts-soc', label: 'Social Sciences', about: '', set: new Set(['CS135']) }] }];
  const dates = [['Add Period ends', '', '2026-09-22', '2026-09-22', ''], ['Final examinations', 'exam', '2027-04-15', '2027-04-29', '']];
  const page = T.termPage({ term: '1269', courses: fall.courses, solo: fall.solo, have, source: { kind: 'live', asOf: '2026-12-21T15:00:00Z' }, facts, groups, dates, absent: ['CS136'], permission: (c) => (c === 'MATH135' ? 'D' : ''), facultyOf: () => 'mat', titleOf: (c) => names[c], hrefOf: (c, t) => `/${c.toLowerCase()}/#sec-${t}`, subjectName: (s) => ({ CS: 'Computer Science', MATH: 'Mathematics' })[s], subjectHref: (s, y) => `/${String(y).slice(2)}${String(y + 1).slice(2)}/${s.toLowerCase()}/`, builtAt: new Date('2026-12-21T15:00:00Z'), version: 'v1' });
  assert.match(page, /<h1>Fall 2026 Courses<\/h1>/);
  assert.match(page, /<h2 id="tm-rh" tabindex="-1" role="status" data-all="2 courses">2 courses<\/h2>/);
  // What to find first: a course, your program, what's asked for most; the rest behind one line, in reach of a tap.
  const top = page.slice(page.indexOf('class="tm-find"'), page.indexOf('<details class="tf-more tf-all">'));
  assert.deepEqual([...top.matchAll(/data-k="(\w+)"/g)].map((m) => m[1]), ['easy', 'liked', 'useful', 'online', 'nopre', 'open', 'noask']);
  assert.match(page, /<p class="tm-cart" id="tm-cart" hidden><a href="\/timetable\/\?t=1269"><\/a><\/p>/, 'what’s in your timetable, as you go down the list');
  assert.match(page, /Seats as of Dec\.? 21, 2026, from UW Open Data\. Not listed: 1 course arranged for one student\./);
  // A row: when it meets (in one piece), its seats and who they're for, ratings, and what it needs.
  const li = (c) => new RegExp(`<li><a class="cc" href="/${c}/.*?</li>`).exec(page)[0].replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
  assert.equal(li('cs135'), '<li><a class="cc" href="/cs135/#sec-1269">CS 135</a><span class="tm-t">Designing Functional Programs</span><span class="tm-w">TTh 10:00–11:20 am or <i class="onl">Online</i></span><span class="tm-s">20 of 450 open, all reserved<br>Easy 71% · liked 90% <span class="t">(1,234)</span></span><span class="tm-m">No prerequisites · <span class="tm-p">Topics: A; B; C<span class="tm-px">; D; E</span><i> and 2 more</i></span></span></li>');
  assert.equal(li('math135'), '<li><a class="cc" href="/math135/#sec-1269">MATH 135</a><span class="tm-t">Algebra for Honours Mathematics</span><span class="tm-w">MWF 8:30–9:20 am</span><span class="tm-s">10 of 100 open</span><span class="tm-m">Needs MATH 100 · <b>department consent</b> · 0.25 units · Only in Fall lately</span></li>');
  assert.match(page, /TTh\u00a010:00–\u206011:20\u00a0am/, 'a time doesn’t break across lines');
  // Subjects are folded, by faculty; the filters' own data is in the list's order.
  assert.match(page, /<details class="tm-g" id="CS" data-f="mat"><summary><span class="cc">CS<\/span> <span class="tm-sn">Computer Science<\/span> <span class="t">1<\/span><\/summary>/);
  assert.match(page, /<a href="\/2627\/cs\/">CS in the 2026–27 calendar<\/a>/);
  const island = JSON.parse(/<script type="application\/json" id="tm-data">(.*?)<\/script>/.exec(page)[1]);
  assert.deepEqual(island, { t: '1269', live: 1, as: [['arts-hum', 'Humanities'], ['arts-soc', 'Social Sciences']], r: [[2, 71, 90, 80, 1234, 50, 3, 20, [[1, 0, 10, 600, 680], [0, 1]]], [9, -1, -1, -1, 0, 25, 0, 10, [[1, 0, 21, 510, 560]]]] });
  for (const k of ['easy', 'liked', 'useful', 'online', 'open', 'nopre', 'noask', 'only', 'eve', 'off', 'from', 'to', 'as', 'u']) assert.ok(page.includes(`data-k="${k}"`), `a filter for ${k}`);
  assert.ok(!page.includes('data-k="f"'), 'one faculty: nothing to choose');
  assert.equal(page.match(/<span>Exams <b>Apr 15 to Apr 29<\/b><\/span><\/p>/g).length, 2, 'the dates still to come: beside the list, or under it on a phone');
  assert.match(page, /Usually in Fall, not this time<\/span> <span class="t">1<\/span>/);
  assert.match(page, /<a href="\/2526s\/" rel="prev">← Spring 2026<\/a><a href="\/2627w\/" rel="next">Winter 2027 →<\/a>/);
  assert.match(page, /<span><a href="\/2627w\/">Winter<\/a> <span class="t">\(not out yet\)<\/span><\/span>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/uwloo\.ca\/2627f\/">/);
  assert.match(page, /<script type="module" src="\/terms\/app\.js\?v=v1">/);
  const past = T.termPage({ term: '1265', courses: [{ code: 'MATH135', rows: [['LEC 001', 80, 40, '', '', '']] }], have, source: { kind: 'wclasses' }, note: 'x', titleOf: () => '', hrefOf: () => null, subjectName: () => null, builtAt: new Date(), version: 'v1' });
  for (const no of ['data-k="open"', 'data-k="nopre"', 'data-k="easy"', 'data-k="online"', 'id="tm-yours"', 'id="tm-cart"']) assert.ok(!past.includes(no), `a term that’s over, with nothing known of it: no ${no}`);
  assert.ok(!page.includes('id="tm-prog"') && T.termPage({ term: '1269', courses: fall.courses, have, source: { kind: 'live' }, rules: true, titleOf: () => '', hrefOf: () => null, subjectName: () => null, builtAt: new Date(), version: 'v1' }).includes('id="tm-prog"'), '"Your program" where there are rules to read');
  assert.match(past, /<span class="cc">MATH 135<\/span>/, 'a course uwloo has no page for is not a link');
  assert.match(past, /<span class="tm-s">40 of 80 filled<\/span>/);
  const modules = T.termPage({ term: '1269', courses: [{ code: 'ACINTY600', rows: [['OLN 081', 9999, 12, '', '', '']] }], have, source: { kind: 'live' }, titleOf: () => '', hrefOf: () => null, subjectName: () => null, builtAt: new Date(), version: 'v1' });
  assert.match(modules, /12 in it, no limit on seats/, 'Quest’s 9,999 isn’t a number of seats');
  const soon = T.termPage({ term: '1275', courses: [], have, source: null, titleOf: () => '', hrefOf: () => null, subjectName: () => null, builtAt: new Date(), version: 'v1' });
  assert.match(soon, /Not out yet\. This page fills in once Waterloo lists Spring 2027’s classes\./);
  assert.match(soon, /What ran a year before: <a href="\/2526s\/">Spring 2026<\/a>/);
  // The terms' own page, newest year first. The timetable links to its term's list instead of carrying them all.
  const idx = T.termsPage({ have, now: { name: 'Winter 2027', href: '/2627w/' }, builtAt: new Date(), version: 'v1' });
  assert.ok(idx.indexOf('2026–27') < idx.indexOf('2025–26'));
  assert.match(idx, /<li><span class="tm-y">2025–26<\/span> <span class="t">Fall<\/span> <span class="t">Winter<\/span> <span><a href="\/2526s\/">Spring<\/a><\/span><\/li>/);
  assert.match(idx, /<h1>Past Terms<\/h1>/, 'under the name More has for it');
  const { plannerPage } = await import('./lib/planner.mjs');
  const tt = plannerPage({ terms: [{ term: '1269', name: 'Fall 2026', asOf: null, from: '2026-09-09', courses: 1 }], builtAt: new Date(), version: 'v1' });
  assert.match(tt, /<h1><span id="pl-name">Fall 2026<\/span> Timetable<\/h1>/);
  assert.match(tt, /<a id="pl-pick" href="\/2627f\/">/);
  assert.match(tt, /<details class="pl-prefs">\n  <summary>Preferences/, 'folded, with what’s set on its line, so the week comes first');
  assert.ok(tt.indexOf('id="pl-chips"') < tt.indexOf('pl-prefs') && !tt.includes('id="terms"'));
});

test('requisites: the calendar’s tree in the words ucalendar and UW Flow use, with nothing left out', async () => {
  const { needsLine, readNeeds, renderNeeds } = await import('./lib/requisites.mjs');
  const known = new Set(['CS115', 'CS116', 'CS135', 'CS136', 'CS138', 'MATH135', 'MATH145']);
  const rule = (lead, ...codes) => ({ type: 'rule', lead, courses: codes.map((code) => ({ code, title: `${code}’s title`, units: '0.50' })) });
  const group = (lead, ...items) => ({ type: 'group', lead, items });
  const text = (t) => ({ type: 'text', text: t });
  const say = (html) => html.replace(/<li>/g, '• ').replace(/<\/li>|<\/ul>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const needs = (tree, opts) => say(renderNeeds(tree, known, '', opts));
  // One of, all of, a grade, a year of study; a subject said once in a run of its courses.
  assert.equal(needs([rule('Must have completed at least 1 of the following:', 'CS116', 'CS136', 'CS138')]), 'One of CS 116, 136, 138');
  assert.equal(needs([rule('Must have completed at least 1 of the following:', 'MATH135', 'MATH145')]), 'MATH 135 or 145');
  assert.equal(needs([rule('Must have completed the following:', 'CS116', 'MATH135')]), 'CS 116 and MATH 135');
  assert.equal(needs([rule('Must have completed at least 1 of the following:', 'CS116')]), 'CS 116', 'one of one is that one');
  assert.equal(needs([rule('Earned a minimum grade of 60% in each of the following:', 'MATH135')]), 'At least 60% in MATH 135');
  assert.equal(needs([rule('Must have completed at least 2 of the following:', 'CS115', 'CS116', 'CS135')]), 'Two of CS 115, 116, 135');
  assert.equal(needs([text('Students must be in level 3A or higher')]), 'Level at least 3A');
  // Each thing you need is a line; a choice between more than courses is a short list; lists of the same kind are one.
  const cs136 = [group('Complete 1 of the following', rule('Must have completed at least 1 of the following:', 'CS138'), rule('Earned a minimum grade of 70% in each of the following:', 'CS116'), rule('Earned a minimum grade of 60% in each of the following:', 'CS135'))];
  assert.equal(needs([group('Complete all of the following', ...cs136, text('Enrolled in an Honours Mathematics program'))]), '• One of these:• CS 138 • At least 70% in CS 116 • At least 60% in CS 135 • Enrolled in an Honours Mathematics program');
  assert.equal(say(needsLine(cs136, known, '')), 'CS 138, at least 70% in CS 116 or at least 60% in CS 135');
  assert.equal(needs([group('Complete 1 of the following', rule('Must have completed the following:', 'CS115'), rule('Must have completed at least 1 of the following:', 'CS116', 'CS135'))]), 'One of CS 115, 116, 135');
  assert.equal(say(needsLine([group('Complete 1 of the following', group('Complete all of the following', rule('Must have completed the following:', 'CS136'), rule('Must have completed at least 1 of the following:', 'MATH135', 'MATH145')), text('Enrolled in H-Software Engineering'))], known, '')), '(CS 136, and MATH 135 or 145) or enrolled in H-Software Engineering');
  // Antirequisites come in two rules, the second for codes that stopped running: one list. The words before a list that
  // the heading already says go; a sentence that says more stays.
  const anti = [group('Complete all of the following', rule('Not completed nor concurrently enrolled in any of the following:', 'CS115', 'CS116'), rule('Not completed any of the following:', 'PHYS236'))];
  assert.equal(needs(anti, { anti: true }), 'CS 115, 116, PHYS 236');
  assert.equal(needs([text('Not completed nor concurrently enrolled in: All 200-level CS courses')], { anti: true }), 'All 200-level CS courses');
  assert.equal(needs([text('Not open to students enrolled in Faculty of Mathematics programs')], { anti: true }), 'Not open to students enrolled in Faculty of Mathematics programs');
  // "Or taken at the same time" goes without saying under Corequisites, and is said under Prerequisites.
  const same = [rule('Completed or concurrently enrolled in:', 'CS136')];
  assert.equal(needs(same, { coreq: true }), 'CS 136');
  assert.equal(needs(same), 'CS 136 (or taken at the same time)');
  // A link says its whole name to a screen reader and its course's title on hover; one without a page is said in full.
  const html = renderNeeds([rule('Must have completed at least 1 of the following:', 'CS115', 'CS116', 'CS999')], known, '');
  assert.match(html, /<a class="cc" href="\/cs116\/" aria-label="CS 116" title="CS116’s title">116<\/a>, <span class="cc gone"[^>]*>CS 999<\/span>/);
  // A sentence nobody taught it is printed as it is, with its courses.
  assert.equal(needs([rule('Taken alongside:', 'CS115', 'CS116')]), 'Taken alongside: CS 115, 116');
  assert.equal(readNeeds(null), null);
  assert.equal(renderNeeds(null, known, ''), '');
});

test('course pages: what people ask first comes first', async () => {
  const R = await import('./lib/render.mjs');
  const sec = (term, open, prelim = false) => ({ term, open, prelim, topics: [], notes: [], read: null, list: [{ comp: 'LEC', sec: '001', cls: 1, cap: 100, enrl: 40, meets: [] }, { comp: 'TUT', sec: '101', cls: 2, cap: 50, enrl: 20, meets: [] }] });
  const anti = [{ type: 'rule', lead: 'Not completed nor concurrently enrolled in any of the following:', courses: [{ code: 'CS137', title: '', units: null }] }];
  const base = {
    course: { code: 'CS136', subject: 'CS', number: '136', subjectName: 'Computer Science', title: 'Elementary Algorithm Design', units: 0.5, crossListed: ['SE136'], prereq: null, antireq: anti, coreq: null, description: 'About it.', notesHtml: '' },
    cat: { level: 'ug', label: '2026–27', status: 'current', pageUrl: 'https://x/' }, known: new Set(['CS137', 'CS240', 'CS246', 'STAT206']), faculty: 'mat', curTerm: '1269', subjectHref: '/2627/cs/',
    leadsTo: ['CS240', 'CS246', 'STAT206'].map((code) => ({ code, title: `${code} title` })), history: { ug: [], grad: [], old: [] }, strip: null, hint: null, builtAt: new Date('2026-12-22'), version: 'v', repo: 'u/r',
    rating: '<p class="rate">RATED</p>', uwflow: '<section class="uwflow">REVIEWS</section>', reddit: '<section class="reddit">THREADS</section>', counts: '<section>COUNTS</section>',
    changeTag: { parts: ['anti'], text: 'changed in 2026–27', href: '/changes/2627/#CS136' },
  };
  const page = R.coursePage({ ...base, sectionsByTerm: [sec('1269', false), sec('1271', true), sec('1275', false, true)] });
  const order = ['RATED', 'About it.', 'id="pre-h"', 'id="anti-h"', 'In the calendar’s own words', 'id="leads-h"', 'id="sec-1271"', 'id="sec-1269"', 'COUNTS', 'REVIEWS', 'THREADS', 'Ask for it to come down'].map((x) => page.indexOf(x));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || order[i - 1] < x)), `in the order people ask: ${order}`);
  assert.match(page, /<p class="facts">0\.50 units <span aria-hidden="true">·<\/span> <b class="fac">Mathematics<\/b> <span aria-hidden="true">·<\/span> <a href="\/2627\/cs\/">Computer Science<\/a>[^\n]*also SE 136<\/p>/);
  // Between the courses either side of it, the subject, at this course.
  const between = R.coursePage({ ...base, subjectHref: '/2627/cs/#CS136', beside: { prev: 'CS135', next: 'CS137' }, sectionsByTerm: [] });
  assert.match(between, /<nav class="beside" aria-label="CS courses"><a href="\/cs135\/" rel="prev">← 135<\/a><a class="up" href="\/2627\/cs\/#CS136">Computer Science<\/a><a href="\/cs137\/" rel="next">137 →<\/a><\/nav>\n<header class="course-head">/);
  assert.match(between, /<b class="fac">Mathematics<\/b>[^\n]*also SE 136<\/p>/, 'said once');
  assert.doesNotMatch(between, /<p class="facts">[^\n]*Computer Science/);
  assert.match(R.coursePage({ ...base, beside: { prev: null, next: 'CS137' }, sectionsByTerm: [] }), /aria-label="CS courses"><a class="up"/, 'the first has none before it');
  // The term you can get into is open; one that's over, or isn't out yet, waits under its heading.
  assert.match(page, /<section aria-labelledby="sec-1271">\s*<h2 id="sec-1271">Winter 2027 sections<\/h2>/);
  assert.match(page, /<details class="fold"><summary><h2 id="sec-1269">Fall 2026 sections<\/h2> <span class="t">1 lecture, 1 tutorial<\/span><\/summary>/);
  assert.match(page, /<details class="fold"><summary><h2 id="sec-1275">Spring 2027 sections <span class="t">preliminary<\/span><\/h2>/);
  // With none to get into, the one that's on.
  assert.match(R.coursePage({ ...base, sectionsByTerm: [sec('1269', false), sec('1275', false, true)] }), /<section aria-labelledby="sec-1269">\s*<h2 id="sec-1269">/);
  // What changed this year is said beside the part that did, and stays out of the contents.
  assert.match(page, /<h2 id="anti-h">Antirequisites <a class="chg-tag" href="\/changes\/2627\/#CS136">changed in 2026–27<\/a><\/h2>/);
  assert.match(page, /<li><a href="#anti-h">Antirequisites<\/a><\/li>/);
  // Leads to, a run for each subject, the course's own first.
  assert.match(page, /<p class="leads"><span><a class="cc" href="\/cs240\/" title="CS240 title">CS 240<\/a>, <a class="cc" href="\/cs246\/" aria-label="CS 246" title="CS246 title">246<\/a><\/span> <span><a class="cc" href="\/stat206\/"/);
  assert.equal(page.match(/Ask for it to come down/g).length, 1, 'one way to have something taken down, not one beside every item');
  assert.match(page, /issues\/new\?title=Take%20down%20from%20uwloo\.ca%2Fcs136%2F/);
});

test('subject pages: an entry the way ucalendar printed it, courses before everything else', async () => {
  const R = await import('./lib/render.mjs');
  const c = (number, more = {}) => ({ code: `CS${number}`, subject: 'CS', number, subjectName: 'Computer Science', title: `T${number}`, units: 0.5, crossListed: [], prereq: null, antireq: null, coreq: null, description: 'D.', notesHtml: '', pid: 'p', ...more });
  const courses = ['100', '105', '106', '114', '115', '116', '135', '136', '200', '230', '231', '234', '240', '241', '245'].map((n) => c(n));
  courses[7].prereq = [{ type: 'rule', lead: 'Must have completed at least 1 of the following:', courses: ['CS115', 'CS116', 'CS135'].map((code) => ({ code, title: '', units: null })) }];
  const cat = { level: 'ug', label: '2026–27', start: 2026, yearCode: '2627', status: 'current', pageUrl: 'x' };
  const p = { cat, catalogs: [cat], gradCat: null, gradCatalogs: [], subject: 'CS', subjectName: 'Computer Science', ugCourses: courses, gradCourses: [], known: new Set(courses.map((x) => x.code)), faculty: 'mat', plans: [{ p: { slug: 'x', name: 'X', type: 'Minor' }, named: 2, words: [] }], runs: (code) => (code === 'CS136' ? 'Fall, Winter' : ''), term: { name: 'Winter 2027', href: '/2627w/' }, builtAt: new Date(), version: 'v' };
  const page = R.yearSubjectPage(p);
  assert.match(page, /<section class="entry" id="CS136">\s*<h2><a class="cc" href="\/cs136\/">CS 136<\/a> <span>T136<\/span><span class="u">0\.50 units · Fall, Winter<\/span><\/h2>\s*<p>D\.<\/p>\s*<p class="rl"><b>Prereq:<\/b> One of <a class="cc" href="\/cs115\/">CS 115<\/a>, <a[^>]*>116<\/a>, <a[^>]*>135<\/a><\/p>\s*<\/section>/);
  assert.match(page, /<nav class="nums" aria-label="Course numbers"><p><a class="nh" href="#CS100">100s<\/a><a href="#CS100">100<\/a>/, 'a line for each hundred, which a phone shows alone');
  assert.ok(page.indexOf('id="CS100"') < page.indexOf('id="sp-h"'), 'the courses first');
  assert.match(page, /<p class="also"><a href="\/2627w\/#CS">In Winter 2027<\/a> <a href="#sp-h">1 program built on CS<\/a><\/p>/);
  // A calendar that's over keeps its own entry's link: the course's page shows this year's.
  assert.match(R.yearSubjectPage({ ...p, cat: { ...cat, status: 'past' }, term: null }), /<p class="entry-links"><a href="[^"]*">2026–27 entry<\/a>/);
  assert.match(R.numsNav('', courses.slice(0, 4)), /<nav class="nums few"/, 'a few courses: their numbers, on a phone too');
});

test('a long list’s own box is the same on every page that has one', async () => {
  const { finder, jumpTo } = await import('./lib/layout.mjs');
  assert.match(finder('.plist li', '.pgroup', 'economics…'), /<input id="pf" type="search" placeholder="economics…"[^>]* data-find="\.plist li" data-groups="\.pgroup">/);
  assert.equal(jumpTo('Faculties', [['a', 'Arts', 3]]), '', 'one group: nowhere to jump');
  assert.match(jumpTo('Faculties', [['a', 'Arts', 3], ['b', 'Math', 2]]), /<nav class="jumps" aria-label="Faculties"><a href="#a">Arts <span class="t">3<\/span><\/a><a href="#b">/);
  const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.match(app, /document\.querySelector\('input\[data-find\]'\)/, 'app.js does the narrowing, for all of them');
});

test('year pages: a subject’s counts sit under its name', () => {
  const css = readFileSync(new URL('../site/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.cols li \{[^}]*grid-template-columns: 5rem minmax\(0, 1fr\);/, 'two columns: beside the name, the counts squeezed it to a letter a line');
  assert.match(css, /\.cols li \.count \{ grid-column: 2;/);
});

test('archive programs: the plans that came out larger than the calendar says, read from their saved pages', async () => {
  const { archivePrograms } = await import('./lib/archiveprograms.mjs');
  const { evaluate } = await import('../site/pathways/engine.js');
  const subjects = new Map([
    ['anthropology', 'ANTH'], ['classical studies', 'CLAS'], ['english', 'ENGL'], ['fine arts', 'FINE'], ['german', 'GER'], ['history', 'HIST'], ['music', 'MUSIC'],
    ['political science', 'PSCI'], ['religious studies', 'RS'], ['gender and social justice', 'GSJ'], ['physics', 'PHYS'], ['geography', 'GEOG'],
  ]);
  const faculty = { ACTSC: 'mat', AMATH: 'mat', CO: 'mat', CS: 'mat', MATH: 'mat', PMATH: 'mat', STAT: 'mat' };
  // Calendar year → the plan's address (or its name) → the courses it asks for.
  const want = {
    2019: {
      'biomechanics-option': 7, 'management-sciences-option': 6, 'mathematics-option': 6, 'mechatronics-option': 16, 'software-engineering-option': 16, 'statistics-option': 7, 'water-resources-option': 7,
      'computer-option-for-systems-design-engineering-students': 6, 'gerontology-minor': 10, 'rehabilitation-sciences-minor': 10, 'music-minor': 10, 'mathematics-minor': 10, 'physics-minor': 10,
      'h-french': 16, 'h-german': 16, 'h-history': 16, 'h-political-science': 16, 'h-computer-engineering': 49, 'h-electrical-engineering': 49, 'h-mechatronics-engineering': 45, 'h-geological-engineering': 44,
      'h-therapeutic-recreation': 40, 'h-geography-and-aviation': 40, 'h-planning': 40, 'h-statistics': 18, 'h-pure-mathematics': 13, 'h-actuarial-science': 23, 'h-biology': 46, 'h-science': 42,
    },
    2020: {
      'Building Structures Specialization': 5, 'Transportation Specialization': 4, 'Hydrology Specialization': 4, 'Soil, Rock and Structures Specialization': 4, 'mechatronics-option': 16, 'management-sciences-option': 6,
      'tourism-minor': 8, 'parks-minor': 8, 'h-architectural-engineering': 48, 'h-computer-engineering': 50, 'h-systems-design-engineering': 44, 'h-therapeutic-recreation': 40, 'h-geomatics': 40, 'h-planning': 40,
      'h-biology': 46, 'h-physics': 48, 'h-statistics': 18, 'jh-geography-and-environmental-management': 18,
    },
    2021: {
      'biomechanics-option': 7, 'environmental-engineering-option': 7, 'life-sciences-option': 7, 'physical-sciences-option': 7, 'management-sciences-option': 6, 'statistics-option': 7,
      'urban-studies-minor': 10, 'german-minor': 8, 'italian-studies-minor': 8, 'jewish-studies-minor': 8, 'digital-arts-communication-minor': 8, 'fine-arts-studio-minor': 8,
      'management-studies-minor': 8, 'church-music-and-worship-minor': 8, 'english-minor': 8, 'history-minor': 8, 'applied-mathematics-minor': 8, 'computer-science-minor': 9, 'pure-mathematics-minor': 9,
      'h-english-literature': 16, 'h-political-science': 16, 'h-gender-and-social-justice': 16, 'Financial Markets Specialization': 6,
      'Building Structures Specialization': 5, 'Transportation Specialization': 4, 'Hydrology Specialization': 4, 'h-computer-engineering': 50, 'h-systems-design-engineering': 44, 'h-biomedical-engineering': 47,
      'h-geography-and-aviation': 40, 'h-recreation-and-sport-business': 40, 'h-statistics': 18, 'h-biology': 46, 'h-actuarial-science': 23, 'h-mathematical-studies': 20, 'Bachelor of Mathematics Degree Requirements': 12,
    },
    2023: {
      'artificial-intelligence-engineering-option': 6, 'environmental-engineering-option': 7, 'Medical Artificial Intelligence Specialization': 6, 'management-sciences-option': 6, 'statistics-option': 7,
      'physics-minor': 10, 'astrophysics-minor': 10, 'business-option': 8, 'human-rights-minor': 8, 'Building Structures Specialization': 5, 'Structural Specialization': 5,
      'h-systems-design-engineering': 44, 'h-health-sciences': 42, 'h-geography-and-environmental-management': 40, 'jh-geography-and-environmental-management': 18, 'Bachelor of Mathematics Degree Requirements': 12,
    },
  };
  const years = new Map((await archiveYears()).map((x) => [String(x.year), x.pages]));
  for (const [y, plans] of Object.entries(want)) {
    const list = archivePrograms(years.get(y), { subjects });
    const find = (x) => list.find((p) => p.s === x) ?? list.find((p) => p.n.startsWith(x));
    const got = Object.fromEntries(Object.keys(plans).map((x) => [x, find(x) ? evaluate(find(x), new Map(), { faculty }).need : null]));
    assert.deepEqual(got, plans, y);
  }
});

test('archive programs: 2019–20 and 2020–21’s pages, laid out as 2021–22’s', async () => {
  const { olderPages } = await import('./lib/archiveolder.mjs');
  const { LAYOUTS } = await import('./lib/archivelayouts.mjs');
  const { archivePrograms } = await import('./lib/archiveprograms.mjs');
  const { gunzipSync } = await import('node:zlib');
  const used = new Set();
  const read = (y) => olderPages(JSON.parse(gunzipSync(readFileSync(new URL(`../data/archive-programs/${y}.json.gz`, import.meta.url)))).pages, used);
  const a = archivePrograms(read('2019-2020'));
  const b = archivePrograms(read('2020-2021'));
  assert.equal(used.size, LAYOUTS.length, 'every layout still finds the lines it lays out');
  assert.ok(a.length > 370 && b.length > 375, `${a.length} and ${b.length} plans`);
  // One page of 2019–20 is two majors, by a column of its tables.
  const has = (p, c) => JSON.stringify(p.req).includes(`"${c}"`);
  const ce = a.find((p) => p.s === 'h-computer-engineering');
  const ee = a.find((p) => p.s === 'h-electrical-engineering');
  assert.ok(ce && ee && ce.src !== ee.src);
  assert.deepEqual([has(ce, 'ECE327'), has(ee, 'ECE375')], [true, true]);
  // A page of several plans is a plan each: the Environment specializations, by major.
  assert.ok(['geomatics', 'geography-and-aviation'].every((x) => a.some((p) => p.s === `${x}-climate-change-and-environment-specialization`)));
  // Every plan asks for something, but for the certificate in experiential education.
  const asks = (n) => (n.g ? n.i.some(asks) : n.r ? n.r === 'all' || n.r === 'n' : !n.info);
  const any = (x) => x.r.some(asks) || (x.l ?? []).some(any);
  assert.deepEqual([...a, ...b].filter((p) => !p.req.some(any)).map((p) => p.s), []);
});

test('archive programs: the Faculty of Science’s counts, in units with levels and conditions', async () => {
  const { lineNodes, listNodes, finishRules, wordsRule } = await import('./lib/archiveprograms.mjs');
  const { SCIENCE, levelOf } = await import('./lib/archivecounts.mjs');
  const { parseHtml } = await import('./lib/requisites.mjs');
  const list = (html) => finishRules(listNodes(parseHtml(html).children[0]));
  const li = (own, ...under) => `<ul><li>${own}<ul>${under.map((x) => `<li>${x}</li>`).join('')}</ul></li></ul>`;
  const short = (n) => [n.u ?? n.nc ?? n.r ?? n.g ?? n.t, n.subj?.join() ?? '', n.min ?? 0, n.max ?? 0];
  // Levels: "or higher" is open, a level alone is that one (400 is the top).
  assert.deepEqual(['at the 300- or 400-level', '100- or 200-level', '200-level or higher', 'at the 200-level', '400-level', '200-, 300-, or 400-level', '300 or 400-level'].map((t) => Object.values(levelOf(t))), [[3], [1, 2], [2], [2, 2], [4], [2], [3]]);
  assert.deepEqual(short(wordsRule('2.0 PSYCH elective units at the 300- or 400-level')), [2, 'PSYCH', 3, 0]);
  assert.deepEqual(short(wordsRule('1.5 Science elective units, 300-level or higher')), [1.5, SCIENCE.join(), 3, 0]);
  assert.deepEqual(short(wordsRule('0.5 CHEM elective unit at 200-level')), [0.5, 'CHEM', 2, 2]);
  assert.equal(wordsRule('0.5 CHEM lab unit, 200-level or higher').lb, 1);
  // Part of a count at a level (al), which isn't the count's level.
  assert.deepEqual([wordsRule('3.0 CHEM lecture units, with a minimum of 1.0 unit at the 300-level or higher').al, wordsRule('four additional GRK and/or LAT courses, including one at the 300-level')].map((x) => x.subj ?? x), [{ u: 1, min: 3 }, ['GRK', 'LAT']]);
  assert.deepEqual(short(wordsRule('four additional GRK and/or LAT courses, including one at the 300-level')).slice(2), [0, 0]);
  // Conditions on lines of their own: levels that add up to the count are a rule each, part of it goes with the count,
  // the rest are shown.
  assert.deepEqual(list(li('7.0 BIOL elective units with the following conditions:', '3.0 units at a 100- or 200-level', '3.5 units at a 300- or 400-level', '0.5 unit at a 400-level')).map(short), [[3, 'BIOL', 1, 2], [3.5, 'BIOL', 3, 0], [0.5, 'BIOL', 4, 0]]);
  const bio = list(li('5.5 BIOL units 300-level or higher with the following condition:', '2.5 units must be 400-level'));
  assert.deepEqual([bio.length, bio[0].u, bio[0].min, bio[0].al], [1, 5.5, 3, { u: 2.5, min: 4 }]);
  const psych = list(li('5.25 Science elective units that include:', 'no more than 2.0 SCI units', 'at least 2.0 units at the 300- or 400-level, exclusive of SCI units'));
  // (The level without SCI units, which the line says, and the most of them that count.)
  assert.deepEqual(psych.map((n) => [n.u, n.al, n.info, n.cp]), [[5.25, { u: 2, min: 3, nos: ['SCI'] }, undefined, [{ u: 2, subj: ['SCI'] }]], [undefined, undefined, 1, undefined]]);
  const eco = list(li('1.5 BIOL units from: BIOL 309, BIOL 310, BIOL 312, BIOL 450', '0.5 BIOL unit must be at 400-level'));
  assert.deepEqual([eco[0].u, eco[0].pl, eco[0].al, eco[1].r, eco[1].c.length], [1.5, 1, { u: 0.5, min: 4 }, 'list', 4]);
  // Science and Business: a first-year pair and levels, and a total over them apart from the courses required by name.
  const sb = list(`<ul><li>1.5 CHEM units: CHEM 120, CHEM 120L</li>${li('8.0 Science elective units that include:', 'One of the following:<ul><li>1.0 unit of 100- or 200-level BIOL courses, exclusive of BIOL 225 and BIOL 280</li><li>PHYS 111, PHYS 111L, PHYS 112, PHYS 112L</li></ul>', 'A minimum of 3.0 units at a 200-level or higher', 'A maximum of 1.0 lab unit').slice(4, -5)}</ul>`);
  const total = sb.find((n) => n.ov);
  assert.deepEqual([total.u, total.no, 'apart' in total], [8, ['CHEM120', 'CHEM120L'], false]);
  assert.deepEqual(sb.find((n) => n.g).i[0].no, ['BIOL225', 'BIOL280']);
  assert.deepEqual(short(sb.find((n) => n.u === 3)), [3, SCIENCE.join(), 2, 0]);
  // From the list of program electives (Chemistry): the list, not any CHEM course; and what its restrictions leave.
  assert.deepEqual((({ u, pl, subj, al }) => [u, pl, subj, al])(wordsRule('3.0 CHEM units from the list of program electives with a minimum of 2.0 lecture units from 400-level courses')), [3, 1, undefined, { u: 2, min: 4 }]);
  const chem = list(li('6.5 CHEM units from the list of program electives with the following additional restrictions:', '1.0 unit chosen from CHEM 224L, CHEM 310L, CHEM 350L, CHEM 360L', 'CHEM 494A and CHEM 494B, or 1.0 unit from the list of program electives, of which a minimum of 0.5 unit must be CHEM 224L or CHEM 310L', 'a minimum of 1.5 units chosen from CHEM 310, CHEM 313, CHEM 323, CHEM 350, and CHEM 360, with a minimum of 0.5 unit chosen from CHEM 310 and CHEM 313', 'a minimum of 2.0 units from 400-level lecture courses'));
  assert.deepEqual(chem.map((n) => n.u ?? n.n ?? 'info'), ['info', 2, 1, 3, 'info', 2, 1]);
  assert.deepEqual(chem[2].i[1].pl, 1);
  // A course with its lab is one choice; quarter-unit labs make it units, not courses.
  assert.deepEqual(lineNodes('0.5 unit chosen from: (PHYS 224 and PHYS 224L), PHYS 225, PHYS 233')[0].i.map((n) => n.r), ['all', 'n']);
  assert.deepEqual(lineNodes('0.75 PHYS unit chosen from: PHYS 111 and PHYS 111L or PHYS 121 and PHYS 121L')[0].i.map((n) => n.c), [['PHYS111', 'PHYS111L'], ['PHYS121', 'PHYS121L']]);
  assert.deepEqual(lineNodes('1.25 CHEM units chosen from: CHEM 200, CHEM 220L, CHEM 224L, CHEM 265L').map((n) => n.u ?? n.r), [1.25, 'list']);
  assert.deepEqual(lineNodes('CHEM 120 or CHEM 121, CHEM 120L or CHEM 121L, CHEM 123 or CHEM 125, and CHEM 123L or CHEM 125L').map((n) => [n.r, n.n]), [['n', 1], ['n', 1], ['n', 1], ['n', 1]]);
  // A program elective of the counts beside it, and co-op's own courses left out.
  const near = finishRules([...lineNodes('2.0 BIOL electives chosen from: BIOL 341, BIOL 345, BIOL 431, BIOL 433, BIOL 441, BIOL 442, BIOL 444, BIOL 483'), ...lineNodes('1.0 additional elective unit from the BIOL and/or program elective lists')]);
  assert.equal(near[1].cs.length, 8);
  assert.deepEqual(listNodes(parseHtml('<ul><li>Co-operative program requirements (where applicable) include:<ul><li>PD 1, PD 11, and two other PD courses.</li></ul></li></ul>').children[0]), []);
  // Any course, and any course at a level.
  assert.deepEqual(['5.5 elective units', '3.5 elective lecture course units', '2.0 elective units; must be 0.5 unit lecture courses', 'Four electives (2.0 units)', '4.5 units: Elective at the 300- or 400-level', 'Three additional courses (1.5 units).'].map((t) => [wordsRule(t).any, wordsRule(t).min ?? 0]), [[1, 0], [1, 0], [1, 0], [1, 0], [1, 3], [1, 0]]);
});

test('archive programs: what a page’s notes ask for, where its terms only point there', async () => {
  const { fromNotes } = await import('./lib/archivecounts.mjs');
  const plan = (...r) => ({ s: 'x', t: 'Major', req: [{ h: 'Year Three', r, l: [] }] });
  const lines = (...xs) => xs.map((x) => (/^# /.test(x) ? [0, x.slice(2), 1] : [0, x]));
  // Geography and Environmental Management: the note's GEOG units, and the terms' line only says when.
  const geog = plan({ t: '4.5 units to fulfil degree requirements', u: 4.5 });
  assert.ok(fromNotes(geog, lines('Year Three and Year Four Requirements', 'Minimum of 4.5 units of GEOG courses:', '1.0 unit at or above 200-level', '1.0 unit at or above 300-level', '2.5 units at 400-level', 'Minimum units at or above 200-level: 13.5 units')));
  assert.deepEqual(geog.req.map((x) => x.r.map((n) => n.info ?? [n.u, n.subj[0], n.min])), [[1], [[1, 'GEOG', 2], [1, 'GEOG', 3], [2.5, 'GEOG', 4]]]);
  // Software Engineering: the lists ask for eight of the ten electives, so a term's "Three Electives" asks for none.
  const se = plan({ t: 'Three Electives', nc: 3 });
  fromNotes(se, lines('There are 10 electives. These electives must include three Advanced Technical Electives, two Science Course Electives, and three Linkage Electives. For their remaining two electives, students may choose to take additional courses from the elective lists above or any other 0.5 credit course(s) for which they meet the requisites. Advanced Technical Electives may not be taken before the 3A term.'));
  assert.deepEqual([se.req[0].r[0].info, se.req[1].r[0].nc, se.req[1].r[0].any], [1, 2, 1]);
  // Management Engineering: nine in all, six of them from List I and one from List A.
  const mgte = { ...plan({ t: 'Four Electives', nc: 4 }), req: [{ h: '4B Term', r: [{ t: 'Four Electives', nc: 4 }] }, { h: 'Rules Restricting Choice of the Nine Elective Courses', r: [{ t: 'RULE 1. At least six of the nine electives must be from List I.', nc: 6, pl: 1 }, { t: 'RULE 2. At least one of the nine electives must be from List A of the Complementary Studies Requirements', nc: 1, pl: 1 }] }] };
  fromNotes(mgte, lines('RULE 1. At least six of the nine electives must be from List I.', 'RULE 2. At least one of the nine electives must be from List A of the Complementary Studies Requirements'));
  assert.deepEqual(mgte.req.map((x) => x.r.map((n) => (n.info ? 0 : n.nc))), [[0], [6, 0, 2]]);
  // Global Business and Digital Arts' languages; Knowledge Integration's breadth, an area a section.
  const gbda = plan({ t: 'Two language courses', nc: 2 });
  fromNotes(gbda, lines('The second language course must be chosen from any of the following participating subjects: CHINA, FR, GER, and SPAN. Taking two courses in the same language is recommended.'));
  assert.deepEqual(gbda.req[0].r[0].subj, ['CHINA', 'FR', 'GER', 'SPAN']);
  const ki = plan({ r: 'all', c: ['INTEG120'] });
  fromNotes(ki, lines('# †Breadth Course Requirements', 'Knowledge Integration (KI) students have significant flexibility.', '# Languages:', 'One 100-level or 200-level ENGL course (0.5 unit).', 'Two courses (1.0 unit) in the same second language (e.g., FR 151/FR 152 Basic French, etc.).', '# Mathematics:', 'Two mathematics courses (1.0 unit).', '# Computer Science:', 'Students must take at least one course (0.5 unit) in computer science from the approved list.', '# Ethics:', 'One ethics course (0.5 unit).', '# Year One', 'Two electives'));
  assert.deepEqual(ki.req.map((x) => `${x.h} ${x.r.map((n) => n.nc ?? n.r).join('+')}`), ['Languages 1+2', 'Mathematics 2', 'Computer Science 1', 'Ethics 1', 'Year Three all']);
  // The Entrepreneurship Option's three electives.
  const ent = plan({ r: 'all', c: ['BET100', 'BET320', 'BET340'] });
  fromNotes(ent, lines('The Option requires students to complete six courses. Three of those courses are required, and three are electives.', '# Electives', 'Any other BET courses', 'Up to two technical courses in an area related to the milestone requirement, as approved by the option co-ordinator', '# Entrepreneurial Milestone Requirement'));
  assert.deepEqual(ent.req[1].r.map((n) => n.nc ?? n.info), [3, 1, 1]);
  assert.equal(fromNotes(plan({ t: 'x', nc: 1 }), lines('Nothing here.')), false);
});

test('pathways: what a degree leaves to electives is counted in units', async () => {
  const E = await import('../site/pathways/engine.js');
  // Four quarter-unit labs are 1.0 unit of the 15.0, not 2.0; a 1.0-unit course is two.
  const courses = { A101: ['x', 0.5], A101L: ['x', 0.25], A102L: ['x', 0.25], A103L: ['x', 0.25], A104L: ['x', 0.25], A200: ['x', 1] };
  const plan = (...c) => ({ s: 'x', n: 'X', t: 'Major', tu: 15, req: [{ h: 'R', r: [{ r: 'all', c }], l: [] }] });
  const left = (p) => E.evaluate(p, new Map(), { courses }).rows.find((r) => r.free)?.want;
  assert.equal(left(plan('A101', 'A101L', 'A102L', 'A103L', 'A104L')), 27);
  assert.equal(left(plan('A200')), 28);
});

test('pathways: plans of 2021–24 that were named after a heading keep their place in someone’s plans', async () => {
  const { archivePrograms } = await import('./lib/archiveprograms.mjs');
  const app = readFileSync(new URL('../site/pathways/app.js', import.meta.url), 'utf8');
  const map = new Function(`return ${/const RENAMED = (\{[\s\S]*?\n\});/.exec(app)[1]}`)();
  const slugs = new Set();
  // The later calendars' names for the ones that take them from there.
  const later = [['h-computing-and-financial-management', 'Major', 'Computing and Financial Management (Bachelor of Computing and Financial Management - Honours)'], ['ms-business-specialization', 'Specialization', 'Business Specialization (Mathematical Studies)'], ['optometry', 'Major', 'Optometry (Doctor of Optometry - Honours)'], ['rehabilitation-sciences-specialization', 'Specialization', 'Rehabilitation Sciences Specialization (Kinesiology)'],
    ...['Artificial Intelligence', 'Bioinformatics', 'Business', 'Computational Fine Art', 'Digital Hardware', 'Human-Computer Interaction', 'Software Engineering'].map((x) => [`cs-${x.toLowerCase().replace(/ /g, '-')}-specialization`, 'Specialization', `${x} Specialization (Computer Science)`])].map(([s, t, n]) => ({ s, t, n, f: '', req: [] }));
  for (const { year, pages } of await archiveYears()) if (year >= 2021) for (const p of archivePrograms(pages, { known: later })) slugs.add(p.s);
  assert.deepEqual(Object.values(map).filter((x) => !slugs.has(x)), []);
  assert.deepEqual(Object.keys(map).filter((x) => slugs.has(x)), []);
});

test('archive programs: how the older calendars word choices, conditions and totals', async () => {
  const { lineNodes, listNodes, leadOf, joinLists, statedTotal, archivePrograms } = await import('./lib/archiveprograms.mjs');
  const { parseHtml } = await import('./lib/requisites.mjs');
  const list = (html) => listNodes(parseHtml(html).children[0]);
  const page = (title, content) => ({ url: `https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2021-2022/page/ENG-${title.replace(/ /g, '-')}.html`, html: `<span id="ctl00_contentMain_lblPageTitle">${title}</span><span id="ctl00_contentMain_lblBottomTitle"></span><span id="ctl00_contentMain_lblContent">${content}</span>` });
  const read = (title, content) => archivePrograms([page(title, content)])[0];
  // A paragraph that is the lead of the list under it, or only prose.
  assert.equal(leadOf('Three additional courses from'), 'Three additional courses from');
  assert.equal(leadOf('The Specialization is for all students. It requires successful completion of four courses from the following:'), 'four courses from the following:');
  assert.equal(leadOf('The plan requires successful completion of six courses:'), null, 'a total over the rules under it');
  assert.equal(leadOf('Three additional courses with ACTSC subject codes, excluding the following:'), null);
  // Courses left out aren't courses to take.
  assert.deepEqual(lineNodes('1.0 Mathematics unit chosen from: ACTSC, AMATH, CO, CS, MATH, PMATH, STAT (excluding CS 100 and MATH 103)').map((n) => [n.u, n.no]), [[1, ['CS100', 'MATH103']]]);
  assert.deepEqual(lineNodes('MATH 103 and SCI 237 do not count towards this plan.'), []);
  assert.deepEqual(lineNodes('PHYS 242 and PHYS 242L in place of PHYS 224').flatMap((n) => n.c), ['PHYS242', 'PHYS242L']);
  assert.deepEqual(lineNodes('Students in Mathematics/Chartered Professional Accountancy (CPA) must take SPCOM 111 and AFM 111.'), [], 'some students’ rule');
  // A condition on what other rules take adds none (ov).
  assert.deepEqual(lineNodes('At least three of the four TEs must be CIVE courses.').map((n) => [n.nc, n.subj, n.ov]), [[3, ['CIVE'], 1]]);
  assert.deepEqual(lineNodes('One must be CIVE 413 or CIVE 414')[0].rg, [['CIVE', 413, 413], ['CIVE', 414, 414]]);
  assert.equal(lineNodes('A minimum of 10 300- or 400-level math courses (5.0 units), including any taken to satisfy the requirements above.')[0].ov, 1);
  // Levels, and sentences that end in a period (2021–22's Mathematics pages).
  assert.deepEqual(lineNodes('Three additional 300- or 400-level AMATH courses.').map((n) => [n.nc, n.subj, n.min]), [[3, ['AMATH'], 3]]);
  assert.deepEqual(lineNodes('Two 100- or 200-level BIOL courses').map((n) => [n.nc, n.min, n.max]), [[2, 1, 2]]);
  // (A math course is one of eight subject codes, whatever faculty offers it: "Courses with one of these subject codes: ACTSC, AMATH, CO,
  // CS, MATBUS, MATH, PMATH, and STAT.")
  assert.deepEqual(lineNodes('Seven additional math courses (3.5 units).').map((n) => [n.nc, n.subj, n.fac]), [[7, ['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT'], undefined]]);
  assert.deepEqual(lineNodes('4.0 units chosen from any 0.5 unit lecture or lab course').map((n) => [n.u, n.any]), [[4, 1]]);
  assert.deepEqual(lineNodes('Six PMATH courses. MATH 212/ECE 206, MATH 217, or MATH 247 may be substituted for one of the six.').map((n) => n.nc ?? n.r), [5, 1, 'list']);
  // "or both of", "and either … or one …", "or" beside a title with "and" in it.
  assert.deepEqual(lineNodes('AFM 123/ARBUS 102, or both of AFM 101 and AFM 102')[0].i.map((n) => [n.r, n.c.length]), [['n', 2], ['all', 2]]);
  assert.deepEqual(lineNodes('ECE 457A Co-operative and Adaptive Algorithms or MSCI 435 Advanced Optimization Techniques'), [{ r: 'n', n: 1, c: ['ECE457A', 'MSCI435'] }]);
  assert.equal(lineNodes('1.0 EARTH unit: EARTH 436A and either EARTH 436B or one EARTH elective at 300-level or higher')[1].i.length, 2);
  // One course in an area, though the area's name has "and" in it; a break-separated list under a label.
  assert.deepEqual(lineNodes('One course in the area of health systems and policy: HLTH 392, HLTH 401, HLTH 410').map((n) => [n.r, n.n]), [['n', 1]]);
  // "Two of the following" over lines of several courses: each course is a choice, a pair with "and" stays one.
  assert.deepEqual(list('<ul><li>two of the following:<ul><li>MUSIC 222, MUSIC 232, MUSIC 233</li><li>CMW 201 and CMW 202</li></ul></li></ul>')[0].i.length, 4);
  // "Any AFM, BUS, … courses", a line of a short list: the count takes those subjects too, not three of the two named.
  const { finishRules } = await import('./lib/archiveprograms.mjs');
  const open = finishRules(list('<ul><li>Three additional courses chosen from<ul><li>LS 271/PACS 202 Conflict</li><li>LS 319/PACS 323 Negotiation</li><li>Any AFM, BUS, ECON courses</li></ul></li></ul>'));
  assert.deepEqual([open[0].nc, open[0].pl, open[0].subj, open[1].r, open[1].c.length], [3, 1, ['AFM', 'BUS', 'ECON'], 'list', 4]);
  // Lists that draw on each other.
  const lists = joinLists(list('<ul><li>List 1: Two of:<ul><li>CO 367</li><li>CO 456</li><li>CO 463</li></ul></li><li>List 2: One of:<ul><li>CS 480</li><li>CS 485</li></ul></li></ul>').concat({ t: 'x', nc: 1, fr: ['1', '2'] }));
  assert.deepEqual(lists.map((n) => [n.n, n.c.length, 'ln' in n]), [[2, 3, false], [1, 2, false], [1, 5, false]]);
  // The total a minor's sentence states.
  const { at: line, ...german } = statedTotal('The German Minor requires successful completion of a minimum of four academic course units (eight courses) in German or German approved courses with a minimum cumulative minor average of 65%');
  assert.deepEqual(german, { u: 4, name: 'German or German approved courses' });
  assert.match(line, /^requires successful completion of a minimum of four academic course units/, 'the calendar’s own words, for the view beside them');
  assert.equal(statedTotal('The plan requires successful completion of a minimum of four academic course units (six courses) in German'), null, 'the two numbers have to agree');
  // One theme of several; one specialization's electives out of its lists; a pair of codes on a list of electives is
  // a course to choose from, not one to take.
  const need = async (p) => (await import('../site/pathways/engine.js')).evaluate(p, new Map()).need;
  const themes = read('Test Option', '<h3>Theme 1: A</h3><p>Required courses:</p><ul><li>BIOL 130</li><li>BIOL 239</li></ul><p>Electives: choose three</p><ul><li>BIOL 266</li><li>BIOL 308</li><li>BIOL 309</li><li>BIOL 331</li></ul><h3>Theme 2: B</h3><p>Required courses:</p><ul><li>PHYS 121</li><li>PHYS 122</li></ul><p>Electives: choose three</p><ul><li>PHYS 234</li><li>PHYS 242</li><li>PHYS 256</li><li>PHYS 334</li></ul>');
  assert.equal(await need(themes), 5);
  const tes = read('Test Structures Option', '<p>The Test Specialization requires a minimum of two TEs from the lists below:</p><ul><li>One must be CIVE 413 or CIVE 414<ul><li>From TE List 1:<ul><li>CIVE 413 Steel</li><li>CIVE 414 Concrete</li><li>CIVE 460/ME 574 Biomechanics</li></ul></li><li>From TE List 2:<ul><li>CIVE 422 Finite Elements</li></ul></li></ul></li></ul>');
  assert.equal(await need(tes), 2);
  const pairs = read('Test Design Option', '<ul><li>All of<ul><li>SYDE 101 X</li><li>SYDE 111 Y</li></ul></li></ul><h3>Technical Electives</h3><ul><li>SYDE 544 A</li><li>SYDE 552/BIOL 487 B</li><li>SYDE 556 C</li></ul>');
  assert.equal(await need(pairs), 2);
  // "Recommended …" over a list is advice.
  assert.equal(await need(read('Test Computing Option', '<p>All of</p><blockquote>CS 341 A<br/>CS 350 B<br/></blockquote><p>Recommended additional math courses</p><blockquote>CO 463 C<br/>STAT 440 D<br/></blockquote>')), 2);
  // Two rules in one run of text, a break between them.
  assert.equal(await need(read('Test Minor', '<p>One of</p><blockquote>CS 115 A<br/>CS 135 B<br/></blockquote>One additional course from CS 340-CS 398.<br/><br/>Five additional courses from CS 240-CS 299, CS 340-CS 398.<br/>')), 7);
});

test('pathways: labs, plain electives and levels in a rule’s words', async () => {
  const { hints } = await import('./lib/pathways.mjs');
  const E = await import('../site/pathways/engine.js');
  assert.deepEqual(hints('Complete 0.5 unit of CHEM laboratory courses, at the 200-level or above.').lb, 1);
  assert.deepEqual([hints('Complete 5.0 units of elective courses, with a maximum of 1.0 lab units'), hints('Complete 3 additional courses')].map((h) => [h.u ?? h.nc, h.any]), [[5, 1], [3, 1]]);
  assert.equal(hints('Complete 1.5 additional units at any level (see Additional Constraints)').any, undefined, 'in the plan’s own subject, which the line leaves unsaid');
  assert.deepEqual((({ nc, subj, min, max, no }) => [nc, subj, min, max, no])(hints('Complete 2 100- or 200-level BIOL courses with associated labs if selected lecture has associated lab course (exclusive of BIOL225, BIOL280, PHYS280).')), [2, ['BIOL'], 1, 2, ['BIOL225', 'BIOL280', 'PHYS280']]);
  const plan = (r) => ({ s: 'x', n: 'X', t: 'Minor', req: [{ h: 'R', r, l: [] }] });
  const courses = { CHEM220L: ['Lab', 0.25], CHEM224L: ['Lab', 0.25], CHEM233: ['Lecture', 0.5] };
  const grid = (...codes) => new Map(codes.map((c) => [c, { units: courses[c]?.[1] ?? 0.5 }]));
  const lab = plan([hints('Complete 0.5 unit of CHEM laboratory courses, at the 200-level or above.')]);
  assert.deepEqual([E.evaluate(lab, grid('CHEM233'), { courses }).have, E.evaluate(lab, grid('CHEM220L', 'CHEM224L'), { courses }).have], [0, 1], 'only courses whose number ends in L');
  assert.match(E.evaluate(lab, grid(), { courses }).rows.find((r) => r.kind === 'units').ra, /CHEM lab courses at the 200 level or above/);
  // The narrower of two rules by level is filled first, whichever the calendar lists first.
  const geog = plan([{ t: '300-level or 400-level GEOG (0.5 unit)', u: 0.5, subj: ['GEOG'], min: 3 }, { t: '400-level GEOG (0.5 unit)', u: 0.5, subj: ['GEOG'], min: 4 }]);
  assert.equal(E.evaluate(geog, grid('GEOG318', 'GEOG420')).have, 2);
  assert.equal(E.evaluate(plan([geog.req[0].r[0], { ...geog.req[0].r[1], u: 1 }]), grid('GEOG420', 'GEOG421', 'GEOG422')).have, 3);
  // Any course comes last, after the rules only some courses meet.
  assert.equal(E.evaluate(plan([{ t: 'Complete 1 additional course', nc: 1, any: 1 }, { t: 'one ENGL course', nc: 1, subj: ['ENGL'] }]), grid('ENGL109', 'CS135')).have, 2);
  // Fill's placeholder is one the rule takes: CS 3XX for "CS 251, CS 340-CS 398", not CS 2XX.
  const cs = plan([{ t: 'Two additional courses from CS 251, CS 340-CS 398, CS 440-CS 498, CO 487', nc: 2, rg: [['CS', 340, 398], ['CS', 440, 498], ['CS', 251, 251], ['CO', 487, 487]] }]);
  assert.equal(E.fillItems(cs, new Map()).words[0].ph, 'CS3XX');
});

// ---------------- layout: one page for every screen ----------------

test('layout: a rail and a sheet, its contents, and two stacks that never leave one side empty', async () => {
  const { contents, split, stacks } = await import('./lib/layout.mjs');
  const sec = (id, h, body = '') => `<section aria-labelledby="${id}"><h2 id="${id}">${h}</h2>${body}</section>`;
  const four = [sec('a', 'Courses <span class="t">12</span>'), sec('b', 'Pharmacy <span class="kd kd-prereq">PharmD prerequisite</span>'), sec('c', 'Can’t be combined with'), sec('d', 'Notes')].join('\n');
  // "On this page": the headings' own words, without their counts and pills.
  assert.deepEqual([...contents(four).matchAll(/<a href="#(\w+)">([^<]+)<\/a>/g)].map((m) => m.slice(1)), [['a', 'Courses'], ['b', 'Pharmacy'], ['c', 'Can’t be combined with'], ['d', 'Notes']]);
  assert.equal(contents(sec('a', 'Notes')), '', 'a page with a few headings needs no list of them');
  const page = split('<h1>X</h1>', four, { toc: true });
  assert.match(page, /^<div class="split">\n<div class="rail">\n<h1>X<\/h1>\n<nav class="toc toc-side" aria-label="On this page">[\s\S]*<\/nav>\n<\/div>\n<div class="sheet">\n<section/);
  assert.doesNotMatch(split('<h1>X</h1>', four), /class="toc/, 'only where it’s asked for');
  // Two stacks; one with nothing in it is filled from the other, in the page's order; one section stands alone.
  const parts = (html) => html.split('<div class="stack">').slice(1).map((s) => [...s.matchAll(/<h2 id="(\w+)"/g)].map((m) => m[1]).join(''));
  assert.deepEqual(parts(stacks(sec('a', 'A'), sec('b', 'B'))), ['a', 'b']);
  const long = sec('a', 'A', `<p>${'word '.repeat(200)}</p>`);
  assert.deepEqual(parts(stacks('', `${long}\n${sec('b', 'B')}\n${sec('c', 'C')}`)), ['a', 'bc'], 'the long one alone, the short ones beside it');
  assert.deepEqual(parts(stacks(`${sec('a', 'A')}\n${long.replaceAll('"a"', '"b"')}`, '\n')), ['a', 'b'], 'never all in the first');
  assert.equal(stacks('', sec('a', 'A')), sec('a', 'A'));
});

test('layout: every kind of page fits the width it’s given', async () => {
  const R = await import('./lib/render.mjs');
  const { entries, codeBig } = R;
  const css = (f) => readFileSync(new URL(`../site/${f}`, import.meta.url), 'utf8');
  // No page is a narrow column in the middle of a wide screen: main's only cap is the one for walls of screen.
  for (const f of ['style.css', 'timetable/planner.css', 'search/app.css', 'pathways/app.css']) {
    const caps = [...css(f).matchAll(/(?:^|\n)\s*(main[^{},]*)\{[^}]*?max-width: ([^;]+);/g)].map((m) => m[2]);
    assert.ok(caps.every((c) => c === 'var(--wide)' || c === 'none'), `${f}: ${caps}`);
  }
  assert.match(css('style.css'), /--wide: 180rem;/);
  // One HTML for every screen: the viewport is the device's, and no page is told its width in pixels.
  const at = { builtAt: new Date('2026-12-22T00:00:00Z'), version: 'v' };
  assert.match(R.shell({ title: 't', path: '/x/', body: '', ...at }), /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  // Pages in two parts, and nothing left open or closed twice.
  const cat = { level: 'ug', label: '2026–27', status: 'current', pageUrl: 'https://x/', yearCode: '2627', start: 2026 };
  const course = { code: 'CS135', subject: 'CS', number: '135', subjectName: 'Computer Science', title: 'Designing Functional Programs', units: 0.5, crossListed: [], prereq: null, antireq: null, coreq: null, description: 'About programs.', notesHtml: '', pid: 'p' };
  const known = { has: () => false, href: () => null };
  const history = { ug: [], grad: [], old: [] };
  const base = { course, cat, known, leadsTo: [], history, strip: null, hint: null, sectionsByTerm: [], curTerm: '1269', subjectHref: '/2627/cs/', ...at };
  const pages = {
    course: R.coursePage(base),
    version: R.coursePage({ ...base, versionTerm: '1249' }),
    subject: R.yearSubjectPage({ cat, catalogs: [cat], gradCat: null, gradCatalogs: [], subject: 'CS', subjectName: 'Computer Science', ugCourses: [course], gradCourses: [], known, plans: [], ...at }),
    year: R.yearPage({ cat, catalogs: [cat], gradCat: null, subjects: [{ subject: 'CS', name: 'Computer Science', ug: 1, grad: 0 }], ...at }),
    support: R.supportPage({ repo: 'a/b', ...at }),
  };
  const count = (html, re) => (html.match(re) ?? []).length;
  for (const [name, html] of Object.entries(pages)) {
    assert.deepEqual([count(html, /<div class="rail">/g), count(html, /<div class="sheet">/g)], [1, 1], `${name}: a rail and a sheet`);
    for (const t of ['div', 'section', 'article', 'nav', 'header', 'dl', 'ul']) assert.equal(count(html, new RegExp(`<${t}[ >]`, 'g')), count(html, new RegExp(`</${t}>`, 'g')), `${name}: every <${t}> closed`);
    assert.ok(html.indexOf('<h1') < html.indexOf('<div class="sheet">'), `${name}: its name comes first, on a phone too`);
  }
  assert.match(pages.course, /class="toc toc-side"/);
  assert.doesNotMatch(pages.version, /class="toc/, 'an old version’s page is short');
  // Its terms in the older Graduate Calendars are one line to the main page, which lists them.
  const olds = { ...base, history: { ug: [], grad: [], old: ['Fall 2006', 'Winter 2007'].map((label, i) => ({ cat: { label }, href: `/${1069 + i}/cs/#CS135`, notes: '' })) } };
  assert.match(R.coursePage(olds), /<summary>In 2 terms, Fall 2006 to Winter 2007<\/summary><ul class="versions"><li><a href="\/1069\/cs\/#CS135">Fall 2006<\/a>/);
  const oldVersion = R.coursePage({ ...olds, versionTerm: '1249' });
  assert.match(oldVersion, /Older Graduate Calendars<\/h3><p><a href="\/cs135\/#ver-h">In 2 terms, Fall 2006 to Winter 2007<\/a><\/p>/);
  assert.doesNotMatch(oldVersion, /\/1069\//);
  assert.match(pages.course, /<div class="reqs">\s*<div>\s*<p class="desc">About programs\.<\/p>/, 'the description leads the sheet');
  // A calendar's courses are one list, so they can go two abreast.
  assert.equal(entries(['<section>a</section>', '<section>b</section>']), '<div class="entries">\n<section>a</section>\n<section>b</section>\n</div>');
  // A code knows how wide it sets, so the stylesheet can fill the rail with it: MATH and COMMST are wider than CS.
  const w = (code) => Number(/--w:([\d.]+)"/.exec(codeBig(code))[1]);
  assert.match(codeBig('CS135'), /^<span class="code" style="--w:2\.41">CS 135<\/span>$/);
  assert.ok(w('CS135') < w('MATH135') && w('MATH135') < w('COMMST223'));
});

// ---------------- the Schedule of Classes, and permission to enrol ----------------

const SocLib = await import('./lib/classes.mjs');
const ConsentLib = await import('./lib/consent.mjs');
// Rows as classes.uwaterloo.ca writes them.
const socCourse = (subj, num, title, notes, rows) => `<TR><TD ALIGN="center">${subj}    </TD>
<TD ALIGN="center">${num}</TD>
<TD ALIGN="center">0.5   </TD>
<TD ALIGN="center">${title}       </TD>
</TR>
${notes ? `<TR><TD COLSPAN=4><B>Notes:</B> ${notes}</TD></TR>` : ''}
<TR><TD> </TD><TD COLSPAN=3>
  <TABLE>
    <TR>
     <TH>Class</TH>
     <TH>Comp Sec</TH>
   </TR>
${rows.join('\n')}
</TABLE>
</TD></TR>
<TR><TD COLSPAN = 4></TD></TR>`;
const socSec = (cls, sec, when, { loc = 'UW    U', assoc = 1, r1 = '&nbsp', r2 = '&nbsp', cap = 100, enrl = 10 } = {}) =>
  `<TR><TD ALIGN="center">${cls} </TD><TD ALIGN="center">${sec} </TD><TD ALIGN="center">${loc}         </TD><TD ALIGN="center">${assoc}   </TD><TD>${r1}</TD><TD>${r2}</TD><TD ALIGN="center">${cap}  </TD><TD ALIGN="center">${enrl}  </TD><TD ALIGN="center">0   </TD><TD ALIGN="center">0   </TD><TD ALIGN="center">${when}</TD><TD ALIGN="center"></TD></TR>`;
const socPage = (...courses) => `<HTML lang="en"><BODY>Your selection was:<BR><TABLE BORDER=2><TR>\n <TH>Subject</TH>\n</TR>${courses.join('\n')}</TABLE></BODY></HTML>`;
const socNone = '<HTML><BODY>Your selection was:<BR><B>Sorry, but your query had no matches.</B></BODY></HTML>';
const PSCI424 = socCourse('PSCI', '424', 'Experiences in Poli Sci', 'Department consent required. Email psci.ugrad@uwaterloo.ca for more information.', [
  socSec(4156, 'PRA 001', '08:30-09:50TTh<BR>', { cap: 38, enrl: 29 }),
  '<TR><TD COLSPAN=10 ALIGN="left" style="font-size: 14px;"><I>Held With: GA  400       LEC   001  \n</I></TD><TD>&nbsp</TD><TD>&nbsp</TD></TR>',
]);

test('class listings: notes, held with, reserves, topics, and meetings on the rows that follow', () => {
  const [psci, ae, cs] = SocLib.parseListing(
    socPage(
      PSCI424,
      socCourse('AE', '325', 'Architectural Eng Studio 2', '', [
        socSec(4922, 'STU 001', '09:30-12:20W<BR>', { loc: 'UW    CAMBRIDGE' }),
        '<TR><TD COLSPAN=10 ALIGN="left"><I>Held With: AE  601       STU   001  </I></TD><TD ALIGN="center">01:30-02:50W<BR></TD><TD ALIGN="center"></TD></TR>',
        `<TR>${'<TD>&nbsp</TD>'.repeat(10)}<TD ALIGN="center">11:00-12:20M<BR></TD><TD ALIGN="center"></TD></TR>`,
      ]),
      socCourse('CS', '486', 'Topics &amp; More', '', [
        socSec(6245, 'SEM 001', '', { cap: 24, enrl: 20 }),
        '<TR><TD COLSPAN=10><I>Topic: Interactive Art</I></TD><TD ALIGN="center">Cancelled Section</TD></TR>',
        socSec(6246, 'SEM 002', '02:30-04:20M<BR>01/11-04/12', { cap: 60, enrl: 50 }),
        '<TR><TD COLSPAN=6 ALIGN="left"><I>Reserve: Math students                 </I></TD><TD ALIGN="CENTER">55</TD><TD ALIGN="center">46</TD><TD>&nbsp</TD><TD>&nbsp</TD><TD ALIGN="center"></TD><TD ALIGN="center"></TD></TR>',
      ]),
    ),
  );
  assert.equal(psci.code, 'PSCI424');
  assert.deepEqual(psci.notes, ['Department consent required. Email psci.ugrad@uwaterloo.ca for more information.']);
  assert.deepEqual([psci.sections[0].cls, psci.sections[0].sec, psci.sections[0].held], [4156, 'PRA 001', ['GA400 LEC 001']]);
  assert.deepEqual(SocLib.meetsOf('1271', ae.sections[0].when).map((m) => `${m.days} ${m.start}-${m.end}`), ['W 09:30-12:20', 'W 13:30-14:50', 'M 11:00-12:20'], 'second and third meetings, afternoon told from morning');
  assert.equal(cs.title, 'Topics & More');
  assert.deepEqual([cs.sections[0].topic, cs.sections[0].off], ['Interactive Art', 'cancelled']);
  assert.deepEqual(SocLib.meetsOf('1271', cs.sections[1].when), [{ days: 'M', start: '14:30', end: '16:20', date: null, from: '2027-01-11', to: '2027-04-12', room: null }]);
  assert.equal(SocLib.unreserved(cs.sections[1]), 1, '60 seats, 50 in, 9 still held: The Centre’s formula');
  assert.equal(SocLib.unreserved(cs.sections[0]), null, 'no reserves, nothing to say');
  assert.ok(SocLib.isEmpty(socNone));
  assert.deepEqual(SocLib.parseListing(socNone), []);
  // A number that isn't three digits is a course too: taken for a row of the one before, its classes went to that one.
  const odd = SocLib.parseListing(socPage(socCourse('ECE', '659', 'Sensors', '', [socSec(5126, 'LEC 001', '')]), socCourse('ECE', '6606PD', 'Distribution', '', [socSec(7772, 'LEC 001', '')]), socCourse('TPM', '1X000', 'Presentation', '', [socSec(2788, 'TST 001', '')])));
  assert.deepEqual(odd.map((c) => [c.code, c.sections.map((x) => x.cls)]), [['ECE659', [5126]], ['ECE6606PD', [7772]], ['TPM1X000', [2788]]]);
  assert.deepEqual([...SocLib.listedIn({ courses: { A1: { s: [['LEC 001', 1, '', 1]] }, A2: { s: [['LEC 001', 2, '', 1, { o: 'cancelled' }]] }, A3: { s: [['LEC 001', 3, '', 1, { o: 'cancelled' }], ['LEC 002', 4, '', 1]] } } })], ['A1', 'A3']);
});

test('class notes: which sentences are rules for the term, and for which heading', () => {
  const kinds = (n) => SocLib.noteRules(n).map((r) => `${r.kind}: ${r.text}`);
  assert.deepEqual(kinds('Students must enroll in the co-requisite lab, PHYS 391L'), ['co: Students must enroll in the co-requisite lab, PHYS 391L']);
  assert.deepEqual(kinds('Students should also be enrolled in AFM 416.'), ['co: Students should also be enrolled in AFM 416.']);
  assert.deepEqual(kinds('Choose LAB section for Related 1. No waiting lists. Consent will be added January 18, 2027.'), ['perm: Consent will be added January 18, 2027.']);
  assert.deepEqual(kinds('Instructor consent after Jan. 8 for 001/002 and Jan. 15 for 003/004. Attendance at the first lab is mandatory.'), ['perm: Instructor consent after Jan. 8 for 001/002 and Jan. 15 for 003/004.'], 'a month cut short isn’t the end of a sentence');
  assert.deepEqual(kinds('Department consent to drop'), ['drop: Department consent to drop'], 'dropping isn’t getting in');
  assert.deepEqual(kinds('081 - Department consent to add; department consent to drop.').map((x) => x.split(':')[0]), ['drop', 'perm']);
  // A rule for one section keeps its section.
  const lec3 = 'BIOL 400 LEC 003: please see the instructor for a consent override. Pre-req is CHEM 331 or CHEM 333.';
  assert.deepEqual(kinds(lec3), [`pre: ${lec3}`, `perm: ${lec3}`]);
  assert.deepEqual(kinds('Reserves inactivated November 25, 2026. Monitor Quest for openings.'), []);
  const known = { has: (c) => c === 'AFM416', href: (c) => `/${c.toLowerCase()}/` };
  assert.match(SocLib.linkNote('Also AFM 416. Email a.b@uwaterloo.ca, see https://uwaterloo.ca/x.', known), /<a [^>]*href="\/afm416\/"[^>]*>AFM 416<\/a>\. Email <a href="mailto:a\.b@uwaterloo\.ca">a\.b@uwaterloo\.ca<\/a>, see <a href="https:\/\/uwaterloo\.ca\/x">uwaterloo\.ca\/x<\/a>\./);
  assert.doesNotMatch(SocLib.linkNote('<img src=x onerror=1>', known), /<img/);
});

test('class listings: a lecture that needs no tutorial, one that brings its own, and what’s kept', () => {
  const [math] = SocLib.parseListing(
    socPage(
      socCourse('MATH', '138', 'Calculus 2', 'Choose TUT section for Related 1. LEC 081 does not require a TUT nor a TST.', [
        socSec(1001, 'LEC 001', '08:30-09:20MWF', { r2: '201' }),
        socSec(1002, 'LEC 010', '09:30-10:20MWF', { assoc: 10, r1: '105', r2: '201' }),
        socSec(1003, 'LEC 081', '', { loc: 'ONLN  ONLINE', assoc: 81 }),
        socSec(1004, 'TUT 101', '02:30-03:20T', { assoc: 9999 }),
        socSec(1005, 'TUT 105', '02:30-03:20Th', { assoc: 10 }),
        socSec(1006, 'TST 201', '07:00-08:50M<BR>02/22-02/22', { assoc: 9999 }),
      ]),
    ),
  );
  const saved = SocLib.toSaved(math);
  assert.deepEqual(saved.s.map((x) => x[3]), [1, 10, 81, 99, 10, 99], '9999 is any lecture');
  assert.deepEqual(saved.s[2][4].x.sort(), ['TST', 'TUT']);
  assert.deepEqual(saved.s[1][4].r, ['105', '201']);
  assert.equal(JSON.stringify(saved).includes('08:30'), false, 'times only when asked for');
  const doc = { term: '1275', read: '2026-12-22T00:00:00Z', full: true, courses: { MATH138: SocLib.toSaved(math, { full: true }) } };
  const alone = SocLib.sectionsFrom(doc);
  assert.equal(alone.MATH138.length, 6);
  assert.deepEqual(alone.MATH138[0].meets[0], { days: 'MWF', start: '08:30', end: '09:20', date: null, from: null, to: null, room: null });
  // Onto Open Data's sections, by section and class number.
  const od = { MATH138: [{ comp: 'LEC', sec: '010', cls: 1002, assoc: 0 }, { comp: 'TUT', sec: '101', cls: 999, assoc: 0 }] };
  assert.equal(SocLib.addToSections(od, { courses: { MATH138: saved } }), 1);
  assert.equal(od.MATH138[0].assoc, 10);
  assert.equal(od.MATH138[1].assoc, 0, 'another class under the same section number is left alone');
  // "For LEC 001 only: Choose TUT": the others need none.
  const only = SocLib.notNeeded(['For LEC 001 only - Choose TUT section for Related 1.'], [{ sec: 'LEC 001' }, { sec: 'LEC 081' }, { sec: 'TUT 101' }]);
  assert.deepEqual([...only], [['081', ['TUT']]]);
});

test('planner: real pairings, a lecture without a tutorial, and swapping a lecture brings its own', () => {
  const l = (sec, assoc, cls, mask, s, more, enrl = 10) => ['LEC', sec, assoc, cls, 100, enrl, [[mask, s, s + 50]], ...(more ? [more] : [])];
  const tt = (sec, assoc, cls, mask, s, enrl = 10) => ['TUT', sec, assoc, cls, 30, enrl, [[mask, s, s + 50]]];
  const M = { MATH138: ['Calculus 2', [l('001', 1, 1, MWF, 510), l('010', 10, 2, MWF, 570, { r: ['105'] }), l('081', 81, 3, TTh, 570, { n: ['TUT'] }), tt('101', 99, 4, 2, 870), tt('105', 10, 5, 8, 870)]] };
  const res = plan(M);
  const all = res.schedules.map((_, i) => picked(res, M, i).join(' + '));
  assert.ok(all.includes('MATH138 LEC 001 + MATH138 TUT 101'));
  assert.ok(all.includes('MATH138 LEC 010 + MATH138 TUT 105'), 'its own tutorial');
  assert.ok(all.includes('MATH138 LEC 081'), 'online: no tutorial');
  assert.equal(all.length, 3, 'and no other pairing');
  // The lecture's own tutorial is full: that lecture is out, not offered without a tutorial.
  const F = { X100: ['', [l('001', 1, 1, MWF, 510), l('002', 2, 2, MWF, 570), tt('101', 1, 3, 2, 870, 30), tt('102', 2, 4, 8, 870)]] };
  const f = plan(F);
  assert.deepEqual(f.schedules.map((_, i) => picked(f, F, i).join(' + ')), ['X100 LEC 002 + X100 TUT 102']);
  const both = { X100: ['', [l('001', 1, 1, MWF, 510), tt('101', 1, 3, 2, 870, 30), tt('102', 2, 4, 8, 870)]] };
  const b = plan(both);
  assert.deepEqual(picked(b, both), ['X100 LEC 001', 'X100 TUT 101'], 'nothing else goes with it: the full one is shown');
  assert.match(b.notes[0][1], /full/);
  // Swapping LEC 002 for LEC 001 swaps the tutorial; the online one drops it.
  const G = { X100: ['', [l('001', 1, 1, MWF, 510), l('002', 2, 2, MWF, 570), l('081', 81, 5, TTh, 700, { n: ['TUT'] }), tt('101', 1, 3, 2, 870), tt('102', 2, 4, 8, 870)]] };
  const course = P.buildCourse('X100', G.X100, TERM, P.DEFAULTS);
  const start = P.solve([course], P.DEFAULTS).schedules.find((x) => x.picks[0].opt.section.sec === '002');
  const alts = P.alternatives([course], start.picks, 0);
  const to = (sec) => alts.find((a) => a.opt.section.sec === sec);
  assert.deepEqual(to('001').picks.map((p) => p.opt.section.sec), ['001', '101']);
  assert.deepEqual(to('001').brings.map((o) => o.section.sec), ['101']);
  assert.deepEqual(to('081').picks.map((p) => p.opt.section.sec), ['081']);
  // The term file carries both, and whose consent a course takes.
  const file = plannerData('1271', { X100: [{ comp: 'LEC', sec: '081', assoc: 81, cls: 5, cap: 9, enrl: 1, no: ['TUT'], meets: [] }] }, { permission: () => 'D' });
  assert.deepEqual(file.c.X100, ['', [['LEC', '081', 81, 5, 9, 1, [], { n: ['TUT'] }]], 'D']);
});

test('consent: the calendar’s, each section’s, and how a term differs', () => {
  const C = ConsentLib;
  assert.deepEqual(C.calendarConsent({ specialConsentRequiredToAdd: 'departmentConsent' }), { add: 'D', drop: '' });
  assert.deepEqual(C.calendarConsent({ specialConsentRequiredToAdd: 'instructorConsent', specialConsentRequiredToDrop: 'departmentConsent' }), { add: 'I', drop: 'D' });
  assert.deepEqual(C.calendarConsent(undefined), { add: '', drop: '' });
  assert.deepEqual(C.notesConsent(['Prereq: Level at least 3A', 'Department Consent Required']), { add: 'D', drop: '' });
  assert.deepEqual(C.notesConsent(['Prereq: PHYS 701 or consent of instructor']), { add: '', drop: '' }, 'a way round a prerequisite isn’t the rule');
  assert.deepEqual(['D', 'i', 'N', '', null].map((x) => C.sectionConsent(x, '')), ['D', 'I', 'N', null, null]);
  assert.deepEqual(['No Special Consent Required', 'Department Consent Required', 'Instructor Consent Required'].map((x) => C.sectionConsent('', x)), ['N', 'D', 'I']);
  const s = (sec, con, comp = 'LEC') => ({ comp, sec, con });
  assert.equal(C.termConsent([s('001', 'D'), s('002', 'D'), s('101', 'N', 'TUT')], 'D'), null, 'the same as the calendar: nothing to add');
  assert.equal(C.termConsent([s('001', null)], 'D'), null, 'Open Data didn’t say');
  assert.deepEqual(C.termConsent([s('001', 'I')], ''), { all: 'I' });
  assert.match(C.termConsentWords(C.termConsent([s('001', 'N')], 'D'), 'D'), /^No section asks for it this term/);
  assert.equal(C.termConsentWords(C.termConsent([s('001', 'D'), s('002', 'N'), s('003', 'N')], ''), ''), 'It depends on the section: department consent for LEC 001; the others don’t need any.');
  assert.equal(C.needsPermission([s('001', 'D'), s('002', 'N')], 'D'), '', 'a section anyone can add');
  assert.equal(C.needsPermission([], 'I'), 'I');
  assert.equal(C.consentLine({ add: 'D', drop: 'D' }), 'Department consent required; department consent to drop');
  // Who to ask: offices, each with the page it came from; an address gone from its page isn't given.
  assert.equal(C.contactFor('PSCI').ask, 'psci.ugrad@uwaterloo.ca');
  assert.equal(C.contactFor('PSCI', { gone: new Set(['psci.ugrad@uwaterloo.ca']) }).ask, '');
  assert.equal(C.contactFor('ZZZ').page.name, 'The Centre');
  assert.ok(C.contactFor('PSCI', { grad: true }).grad);
  for (const [address, url] of C.contactsToCheck()) assert.ok(/^[a-z][a-z.-]*@uwaterloo\.ca$/.test(address) && /^https:\/\/(?:cs\.)?uwaterloo\.ca\//.test(url), address);
});

test('course page: permission first; one term’s own rules under their headings; courses taught together', async () => {
  const R = await import('./lib/render.mjs');
  const kuali = (code) => ({ code, title: '', units: null });
  const base = {
    cat: { level: 'ug', label: '2026–27', status: 'current', pageUrl: 'https://x/', start: 2026 },
    known: { has: (c) => ['GA400', 'AFM416', 'PHYS391L'].includes(c), href: (c) => `/${c.toLowerCase()}/` },
    leadsTo: [], history: { ug: [], grad: [], old: [] }, strip: null, hint: null, curTerm: '1269', subjectHref: '/x/', builtAt: new Date('2026-12-22T12:00:00Z'), version: 'v',
  };
  const course = (over) => ({ code: 'PSCI424', subject: 'PSCI', number: '424', subjectName: 'Political Science', title: 'Experiences', units: 0.5, crossListed: [], prereq: null, coreq: null, antireq: null, consent: { add: 'D', drop: '' }, description: 'D.', notesHtml: '', pid: 'p', ...over });
  const term = (over) => ({ term: '1271', open: true, read: '2026-12-22T12:00:00Z', topics: [], notes: [], list: [{ comp: 'PRA', sec: '001', cls: 4156, cap: 38, enrl: 29, con: 'D', loc: 'UW U', held: ['GA400 LEC 001'], meets: [] }], ...over });
  const page = R.coursePage({ ...base, course: course(), sectionsByTerm: [term({ notes: ['Department consent required. Email psci.ugrad@uwaterloo.ca for more information.'] })] });
  assert.ok(page.indexOf('id="perm-h"') > 0 && page.indexOf('id="perm-h"') < page.indexOf('id="pre-h"'), 'permission comes before prerequisites');
  const perm = /<section class="perm"[\s\S]*?<\/section>/.exec(page)[0];
  assert.match(perm, /<b>Department consent required\.<\/b> You can’t add it on Quest yourself until the department gives you a permission number\./);
  assert.match(perm, /mailto:psci\.ugrad@uwaterloo\.ca[\s\S]*from the Winter 2027 class note/);
  assert.doesNotMatch(perm, /class="tt"/, 'the note only repeats the calendar: no "Winter 2027 only"');
  assert.match(page, /Winter 2027 class note<\/p><p>Department consent required\. Email/);
  assert.match(page, /<b>Taught together with <a class="cc" href="\/ga400\/">GA 400<\/a><\/b> in Winter 2027/);
  // A corequisite only the term asks for, and one the calendar has too.
  const afm = R.coursePage({ ...base, course: course({ code: 'AFM415', subject: 'AFM', number: '415', consent: { add: '', drop: '' } }), sectionsByTerm: [term({ notes: ['Students should also be enrolled in AFM 416.'], list: [{ comp: 'LEC', sec: '001', con: 'N', meets: [] }] })] });
  assert.match(afm, /<h2 id="co-h">Corequisites<\/h2><p class="none">None in the calendar\.<\/p><p class="tonly"><span class="tt">Winter 2027 only<\/span> Students should also be enrolled in <a[^>]*>AFM 416<\/a>\./);
  assert.doesNotMatch(afm, /id="perm-h"/, 'no permission needed, no section for it');
  const phys = R.coursePage({ ...base, course: course({ code: 'PHYS391', subject: 'PHYS', number: '391', consent: { add: '', drop: '' }, coreq: [{ type: 'rule', lead: 'Completed or concurrently enrolled in:', courses: [kuali('PHYS391L')] }] }), sectionsByTerm: [term({ notes: ['Students must enroll in the co-requisite lab, PHYS 391L'], list: [{ comp: 'LEC', sec: '001', meets: [] }] })] });
  assert.doesNotMatch(phys, /class="tonly"/, 'the calendar says it already');
  // Over: a finished term's rules stay with its sections.
  const past = R.coursePage({ ...base, course: course({ consent: { add: '', drop: '' } }), sectionsByTerm: [term({ open: false, notes: ['Instructor consent after Jan 15.'] })] });
  assert.doesNotMatch(past, /id="perm-h"/);
  assert.match(past, /Instructor consent after Jan 15\./);
  // Sections that differ say so on their rows; reserves and the seats no one holds.
  const mixed = R.coursePage({ ...base, course: course({ consent: { add: '', drop: 'D' } }), sectionsByTerm: [term({ list: [{ comp: 'LEC', sec: '001', con: 'I', cap: 60, enrl: 50, reserves: [['Math students', 55, 46]], free: 1, loc: 'STJ J', meets: [] }, { comp: 'LEC', sec: '002', con: 'N', cap: 60, enrl: 50, loc: 'STJ U', meets: [] }, { comp: 'LEC', sec: '003', con: 'N', cap: 60, enrl: 50, meets: [] }] })] });
  assert.match(mixed, /Winter 2027 only<\/span> It depends on the section: instructor consent for LEC 001; the others don’t need any\./);
  assert.match(mixed, /<td>LEC 001<small>Instructor consent<\/small><\/td>/);
  assert.match(mixed, /Math students: 46 of 55<\/small><small class="rsv">Unreserved: 1 left/);
  assert.match(mixed, /Dropping it takes the department’s consent\./);
  assert.match(mixed, /St\. Jerome’s, no set time/);
  assert.equal(R.placeOf('STJ U'), '', 'a St. Jerome’s course taught on main campus');
  assert.equal(R.placeOf('BLNDR R'), 'Renison');
  assert.equal(R.placeOf('ONLN GUELPH') + R.placeOf('ONLNJ ONLINE') + R.placeOf('BLND U'), '', 'the mark says the rest');
  // An online class is marked on its row, and counted by the strip; the in-person half of a part-online course isn't.
  const at = (days, start, end) => [{ days, start, end }];
  const both = R.coursePage({ ...base, course: course(), strip: [{ term: '1269', state: 'on', now: true }, { term: '1271', state: 'on', future: true }], sectionsByTerm: [term({ list: [{ comp: 'LEC', sec: '001', cap: 150, enrl: 144, loc: 'UW U', meets: at('MWF', '11:30', '12:20') }, { comp: 'LEC', sec: '003', cap: 120, enrl: 66, loc: 'ONLN ONLINE', meets: [] }, { comp: 'TUT', sec: '101', cap: 80, enrl: 70, loc: 'ONLN ONLINE', meets: at('T', '13:00', '13:50') }] })] });
  assert.match(both, /<td>LEC 001<\/td>/);
  assert.match(both, /<td>LEC 003 <i class="onl">Online<\/i><\/td>[\s\S]*?<span class="t">No set time<\/span>/);
  assert.match(both, /<td>TUT 101 <i class="onl">Online<\/i><\/td>[\s\S]*?T 13:00–13:50<\/td>/);
  assert.match(both, /Winter 2027 has 2 lecture sections, 1 online\./);
  // Folded, a term's summary counts them.
  const folded = (locs) => {
    const list = locs.map(([comp, loc], i) => ({ comp, sec: String(i + 1).padStart(3, '0'), cap: 10, enrl: 1, loc, meets: [] }));
    const html = R.coursePage({ ...base, course: course(), curTerm: '1269', sectionsByTerm: [term({ list: [{ comp: 'LEC', sec: '001', cap: 9, enrl: 1, loc: 'UW U', meets: [] }] }), term({ term: '1269', open: false, list })] });
    return /id="sec-1269">Fall 2026 sections<\/h2> <span class="t">([^<]*)</.exec(html)?.[1];
  };
  assert.equal(folded([['LEC', 'UW U'], ['LEC', 'ONLN ONLINE'], ['TUT', 'UW U']]), '2 lectures (1 online), 1 tutorial');
  assert.equal(folded([['LEC', 'BLND ONLINE'], ['TUT', 'BLND U'], ['TUT', 'BLND U']]), '1 lecture (online), 2 tutorials');
  assert.equal(folded([['LEC', 'ONLN ONLINE'], ['TUT', 'ONLN ONLINE']]), '1 lecture, 1 tutorial, all online');
  assert.equal(folded([['LEC', 'ONLN ONLINE']]), '1 lecture, online');
  assert.equal(folded([['LEC', 'UW U'], ['LEC', 'UW U']]), '2 lectures');
  const half = R.coursePage({ ...base, course: course(), sectionsByTerm: [term({ list: [{ comp: 'LEC', sec: '001', cap: 40, enrl: 15, loc: 'BLND ONLINE', meets: at('M', '13:00', '14:20') }, { comp: 'TUT', sec: '101', cap: 40, enrl: 15, loc: 'BLND U', meets: at('W', '13:00', '14:20') }] })] });
  assert.match(half, /<td>LEC 001 <i class="onl">Online<\/i><\/td>/);
  assert.match(half, /<td>TUT 101<\/td>/);
  // A preliminary term: seats, no enrolment, and times that aren't posted.
  const early = R.coursePage({ ...base, course: course(), sectionsByTerm: [term({ term: '1275', prelim: true, list: [{ comp: 'LEC', sec: '001', cap: 90, enrl: 0, loc: 'UW U', meets: [] }] })] });
  assert.match(early, /Spring 2027 sections <span class="t">preliminary<\/span>/);
  assert.match(early, /<td>90<\/td><td><span class="t">Time not posted yet<\/span>/);
});

test('topics: the listing’s, for sections and departments with none posted', async () => {
  const { addClassTopics } = await import('./lib/topics.mjs');
  const topics = new Map([['BIOL400', new Map([['1271', [{ sec: null, num: null, t: 'Introduction to Quantum Biology', u: null, p: 'A', d: null, src: 'x' }]]])]]);
  const doc = { courses: { BIOL400: { t: '', s: [['LEC 001', 1, 'UW U', 1, { p: 'Intro to Quantum Biology' }], ['LEC 002', 2, 'UW U', 2, { p: 'Antibiotics' }]] }, ARCH500: { t: '', s: [['STU 001', 3, 'UW U', 1, { p: 'Drawing', o: 'cancelled' }]] } } };
  assert.equal(addClassTopics(topics, '1271', doc, { titleOf: () => 'Special Topics' }), 1);
  assert.deepEqual(topics.get('BIOL400').get('1271').map((x) => [x.sec, x.t]), [['LEC 001', 'Introduction to Quantum Biology'], ['LEC 002', 'Antibiotics']], 'the department’s words, now with their section');
  assert.equal(topics.has('ARCH500'), false, 'a cancelled section has no topic');
});

test('term pages: who needs permission, and a preliminary term', async () => {
  const T = await import('./lib/termpages.mjs');
  const have = new Map([['1271', { soon: false }], ['1275', { soon: false }]]);
  const args = { courses: [{ code: 'PSCI424', rows: [['PRA 001', 38, 0, '', '', '']] }, { code: 'PSCI101', rows: [['LEC 001', 100, 0, '', '', '']] }], have, titleOf: () => 't', hrefOf: () => null, subjectName: () => null, permission: (c) => (c === 'PSCI424' ? 'D' : ''), builtAt: new Date('2026-12-22T15:00:00Z'), version: 'v' };
  const page = T.termPage({ term: '1275', source: { kind: 'prelim', asOf: '2026-12-22T15:00:00Z' }, ...args });
  assert.match(page, /Preliminary, from Waterloo’s Schedule of Classes, read Dec/);
  assert.match(page, /<p class="tm-note">Preliminary: this can change until enrolment opens\.<\/p>/);
  assert.match(page, /PSCI 424<\/span>[^\n]*?38 seats · 1 section<\/span><span class="tm-m"><b>department consent<\/b>/);
  assert.match(page, /Times not posted yet/);
  assert.match(page, /data-k="noask">No permission needed|data-k="noask"[^>]*>No permission needed/);
  assert.doesNotMatch(page, / filled|data-k="open"/);
  assert.doesNotMatch(T.termPage({ term: '1271', source: { kind: 'live' }, ...args, permission: () => '' }), /data-k="noask"/);
});

test('calendar changes: consent added, dropped, and never against a year that can’t say', async () => {
  const { diffCatalogs, phrases, exportChanges } = await import('./lib/changes.mjs');
  const c = (code, over) => [code, { code, subject: code.replace(/\d.*/, ''), number: code.replace(/^\D+/, ''), title: 'T', units: 0.5, crossListed: [], prereq: null, coreq: null, antireq: null, pid: code, consent: { add: '', drop: '' }, ...over }];
  const cat = (label, list, over = {}) => ({ label, yearCode: label, start: 2025, courses: new Map(list), ...over });
  const old = cat('a', [c('KIN390'), c('KIN472', { consent: { add: 'D', drop: '' } }), c('GENE415', { consent: { add: 'D', drop: '' } })]);
  const now = cat('b', [c('KIN390', { consent: { add: 'D', drop: 'D' } }), c('KIN472'), c('GENE415', { consent: { add: 'I', drop: '' } })]);
  const d = diffCatalogs(old, now);
  assert.equal(d.stats.consent, 3);
  assert.deepEqual([...d.items.values()].map((e) => phrases(e)[0]), ['now takes department consent', 'no longer takes department consent', 'now takes instructor consent (was department)']);
  assert.deepEqual(exportChanges(d).courses.map((x) => x.consent), [['department', 'instructor'], [null, 'department'], ['department', null]]);
  const od = cat('o', [c('KIN390', { notes: [] })], { kind: 'oldug', source: 'opendata' });
  assert.equal(diffCatalogs(od, now).stats.consent, 0);
  const book = cat('p', [c('KIN472', { notes: ['Department Consent Required'], consent: undefined })], { kind: 'oldug', source: 'calendar' });
  assert.equal(diffCatalogs(book, now).stats.consent, 1, 'the older calendars’ line counts');
});

test('class listings reader: a subject at a time, empty ones weekly, and a bad day keeps the last copy', async () => {
  const { readTerm, fileText, checkContacts } = await import('./classes.mjs');
  const log = { log() {}, warn() {} };
  const asked = [];
  const site = (pages) => async (url) => {
    const u = new URL(url);
    const key = `${u.searchParams.get('subject')}/${u.searchParams.get('level')}`;
    asked.push(key);
    return pages[key] ? { status: 200, url, html: pages[key] } : { status: 200, url, html: socNone };
  };
  const now = new Date('2026-12-22T08:00:00Z');
  const one = await readTerm('1271', ['GA', 'PSCI'], site({ 'PSCI/under': socPage(PSCI424) }), { now, log });
  assert.deepEqual(Object.keys(one.doc.courses), ['PSCI424']);
  assert.deepEqual(one.doc.none, ['GA/grad', 'GA/under', 'PSCI/grad']);
  assert.equal(asked.length, 4);
  // The next days: the one with classes every day, each empty one once a week.
  asked.length = 0;
  for (let k = 1; k <= 7; k++) await readTerm('1271', ['GA', 'PSCI'], site({ 'PSCI/under': socPage(PSCI424) }), { old: one.doc, now: new Date(now.getTime() + k * 86_400_000), log });
  assert.equal(asked.filter((x) => x === 'PSCI/under').length, 7);
  for (const k of one.doc.none) assert.equal(asked.filter((x) => x === k).length, 1, k);
  // A page that fails, or a site that's gone: what's there stays.
  const broken = await readTerm('1271', ['PSCI'], async () => ({ status: 503, html: '' }), { old: one.doc, now, all: true, log });
  assert.deepEqual(broken.doc.courses, one.doc.courses);
  assert.ok(broken.failed > 0);
  const wiped = await readTerm('1271', ['PSCI'], site({}), { old: { ...one.doc, courses: { ...one.doc.courses } }, now, all: true, log });
  assert.equal(wiped.doc, null, 'a term that lost most of its courses overnight isn’t believed');
  assert.deepEqual(JSON.parse(fileText(one.doc)).courses, one.doc.courses);
  assert.equal(fileText(one.doc).split('\n').length, 4, 'a line a course');
  const gone = await checkContacts(async (url) => ({ status: 200, url, html: 'psci.ugrad@uwaterloo.ca' }), { log });
  assert.ok(!gone.includes('psci.ugrad@uwaterloo.ca') && gone.includes('hist.ugrad@uwaterloo.ca'));
  assert.equal(await checkContacts(async (url) => ({ status: 503, url, html: '' }), { log }), null, 'pages down: nothing is called gone');
});

test('a past term, read whole: each class’s usual week, none that was cancelled, and a term saved whole or not at all', async () => {
  const { classRows, main, pagesFor, readTerm, subjectsOf, usualWeek } = await import('./past-terms.mjs');
  const { loadSocTerms } = await import('./lib/schedules.mjs');
  const m = (days, start, end, from = null, to = from) => ({ days, start, end, from, to });
  // MATH 116 LEC 008 in Fall 2024: a make-up Wednesday and two midterm Tuesdays come first, and Reading Week splits the rest.
  const math116 = [m('W', '10:30', '11:20', '2024-11-06'), m('T', '13:30', '14:20', '2024-09-24'), m('T', '13:30', '14:20', '2024-10-29'), m('MWF', '14:30', '15:20', '2024-09-04', '2024-10-11'), m('MWF', '14:30', '15:20', '2024-10-28', '2024-12-02')];
  assert.equal(usualWeek(math116), '14:30-15:20 MWF');
  assert.equal(usualWeek([m('W', '15:30', '16:20'), m('M', '14:30', '16:20')]), '14:30-16:20 M, 15:30-16:20 W', 'two times a week');
  // ECE 208: every other Tuesday counts (six of them), beside MF all term.
  const tuesdays = ['2024-09-10', '2024-09-24', '2024-10-08', '2024-10-29', '2024-11-12', '2024-11-26'].map((d) => m('T', '11:30', '12:20', d));
  assert.equal(usualWeek([...tuesdays, m('MF', '13:00', '14:20', '2024-09-06', '2024-10-11'), m('MF', '13:00', '14:20', '2024-10-28', '2024-12-02')]), '13:00-14:20 MF, 11:30-12:20 T');
  assert.equal(usualWeek([m('Sa', '08:30', '17:20'), m('F', '08:30', '17:20'), m('Th', '08:30', '17:20')]), '8:30-17:20 ThFSa', 'one time on days listed one by one');
  assert.equal(usualWeek([m('F', '09:00', '16:50', '2024-10-25')]), '9:00-16:50 F', 'one day is what it had');
  assert.equal(usualWeek([]), '');

  const at = (loc, more) => ({ loc, ...more });
  const cancelled = '<TR><TD COLSPAN=10 ALIGN="left"><B>Cancelled Section</B></TD></TR>';
  const page = socPage(
    socCourse('CS', '135', 'Designing Functional Programs', '', [socSec(5001, 'LEC 001', '08:30-09:50TTh<BR>', { cap: 90, enrl: 78 }), socSec(5002, 'LEC 002', '10:00-11:20TTh<BR>', { cap: 85, enrl: 0 }), cancelled, socSec(5003, 'LEC 081', '&nbsp', at('ONLN  ONLINE')), socSec(5004, 'TUT 101', '08:30-09:20F<BR>')]),
    socCourse('CS', '136', 'Elementary Algorithm Design', '', [socSec(5005, 'LEC 001', '01:30-02:20MWF<BR>', at('BLND  U'))]),
    socCourse('CS', '200', 'Concepts for Advanced Computer Usage', '', [socSec(5006, 'LEC 001', '&nbsp', at('DE    WEB')), socSec(5007, 'LEC 001', '07:00-09:50T<BR>', { cap: 250 })]),
    socCourse('CS', '898', 'Advanced Topics', '', [socSec(5008, 'LEC 001', '&nbsp'), cancelled]),
  );
  const [cs135, cs136, cs200, cs898] = SocLib.parseListing(page);
  assert.deepEqual(classRows(cs135, '1249'), [['LEC 001', 90, 78, '8:30-9:50 TTh'], ['LEC 081', 100, 10, '', 'o']], 'lectures, without the cancelled one');
  assert.deepEqual(classRows(cs136, '1249'), [['LEC 001', 100, 10, '13:30-14:20 MWF', 'p']]);
  assert.deepEqual(classRows(cs200, '1019'), [['LEC 001', 250, 10, '19:00-21:50 T'], ['LEC 001', 100, 10, '', 'd']], 'Fall 2001 had both under one number');
  assert.deepEqual(classRows(cs898, '1249'), []);
  // Credits for courses taken elsewhere, a seat each, aren't classes.
  const abroad = SocLib.parseListing(socPage(
    socCourse('MATH', '1XX', 'MATH Transfer Credit', '', [socSec(5010, 'LEC 001', '&nbsp', { cap: 1 })]),
    socCourse('CS', '482', 'Computational Techniques in Bio', '', [socSec(5011, 'LEC 001', '&nbsp', at('OFF  EXCHANGE', { cap: 1 })), socSec(5012, 'LEC 002', '&nbsp', at('OFF  OTHER', { cap: 1 }))]),
    socCourse('CHE', '321', 'Exchange Course', '', [socSec(5013, 'LEC 001', '&nbsp', at('OFF  OTHER', { cap: 5 })), socSec(5014, 'LEC 002', '&nbsp', { cap: 1 })]),
  ));
  assert.deepEqual(abroad.map((c) => classRows(c, '1249').map((r) => r[0])), [[], [], ['LEC 001', 'LEC 002']], 'a real one-student class stays');

  // What's asked for: every subject with a class in the years around the term.
  const by = subjectsOf(
    new Map([['CS135', { terms: { 1209: [['LEC 041', 1, 1, '', '', '']], 1249: [['LEC 001', 1, 1, '', '', '']] } }], ['CS600', { terms: { 1239: [['LEC 001', 1, 1, '', '', '']] } }], ['MSCI100', { terms: { 1101: [['LEC 001', 1, 1, '', '', '']] } }], ['CS136L', { terms: {} }]]),
    new Map([['1261', { courses: { MSE100: [['LEC 001', 1, 1, '', '', '']] } }]]),
  );
  assert.deepEqual(by.get('1209'), ['CS/under']);
  assert.deepEqual(await pagesFor('1249', by), ['CS/grad', 'CS/under', 'MSE/under']);

  const log = { log() {}, warn() {} };
  const site = (bad = 0) => {
    const asked = [];
    let left = bad;
    const get = async (url) => {
      const u = new URL(url);
      asked.push(`${u.searchParams.get('sess')} ${u.searchParams.get('subject')}/${u.searchParams.get('level')}`);
      if (left-- > 0) return { status: 503, url, html: '' };
      return { status: 200, url, html: u.searchParams.get('subject') === 'CS' && u.searchParams.get('level') === 'under' ? page : socNone };
    };
    return { get, asked };
  };
  const once = site(1);
  const got = await readTerm('1249', ['CS/grad', 'CS/under'], once.get, { log, named: (c) => c !== 'CS136' });
  assert.deepEqual([got.failed, got.off, Object.keys(got.doc.courses)], [0, 2, ['CS135', 'CS136', 'CS200']], 'a page that fails is asked for again at the end');
  assert.deepEqual(once.asked, ['1249 CS/grad', '1249 CS/under', '1249 CS/grad']);
  assert.deepEqual([got.doc.courses.CS135.t, got.doc.courses.CS136.t], [undefined, 'Elementary Algorithm Design'], 'a title only where no calendar has one');
  assert.equal((await readTerm('1249', ['CS/grad', 'CS/under'], site(9).get, { log })).doc, null, 'and a term with a page missing isn’t saved');

  // Newest first, terms that are over only, each once; its online classes, saved on their own before, go.
  const { mkdtemp, readdir: ls, rm, writeFile: put } = await import('node:fs/promises');
  const dir = await mkdtemp(`${(await import('node:os')).tmpdir()}/whole-`);
  const online = await mkdtemp(`${(await import('node:os')).tmpdir()}/online-`);
  await put(`${online}/1249.json`, '{}');
  await put(`${online}/1101.json`, '{}');
  const all = site();
  const some = new Map([['1249', ['CS/under']], ['1261', ['MSE/under']], ['1269', ['CS/under']]]);
  const now = new Date('2026-12-30T17:00:00Z');
  const how = { now, dir, online, log, by: some, pages: async (t) => some.get(t), named: new Set() };
  assert.equal((await main([], { ...how, get: all.get })).saved, 2);
  assert.deepEqual(all.asked, ['1261 MSE/under', '1249 CS/under']);
  assert.equal((await main([], { ...how, get: all.get })).saved, 0, 'nothing to read twice');
  assert.deepEqual(await ls(online), ['1101.json']);
  const read = await loadSocTerms(dir);
  assert.deepEqual([...read.keys()], ['1249', '1261']);
  assert.deepEqual([read.get('1249').read, read.get('1249').courses.CS135.s[0]], ['2026-12-30', ['LEC 001', 90, 78, '8:30-9:50 TTh']]);
  await rm(dir, { recursive: true });
  await rm(online, { recursive: true });
});

test('a term read whole goes over WClasses’ copy: its own classes and times, their instructors and rooms', async () => {
  const { buildingOf, layOver } = await import('./lib/schedules.mjs');
  const { offeringsSection } = await import('./lib/offerings.mjs');
  const F = await import('./lib/coursefacts.mjs');
  const { pastOnline } = await import('./lib/online.mjs');
  // Up to Winter 2006 WClasses took a building's first letters for days: MC, STJ, BMH, DWE.
  assert.equal(buildingOf('C', '12:30-13:20 MWM', '12:30-13:20 MW'), 'MC');
  assert.equal(buildingOf('SJ', '10:00-11:20 TThT', '10:00-11:20 TTh'), 'STJ');
  assert.equal(buildingOf('BH', '9:30-10:20 MWFM', '9:30-10:20 MWF'), 'BMH');
  assert.equal(buildingOf('DE', '9:30-10:20 WW', '9:30-10:20 W'), 'DWE');
  assert.equal(buildingOf('RCH 101', '9:30-10:20 MWF', '9:30-10:20 MWF'), 'RCH 101');
  assert.equal(buildingOf('RCH 103', '14:30-15:50 MF', '14:30-15:50 MF, 12:30-13:20 M'), 'RCH 103', 'the second time isn’t the room’s');
  assert.equal(buildingOf('C', '9:30-10:20 MWFM', '10:30-11:20 MWF'), 'MC', 'days out of order say it by themselves');
  assert.equal(buildingOf('SJ', '9:30-10:20 MT', '9:30-10:20 M'), 'STJ', 'and more days than the listing has');
  assert.equal(buildingOf('SJ', '9:30-10:20 MT', '10:30-11:20 M'), 'SJ', 'or else there’s no telling');
  const old = new Map([
    ['CS100', { v: 2, terms: { 1031: [['LEC 001', 147, 136, '12:30-13:20 MWM', 'Doe,Jane Q', 'C'], ['LEC 009', 40, 0, '', '', '']], 1035: [['LEC 001', 1, 1, '', '', '']] } }],
    ['BE604', { terms: { 1031: [['LEC 001', 30, 0, '', 'Roe,Rex', '']] } }],
  ]);
  layOver(old, '1031', {
    CS100: { s: [['LEC 001', 147, 136, '12:30-13:20 MW'], ['LEC 001', 500, 109, '', 'd']] },
    HIST269: { s: [['LEC 001', 60, 55, '14:30-16:20 M, 15:30-16:20 W']] },
  });
  assert.deepEqual(old.get('CS100').terms[1031], [['LEC 001', 147, 136, '12:30-13:20 MW', 'Doe,Jane Q', 'MC', ''], ['LEC 001', 500, 109, '', '', '', 'd']]);
  assert.deepEqual([old.get('CS100').v, Object.keys(old.get('CS100').terms)], [2, ['1031', '1035']], 'the rest of it stays');
  assert.deepEqual(old.get('BE604').terms, {}, 'a course that isn’t in the listing didn’t run');
  assert.deepEqual(old.get('HIST269').terms[1031].map((r) => r.length), [7], 'one WClasses never had');

  // On the course's page, in the term's list and its filters.
  const then = pastOnline();
  const page = offeringsSection('CS100', old.get('CS100'), { current: false, whole: new Set(['1031']), onlineOf: (t, sec, row) => then('CS100', t, sec, row) });
  assert.match(page, /<th scope="row">LEC 001<\/th><td>136 \/ 147<\/td><td>MW 12:30–13:20<\/td><td>MC<\/td><td>Jane Doe<\/td>/);
  assert.match(page, /<th scope="row">LEC 001 <i class="onl part">Distance ed<\/i><\/th><td>109 \/ 500<\/td>/);
  assert.match(offeringsSection('HIST269', old.get('HIST269'), { current: false }), /Ran in 1 term, Winter 2003\./);
  assert.match(offeringsSection('HIST269', old.get('HIST269'), { current: false }), /<th scope="col">When<\/th><\/tr><\/thead><tbody><tr><th scope="row">LEC 001<\/th><td>55 \/ 60<\/td><td>M\u00a014:30–16:20, W\u00a015:30–16:20<\/td><\/tr>/, 'no columns for a room and an instructor nobody has');
  assert.equal(F.whenText(F.meetingsOfRows(old.get('HIST269').terms[1031])), 'M 2:30–4:20 pm + W 3:30–4:20 pm');
  assert.equal(F.whenText(F.meetingsOfRows(old.get('CS100').terms[1031], (sec, row) => then('CS100', '1031', sec, row))), 'MW 12:30–1:20 pm or by distance', 'two ways, though they share a number');
  // WClasses read some classes' dates as their time: 09/04-12/03 as 9:04-12:03, and 01/04-04/04 as 13:04-16:04.
  const dates = (term, time) => /<td>\d+ \/ \d+<\/td><td>([\s\S]*?)<\/td>/.exec(offeringsSection('X1', { terms: { [term]: [['LEC 099', 50, 40, time, '', '']] } }, { current: false }))[1];
  assert.deepEqual([dates('1239', '9:04-12:03'), dates('1111', '13:04-16:04'), dates('1125', '17:07-19:31'), dates('1219', '19:30-21:03')], Array(4).fill('<span class="t">—</span>'));
  assert.deepEqual([dates('1179', '10:00-17:50'), dates('1239', '9:30-10:20 MWF')], ['10:00–17:50', 'MWF 9:30–10:20'], 'a real time stays');
});

test('data/classes: well-formed, a line a course, nobody’s keys or names in it', async () => {
  const { readdir: ls, readFile: rf } = await import('node:fs/promises');
  const files = (await ls('data/classes').catch(() => [])).filter((f) => /^\d{4}\.json$/.test(f));
  assert.ok(files.length);
  for (const f of files) {
    const doc = JSON.parse(await rf(`data/classes/${f}`, 'utf8'));
    assert.equal(doc.term, f.slice(0, 4));
    for (const [code, c] of Object.entries(doc.courses)) {
      assert.match(code, /^[A-Z]{2,8}\d[\dA-Z]{0,6}$/);
      for (const x of c.s) assert.ok(/^[A-Z]{3} \w{3}$/.test(x[0]) && Number.isInteger(x[1]) && (doc.full ? x[4]?.e : !x[4]?.e), `${f} ${code} ${x[0]}`);
    }
  }
});

test('topics: run-together names get their spaces, and sections on one topic share a line', async () => {
  const { addClassTopics, topicsSection } = await import('./lib/topics.mjs');
  const topics = new Map();
  const s = ['001', '002', '003', '004'].map((n, i) => [`LEC ${n}`, i + 1, 'UW U', i + 1, { p: 'BusinessValueCreationConsumers' }]);
  addClassTopics(topics, '1271', { courses: { AFM415: { t: '', s } } }, { titleOf: () => 'Special Topics' });
  assert.equal(topics.get('AFM415').get('1271')[0].t, 'Business Value Creation Consumers');
  const html = topicsSection('AFM415', topics.get('AFM415'), { curTerm: '1271' });
  assert.match(html, /<td>LEC 001 to LEC 004<\/td><td class="tp">Business Value Creation Consumers/);
  assert.equal(html.match(/Business Value Creation Consumers/g).length, 1);
});

// ---------------- what Quest gives a student (site/quest.js, site/pdf.js) ----------------

const TRANSCRIPT = `Undergraduate Unofficial Transcript
Fall 2023
Program:  Computer Science, Honours, Co-operative Program
Level:  1A  Load: Full-Time  Form Of Study: Enrolment
Course  Description  Attempted  Earned  Grade
CS  135  Designing Functional Programs  0.50  0.50  85
MATH  137  Calculus 1 for Honours Mathematics  0.50  0.50  90
In GPA  Earned
Term GPA  87.50  Term Totals  1.00  1.00
Winter 2024
Program:  Computer Science, Honours, Co-operative Program
Level:  1B  Load: Full-Time  Form Of Study: Enrolment
CS  136L  Tools and Techniques for Software Development  0.25  0.25  95
ECON  102  Introduction to Macroeconomics  0.50  0.00  WD
MATH  138  Calculus 2 for Honours Mathematics  0.50  0.00  45
ECON 102=ECON 100, MATH 138=MATH 148
SE 101 + COOP 1 = PD1
Fall 2024
Program:  Computer Science, Honours, Co-operative Program
Level:  2A  Load: Part-Time  Form Of Study: Co-op Work Term
COOP  1  Co-operative Work Term  0.50  0.50  CR
PD  1  Career Fundamentals  0.50  0.50  CR
Winter 2025
Program:  Computer Science/Digital Hardware Option, Honours, Co-operative Program
Level:  2A  Load: Full-Time  Form Of Study: Enrolment
CS  245  Logic and Computation
CS  246  Object-Oriented Software Development
Milestones
12/31/2024  Work Term 1  Completed
Transfer Credits
Transfer Credit from Sample High School
CHEM  123  Chemical Reactions  0.50
ENGL  1XX  ENGL Transfer Credit  0.50
End of Undergraduate Unofficial Transcript`;

test('quest: a transcript’s terms, courses, grades and credits, and the grid they make', async () => {
  const { readTranscript, transcriptRows, termId } = await import('../site/quest.js');
  assert.deepEqual([termId('Fall', 2026), termId('Winter', '2027'), termId('Spring', 1999)], ['1269', '1271', '995']);
  const t = readTranscript(TRANSCRIPT);
  assert.deepEqual(t.terms.map((x) => [x.term, x.level, x.work]), [['1239', '1A', false], ['1241', '1B', false], ['1249', '2A', true], ['1251', '2A', false]]);
  assert.deepEqual(t.terms[0].courses, [{ code: 'CS135', grade: '85' }, { code: 'MATH137', grade: '90' }]);
  assert.deepEqual(t.terms[1].courses.map((c) => `${c.code} ${c.grade}`), ['CS136L 95', 'ECON102 WD', 'MATH138 45'], 'an advisor’s note of equivalents isn’t a course');
  assert.deepEqual(t.terms[3].courses, [{ code: 'CS245', grade: null }, { code: 'CS246', grade: null }], 'still being taken: no grade');
  assert.deepEqual(t.credits, ['CHEM123', 'ENGL1XX'], 'one number is a credit from somewhere else');
  assert.equal(t.program, 'Computer Science/Digital Hardware Option, Honours, Co-operative Program', 'as it is now');
  const g = transcriptRows(t);
  assert.equal(g.start, '1239');
  assert.deepEqual(g.rows.map((r) => [r.term, r.k, r.courses.map((c) => c.code).join(' ')]), [['1239', 's', 'CS135 MATH137'], ['1241', 's', 'CS136L MATH138'], ['1245', 'o', ''], ['1249', 'c', 'PD1'], ['1251', 's', 'CS245 CS246']], 'a term away is off; COOP 1 is the row itself');
  assert.deepEqual(g.withdrawn, ['ECON102']);
  // Someone who started in Winter: the grid still opens on the Fall before, whose calendar their plans follow.
  const w = transcriptRows(readTranscript('Winter 2025\nLevel: 1A Load: Full-Time Form Of Study: Enrolment\nECON 101 Introduction to Microeconomics 0.50 0.50 71'));
  assert.deepEqual([w.start, w.rows.map((r) => r.k)], ['1249', ['o', 's']]);
  assert.deepEqual(transcriptRows(readTranscript('Hello there\nECON 101 is a course')), { start: null, rows: [], withdrawn: [] });
});

test('quest: a class schedule copied from either of its pages', async () => {
  const { readSchedule } = await import('../site/quest.js');
  const list = 'GO!\nMy Class Schedule\nList View\nFall 2026 | Undergraduate | University of Waterloo\nShow Dropped Classes\nCS 136 - Elementary Algorithm Design\nStatus\tUnits\tGrading\tDeadlines\nEnrolled\n0.50\nClass Nbr\tSection\tComponent\tDays & Times\tRoom\tInstructor\tStart/End Date\n5718\n001\nLEC\nMWF 8:30AM - 9:20AM\nMC 4045\nStaff\n09/09/2026 - 08/12/2026\n16319\n101\nTUT\nF 8:30AM - 9:20AM\nMC 2034\nStaff\nPHIL 145 - Critical Thinking\nStatus\tUnits\nDropped\n0.50\n4321\n001\nLEC\nHLTH 101 - Introduction to Health\nEnrolled\n7001 001 LEC TBA ONLN - Online\nGo to top';
  assert.deepEqual(readSchedule(list), { term: '1269', courses: [{ code: 'CS136', classes: [5718, 16319] }, { code: 'HLTH101', classes: [7001] }] }, 'a room isn’t a class number, a dropped course isn’t yours');
  const enroll = 'My Class Schedule\nWinter 2027 | Undergraduate | University of Waterloo\nDescr\nEnrolled\nDropped\nClass\tDescription\tDays/Times\tRoom\tInstructor\tUnits\tStatus\nME 235-001\n(4896)\nMaterials Science & Eng (LEC)\nTTh 2:30PM - 3:50PM\nMC 2038\nStaff\n0.50\nEnrolled\nME 235-101\n(4897)\nMaterials Science & Eng (TUT)\nW 9:30AM - 10:20AM\nDWE 2527\nStaff\nEnrolled\nME 250-002\n(4741)\nThermodynamics 1 (LEC)\nDropped\n';
  assert.deepEqual(readSchedule(enroll), { term: '1271', courses: [{ code: 'ME235', classes: [4896, 4897] }] });
  assert.deepEqual(readSchedule('nothing of the kind'), { term: null, courses: [] });
});

test('quest: the words of a transcript’s PDF, open or locked the ways a PDF can be with no password', async () => {
  const { pdfText } = await import('../site/pdf.js');
  const { readTranscript } = await import('../site/quest.js');
  // By hand: two pages out of order in the file, a line drawn in pieces, brackets and an accent in the words.
  const page = (s) => `<</Length ${s.length}>>\nstream\n${s}\nendstream`;
  const plain = ['%PDF-1.4', `5 0 obj\n${page("BT /F1 8 Tf 1 0 0 1 50 700 Tm (CS )Tj 1 0 0 1 107 700 Tm ( 246)Tj 1 0 0 1 164 700.4 Tm [(Object) -20 (-Oriented \\(C++\\))]TJ ET")}\nendobj`, `4 0 obj\n${page('q 1 0 0 1 0 100 cm BT 14 TL 40 640 Td (Fall 2026)Tj T* (Level: 2A) Tj 0 -14 Td <46722E20434146C9> Tj ET Q')}\nendobj`, '1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj', '2 0 obj\n<</Type/Pages/Kids[7 0 R 6 0 R]/Count 2>>\nendobj', '6 0 obj\n<</Type/Page/Contents 5 0 R>>\nendobj', '7 0 obj\n<</Type/Page/Contents[4 0 R]>>\nendobj', 'trailer\n<</Root 1 0 R>>\n%%EOF'].join('\n');
  assert.equal(await pdfText(Uint8Array.from(plain, (c) => c.charCodeAt(0)).buffer), 'Fall 2026\nLevel: 2A\nFr. CAFÉ\nCS  246  Object-Oriented (C++)');
  const locked = JSON.parse(readFileSync('scripts/fixtures/transcript.json', 'utf8'));
  for (const how of ['aes128', 'rc4', 'aes256']) {
    const b = Buffer.from(locked[how], 'base64');
    const text = await pdfText(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    assert.match(text, /^ENGL {2}109 {2}Writing – the “basics” {2}0\.50 {2}0\.50 {2}CR$/m, how);
    const t = readTranscript(text);
    assert.deepEqual([t.terms.map((x) => `${x.term} ${x.courses.map((c) => c.code)}`), t.credits, t.program], [['1259 ECON101,ENGL109', '1261 ECON102'], ['MATH127'], 'Economics, Honours'], how);
  }
  await assert.rejects(pdfText(new TextEncoder().encode('hello').buffer), /not a PDF/);
});

// ---------------- pathways: what each degree asks for, against the calendar's own pages ----------------

// The older calendars' courses, as data/ug-archive has them: what each was worth in a year, or in the nearest calendar that printed it.
let oldCourses = null;
const coursesIn = async (year) => {
  const { courseThen, loadUgArchive } = await import('./lib/ugarchive.mjs');
  const then = courseThen(await (oldCourses ??= loadUgArchive({ dir: new URL('../data/ug-archive', import.meta.url).pathname })), year);
  const row = (c) => { const x = then.course(c); return x ? [x.title, x.units, 0, 0, 0, [0, 0, 0], []] : undefined; };
  return { ...then, catalog: new Proxy({}, { get: (_, c) => (typeof c === 'string' ? row(c) : undefined) }) };
};
// One archived year's plans, made from the calendar's pages in data/archive-programs the way scripts/build.mjs makes them (without the
// later calendars' names, but for the degrees'), by address.
const calendarPlans = new Map();
const plansOf = (year) => {
  if (!calendarPlans.has(year)) {
    calendarPlans.set(year, (async () => {
      const { archivePrograms } = await import('./lib/archiveprograms.mjs');
      const { archiveParts } = await import('./lib/calendarview.mjs');
      const { degreePlans, identicalPlans } = await import('./lib/archivedegrees.mjs');
      const { pages } = (await archiveYears()).find((x) => x.year === year);
      const degree = (s, of, f) => ({ s, n: `Bachelor of ${of} Degree Requirements`, t: 'Degree Requirements', f: `Faculty of ${f}`, fi: 'Degree Requirements', c: s, req: [] });
      const jcs = (s, of) => ({ s, n: `Computer Science (Bachelor of ${of} - Joint Honours)`, t: 'Major', f: 'Faculty of Mathematics', fi: 'Computer Science', c: s, req: [] });
      const known = [
        ...[['degree-reqs-bmath', 'Mathematics', 'Mathematics'], ['degree-reqs-bcs', 'Computer Science', 'Mathematics'], ['degree-reqs-ba-arts', 'Arts', 'Arts'], ['degree-reqs-bes', 'Environmental Studies', 'Environment']].map((x) => degree(...x)),
        jcs('jh-computer-science-bcs', 'Computer Science'), jcs('jh-computer-science-bmath', 'Mathematics'),
      ];
      const lines = new Map();
      const linesOf = (url) => lines.get(url) ?? lines.set(url, archiveParts(pages.find((p) => p.url === url)?.html ?? '').flatMap((x) => x.l)).get(url);
      const subjects = new Map([['anthropology', 'ANTH'], ['classical studies', 'CLAS'], ['english', 'ENGL'], ['fine arts', 'FINE'], ['german', 'GER'], ['history', 'HIST'], ['medieval studies', 'MEDVL'], ['music', 'MUSIC'], ['philosophy', 'PHIL'], ['political science', 'PSCI'], ['spanish', 'SPAN']]);
      const list = archivePrograms(pages, { known, subjects, units: (await coursesIn(year)).units });
      identicalPlans(list, { pages, linesOf, known });
      degreePlans(list, { pages, linesOf, known });
      const cse = pages.find((p) => /Complementary-Studies/i.test(p.url));
      finishYear(list, { linesOf: (x) => linesOf(x.src), cseLines: cse ? linesOf(cse.url) : [] });
      return new Map(list.map((p) => [p.s, p]));
    })());
  }
  return calendarPlans.get(year);
};
// And 2024–25 to 2026–27's, from program records of the calendar's own (scripts/fixtures/pathways-plans.json: their rules and the fields
// Pathways reads, no more).
const recorded = JSON.parse(readFileSync(new URL('./fixtures/pathways-plans.json', import.meta.url), 'utf8'));
const recordedPlans = new Map();
const { kualiParts } = await import('./lib/calendarview.mjs');
const { finishYear } = await import('./lib/breadth.mjs');
const plansNow = (year) => {
  if (!recordedPlans.has(year)) {
    const programs = PR.readPrograms(recorded[year], new Map(recorded[year].map((r) => [r.pid, r])));
    const list = PW.pathwaysPrograms({ programs, combos: new Map() });
    finishYear(list, { linesOf: (x) => kualiParts(programs.bySlug.get(x.s)).flatMap((part) => part.l) });
    recordedPlans.set(year, new Map(list.map((p) => [p.s, p])));
  }
  return recordedPlans.get(year);
};
// The units its records give each course ("SYDE113 - Elementary Engineering Mathematics (0.25)").
const recordedCourses = Object.fromEntries([...JSON.stringify(recorded).matchAll(/>([A-Z]{2,8}\d{3}[A-Z]{0,2})<\/a> - ([^<]*?) \((\d+\.\d\d)\)/g)].map((m) => [m[1], [m[2], Number(m[3]), 0, 0, 0, [0, 0, 0], []]]));
// What a list of courses gets from a plan (courses: a catalog with the units that aren't 0.5). done: every rule met, conditions too.
const FAC = { ACTSC: 'mat', AMATH: 'mat', CO: 'mat', CS: 'mat', MATBUS: 'mat', MATH: 'mat', PMATH: 'mat', STAT: 'mat', MTHEL: 'mat', COMM: 'mat', ENGL: 'art', HIST: 'art', ECON: 'art', PSYCH: 'art', AFM: 'art', PHIL: 'art', FR: 'art', BIOL: 'sci', CHEM: 'sci', PHYS: 'sci', EARTH: 'sci', GEOG: 'env', ENVS: 'env', PLAN: 'env', HLTH: 'ahs', KIN: 'ahs', REC: 'ahs', SYDE: 'eng', CHE: 'eng' };
const counted = (plan, codes, { courses = {}, faculty = FAC } = {}) => {
  const grid = new Map();
  for (const c of Array.isArray(codes) ? codes : codes.split(/\s+/)) if (c) PE.addPlanned(grid, c);
  const ev = PE.evaluate(plan, grid, { courses, faculty });
  const row = (re) => ev.rows.find((r) => r.kind !== 'heading' && re.test(r.text ?? ''));
  return { ...ev, done: ev.have >= ev.need && !ev.unknown, short: ev.need - ev.have, row, got: (re) => (row(re)?.got ?? []).map((c) => c.replace(/#.*/, '')).sort().join(' '), sum: (re) => row(re)?.sum };
};
// So many courses of a subject, numbered up from one.
const run = (subj, from, n) => Array.from({ length: n }, (_, i) => `${subj}${from + i}`).join(' ');
// A rule alone, as a plan.
const only = (...r) => ({ s: 'x', n: 'X', t: 'Minor', req: [{ h: 'Rules', r, l: [] }] });

const EIGHT = ['ACTSC', 'AMATH', 'CO', 'CS', 'MATBUS', 'MATH', 'PMATH', 'STAT'];

test('requirements: a math course is one of eight subject codes, in every older calendar', async () => {
  // "Courses with one of these prefixes: ACTSC, AMATH, CO, CS, MATBUS, MATH, PMATH, and STAT"; non-math: "Courses with the prefix COMM and
  // MTHEL, and those courses offered by other faculties" (2021–22, MATH-Degree-Requirements-for-Math-students.html).
  const { lineNodes } = await import('./lib/archiveprograms.mjs');
  const [ten] = lineNodes('Ten 300- or 400-level math courses.');
  assert.deepEqual([ten.nc, ten.subj, ten.min, ten.fac], [10, EIGHT, 3, undefined]);
  for (const year of [2019, 2021, 2023]) {
    const plan = (await plansOf(year)).get('h-mathematical-studies');
    const ten = /300- or 400-level math/;
    const math = `ACTSC371 AMATH350 CO370 CS330 MATBUS371 MATH350 PMATH330 STAT330 STAT331 ${year === 2019 ? 'PMATH332' : 'PMATH331'}`;
    assert.equal(counted(plan, math).row(ten).got.length, 10, `${year}: ten of them, whichever of the eight`);
    assert.equal(counted(plan, math.replace('STAT331', 'STAT231')).row(ten).got.length, 9, 'a 200-level one isn’t');
    assert.equal(counted(plan, 'MTHEL300 COMM421 BUS362 PHYS300 ECON301').row(ten).got.length, 0, 'nor Mathematics’ own non-math subjects, nor another faculty’s');
  }
});

test('requirements: a Mathematics plan’s least units of math and non-math courses, from its page and the Faculty’s Table 1', async () => {
  const { mathTables } = await import('./lib/archivedegrees.mjs');
  assert.deepEqual(mathTables('Students in this plan must fulfil all the requirements in Table I and Table II. This must include at least 26 math courses.'), { one: true, two: true, least: 26 });
  assert.deepEqual(mathTables('Students in this plan must satisfy all the requirements in Table 1.'), { one: true, two: false, least: null });
  const plan = (await plansOf(2021)).get('h-actuarial-science');
  assert.deepEqual([plan.mu, plan.nmu], [13, 5], '26 math courses; Table 1’s “Minimum non-math units: 5.0”');
  const math = /^A minimum of 13\.0 units of math courses$/;
  const other = /^A minimum of 5\.0 units of non-math courses$/;
  assert.deepEqual([26, 25].map((n) => counted(plan, run('STAT', 330, n)).sum(math)), [13, 12.5], '26 are enough, 25 aren’t');
  assert.deepEqual([10, 9].map((n) => counted(plan, run('ENGL', 200, n)).sum(other)), [5, 4.5]);
  const mixed = counted(plan, 'MTHEL131 COMM421 ENGL1XX MATH1XX CS4XX');
  assert.deepEqual([mixed.got(math), mixed.got(other)], ['CS4XX MATH1XX', 'COMM421 ENGL1XX MTHEL131'], 'MTHEL and COMM are non-math; an unspecified credit is what its subject is');
  assert.equal(counted(plan, `${run('STAT', 330, 25)} ${run('ENGL', 200, 10)}`).done, false);
  // A joint plan's are in the Plan Combinations page ("for a minimum of 26 mathematics courses, and at least 10 non-math courses"),
  // which one page of 2022–23 points at with a slip of the keys ("joint acadeimc plan requirements").
  const joint = (await plansOf(2022)).get('jh-combinatorics-and-optimization');
  assert.deepEqual([joint.mu, joint.nmu], [13, 5]);
  // Specializations and minors have no totals of a degree's.
  assert.deepEqual([(await plansOf(2021)).get('combinatorics-and-optimization-minor')].map((p) => [p.mu, p.nmu]), [[undefined, undefined]]);
});

test('requirements: a degree’s core and communication courses are asked of the majors the calendar asks them of', async () => {
  const sections = (deg, major) => PE.forPlans(deg, [major]).req.flatMap(function at(x) { return x.skip || x.r.some((n) => /^Not required for/.test(n.t ?? '')) ? [] : [x.h, ...(x.l ?? []).flatMap(at)]; });
  // 2021–22: "Some plans do not require all the courses in Table II. Please check your particular plan requirements": Mathematical Studies
  // and Mathematics/CPA point at Table 1 alone. "Mathematics/Chartered Professional Accountancy" takes its own communication courses.
  const y = await plansOf(2021);
  const bmath = y.get('degree-reqs-bmath');
  assert.deepEqual(sections(bmath, y.get('h-statistics')), ['List 1: First Course', 'List 2: Second Course', 'Faculty Core Courses']);
  assert.deepEqual(sections(bmath, y.get('h-mathematical-studies')), ['List 1: First Course', 'List 2: Second Course']);
  assert.deepEqual(sections(bmath, y.get('h-mathematics-chartered-professional-accountancy')), []);
  // "With the exception of students in Software Engineering (SE), all students must successfully complete two communications courses": the
  // BCS too, which has no page of degree requirements before 2024–25.
  const bcs = y.get('degree-reqs-bcs');
  const second = bcs.req[1].r[0].c;
  assert.ok(second.includes('ENGL210F') && second.includes('SPCOM223'), 'a second one from either list');
  assert.deepEqual(['ENGL109 ENGL210F', 'ENGL109 SPCOM223', 'ENGL109', 'ENGL210F'].map((c) => counted(bcs, c).short), [0, 0, 1, 1]);
  // 2026–27: "Mathematics/Chartered Professional Accountancy: Complete COMMST111 and AFM111." and "Business Administration and Mathematics
  // double degree students: Complete one course from List 1 below."
  const now = plansNow(2026).get('degree-reqs-bmath');
  const major = (n, fi) => ({ s: 'm', n, fi, t: 'Major', f: 'Faculty of Mathematics', req: [] });
  const cpa = major('Mathematics/Chartered Professional Accountancy (Bachelor of Mathematics - Honours)', 'Mathematics/Chartered Professional Accountancy');
  const double = major('Business Administration and Mathematics Double Degree (Bachelor of Business Administration and Bachelor of Mathematics - Honours)', 'Mathematics');
  const stat = plansNow(2026).get('jh-statistics');
  assert.deepEqual([stat, double, cpa].map((m) => sections(now, m).filter((h) => /^List/.test(h))), [['List A', 'List 1', 'List 2'], ['List A', 'List 1'], []]);
  // The degree's units too: "Minimum of 26.0 units" for the double degree, 20.5 for CPA, 20.0 for the rest.
  assert.deepEqual([stat, double, cpa].map((m) => PE.degreeUnits([m], now)), [20, 26, 20.5]);
  // "Health Sciences: Complete a total of 20.0 units." in 2024–25, 20.25 since; "Kinesiology: Complete a total of 21.0 units."
  const hs = (n) => ({ s: 'm', n: `${n} (Bachelor of Science - Honours)`, fi: n, t: 'Major', f: 'Faculty of Health', req: [] });
  assert.deepEqual([2024, 2026].map((y) => ['Health Sciences', 'Kinesiology'].map((n) => PE.degreeUnits([hs(n)], plansNow(y).get('degree-reqs-bsc-health')))), [[20, 21], [20.25, 21]]);
  // "See Bachelor of Mathematics (BMath) degree-level requirements.", on a joint plan whose name gives no degree.
  assert.equal(stat.dr, 'Bachelor of Mathematics');
  const reqs = [now, plansNow(2026).get('degree-reqs-ba-arts'), { s: 'degree-reqs-bcs', n: 'Bachelor of Computer Science Degree Requirements', t: 'Degree Requirements', f: 'Faculty of Mathematics', req: [] }];
  assert.equal(PE.degreeReqsFor([stat], reqs)?.s, 'degree-reqs-bmath', 'not left without one because its faculty has two degrees');
  assert.equal(PE.degreeReqsFor([{ ...stat, dr: undefined }], reqs), null, 'and not guessed where the page doesn’t say');
});

test('requirements: the BA’s units by level, communication courses and breadth, in the calendars before they had a program of their own', async () => {
  const { artsCommunication, artsLevels } = await import('./lib/archivedegrees.mjs');
  // "minimum academic course units at the 200-level or above:", "Liberal Studies: 12.5,", "all major plans: 8.0." (ARTS-BA-Degree-Requirements.html)
  const lines = ['Three-Year General Academic Program', 'minimum academic course units at the 200-level or above: 8.0.', 'Honours Academic Program', '20 academic course units (40 courses),', 'minimum academic course units at the 200-level or above:', 'Liberal Studies: 12.5,', 'all major plans: 8.0.', 'for co-op:', 'minimum work-term units: 2.0,'].map((t, i) => [i, t]);
  assert.deepEqual(artsLevels(lines).map((x) => [x.only, x.r[0].u, x.r[0].min, x.r[0].ov]), [[{ type: 'Three-Year General' }, 8, 2, 1], [{ type: 'Honours', major: 'Liberal Studies' }, 12.5, 2, 1], [{ type: 'Honours', other: ['Liberal Studies'] }, 8, 2, 1]]);
  // "In the event a student fails ARTS 130, they must successfully complete ARTS 102." (to 2020–21)
  assert.deepEqual(artsCommunication([[0, 'All Arts students must fulfil the Undergraduate Communication Requirement; normally by successfully completing ARTS 130 and ARTS 140 (see Notes 1 and 2).'], [1, 'In the event a student fails ARTS 130, they must successfully complete ARTS 102.']]).r, [{ r: 'n', n: 1, c: ['ARTS130', 'ARTS102'] }, { r: 'n', n: 1, c: ['ARTS140'] }]);
  const level = /units at the 200-level or above$/;
  for (const year of [2019, 2021, 2023]) {
    const y = await plansOf(year);
    const ba = y.get('degree-reqs-ba-arts');
    const as = (major) => PE.forPlans(ba, [major]);
    const honours = as(y.get('h-history'));
    assert.deepEqual([16, 15].map((n) => counted(honours, run('HIST', 250, n)).sum(level)), [8, 7.5], `${year}: 8.0 units are enough`);
    assert.equal(counted(honours, `${run('HIST', 250, 15)} HIST111`).sum(level), 7.5, 'a 100-level course isn’t one of them');
    assert.deepEqual([25, 24].map((n) => counted(as(y.get('h-liberal-studies')), run('HIST', 250, n)).sum(level)), [12.5, 12], 'Liberal Studies’ own');
    const comm = (codes) => counted(honours, codes).rows.filter((r) => r.codes?.some((c) => /^ARTS1[34]0$/.test(c))).reduce((t, r) => t + r.got.length, 0);
    assert.deepEqual(['ARTS130 ARTS140', 'ARTS130'].map(comm), [2, 1]);
    // Breadth: an area's own subjects; "No more than one academic course unit (two courses) in the same discipline may count towards the
    // Social Sciences requirement"; the communication courses "do not fulfil any of the breadth requirements".
    const social = /^Social Sciences: 2\.0 units/;
    assert.equal(counted(honours, 'PSYCH101 PSYCH211 PSYCH212 SOC101').sum(social), 1.5, 'a third PSYCH course is no help');
    assert.equal(counted(honours, 'PSYCH101 PSYCH211 ECON101 SOC101').sum(social), 2);
    assert.equal(counted(honours, 'ARTS130 ARTS140').sum(/^Transdisciplinary Studies/), 0);
    assert.equal(counted(honours, 'BIOL110').sum(/^Transdisciplinary Studies/), 0.5, '“Also any course taken in another University of Waterloo faculty.”');
    assert.equal(counted(honours, 'FR1XX LANG1XX').sum(/^Languages and Cultures/), 1, '“Language courses accepted as transfer credits (e.g., LANG) may be counted”');
  }
  // "Undergraduate Communication Requirement", one line of the Bachelor of Global Business and Digital Arts' page (to 2022–23).
  assert.ok(JSON.stringify((await plansOf(2021)).get('h-global-business-and-digital-arts').req).includes('ARTS130'));
});

test('requirements: a breadth area keeps the subjects it had under their earlier codes', async () => {
  const { formerAreas } = await import('./lib/breadth.mjs');
  // "Renamed subject codes will count towards the same requirement that they applied to when they were active. … See previous Calendars.":
  // RS was one of the Humanities, and is RCS, one of the Languages and Cultures, from 2025–26.
  const says = 'Renamed subject codes will count towards the same requirement that they applied to when they were active. See previous Calendars.';
  const set = (year, humanities, languages, line) => {
    const list = [{ s: 'degree-reqs-ba-arts', n: 'Bachelor of Arts Degree Requirements', t: 'Degree Requirements', f: 'Faculty of Arts', req: [{ h: 'Breadth Requirements', r: [
      { t: `Humanities: 1.0 unit of ${humanities.join(', ')}`, u: 1, subj: [...humanities] },
      { t: `Languages and Cultures: 1.0 unit of ${languages.join(', ')}`, u: 1, subj: [...languages] },
      { t: 'Transdisciplinary Studies: 0.5 units of PACS, or any course from another faculty', u: 0.5, subj: ['PACS'], of: 'art' },
    ], l: [] }] }];
    finishYear(list, { linesOf: () => [[0, line]] });
    return { year, list };
  };
  const faculty = { ENGL: 'art', HIST: 'art', RS: 'art', RCS: 'art', FR: 'art', PACS: 'art', BIOL: 'sci' };
  const after = (line) => {
    const now = set(2026, ['CLAS', 'ENGL', 'HIST'], ['FR', 'RCS'], line);
    formerAreas([set(2024, ['CLAS', 'ENGL', 'HIST', 'RS'], ['FR'], ''), now]);
    return (codes) => ['Humanities', 'Languages and Cultures', 'Transdisciplinary Studies'].map((h) => counted(now.list[0], codes, { faculty }).sum(new RegExp(`^${h}`)));
  };
  const got = after(says);
  assert.deepEqual(got('RS110 HIST110'), [1, 0, 0], 'RS 110 is still a Humanities course');
  assert.deepEqual(got('RCS110 HIST110'), [0.5, 0.5, 0], 'RCS 110 is one of the Languages and Cultures');
  assert.deepEqual(got('RS110 RS121'), [1, 0, 0], 'and RS is no other area’s, nor “any course from another faculty”');
  assert.deepEqual(got('BIOL110'), [0, 0, 0.5]);
  assert.deepEqual(after('Nothing of the kind.')('RS110 HIST110'), [0.5, 0, 0], 'only where the calendar says so');
});

test('requirements: Environment’s units by level and communication courses, by major, and Health’s units by level', async () => {
  const { environmentLevels } = await import('./lib/archivedegrees.mjs');
  const level = /units at the 200-level or above$/;
  for (const year of [2019, 2022]) {
    const { pages } = (await archiveYears()).find((x) => x.year === year);
    const got = environmentLevels(pages.find((p) => /\/ENV-Overview-of-Academic-Plan-Requirements\.html$/.test(p.url)).html);
    // "Minimum units at or above 200-level | 13.5 (15.0 for Planning) | 8.5 | 13.5"
    assert.deepEqual([got.bes.map((x) => [x.only.type, x.only.major ?? null, x.r[0].u]), got.ki], [[['Honours', 'Planning', 15], ['Honours', null, 13.5], ['Three-Year General', null, 8.5]], 13.5], String(year));
    const y = await plansOf(year);
    const bes = y.get('degree-reqs-bes');
    const of = (slug) => PE.forPlans(bes, [y.get(slug)]);
    assert.deepEqual([30, 29].map((n) => counted(of('h-planning'), run('PLAN', 200, n)).sum(level)), [15, 14.5]);
    assert.deepEqual([27, 26].map((n) => counted(of('h-environment-and-business'), run('ENVS', 200, n)).sum(level)), [13.5, 13]);
    // "Environment and Business: ENVS 131", "Planning: PLAN 102 …": one each, and not another's.
    const asks = (slug) => counted(of(slug), '').rows.filter((r) => r.codes).map((r) => r.codes.join(' '));
    assert.deepEqual([asks('h-environment-and-business'), asks('h-planning').length, asks('h-international-development')], [['ENVS131'], 1, ['INDEV101']]);
  }
  const now = plansNow(2024).get('degree-reqs-bes');
  const planning = { ...plansNow(2024).get('h-planning') };
  assert.deepEqual(counted(PE.forPlans(now, [planning]), '').rows.filter((r) => r.codes).map((r) => r.codes.join(' ')), ['PLAN102'], '2024–25’s page says them by major too');
  // "… 20.0 units of which at least 10.0 total units are at or above the 200-level" (HEA-Honours-Health-Studies.html)
  const hs = (await plansOf(2021)).get('h-health-studies');
  assert.deepEqual([20, 19].map((n) => counted(hs, run('PHIL', 200, n)).sum(level)), [10, 9.5]);
});

test('requirements: an unspecified credit counts where any course of its subject and level would, and nowhere else', async () => {
  // The Discord report: ENGL 1XX toward the CS major's non-math courses. ("Ten non-math courses", breadth and depth, 2021–22.)
  const cs = (await plansOf(2021)).get('h-computer-science');
  const ten = 'ENGL1XX ENGL1XX ENGL3XX HIST1XX ECON1XX PSYCH1XX PHYS1XX BIOL1XX FR1XX GEOG1XX';
  const nonMath = /^A minimum of 5\.0 units of non-math courses$/;
  const all = counted(cs, ten);
  assert.equal(all.sum(nonMath), 5);
  assert.deepEqual([/humanities from/, /social sciences from/, /pure sciences from/, /pure and applied sciences from/].map((re) => all.sum(re)), [1, 1, 0.5, 0.5]);
  assert.equal(counted(cs, ten.replace(' GEOG1XX', '')).sum(nonMath), 4.5, 'nine of them are half a unit short');
  assert.equal(counted(cs, 'CS1XX MATH2XX STAT2XX PMATH3XX').sum(nonMath), 0, 'a math subject’s isn’t a non-math course');
  // Depth: "1.5 units with the same subject, including at least 0.5 unit at 300-level or higher".
  const depth = /^1\.5 units with the same subject, including/;
  assert.equal(counted(cs, 'ENGL1XX ENGL1XX ENGL3XX').sum(depth), 1.5);
  assert.ok((counted(cs, 'ENGL1XX ENGL1XX ENGL1XX').sum(depth) ?? 0) < 1.5, 'three at the 100-level aren’t depth');
  assert.ok((counted(cs, 'ENGL1XX HIST1XX ENGL3XX').sum(depth) ?? 0) < 1.5, 'nor two subjects');
  // The same in 2026–27, by faculty: "1.0 unit … chosen from the Faculty of Arts", "… Environment, Health, Science", "2.0 additional units".
  const now = plansNow(2026).get('h-computer-science-bcs');
  const four = counted(now, 'ENGL1XX HIST1XX PHYS1XX BIOL1XX ECON1XX PSYCH1XX GEOG2XX ENGL3XX');
  assert.deepEqual([/chosen from the Faculty of Arts/, /Faculties: Environment, Health, Science/, /^Complete 2\.0 additional units/].map((re) => four.sum(re)), [1, 1, 2]);
  // A course a rule names is that course: a credit by subject doesn't stand in for it.
  assert.equal(counted(only({ r: 'n', n: 1, c: ['ENGL109', 'COMMST100'] }), 'ENGL1XX').have, 0);
  assert.equal(counted(only({ r: 'n', n: 1, c: ['ENGL109', 'COMMST100'] }), 'ENGL109').have, 1);
  // At a level: ENGL 1XX is no 300-level course, and ENGL XXX (no level at all) counts only where any level does.
  const level = (n) => only({ t: 'ENGL courses', nc: 1, subj: ['ENGL'], ...n });
  assert.deepEqual([['ENGL1XX', { min: 3 }], ['ENGL3XX', { min: 3 }], ['ENGLXXX', { min: 3 }], ['ENGLXXX', {}], ['ENGL2XX', { min: 1, max: 1 }]].map(([c, n]) => counted(level(n), c).have), [0, 1, 0, 1, 0]);
});

test('requirements: depth from one subject, not a few of several', async () => {
  // 2024–25: "Complete 3 non-math courses, at least one of which is at the 200-, 300-, or 400-level, all from the same subject code"; 2021–22:
  // "Three (1.5 units) non-math courses, at least one must be at the 200-, 300-, or 400-level, from one of the following departments".
  for (const plan of [plansNow(2024).get('h-computational-mathematics'), (await plansOf(2021)).get('h-computational-mathematics')]) {
    const three = /non-math courses, at least one/;
    const have = (codes) => counted(plan, codes).row(three).got.length;
    assert.equal(have('BIOL130 BIOL150 BIOL239'), 3);
    assert.equal(have('BIOL130 CHEM120 PHYS234'), 1, 'three subjects: one course of each');
    assert.equal(have('BIOL110 BIOL130 BIOL150'), 2, 'none of them past the 100-level: one more still needed');
    assert.equal(have('ENGL109 ENGL210F ENGL251'), 0, 'a subject it doesn’t name');
  }
});

test('requirements: so many units at a level, where the calendar says it of the plan and not of one rule', async () => {
  const { levelMinimums } = PW;
  const major = { t: 'Major', tu: 20 };
  const list = [{ h: 'Required Courses', r: [{ r: 'all', c: ['HIST200', 'HIST350'] }, { t: '2.0 units of HIST courses', u: 2, subj: ['HIST'] }], l: [] }, { h: 'Approved Courses List', r: [{ t: '2 courses', nc: 2, pl: 1 }, { r: 'any', c: ['PSCI260', 'PSCI360', 'PSCI461'] }], l: [] }];
  const read = (t, plan = major) => levelMinimums([[0, t]], list, plan).map(({ t: _t, said: _said, ...n }) => n);
  // Knowledge Integration, Planning and Liberal Studies: of every course. (Kuali, 2024–25 on.)
  assert.deepEqual(read('At least 13.5 units must be at the 200-level or above.'), [{ u: 13.5, any: 1, min: 2, ov: 1 }]);
  // History: of a subject's, at one level. "2.0 units … at the 300-level": 400-level ones aren't those.
  assert.deepEqual(read('A minimum of 2.0 units of HIST courses must be at the 300-level.'), [{ u: 2, subj: ['HIST'], min: 3, max: 3, ov: 1 }]);
  // Liberal Studies: and so much of them in a faculty.
  assert.deepEqual(read('A minimum of 3.0 units must be at the 300-level or above, of which a minimum of 2.0 units must be courses offered by the Faculty of Arts.'), [{ u: 3, any: 1, min: 3, ov: 1 }, { u: 2, fa: 1, fac: ['art'], min: 3, ov: 1, at: 'A minimum of 3.0 units must be at the 300-level or above, of which a minimum of 2.0 units must be courses offered by the Faculty of Arts.' }]);
  // A minor's are of the courses it lists; its approved ones, where it says so.
  assert.deepEqual(read('1.0 unit must be at the 300-level or above.', { t: 'Minor', tu: 4 }), [{ u: 1, subj: ['HIST'], cs: ['PSCI360', 'PSCI461'], min: 3, ov: 1 }]);
  assert.deepEqual(read('A minimum of two courses from the approved courses lists must be at the 300-level or above.', { t: 'Minor' }), [{ nc: 2, subj: [], cs: ['PSCI360', 'PSCI461'], min: 3, ov: 1 }]);
  // Not a sentence with a condition it can't count, which stays for a student to read.
  assert.deepEqual(read('At least 2.0 units must be at the 400-level (excluding CHEM494A).'), []);
  assert.deepEqual(read('Normally, 3.0 units must be at the 300-level.'), []);
  // What a list of courses gets: a condition over courses other rules count, which adds none of its own.
  const plan = { s: 'x', n: 'X', t: 'Major', req: [{ h: 'Rules', r: [{ t: '3.0 units of HIST courses', u: 3, subj: ['HIST'] }, ...levelMinimums([[0, 'A minimum of 2.0 units of HIST courses must be at the 300-level.']], [], major)], l: [] }] };
  const at = (codes) => { const x = counted(plan, codes); return [x.need, x.have, x.done]; };
  assert.deepEqual(at('HIST301 HIST302 HIST303 HIST304 HIST101 HIST102'), [6, 6, true]);
  assert.deepEqual(at('HIST301 HIST302 HIST303 HIST401 HIST101 HIST102'), [6, 6, false], 'six courses, but three at the 300-level');
  // The older calendars' pages: "At least 1.5 PHYS lecture units must be at the 300-level or higher." (SCI-Physics-Minor.html, to 2022–23); the
  // same sentence in 2026–27 reads "Students must take a minimum of 1.5 units of PHYS lecture courses at the 300-level or above."
  const labs = { PHYS360A: ['Modern Physics Laboratory 1', 0.25], PHYS360B: ['Modern Physics Laboratory 2', 0.25], PHYS460A: ['Advanced Laboratory 1', 0.5], PHYS121L: ['Mechanics Laboratory', 0.25] };
  for (const minor of [(await plansOf(2021)).get('physics-minor'), plansNow(2026).get('physics-minor')]) {
    const lecture = /1\.5 (?:units of )?PHYS lecture/;
    assert.equal(counted(minor, 'PHYS334 PHYS342 PHYS356', { courses: labs }).sum(lecture), 1.5);
    assert.equal(counted(minor, 'PHYS334 PHYS342 PHYS234', { courses: labs }).sum(lecture), 1, 'a 200-level one isn’t');
    assert.equal(counted(minor, 'PHYS334 PHYS342 PHYS360A PHYS360B PHYS460A', { courses: labs }).sum(lecture), 1, 'nor a lab, whatever its number ends in');
  }
});

test('requirements: no more than the calendar lets count, for the plan, a rule, or its electives', async () => {
  const { capsOf, electiveCaps, pairOf, partLimits } = PW;
  // The sentences, as the calendars have them.
  assert.deepEqual(capsOf('Students may use no more than 1.0 unit of HIST 100-level courses.'), [{ u: 1, subj: ['HIST'], min: 1, max: 1, free: 1 }]);
  assert.deepEqual(capsOf('Students may use no more than two HIST courses at the 100-level to fulfil History plan requirements.'), [{ n: 2, subj: ['HIST'], min: 1, max: 1, free: 1 }]);
  assert.deepEqual(capsOf('A maximum of 3.0 SCI units may be counted toward this program.'), [{ u: 3, subj: ['SCI'] }]);
  assert.deepEqual(capsOf('No more than 1.0 PHYS lab unit can count toward this minor.'), [{ u: 1, subj: ['PHYS'], lb: 1 }]);
  assert.deepEqual(capsOf('A maximum of 1.0 Science lab unit, exclusive of CHEM120L and CHEM123L, is permitted.'), [{ u: 1, subj: ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'], lb: 1, no: ['CHEM120L', 'CHEM123L'] }]);
  assert.deepEqual(capsOf('A maximum of two of the following courses may be used to fulfil English Minor requirements: ENGL 210E, ENGL 210F, ENGL 309E/SPCOM 323.'), [{ n: 2, cs: ['ENGL210E', 'ENGL210F', 'ENGL309E', 'SPCOM323'], free: 1 }]);
  assert.deepEqual(capsOf('Students may complete a maximum of one course from GEOG316/PLAN351 and GEOG318/PLAN353.'), [{ n: 1, cs: ['GEOG316', 'PLAN351', 'GEOG318', 'PLAN353'] }]);
  for (const t of ['Normally, a maximum of 3.0 SCBUS units is permitted.', 'For Data Science majors, no more than one STAT course may be used.', 'A maximum of five years is permitted.', 'No more than 1.25 lab units.']) assert.equal(capsOf(t), null, t);
  assert.deepEqual(electiveCaps('For the 5.5 units of elective courses, students may use a maximum of 1.5 units of laboratory courses and a maximum of 3.0 units of SCI courses.'), [{ u: 1.5, lb: 1 }, { u: 3, subj: ['SCI'] }]);
  assert.deepEqual(pairOf('If CHEM494A is taken, CHEM494B must also be taken.'), { r: 'n', n: 1, c: ['CHEM494B'], ov: 1, wh: ['CHEM494A'] });
  assert.deepEqual(pairOf('If BIOL235 is taken, BIOL335L must also be taken in a subsequent term.')?.c, ['BIOL335L']);
  assert.equal(pairOf('If CHEM494A is taken, students should see an advisor.'), null);
  // History Minor, in an older calendar and today's: 8 HIST courses, two at the 100-level at most.
  for (const minor of [(await plansOf(2021)).get('history-minor'), plansNow(2024).get('history-minor')]) {
    assert.equal(counted(minor, 'HIST111 HIST112 HIST201 HIST202 HIST251 HIST252 HIST253 HIST254').done, true, 'two at the 100-level are fine');
    const three = counted(minor, 'HIST111 HIST112 HIST113 HIST202 HIST251 HIST252 HIST253 HIST254');
    assert.deepEqual([three.done, three.short], [false, 1], 'the third is a course short');
    assert.equal(counted(minor, 'HIST111 HIST112 HIST113 HIST202 HIST251 HIST252 HIST253 HIST254 HIST255').done, true, 'one more that counts makes it up');
  }
  // Biology, 2021–22: "A maximum of 3.0 SCI units may be counted toward this program.", of the whole degree, its electives too.
  const sci = (await plansOf(2021)).get('h-biology');
  const used = (codes) => [...counted(sci, codes).used].filter((c) => /^SCI/.test(c)).length + (counted(sci, codes).rows.find((r) => r.free)?.got ?? []).filter((c) => /^SCI/.test(c)).length;
  assert.deepEqual([6, 7].map((n) => used(run('SCI', 200, n))), [6, 6]);
  // Physics, 2026–27: "For the 5.5 units of elective courses, … a maximum of 3.0 units of SCI courses."
  const physics = plansNow(2026).get('h-physics');
  const free = (codes) => (counted(physics, codes).rows.find((r) => r.free)?.got ?? []).length;
  assert.deepEqual([free(run('SCI', 200, 6)), free(run('SCI', 200, 7)), free(`${run('SCI', 200, 7)} HIST111`)], [6, 6, 7]);
  // Psychology (BSc), 2024–25: of its 5.25 units of Science, "no more than 2.0 units of SCI courses" and "a minimum of 2.0 units at the
  // 300-level or above, exclusive of SCI courses".
  const psych = plansNow(2024).get('h-psychology-bsc');
  const science = /^Complete 5\.25 units of Science/;
  assert.equal(counted(psych, run('SCI', 200, 6)).sum(science), 2);
  const good = 'SCI200 SCI201 SCI202 SCI203 BIOL301 BIOL302 BIOL303 BIOL304 BIOL239 CHEM233 CHEM254';
  assert.equal(counted(psych, good).sum(science), 5.25);
  assert.ok(counted(psych, good.replace('BIOL304', 'BIOL241')).sum(science) < 5.25, 'three 300-level ones leave it short');
  // Said of one rule: "A maximum of 0.5 unit can be taken from the same grouping.", "no more than two courses … from the same subject code".
  const req = () => [{ h: 'Approved Courses List', r: [{ t: 'Complete 1.0 unit from the lists', u: 1, pl: 1 }, { r: 'any', c: ['A101', 'A102', 'AB103'] }, { r: 'any', c: ['B101', 'AB103'] }], l: [] }];
  const grouped = req();
  assert.deepEqual(partLimits([[0, 'For the approved courses requirement:'], [1, 'A maximum of 0.5 unit can be taken from the same grouping.']], grouped), ['A maximum of 0.5 unit can be taken from the same grouping.']);
  const two = (codes) => counted({ s: 'x', n: 'X', t: 'Minor', req: grouped }, codes).have;
  assert.deepEqual([two('A101 A102'), two('A101 B101'), two('A101 AB103'), two('AB103 B101')], [1, 2, 2, 2], 'one of each grouping; a course in both is in whichever has room');
  const same = req();
  partLimits([[0, 'For the approved courses requirement, a maximum of 0.5 unit can be from the same subject.']], same);
  assert.equal(same[0].r[0].ms, 0.5);
  // "Only one of PHYS267 or STAT202 may be used to fulfil the PHYS electives requirement."
  const either = [{ h: 'Electives', r: [{ r: 'n', n: 2, c: ['PHYS267', 'STAT202', 'PHYS334'] }], l: [] }];
  partLimits([[0, 'Only one of PHYS267 or STAT202 may be used to fulfil the PHYS electives requirement.']], either);
  assert.deepEqual(['PHYS267 STAT202', 'PHYS267 PHYS334'].map((c) => counted({ s: 'x', n: 'X', t: 'Major', req: either }, c).have), [1, 2]);
  // A pair: for who has the first of them, the second, whichever rule counts it.
  const pair = only({ r: 'n', n: 2, c: ['CHEM494A', 'CHEM494B', 'CHEM410', 'CHEM420'] }, pairOf('If CHEM494A is taken, CHEM494B must also be taken.'));
  assert.deepEqual(['CHEM410 CHEM420', 'CHEM494A CHEM494B', 'CHEM494A CHEM410', 'CHEM494B CHEM410'].map((c) => counted(pair, c).done), [true, true, false, true]);
});

test('requirements: courses an approved list adds to a subject’s count, as many as it says', () => {
  // Italian Studies Minor, 2024–25: "Complete 3.0 units of ITALST courses" and "Up to 1.0 unit of courses from the list of Approved Courses can be
  // used towards the ITALST unit requirement."
  const minor = plansNow(2024).get('italian-studies-minor');
  const italst = 'ITAL101 ITAL102 ITALST201 ITALST202 ITALST291 ITALST292';
  assert.equal(counted(minor, `${italst} CLAS205 FINE212`).done, true, 'two approved ones with four ITALST');
  assert.equal(counted(minor, `ITAL101 ITAL102 ITALST201 ITALST202 ITALST291 CLAS205 FINE212 LAT101`).short, 1, 'a third isn’t counted');
  assert.equal(counted(minor, `${italst} CLAS205 PHIL100`).short, 1, 'nor one that isn’t on the list');
});

test('requirements: “A or B” on one line of an “N of” list is one of the N, however many of the two are taken', async () => {
  // "Three of: MATH 237 Calculus 3 … or MATH 247 …, …" (MATH-Comb-and-Opt-Degree-Requirements.html, 2021–22)
  const co = (await plansOf(2021)).get('h-combinatorics-and-optimization');
  const three = (codes) => counted(co, codes).rows.find((r) => r.codes?.includes('MATH237') && r.codes.includes('CS466')).got.length;
  assert.equal(three('MATH237 CS462 CS466'), 3);
  assert.equal(three('MATH237 MATH247 CS466'), 2, 'the advanced version of the same course isn’t another');
  assert.equal(three('MATH247 PMATH334 PMATH348'), 2, 'nor one of the pair on another line');
  // "Two of: CS 480 … or CS 485 …" (Human-Computer Interaction Specialization, Computer Science, 2022–23)
  const hci = (await plansOf(2022)).get('computer-science-human-computer-interaction-specialization');
  const two = (codes) => counted(hci, codes).rows.find((r) => r.codes?.includes('CS480')).got.length;
  assert.deepEqual([two('CS480 CS485'), two('CS480 CS484'), two('CS454')], [1, 2, 1]);
});

test('requirements: what’s allowed only to who has another course', async () => {
  // "If CO255 is taken, the following courses can be used towards this requirement: CO 450 …" (2024–25 on); "Note: If CO 255 is taken, this
  // requirement can be satisfied by taking one of CO 450 to CO 471" (to 2023–24, MATH-Comb-and-Opt-Degree-Requirements.html).
  for (const plan of [(await plansOf(2019)).get('h-combinatorics-and-optimization'), (await plansOf(2021)).get('h-combinatorics-and-optimization'), plansNow(2026).get('h-combinatorics-and-optimization')]) {
    const optimization = (codes) => {
      const ev = counted(plan, codes);
      const at = ev.rows.findIndex((r) => r.kind === 'group' && /^1 of/.test(r.text));
      const row = at < 0 ? ev.rows.find((r) => r.codes?.includes('CO367') && r.kind === 'n' && r.want === 1) : ev.rows[at];
      return row.have ?? row.got.length;
    };
    assert.equal(optimization('CO250 CO367'), 1);
    assert.equal(optimization('CO250 CO450'), 0, 'CO 450 isn’t one of them without CO 255');
    assert.equal(optimization('CO255 CO450'), 1, 'and is with it');
    assert.equal(optimization('CO255 CO353'), 1, 'who has CO 255 can take one of the usual ones too');
  }
  const options = { g: 'n', n: 1, i: [{ r: 'n', n: 1, c: ['CO351', 'CO353'] }, { g: 'all', wh: ['CO255'], i: [{ t: 'If CO255 is taken, …', info: 1 }, { r: 'n', n: 1, c: ['CO450', 'CO452'] }] }] };
  const left = (codes) => PE.pools(only(options), new Map(codes.map((c) => [c, {}])), { courses: Object.fromEntries(['CO255', 'CO351', 'CO353', 'CO450', 'CO452'].map((c) => [c, [c, 0.5]])) }).flatMap((x) => x.codes).sort();
  assert.deepEqual([left([]).filter((c) => /^CO4/.test(c)), left(['CO255']).filter((c) => /^CO4/.test(c))], [[], ['CO450', 'CO452']], 'and only then is it suggested');
});

test('requirements: a lab is a lab by its title as well as by an L', async () => {
  // "0.5 PHYS lab unit 300-level or higher" (Physics and Astronomy, to 2022–23), where PHYS 360A is "Modern Physics Laboratory 1" (0.25).
  const courses = { PHYS360A: ['Modern Physics Laboratory 1', 0.25], PHYS360B: ['Modern Physics Laboratory 2', 0.25], PHYS370L: ['Electromagnetism Laboratory', 0.25], PHYS334: ['Quantum Physics 2', 0.5], ENGL208K: ['Detective Fiction', 0.5], ENGL208L: ['Race and the Literary Tradition', 0.5], ENGL208M: ['Travel Literature', 0.5], BIOL130L: ['Cell Biology Laboratory', 0.25] };
  const lab = only({ t: '0.5 PHYS lab unit 300-level or higher', u: 0.5, subj: ['PHYS'], min: 3, lb: 1 });
  const lecture = only({ t: '0.5 PHYS lecture unit 300-level or higher', u: 0.5, subj: ['PHYS'], min: 3, lec: 1 });
  const sum = (plan, codes) => counted(plan, codes, { courses }).sum(/PHYS/);
  assert.deepEqual([sum(lab, 'PHYS360A PHYS360B'), sum(lab, 'PHYS370L PHYS360A'), sum(lab, 'PHYS334')], [0.5, 0.5, 0]);
  assert.deepEqual([sum(lecture, 'PHYS360A PHYS360B'), sum(lecture, 'PHYS334')], [0, 0.5]);
  const english = only({ t: 'one ENGL lecture course', nc: 1, subj: ['ENGL'], lec: 1 });
  assert.equal(counted(english, 'ENGL208L', { courses }).have, 1, 'ENGL 208L is one of a series (208K, 208L, 208M), not a lab');
});

test('requirements: a count draws on its own list, or on all of its section’s when they’re all its', async () => {
  // "1.0 unit Mathematics from:" and its list, "0.5 unit Computer Science from:" and its own (Knowledge Integration, 2023–24).
  const two = only({ t: '1.0 unit Mathematics from:', u: 1, pl: 1 }, { r: 'list', c: ['MATH114', 'MATH115'] }, { t: '0.5 unit Computer Science from:', u: 0.5, pl: 1 }, { r: 'list', c: ['CS100', 'CS115'] });
  assert.deepEqual(['MATH114 MATH115 CS100', 'MATH114 CS100 CS115'].map((c) => counted(two, c).have), [3, 2]);
  const courses = Object.fromEntries(['MATH114', 'MATH115', 'CS100', 'CS115'].map((c) => [c, [c, 0.5]]));
  assert.deepEqual(PE.pools(two, new Map(), { courses }).map((x) => x.codes), [['MATH114', 'MATH115'], ['CS100', 'CS115']], 'what’s suggested for each too');
  // Nanotechnology Engineering, 2022–23: "Eight technical elective courses" over the NE ones, List 1 and List 2; "up to a maximum of four non-NE
  // technical elective courses", "Maximum of one technical elective from the following list" (List 1).
  const ne = (await plansOf(2022)).get('h-nanotechnology-engineering');
  const eight = (codes) => counted(ne, codes).row(/^Eight technical elective courses/).got.length;
  assert.equal(eight('NE335 NE344 NE345 NE353 NE381 BME386 BME393 BME550'), 8, 'three of List 2 are three of the eight');
  assert.equal(eight('NE335 NE344 NE345 BME386 BME393 BME550 BME587 CHE331'), 7, 'a fifth from outside NE isn’t');
  assert.equal(eight('NE335 NE344 NE345 NE353 NE381 CHE225 CIVE204 BME386'), 7, 'nor a second from List 1');
  // Computer and Electrical Engineering, to 2023–24: "a total of eight technical electives": three of 3B's list and five more, from it, from the
  // list of 4A and 4B's, and "At least one TE, to a maximum of two, … from another engineering … plan".
  for (const [year, slug, third] of [[2019, 'h-computer-engineering', 'ECE320 ECE351 ECE313'], [2021, 'h-electrical-engineering', 'ECE313 ECE331 ECE320'], [2023, 'h-computer-engineering', 'ECE320 ECE351 ECE313']]) {
    const plan = (await plansOf(year)).get(slug);
    const got = (codes) => { const ev = counted(plan, `${third} ${codes}`); return [ev.row(/^Five more technical electives/).got.length, ev.row(/ECE 406/).got.length, ev.row(/from another engineering/).got.length]; };
    assert.deepEqual(got('ECE414 ECE423 ECE445 ECE455 SYDE522'), [5, 3, 1], `${year} ${slug}`);
    assert.deepEqual(got('ECE414 ECE423 ECE445 ECE455 ECE458'), [5, 3, 0], 'eight ECE ones leave out the one from another plan');
    assert.deepEqual(got('ECE414 ECE423 SYDE522 CHE331 ME351'), [4, 2, 1], 'two from other plans at most');
    assert.deepEqual(got('ECE414 ECE423 ECE445 SYDE522 HIST200'), [4, 3, 1], 'and nothing that’s no engineering course');
  }
  // "At least three of the four TEs must be CIVE courses." (Transportation Specialization): of the four it lists.
  const roads = (await plansOf(2021)).get('civil-engineering-transportation-specialization');
  const three = /must be CIVE courses/;
  assert.equal(counted(roads, 'CIVE343 CIVE440 CIVE484 PLAN416').done, true);
  assert.deepEqual([counted(roads, 'CIVE343 CIVE440 PLAN416 PLAN477 CIVE204').row(three).got.length, counted(roads, 'CIVE343 CIVE440 PLAN416 PLAN477 CIVE204').done], [2, false], 'a CIVE course of the major isn’t one');
  // "Complete 3 courses from any additional List 1 courses or from the list of courses below." (Pollution and Restoration, Environmental
  // Engineering, 2026–27)
  const enve = plansNow(2026).get('enve-pollution-and-restoration-specialization');
  assert.equal(counted(enve, 'ENVE417 ENVE418 ENVE573 EARTH444 GEOG304').done, true, 'one more of List 1 and two of List 2');
  assert.equal(counted(enve, 'ENVE417 ENVE418 EARTH444 GEOG304 ENVE391').short, 1, 'not a course on neither');
});

test('requirements: a list that offers a subject’s courses offers them', async () => {
  // Human Rights Minor, 2022–23: "any additional HRTS courses"; Visual Culture: "any FINE studio course, to a maximum of 1.0 unit", "DAC courses".
  const rights = (await plansOf(2022)).get('human-rights-minor');
  const four = (codes) => counted(rights, codes).row(/^four courses from the following list/).got.length;
  assert.deepEqual([four('GSJ102 HRTS390 HRTS391 HRTS400'), four('GSJ102 PACS201 PHIL200 HRTS400')], [4, 2]);
  const visual = (await plansOf(2022)).get('3g-visual-culture');
  const eight = (codes) => counted(visual, codes).row(/^eight courses chosen/).got.length;
  assert.equal(eight('FINE100 FINE130 DAC201 DAC202 ANTH348 ARCH246 FINE212 FINE213'), 8);
  assert.equal(eight('FINE100 FINE130 FINE228 FINE230 DAC201 DAC202 ANTH348 ARCH246'), 6, 'four studio courses are 2.0 units: two of them count');
  // 2024–25 on: "Choose any additional SDS or SOCWK courses at the 200-level or above", "Choose courses from any of the following subject codes:
  // AFM, BUS, COMM, ECON, HRM, MSE, STV", "Choose from any additional ARABIC and/or SI courses".
  const sds = plansNow(2024).get('social-development-studies-minor');
  const approved = (codes) => counted(sds, `SDS131R SDS150R SOCWK120R SDS210R SDS220R ${codes}`).sum(/^Complete 1\.5 additional units from the approved courses/);
  assert.deepEqual([approved('SOCWK220R SDS310R LS223'), approved('SOCWK220R SDS310R SOCWK100R')], [1.5, 1], 'a 100-level one isn’t at the 200-level or above');
  const business = plansNow(2024).get('ms-business-specialization');
  const three = (codes) => counted(business, codes).row(/^Complete 3 additional courses from this list/).got.length;
  assert.deepEqual([three('HRM200 STV202 PACS202'), three('HRM200 STV202 PSYCH101')], [3, 2]);
  const arab = plansNow(2026).get('studies-in-islamic-and-arab-cultures-minor');
  const unit = (codes) => counted(arab, `SI121R SI131R ARABIC101R ARABIC102R SI200R SI210R ${codes}`).sum(/^Complete 1\.0 additional unit/);
  assert.deepEqual([unit('SI330R ARABIC201R'), unit('HIST230 SI330R'), unit('HIST111 SI330R')], [1, 1, 0.5]);
});

// The least units a plan's rules can be met with, as the evaluator reads them (its rows say which rules total others, or point at a list
// that asks for its own courses).
const leastUnits = (plan, courses, faculty = FAC) => {
  const rows = new Map(PE.evaluate({ ...plan, tu: undefined, tsub: undefined }, new Map(), { courses, faculty }).rows.map((r) => [r.key, r]));
  const of = (c) => (/^(?:PD|WKRPT|COOP|PDARCH)\d/.test(c) ? 0 : courses[c]?.[1] ?? 0.5);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  let labs = 0; // (the labs of the sets it chooses between, which "2.0 units … at any level" can count: lab)
  const counting = [];
  const node = (n, key, choosing) => {
    if (n.g === 'n') return sum(n.i.map((x, j) => node(x, `${key}.${j}`, true)).sort((a, b) => a - b).slice(0, n.n ?? 1));
    if (n.g) return sum(n.i.map((x, j) => node(x, `${key}.${j}`, choosing)));
    if (n.ov || n.sl || n.info || n.ls || n.dp || rows.get(key)?.ref || rows.get(key)?.sum === true) return 0;
    if (n.r === 'all') return sum(n.c.map(of));
    if (n.r === 'n') return n.u ?? sum(n.c.map(of).sort((a, b) => a - b).slice(0, n.n ?? 1));
    if (n.lab) counting.push(n.u);
    return n.r ? 0 : n.u ?? (n.nc ?? 0) * 0.5;
  };
  const choices = (n) => (n.g === 'n' ? sum(n.i.map((x) => sum((x.i ?? [x]).flatMap((y) => (y.r === 'all' ? y.c : [])).filter((c) => /\dL$/.test(c)).map(of))).sort((a, b) => a - b).slice(0, n.n ?? 1)) : n.g ? sum(n.i.map(choices)) : 0);
  const section = (s, key) => {
    labs += sum((s.r ?? []).map(choices));
    const own = sum((s.r ?? []).map((n, j) => node(n, `${key}.${j}`, false)));
    const total = Math.max(0, ...(s.r ?? []).map((n, j) => (rows.get(`${key}.${j}`)?.sum === true ? n.u ?? n.nc * 0.5 : 0)));
    return own + Math.max(total, sum((s.l ?? []).map((l, j) => section(l, `${key}.l${j}`))));
  };
  const all = sum(plan.req.map((s, j) => section(s, `s${j}`)));
  return Math.round((all - sum(counting.map((u) => Math.min(u, labs)))) * 100) / 100;
};

test('requirements: no plan’s rules come to more than the units its page says it takes', async () => {
  // Every plan of the five archived calendars that states a total. (Terms' electives counted beside the lists they're from, a list read
  // twice, electives on top of a total that holds them, labs at half a unit…: 83 plan-years of the eight calendars once did.)
  const over = [];
  let stated = 0;
  for (const year of [2019, 2020, 2021, 2022, 2023]) {
    const courses = (await coursesIn(year)).catalog;
    for (const p of (await plansOf(year)).values()) {
      const total = p.tu ?? p.tsub?.u;
      if (!total) continue;
      stated++;
      const u = leastUnits(p, courses);
      if (u > total + 1e-9) over.push(`${year} ${p.s} ${u} of ${total}`);
    }
  }
  assert.ok(stated > 1000, `${stated} plans state a total`);
  // The calendar's own: "participation in at least two terms of Music Ensemble …; which may not be counted as part of the eight course
  // requirement.", and "eight academic course units (16 courses)" that come to more while HIST 450 was a 1.0-unit course.
  const medieval = (y) => ['4g', 'h'].map((k) => `${y} ${k}-medieval-studies 8.5 of 8`);
  assert.deepEqual(over.sort(), [2019, 2020, 2021, 2022, 2023].flatMap((y) => [...(y < 2021 ? medieval(y) : []), `${y} music-minor 4.5 of 4`]));
  // And the records of 2024–25 on: "Complete 1 approved elective" in a term is where one of the nine of "Complete nine approved electives: …"
  // goes, and not a tenth.
  for (const [year, slug, total] of [[2024, 'h-biomedical-engineering', 22.13], [2026, 'h-systems-design-engineering', 21.63], [2026, 'artificial-intelligence-option', 3], [2024, '3g-classical-studies', 6], [2024, 'h-science-and-business', 21], [2026, 'h-science', 21], [2026, 'h-physics', 21]]) {
    const p = plansNow(year).get(slug);
    const u = leastUnits(p, recordedCourses);
    assert.ok((p.tu ?? p.tsub.u) === total && u <= total + 1e-9 && u > total - 8.1, `${slug}: ${u} of ${total}`);
  }
});

test('requirements: what the calendar asks of some of a rule’s courses', async () => {
  const y = await plansOf(2021);
  const meets = (plan, codes, courses) => { const x = counted(plan, codes, { courses }); return x.done ? 'done' : `short ${x.short}${x.unknown ? '+' : ''}`; };
  // "eight additional courses at the 200-level or above, three of which must be in SDS, and three of which must be at the 400-level"
  const sds = y.get('4g-social-development-studies');
  const core = 'SDS131R SDS150R SDS250R SDS251R PSYCH101R PSYCH253R SOC101R SOCWK120R';
  assert.equal(meets(sds, `${core} PSYCH212R PSYCH213R PSYCH226R SOC450R SOC490R SDS301R SDS302R SDS401R`), 'done');
  assert.equal(meets(sds, `${core} PSYCH212R PSYCH213R PSYCH226R SOC450R SOC490R PSYCH312R SDS302R SDS401R`), 'short 1', 'two in SDS');
  assert.equal(meets(sds, `${core} PSYCH212R PSYCH213R PSYCH226R SOC450R SOC398R SDS301R SDS302R SDS401R`), 'short 1', 'two at the 400-level');
  // "Three additional courses, one of which must be from Math and one from Engineering, from"
  const ai = y.get('computer-science-artificial-intelligence-specialization');
  assert.deepEqual(['CO367 STAT341 ECE423', 'CO367 STAT341 CS452', 'ECE423 ECE481 MTE544'].map((three) => meets(ai, `CS486 CS492 CS480 SE380 ${three}`)), ['done', 'short 1', 'short 1']);
  // "of the Peace and Conflict Studies approved courses, students must take courses offered by at least three different disciplines"
  const pacs = y.get('3g-peace-and-conflict-studies');
  const six = 'PACS201 PACS202 PACS311 PACS313 PACS316 PACS318 HIST210 HIST220 HIST221 HIST223 LS222';
  assert.deepEqual(['PSCI150', 'LS224'].map((c) => meets(pacs, `${six} ${c}`)), ['done', 'short 1']);
  // "three additional courses, of which one must be at the 300-level or above:", over two of its lists.
  const smf = y.get('sexuality-marriage-and-family-studies-minor');
  const five = 'SMF101 SMF207 SMF310 SMF204 SMF304 ENGL108E SMF200';
  assert.deepEqual(['SDS353R', 'SDS210R'].map((c) => meets(smf, `${five} ${c}`)), ['done', 'short 1']);
  // "of the 16 courses from the lists above, at least four must be in each of DAC, SPCOM, and THPERF": over all of them.
  const arts = y.get('h-communication-arts-and-design-practice');
  const fifteen = 'SPCOM101 SPCOM149 DAC201 DAC202 SPCOM100 THPERF102 DAC302 DAC305 SPCOM226 THPERF246 THPERF282 SPCOM300 SPCOM401 SPCOM402 DAC300';
  const [four, three] = ['THPERF374', 'SPCOM420'].map((c) => counted(arts, `${fifteen} ${c}`));
  assert.deepEqual([four, three].map((x) => [x.short, x.done, x.got(/courses in THPERF$/).split(' ').length]), [[0, true, 4], [0, false, 3]], 'sixteen courses either way');
  // "a minimum of 1.5 units chosen from CHEM 310, …, with a minimum of 0.5 unit chosen from CHEM 310 and CHEM 313"
  const chem = (codes) => counted(y.get('h-chemistry'), codes).rows.find((r) => r.codes?.join(' ') === 'CHEM310 CHEM313 CHEM323 CHEM350 CHEM360').got.length;
  assert.deepEqual(['CHEM310 CHEM323 CHEM350', 'CHEM323 CHEM350 CHEM360'].map(chem), [3, 2]);
});

test('requirements: the same, in the later calendars’ Additional Constraints', async () => {
  const meets = (plan, codes, courses = recordedCourses) => { const x = counted(plan, codes, { courses }); return x.done ? 'done' : `short ${x.short}${x.unknown ? '+' : ''}`; };
  const now = plansNow(2026);
  const then = plansNow(2024);
  // "For the 4.0 additional units of approved courses:" "1.5 units must be SDS courses." "1.5 units must be at the 400-level or above."
  const sds = now.get('h-social-development-studies');
  const core = 'SDS131R SDS150R SDS250R SDS251R PSYCH101R PSYCH253R SOC101R SOCWK120R PSYCH212R PSYCH213R PSYCH226R SOC450R';
  assert.equal(meets(sds, `${core} SOC490R SDS301R SDS302R SDS401R`), 'done');
  assert.equal(meets(sds, `${core} SOC490R PSYCH312R SDS302R SDS401R`), 'short 1', 'the four SDS courses it requires aren’t those');
  assert.equal(meets(sds, `${core} SOC398R SDS301R SDS302R SDS401R`), 'short 0+', 'two at the 400-level');
  // 'For the "Complete 4 of" requirement, one course must be from the Faculty of Mathematics and one course must be from the Faculty of
  // Engineering.'
  const ai = now.get('cs-artificial-intelligence-specialization');
  assert.deepEqual(['CO367 STAT341 CS452 ECE423', 'CO367 STAT341 CS452 CS484', 'ECE423 ECE481 MTE544 SYDE556'].map((four) => meets(ai, `CS486 CS492 CS480 ${four}`)), ['done', 'short 1', 'short 1']);
  // "Of the required approved courses:" "Students must take courses offered by at least three different disciplines (subject codes)."
  const pacs = now.get('3g-peace-and-conflict-studies');
  const three = /^Complete 3\.0 units of additional PACS courses or from/;
  const disciplines = (codes) => counted(pacs, `PACS201 PACS202 PACS311 PACS313 PACS316 PACS401 ${codes}`, { courses: recordedCourses }).sum(three);
  assert.deepEqual(['HIST210 HIST221 HIST223 HIST226 LS222 PSCI150', 'HIST210 HIST221 HIST223 HIST226 LS222 LS224'].map(disciplines), [3, 2.5]);
  // "Of the 5.0 units of approved courses:" "At least 1.5 units must be in BIOL courses and 1.0 unit must be in CHEM courses."
  const bio = (codes) => { const x = counted(then.get('h-biochemistry'), codes, { courses: recordedCourses }); return [x.sum(/^At least 1\.5 units must be in BIOL/), x.sum(/^1\.0 unit must be in CHEM/)]; };
  assert.deepEqual([bio('BIOL431 BIOL433 BIOL441 CHEM383 CHEM430'), bio('BIOL431 BIOL433 CHEM383'), bio('BIOL130 BIOL239 BIOL240 CHEM220 CHEM221')], [[1.5, 1], [1, 0.5], [0, 0.5]], 'of the approved ones, not the required');
  // "Approved courses: 2.0 units must be courses at the 400-level."
  const chem = (codes) => counted(now.get('h-chemistry'), `CHEM224L CHEM209 CHEM333 ${codes}`, { courses: recordedCourses }).sum(/^Complete 2\.5 units from the following list/);
  assert.deepEqual(['CHEM400 CHEM404 CHEM430 CHEM432', 'CHEM400 CHEM404 CHEM430 CHEM323'].map(chem), [2.5, 2]);
  // "Students must complete one approved course at the 300-level or above."
  const rj = then.get('restorative-justice-diploma');
  assert.deepEqual(['BLKST103 HIST323', 'BLKST103 COMMST103'].map((two) => meets(rj, `PACS331 INDG201 PACS202 PACS329 ${two}`)), ['done', 'short 1']);
  // Of all a plan's courses: "At least three courses must be MSE-labelled courses."
  const option = now.get('management-science-option');
  const [mse, not] = ['MSE211 MSE331 MSE332 HRM200 SYDE533 CIVE343', 'PSYCH238 MSE331 MSE332 HRM200 SYDE533 CIVE343'].map((codes) => counted(option, codes, { courses: recordedCourses }));
  assert.deepEqual([mse, not].map((x) => [x.short, x.done]), [[0, true], [0, false]], 'six courses either way');
  // "At least one course must be from the Faculty of Mathematics and at least one course must be from the Faculty of Engineering."
  const faculties = (codes) => { const x = counted(now.get('artificial-intelligence-option'), codes, { courses: recordedCourses }); return [/Faculty of Mathematics$/, /Faculty of Engineering$/].map((re) => x.row(re).got.length); };
  assert.deepEqual([faculties('CS485 STAT341 CS484'), faculties('CS485 ECE423')], [[1, 0], [1, 1]]);
  // "… students must take a minimum of four courses in each of COMMST, DAC, and THPERF." "Students must take a minimum of one course at the
  // 400-level and a minimum of three courses at the 300-level or above."
  const arts = counted(now.get('h-communication-arts-and-design-practice'), 'COMMST101 COMMST210 COMMST228 DAC200 DAC201 DAC300 DAC400 THPERF271 THPERF282 THPERF376', { courses: recordedCourses });
  assert.deepEqual([/courses in COMMST$/, /courses in DAC$/, /courses in THPERF$/, /one course at the 400-level$/, /three courses at the 300-level or above$/].map((re) => arts.row(re).got.length), [3, 4, 3, 1, 3]);
  // "In List 1, the two courses must be in different subject codes.", of its choice of lists.
  const comp = then.get('h-computational-mathematics');
  const list1 = (codes) => counted(comp, codes).rows.find((r) => r.kind === 'group' && /^2 of/.test(r.text) && r.need === 2).have;
  assert.deepEqual([list1('CS245 CO250'), list1('CS245 CS246'), list1('CS245 CS246 AMATH250'), list1('CO250 CO255')], [2, 1, 2, 1]);
  // "BIOL382 counts as an AMATH course for the purpose of the “at least two different subject codes” requirement."
  const minor = now.get('computational-mathematics-minor');
  const kinds = (codes) => counted(minor, codes, { courses: recordedCourses }).rows.find((r) => r.codes?.includes('BIOL382') && r.kind === 'n')?.got.length;
  assert.deepEqual([kinds('BIOL382 AMATH343 AMATH382'), kinds('BIOL382 AMATH343 CO370')], [minor.req[0].l[0].r[0].ds ? 2 : 3, 3]);
});

test('requirements: courses the calendar says can’t count toward a plan count toward none of it, its electives included', async () => {
  const { outOf } = await import('./lib/archiveprograms.mjs');
  // The sentences, as the pages have them: one line of a few sentences, for English.
  assert.deepEqual(outOf('ECON 201 does not fulfil Economics course requirements for any Economics major plan.'), { c: ['ECON201'], s: [], of: 'plan' });
  assert.deepEqual(outOf('ECON 201, ECON 211, and ECON 221 do not fulfil Economics course requirements for the Honours Mathematical Economics plan.').c, ['ECON201', 'ECON211', 'ECON221']);
  assert.deepEqual(outOf('Students may not take the following courses for credit: CHEM 266, CHEM 266L.'), { c: ['CHEM266', 'CHEM266L'], s: [], of: 'plan' });
  assert.equal(outOf('Students who do not fulfil Economics course requirements should see an advisor.'), null);
  // Economics (ARTS-Honours-Economics.html): "five additional ECON courses at the 200-level or above, two of which must be at the 400-level".
  const y = await plansOf(2021);
  const five = (codes) => counted(y.get('h-economics'), codes).row(/^five additional ECON/).got.length;
  assert.deepEqual([five('ECON231 ECON254 ECON301 ECON401 ECON402'), five('ECON201 ECON254 ECON301 ECON401 ECON402')], [5, 4]);
  // English Minor: "The following English courses do not fulfil English course requirements for any English plan, including the Minor: ENGL 119,
  // ENGL 129R/EMLS 129R, …"
  const three = (codes) => counted(y.get('english-minor'), codes).row(/^three additional ENGL/).got.length;
  assert.deepEqual([three('ENGL108E ENGL208C ENGL306A'), three('ENGL119 ENGL208C ENGL306A'), three('ENGL193 ENGL192 ENGL306A')], [3, 2, 1]);
  // "PHYS121 is a requirement for the Honours Applied Mathematics academic plan and cannot be used towards this Specialization."
  const physics = (codes) => counted(y.get('applied-mathematics-physics-specialization'), codes).row(/^4\.0 units, at least/).sum;
  assert.deepEqual([physics('PHYS122 PHYS234'), physics('PHYS121 PHYS234')], [1, 0.5]);
  // "The following cannot be used towards this academic plan:" over CHEM 266 … (Chemistry, 2026–27): no elective of its 20.0 units either.
  const chem = plansNow(2026).get('h-chemistry');
  const left = (codes) => counted(chem, codes, { courses: recordedCourses }).row(/^Electives and other courses/).got.length;
  assert.deepEqual([left('PHIL145 ECON101'), left('PHIL145 CHEM266')], [2, 1]);
  // "Courses transferred from other institutions without a specific course equivalency to one of the courses in the four disciplines above
  // cannot be counted" (Social Development Studies, to 2021–22): an unspecified SDS credit from before first year, not one planned.
  const sds = y.get('social-development-studies-minor');
  const grid = (row) => { const m = new Map(); PE.addPlanned(m, 'SDS2XX', { units: 0.5, row }); return PE.evaluate(sds, m, { faculty: FAC }).rows.find((r) => /^five additional courses/.test(r.text ?? '')).got.length; };
  assert.deepEqual([sds.nt, grid(-1), grid(3)], [1, 0, 1]);
  assert.equal((await plansOf(2022)).get('social-development-studies-minor').nt, undefined, 'the year after, they may');
});

test('requirements: a Music Ensemble is asked for beside a Music plan’s courses, and is none of them', async () => {
  // "participation in at least two terms of Music Ensemble: MUSIC 116, MUSIC 117, MUSIC 216, MUSIC 217, MUSIC 316, MUSIC 317; which may not be
  // counted as part of the eight course requirement." (ARTS-Music-Minor.html); the majors say six terms, and leave the codes to the minor.
  const y = await plansOf(2021);
  const eight = 'MUSIC110 MUSIC270 MUSIC222 MUSIC240 MUSIC246 MUSIC253 MUSIC254 MUSIC255';
  const minor = (codes) => { const x = counted(y.get('music-minor'), codes); return [x.short, x.done]; };
  assert.deepEqual(minor(`${eight} MUSIC116 MUSIC117`), [0, true]);
  assert.deepEqual(minor(eight), [2, false], 'eight courses and no ensemble');
  assert.deepEqual(minor(eight.replace('MUSIC254 MUSIC255', 'MUSIC116 MUSIC117')), [2, false], 'an ensemble isn’t one of the eight');
  const major = counted(y.get('h-music'), 'MUSIC116 MUSIC117 MUSIC216 MUSIC217 MUSIC316');
  const six = major.rows.find((r) => r.codes?.join(' ') === 'MUSIC116 MUSIC117 MUSIC216 MUSIC217 MUSIC316 MUSIC317' && r.kind === 'n');
  assert.deepEqual([six.want, six.got.length], [6, 5]);
  const now = plansNow(2026).get('music-minor');
  const today = (codes) => { const x = counted(now, codes, { courses: recordedCourses }); return [x.short, x.done]; };
  assert.deepEqual([today('MUSIC110 MUSIC270 MUSIC222 MUSIC240 MUSIC246 MUSIC253 MUSIC254 MUSIC255 MUSIC416 MUSIC417'), today('MUSIC110 MUSIC270 MUSIC222 MUSIC240 MUSIC246 MUSIC253 MUSIC416 MUSIC417 MUSIC116 MUSIC117')], [[0, true], [2, false]]);
});

test('requirements: Honours and General Science: 100-level BIOL past first year’s, and labs past the most that count', async () => {
  // "100-level BIOL courses count as 200-level courses if they are not used to satisfy Year One sequences" (SCI-Honours-Science5.html); "100-level
  // BIOL courses taken, but not required towards the Year One lecture unit requirement, count as 200-level courses." (from 2024–25)
  const sci = (await plansOf(2021)).get('h-science');
  const first = 'CHEM120 CHEM120L CHEM123 CHEM123L PHYS111 PHYS111L PHYS112 PHYS112L';
  const four = (plan, codes, courses) => counted(plan, codes, { courses }).sum(/^4\.0 units (?:must be 200-level|of BIOL, CHEM, EARTH, MNS, PHYS or SCI courses at the 200-level)/);
  assert.equal(four(sci, `${first} BIOL110 BIOL130 BIOL201`), 1.5, 'with two other Year One sequences');
  assert.equal(four(sci, 'CHEM120 CHEM120L CHEM123 CHEM123L BIOL110 BIOL130 BIOL201'), 0.5, 'not the two that are one of the sequences');
  assert.equal(four(sci, `${first} EARTH121 CHEM121 BIOL201`), 0.5, 'nor another subject’s');
  const now = plansNow(2026).get('h-science');
  assert.ok(JSON.stringify(now.req).includes('"up":["BIOL"]'));
  // "A maximum of 2.0 lab units count towards the total units."; "Science laboratory courses taken beyond 2.0 units will not count toward unit
  // requirements"; "A minimum of 19.0 units must be lecture courses."
  assert.deepEqual(PW.capsOf('Science laboratory courses taken beyond 1.0 unit will not count toward unit requirements, but will be included in both cumulative averages.'), [{ u: 1, subj: ['BIOL', 'CHEM', 'EARTH', 'MNS', 'PHYS', 'SCI'], lb: 1 }]);
  assert.deepEqual(PW.capsOf('Labs taken beyond 2.0 units will not count toward unit requirements, but will be included in both cumulative averages.'), [{ u: 2, lb: 1 }]);
  const lectures = (codes) => counted(now, codes, { courses: recordedCourses }).sum(/^A minimum of 19\.0 units must be lecture courses/);
  assert.deepEqual([lectures('BIOL130 BIOL130L'), lectures('BIOL130 BIOL239')], [0.5, 1]);
  // "A minimum of 7.5 units must be lecture courses at the 200-level or above." (General Science, 2024–25), BIOL 110 with no sequence of it.
  const gen = plansNow(2024).get('3g-science');
  const seven = (codes) => counted(gen, codes, { courses: recordedCourses }).sum(/^A minimum of 7\.5 units must be lecture courses at the 200-level/);
  assert.deepEqual([seven('CHEM120 CHEM120L CHEM123 CHEM123L PHYS111 PHYS111L PHYS112 PHYS112L BIOL110 BIOL239 HIST200'), seven('CHEM120 CHEM123 HIST100')], [1.5, 0]);
});

test('requirements: courses in pairs, or in a language', async () => {
  // "If AFM326 is taken, it must be paired with AFM426." "No more than one of AFM415, AFM416, AFM417 can be taken." "The following courses must be
  // taken in pairs, but not more than one of the following pairs can be taken: AFM328 and AFM329. AFM328 and AFM428. AFM329 and AFM429."
  const cpa = plansNow(2026).get('cpa-finance-specialization');
  const rest = 'ACTSC231 CO372 CS335 STAT334 MATH237 MATH239';
  const two = (codes) => { const x = counted(cpa, `${rest} ${codes}`, { courses: recordedCourses }); return x.done; };
  // (A pair is half a unit: 0.25 each.)
  assert.deepEqual(['AFM328 AFM329 AFM322', 'AFM328 AFM428 AFM322', 'AFM321 AFM322', 'AFM415 AFM322', 'AFM326 AFM426 AFM322'].map(two), [true, true, true, true, true]);
  assert.deepEqual(['AFM328 AFM429 AFM322', 'AFM328 AFM329 AFM428 AFM429', 'AFM415 AFM416', 'AFM326 AFM322 AFM377'].map(two), [false, false, false, false]);
  assert.deepEqual(PW.coursePairs([[0, 'For the approved courses:'], [1, 'The following courses must be taken in pairs, but not more than one of the following pairs can be taken:'], [2, 'AFM328 and AFM329.'], [2, 'AFM328 and AFM428.'], [1, 'Another line.']]).read.length, 3, 'the pairs under it, and no more');
  // "… students must choose to take ACTSC372 or ECON371, as well as STAT331 or ECON 421."
  const econ = plansNow(2026).get('h-mathematical-economics-bmath');
  const chosen = (codes) => counted(econ, codes, { courses: recordedCourses }).rows.filter((r) => ['ACTSC372 ECON371', 'STAT331 ECON421'].includes(r.codes?.join(' '))).map((r) => r.got.length);
  assert.deepEqual([chosen('ECON371 ECON421'), chosen('ACTSC372'), chosen('ACTSC371 STAT330')], [[1, 1], [1, 0], [0, 0]]);
  // "All four language courses must be in one language that is not the student's first language, or two in each of two languages …"
  const als = plansNow(2024).get('applied-language-studies-minor');
  const languages = (codes) => counted(als, `APPLS205R APPLS301 APPLS302 APPLS304R ${codes}`, { courses: recordedCourses }).short;
  assert.deepEqual(['FR151 FR152 FR250 FR251', 'FR151 FR152 GER101 GER102', 'FR151 FR152 FR250 GER101', 'FR151 GER101 ITAL101 SPAN101'].map(languages), [0, 0, 1, 2]);
  // "Two courses (1.0 unit) in the same second language (e.g., FR 151/FR 152 Basic French, …)" (Knowledge Integration, 2020–21)
  const integ = (await plansOf(2020)).get('h-knowledge-integration');
  const ki = (codes) => counted(integ, codes).row(/same second language/).got.length;
  assert.deepEqual([ki('FR151 FR152'), ki('SPAN101 GER101'), ki('ENGL109 ENGL200A')], [2, 1, 0]);
});

test('requirements: conditions the older calendars put beside a list or under it', async () => {
  const y = await plansOf(2020);
  // "at least 3.0 units from List A, including at least one capstone course", over "Capstone Courses:", a heading of its own.
  const geog = y.get('geography-and-environmental-management-climate-change-and-environment-specialization');
  const { catalog } = await coursesIn(2020);
  const listA = (codes) => counted(geog, codes, { courses: catalog }).sum(/^at least 3\.0 units from List A/);
  assert.deepEqual([listA('GEOG304 GEOG306 GEOG307 GEOG309 GEOG408'), listA('GEOG304 GEOG306 GEOG307 GEOG309 GEOG356 GEOG368')], [3, 2.5], 'a capstone is a unit of the three, and must be one of them');
  // "Students taking EASIA 250R (1.0 unit) are required to complete only one additional plan elective (0.5 unit) from the last section."
  const asia = (codes) => counted(y.get('east-asian-studies-minor'), codes, { courses: { EASIA250R: ['East Asian Studies Abroad', 1, 0, 0, 0, [0, 0, 0], []] } }).sum(/^three courses \(1\.5 units\)/);
  assert.deepEqual([asia('EASIA250R HIST239'), asia('EASIA201R HIST239'), asia('EASIA201R EASIA202R HIST239')], [1.5, 1, 1.5]);
  // "Four additional CS courses chosen from CS 340-CS 398, CS 440-CS 489, with at least two chosen from CS 440-CS 489."
  const double = y.get('h-business-administration-and-computer-science-double-degree');
  const four = (codes) => counted(double, codes).row(/^Four additional CS courses/).got.length;
  assert.deepEqual([four('CS348 CS349 CS448 CS449'), four('CS348 CS349 CS370 CS448')], [4, 3]);
  // "Note that ECE 209 cannot count as an NSE for Electrical Engineering students" (2019–20, one page for both majors).
  const then = await plansOf(2019);
  const nse = (slug) => counted(then.get(slug), 'ECE209 CHEM123').row(/natural science elective/).got.length;
  assert.deepEqual([nse('h-computer-engineering'), nse('h-electrical-engineering')], [2, 1]);
});

test('requirements: so many units of a subject don’t stand in for the courses a plan asks for', async () => {
  // "a minimum of four academic course units (eight courses) in History, including: …": eight first-year HIST courses are that many, and
  // none of the ones it names.
  const y = await plansOf(2021);
  const first = counted(y.get('history-minor'), 'HIST101 HIST102 HIST103 HIST105 HIST106 HIST109 HIST110 HIST111');
  assert.deepEqual([first.have < first.need, first.done], [true, false]);
  const english = counted(y.get('english-minor'), 'ENGL100A ENGL100B ENGL100C ENGL101A ENGL101B ENGL103 ENGL104 ENGL108A');
  assert.deepEqual([english.need, english.have], [8, 2], 'two at the 100-level at most, and none of ENGL 200A, 200B and 251');
  const anth = y.get('h-anthropology');
  assert.equal(counted(anth, run('ANTH', 110, 16)).done, false, '16 ANTH courses');
  // And what its rules ask for is enough, without more than the total.
  const gsj = counted(y.get('english-minor'), 'ENGL200A ENGL200B ENGL251 ENGL210F ENGL210E ENGL306A ENGL108E ENGL208C');
  assert.deepEqual([gsj.need, gsj.short, gsj.done], [8, 0, true]);
});

test('requirements: a list of courses that meets every rule is read so, whichever rule could take each course', async () => {
  // Each is exactly what its plan asks for: with any one course less, it's short by one.
  const exact = (plan, codes, lose, courses = {}) => {
    const all = codes.split(/\s+/);
    const x = counted(plan, all, { courses });
    assert.deepEqual([plan.s, x.short, x.done], [plan.s, 0, true]);
    for (const c of lose) assert.deepEqual([c, counted(plan, all.filter((k) => k !== c), { courses }).short], [c, 1], `${plan.s} without ${c}`);
  };
  // Statistics (2021–22): "One additional 300- or 400-level STAT course." beside "three of" lists that could have had it.
  exact((await plansOf(2021)).get('h-statistics'), 'PLAN211 MTE262 PMATH333 MTHEL300 CS485 STAT330 MATH225 AMATH446 STAT443 MATH249 STAT331 AMATH333 MATH146 STAT444 STAT332 REC318 MATH114 INDENT210 MATH247 STAT333 ECE457C STAT211 PHIL230J PMATH348 CS245E MATH207 ENBUS408 AMATH475 CO444 CO452 CO342 PHIL290 ANTH303 STAT440 CS448 ACTSC456', ['STAT330', 'STAT443', 'STAT440']);
  // Combinatorics and Optimization (2026–27): "2 additional courses at the 300- or 400-level from: ACTSC, AMATH, …" beside "3 courses from the
  // following choices", which only a few of them are.
  exact(plansNow(2026).get('h-combinatorics-and-optimization'), 'CO351 CS241 ACTSC468 HIST258 CS485 HLTH421 CO485 AMATH390 CO330 MATH245 PMATH347 AMATH499 FR291 MATH249 PHIL207J SOC402 PHYS467 PMATH348 ECON484 STAT374 PMATH320 CS231 ACTSC445 MATH237 CO255 CO367 GDS318 CLAS233 MATH114 RCS355 CO471 CS446 SOC499A AMATH350 PMATH332 CS431 PMATH399', ['CO330', 'PMATH348', 'MATH237']);
  // Geomatics (2019–20), fourth year: GEOG 490A/GEOG 490B and three electives, or six; its third year's "Six electives" could take either.
  exact((await plansOf(2019)).get('h-geomatics'), 'SYDE262 GEOG101 GEOG181 GEOG294 GEOG387 HLTH273 GEOG310 ARCH172 GEOG381 GEOG490B AMATH390 GER490 GEOG271 EMLS129R PHIL145 GEOG490A PMATH352 ANTH241 CS234 CS116 GEOG281 GEOG207 SOC330 GEOG316 GEOG187 GEOG481 MATH114 CS338 GEOG201 GEOG202 GEOG371 CS135 GEOG471 ENVS278 PHIL251 GEOG102 ENVS178', ['GEOG310', 'PHIL251'], (await coursesIn(2019)).catalog);
  // Medieval Studies (2022–23): "two courses from each of five of the eight subject fields", a course being in two or three of them, and
  // "one additional course at the 400-level".
  exact((await plansOf(2022)).get('h-medieval-studies'), 'JS314 LAT351 LAT422 CLAS242 MEDVL252 CLAS461 CLAS390 HIST304 CLAS220 GER101 CLAS105 HIST450 PHIL451J MEDVL260 GSJ327 MUSIC363', ['GSJ327', 'MUSIC363', 'HIST304']);
  // Recreation (2022–23): four of twelve subject categories, one course of each; REC 362 is also SOC 352, and its last half unit of REC electives.
  const both = { REC362: ['Sociology of Aging', 0.5, 0, 0, 0, [0, 0, 0], ['SOC352']] };
  exact((await plansOf(2022)).get('4g-recreation-and-leisure-studies'), 'REC455 PSYCH101 CHE102 REC362 REC419 REC215 DAC402 REC475 REC120 FINE247 REC100 REC101 SCBUS122 REC405 BIOL403 ACTSC446 REC313 REC371 REC471A NE215 VCULT401 REC218 REC201 REC420 REC300 AVIA121 REC456 HEALTH107 SOC387 REC373 GERON400 REC172 SCI230 GBDA207 PHIL458 PMATH348 REC383 REC251 THPERF100 CHEM323', ['REC362', 'CHEM323'], both);
});

test('requirements: a choice with an option only in words, and a count of courses taken elsewhere, are for a student to tick', async () => {
  // Cognitive Science Minor (2026–27), List 3: PHIL 447/PSYCH 447, or "Honours seminar in any department", …
  const minor = plansNow(2026).get('cognitive-science-minor');
  const list3 = (codes, ticked = new Set()) => {
    const grid = new Map(codes.split(' ').filter(Boolean).map((c) => [c, { units: 0.5 }]));
    const ev = PE.evaluate(minor, grid, { ticked, faculty: FAC });
    const row = ev.rows.find((r) => r.codes?.join(' ') === 'PHIL447 PSYCH447');
    return { ev, row, words: ev.rows.filter((r) => r.kind === 'text') };
  };
  const none = list3('PHIL256');
  assert.deepEqual([none.row.want, none.row.got.length], [1, 0], 'the seminar it names is still to take');
  assert.ok(none.words.length >= 3, 'and the options in words are there to tick');
  assert.equal(list3('PHIL256 PHIL447').row.got.length, 1);
  // Ticked, the course it was is one of the 4.0 units, whatever its subject.
  const seven = 'PHIL256 PHIL255 PSYCH207 PSYCH261 INTEG251 INTEG441 PHIL416';
  const honours = new Set([none.words[0].tick]);
  assert.deepEqual([[`${seven} BIOL499A`, honours], [`${seven} BIOL499A`], [seven, honours], [`${seven} PSYCH447`], [`${seven} PHIL447`]].map(([codes, ticked]) => { const { ev } = list3(codes, ticked); return ev.need - ev.have; }), [0, 1, 1, 0, 1], 'and a fourth PHIL course is past "A maximum of 1.5 units can be taken from the same subject code."');
  // Diploma in Dutch Language: "Complete the equivalent of 1.0 unit in Dutch language courses, at the 200-level or higher, taken at one or more
  // institutions other than the University of Waterloo".
  const dutch = plansNow(2024).get('dutch-language-diploma');
  const two = new Map(['DUTCH101', 'DUTCH102'].map((c) => [c, { units: 0.5 }]));
  const before = PE.evaluate(dutch, two);
  const tick = before.rows.find((r) => r.kind === 'text').tick;
  const after = PE.evaluate(dutch, two, { ticked: new Set([tick]) });
  assert.deepEqual([before.unknown, after.unknown, after.need - after.have], [true, false, 0], 'done once it’s ticked, and not before');
  assert.equal(PE.evaluate(dutch, new Map([two.entries().next().value]), { ticked: new Set([tick]) }).have, 1, 'DUTCH 102 is still to take');
});

test('requirements: Computer Science’s Elective Requirement (2026–27), past the communication courses', async () => {
  // "Any course counted towards the degree-level Undergraduate Communication Requirement cannot also be counted towards the Elective
  // Requirement. Of the total 4.0 units, a minimum of 1.0 unit must be taken at the 200-level or higher."
  const cs = plansNow(2026).get('h-computer-science-bcs');
  const arts = /chosen from the Faculty of Arts, or from/;
  const other = /^Complete 2\.0 additional units of courses/;
  const level = /^Of the total 4\.0 units, a minimum of 1\.0 unit must be taken at the 200-level/;
  const faculty = { ...FAC, COMMST: 'art', SOC: 'art' };
  const sum = (codes) => { const x = counted(cs, codes, { faculty }); return [x.sum(arts), x.sum(other)]; };
  assert.deepEqual(sum('ENGL109 COMMST223'), [0, 0], 'the two communication courses');
  assert.deepEqual(sum('ENGL109 COMMST223 ENGL208C HIST101'), [1, 0], 'two more of Arts’');
  assert.deepEqual(sum('ENGL109 COMMST223 ENGL210F HIST101 PHIL145 ECON101 PSYCH101 BUS121W'), [1, 2], 'a third course of those lists is an elective like any');
  const eight = 'ENGL109 COMMST223 HIST101 ECON101 BIOL130 PHYS121 PSYCH101 SOC101';
  assert.deepEqual(['PHIL200J GEOG202', 'PHIL200J GEOG101'].map((two) => counted(cs, `${eight} ${two}`, { faculty }).sum(level)), [1, 0.5]);
});

test('requirements: a plan whose page names its courses only in words, and a joint one’s, are there', async () => {
  // Pages of requirements with no links to courses, which the first reading of each calendar passed by.
  for (const [year, slugs] of [[2019, ['h-liberal-studies', '4g-liberal-studies', '3g-liberal-studies', 'political-science-minor', 'biology-minor', 'spanish-minor', 'gender-and-social-justice-minor', 'jh-computer-science-bmath']], [2022, ['h-liberal-studies', 'political-science-minor', 'biology-minor', 'jh-computer-science-bmath', 'jh-mathematics']]]) {
    const y = await plansOf(year);
    assert.deepEqual(slugs.filter((s) => !y.get(s)?.req.length), [], `${year}: each with its rules`);
  }
  // "successful completion of a minimum of four academic course units (eight courses) in Political Science", "two PSCI courses at the 300-level or
  // above" (ARTS-Political-Science-Minor.html)
  const psci = (await plansOf(2019)).get('political-science-minor');
  const got = (codes) => { const x = counted(psci, codes); return [x.need, x.short, x.done]; };
  assert.deepEqual(got(`${run('PSCI', 200, 6)} PSCI301 PSCI401`), [8, 0, true]);
  assert.deepEqual(got(`${run('PSCI', 200, 7)} PSCI301`), [8, 1, false]);
  // "a minimum of three academic course units (six courses) at the 300-level or above, two units (four courses) of which must be in the Faculty of
  // Arts" (Liberal Studies)
  const arts = (await plansOf(2021)).get('h-liberal-studies');
  const upper = (codes) => counted(arts, codes).rows.filter((r) => r.units && /300-level or above|Faculty of Arts/.test(`${r.text} ${r.at ?? ''}`)).map((r) => r.sum).slice(0, 2);
  assert.deepEqual([upper('HIST301 HIST302 HIST303 HIST304 BIOL301 BIOL302'), upper('HIST301 HIST302 HIST303 BIOL301 BIOL302 BIOL303')], [[3, 2], [3, 1.5]]);
});

test('requirements: an older plan’s conditions follow a course to the code it has now', () => {
  // A 2023–24 plan is read with today's codes: MSCI 211 is MSE 211, CLAS 104 went to MEDVL 104.
  const gone = new Map([['GEOG416', { now: ['AVIA416'] }], ...[211, 311, 331, 431, 432].map((n) => [`MSCI${n}`, { now: [`MSE${n}`] }])]);
  const courses = Object.fromEntries(['MSE211', 'MSE311', 'MSE331', 'MSE431', 'MSE432', 'AVIA416', 'GEOG101', 'CS480'].map((c) => [c, [c, 0.5, 0, 0, 0, [0, 0, 0], []]]));
  const rule = {
    t: '3 courses from the list', nc: 3, pl: 1, lo: { n: 1, c: ['GEOG416'] }, al: { nc: 1, min: 3, no: ['MSCI311'] }, wh: ['MSCI211'],
    cp: [{ n: 1, cs: ['MSCI211', 'MSCI311'] }, { u: 0.5, gr: [['MSCI211'], ['GEOG416']] }], fl: [{ n: 1, cs: ['MSCI211'] }, { n: 1, subj: ['MSCI'] }], as: { MSCI211: 'CS' },
  };
  const plan = only(rule, { r: 'n', n: 1, c: ['MSCI211', 'CS480'] });
  PE.codesToday(plan, gone, courses);
  const now = plan.req[0].r[0];
  assert.deepEqual([now.lo.c, now.al.no, now.wh, now.cp[0].cs, now.cp[1].gr, now.fl[0].cs, now.as], [['AVIA416'], ['MSE311'], ['MSE211'], ['MSE211', 'MSE311'], [['MSE211'], ['AVIA416']], ['MSE211'], { MSE211: 'CS' }]);
  assert.ok(now.fl[1].subj.includes('MSE'), 'and a subject to its own');
  assert.deepEqual(plan.req[0].r[1].c, ['MSE211', 'CS480']);
});

test('requirements: an older course’s units are the calendar’s of its year', async () => {
  // SYDE 113 is a quarter unit, and 2022–23's own course list has no units for it: the nearest calendar that does.
  const then = await coursesIn(2022);
  assert.deepEqual(['SYDE113', 'CIVE105', 'CHEM120L', 'GEOG408', 'NOPE100'].map(then.units), [0.25, 0.75, 0.25, 1, null]);
  // HIST 450 was a whole unit to 2020–21, and half of one since.
  assert.deepEqual([(await coursesIn(2019)).units('HIST450'), then.units('HIST450')], [1, 0.5]);
});

test('requirements: what the older pages write their own way, read as they mean it', async () => {
  const at = async (year, slug) => (await plansOf(year)).get(slug);
  const row = (plan, re, codes, courses) => counted(plan, codes, { courses }).row(re)?.got.length;
  // "Successful completion of 5.0 units from the requirements listed below:" over required and elective courses: five units in all, not five
  // and the lists' (AHS-Human-Nutrition-Minor-1.html).
  const nutrition = await at(2019, 'human-nutrition-minor');
  const five = 'BIOL373 KIN146 KIN343 KIN346 KIN446 BIOL241 BIOL345 HLTH340 HLTH355';
  assert.deepEqual([counted(nutrition, `${five} KIN307`), counted(nutrition, five)].map((x) => [x.need, x.short, x.done]), [[10, 0, true], [10, 1, false]]);
  // "1.0 BIOL elective unit at a 100- or 200-level", printed twice running on one page whose 21.0 units hold it once.
  const biochem = await at(2019, 'science-and-business-biochemistry-specialization');
  assert.equal(JSON.stringify(biochem.req).split('1.0 BIOL elective unit at a 100- or 200-level').length - 1, 1);
  // "PHYS 111/PHYS 111L or PHYS 121/PHYS 121L": a course with its lab, one way or the other (SCI-Honours-Chemistry3.html).
  const chem = await at(2019, 'h-chemistry');
  const pair = (codes) => counted(chem, codes).rows.filter((r) => r.kind === 'group').slice(0, 1).map((r) => [r.need, r.have])[0];
  assert.deepEqual([pair('PHYS121 PHYS121L'), pair('PHYS111 PHYS111L'), pair('PHYS111 PHYS121L')], [[2, 2], [2, 2], [2, 1]]);
  // "4.0 units chosen from any 0.5 unit lecture or lab course": none of the quarter-unit labs.
  const quarter = { BIOL130L: ['Cell Biology Laboratory', 0.25], BIOL240L: ['Microbiology Laboratory', 0.25] };
  const any = (codes) => counted(chem, codes, { courses: quarter }).sum(/^4\.0 units chosen from any 0\.5 unit/);
  assert.deepEqual([any('ECON101 HIST101'), any('ECON101 BIOL130L BIOL240L')], [1, 0.5]);
  // "CHEM 120, CHEM 120L, CHEM 123 or Year One BIOL or EARTH courses" (Physics, 2023–24)
  const physics = await at(2023, 'h-physics');
  const first = (codes) => counted(physics, codes, { courses: { CHEM120L: ['', 0.25], EARTH121L: ['', 0.25] } }).rows.find((r) => r.kind === 'group');
  assert.deepEqual([first('CHEM120 CHEM120L CHEM123'), first('EARTH121 EARTH121L EARTH122'), first('EARTH121 EARTH221')].map((r) => r.have >= r.need), [true, true, false]);
  // "ENGL 109 or ENGL 140R … or any ENGL 210": ENGL 210E, 210F … (Public Health, 2019–20)
  const english = /^One of: ENGL 109 or ENGL 140R/;
  const health = await at(2019, 'h-public-health');
  assert.deepEqual(['ENGL210F', 'ENGL109', 'ENGL211'].map((c) => row(health, english, c)), [1, 1, 0]);
  // "two HIST courses numbered above HIST 250"
  const history = await at(2021, 'history-minor');
  assert.deepEqual(['HIST251 HIST348', 'HIST250 HIST251', 'HIST201 HIST113'].map((c) => row(history, /numbered above HIST 250/, c)), [2, 1, 0]);
  // "one of FINE 309, FINE 312, FINE 315 in combination with other 300-level studio courses, for a total of 1.0 unit" (Studio Practice)
  const studio = JSON.stringify((await at(2021, 'h-fine-arts-studio-practice')).req);
  assert.ok(studio.includes('for a total of 1.0 unit","u":0.5'), 'a half beside the one it names');
  // "The following French courses may not be counted towards a French Minor: FR 101, FR 151, FR 152, FR 291, and FR 292."
  const french = await at(2021, 'french-minor');
  const fr = (codes) => counted(french, codes).have;
  assert.deepEqual([fr('FR276 FR296 FR297 FR303 FR400'), fr('FR276 FR296 FR297 FR151 FR152')], [5, 3]);
  // Entrepreneurship Option: "Three of those courses are required, and three are electives."
  const option = await at(2021, 'entrepreneurship-option');
  assert.deepEqual([counted(option, 'BET100 BET320 BET340 BET300 BET350 BET360').short, counted(option, 'BET100 BET320 BET340 BET300 BET350 PSYCH101').short], [0, 1]);
});

test('requirements: an engineering major’s electives, Science’s shared units and the like, counted once (2024–25 on)', () => {
  const at = (year, slug) => plansNow(year).get(slug);
  const courses = recordedCourses;
  // Biomedical Engineering: "Complete nine approved electives: …", with "Complete 1 approved elective" and so on in its terms for where they go.
  const bme = counted(at(2024, 'h-biomedical-engineering'), '', { courses });
  const asked = bme.rows.filter((r) => ['n', 'count'].includes(r.kind) && !r.ref && !(r.codes?.length < 4)).reduce((t, r) => t + r.want, 0);
  assert.equal(asked, 9, 'six technical and three complementary, and no nine more');
  assert.equal(bme.rows.filter((r) => r.ref).reduce((t, r) => t + r.want, 0), 9, 'which the terms’ slots show');
  // Systems Design Engineering (2026–27): "Complete a minimum of six courses from the Technical Electives (TEs) lists." "The eighth elective …"
  const syde = JSON.stringify(at(2026, 'h-systems-design-engineering').req);
  assert.ok(syde.includes('"sl":1'));
  // Classical Studies, Three-Year General: "Complete 1.0 unit at the 300-level or above …" of the "4.0 additional units at any level …", not beside them.
  const clas = at(2024, '3g-classical-studies');
  const twelve = 'CLAS231 CLAS241 CLAS251 CLAS252 CLAS101 CLAS102 CLAS201 CLAS202 LAT101 LAT102';
  assert.deepEqual([`${twelve} CLAS301 CLAS302`, `${twelve} CLAS301 CLAS203`, `${twelve} CLAS301`].map((c) => { const x = counted(clas, c, { courses }); return [x.need, x.short, x.done]; }), [[12, 0, true], [12, 0, false], [12, 1, false]]);
  // Science and Business: "SCBUS-labelled courses do not count as Science units", whatever faculty they're in.
  const faculty = { ...FAC, SCBUS: 'sci', MNS: 'sci' };
  const extra = (c) => counted(at(2024, 'h-science-and-business'), c, { courses, faculty }).sum(/^1\.0 unit of additional Science or approved courses/);
  assert.deepEqual(['MNS101 MNS102 MNS211 MNS221', 'SCBUS425 SCBUS426 SCBUS427 SCBUS428'].map(extra), [1, 0]);
  // Earth Sciences, Hydrogeology: "Complete all of the following" over two sets of first-year physics, in a page whose 18.25 units hold one.
  const earth = counted(at(2024, 'h-earth-sciences-hydrogeology'), 'PHYS121 PHYS121L PHYS112 PHYS112L', { courses }).rows.filter((r) => r.kind === 'group' && /^1 of/.test(r.text) && r.need === 2 && r.have === 2);
  assert.equal(earth.length, 2, 'either mechanics, and either waves, each with its lab');
});

test('requirements: a course suggested for a rule is one the rule would count', async () => {
  const offers = (plan, codes, where, { courses, faculty = FAC } = {}) => {
    const grid = new Map(codes.split(' ').filter(Boolean).map((c) => [c, { units: courses[c]?.[1] ?? 0.5 }]));
    return PE.pools(plan, grid, { courses, faculty }).filter((x) => where.test(x.label ?? '')).flatMap((x) => x.codes);
  };
  const named = (codes, units = 0.5) => Object.fromEntries(codes.split(' ').map((c) => [c, [c, units, 0, 0, 0, [1, 1, 1], []]]));
  // At most so much of something: none of it once there's that much.
  const capped = only({ t: '4 HIST courses', nc: 4, subj: ['HIST'] }, { t: 'no more than two at the 100-level', info: 1, cp: [{ n: 2, subj: ['HIST'], min: 1, max: 1 }] });
  const courses = named('HIST101 HIST102 HIST103 HIST201 HIST202');
  assert.deepEqual(offers(capped, 'HIST101', /HIST/, { courses }), ['HIST102', 'HIST103', 'HIST201', 'HIST202']);
  assert.deepEqual(offers(capped, 'HIST101 HIST102', /HIST/, { courses }), ['HIST201', 'HIST202']);
  // So many of them still to be of a kind: only those, when that's all there's room for.
  const some = only({ r: 'n', n: 2, c: ['CO367', 'STAT341', 'ECE423', 'MTE544'], fl: [{ n: 1, subj: ['CO', 'STAT'] }, { n: 1, subj: ['ECE', 'MTE'] }] });
  const ai = named('CO367 STAT341 ECE423 MTE544');
  assert.deepEqual([...offers(some, '', /./, { courses: ai })].sort(), ['CO367', 'ECE423', 'MTE544', 'STAT341']);
  assert.deepEqual(offers(some, 'CO367', /./, { courses: ai }), ['ECE423', 'MTE544'], 'one from Mathematics is there: the other is from Engineering');
  // A seminar worth nothing isn't "any course", nor one the plan rules out.
  const free = only({ t: '2 electives', nc: 2, any: 1 }, { r: 'not', c: ['ECON201'] });
  const catalog = { ...named('ECON201 PHIL145'), ...named('BME102', 0) };
  const evaluated = (codes) => counted(free, codes, { courses: catalog }).have;
  assert.deepEqual(['PHIL145', 'ECON201', 'BME102'].map(evaluated), [1, 0, 0]);
});

test('requirements: a plan within reach is measured with the faculties its rules name', () => {
  const plan = { ...only({ t: '1.0 unit in the Faculty of Arts', u: 1, fac: ['art'], fa: 1 }, { r: 'n', n: 1, c: ['PHIL145', 'PHIL100'] }), s: 'arts-minor', n: 'Arts Minor' };
  const grid = new Map(['HIST101', 'ENGL109', 'PHIL145'].map((c) => [c, { units: 0.5 }]));
  const courses = Object.fromEntries([...grid.keys(), 'BIOL130'].map((c) => [c, [c, 0.5, 0, 0, 0, [1, 1, 1], []]]));
  const [near] = PE.directions([plan], grid, { courses, faculty: FAC, types: ['Minor'] });
  const [blind] = PE.directions([plan], grid, { courses, types: ['Minor'] });
  assert.equal(near.p.s, 'arts-minor');
  assert.equal(near.left, 0, 'HIST 101 and ENGL 109 are the unit of Arts');
  assert.ok(!blind || blind.left !== 0 || blind.unknown, 'which it can’t tell without them');
  // (As the page asks for them: “Plans within reach”, and the closest minors.)
  const app = readFileSync(new URL('../site/pathways/app.js', import.meta.url), 'utf8');
  const calls = app.match(/E\.directions\([^;]*?\{[^}]*\}\)/g) ?? [];
  assert.ok(calls.length >= 2 && calls.every((x) => /\bfaculty: SF\b/.test(x)), calls.join('\n'));
});

test('requirements: what Fill in courses puts in for a rule is what the rule counts', async () => {
  // (Of a choice's options, a student takes the first ones that get the plan further.)
  const fill = (plan, courses = {}) => {
    let grid = new Map();
    const put = (c, g = grid) => PE.addPlanned(g, c, { units: courses[c]?.[1] ?? 0.5 });
    const left = (g) => { const ev = PE.evaluate(plan, g, { courses, faculty: FAC }); return ev.need - ev.have; };
    const asked = [];
    for (let size = -1, turn = 0; grid.size !== size && turn < 4; turn++) {
      size = grid.size;
      const it = PE.fillItems(plan, grid, { courses, faculty: FAC });
      if (!turn) asked.push(...it.picks.map((x) => `pick ${x.n}: ${x.options.map((o) => o.codes?.join('+') ?? o.ph).join(' ')}`), ...it.words.map((w) => (w.phs ?? Array(w.count).fill(w.ph)).join(' ')));
      for (const m of it.must) put(m.code);
      for (const x of it.picks) {
        let n = x.n;
        for (const o of x.options) {
          if (!n) break;
          const g = new Map(grid);
          for (const c of o.codes ?? Array(o.count).fill(o.ph)) put(c, g);
          if (left(g) >= left(grid)) continue;
          grid = g;
          n--;
        }
      }
      for (const w of it.words) for (let i = 0; i < w.count; i++) put(w.phs?.[i] ?? w.ph);
    }
    const ev = PE.evaluate(plan, grid, { courses, faculty: FAC });
    return { asked, have: ev.have, need: ev.need, done: ev.have >= ev.need && !ev.unknown };
  };
  const whole = (plan, courses) => { const r = fill(plan, courses); assert.equal(r.have, r.need, `${plan.s}: ${r.asked.join(' / ')}`); return r; };
  // A level that the rule's numbers reach: "numbered above HIST 250" is HIST 3XX, as HIST 2XX could be HIST 210. And a subject it takes.
  const above = only({ t: 'two HIST courses numbered above HIST 250', nc: 2, rg: [['HIST', 251, 499]] });
  assert.deepEqual(fill(above), { asked: ['HIST3XX HIST3XX'], have: 2, need: 2, done: true });
  const notCO = only({ r: 'all', c: ['CO250', 'CO255'] }, { t: 'Two additional 300- or 400-level math courses with a course prefix other than CO.', nc: 2, subj: EIGHT, min: 3, nos: ['CO'] });
  assert.ok(!/CO\d/.test(whole(notCO).asked.join()), 'not the subject it leaves out, whatever the plan names most');
  // No placeholder is "any ENGL 210": one of its courses to pick.
  const C = Object.fromEntries([['ENGL109', 0.5], ['ENGL140R', 0.5], ['ENGL210F', 0.5], ['GEOG471', 1], ['GEOG381', 0.5], ['GEOG387', 0.5]].map(([c, u]) => [c, [c, u, 0, 0, 0, [1, 1, 1], []]]));
  const engl = only({ t: 'One of: ENGL 109 or ENGL 140R (recommended for Year One) or any ENGL 210 (recommended for Year Two)', nc: 1, rg: [['ENGL', 210, 210]], cs: ['ENGL109', 'ENGL140R'] });
  assert.match(fill(engl, C).asked.join(), /^pick 1: (?=.*ENGL109)(?=.*ENGL140R)(?=.*ENGL210F)/);
  assert.ok(whole(engl, C).done);
  // Nor a course of 1.0 unit: that one is picked, and the rest are placeholders.
  const big = { s: 'x', n: 'X', t: 'Specialization', req: [{ h: 'Rules', r: [{ t: 'Complete 3.0 units, including at least one 1.0 unit course, from the following course list.', u: 3, pl: 1, big: 1 }, { r: 'any', c: ['GEOG371', 'GEOG381', 'GEOG387', 'GEOG471'] }], l: [] }] };
  assert.deepEqual(whole(big, C).asked, ['pick 1: GEOG471', 'ELECTIVE ELECTIVE ELECTIVE ELECTIVE']);
  // No more of a subject than counts, and as many disciplines as it asks for.
  const sci = only({ t: '4.0 units of BIOL, CHEM, MNS or SCI courses', u: 4, subj: ['SCI', 'BIOL', 'CHEM', 'MNS'] }, { r: 'not', c: ['SCI237'] }, { t: 'A maximum of 1.0 SCI unit counts toward the degree.', info: 1, cp: [{ u: 1, subj: ['SCI'] }] });
  assert.equal(whole(sci).asked.join().match(/SCI(?:\d|X)XX/g).length, 2);
  const pacs = { s: 'x', n: 'X', t: 'Minor', req: [{ h: 'Rules', r: [{ t: 'Complete 3.0 units of additional PACS courses or from the following list of courses', u: 3, subj: ['PACS'], pl: 1, ds: 3 }, { r: 'any', c: ['ANTH202', 'CLAS210', 'HIST210'] }], l: [] }] };
  assert.deepEqual(whole(pacs).asked, ['PACSXXX PACSXXX PACSXXX PACSXXX ELECTIVE ELECTIVE']);
  assert.equal(counted(pacs, 'PACS201 PACS202 PACS203 PACS301 PACS302 PACS303').short, 2, 'six PACS courses are one discipline of the three');
  assert.ok(counted(pacs, 'PACS201 PACS202 PACS203 PACS301 ANTH202 CLAS210').done);
  // Some of a group's courses at a level, and a line over the plan's courses: the placeholders are at it.
  const older = await plansOf(2021);
  const named2 = (re) => [...older.values()].find((p) => re.test(p.n));
  assert.match(whole(named2(/^Sexuality, Marriage, and Family Studies \(.*Honours\)/)).asked.join(' / '), /SMF3XX SMF3XX SMFXXX SMFXXX/);
  const psci = whole(named2(/^Political Science \(.*Honours\)/));
  assert.ok(psci.done && /PSCI2XX/.test(psci.asked.join()), '“14 PSCI courses at the 200-level or above”');
  // Every plan of a calendar, filled from its own suggestions, comes out with every rule met. (A degree's own requirements are several
  // majors', by kind of degree, and a term-by-term program's are as they were.)
  const then = await coursesIn(2021);
  const named = new Set(JSON.stringify([...older.values()].map((p) => p.req)).match(/(?<=")[A-Z]{2,8}\d{3}[A-Z]{0,2}(?=")/g));
  const catalog = { ...C, ...Object.fromEntries([...named].map((c) => [c, then.course(c)]).filter(([, x]) => x).map(([c, x]) => [c, [x.title, x.units, 0, 0, 0, [1, 1, 1], []]])) };
  // The courses it offers to pick from would count too: no Music Ensemble toward the twelve MUSIC courses, and no lab toward lecture units.
  const music = PE.fillItems(named2(/^Music \(.*Three-Year General\)/), new Map(), { courses: catalog }).words.find((w) => w.key === 'total');
  assert.ok(music.count === 5 && music.cands.includes('MUSIC255') && !music.cands.includes('MUSIC116'), JSON.stringify(music));
  const lec = only({ t: '1.0 CHEM lecture unit', u: 1, subj: ['CHEM'], lec: 1 });
  const chem = { CHEM120: ['General Chemistry 1', 0.5, 0, 0, 0, [1, 1, 1], []], CHEM120L: ['General Chemistry Laboratory 1', 0.25, 0, 0, 0, [1, 1, 1], []] };
  assert.deepEqual(PE.fillItems(lec, new Map(), { courses: chem }).words[0].cands, ['CHEM120']);
  const short = [...older.values()].filter((p) => p.t !== 'Degree Requirements').filter((p) => { const r = fill(p, catalog); return r.have < r.need; }).map((p) => p.s);
  assert.deepEqual(short, []);
});

/** Every rule of a plan, the ones inside groups and lists too. */
const everyRule = (plan) => {
  const of = (n) => [n, ...(n.i ?? []).flatMap(of)];
  const sec = (s) => [...(s.r ?? []).flatMap(of), ...(s.l ?? []).flatMap(sec)];
  return plan.req.flatMap(sec);
};
test('requirements: four language courses are all in one language, or two in each of two', async () => {
  const plan = (await plansOf(2022)).get('applied-language-studies-minor');
  const core = ['APPLS205R', 'APPLS301', 'APPLS304R', 'APPLS306R'];
  const courses = await coursesIn(2022);
  const done = (...c) => counted(plan, [...core, ...c], { courses }).done;
  assert.ok(done('FR151', 'FR152', 'GER101', 'GER102'), 'two in each of two languages');
  assert.ok(done('FR151', 'FR152', 'FR203', 'FR250'), 'four in one');
  assert.ok(!done('FR151', 'FR152', 'GER101', 'JAPAN101R'), 'three languages');
  assert.ok(!done('FR151', 'FR152', 'GER101'), 'three courses');
});
test('requirements: a major that includes one of its specializations has a line for it', async () => {
  const lines = (plan) => everyRule(plan).filter((n) => !n.r && !n.g && !n.info && !n.u && !n.nc).map((n) => n.t);
  assert.ok(lines((await plansOf(2021)).get('h-mathematical-optimization')).some((t) => /must complete the requirements for one of the specializations below/.test(t)));
  assert.ok(lines((await plansOf(2021)).get('h-international-development')).includes('Year Four: Practice Specialization or Research Specialization'));
  // "Students are strongly encouraged to take courses relevant to one of the specializations." asks for none.
  assert.ok(!lines((await plansOf(2021)).get('h-geography-and-environmental-management')).some((t) => /specialization/i.test(t)));
});
test("requirements: Honours Chemistry's 3.0 units of SCI and the minor's 1.5 units a theme, at most", async () => {
  const caps = (plan) => everyRule(plan).flatMap((n) => n.cp ?? []);
  assert.ok(caps((await plansOf(2019)).get('h-chemistry')).some((x) => x.u === 3 && x.subj?.includes('SCI')));
  assert.ok(caps((await plansOf(2019)).get('chemistry-minor')).some((x) => x.u === 1.5 && x.each === 'theme'));
});
test("requirements: Environment, Resources and Sustainability's 3.5 units of core electives", async () => {
  const core = everyRule((await plansOf(2019)).get('h-environment-resources-and-sustainability')).find((n) => n.u === 3.5 && n.subj?.includes('ERS'));
  assert.ok(core?.subj.includes('ENVS'), '"3.5 units of ERS- and/or ENVS-labelled courses"');
});
test('requirements: Architectural Studies takes some of its architecture electives, not all', async () => {
  const needed = everyRule((await plansOf(2022)).get('h-architectural-studies')).filter((n) => n.r === 'all').flatMap((n) => n.c);
  assert.ok(needed.includes('ARCH100') || needed.length > 10);
  for (const c of ['ARCH510', 'ARCH520', 'ARCH540', 'ARCH570', 'ARCH580']) assert.ok(!needed.includes(c), c);
});

// Each below: a list of courses that meets the rule, one that doesn't, and one at its edge. [done, courses short] of a list.
const met = (plan, codes, courses = recordedCourses, faculty = FAC) => { const x = counted(plan, codes, { courses, faculty }); return [x.done, x.short]; };
test('requirements: three of the Software Engineering Option’s linkage courses, with one in communications', async () => {
  // "Four courses … with at least one from each" of Business Issues, Societal Issues and Reasoning Methodologies; "If one of these courses is
  // taken, then only three of the linkage courses listed above (one from each list) is required." (ENG-Software-Engineering-Option.html)
  for (const year of [2019, 2020]) {
    const option = (await plansOf(year)).get('software-engineering-option');
    const got = (linkage) => met(option, `SE212 ECE222 ECE250 ECE254 ECE351 ECE356 ECE380 ECE451 ECE452 ECE453 ECE358 ECE454 ${linkage}`);
    assert.deepEqual(got('HRM200 MSCI211 STV202 PHIL145'), [true, 0], `${year}: four of them`);
    assert.deepEqual(got('HRM200 STV202 PHIL145 ENGL210F'), [true, 0], 'one of each, and a communications course');
    assert.deepEqual(got('HRM200 STV202 PHIL145'), [false, 1], 'one of each and nothing more');
    assert.deepEqual(got('HRM200 MSCI211 STV202 ENGL210F'), [false, 0], 'four courses, and none in reasoning');
    assert.deepEqual(got('HRM200 STV202 ENGL210F ENGL109'), [false, 1], 'two in communications stand in for one');
  }
});
test('requirements: the Cognitive Science Minor’s “three of” courses, as electives too, and one of each of its lines', async () => {
  // "three of" over "PHIL 447/PSYCH 447", "one of PSYCH 207, PSYCH 261", "one of ENGL 306A, FR 303" and "one of COGSCI 300/PHIL 356, CS 486, …";
  // "four electives to be chosen, with no more than two in the same subject, from: …"; "Courses in the “three of” category above can also be
  // counted as electives if they are not counted toward the “three of” requirement." (ARTS-Cognitive-Science-Minor.html)
  for (const year of [2019, 2020, 2021, 2022]) {
    const got = (...x) => plansOf(year).then((y) => met(y.get('cognitive-science-minor'), `PHIL256 ${x.join(' ')}`));
    const three = 'PHIL447 PSYCH207 ENGL306A';
    assert.deepEqual(await got(three, 'CS486 CS349 KIN354 ANTH204'), [true, 0], `${year}: CS 486, a fourth of those, is an elective`);
    assert.deepEqual(await got(three, 'CS135 CS349 KIN354 ANTH204'), [false, 1], 'CS 135 is on neither list');
    assert.deepEqual(await got(three, 'CS349 KIN354 ANTH204'), [false, 1], 'a course of the three isn’t an elective as well');
    assert.deepEqual([await got(three, 'CS349 CS449 KIN354 ANTH204'), await got(three, 'CS349 CS449 CS484 ANTH204')], [[true, 0], [false, 1]], 'two electives in CS, and not three');
    // (And its lines: either of PSYCH 207 and PSYCH 261 is one of the three, and the other an elective.)
    assert.deepEqual(await got('PSYCH207 PSYCH261 ENGL306A CS349 KIN354 ANTH204 MSCI343'), [false, 1]);
    assert.deepEqual(await got('PSYCH207 PSYCH261 ENGL306A PHIL447 CS349 KIN354 ANTH204'), [true, 0]);
  }
});
test('requirements: a rule in units keeps no more courses than it counts', async () => {
  // "Core electives: 3.5 units of ERS and/or ENVS courses. Of these 3.5 units, 2.5 units must be ERS." (Honours Environment, Resources and
  // Sustainability, 2022–23), in a plan of 20.0 units: an ENVS course past the 1.0 unit is one of its other electives.
  const ers = (await plansOf(2022)).get('h-environment-resources-and-sustainability');
  const core = (codes) => {
    const x = counted(ers, `ERS100 ERS101 ERS102 ENVS178 ENVS195 ENVS200 ERS201 ERS202 ERS215 ERS300 ERS301 ERS400 ERS401 ERS403A ERS403B ${codes}`);
    return [x.sum(/^3\.5 units of ERS and\/or ENVS/), x.row(/^3\.5 units of ERS and\/or ENVS/).got.length, x.row(/^Electives and other courses/).got.length];
  };
  assert.deepEqual(core('ERS310 ERS311 ERS312 ERS313 ERS314 ENVS201 ENVS205'), [3.5, 7, 0]);
  assert.deepEqual(core('ENVS201 ENVS205 ENVS220 ENVS278 ENVS401 ENVS444 ENVS474'), [1, 2, 5], 'seven ENVS courses');
  assert.deepEqual(core('ERS310 ERS311 ERS312 ERS313 ENVS201 ENVS205 ENVS220'), [3, 6, 1], 'one ERS course short: the third in ENVS can’t be it');
  // And of more than it asks for, what it has no need of: 3.25 units toward 3.0 leave the lab to the next rule.
  const two = only({ t: '3.0 units of CHEM courses', u: 3, subj: ['CHEM'] }, { t: '0.25 unit of labs', u: 0.25, subj: ['CHEM'], lb: 1 });
  const courses = { CHEM120L: ['', 0.25] };
  const six = 'CHEM120 CHEM123 CHEM212 CHEM220 CHEM221 CHEM233';
  const sums = (codes) => { const x = counted(two, codes, { courses }); return [x.sum(/^3\.0 units/), x.sum(/^0\.25 unit/)]; };
  assert.deepEqual([sums(`CHEM120L ${six}`), sums(`CHEM120L ${six.replace(' CHEM233', '')}`), sums(six)], [[3, 0.25], [2.5, 0.25], [3, 0]]);
});
test('requirements: CFM 401, for who hasn’t taken it toward another rule', async () => {
  // "Two of: AFM 291, CFM 401, ECON 201, …"; then "Two additional AFM courses (1.0 unit) at the 300-level or higher, not listed above, and CFM
  // 401 if not taken to fulfil a requirement above." or "Three additional AFM courses (1.5 units) at the 300-level or higher, not listed above."
  // (ARTS-BCFM-Overview-and-Degree-Requirements.html, 2021–22 to 2023–24; in 2026–27, "Complete 1.0 unit of additional AFM courses … and CFM401 if
  // not taken to fulfil a requirement above.", of a plan of 20.25 units)
  const both = 'AFM132 AFM191 AFM272 AFM322 AFM425 CFM101 CFM301 CS341 ECON101 ECON102 STAT373 CS135 CS136 CS136L CS240 CS241 CS245 CS246 CS486 CS348 CS350 MATH137 MATH138 MATH135 MATH136 MATH239 STAT230 STAT231 ENGL109 COMMST223 HIST101 HIST102 PHIL145 PSYCH101';
  for (const [plan, rest] of [
    ...(await Promise.all([2021, 2022, 2023].map(async (y) => [(await plansOf(y)).get('h-computing-and-financial-management'), `${y < 2023 ? 'AFM275 SPCOM223' : 'AFM274'} AFM424`]))),
    [plansNow(2026).get('h-computing-and-financial-management'), 'AFM274 AFM427 HIST201'],
  ]) {
    const got = (codes) => met(plan, `${both} ${rest} ${codes}`);
    assert.deepEqual(got('AFM291 ECON201 AFM321 AFM433 CFM401'), [true, 0], 'beside the two');
    assert.deepEqual(got('AFM291 CFM401 AFM321 AFM433'), [true, 0], 'or one of the two: it isn’t asked for again');
    assert.deepEqual(got('AFM291 ECON201 AFM321 AFM433'), [false, 1], 'still owed');
    assert.deepEqual(got('AFM291 ECON201 AFM321 AFM433 AFM434'), [true, 0], 'but not by who has a third AFM course');
    assert.deepEqual(got('AFM291 ECON201 AFM321 CFM401'), [false, 1], 'who has it and one AFM course needs another');
  }
});
test('requirements: one of Medicinal Chemistry’s approved courses at the 400-level', () => {
  // "Complete 4 of the following: CHEM209, CHEM310L, …"; "A least one course from the approved course list must be a CHEM 400-level with a
  // synthetic organic chemistry topic." (2026–27; the topic is for an advisor)
  const plan = plansNow(2026).get('h-medicinal-chemistry');
  const required = plan.req[0].r[0].i[0].c.join(' ');
  assert.ok(/CHEM464/.test(required), 'two of the ones it requires are at the 400-level too');
  const got = (approved) => met(plan, `${required} ENGL193 PHYS121 PHYS122 PHIL145 ECON101 HIST101 PSYCH101 ${approved}`);
  assert.deepEqual(got('CHEM209 CHEM313 CHEM350 CHEM481'), [true, 0]);
  assert.deepEqual(got('CHEM209 CHEM313 CHEM350 CHEM356'), [false, 1], 'none of the four is, whatever CHEM 464 is');
  assert.deepEqual(got('CHEM209 CHEM313 CHEM350 CHEM356 CHEM357'), [false, 1], 'nor of five');
  assert.deepEqual(got('CHEM400 CHEM404 CHEM430 CHEM432'), [true, 0], '“at least one”');
});
test('requirements: a choice made of lists asks for a course of them', () => {
  const now = plansNow(2026);
  // Data Science (BCS): "Complete 1 of the following" over "Choose any course from the following: CS440-CS498, any CS course at the 600- or
  // 700-level" and "Choose any of the following: CO487, CS499T, STAT440".
  const faculty = { ...FAC, COMMST: 'art' };
  const most = 'CS136L CS341 CS348 CS350 CS451 STAT330 STAT331 STAT341 CS135 CS136 CS240 CS241 CS245 CS246 CS251 CS480 CS486 MATH137 MATH138 MATH135 MATH136 MATH235 MATH237 MATH239 STAT230 STAT231 STAT441 STAT442 CS370 ENGL109 COMMST223 HIST101 ECON101 BIOL130 PHYS121 PSYCH211 PHIL200J HIST201 GEOG101';
  const ds = (codes) => met(now.get('h-data-science-bcs'), `${most} ${codes}`, recordedCourses, faculty);
  assert.deepEqual([ds('CS485'), ds('CO487'), ds('CS698')], [[true, 0], [true, 0], [true, 0]], 'from either list');
  assert.deepEqual(ds('')[1], 1, 'none of them');
  assert.deepEqual([ds('CS440'), ds('CS439')].map((x) => x[1]), [0, 1], 'CS 440 is where the numbers start');
  // Human-Computer Interaction Specialization: "Complete 2 of the following" over "Choose any of the following: CS454, CS480, …" and four of
  // "Complete no more than 1 from the following: CS445, ECE451, SE463".
  const hci = (codes) => met(now.get('cs-human-computer-interaction-specialization'), `CS349 CS449 CS492 ENGL108D PSYCH207 ${codes}`);
  assert.deepEqual([hci('CS480 CS486'), hci('CS445 CS446')], [[true, 0], [true, 0]]);
  assert.deepEqual([hci('CS480'), hci('')], [[false, 1], [false, 2]]);
  assert.deepEqual(hci('CS445 ECE451'), [false, 1], 'two of one list that gives no more than one');
  // Quantum Information Option: "Complete 3 courses from the following choices:", a list and five pairs or so with "no more than 1 from the
  // following", and "Complete one additional course (0.5 unit) from the above lists".
  const quantum = (codes) => met(now.get('quantum-information-option'), `PMATH343 CO432 CO481 CS341 ${codes}`);
  assert.deepEqual(quantum('CO331 CO487 STAT330 CS466'), [true, 0]);
  assert.deepEqual([quantum('CO331 CO487 STAT330'), quantum('')], [[false, 1], [false, 4]]);
  assert.deepEqual([quantum('AMATH373 PHYS334 CO487 STAT330'), quantum('AMATH373 PHYS334 CO487 STAT330 CS466')], [[false, 1], [true, 0]], 'AMATH 373 or PHYS 334');
});
test('requirements: one set of three courses, all of it', async () => {
  // Sustainability Specialization, Accounting and Financial Management: "one of the following sets of three courses: ENBUS 310, ENBUS 408, ENBUS
  // 410" and "AFM 485, ENBUS 202, ENBUS 407" (ARTS-BAFM-Degree-Requirements.html), after "ENBUS 102, ENVS 195, ENVS 220", or from 2023–24 "one of
  // ENBUS 102, ENVS 195, …" and "two of ENVS 200, ENVS 205, …".
  for (const [year, core] of [[2021, 'ENBUS102 ENVS195 ENVS220'], [2022, 'ENBUS102 ENVS195 ENVS220'], [2023, 'ENBUS102 ENVS200 ENVS205']]) {
    const plan = (await plansOf(year)).get('accounting-and-financial-management-sustainability-specialization');
    const got = (codes) => met(plan, `${core} ${codes}`);
    assert.deepEqual([got('ENBUS310 ENBUS408 ENBUS410'), got('AFM485 ENBUS202 ENBUS407')], [[true, 0], [true, 0]], String(year));
    assert.deepEqual(got('ENBUS310'), [false, 2], 'one course isn’t a set');
    assert.deepEqual([got('ENBUS310 ENBUS408 ENBUS407'), got('AFM485 ENBUS202')], [[false, 1], [false, 1]], 'nor three of the two sets, nor two of one');
  }
});
test('requirements: each theme of a specialization takes the units it says', () => {
  // Engineering Specialization, Applied Mathematics (2026–27): "Theme 1: Complete a total of 5.5 units. Theme 2: Complete a total of 4.5 units.
  // Theme 3: Complete a total of 4.5 units."
  const got = (codes) => met(plansNow(2026).get('amath-engineering-specialization'), codes);
  const fluids = 'AMATH271 AMATH361 AMATH463 ME219 ME250 ME353 ME354 ME456 CO250 ECE140 ME557';
  const control = 'AMATH455 ECE207 ECE240 ECE318 ECE380 CO250 ECE140 ECE313 ECE484';
  const heat = 'AMATH361 AMATH463 CHE230 CHE231 CHE312 CHE313 CHE330 CHE314 CHE331';
  assert.deepEqual([fluids, control, heat].map(got), [[true, 0], [true, 0], [true, 0]], 'eleven courses, nine and nine');
  assert.deepEqual(got(fluids.replace(' CO250 ECE140', '')), [false, 2], 'nine of the first theme’s aren’t enough');
  assert.deepEqual([got(heat.replace(' CHE331', '')), got(heat.replace('CHE331', 'ME353'))], [[false, 1], [false, 1]], 'eight of the third’s, with one of the first’s or without');
});
test('requirements: “The remaining 3 courses can be from List 1 or 2.”', () => {
  // Sustainable Cities Specialization, Environmental Engineering (2026–27): "Complete a minimum of five courses totaling 2.5 units or greater
  // according to the requirements below.", "List 1: Complete 2 of the following: AE572, CIVE440, ENVE577, ENVE583".
  const now = plansNow(2026);
  const cities = (codes) => met(now.get('enve-sustainable-cities-specialization'), codes);
  assert.deepEqual(cities('AE572 CIVE440 PLAN100 PLAN240 STV305'), [true, 0]);
  assert.deepEqual([cities('AE572 CIVE440'), cities('AE572 CIVE440 PLAN100 PLAN240')], [[false, 3], [false, 1]], 'List 1’s two alone, and two of the three');
  assert.deepEqual([cities('AE572 CIVE440 ENVE577 ENVE583 PLAN100'), cities('AE572 PLAN100 PLAN240 PLAN341 STV305'), cities('AE572 CIVE440 PLAN100 PLAN240 CIVE343')], [[true, 0], [false, 1], [false, 1]], 'two more of List 1 are; but it still wants its two, and the rest are on neither');
  // Biomaterials and Tissues Specialization, Biomedical Engineering (2026–27): "The remaining course can be taken from List 3, 4, or 5."
  const tissues = (codes) => met(now.get('bme-biomaterials-and-tissues-specialization'), `BME386 BME564 BIOL240 BIOL373 BME552 CHE541 ${codes}`);
  assert.deepEqual(['SYDE586', 'BME553', 'ME435'].map(tissues), [[true, 0], [true, 0], [true, 0]], 'from each of the three');
  assert.deepEqual(tissues(''), [false, 1], 'six of the “total of seven courses”');
  assert.deepEqual(tissues('BIOL239'), [false, 1], 'a third of List 2');
});
test('requirements: no more than one organic chemistry course toward the Life Sciences Option’s third theme', async () => {
  // "For Theme 3, no more than one of CHEM262, CHEM266, or NE 222 can be used." (2024–25 on)
  const one = [{ n: 1, cs: ['CHEM262', 'CHEM266', 'NE222'] }];
  assert.deepEqual(PW.capsOf('For Theme 3, no more than one of CHEM262, CHEM266, or NE 222 can be used.'), one);
  assert.deepEqual(PW.capsOf('For Theme 3: no more than one of CHEM262, CHEM266, or NE222 can be used.'), one);
  assert.equal(PW.capsOf('For Theme 3, normally no more than one of CHEM262, CHEM266, or NE222 can be used.'), null, 'a condition it can’t check stays in words');
  // To 2023–24, "Electives: choose three" over "BIOL 349", "One of CHEM 237, CHEM 233, NE 224", "One of CHEM 266, CHEM 262, NE 222", … (ENG-Life-Sciences-Option.html)
  for (const plan of [plansNow(2026), await plansOf(2021), await plansOf(2023)].map((y) => y.get('life-sciences-option'))) {
    const got = (codes) => met(plan, `CHE102 ECE105 PHYS280 PHYS380 ${codes}`);
    assert.deepEqual(got('CHEM262 CHEM357 PHYS395'), [true, 0]);
    assert.deepEqual(got('CHEM262 NE222 PHYS395'), [false, 1], 'two of them are one');
    assert.deepEqual(got('CHEM262 NE222 PHYS395 PHYS396'), [true, 0], 'which leaves room for another');
  }
  assert.ok(!plansNow(2026).get('life-sciences-option').ac, 'and the line isn’t among the ones left to check by hand');
});
test('requirements: a list’s condition is shown beside it, and the rules after it keep their places', async () => {
  // (A tick by hand is kept by its rule's place in the plan: Honours Chemistry's lines after "a minimum of 1.5 units chosen from CHEM 310, …, with
  // a minimum of 0.5 unit chosen from CHEM 310 and CHEM 313", where they were before that condition was read.)
  const places = { 2019: ['s0.6', 's0.7'], 2020: ['s0.8', 's0.9'], 2021: ['s0.8', 's0.9'], 2022: ['s0.7', 's0.8'], 2023: ['s0.7', 's0.8'] };
  for (const [year, [level, more]] of Object.entries(places)) {
    const plan = (await plansOf(Number(year))).get('h-chemistry');
    const at = (re) => counted(plan, '').rows.filter((r) => re.test(r.text ?? '')).map((r) => r.key);
    assert.deepEqual(at(/^a minimum of 2\.0 (?:lecture )?units (?:chosen )?from 400-level/), [level], year);
    if (Number(year) < 2021) assert.deepEqual(counted(plan, '').rows.filter((r) => r.tick).map((r) => r.tick).slice(-2), [`h-chemistry:${level}`, `h-chemistry:${more}`]);
    const k = plan.req[0].r.findIndex((n) => n.i?.at(-1).c?.join(' ') === 'CHEM310 CHEM313 CHEM323 CHEM350 CHEM360');
    assert.deepEqual([plan.req[0].r[k].g, plan.req[0].r[k].i.map((n) => Boolean(n.info))], ['all', [true, false]], 'the condition and its list, in the list’s place');
  }
  // (And what's said of such a list after: "BIOL 382 counts as an AMATH course for the purpose of the “at least two different subject codes” …")
  const comp = (await plansOf(2022)).get('h-computational-mathematics');
  assert.deepEqual(everyRule(comp).filter((n) => n.ds).map((n) => n.as), everyRule(comp).filter((n) => n.ds).map(() => ({ BIOL382: 'AMATH' })));
});

test('requirements: Fill in courses offers the courses a rule must have some of, where no placeholder is one of them', async () => {
  // Architectural Studies, 2022–23: "A minimum of three and up to four architecture electives", and "A minimum of two electives will be
  // taken from the 500-level series". ARCH 4XX isn't ARCH 510, so three of them left the plan two courses short.
  const plan = (await plansOf(2022)).get('h-architectural-studies');
  const then = await coursesIn(2022);
  const courses = Object.fromEntries(['ARCH428', 'ARCH446', 'ARCH510', 'ARCH520', 'ARCH540', 'ARCH570', 'ARCH580'].map((c) => [c, [c, then.course(c)?.units ?? 0.5, 0, 0, 0, [1, 1, 1], []]]));
  const items = (...have) => {
    const grid = new Map();
    for (const c of have) PE.addPlanned(grid, c);
    const it = PE.fillItems(plan, grid, { courses });
    const rule = it.words.find((w) => /architecture electives/.test(w.text));
    return { pick: it.picks.map((x) => `${x.n}: ${x.options.flatMap((o) => o.codes).join(' ')}`), more: rule ? `${rule.count} ${rule.ph}` : null };
  };
  const electives = (...codes) => {
    const grid = new Map();
    for (const c of codes) PE.addPlanned(grid, c);
    return PE.evaluate(plan, grid, { courses }).rows.find((r) => /architecture electives/.test(r.text ?? '')).got.length;
  };
  assert.deepEqual(items(), { pick: ['2: ARCH510 ARCH520 ARCH540 ARCH570 ARCH580'], more: '1 ARCH4XX' });
  assert.equal(electives('ARCH510', 'ARCH520', 'ARCH4XX'), 3, 'what it offers is what the rule counts');
  assert.equal(electives('ARCH4XX', 'ARCH4XX', 'ARCH4XX'), 1, 'and three placeholders are one of the three');
  // One of the two there already: one to pick. Both: only the third is left.
  assert.deepEqual(items('ARCH540'), { pick: ['1: ARCH510 ARCH520 ARCH570 ARCH580'], more: '1 ARCH4XX' });
  assert.deepEqual(items('ARCH540', 'ARCH580'), { pick: [], more: '1 ARCH4XX' });
});
test('requirements: “Any AFM course at the 300- or 400-level not listed above” is one of the two', async () => {
  // Computing and Financial Management, 2019–20 to 2023–24: "Two of", over "AFM 291 …", "Any AFM course at the 300- or 400-level not listed above",
  // "ECON 201 …"; then "Two additional AFM courses (1.0 unit) at the 300- or 400-level not listed above.", and from 2021–22 CFM 401 beside those
  // two, or a third. (ARTS-BCFM-Overview-and-Degree-Requirements.html)
  const all = 'AFM272 AFM322 AFM424 AFM425 CS135 CS136 CS240 CS241 CS245 CS246 CS341 CS486 CS348 CS350 ECON101 ECON102 STAT373 MATH135 MATH136 MATH137 MATH138 MATH239 STAT230 STAT231 ENGL109 HIST101 HIST102 PHIL145 PSYCH101';
  const rest = { 2019: 'AFM101 AFM102 AFM121 AFM131 AFM231 AFM372 SPCOM223', 2020: 'AFM101 AFM102 AFM121 AFM131 AFM231 AFM372 SPCOM223', 2021: 'AFM132 AFM191 AFM275 CFM101 CFM301 SPCOM223', 2022: 'AFM132 AFM191 AFM275 CFM101 CFM301 CS136L SPCOM223', 2023: 'AFM132 AFM191 AFM274 CFM101 CFM301 CS136L COMMST223' };
  for (const [year, own] of Object.entries(rest)) {
    const plan = (await plansOf(Number(year))).get('h-computing-and-financial-management');
    const got = (codes) => met(plan, `${all} ${own} ${codes}`);
    const more = Number(year) < 2021 ? '' : ' CFM401';
    assert.deepEqual(got(`AFM291 ECON201 AFM321 AFM433${more}`), [true, 0], `${year}: two the list names`);
    assert.deepEqual(got(`AFM291 AFM331 AFM321 AFM433${more}`), [true, 0], `${year}: or one of them and AFM 331`);
    assert.deepEqual(got(`AFM331 AFM434 AFM321 AFM433${more}`), [true, 0], `${year}: or AFM 331 and AFM 434`);
    // A course for one rule each: three AFM courses aren't the four. Nor is one at the 200-level, or AFM 424, which the plan requires.
    assert.deepEqual([got('AFM331 AFM434 AFM321'), got('AFM331 AFM434 AFM321 AFM212')], Number(year) < 2021 ? [[false, 1], [false, 1]] : [[false, 2], [false, 2]], year);
    if (more) assert.deepEqual([got('AFM331 AFM434 AFM321 AFM433'), got('AFM331 AFM434 AFM321 AFM433 AFM351')], [[false, 1], [true, 0]], `${year}: a fifth, without CFM 401`);
    const listed = Number(year) < 2021 ? ['AFM322', 'AFM372', 'AFM424', 'AFM425'] : ['AFM322', 'AFM424', 'AFM425'];
    for (const n of everyRule(plan).filter((x) => /not listed above/.test(x.t ?? ''))) assert.deepEqual(n.no, listed, `${year}: ${n.t}`);
  }
});
