#!/usr/bin/env python3
"""r/uwaterloo archive files -> data/reddit/{SUBJ}.json: every post and comment that mentions a course.

This is the full rebuild, from files of the whole subreddit (zstandard-compressed or plain JSON lines):

    python -I tools/reddit/index_dump.py --posts uwaterloo_submissions.zst --comments uwaterloo_comments.zst

Each option takes several files. When two rows are the same post or comment, the later one counts (it knows
what was deleted since). What's newer than the files is added by tools/reddit/update.py, by the same rules
(index() below).

For each mention it keeps the post, the thread starter (the top-level comment the reply hangs
from) and the comment itself, so the site can show the conversation in order:

    post  ->  thread starter  ->  the comment that mentions the course

TEXT controls how much wording is stored (data/reddit is public once pushed):
    --text none     ids, dates, scores and titles only
    --text snippet  plus a short verbatim excerpt of each part (default)
Anything deleted or removed when it was archived is left out entirely, and text is never
reworded. A row marked "unchecked" (from a copy that doesn't say what was deleted since) counts for its title
and for which courses it names; its text and author aren't kept, and its entry says so ("title_only": which of
the two names the course).
Reading .zst files needs: pip install zstandard
"""
import argparse
import collections
import io
import json
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))

# --------------------------------------------------------------------------
# Course codes
# --------------------------------------------------------------------------

# UW subject codes (checked against the archive: real codes are mostly written in capitals, English words
# mostly in lowercase). The site only shows codes that exist in a calendar, so an extra code here is
# harmless; a missing one loses mentions. One Waterloo adds later joins by itself: see new_subjects().
SUBJECTS = set("""
ACC ACINTY ACTSC ADMGT AE AFM AHS AMATH ANTH APPLS ARABIC ARBUS ARCH ARCHL ARTS ASL AVIA BASE BE BET BIOL
BLKST BME BUS CCIV CDNST CFM CHE CHEM CHINA CI CIVE CLAS CM CMW CO COGSCI COMM COMMST CROAT CS CT DAC DANCE
DATSC DEI DEVP DRAMA DUTCH EARTH EASIA ECDEV ECE ECON EECG EMLS ENBUS ENGL ENVE ENVS ENVST ERS FCIT FINE FR
GBDA GDS GEMCC GENE GEOE GEOG GER GERON GGOV GRK GS GSJ HEALTH HHUM HIST HLTH HRM HRTS HSG HUMSC INDENT
INDEV INDG INNOV INTEG INTST ISS ITAL ITALST JAPAN JS KIN KOREA LAT LS MATBUS MATH ME MEDSCI MEDVL MENN MENV
MGMT MNS MOHAWK MSCI MSE MTE MTHEL MUSIC NANO NE NES OPTOM PACS PD PDARCH PDPHRM PERST PHARM PHIL PHS PHYS
PLAN PMATH POLSH PORT PS PSCI PSYCH QIC RCS REC REES RS RUSS SCBUS SCI SDS SE SFM SI SMF SOC SOCIN SOCWK SPAN
SPCOM SRF STAT STV SUSM SWK SWREN SYDE TAX THPERF TN TOUR TS UCR UKRAN UNIV VCULT WATER WIL WKRPT WS
""".split())

# Subjects with course pages that aren't looked for. AM: people mean AMATH (see INFORMAL). COOP 1, 2… are work
# terms, and "coop 4 days ago" is noise. The others are too short or too common to tell from words, and nobody
# has written one about a course.
LEFT_OUT = {"AM", "COOP", "DM", "ELE", "GA", "IFS", "IS", "LED", "PAS", "UN"}


def new_subjects():
    """Subjects with classes this term or the next (data/classes/) that aren't in either list yet. Codes that end
    in W are Laurier's."""
    seen, folder = set(), os.path.join(ROOT, "data", "classes")
    for name in os.listdir(folder) if os.path.isdir(folder) else []:
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            seen.update(re.findall(r'"([A-Z]{2,6})\d{3}(?!W")[A-Z]?"', f.read()))
    return seen - SUBJECTS - LEFT_OUT


