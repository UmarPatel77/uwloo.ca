// Pages of the 2019–20 and 2020–21 calendars whose lists are only in their words ("One of the following two options:",
// "Option one:", then a paragraph each), laid out as the lists they are. A layout is the page's own words, indented:
//   - two spaces a level of list (none: a paragraph), ## and so on a heading;
//   - "…" alone stands for the lines in between, as they are; at a line's end, for the rest of that line;
//   - "~" marks what's shown but isn't asked for: examples, and electives that the breadth list already counts.
// archiveolder.mjs finds each one's place by its words, all of them in order, and leaves a page alone where they differ,
// so a layout can't put anything on a page that the calendar doesn't say.
export const LAYOUTS = [
  // Environment, Resources and Sustainability: a seminar and one course more, or the thesis.
  [
    /\/ENV-Env-Res-Sus-(?:Bach-of-Env-Studies|Env-Res-Stud-Hons)/,
    `
  One of the following two options:
    Option one:
      ERS 402 Senior Honours Research Seminar,
      plus one additional ERS 300- or 400- level course (0.5 unit)
    Option two:
      ERS 403A/ERS 403B Senior Honours Thesis`,
  ],
  [
    /\/ENV-Env-Res-Sus-Env-Res-Stud-Joint-Honours/,
    `
  One of the following two options:
    Option one:
      ERS 402
      plus one ERS course at either the 300- or 400-level
    Option two:
      ERS 403A/
      ERS 403B*
## Elective Core Courses
  Three (1.5 units) ERS- and/or ENVS-labelled courses in addition to those required.`,
  ],
  // Environment and Business: two courses, or GEOG 459 (1.0 unit).
  [
    /\/ENV-(?:Env-Business-Bachelor|Honours-Environment-(?:and-)?Business)/,
    `
  One of the following two options:
    Option one:
      Two courses from the following:
        …
    Option two:
      GEOG 459 Energy and Sustainability (1.0 unit)`,
  ],
  // Geomatics: the thesis and three electives, or six electives.
  [
    /\/ENV-Honours-Geomatics/,
    `
  One of:
    GEOG 490A…
    ~or
    Six electives (3.0 units)`,
  ],
  // The specializations Geography's majors share: a capstone course is one of List A's 3.0 units.
  [
    /\/ENV-Bachelor-Environmental-Stds-Specializations/,
    `
##### List A:
  …
###### Capstone Courses:
  …
##### List B:`,
  ],
  // Environmental Assessment: a course from two of four lists.
  [
    /\/ENV-Diplomas\.html#diploma-in-environmental-assessment/,
    `
  One course from two of the following lists:
    List A: Courses that study the biophysical environment: BIOL 351…
    List B: Skills courses on modeling, surveying, and other information gathering and analysis: BIOL 470…
    List C: Courses on related approaches to planning, analysis, and problem solving: BIOL 455…
    List D: Courses that involve material useful for case application of environmental assessment and related approaches to planning analysis, and problem solving: ENVE 577…`,
  ],
  // Systems Design Engineering, 2019–20: its packages of technical electives are under that heading, as in the calendars
  // since, and the Computer Option (a page of its own: archiveolder.mjs) takes four from sets that overlap.
  [
    /\/ENG-Systems-Design-Engineering/,
    `
### Technical Elective Packages
…
#### Systems Modelling and Analysis
…
### Faculty of Engineering Approved Options`,
  ],
  [
    /\/ENG-Systems-Design-Engineering\.html#computer-option/,
    `
  SYDE 322 Software Design
#### 4B (Winter)
  CS 450 Computer Architecture or ECE 327 Digital Hardware Systems
  In addition, four other technical electives must be taken from the following list.…
    …
    Software Design and Architectures:
      At most one of CS 446 or ECE 452
    Microprocessor Systems and Interfacing:
      At most one of ECE 224 or MTE 325
    Distributed Systems:
      At most one of CS 454 or ECE 454
    Communications, Signal and Image Processing:
      At most two of ECE 358, ECE 413, ECE 414, ECE 415, SYDE 575
    Database Systems:
      At most one of CS 348, CS 448, ECE 356
    Machine Intelligence:
      At most one of CS 486, ECE 457A, SYDE 372, SYDE 522
    Computer Architecture:
      At most one of CS 450 or ECE 429
    Real-Time and Operating Systems:
      At most one of CS 350, CS 450, CS 452, ECE 254, MTE 241
    Interface Design:
      At most one of CS 349 or SYDE 542`,
  ],
  // The Software Engineering Option, 2019–20: a set of courses for each degree.
  [
    /\/ENG-Software-Engineering-Option/,
    `
  All of the following courses are required for students enrolled in a BASc degree.
    …
  All of the following courses are required for students enrolled in a BCS degree.
    …
## Foundation Courses`,
  ],
  // Knowledge Integration: courses it names as examples, and electives that its breadth requirements are part of.
  [
    /\/ENV-(?:Bachelor-of|Honours)-Knowledge-Integration/,
    `
Students are not limited to first-year courses or those with corresponding labs…
~ …
The natural/physical sciences requirement cannot be satisfied…`,
  ],
  [/\/ENV-(?:Bachelor-of|Honours)-Knowledge-Integration/, '~Eight electives† (4.0 units)…'],
  [/\/ENV-(?:Bachelor-of|Honours)-Knowledge-Integration/, '~Seven electives† (3.5 units)…'],
  [
    /\/ENV-Knowledge-Integration-Minor/,
    `
  One of the following two options:
    Option 1:
      Museum sequence: INTEG 230 (0.25 unit), INTEG 320, INTEG 321 (0.75 unit)
    Option 2:
      Three (1.50 units) additional INTEG-labelled courses`,
  ],
];
