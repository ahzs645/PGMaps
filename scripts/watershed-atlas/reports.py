"""Recompute printed quantities from other columns, equations and example inputs."""

import argparse
import json
import math
import re
import statistics
import subprocess
from collections import Counter
from pathlib import Path

import shapely as sh
from pypdf import PdfReader
from pyproj import Geod, Transformer

from catalogue import digest, frames, write_rows


def sarita_level(probability):
    """HU appendix 2, figures 1 and 2. Rising branch of the rating curve."""
    if not 0.01 <= probability <= 1:
        raise ValueError("Outside the published frequency table")
    q = 190.11 - 121.2 * math.log(probability)
    return q, (67.489 + math.sqrt(67.489**2 - 4 * 31.693 * (33.301 - q))) / (2 * 31.693)


def riverbottom(page, output, check):
    """C06 Tables 9–10. Show both orientations of the ratio on PDF p. 38."""
    factors = {int(t): int(q) for t, q in re.findall(r"^\s*(\d+)\s+(\d+)\s*$", page, re.MULTILINE)}
    # The table scales the increase from Lake Cowichan to Duncan down to a smaller area.
    # The displayed equation defines A1 as known and A2 as unknown, giving the reciprocal.
    scale = ((735 - 594) / (826 - 594)) ** 0.75
    audit = []
    for line in page.splitlines():
        if not re.fullmatch(r"(?:\d+\s+){5}\d+", line.strip()):
            continue
        years, lake, duncan, _, _, total = map(int, line.split())
        estimated = lake + (duncan - lake) * scale
        literal = lake + (duncan - lake) / scale
        audit.append(
            {
                "years": years,
                "lake_m3s": lake,
                "duncan_m3s": duncan,
                "table_9_m3s": total,
                "as_printed_m3s": round(literal, 3),
                "smaller_over_larger_m3s": round(estimated, 3),
                "table_10_m3s": factors[years],
                "computed_with_climate_m3s": round(1.2 * estimated, 3),
            }
        )
        # The two gauge weights sum to one. Allow half a unit in both input and printed output.
        check("C06", 39, "MIF smaller/greater area m3/s", years, total, estimated, 1)
        # Isolate the climate factor using the printed Table 9 result, with both rounding steps.
        check("C06", 39, "Table 9 plus 20% m3/s", years, factors[years], total * 1.2, 1.1)
    if [row["years"] for row in audit] != [2, 5, 10, 20, 50, 100, 200, 500]:
        raise ValueError("Missing Cowichan design flows")
    write_rows(output / "cowichan.csv", audit)


def check_sheet_index(reader, output):
    # Manually read outline edges (left, top, right, bottom) at 700 px page width,
    # pdftoppm -scale-to 700 -f 56 -l 56. This checks registration at print scale.
    observed = [
        (160, 25, 259, 93),
        (181, 86, 280, 155),
        (273, 87, 372, 156),
        (365, 95, 464, 164),
        (406, 158, 505, 227),
        (457, 220, 556, 289),
    ]
    project = Transformer.from_crs(4617, 2955, always_xy=True).transform

    def bounds(page):
        _, name, polygon = next(frames(reader.pages[page - 1]))
        if name != ("RockCreekMidway_Index" if page == 56 else "RockCreekMidway_MapLayout"):
            raise ValueError("Unexpected Kettle viewport")
        return sh.transform(polygon, project, interleaved=False).bounds

    left, bottom, right, top = bounds(56)
    page = reader.pages[55]
    x0, y0, x1, y1 = map(float, page["/VP"][0]["/BBox"])
    scale = 700 / float(page.mediabox.width)

    def x(e):
        return (x0 + (x1 - x0) * (e - left) / (right - left)) * scale

    def y(n):
        return (float(page.mediabox.height) - y0 - (y1 - y0) * (n - bottom) / (top - bottom)) * scale

    checks = []
    for i, printed in enumerate(observed, 1):
        l, b, r, t = bounds(56 + i)
        projected = (x(l), y(t), x(r), y(b))
        delta = max(abs(a - b) for a, b in zip(printed, projected))
        if delta > 3:
            raise ValueError(f"Check Kettle sheet {i} against the index")
        checks.append(
            {
                "sheet": i,
                "page": 56 + i,
                "printed_px": printed,
                "projected_px": tuple(round(v, 2) for v in projected),
                "max_error_px": round(delta, 2),
            }
        )
    write_rows(output / "kettle-index.csv", checks)


