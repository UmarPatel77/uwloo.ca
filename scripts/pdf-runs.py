"""Every run of text in a PDF, with its place and its type: what scripts/lib/ugbook.mjs reads the two printed
calendars (2007-08, 2008-09) from. Their columns, sizes, bolds and italics are all that says what a line is, and
2008-09's bold and italics aren't in its fonts: Word drew them, by stroking the letters and by slanting them.

    python3 -I scripts/pdf-runs.py Ch13_courses.pdf > runs.json        (needs pdfminer.six)

-> [{"w": 612, "h": 792, "runs": [[top, left, right, end of its first word, size, "" | "b" | "i" | "bi", text], ...]}, ...]
   one per page, in points from the page's top left corner; a run is the letters of one line, one type and no gap.
"""
import json
import sys

from pdfminer.converter import PDFLayoutAnalyzer
from pdfminer.pdfdocument import PDFDocument
from pdfminer.pdfinterp import PDFPageInterpreter, PDFResourceManager
from pdfminer.pdfpage import PDFPage
from pdfminer.pdfparser import PDFParser

GAP = 1.1  # letters further apart than this, with no space between them, aren't one run: a tab, or (ten times in 2007) a space


class Letters(PDFLayoutAnalyzer):
    """Keeps each letter's baseline, sides, size and look, as they're drawn."""

    def __init__(self, resources):
        super().__init__(resources, laparams=None)
        self.pages = []
        self.stroked = False

    def begin_page(self, page, ctm):
        super().begin_page(page, ctm)
        self.letters = []

    def render_string(self, textstate, seq, ncs, graphicstate):
        self.stroked = textstate.render == 2
        super().render_string(textstate, seq, ncs, graphicstate)

    def render_char(self, matrix, font, fontsize, *rest):
        n = len(self.cur_item._objs)
        width = super().render_char(matrix, font, fontsize, *rest)
        for o in self.cur_item._objs[n:]:
            across, _, slant, up, left, base = o.matrix
            look = ("b" if self.stroked or "Bold" in o.fontname else "") + ("i" if slant or "Italic" in o.fontname else "")
            self.letters.append((base, left, left + o.adv * across, round(abs(up) * fontsize, 1), look, o.get_text()))
        return width

    def receive_layout(self, page):
        self.pages.append({"w": round(page.width), "h": round(page.height), "runs": runs(self.letters, page.height)})


def runs(letters, height):
    out = []
    for base, x0, x1, size, look, text in sorted(letters, key=lambda c: (-round(c[0], 1), c[1])):
        last = out[-1] if out else None
        if last and abs(last["base"] - base) < 0.3 and last["size"] == size and last["look"] == look and -3 < x0 - last["end"] < GAP:
            last["text"] += text
        else:
            last = {"base": base, "x0": x0, "x1": x0, "first": None, "size": size, "look": look, "text": text}
            out.append(last)
        last["end"] = x1
        if text.strip():
            last["x1"] = x1
        elif last["first"] is None and last["text"].strip():
            last["first"] = last["x1"]
    return [
        [round(height - r["base"], 1), round(r["x0"], 1), round(r["x1"], 1), round(r["first"] or r["x1"], 1), r["size"], r["look"], r["text"]]
        for r in out
    ]


with open(sys.argv[1], "rb") as f:
    resources = PDFResourceManager()
    device = Letters(resources)
    interpreter = PDFPageInterpreter(resources, device)
    for page in PDFPage.create_pages(PDFDocument(PDFParser(f))):
        interpreter.process_page(page)
json.dump(device.pages, sys.stdout, ensure_ascii=False, separators=(",", ":"))
