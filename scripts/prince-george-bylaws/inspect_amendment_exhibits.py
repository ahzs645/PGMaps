#!/usr/bin/env python3
"""Inventory available native map layers and historical-use references for manual review."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import subprocess

from osgeo import gdal


def search_document(path, scopes):
    raw = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, check=True).stdout.decode()
    evidence = {"pages": [], "historicalUse": []}
    for page, text in enumerate(raw.split("\f"), 1):
        normalized = " ".join(text.split())
        for match in re.finditer(r"(?:legal(?:ly)?|lawful(?:ly)?)\s+non[\s-]*conform\w*|grandfather\w*", normalized, re.I):
            start = max(0, match.start() - 125)
            end = min(len(normalized), match.end() + 200)
            evidence["historicalUse"].append({"page": page, "excerpt": normalized[start:end]})
        if ("appendix" not in normalized.lower() and "coordinate system" not in normalized.lower()) or not scopes:
            continue
        if "coordinate system" not in normalized.lower() and not re.search(r"(?:subject parcel|rezone from)", normalized,re.I):
            continue
        map_text = normalized[-4500:]
        gdal.PushErrorHandler("CPLQuietErrorHandler")
        try:
            dataset = gdal.OpenEx(f"PDF:{page}:{path}", gdal.OF_VECTOR | gdal.OF_READONLY)
            if not dataset or not dataset.GetSpatialRef():
                evidence["pages"].append({"page": page, "crs": None, "layers": [], "mapText": map_text})
                continue
            sr = dataset.GetSpatialRef()
            layers = []
            for index in range(dataset.GetLayerCount()):
                layer = dataset.GetLayerByIndex(index)
                if re.search(r"source|city_shade|basemap|information_window|_frame\b|_labels_|other_", layer.GetName(), re.I):
                    continue
                counts = Counter()
                areas = []
                for row in layer:
                    geom = row.GetGeometryRef()
                    if geom is None:
                        continue
                    counts[geom.GetGeometryName()] += 1
                    if geom.GetDimension() == 2:
                        areas.append(round(geom.GetArea(), 1))
                if counts:
                    layers.append({"name": layer.GetName(), "counts": dict(counts), "areas": sorted(areas, reverse=True)[:8]})
            evidence["pages"].append({"page": page, "crs": sr.GetName(), "layers": layers, "mapText": map_text})
        finally:
            gdal.PopErrorHandler()
    return evidence


def run(manifest_path, cache, output):
    manifest = json.loads(manifest_path.read_text())
    documents = defaultdict(list)
    for number, matches in manifest["sources"].items():
        for row in matches:
            documents[row["id"]].append((number, row["kind"]))
    result = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        in_flight = {}
        for document, targets in sorted(documents.items()):
            path = cache / "pdf" / f"{document}.pdf"
            if path.is_file():
                in_flight[document] = pool.submit(search_document, path, any(kind == "bylaw" for _, kind in targets))
        for document, check in in_flight.items():
            try:
                data = check.result()
            except (OSError, subprocess.SubprocessError, ValueError) as exc:
                data = {"error": str(exc)}
            result[document] = {"amendments": documents[document], **data}
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(f"Inspected {len(result)} Council attachments")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("cache", type=Path)
    parser.add_argument("output", type=Path)
    values = parser.parse_args()
    run(values.manifest, values.cache, values.output)