# Informal spellings -> code
INFORMAL = {"STATS": "STAT", "ACTSCI": "ACTSC", "PSYC": "PSYCH", "BIO": "BIOL", "HEALTH": "HLTH", "AM": "AMATH",
            "CNO": "CO", "C&O": "CO", "E&CE": "ECE"}

# Lowercase is accepted ("cs135", "math 135") except for codes that are also common words or
# slang ("me 100", "fine 100", "so 2"): those count only in capitals.
CAPS_ONLY = {"AE", "AM", "ARTS", "BE", "BET", "BIO", "BU", "BUS", "CHINA", "CI", "CM", "CO", "CT", "DAC", "DANCE",
             "DEI", "EARTH", "FINE", "FR", "GDS", "GENE", "GS", "HEALTH", "ISS", "JAPAN", "JS", "KIN", "KOREA", "LAT",
             "LS", "ME", "MUSIC", "NE", "NES", "PD", "PHS", "PLAN", "PORT", "PS", "REC", "RS", "SE", "SI", "SOC", "SPAN",
             "SWK", "TAX", "TN", "TOUR", "TS", "UCR", "UNIV", "WATER", "WIL", "WS"}

NEW = new_subjects()
SUBJECTS |= NEW
CAPS_ONLY |= NEW

NUM = r"\d{3}[A-Za-z]?"
CODE_RE = re.compile(r"(?<![A-Za-z0-9&])(C&O|E&CE|[A-Za-z]{2,6})[ \-]?(" + NUM + r")(?![0-9A-Za-z%$])"
                     r"((?:\s*(?:/|,|&|\band\b|\bor\b)\s*" + NUM + r"(?![0-9A-Za-z%$]))*)")
MORE_RE = re.compile(r"(\d{3}[A-Za-z]?)")

# Subjects whose courses have one- or two-digit numbers (PD 1, PD 11, PD 20, PDPHRM 3). Any case counts here:
# on r/uwaterloo "pd11" and "Pd 5" are the course (checked against the archive), unlike "pd 120".
SHORT = ("PD", "PDARCH", "PDPHRM")
SHORT_RE = re.compile(r"(?<![A-Za-z0-9&])(" + "|".join(SHORT) + r")[ \-]?(\d{1,2})(?![0-9A-Za-z%$])(?!\.\d)", re.I)


def codes_in(text):
    """{code: first character offset} for every course mentioned in `text`."""
    out = {}
    for m in CODE_RE.finditer(text or ""):
        raw = m.group(1)
        subj = INFORMAL.get(raw.upper(), raw.upper())
        if subj not in SUBJECTS:
            continue
        if not raw.isupper() and (subj in CAPS_ONLY or raw.upper() in CAPS_ONLY):
            continue
        nums = [m.group(2)] + MORE_RE.findall(m.group(3) or "")
        for n in nums:
            suf = n[3:]
            code = subj + n[:3] + (suf if suf.isupper() or suf == "l" else "")  # CS136L, cs136l; not "135s"
            out.setdefault(code.upper(), m.start())
    for m in SHORT_RE.finditer(text or ""):
        out.setdefault(m.group(1).upper() + str(int(m.group(2))), m.start())   # "PD 01" -> PD1
    return out


# --------------------------------------------------------------------------
# Text
# --------------------------------------------------------------------------

GONE = {"[deleted]", "[removed]", "[ Removed by Reddit ]", "[removed by reddit]"}


def gone(o, field):
    meta = o.get("_meta") or {}
    return (o.get(field) or "").strip() in GONE or meta.get("was_deleted_later") or o.get("removed_by_category")


def clean(s):
    s = re.sub(r"\[([^\]]+)\]\((?:https?://|/)[^)]*\)", r"\1", s or "")   # [text](url) -> text
    s = re.sub(r"(?m)^\s*(?:&gt;|>).*$", "", s)                            # quoted replies
    s = re.sub(r"[*_~`#^]+", "", s).replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return re.sub(r"\s+", " ", s).strip()


