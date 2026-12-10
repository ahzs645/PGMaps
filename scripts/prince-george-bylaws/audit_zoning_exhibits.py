#!/usr/bin/env python3
"""Rebuild reviewed amendment footprints and compare them with current City GIS."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

import numpy as np
from pyproj import Transformer
import shapely
from shapely.geometry import Polygon, mapping, shape

SERVICE = "https://pub-princegeorge.escribemeetings.com/filestream.ashx"
ALBERS = Transformer.from_crs(4326, 3005, always_xy=True)
UTM = Transformer.from_crs(26910, 4326, always_xy=True)
WGS_TO_UTM = Transformer.from_crs(4326, 26910, always_xy=True)
EDGE_REVIEW_METRES = 2


def load(path):
    return json.loads(path.read_text())


def pdf_url(document, page):
    return f"{SERVICE}?DocumentId={document}#page={page}"


def native_geometry(spec, path):
    from osgeo import gdal, osr

    dataset = gdal.OpenEx(f"PDF:{spec['page']}:{path}", gdal.OF_VECTOR | gdal.OF_READONLY)
    utm = osr.SpatialReference()
    utm.ImportFromEPSG(26910)
    sr = dataset.GetSpatialRef()
    if sr is None or not sr.IsSame(utm):
        raise ValueError(f"Unexpected reference system for Bylaw {spec['number']}")
    footprint = []
    for name in spec["layers"]:
        layer = dataset.GetLayerByName(name)
        if layer is None:
            raise ValueError(f"Missing reviewed layer {name}")
        fills = []
        for feature in layer:
            geometry = feature.GetGeometryRef()
            if geometry is None:
                continue
            if spec.get("ring") and geometry.GetDimension() == 1:
                line = shapely.from_wkb(bytes(geometry.ExportToWkb()))
                fills.extend(shapely.polygonize(shapely.get_parts(line)).geoms)
            elif geometry.GetDimension() == 2:
                fills.extend(part for part in shapely.get_parts(shapely.make_valid(shapely.from_wkb(
                    bytes(geometry.ExportToWkb())))) if part.geom_type == "Polygon")
        if not fills:
            raise ValueError(f"Reviewed layer {name} has no polygon")
        footprint.extend(fill for fill in fills if fill.area >= spec.get("minimumPartArea", 0))
    dissolved = shapely.union_all(footprint)
    if spec.get("minimumArea") and dissolved.area < spec["minimumArea"]:
        raise ValueError(f"Footprint for {spec['number']} below reviewed area")
    return shapely.transform(dissolved, UTM.transform, interleaved=False)


def whole_parcel(site, cadastre):
    matches = [f for f in cadastre if f["properties"]["ParcelID"] == site["pid"]]
    if len(matches) != 1:
        raise ValueError(f"Expected a unique match to PID {site['pid']}")
    row = matches[0]
    for key, field in (("lot", "LotID"), ("districtLot", "DistrictLotID"), ("plan", "LegalPlanID")):
        if row["properties"][field] != site[key]:
            raise ValueError(f"Legal parcel identifier changed for PID {site['pid']}")
    return shape(row["geometry"])


def scan_geometry(spec, cadastre):
    site = whole_parcel(spec["parcel"], cadastre)
    projected_site = shapely.transform(site, WGS_TO_UTM.transform, interleaved=False)
    controls = spec["registration"]
    pixels = np.array([point["pixel"] for point in controls])
    ground = np.array([WGS_TO_UTM.transform(*point["lngLat"]) for point in controls])
    design = np.column_stack((pixels, np.ones(len(pixels))))
    fit = np.array([not point.get("holdout") for point in controls])
    coefficients, _, rank, _ = np.linalg.lstsq(design[fit], ground[fit], rcond=None)
    residual = np.linalg.norm(design @ coefficients - ground, axis=1)
    if rank != 3 or not np.any(~fit) or np.max(residual) > spec["edgeReviewMetres"] / 2:
        raise ValueError(f"Scan registration failed for Bylaw {spec['number']}: {residual}")
    mask = np.array(spec["maskPixels"])
    traced = Polygon(np.column_stack((mask, np.ones(len(mask)))) @ coefficients)
    piece = projected_site.difference(traced) if spec.get("outsideMask") else projected_site.intersection(traced)
    return shapely.transform(piece, UTM.transform, interleaved=False)


def compile_exhibits(specs, register, cadastre, cache):
    rows = {row["number"]: row for row in register}
    pieces = []
    for spec in specs:
        record = rows[spec["number"]]
        pdf = cache / "pdf" / f"{spec['document']}.pdf"
        if sha256(pdf.read_bytes()).hexdigest() != spec["sha256"]:
            raise ValueError(f"Changed attachment for Bylaw {spec['number']}")
        if spec["method"] == "native":
            geometry = native_geometry(spec, pdf)
            if spec.get("subtractLayers"):
                retained = native_geometry({**spec, "layers": spec["subtractLayers"], "ring": False}, pdf)
                geometry = geometry.difference(retained)
        elif spec["method"] == "trace":
            geometry = scan_geometry(spec, cadastre)
        else:
            sites = spec.get("parcels") or [spec["parcel"]]
            geometry = shapely.union_all([whole_parcel(site, cadastre) for site in sites])
        if geometry.is_empty or not geometry.is_valid:
            raise ValueError(f"Invalid footprint for Bylaw {spec['number']}")
        geometry = shapely.set_precision(geometry, 0.0000001)
        pieces.append({
            "number": spec["number"], "subject": record["subject"], "adopted": record["adopted"],
            "expected": spec["expected"], "method": spec["method"], "source": pdf_url(spec["document"], spec["page"]),
            "adoptionSource": pdf_url(spec["adoptionDocument"], spec["adoptionPage"]) if spec.get("adoptionDocument") else None,
            "edgeReviewMetres": spec.get("edgeReviewMetres", EDGE_REVIEW_METRES),
            **({"scopeNote": spec["scopeNote"]} if "scopeNote" in spec else {}),
            **({"scopeReview": True} if spec.get("scopeReview") else {}),
            "geometry": mapping(geometry),
        })
    return sorted(pieces, key=lambda e: (e["adopted"], e["number"], e["expected"]), reverse=True)


def projected(records):
    return np.array([shapely.make_valid(shapely.transform(shape(f["geometry"]), ALBERS.transform, interleaved=False))
                     for f in records])


def compare(exhibits, parcels, zones):
    p = shapely.STRtree(projected(parcels))
    z = shapely.STRtree(projected(zones))
    geometries = projected(exhibits)
    audit = []
    for i, (entry, footprint) in enumerate(zip(exhibits, geometries, strict=True)):
        current_scope = footprint
        later = [past for k, past in enumerate(geometries[:i])
                 if exhibits[k]["adopted"] > entry["adopted"] and past.intersects(footprint)]
        if later:
            current_scope = footprint.difference(shapely.union_all(later))
        overlaps = []
        for j in p.query(footprint, predicate="intersects"):
            square = p.geometries[j].intersection(footprint).area
            if square > 1:
                props = parcels[j]["properties"]
                overlaps.append({"pid": props["ParcelID"], "address": props.get("CivicAddress"), "m2": round(square, 2)})
        by_zone = defaultdict(list)
        for j in z.query(current_scope, predicate="intersects"):
            code = str(zones[j]["properties"]["ZONECODE"] or "").upper()
            if code:
                by_zone[code].append(current_scope.intersection(z.geometries[j]))
        dissolved = {code: shapely.union_all(parts) for code, parts in sorted(by_zone.items())}
        code_areas = {code: round(part.area, 2) for code, part in dissolved.items()}
        code_areas = {code: covered for code, covered in code_areas.items() if covered > 0.01}
        threshold = max(5, current_scope.area * 0.01)
        expected = entry["expected"].upper()
        zone_parts = [z.geometries[j] for j in z.query(current_scope, predicate="intersects")
                      if (zones[j]["properties"]["ZONECODE"] or "").upper() == expected]
        margin = entry["edgeReviewMetres"]
        review_area = current_scope.buffer(-margin)
        if zone_parts:
            review_area = review_area.difference(shapely.union_all(zone_parts).buffer(margin))
        interior_other = {
            code: round(part.intersection(review_area).area, 2) for code, part in dissolved.items()
            if code != expected and part.area > threshold
        }
        different = [code for code, covered in interior_other.items() if covered > threshold]
        unclassified = current_scope.difference(shapely.union_all(list(dissolved.values()))).area
        audit.append({
            "number": entry["number"], "expected": entry["expected"], "method": entry["method"], "edgeReviewMetres": margin,
            "m2": round(footprint.area, 2), "m2AfterLaterExhibits": round(current_scope.area, 2),
            "currentCodesM2": code_areas, "differentCodesBeyondEdgeMargin": different,
            "currentUnclassifiedM2": round(unclassified, 2),
            "otherZoneM2BeyondEdgeMargin": interior_other, "currentCityParcels": overlaps,
        })
    return audit


def run(args):
    from osgeo import gdal

    gdal.UseExceptions()
    register = load(args.register)
    specs = load(args.spec)
    parcels = load(args.parcels)["features"]
    zones = load(args.zones)["features"]
    exhibits = compile_exhibits(specs, register, parcels, args.cache)
    audit = compare(exhibits, parcels, zones)
    archive = load(args.archive)
    inspected = load(args.inspected)
    exhibit_numbers = {entry["number"] for entry in exhibits}
    inventory = []
    for row in register:
        number = row["number"]
        candidates = archive["sources"].get(number, [])
        documents = [item for item in candidates if item["kind"] == "bylaw"]
        found = [inspection for doc in documents for inspection in inspected.get(doc["id"], {}).get("pages", [])]
        status = (
            "compared" if number in exhibit_numbers else
            "text amendment" if not ("rezon" in row["kind"].lower() or re.search(r"Schedule\s*[\"“']?A\b",row["sections"],re.I)) else
            "native map candidate" if any(page["crs"] for page in found) else
            "scan or ambiguous map" if found else
            "bylaw attachment located" if documents else
            "no original bylaw attachment found"
        )
        inventory.append({"number": number, "subject": row["subject"], "adopted": row["adopted"], "status": status,
                          "attachments": documents, "mapPages": len(found)})
    args.generated.write_text(json.dumps(exhibits, ensure_ascii=False, separators=(",", ":")) + "\n")
    args.report.write_text(json.dumps({
        "sourceLayerHashes": {str(p.name): sha256(p.read_bytes()).hexdigest() for p in (args.zones, args.parcels)},
        "archiveMeetingsByYear": archive["meetingsByYear"], "archiveIssues": archive["errors"],
        "reviewMarginMetres": EDGE_REVIEW_METRES,
        "summary": dict(Counter(entry["status"] for entry in inventory)), "exhibits": audit, "inventory": inventory,
    }, ensure_ascii=False, indent=2) + "\n")
    print(f"Compared {len(audit)} published exhibit footprints")
    for entry in audit:
        print(entry["number"], entry["expected"], entry["m2"], entry["currentCodesM2"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("register", "spec", "parcels", "zones", "archive", "inspected", "cache", "generated", "report"):
        parser.add_argument(name, type=Path)
    run(parser.parse_args())
