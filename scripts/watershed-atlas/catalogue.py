"""Audit the December BC atlas against original, unsplit PDF files."""

import argparse
import csv
import hashlib
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from pypdf import PdfReader
from shapely import Polygon, box
from shapely.geometry import mapping
from shapely.geometry.polygon import orient

# These refer to the extent of work in a complete run, never a report-wide classification.
EXAMPLES = {
    "GRA_17": "1 m DEM catchment and approximate outline comparison",
    "GQ_0": "Recomputed crossing selection, checked against web features",
    "FRESH_0": "Reclassified supplied habitat flags, checked lengths and counts",
    "RN_43": "Recovered printed fills and channel, separate rank totals check",
    "HU_9": "Synthetic crossing test only",
    "HU_31": "Synthetic thresholds test only",
    "I04_123": "Paired frame and marker comparison",
    "I04_124": "Paired frame and marker comparison",
    "I14_2": "Paired frame comparison only",
    "I14_3": "Paired frame comparison only",
    "E03_81": "Related ECA arithmetic only",
    "E03_102": "Related ECA arithmetic only",
    "I01_42": "Flood construction level interpolation",
    "I01_56": "Reconstructed sheet index",
    **{f"I01_{i}": "Main sheet extent checked against printed index" for i in range(57, 63)},
}


