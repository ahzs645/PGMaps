#!/usr/bin/env python3
"""Prepare the app-owned BC traffic history assets using only Python's stdlib.

Initial import: --source-dir /path/to/bc-traffic-districts-1920
Repeatable redraw: run without arguments against the committed corrected data.
The optional --fetch-posters retrieves the pinned PofBC reconstruction SVGs.
No coordinates are repaired or promoted to surveyed positions by this script.
"""

import argparse
import copy
import hashlib
import html
import json
import math
from pathlib import Path
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/data/story-documents/bc-rule-of-road"
MEDIA = OUT / "media"
POFBC_COMMIT = "04220a6d48957e96cee33f06f6227a8a09ae824f"
POSTER_SHA256 = {
    1920: "7775ede0a9ee00faf1e286e3626ba448d816069123419550bb6f64ede0fb92c9",
    1921: "7600ab677a0c0a0efc0a3f34d6b89a1a0050f12da277afdf8878369960934cff",
}
ACT_1920 = "https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/2090836532#page=2"
ACT_1921 = "https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/981092018#page=2"
LEFT, RIGHT, PAPER, INK = "#aa4a3a", "#236b76", "#f4efe4", "#182d32"
TIME_REFERENCE = "Local civil time stated in the statute; no UTC offset asserted."
SOURCE_FILES = {
    "districts.geojson": "traffic_districts_1920.geojson",
    "boundary-segments.geojson": "traffic_boundary_segments_1920.geojson",
    "places.geojson": "reference_places.geojson",
}
PLACES = {"Prince George", "Vancouver", "Victoria", "Kamloops", "Quesnel", "Williams Lake"}
SEGMENT_TITLES = [
    "Railway Belt eastern boundary",
    "East edges of Townships 2–5, Range 26 W6",
    "North edge of Township 5 to the Fraser",
    "Fraser River west bank",
    "North edges of Township 14, Ranges 27–29",
    "Southern Lillooet and Prince Rupert electoral boundaries",
]


def read_json(path):
    return json.loads(path.read_text())


def sha(data):
    return hashlib.sha256(data).hexdigest()


def geometry_hash(collection):
    return sha(json.dumps([f["geometry"] for f in collection["features"]],
                          sort_keys=True, separators=(",", ":")).encode())


def write_json(name, value, compact=False):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False,
                                     indent=None if compact else 2,
                                     separators=(",", ":") if compact else None) + "\n")


def import_data(source_dir):
    inputs = {}
    for target, source_name in SOURCE_FILES.items():
        path = source_dir / source_name
        raw = path.read_bytes()
        source = json.loads(raw)
        data = copy.deepcopy(source)
        if target == "places.geojson":
            data["features"] = [f for f in data["features"] if f["properties"]["name"] in PLACES]
            for feature in data["features"]:
                p = feature["properties"]
                p["id"] = p["name"].lower().replace(" ", "-")
                feature["id"] = p["id"]
                p["label"] = p["name"]
                p["district_id"] = p["expected_district"]
                p["district_key"] = str(p["district_id"])
                p["location_note"] = "Present-day illustrative city location; not a 1920 street or surveyed town boundary."
        else:
            for feature in data["features"]:
                p = feature["properties"]
                p["valid_to_exclusive"] = "1922-01-01T06:00:00"
                p["temporal_scope"] = "Split-rule display interval, not the formal life of the districts."
                p["time_reference"] = TIME_REFERENCE
                p["date_amendment_source"] = ACT_1921
                p["accuracy"] = "provisional"
                if target == "districts.geojson":
                    p["id"] = "district-" + str(p["district_id"])
                    p["district_key"] = str(p["district_id"])
                    if p["district_id"] == 1:
                        p["statutory_right_from"] = "1922-01-01T06:00:00"
                        p["legal_source"] += "; as amended by SBC 1921 (Second Session) c.18 s.3"
                else:
                    p["id"] = p["segment_id"]
                feature["id"] = p["id"]
            assert geometry_hash(source) == geometry_hash(data), "Import changed the supplied geometry"
        data["name"] = target.removesuffix(".geojson")
        write_json(target, data, compact=True)
        inputs[source_name] = {
            "sha256": sha(raw),
            "geometry_sha256": geometry_hash(source),
            "features": len(source["features"]),
        }
    return inputs