def excerpt(text, code=None, limit=280):
    """A verbatim window of `text`: whole sentences around the first mention of `code`, else the start."""
    t = clean(text)
    if not t or len(t) <= limit:
        return t
    pos = codes_in(t).get(code) if code else None
    if pos is None:
        cut = t[:limit]
        end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
        return (cut[:end + 1] if end > limit * 0.5 else cut.rsplit(" ", 1)[0]) + " …"
    start = max(0, pos - limit // 3)
    s = max(t.rfind(". ", 0, pos), t.rfind("? ", 0, pos), t.rfind("! ", 0, pos))
    if s >= start - 80:
        start = s + 2 if s > 0 else 0
    elif start > 0:
        start = t.find(" ", start) + 1
    end = min(len(t), start + limit)
    e = max(t.rfind(". ", start, end), t.rfind("? ", start, end), t.rfind("! ", start, end))
    if e > pos:
        end = e + 1
    elif end < len(t):
        end = t.rfind(" ", start, end)
    out = t[start:end].strip()
    return ("… " if start > 0 else "") + out + (" …" if end < len(t) else "")


# --------------------------------------------------------------------------


def rows(path):
    """The JSON lines of one archive file, compressed (.zst) or plain."""
    with open(path, "rb") as f:
        if path.endswith(".zst"):
            import zstandard  # only needed for the archive files
            f = zstandard.ZstdDecompressor(max_window_size=2 ** 31).stream_reader(f)
        for line in io.TextIOWrapper(f, encoding="utf-8", errors="replace"):
            try:
                yield json.loads(line)
            except ValueError:
                continue


def each(paths):
    for path in paths:
        yield from rows(path)


def base36(n):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while n:
        n, r = divmod(n, 36)
        out = digits[r] + out
    return out or "0"


def parent_of(o):
    """'t1_abc' / 't3_xyz'. A few 2023 rows store the parent as a decimal number instead."""
    p = o.get("parent_id")
    if isinstance(p, int):
        b = base36(p)
        return ("t3_" if b == (o.get("link_id") or "")[3:] else "t1_") + b
    return p or ""


def num(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return 0


def index(submissions, comments, keep_text=True, log=lambda *a: None):
    """{SUBJ: {code: [entries newest first]}} from rows. `submissions()` and `comments()` start a fresh pass
    over the rows; comments are read twice, so millions of them never sit in memory at once."""
    # 1. Posts: everything needed to show a post as context, plus the posts that mention courses.
    posts, mentions = {}, collections.defaultdict(list)
    for o in submissions():
        pid = o.get("id")
        unchecked = bool(o.get("unchecked"))
        if not pid or (unchecked and pid in posts):
            continue
        title = clean(o.get("title"))
        body = None if gone(o, "selftext") else (o.get("selftext") or "")
        posts[pid] = dict(t=num(o.get("created_utc")), title=title, score=num(o.get("score")),
                          n=num(o.get("num_comments")), unchecked=unchecked,
                          author=None if unchecked or o.get("author") in (None, "[deleted]") else o.get("author"),
                          body=None if unchecked else body)
        found = codes_in(title)
        for code in codes_in(body):
            found.setdefault(code, None)
        for code in found:
            mentions[code].append(("p", pid, None))
    log("posts: %d, mentioning a course: %d" % (len(posts), sum(len(v) for v in mentions.values())))

    # 2. Comments: parents for every comment (to find each reply's thread starter), and the matches.
    parent, hits = {}, []
    for o in comments():
        cid = o.get("id")
        if not cid:
            continue
        parent[cid] = parent_of(o)
        if gone(o, "body"):
            continue
        found = codes_in(o.get("body"))
        if found:
            hits.append((cid, (o.get("link_id") or "")[3:], found))
    log("comments: %d, mentioning a course: %d" % (len(parent), len(hits)))

    need, starter_of = set(), {}
    for cid, pid, found in hits:
        top = starter(parent, cid)
        if top:
            need.add(top)
            starter_of[cid] = top
        need.add(cid)
        for code in found:
            mentions[code].append(("c", pid, cid))

    # 3. Text for the matches and their thread starters.
    info = {}
    for o in comments():
        cid = o.get("id")
        if cid in need:
            info[cid] = dict(t=num(o.get("created_utc")), score=num(o.get("score")),
                             author=None if o.get("author") in (None, "[deleted]") else o.get("author"),
                             body=None if gone(o, "body") else o.get("body"))
    del parent

    # 4. The entries.
    by_subject = collections.defaultdict(dict)
    for code, items in mentions.items():
        out, seen = [], set()
        for kind, pid, cid in items:
            key = (pid, cid)
            if key in seen or pid not in posts:
                continue
            seen.add(key)
            p = posts[pid]
            e = dict(post=pid, t=p["t"], title=p["title"], score=p["score"], n=p["n"])
            if kind == "p":
                e["in"] = "post"
                if p["unchecked"]:
                    e["title_only"] = "title" if code in codes_in(p["title"]) else "text"
                if keep_text and p["body"]:
                    e["post_text"] = excerpt(p["body"], code)
                    e["post_author"] = p["author"]
            else:
                c = info.get(cid)
                if not c or c["body"] is None:
                    continue
                e.update(comment=cid, t=c["t"], c_score=c["score"], **{"in": "comment"})
                if keep_text:
                    e["text"] = excerpt(c["body"], code)
                    e["author"] = c["author"]
                    if p["body"]:
                        e["post_text"] = excerpt(p["body"], limit=200)
                    top = starter_of.get(cid)
                    if top and top in info:
                        t = info[top]
                        e["starter"] = top
                        e["starter_text"] = excerpt(t["body"], limit=200) if t["body"] is not None else "[deleted]"
                        e["starter_author"] = t["author"]
            out.append(e)
        out.sort(key=lambda e: -e["t"])
        if out:
            by_subject[re.match(r"[A-Z]+", code).group(0)][code] = out
    return by_subject


def starter(parent, cid):
    """Top-level comment above `cid` (None if `cid` is itself top-level or the chain is broken)."""
    cur = cid
    for _ in range(200):
        p = parent.get(cur, "")
        if p.startswith("t3_"):
            return cur if cur != cid else None
        if not p.startswith("t1_"):
            return None
        cur = p[3:]
    return None


def write_subject(out, subj, codes):
    with open(os.path.join(out, "%s.json" % subj), "w", encoding="utf-8") as f:
        json.dump(codes, f, ensure_ascii=False, separators=(",", ":"))


def write_meta(out, **more):
    """data/reddit/_meta.json, counted from the files as they are now. Times are Unix seconds."""
    courses = mentions = 0
    for name in os.listdir(out):
        if re.fullmatch(r"[A-Z]+\.json", name):
            with open(os.path.join(out, name), encoding="utf-8") as f:
                codes = json.load(f)
            courses += len(codes)
            mentions += sum(len(v) for v in codes.values())
    meta = dict(more, courses=courses, mentions=mentions)
    with open(os.path.join(out, "_meta.json"), "w") as f:
        json.dump(meta, f)
    return meta


def newest(rows_):
    return max((num(o.get("created_utc")) for o in rows_), default=0)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--posts", nargs="+", required=True, help="submissions files, .zst or JSON lines")
    ap.add_argument("--comments", nargs="+", required=True, help="comments files, .zst or JSON lines")
    ap.add_argument("--text", choices=["none", "snippet"], default="snippet")
    ap.add_argument("--out", default=os.path.join(ROOT, "data", "reddit"))
    args = ap.parse_args()

    def log(line):
        print(line, file=sys.stderr)

    by_subject = index(lambda: each(args.posts), lambda: each(args.comments), args.text == "snippet", log)
    os.makedirs(args.out, exist_ok=True)
    for name in os.listdir(args.out):  # a subject that has nothing any more
        if re.fullmatch(r"[A-Z]+\.json", name) and name[:-5] not in by_subject:
            os.remove(os.path.join(args.out, name))
    for subj, codes in sorted(by_subject.items()):
        write_subject(args.out, subj, codes)
    # Posts and comments can run to different days, and update.py carries on from each.
    whole = newest(o for o in each(args.posts) if not o.get("unchecked"))
    meta = write_meta(args.out, source="Arctic Shift / Watchful1 per-subreddit archive", text=args.text,
                      through=max(whole, newest(each(args.posts))), posts_through=whole,
                      comments_through=newest(each(args.comments)))
    log("wrote %d subjects, %d courses, %d mentions -> %s" % (len(by_subject), meta["courses"], meta["mentions"],
                                                             os.path.relpath(args.out, ROOT)))


if __name__ == "__main__":
    main()
