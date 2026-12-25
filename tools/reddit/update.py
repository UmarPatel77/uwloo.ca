#!/usr/bin/env python3
"""What's new on r/uwaterloo -> data/reddit/{SUBJ}.json, added to everything already there.

    python -I tools/reddit/update.py [--minutes 40] [--api https://…]

Asks Arctic Shift (github.com/ArthurHeitmann/arctic_shift), a public archive of Reddit with an API anyone may
use, for every r/uwaterloo post and comment since the last run, and keeps the ones that mention a course, by
the same rules as the full rebuild (index_dump.py). Older entries are never dropped for their age.
.github/workflows/reddit.yml runs it daily, before the site's build. It never asks reddit.com, whose robots.txt
tells programs to stay out.

- One request at a time with a pause between, under uwloo's own name; "slow down" (429) is obeyed.
- The last two days are asked for again each time: scores settle, and what was deleted since comes out.
- If the archive doesn't answer, or says no, nothing changes and the run still ends well. The next one carries on
  from the same place. If it stops partway, what came before it is kept, up to that time.
"""
import argparse
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import index_dump as ix  # noqa: E402

API = "https://arctic-shift.photon-reddit.com"
SUB = "uwaterloo"
NAME = "uwloo.ca-reddit/1.0 (+https://uwloo.ca)"
AGAIN = 2 * 86400     # seconds before the last one to ask for again
IDS = 500             # ids per request, the API's limit


class Stop(Exception):
    """The archive isn't answering, or said no. Never retried another way."""


class Archive:
    def __init__(self, base, pause=1.0, minutes=40.0):
        self.base, self.pause = base.rstrip("/"), pause
        self.until = time.monotonic() + minutes * 60
        self.asked, self.last = 0, 0.0

    def out_of_time(self):
        return time.monotonic() > self.until

    def get(self, path, **params):
        """The rows one address answers with."""
        url = "%s%s?%s" % (self.base, path, urllib.parse.urlencode(params))
        for attempt in range(3):
            time.sleep(max(0.0, self.last + self.pause * (1 + 4 * attempt) - time.monotonic()))
            self.asked += 1
            try:
                req = urllib.request.Request(url, headers={"User-Agent": NAME, "Accept-Encoding": "gzip"})
                with urllib.request.urlopen(req, timeout=60) as res:
                    raw = res.read()
                    if res.headers.get("Content-Encoding") == "gzip":
                        raw = gzip.decompress(raw)
                got = json.loads(raw)
                rows = got.get("data") if isinstance(got, dict) else got
                if not isinstance(rows, list):
                    raise ValueError(str(got)[:120])
                return rows
            except urllib.error.HTTPError as err:
                if err.code == 429:
                    wait = ix.num(err.headers.get("X-RateLimit-Reset")) or 30
                    if wait > 300 or time.monotonic() + wait > self.until:
                        raise Stop("asked to slow down for %d seconds" % wait)
                    time.sleep(wait + 1)
                elif err.code in (401, 403, 404, 410, 451) or 300 <= err.code < 400:
                    raise Stop("answered %d" % err.code)
                why = "answered %d" % err.code
            except (OSError, ValueError) as err:   # no connection, cut off, or not the archive's JSON
                why = str(getattr(err, "reason", err))[:120]
            finally:
                self.last = time.monotonic()
        raise Stop(why)

    def since(self, kind, t):
        """Every row of `kind` ("posts" or "comments") from time `t` on, oldest first. Stops where the archive does."""
        out, seen = [], set()
        try:
            while not self.out_of_time():
                rows = self.get("/api/%s/search" % kind, subreddit=SUB, after=t, sort="asc", limit="auto")
                fresh = [o for o in rows if o.get("id") and o["id"] not in seen]
                if not fresh:
                    return out, None
                seen.update(o["id"] for o in fresh)
                out += fresh
                t = max(t, max(ix.num(o.get("created_utc")) for o in fresh) - 1)  # several can share a second
            return out, "out of time"
        except Stop as err:
            return out, str(err)

    def by_id(self, kind, ids):
        out, ids = [], sorted(ids)
        for i in range(0, len(ids), IDS):
            out += self.get("/api/%s/ids" % kind, ids=",".join(ids[i:i + IDS]))
        return out