def project(point):
    """Spherical Web Mercator drawing units; no map area or scale claims."""
    longitude, latitude = point[:2]
    return math.radians(longitude), math.log(math.tan(math.pi / 4 + math.radians(latitude) / 2))


def projection(bounds, box):
    x0, y0 = project(bounds[:2])
    x1, y1 = project(bounds[2:])
    x, y, w, h = box
    scale = min(w / (x1 - x0), h / (y1 - y0))
    dx = x + (w - (x1 - x0) * scale) / 2
    dy = y + (h - (y1 - y0) * scale) / 2

    def transform(point):
        px, py = project(point)
        return dx + (px - x0) * scale, dy + (y1 - py) * scale

    return transform


def points_path(points, transform, close=False):
    coordinates = [transform(p) for p in points]
    return "M" + " L".join(f"{x:.2f},{y:.2f}" for x, y in coordinates) + (" Z" if close else "")


def polygon_path(geometry, transform):
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    return " ".join(points_path(ring, transform, True) for polygon in polygons for ring in polygon)


def text(x, y, content, size=24, fill=INK, extra=""):
    return f'<text x="{x:.2f}" y="{y:.2f}" fill="{fill}" font-size="{size}" {extra}>{html.escape(content)}</text>'


def svg(title, description, width, height, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" '
            f'role="img" aria-labelledby="title desc"><title id="title">{html.escape(title)}</title>'
            f'<desc id="desc">{html.escape(description)}</desc><g font-family="DejaVu Sans, Arial, sans-serif">' + body + '</g></svg>\n')


def anchor_feature(feature, number):
    line = feature["geometry"]["coordinates"]
    distances = [math.hypot((b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2)), b[1] - a[1])
                 for a, b in zip(line, line[1:])]
    half = sum(distances) / 2
    coordinates = line[0]
    for index, distance in enumerate(distances):
        if half <= distance:
            fraction = half / distance
            coordinates = [round(line[index][axis] + (line[index + 1][axis] - line[index][axis]) * fraction, 6)
                           for axis in (0, 1)]
            break
        half -= distance
    segment = feature["properties"]["segment_id"]
    return {"type": "Feature", "id": segment,
            "properties": {"id": segment, "label": str(number), "segment": segment,
                           "title": SEGMENT_TITLES[number - 1], "accuracy": "provisional",
                           "anchor_note": "Midpoint of the supplied approximate line, for story navigation only."},
            "geometry": {"type": "Point", "coordinates": coordinates}}


def cover(districts, places):
    transform = projection([-139.2, 48.0, -113.8, 60.6], [570, 40, 930, 850])
    body = f'<rect width="1600" height="1000" fill="{INK}"/>'
    body += '<defs><pattern id="grid" width="64" height="64" patternUnits="userSpaceOnUse"><path d="M64 0H0V64" fill="none" stroke="#8cb0b1" stroke-opacity=".09"/></pattern></defs>'
    body += '<rect width="1600" height="1000" fill="url(#grid)"/>'
    for feature in reversed(districts["features"]):
        fill = LEFT if feature["properties"]["district_id"] == 1 else RIGHT
        body += f'<path d="{polygon_path(feature["geometry"], transform)}" fill="{fill}" stroke="#b8d0cb" stroke-opacity=".48" stroke-width="1.5" fill-rule="evenodd"/>'
    body += text(100, 120, "BRITISH COLUMBIA", 23, PAPER, 'letter-spacing="7"')
    body += text(100, 200, "1920 — 1922", 56, PAPER, 'font-family="DejaVu Serif, Georgia, serif"')
    body += '<g stroke="#f4efe4" fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity=".9">'
    body += '<path d="M100 286H340 M125 261L100 286 125 311"/><path d="M100 350H340 M315 325L340 350 315 375"/></g>'
    labels = {"Prince George": (20, -12), "Vancouver": (22, 4), "Victoria": (18, 28)}
    for feature in places["features"]:
        name = feature["properties"]["name"]
        if name not in labels:
            continue
        x, y = transform(feature["geometry"]["coordinates"])
        dx, dy = labels[name]
        body += f'<circle cx="{x:.2f}" cy="{y:.2f}" r="7" fill="{PAPER}"/><circle cx="{x:.2f}" cy="{y:.2f}" r="15" fill="none" stroke="{PAPER}" opacity=".4"/>'
        body += text(x + dx, y + dy, name.upper(), 19, PAPER, 'letter-spacing="1"')
    body += text(1430, 942, "PROVISIONAL HISTORICAL RECONSTRUCTION", 13, "#c3d4cf", 'text-anchor="end" letter-spacing="2"')
    return svg("Two rules. One province.", "British Columbia's approximate traffic districts, coloured terracotta for District 1 and teal for District 2. Prince George is in District 2. The map is an explanatory reconstruction, not a surveyed historical boundary.", 1600, 1000, body)