def inventory(folder, output):
    refs = json.loads((folder / "BC-Watershed-References.json").read_text(encoding="utf-8-sig"))
    checks = []

    def check(key, page, metric, case, expected, actual, tolerance, review=False):
        ok = abs(expected - actual) <= tolerance + 1e-10
        checks.append(
            {
                "source": key,
                "page": page,
                "metric": metric,
                "case": case,
                "printed": expected,
                "calculated": round(actual, 8),
                "delta": round(actual - expected, 8),
                "tolerance": tolerance,
                "status": "match" if ok else "review" if review else "failed",
            }
        )

    def pdf(key):
        path = folder / (key + ".pdf")
        ref = next(r for r in refs["references"] if r["id"] == key)
        if digest(path) != ref["sha256"]:
            raise ValueError(f"Wrong report version for {key}")
        return path

    def pages(key, start, end):
        raw = subprocess.check_output(
            ["pdftotext", "-layout", "-f", str(start), "-l", str(end), str(pdf(key)), "-"]
        ).decode()
        return {i: p for i, p in enumerate(raw.split("\f"), start) if i <= end}

    # Frequency is printed with better precision than its reciprocal return period.
    hu = pages("HU", 44, 45)
    levels = [float(v) for v in re.findall(r"\d+-Jun\s+([\d.]+)", hu[45])]
    if len(levels) != 7:
        raise ValueError("Expected seven flight days")
    base = statistics.mean(levels)
    check("HU", 45, "flight stage m", "June 17–23", 1.319, base, 0.0005)
    for line in hu[44].splitlines():
        if re.fullmatch(r"(?:[\d.]+\s+){5}[\d.]+", line.strip()):
            _, p, discharge, stage, _, rise = map(float, line.split())
            q, h = sarita_level(p)
            check("HU", 44, "discharge m3/s", p, discharge, q, 0.03)
            check("HU", 44, "stage m", p, stage, h, 0.01)
            check("HU", 44, "rise m", p, rise, h - base, 0.01)

    # Evaluate percentage arithmetic on rounded hectares, not SiteTools growth.
    eca = pages("E03", 193, 193)[193]
    for line in eca.splitlines():
        if line.count("%") != 7:
            continue
        cells = line.replace(",", "").replace("%", "").split()
        location = " ".join(cells[:-15])
        area, *values = map(float, cells[-15:])
        for year, ha, pct in zip([2021, 2026, 2031, 2041, 2051, 2061, 2071], values[:7], values[7:]):
            # Both numerator and denominator printed to 0.1 ha, result to 0.1 point.
            tolerance = 0.05 + 100 * ((ha + 0.05) / (area - 0.05) - ha / area)
            check("E03", 193, "ECA %", f"{location} / {year}", pct, 100 * ha / area, round(tolerance, 6))
    check("E03", 191, "maximum recovery ha", "20% deciduous", 19, 20 * (1 - 0.25 * 0.20), 0)

    for line in pages("I13", 31, 31)[31].splitlines():
        parts = line.split()
        if len(parts) >= 7 and all(re.fullmatch(r"\d+\.\d+", v) for v in parts[-6:]):
            moderate, high, base_index = map(float, parts[-3:])
            check("I13", 31, "base EBSI", " ".join(parts[:-6]), base_index, high + moderate / 2, 0.125)

    rn = pages("RN", 42, 42)[42].replace(",", "")
    ranks = re.findall(r"^\s*([1-5])\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s*$", rn, re.MULTILINE)
    spans = [n for _, _, lo, hi, _ in ranks for n in range(int(lo), int(hi) + 1)]
    if len(ranks) != 5 or spans != list(range(28, 187)):
        raise ValueError("RN Table 15 rank gaps or overlaps")
    n = sum(int(row[1]) for row in ranks)
    check("RN", 42, "polygon count", "all ranks", 5409, n, 0)
    check(
        "RN",
        42,
        "weighted mean score",
        "all ranks",
        122.71,
        sum(int(count) * float(avg) for _, count, _, _, avg in ranks) / n,
        0.055,
    )
    for rank, share in [(1, 18), (2, 10), (5, 31)]:
        check("RN", 42, "polygon share %", rank, share, int(ranks[rank - 1][1]) * 100 / n, 0.5)

    riverbottom(pages("C06", 39, 39)[39], output, check)
    check_sheet_index(PdfReader(pdf("I01")), output)
    kettle = " ".join(pages("I01", 42, 42)[42].split())
    lines = re.search(
        r"elevation of ([\d.]+) m, with .*?elevation of ([\d.]+) m\. The distance between these lines is (\d+) m, .*?building is (\d+) m upstream",
        kettle,
    )
    high, low, spacing, position = map(float, lines.groups())
    answer = float(re.search(r"Approach 2: .*?= ([\d.]+) m", kettle)[1])
    check(
        "I01",
        42,
        "interpolated flood construction level m",
        "Figure 5.2",
        answer,
        low + (high - low) * position / spacing,
        0.05,
    )

    # Width on the follow-up reach need not be the original PSCIS width at the pipe.
    # Report mismatches rather than adjusting the dimensions or deriving barrier status.
    stations, pipes, reaches = {}, {}, {}
    for page_number, page in pages("N13", 20, 139).items():
        lines = page.splitlines()
        for index, line in enumerate(lines):
            fields = line.split()
            if not fields or not re.fullmatch(r"\d{5,6}|CV1", fields[0]):
                continue
            site = fields[0]
            if page_number <= 24 and fields[1:2] == ["Trib"]:
                east = re.search(r"\b(5\d{5})\b", line[len(line) - len(line.lstrip()) + len(site) :])
                north = re.search(r"\b(6\d{6})\b", lines[index + 1])
                rank = re.search(r"\b(High|Low|Medium)\s+(High|Moderate|Low)\b", line)
                stations[site] = {
                    "site": site,
                    "page": page_number,
                    "easting": int(east[1]),
                    "northing": int(north[1]),
                    "habitat": rank[1],
                    "priority": rank[2],
                }
            if len(fields) == 10 and fields[-1] == "Barrier":
                pipes[site] = (page_number, float(fields[1]), float(fields[-2]), fields[-1])
            if fields[1:2] == ["Downstream"]:
                reaches[site] = (page_number, float(fields[3]))
    to_wgs = Transformer.from_crs(26910, 4326, always_xy=True)
    for site, record in stations.items():
        p, diameter, ratio, barrier = pipes[site]
        record.update(pipe_page=p, diameter_m=diameter, passage=barrier, reported_ratio=ratio)
        reach_page, width = reaches.get(site, ("", None))
        record.update(reach_page=reach_page, downstream_width_m=width)
        record["lon"], record["lat"] = to_wgs.transform(record["easting"], record["northing"])
        if width is not None:
            check("N13", p, "reach width / diameter", site, ratio, width / diameter, 0.05, review=True)
    if len(stations) != 17 or set(stations) - set(reaches) != {"57681"}:
        raise ValueError("Unexpected Parsnip site coverage")
    write_rows(output / "parsnip.csv", list(stations.values()))

    # Exclude the lower-right legend on these two drawings (PDF points, origin at bottom left).
    procter = PdfReader(pdf("I04"))

    def markers(page):
        placements = Counter()

        def collect(text, cm, tm, font, size):
            if (
                font
                and "Marker" in font.get("/BaseFont", "")
                and text.strip()
                and not (tm[4] >= 975 and tm[5] <= 350)
            ):
                placements[text.strip(), tuple(cm), tuple(tm), size] += 1

        page.extract_text(visitor_text=collect)
        return placements

    first, second = [markers(procter.pages[i]) for i in (122, 123)]
    if first.total() != 224 or first != second:
        raise ValueError("Procter marker placements changed")
    geod = Geod(ellps="GRS80")
    frame_errors = {}
    for key, reader, pair in [("I04", procter, (123, 124)), ("I14", PdfReader(pdf("I14")), (2, 3))]:
        # In both of these verified layouts the first viewport is the main map.
        a, b = [next(frames(reader.pages[i - 1]))[2] for i in pair]
        distances = [
            geod.inv(*p, *q)[2] for p, q in zip(a.normalize().exterior.coords, b.normalize().exterior.coords)
        ]
        frame_errors[key] = round(max(distances), 3)

    write_rows(output / "calculations.csv", checks)
    summary = {
        "placement_symbols": first.total(),
        "max_corner_shift_m": frame_errors,
        "by_source": {
            k: dict(Counter(c["status"] for c in checks if c["source"] == k))
            for k in sorted({c["source"] for c in checks})
        },
    }
    (output / "results.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(summary)
    if Counter(c["source"] for c in checks) != {
        "HU": 58,
        "E03": 57,
        "I13": 20,
        "RN": 5,
        "N13": 16,
        "C06": 16,
        "I01": 1,
    }:
        raise ValueError("Missing report rows")
    if any(row["status"] == "failed" for row in checks) or frame_errors["I04"] or frame_errors["I14"] > 50:
        raise ValueError("Reference comparison outside tolerance")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    inventory(args.folder, args.output)
