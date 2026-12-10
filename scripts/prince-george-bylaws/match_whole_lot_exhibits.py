#!/usr/bin/env python3
"""Identify same-day, single-target GeoPDFs whose legend and subject layer both show the full site."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re

from osgeo import gdal
from pyproj import Transformer
import shapely

from audit_zoning_exhibits import native_geometry

ZONE = r"[A-Z]{1,3}\d{0,2}[a-z]?"
TARGET = re.compile(rf"\bto\s*[\"“']?\s*({ZONE})\s*:",re.I)
CHANGE = re.compile(r"\b(?:rezone|rezoned)\s+from\b",re.I)
PARTIAL = re.compile(r"\b(?:remain|portion|partial|the remainder|part of the subject)\b",re.I)
SUBJECT = re.compile(r"_(?:subject_?parcels?|subject_?property)$",re.I)
WGS_TO_UTM = Transformer.from_crs(4326, 26910, always_xy=True)


def candidates(register, archive, inspected, cache, manual):
    gdal.UseExceptions()
    output = []
    veto = {s["number"] for s in manual}
    for row in register:
        n = row["number"]
        if n in veto or not CHANGE.search(row["purpose"]) or PARTIAL.search(row["purpose"]):
            continue
        ordinance_targets = TARGET.findall(row["purpose"])
        if len(ordinance_targets) != 1:
            continue
        target = ordinance_targets[0]
        matched = False
        copied_same_day = sorted(
            (doc for doc in archive["sources"].get(n, [])
             if doc["kind"] == "bylaw" and doc["meetingDate"] == row["adopted"]),
            key=lambda doc: int(doc["id"]), reverse=True,
        )
        for source in copied_same_day:
            doc = source["id"]
            clauses = inspected.get(doc, {}).get("pages", [])
            for item in clauses:
                text = item["mapText"]
                identity = re.search(rf"Appendix\s*[“\"']?A[”\"']?\s+to\s+Bylaw\s+No\.?\s*{n}\b", text, re.I)
                legend_targets = TARGET.findall(text)
                if (not identity or len(legend_targets) != 1 or legend_targets[0].upper() != target.upper()
                    or not item["crs"] or not CHANGE.search(text) or PARTIAL.search(text)):
                    continue
                layers = [part for part in item["layers"] if SUBJECT.search(part["name"])]
                if len(layers) != 1:
                    continue
                layer = layers[0]
                if not set(layer["counts"]).issubset({"POLYGON","MULTIPOLYGON","LINESTRING","MULTILINESTRING"}):
                    continue
                polygon_layer = any(key.endswith("POLYGON") for key in layer["counts"])
                path = cache / "pdf" / f"{doc}.pdf"
                definition = {
                    "number": n, "document": doc, "sha256": sha256(path.read_bytes()).hexdigest(),
                    "page": item["page"], "expected": target, "method": "native", "layers": [layer["name"]],
                }
                if not polygon_layer:
                    definition["ring"] = True
                try:
                    scope = shapely.transform(native_geometry(definition, path), WGS_TO_UTM.transform, interleaved=False)
                    sheet = gdal.OpenEx(f"PDF:{item['page']}:{path}", gdal.OF_VECTOR|gdal.OF_READONLY)
                    frame = shapely.from_wkt(sheet.GetMetadataItem("NEATLINE"))
                    if scope.area < 20 or scope.area > 20_000_000 or not frame.buffer(-0.5).covers(scope):
                        continue
                except (RuntimeError,ValueError,TypeError):
                    continue
                output.append(definition)
                matched = True
                break
            if matched:
                break
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("register", "archive", "inspected", "cache", "manual", "output"):
        parser.add_argument(name, type=Path)
    a = parser.parse_args()
    def read(path): return json.loads(path.read_text())
    manual = read(a.manual)
    proposals = candidates(read(a.register), read(a.archive), read(a.inspected), a.cache, manual)
    a.output.write_text(json.dumps([*manual,*proposals], ensure_ascii=False, indent=2) + "\n")
    print(f"Matched {len(proposals)} same-day whole-site GeoPDFs: {', '.join(item['number'] for item in proposals)}")