def badge(x, y, number, fill=INK, radius=20):
    return (f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{radius}" fill="{fill}" stroke="{PAPER}" stroke-width="3"/>'
            + text(x, y + 7, str(number), 21, PAPER, 'text-anchor="middle" font-weight="700"'))


def boundary_map(districts, segments, anchors, places):
    body = f'<rect width="1500" height="1120" fill="{PAPER}"/>'
    body += text(50, 58, "A boundary written in six parts", 36, INK, 'font-family="DejaVu Serif, Georgia, serif"')
    body += text(50, 98, "Read the line from the international boundary to the Pacific.", 21)
    body += '<defs><clipPath id="coast"><rect x="50" y="155" width="870" height="600"/></clipPath><clipPath id="inset"><rect x="960" y="155" width="490" height="600"/></clipPath></defs>'
    views = [("coast", [-131.2, 48, -119.9, 53.25], [50, 155, 870, 600]),
             ("inset", [-122.15, 48.9, -121.12, 50.4], [960, 155, 490, 600])]
    transforms = {}
    for name, bounds, box in views:
        transform = projection(bounds, box)
        transforms[name] = transform
        body += f'<rect x="{box[0]}" y="{box[1]}" width="{box[2]}" height="{box[3]}" fill="#e2e8e3" stroke="#bdc6bd"/>'
        body += f'<g clip-path="url(#{name})">'
        for feature in districts["features"]:
            fill = LEFT if feature["properties"]["district_id"] == 1 else RIGHT
            body += f'<path d="{polygon_path(feature["geometry"], transform)}" fill="{fill}" fill-opacity=".18" stroke="{fill}" stroke-opacity=".45" stroke-width="1.2" fill-rule="evenodd"/>'
        for feature in segments["features"]:
            body += f'<path d="{points_path(feature["geometry"]["coordinates"], transform)}" fill="none" stroke="{INK}" stroke-width="3" stroke-dasharray="8 5"/>'
        for feature in places["features"]:
            place = feature["properties"]["name"]
            if name != "coast" or place not in {"Vancouver", "Victoria", "Kamloops", "Williams Lake"}:
                continue
            x, y = transform(feature["geometry"]["coordinates"])
            body += f'<circle cx="{x:.2f}" cy="{y:.2f}" r="4" fill="{INK}"/>'
            label_x = x - 9 if place == "Kamloops" else x + 9
            body += text(label_x, y - 7, place, 17, INK,
                         'text-anchor="end"' if place == "Kamloops" else "")
        body += '</g>'
    coast = transforms["coast"]
    body += text(75, 190, "COASTAL OVERVIEW", 17, INK, 'letter-spacing="2"')
    body += text(980, 190, "FRASER VALLEY DETAIL", 16, INK, 'letter-spacing="1"')
    x, y = coast([-126.8, 49.5])
    body += text(x, y, "DISTRICT 1", 23, LEFT, 'text-anchor="middle" font-weight="700"')
    body += text(x, y + 29, "Keep left during the split", 16, LEFT, 'text-anchor="middle"')
    x, y = coast([-124.0, 52.2])
    body += text(x, y, "DISTRICT 2", 23, RIGHT, 'text-anchor="middle" font-weight="700"')
    body += text(x, y + 29, "Keep right from July 15, 1920", 16, RIGHT, 'text-anchor="middle"')
    for index, anchor in enumerate(anchors["features"], 1):
        transform = transforms["coast" if index == 6 else "inset"]
        x, y = transform(anchor["geometry"]["coordinates"])
        # Offset the third badge so its very short segment remains distinguishable.
        if index == 3:
            body += f'<path d="M{x:.2f},{y:.2f}L{x - 43:.2f},{y - 19:.2f}" stroke="{INK}" fill="none"/>'
            x, y = x - 43, y - 19
        body += badge(x, y, index)
    x0, y0 = coast([-122.15, 50.4])
    x1, y1 = coast([-121.12, 48.9])
    body += f'<rect x="{x0:.2f}" y="{y0:.2f}" width="{x1-x0:.2f}" height="{y1-y0:.2f}" fill="none" stroke="{INK}" stroke-width="1.5"/>'
    body += text(x0 - 6, y0 - 12, "1–5 → detail", 16, INK, 'text-anchor="end"')
    body += text(50, 790, "Dashed line: approximate reconstruction. Its offshore continuation is a drawing assumption, not a marine boundary.", 17)
    legends = [
        ("Railway Belt", "Eastern edge to Township 2, Range 26"),
        ("Townships 2–5", "North along the eastern township edges"),
        ("Township 5", "West to the Fraser River"),
        ("Fraser River", "North along the legally specified west bank"),
        ("Township 14", "West across Ranges 27, 28 and 29"),
        ("Electoral districts", "Southern Lillooet and Prince Rupert boundaries"),
    ]
    for index, (title, note) in enumerate(legends):
        x = 70 + (index % 2) * 720
        y = 850 + (index // 2) * 76
        body += badge(x, y, index + 1, radius=18)
        body += text(x + 36, y - 3, title, 20, INK, 'font-weight="700"')
        body += text(x + 36, y + 24, note, 16)
    body += text(50, 1090, "Source: 1920 Act, s.3(1). Geometry: supplied v0.1 reconstruction; all six segments remain provisional.", 16, "#526467")
    return svg("Six parts of the 1920 traffic-district boundary", "The six numbered statutory segments are shown on an approximate geographic map. A coastal overview follows the southern electoral boundaries west to the Pacific, and an enlarged Fraser Valley panel separates the five closely spaced survey and river segments. District 1 lies west and south of the line. All positions are provisional.", 1500, 1120, body)


def road_diagram(side):
    colour = LEFT if side == "left" else RIGHT
    up = 350 if side == "left" else 550
    down = 550 if side == "left" else 350
    body = f'<rect width="900" height="560" fill="{PAPER}"/>'
    body += text(450, 65, "KEEP TO THE " + side.upper(), 33, colour, 'font-weight="700" text-anchor="middle"')
    body += f'<rect x="250" y="105" width="400" height="330" fill="{INK}"/>'
    body += '<path d="M450 120V420" stroke="#f4efe4" stroke-opacity=".6" stroke-width="3" stroke-dasharray="18 18"/>'
    body += f'<path d="M{up} 365V170 M{up-24} 198L{up} 170 {up+24} 198" fill="none" stroke="{PAPER}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'
    body += f'<path d="M{down} 170V365 M{down-24} 337L{down} 365 {down+24} 337" fill="none" stroke="{PAPER}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'
    body += text(450, 485, "Each traveller keeps to their own " + side + ".", 24, INK, 'text-anchor="middle"')
    body += text(450, 525, "Direction schematic · not a drawing of a historical road", 17, "#526467", 'text-anchor="middle"')
    return svg("Keep to the " + side, "Two opposite directions of travel, each on the traveller's " + side + ". Arrows are illustrative, not a reconstruction of road markings.", 900, 560, body)


def segment_map(districts, segments, number):
    """A legible selected-segment drawing for the numbered map tour."""
    highlight = "#a8681d"
    selected = segments["features"][number - 1]
    segment_id = selected["properties"]["segment_id"]
    title = ["The Railway Belt", "Four township edges", "West to the Fraser",
             "The Fraser's west bank", "Across Township 14", "Electoral boundaries to the Pacific"][number - 1]
    bounds = [
        [-121.8, 48.90, -121.05, 49.3], [-121.8, 49.0, -120.95, 49.6],
        [-121.7, 49.2, -121.1, 49.7], [-122.1, 49.25, -120.95, 50.4],
        [-122.3, 49.9, -121.15, 50.6], [-131.2, 48.5, -120.5, 53.0],
    ][number - 1]
    note_lines = [
        ["The line follows the Railway Belt's eastern boundary.", "Shown here as a direct link between nominal township corners."],
        ["The law follows the east edges of Townships 2, 3, 4 and 5.", "Positions here are calculated from an approximate six-mile grid."],
        ["From Township 5's north edge, the line runs west to the Fraser.", "The survey line and its river-bank intersection remain provisional."],
        ["The legal boundary follows the Fraser's western bank.", "This drawing uses a generalized modern centreline as a proxy."],
        ["The line runs west along Township 14 in Ranges 27, 28 and 29.", "The grid and the electoral-district junction need survey verification."],
        ["The southern boundaries of two provincial electoral districts finish the line.", "This is a map interpretation; the offshore extension is only a drawing closure."],
    ][number - 1]
    body = f'<rect width="1200" height="900" fill="{PAPER}"/>'
    body += text(48, 52, f"{number:02d} / 06 · THE DISTRICT BOUNDARY", 17, highlight, 'letter-spacing="2" font-weight="700"')
    body += text(48, 106, title, 34, INK, 'font-family="DejaVu Serif, Georgia, serif"')
    body += '<defs><clipPath id="main"><rect x="48" y="150" width="760" height="550"/></clipPath><clipPath id="context"><rect x="846" y="150" width="306" height="340"/></clipPath></defs>'
    for name, view_bounds, box in [("main", bounds, [48, 150, 760, 550]),
                                   ("context", [-139.2, 48.0, -113.8, 60.6], [846, 150, 306, 340])]:
        transform = projection(view_bounds, box)
        body += f'<rect x="{box[0]}" y="{box[1]}" width="{box[2]}" height="{box[3]}" fill="#e2e8e3" stroke="#bdc6bd"/>'
        body += f'<g clip-path="url(#{name})">'
        for feature in districts["features"]:
            fill = LEFT if feature["properties"]["district_id"] == 1 else RIGHT
            body += f'<path d="{polygon_path(feature["geometry"], transform)}" fill="{fill}" fill-opacity=".17" stroke="{fill}" stroke-opacity=".36" stroke-width="1" fill-rule="evenodd"/>'
        for feature in segments["features"]:
            if feature["properties"]["segment_id"] == segment_id:
                continue
            body += f'<path d="{points_path(feature["geometry"]["coordinates"], transform)}" fill="none" stroke="#728180" stroke-width="2" stroke-dasharray="7 5"/>'
        selected_path = points_path(selected["geometry"]["coordinates"], transform)
        body += f'<path d="{selected_path}" fill="none" stroke="{PAPER}" stroke-width="11" stroke-linejoin="round"/>'
        body += f'<path d="{selected_path}" fill="none" stroke="{highlight}" stroke-width="6" stroke-linejoin="round"/>'
        if name == "context":
            x0, y0 = transform([bounds[0], bounds[3]])
            x1, y1 = transform([bounds[2], bounds[1]])
            body += f'<rect x="{x0:.2f}" y="{y0:.2f}" width="{max(x1-x0,8):.2f}" height="{max(y1-y0,8):.2f}" fill="none" stroke="{highlight}" stroke-width="2"/>'
        body += '</g>'
    body += text(864, 181, "IN BRITISH COLUMBIA", 14, INK, 'letter-spacing="1"')
    body += text(846, 535, "THE SELECTED SEGMENT", 14, INK, 'letter-spacing="1"')
    body += '<path d="M846 568H914" stroke="#a8681d" stroke-width="6"/>'
    body += text(932, 575, segment_id, 22, highlight, 'font-weight="700"')
    body += '<path d="M846 615H914" stroke="#728180" stroke-width="2" stroke-dasharray="7 5"/>'
    body += text(932, 621, "Other segments", 17)
    body += text(846, 665, "All positions provisional", 16, "#526467")
    body += text(48, 755, note_lines[0], 22)
    body += text(48, 795, note_lines[1], 20, "#526467")
    body += text(48, 856, "1920 Act, s.3(1) · Supplied v0.1 geometry · Explanatory map, not a survey", 16, "#526467")
    return svg(f"Segment {number}: {title}", "The selected legal segment is highlighted on a detailed map with a province-wide locator. " + " ".join(note_lines), 1200, 900, body)


NOTES = """# BC rule-of-road story: data notes

## What this map can establish

This is an explanatory, land-only historical reconstruction. The two district
polygons retain the exact coordinates in the user-supplied v0.1 GIS package.
The map places Prince George in District 2, and Vancouver and Victoria in
District 1. Modern illustrative city points do not locate historical streets.

The boundaries are **provisional**, including all six numbered segments. Valid
polygon topology does not establish historical positional accuracy. Do not use
these lines for parcel-level conclusions or classify places close to the line.
The assumed offshore closure selects land; it defines no marine jurisdiction.

## Corrected changeover date

The 1920 Act originally gave District 1 a default date of December 31, 1921.
That provision was replaced by section 3 of the **Highway Act Amendment Act,
1921 (Second Session), chapter 18**, assented to on December 3, 1921. It set
District 1's change to **6 a.m. on January 1, 1922**. This is a statutory
amendment, not merely a distinction between a legal and a practical date.

- [1920 Act, section 3, printed page 212](https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/2090836532#page=2)
- [1921 amendment, section 3, printed page 70](https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/981092018#page=2)

`valid_from` and `valid_to_exclusive` describe the story's split-rule display
interval, not the formal creation or abolition of districts. The end is
`1922-01-01T06:00:00`, local civil time as stated by the Act; no UTC offset is
asserted. District 2's statutory right-hand rule begins July 15, 1920. The
statute states no hour for that date. The story describes the prescribed rules,
not proof that every traveller followed them.

## How each segment was approximated

| Segment | Legal feature | Geometry supplied in v0.1 |
| --- | --- | --- |
| 1 | Railway Belt eastern boundary | Direct link between nominal township corners |
| 2 | Eastern edges of Townships 2–5, Range 26 W6 | Approximate six-mile survey grid |
| 3 | North edge of Township 5 to Fraser west bank | Nominal township latitude |
| 4 | Fraser River west bank | Generalized modern river centreline proxy; not the historical west bank |
| 5 | Northern edges of Township 14, Ranges 27–29 | Nominal township latitude and range offsets |
| 6 | Southern Lillooet and Prince Rupert provincial electoral boundaries | Interpretation of the historical map; includes an assumed offshore extension |

The upstream reconstruction used generalized Basemap/GSHHS coastlines and a
modern river proxy. Original Railway Belt surveys, surveyed township corners,
the historical Fraser west bank and the correct period provincial electoral
boundaries remain to be reconstructed. Its point checks excluded a Prince
Rupert marker lying off the generalized coast; this story excludes that marker
and the boundary-sensitive Hope and Lytton markers instead of implying their
classification is settled by these polygons.

## Artwork and derived drawings

The 1920 and 1921 poster SVGs are the **PofBC vector reconstructions**, copied
without modification from commit `04220a6d48957e96cee33f06f6227a8a09ae824f`.
They are not original scans. Their smaller lettering uses documented substitute
typefaces. The current arms are PofBC's hatched line reconstruction of the
pre-1987 arms, a modern redraw made in 2026. PofBC identifies an AI-generated
picture as its main visual reference; it is not the original notices' engraving.
The SVG files retain their original descriptive metadata. Content-derived
filenames ensure that browsers request the refreshed artwork after an update.

- [Current PofBC notice and artwork notes](https://github.com/ahzs645/PofBC/blob/04220a6d48957e96cee33f06f6227a8a09ae824f/src/posters/rule-of-road/posters.js)
- [Hatched line arms source](https://github.com/ahzs645/PofBC/blob/1dfae957ee7e8534b9651c85d864b28d94ead59c/research/identity/arms-variants-2026-11-14/reference/reconstruction-hatched-line.svg)

The cover, boundary diagram and six selected-segment maps are new vector drawings from the supplied
coordinates. Their display projection is spherical Web Mercator, matching the
web map; no distance, area or surveyed accuracy is inferred from them. The
road-direction diagrams are explicitly illustrative.

## Regeneration

Run `python scripts/prepare-bc-rule-of-road-assets.py` from the PGMaps checkout
to regenerate the anchors, derived SVGs, notes and provenance from the committed
corrected GeoJSON. Add `--fetch-posters` only when restoring the two poster files;
the download is pinned to the commit above. Initial ingestion accepts
`--source-dir /path/to/bc-traffic-districts-1920`; source byte and coordinate
hashes are kept in `provenance.json`.
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path)
    parser.add_argument("--fetch-posters", action="store_true")
    args = parser.parse_args()
    MEDIA.mkdir(parents=True, exist_ok=True)
    prior = read_json(OUT / "provenance.json") if (OUT / "provenance.json").exists() else {}
    inputs = import_data(args.source_dir) if args.source_dir else prior.get("supplied_inputs", {})
    districts, segments, places = [read_json(OUT / name) for name in SOURCE_FILES]
    anchors = {"type": "FeatureCollection", "name": "boundary-anchors", "features": [
        anchor_feature(feature, index) for index, feature in enumerate(segments["features"], 1)]}
    write_json("boundary-anchors.geojson", anchors, compact=True)
    for name, value in {
        "cover.svg": cover(districts, places),
        "boundary-map.svg": boundary_map(districts, segments, anchors, places),
        "keep-left.svg": road_diagram("left"), "keep-right.svg": road_diagram("right"),
    }.items():
        (MEDIA / name).write_text(value)
    for number in range(1, 7):
        (MEDIA / f"boundary-S{number:02d}.svg").write_text(segment_map(districts, segments, number))
    posters = []
    for year in (1920, 1921):
        source_name = f"rule-of-road-{year}.svg"
        expected_sha256 = POSTER_SHA256[year]
        name = f"rule-of-road-{year}-{expected_sha256[:12]}.svg"
        url = f"https://raw.githubusercontent.com/ahzs645/PofBC/{POFBC_COMMIT}/src/posters/rule-of-road/{source_name}"
        path = MEDIA / name
        if args.fetch_posters:
            with urllib.request.urlopen(url, timeout=60) as response:
                path.write_bytes(response.read())
        if not path.exists():
            raise FileNotFoundError(f"Restore {path} using --fetch-posters")
        actual_sha256 = sha(path.read_bytes())
        if actual_sha256 != expected_sha256:
            raise ValueError(f"Pinned poster checksum mismatch: {path}")
        posters.append({"year": year, "file": "media/" + name, "source_url": url, "sha256": actual_sha256,
                        "status": "PofBC vector reconstruction, not an original scan", "modified": False})
    (OUT / "data-notes.md").write_text(NOTES)
    manifest = {
        "version": "0.3-current-pofbc-artwork", "geometry_version": "supplied-v0.1-unchanged",
        "pofbc_commit": POFBC_COMMIT,
        "poster_reconstruction_notes": "Current PofBC hatched line arms are a modern 2026 redraw with an AI-generated picture as the main visual reference, not the original notices' engraving. Lettering uses documented substitutes.",
        "status": "Provisional historical reconstruction", "supplied_inputs": inputs,
        "date_correction": {"superseded_default": "1921-12-31", "replacement_local_civil": "1922-01-01T06:00:00",
                            "authority": "SBC 1921 (Second Session), c.18, s.3", "source_url": ACT_1921,
                            "scope": "District 1 changeover and split-rule display interval", "time_reference": TIME_REFERENCE},
        "geometry": {"crs": "EPSG:4326", "coordinates_modified": False,
                     "districts_sha256": geometry_hash(districts), "segments_sha256": geometry_hash(segments),
                     "scope": "Generalized land-only display; no marine jurisdiction", "all_segments_provisional": True,
                     "sources": [ACT_1920, "User-supplied bc-traffic-districts-1920 v0.1; see data-notes.md"]},
        "posters": posters,
        "derived_drawings": {"projection": "Spherical Web Mercator for explanatory display",
                             "files": ["media/cover.svg", "media/boundary-map.svg", "media/keep-left.svg", "media/keep-right.svg"]
                                      + [f"media/boundary-S{number:02d}.svg" for number in range(1, 7)],
                             "renderer": "scripts/prepare-bc-rule-of-road-assets.py", "road_diagrams": "Illustrative; no historical road markings asserted"},
        "files": {str(path.relative_to(OUT)): {"bytes": path.stat().st_size, "sha256": sha(path.read_bytes())}
                  for path in [OUT / name for name in [*SOURCE_FILES, "boundary-anchors.geojson", "data-notes.md"]] + sorted(MEDIA.glob("*.svg"))},
    }
    write_json("provenance.json", manifest)
    print(f"Prepared 4 GeoJSON layers and {len(list(MEDIA.glob('*.svg')))} SVGs in {OUT}")
    print("All supplied polygon and line coordinates preserved; District 1 date corrected to January 1, 1922 at 6 a.m.")


if __name__ == "__main__":
    main()