def around(archive, posts, comments):
    """Older posts and comments that the new matches hang from: the post, and the replies above up to the first."""
    have_p = {o["id"] for o in posts}
    parent = {o["id"]: ix.parent_of(o) for o in comments}
    hits = [o for o in comments if not ix.gone(o, "body") and ix.codes_in(o.get("body"))]
    older_p = archive.by_id("posts", {(o.get("link_id") or "")[3:] for o in hits} - have_p - {""})
    older_c, top = [], {o["id"]: o["id"] for o in hits}   # each match, and how far up its replies are known
    for _ in range(200):
        for cid, cur in top.items():
            for _ in range(200):
                if not parent.get(cur, "").startswith("t1_"):
                    break
                cur = parent[cur][3:]
            top[cid] = cur
        need = {cur for cur in top.values() if cur not in parent}
        if not need:
            break
        rows = archive.by_id("comments", need)
        for o in rows:
            parent[o["id"]] = ix.parent_of(o)
        for missing in need - {o["id"] for o in rows}:
            parent[missing] = ""      # not in the archive: the chain ends here
        older_c += rows
    return older_p, older_c


def merge(have, new, back):
    """`new` entries into `have` ({code: [entries]}, both newest first). `back`: the posts and comments that came
    back this time, as (what, id); their old entries give way (a score settled, or it was deleted and nothing
    replaces it). True if it changed."""
    def here(e):
        return ("comment", e["comment"]) if e.get("comment") else ("post", e["post"])
    before = json.dumps(have, sort_keys=True)
    for code in set(have) | set(new):
        out = [e for e in have.get(code, []) if here(e) not in back] + [e for e in new.get(code, []) if here(e) in back]
        out.sort(key=lambda e: -e["t"])
        if out:
            have[code] = out
        else:
            have.pop(code, None)
    return json.dumps(have, sort_keys=True) != before


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--api", default=API)
    ap.add_argument("--minutes", type=float, default=40, help="stop asking after this long, and keep what came")
    ap.add_argument("--pause", type=float, default=1.0, help="seconds between requests")
    ap.add_argument("--dir", default=os.path.join(ix.ROOT, "data", "reddit"))
    args = ap.parse_args()

    def log(line):
        print(line, file=sys.stderr)

    with open(os.path.join(args.dir, "_meta.json")) as f:
        meta = json.load(f)
    archive = Archive(args.api, args.pause, args.minutes)
    posts, why = archive.since("posts", meta["posts_through"] - AGAIN)
    comments, why_c = archive.since("comments", meta["comments_through"] - AGAIN) if posts else ([], why)
    if why or why_c:
        log("The archive stopped: %s" % (why or why_c))
    try:
        older_p, older_c = around(archive, posts, comments)
    except Stop as err:
        log("The archive stopped: %s" % err)
        older_p, older_c, comments = [], [], []     # comments need the threads around them: next time
    if not posts and not comments:
        log("Nothing new. data/reddit stays as it is (%d mentions)." % meta["mentions"])
        return

    found = ix.index(lambda: iter(older_p + posts), lambda: iter(older_c + comments), log=log)
    back = {("post", o["id"]) for o in posts} | {("comment", o["id"]) for o in comments}
    changed, was = [], meta["mentions"]
    names = {n[:-5] for n in os.listdir(args.dir) if re.fullmatch(r"[A-Z]+\.json", n)}
    for subj in sorted(names | set(found)):
        path = os.path.join(args.dir, "%s.json" % subj)
        have = {}
        if subj in names:
            with open(path, encoding="utf-8") as f:
                have = json.load(f)
        if merge(have, found.get(subj, {}), back):
            changed.append(subj)
            if have:
                ix.write_subject(args.dir, subj, have)
            else:
                os.remove(path)
    keep = {k: v for k, v in meta.items() if k not in ("courses", "mentions")}
    keep["posts_through"] = max(meta["posts_through"], ix.newest(posts))
    keep["comments_through"] = max(meta["comments_through"], ix.newest(comments))
    keep["through"] = max(meta["through"], keep["posts_through"], keep["comments_through"])
    now = ix.write_meta(args.dir, **keep)
    day = time.strftime("%Y-%m-%d", time.gmtime(min(now["posts_through"], now["comments_through"])))
    log("%d requests; %d posts and %d comments read; %d subjects changed" % (archive.asked, len(posts), len(comments), len(changed)))
    print("r/uwaterloo to %s: %+d posts and comments" % (day, now["mentions"] - was))


if __name__ == "__main__":
    main()
