#!/usr/bin/env python3
"""Extract the two published UNBC transit-oriented area boundaries from Schedule J."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from osgeo import gdal, osr
from pyproj import Transformer
import shapely
from shapely.geometry import Polygon, mapping

PDF_SHA256 = "d109033e003f332f2014a92f1dd95ae4ff7729572870610ad6d8fb1dd158361a"
PAGE = 235


def extract(pdf):
    if sha256(pdf.read_bytes()).hexdigest() != PDF_SHA256:
        raise ValueError("Schedule J PDF edition changed. Check the page and layer before rebuilding.")
    gdal.UseExceptions()
    dataset = gdal.OpenEx(f"PDF:{PAGE}:{pdf}", gdal.OF_VECTOR | gdal.OF_READONLY)
    utm = osr.SpatialReference()
    utm.ImportFromEPSG(26910)
    if not dataset.GetSpatialRef().IsSame(utm):
        raise ValueError("The PDF does not use the expected UTM projection.")
    layers = [dataset.GetLayerByIndex(i) for i in range(dataset.GetLayerCount())]
    tier, = (layer for layer in layers if layer.GetName().endswith("_TOATier"))
    rings = []
    for record in tier:
        shape = shapely.from_wkb(bytes(record.GetGeometryRef().ExportToWkb()))
        if shape.geom_type != "LineString" or not shape.is_ring:
            raise ValueError("A published tier is not a closed, simple boundary.")
        rings.append(Polygon(shape.coords))
    inner, outer = sorted(rings, key=lambda shape: shape.area)
    if not outer.contains(inner) or not 0.24 < inner.area / outer.area < 0.26:
        raise ValueError("The published 200 m and 400 m tiers did not match the expected geometry.")
    project = Transformer.from_crs(26910, 4326, always_xy=True)
    features = []
    for label, shape in (("0–200 m tier", inner), ("200–400 m tier", outer.difference(inner))):
        geographic = shapely.transform(shape, project.transform, interleaved=False)
        features.append({
            "type": "Feature",
            "properties": {"tier": label},
            "geometry": mapping(shapely.set_precision(geographic, 0.0000001)),
        })
    return {"type": "FeatureCollection", "features": features}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(extract(args.pdf), separators=(",", ":"), ensure_ascii=False) + "\n")