def write_rows(path, rows):
    with path.open("w", newline="", encoding="utf-8-sig") as out:
        writer = csv.DictWriter(out, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def digest(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def fetch(url, path):
    """Opt-in, public HTTPS only. Do not replace a local copy on HTTP errors."""
    temp = path.with_suffix(path.suffix + ".part")
    try:
        subprocess.run(
            ["curl", "--proto", "=https", "--max-time", "180", "-fsSL", "--output", str(temp), "--", url],
            check=True,
        )
        if path.suffix == ".pdf":
            with temp.open("rb") as f:
                if b"%PDF-" not in f.read(1024):
                    raise ValueError(f"Expected a PDF from {url}")
        temp.rename(path)
    finally:
        temp.unlink(missing_ok=True)


def frames(page):
    # ISO 32000 GEO measures store latitude first, even when the map uses UTM.
    # Only accept four geographic corners. Preserve all frames, including insets.
    views = page.get("/VP")
    if not views:
        return
    for idx, item in enumerate(views.get_object(), 1):
        view = item.get_object()
        if "/Measure" not in view:
            continue
        measure = view["/Measure"]
        if measure.get("/Subtype") != "/GEO":
            continue
        geo = list(map(float, measure.get("/GPTS", [])))
        local = list(map(float, measure.get("/LPTS", [])))
        if len(geo) != 8 or len(local) != 8:
            continue
        corners = {(round(x, 4), round(y, 4)) for x, y in zip(local[::2], local[1::2])}
        if corners != {(0, 0), (0, 1), (1, 0), (1, 1)}:
            continue
        coords = list(zip(geo[1::2], geo[::2]))
        if not all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in coords):
            continue
        polygon = Polygon(coords)
        if polygon.is_valid and polygon.area > 0:
            yield idx, str(view.get("/Name", "")), orient(polygon)


def archive_page(ref, number):
    for part in ref["drive"]:
        start, end = map(int, re.split("[-–]", part.get("pdf_pages", f"1-{ref['pages']}")))
        if start <= number <= end:
            return part["url"], number - start + 1
    raise ValueError(f"{ref['id']} page {number} outside the archive")


def audit(folder, output, download=False):
    references = json.loads((folder / "BC-Watershed-References.json").read_text(encoding="utf-8-sig"))
    refs = {r["id"]: r for r in references["references"]}
    with (folder / "BC-Map-Index.csv").open(encoding="utf-8-sig", newline="") as src:
        rows = list(csv.DictReader(src))
    groups = defaultdict(list)
    for row in rows:
        groups[row["Source ID"]].append(row)
    counts = Counter(row["Map type"] for row in rows)
    if (len(refs), len(rows), len(counts), len(groups)) != (94, 1240, 15, 78) or groups.keys() - refs.keys():
        raise ValueError("Expected the December atlas and matching reference manifest")
    if EXAMPLES.keys() - {r["Map ID"] for r in rows}:
        raise ValueError("Missing reference example")
    for keys in (["Map ID"], ["Source ID", "Source PDF page"], ["Atlas volume", "Atlas PDF page"]):
        if len({tuple(r[k] for k in keys) for r in rows}) != len(rows):
            raise ValueError(f"Duplicate {keys}")
    features, sources, rejected = [], [], []
    for key, ref in refs.items():
        if not re.fullmatch(r"[A-Z0-9]+", key):
            raise ValueError(key)
        path = folder / f"{key}.pdf"
        archived = bool(ref.get("pages"))
        web = bool(ref.get("web"))
        if not web and download and not path.exists():
            try:
                fetch(ref["url"], path)
            except (subprocess.CalledProcessError, ValueError):
                if archived:
                    raise
        sha, pages, reader = "", 0, None
        if not web and path.exists():
            sha = digest(path)
            if archived and sha != ref["sha256"]:
                raise ValueError(f"{key} differs from the archived PDF")
            reader = PdfReader(path)
            pages = len(reader.pages)
            if archived and pages != ref["pages"]:
                raise ValueError(f"{key} page count changed")
            status = "Hash matched" if archived else "Additional PDF"
        elif archived:
            raise FileNotFoundError(path)
        else:
            status = "Web article" if web else "Unavailable PDF"
        sources.append(
            {
                "id": key,
                "title": ref["title"],
                "status": status,
                "pages": pages or "",
                "entries": len(groups[key]),
                "source": ref["url"],
                "method": ref["method_url"],
                "sha256": sha,
            }
        )
        for row in groups[key]:
            number = int(row["Source PDF page"] or 0)
            row["Scope in full benchmark"] = EXAMPLES.get(row["Map ID"], "Catalogue and viewport audit")
            if web:
                if number:
                    raise ValueError(row["Map ID"])
                row["GEO frames"] = ""
                continue
            if not archived or not 1 <= number <= pages:
                raise ValueError(row["Map ID"])
            if "/Contents" not in reader.pages[number - 1]:
                raise ValueError(f"Empty source page for {row['Map ID']}")
            url, relative = archive_page(ref, number)
            if (url, relative) != (row["Archived source"], int(row["Page in archived copy"])):
                raise ValueError(f"Archive offset mismatch for {row['Map ID']}")
            frames_found, seen = [], set()
            for i, name, poly in frames(reader.pages[number - 1]):
                # Some PDFs repeat a frame per layer or tag a non-map profile near 0°N.
                if not poly.intersects(box(-140, 48, -114, 61)):
                    rejected.append({"map_id": row["Map ID"], "frame": i, "bounds": poly.bounds})
                elif poly.normalize().wkb not in seen:
                    frames_found.append((i, name, poly))
                    seen.add(poly.normalize().wkb)
            row["GEO frames"] = len(frames_found)
            for i, name, poly in frames_found:
                props = {
                    "map_id": row["Map ID"],
                    "frame": i,
                    "name": name,
                    "subject": row["Map subject"],
                    "category": row["Map type"],
                    "page": number,
                    "url": row["Source URL"],
                }
                features.append({"type": "Feature", "properties": props, "geometry": mapping(poly)})
    output.mkdir(exist_ok=True, parents=True)
    write_rows(output / "sources.csv", sources)
    write_rows(output / "maps.csv", rows)
    if rejected:
        write_rows(output / "outside-bc.csv", rejected)
    geo = {"type": "FeatureCollection", "features": features}
    (output / "sheet-frames.geojson").write_text(json.dumps(geo, ensure_ascii=False), encoding="utf-8")
    summary = {
        "sources": dict(Counter(x["status"] for x in sources)),
        "archived_pages": sum(x["pages"] for x in sources if x["status"] == "Hash matched"),
        "pdf_entries": sum(bool(r["Source PDF page"]) for r in rows),
        "frames": len(features),
        "georeferenced_entries": sum(bool(r["GEO frames"]) for r in rows),
        "categories": {
            t: {"entries": n, "with_frames": sum(bool(r["GEO frames"]) for r in rows if r["Map type"] == t)}
            for t, n in counts.items()
        },
    }
    (output / "inventory.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--download", action="store_true", help="Try missing public PDFs (~1.7 GB)")
    args = parser.parse_args()
    audit(args.folder, args.output, args.download)
