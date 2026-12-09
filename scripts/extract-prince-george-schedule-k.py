#!/usr/bin/env python3
"""Extract the published Schedule K eligibility fills from the Prince George GeoPDF."""

import argparse
from hashlib import sha256
import json
from pathlib import Path

from osgeo import gdal, ogr, osr
from pyproj import Transformer
import shapely
from shapely.geometry import mapping

PDF_URL = (
    "https://www.princegeorge.ca/sites/default/files/2026-12/"
    "BL7850_CONSOLIDATED_2026-11-30.pdf"
)
PDF_SHA256 = "d109033e003f332f2014a92f1dd95ae4ff7729572870610ad6d8fb1dd158361a"
FIRST_SHEET = 237
LAST_SHEET = 246
EMPTY_SHEETS = {238, 245, 246}


def polygon_parts(geometry):
    if geometry.geom_type == "Polygon":
        return [geometry] if not geometry.is_empty else []
    if geometry.geom_type in ("MultiPolygon", "GeometryCollection"):
        return [part for child in geometry.geoms for part in polygon_parts(child)]
    return []


def encoded(geometry, transform):
    geographic = shapely.transform(geometry, transform.transform, interleaved=False)
    return mapping(shapely.set_precision(geographic, 0.0000001))


def extract(source):
    fingerprint = sha256(source.read_bytes()).hexdigest()
    if fingerprint != PDF_SHA256:
        raise ValueError(f"Schedule K PDF edition changed ({fingerprint}). Reverify page and layer assignments.")
    gdal.UseExceptions()
    ogr.UseExceptions()
    target_srs = osr.SpatialReference()
    target_srs.ImportFromEPSG(26910)
    transform = Transformer.from_crs(26910, 4326, always_xy=True)
    sheets = []
    features = []
    for page in range(FIRST_SHEET, LAST_SHEET + 1):
        gdal.PushErrorHandler("CPLQuietErrorHandler")
        try:
            dataset = gdal.OpenEx(f"PDF:{page}:{source}", gdal.OF_VECTOR | gdal.OF_READONLY)
        finally:
            gdal.PopErrorHandler()
        srs = dataset.GetSpatialRef()
        if srs is None or not srs.IsSame(target_srs):
            raise ValueError(f"PDF page {page} lacks the expected UTM projection")
        coverage = shapely.from_wkt(dataset.GetMetadataItem("NEATLINE"))
        layers = [
            dataset.GetLayerByIndex(i) for i in range(dataset.GetLayerCount())
            if dataset.GetLayerByIndex(i).GetName().endswith("_Map_Eligible_Zoning_for_SSMUH")
        ]
        if len(layers) != (0 if page in EMPTY_SHEETS else 1):
            raise ValueError(f"Page {page} has an unexpected eligibility fill layer count")
        parts = []
        fill_records = 0
        for layer in layers:
            for feature in layer:
                geometry = feature.GetGeometryRef()
                if geometry is None or geometry.GetDimension() != 2:
                    continue
                shape = shapely.from_wkb(bytes(geometry.ExportToWkb()))
                parts.extend(polygon_parts(shapely.make_valid(shape)))
                fill_records += 1
        if bool(parts) == (page in EMPTY_SHEETS):
            raise ValueError(f"Unexpected polygon coverage on Schedule K page {page}")
        # Keep each published sheet's georeference and avoid counting duplicates on overlapping sheets.
        eligible = shapely.union_all(parts).intersection(coverage)
        area = eligible.area
        sheets.append({"page": page, "fill_records": fill_records, "eligible_square_metres": round(area, 2)})
        features.append({"type": "Feature", "properties": {"page": page, "kind": "neatline"}, "geometry": encoded(coverage, transform)})
        if area:
            features.append({"type": "Feature", "properties": {"page": page, "kind": "eligible"}, "geometry": encoded(eligible, transform)})
    return {
        "type": "FeatureCollection",
        "source": {"url": PDF_URL, "sha256": fingerprint, "edition": "2026-11-30", "sheets": sheets},
        "features": features,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    dataset = extract(args.pdf)
    args.output.write_text(json.dumps(dataset, separators=(",", ":")) + "\n")
    for sheet in dataset["source"]["sheets"]:
        print(sheet)


if __name__ == "__main__":
    main()
