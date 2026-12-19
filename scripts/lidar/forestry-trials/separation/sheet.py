"""Print selected full browser views and an aggregate comparison as a field note."""

import csv
import os
from pathlib import Path

from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

out = Path(os.environ.get("REPORT", "."))
for k, v in [("body", "Sans-Regular"), ("bold", "Sans-Bold"), ("title", "Serif-Bold")]:
    pdfmetrics.registerFont(
        TTFont(k, "/usr/share/fonts/truetype/liberation/Liberation" + v + ".ttf")
    )
doc = Canvas(str(out / "Crown-comparison.pdf"), pagesize=(1240, 876))
doc.setTitle("PGMaps | Separating nearby trees in northern BC")


def rect(x, y, w, h, c):
    doc.setFillColor(HexColor(c))
    doc.rect(x, 876 - y - h, w, h, stroke=0, fill=1)


def line(x, y, t, f="body", sz=18, color="#143f39", right=False):
    doc.setFillColor(HexColor(color))
    doc.setFont(f, sz)
    width = pdfmetrics.stringWidth(t, f, sz)
    assert 0 <= x - width * right and x + width * (not right) <= 1240, (t, width)
    (doc.drawRightString if right else doc.drawString)(x, 876 - y, t)


def background():
    rect(0, 0, 1240, 876, "#fcfbf6")


def footer(i):
    rect(27, 826, 1186, 1, "#cfdfd8")
    line(
        27,
        851,
        "Modified BorFIT drone LiDAR  /  Kruse et al. (2026)  /  doi.org/10.1594/PANGAEA.980505  /  CC BY 4.0",
        "body",
        14,
        "#4b635f",
    )
    line(
        1213,
        851,
        f"PGMAPS      /      TREE SEPARATION       {i:02d}    OF    08",
        "bold",
        13,
        "#286556",
        True,
    )
    doc.linkURL("https://doi.org/10.1594/PANGAEA.980505", (27, 18, 720, 48))
    doc.showPage()


background()
line(
    42,
    45,
    "PGMAPS    /    BRITISH COLUMBIA    /    TREE SEPARATION",
    "bold",
    15,
    "#137360",
)
line(42, 110, "How closely can we reproduce manual tree IDs?", "title", 47)
line(
    42,
    154,
    "The new ranking model is the stronger automatic choice. The fine 3D search finds more close pairs,",
    "body",
    23,
)
line(
    42,
    185,
    "but it also creates enough extra candidates to warrant checking each proposed split.",
    "body",
    23,
)
line(
    42,
    239,
    "TRANSFER CHECK     /     12 OTHER PLOTS     /     449 MANUAL TREES     /     2,270 NEIGHBOUR PAIRS",
    "bold",
    15,
    "#137360",
)
with open("comparison.csv") as f:
    rows = {r["method"]: r for r in csv.DictReader(f) if r["group"] == "other12"}
left = (58, 472, 637, 789, 967, 1177)
rect(42, 259, 1155, 44, "#103a35")
for n, t in enumerate(
    [
        "Automatic method",
        "Candidates",
        "Matched",
        "IoU ≥90%",
        "Clean pairs",
        "Overall F1",
    ]
):
    line(left[n], 287, t, "bold", 17, "#ffffff", bool(n))
for j, k in enumerate(["column", "rfMean", "s14n6", "rank90", "raw", "sam"]):
    r = rows[k]
    y = 303 + 46 * j
    rect(
        42, y, 1155, 46, "#d6eee3" if j == 1 else "#edf2ec" if j % 2 == 0 else "#ffffff"
    )
    for n, v in enumerate(
        [
            r["name"],
            r["predicted"],
            r["matched"],
            r["at90"],
            r["both_clean"],
            f"{float(r['f1']):.1f}%",
        ]
    ):
        line(left[n], y + 30, v, "bold" if j == 1 else "body", 19, "#143f39", bool(n))
line(42, 617, "Read these measures together", "bold", 22)
for j, v in enumerate(
    [
        "A match needs a unique candidate with at least 50% shared points relative to the union of both point sets.",
        "A clean pair needs both trees to retain at least 90% of their own points and have at least 90% purity.",
        "F1 balances missed trees and unmatched candidates. The stricter IoU column counts near-exact individual boundaries.",
        "The original example guided the choice of smoothing and is excluded from this table. The other 12 plots come from",
        "the same pilot. Selected views show the range of behaviour. They do not establish regional volume accuracy.",
    ]
):
    line(42, 653 + j * 28, v, "body", 18)
footer(1)
for j, n in enumerate(
    [
        "Original-four",
        "Overhead",
        "Tree-46",
        "Best-four",
        "Close-pair",
        "Failure",
        "Another-plot",
    ]
):
    background()
    path = out / (n + ".png")
    with Image.open(path) as im:
        w, h = im.size
    assert w == 1240 and h < 822
    doc.drawImage(str(path), 0, 876 - h, width=w, height=h)
    footer(j + 2)
doc.save()
