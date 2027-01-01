"""Convert the two reviewed UNBC wayfinding sheets to editable schematic layers.

Usage: python3 scripts/indoor-maps/import-guide.py DIRECTORY.pdf OVERVIEW.pdf
Requires PyMuPDF. Coordinates are Illustrator page points, never map locations.
"""
import hashlib
import json
import math
from pathlib import Path
import sys
import unicodedata

import pymupdf

DIRECTORY = "0871e87dc432d7713a88447d677364bc4e8743f026d04216dc85bc532e891925"
OVERVIEW = "0fd1af302b804110574fa700615fe10c0d5c15cbf947656dd740c1c167e66ff7"
OUTPUT = Path(__file__).resolve().parents[2] / "src/pages/dev-indoor-maps/guide.json"


def read(file, digest):
    raw = Path(file).read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Unreviewed UNBC sheet. Check the page, layers and callouts before updating.")
    with pymupdf.open(stream=raw, filetype="pdf") as pdf:
        p = pdf[0]
        spans = []
        for block in p.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                for s in line["spans"]:
                    value = unicodedata.normalize("NFKC", s["text"]).strip()
                    if value:
                        x, y = s["origin"]
                        box = pymupdf.Rect(s["bbox"])
                        spans.append(dict(text=value, x=round(x, 1), y=round(y, 1),
                                          size=round(s["size"], 1), center=center(box),
                                          angle=round(math.degrees(math.atan2(*line["dir"][::-1])), 1)))
        return p.get_drawings(), spans


def center(r):
    return [round((r.x0 + r.x1) / 2, 1), round((r.y0 + r.y1) / 2, 1)]


def svg_path(d):
    def point(p):
        return f"{p.x:.2f} {p.y:.2f}"
    parts, prev = [], None
    for kind, *pts in d["items"]:
        if kind == "qu":
            q = pts[0]
            parts.append("M" + "L".join(map(point, [q.ul, q.ur, q.lr, q.ll])) + "Z")
            prev = None
            continue
        if kind not in ("l", "c"):
            raise ValueError(f"Unexpected drawing command {kind}")
        if prev != pts[0]:
            parts.append("M" + point(pts[0]))
        parts.append(("C" if kind == "c" else "L") + " ".join(map(point, pts[1:])))
        prev = pts[-1]
    return "".join(parts) + ("Z" if d["closePath"] else "")


def geometry(drawings, site):
    # These are reviewed layer indices, bound to the two source checksums.
    # Keep overlapping wings in painter order. Building 14 is an inset on one sheet.
    layers = []
    def add(role, indices, building=None):
        row = {"role": role, "d": "".join(svg_path(drawings[i]) for i in indices)}
        if building:
            row["id"] = "b" + str(building)
        layers.append(row)
    if site:
        add("road", range(4, 853))
        # Exclude outlined text. Recreate it as searchable captions below.
        for i in [*range(893, 919), *range(1008, 1028)]:
            add("arrow" if drawings[i]["fill"] else "direction", [i])
        blocks = {1030: 6, 1031: 8, 1032: 9, 1033: 5, 1034: 10, 1043: 4, 1044: 3, 1046: 14}
        for i in range(1028, 1047):
            add("block" if i in blocks else "link", [i], blocks.get(i, 7))
        for i in range(1047, 1058):
            add("block", [i])
        add("leader", range(1058, 1076, 3))
    else:
        add("inset", [0])
        blocks = {2: 14, 5: 9, 7: 9, 8: 5, 9: 6, 10: 5, 12: 8,
                  13: 9, 14: 5, 16: 10, 17: 9, 18: 9, 41: 4, 42: 3}
        for i in [*range(1, 19), *range(20, 34), 41, 42]:
            if i in blocks:
                add("block", [i], blocks[i])
            elif i < 20 or i == 31:
                add("link", [i], 7)
            else:
                add("room", [i])
    return layers


def destinations(spans):
    rows = []
    for col, x in enumerate([468.2, 634.8, 821.4]):
        labels = [s for s in spans if abs(s["x"] - x) < .2 and s["y"] < 240 and s["size"] <= 8.1]
        for i, s in enumerate(labels):
            end = labels[i + 1]["y"] if i + 1 < len(labels) else 245
            lines = [t["text"] for t in spans if abs(t["x"] - x - 23.5) < .2
                     and s["y"] - .1 <= t["y"] < end - .1]
            code = s["text"]
            icon, = [t for t in spans if t["size"] == 5.2 and t["text"] == code]
            rows.append(dict(id="p" + code, kind="place" if code.isdigit() else "theatre",
                             code=code, lines=lines, point=icon["center"],
                             row=[[439, 623, 814][col], round(s["y"] + (1.7 if col == 2 else 0), 1)]))
    if len(rows) != 42 or any(not r["lines"] for r in rows):
        raise ValueError("Incomplete destination list")
    return rows


def sheet(file, site):
    drawings, spans = read(file, OVERVIEW if site else DIRECTORY)
    if len(drawings) != (1076 if site else 129):
        raise ValueError("Unexpected layer order")
    names = [s["text"] for s in spans if s["size"] == 8 and abs(s["x"] - (144.2 if site else 113.5)) < .2]
    rows = []
    for i, code in enumerate(["3", "4", "5", "6", "7", "8", "9", "10", "14"]):
        label, = [s for s in spans if s["size"] == (18 if site else 23.5) and s["text"] == code]
        rows.append(dict(id="b" + code, kind="building", code=code, lines=[names[i]], point=label["center"],
                         row=[122 if site else 66, round((170 if site else 134) + 12 * i, 1)], dark=code == "7"))
    symbols, captions = [], []
    if site:
        for s in spans:
            if s["size"] == 6 or (s["size"] == 8 and s["x"] < 830 and s["y"] > 280) or s["text"] in ["Ring Road", "Residence", "Parking Lot"]:
                captions.append(dict(text=s["text"], point=[s["x"], s["y"]], angle=s["angle"],
                                     tone="road" if s["size"] == 8 else "ink", size=7 if s["size"] == 8 else 6))
        captions.extend([
            dict(point=[354, 65], angle=49, text="To Cranbrook Hill Greenway", tone="road", size=7),
            dict(point=[348, 70], angle=49, text="and Forests for the World", tone="road", size=7),
            dict(point=[105, 337], angle=-83, text="Tyner Boulevard", tone="road", size=7),
            dict(point=[113, 336], angle=-83, text="to Highway 16", tone="road", size=7),
            dict(point=[100, 482], angle=-86, text="University Way", tone="road", size=7),
            dict(point=[108, 482], angle=-86, text="to Prince George", tone="road", size=7),
        ])
    else:
        rows.extend(destinations(spans))
        for s in spans:
            if s["size"] in (6.2, 5.3):
                captions.append(dict(text=s["text"], point=[s["x"], s["y"]], size=s["size"],
                                     tone="gold" if s["text"] in ("Entrance", "Bus Loop", "Entrances") else "white"))
        for kind, ids in dict(lift=[39, *range(43, 61, 2)], entry=[37, 73, 112],
                              payment=[61, 62, 63, 74], food=[70, 113, 116, 119]).items():
            for i in ids:
                size = round(drawings[i]["rect"].width, 1)
                if not 6 <= size <= 24:
                    raise ValueError("Invalid symbol size")
                symbols.append(dict(kind=kind, point=center(drawings[i]["rect"]), size=size))
    return dict(width=1008, height=612, title=["Campus", "overview"] if site else ["Main building", "directory"],
                heading=[115, 114] if site else [58, 78], eyebrow="UNBC   /   PRINCE GEORGE",
                credit="Adapted from UNBC campus maps   ·   " + ("March 2026" if site else "April 2026"),
                numberSize=18 if site else 23.5, entries=rows, paths=geometry(drawings, site),
                captions=captions, symbols=symbols, legend=[] if site else [
                    dict(kind=k, text=t, point=[x, 534]) for k, t, x in [
                        ("lift", "Elevator", 227), ("entry", "Main entrance", 309),
                        ("payment", "Pay stations", 413), ("food", "Food services", 507)]])


if __name__ == "__main__":
    directory, overview = sys.argv[1:]
    data = dict(directory=sheet(directory, False), site=sheet(overview, True))
    OUTPUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
