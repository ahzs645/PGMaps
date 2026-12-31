#!/usr/bin/env python3
"""Extract the rezoned fill from the Bylaw 9446 Council exhibit."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

from osgeo import gdal, osr
from pyproj import Transformer
import shapely
from shapely.geometry import mapping

PDF_SHA256 = "8fb7fb37d3cf0591d6662cebc45e9f56410aa1f30143eefbd176f11b8fd52a64"


def extract(pdf):
    if sha256(pdf.read_bytes()).hexdigest() != PDF_SHA256:
        raise ValueError("The Bylaw 9446 exhibit changed. Check the source and geometry.")
    gdal.UseExceptions()
    dataset = gdal.OpenEx(f"PDF:3:{pdf}", gdal.OF_VECTOR | gdal.OF_READONLY)
    utm = osr.SpatialReference()
    utm.ImportFromEPSG(26910)
    if not dataset.GetSpatialRef().IsSame(utm):
        raise ValueError("The exhibit does not have the expected UTM projection.")
    layer, = (dataset.GetLayerByIndex(i) for i in range(dataset.GetLayerCount())
              if dataset.GetLayerByIndex(i).GetName().endswith("_Map_CP100205"))
    fills = []
    for feature in layer:
        geometry = feature.GetGeometryRef()
        if geometry is not None and geometry.GetDimension() == 2:
            fills.append(shapely.from_wkb(bytes(geometry.ExportToWkb())))
    fill, = fills
    if not fill.is_valid or not 3400 < fill.area < 3500:
        raise ValueError("The expected rezoning fill was not found.")
    project = Transformer.from_crs(26910, 4326, always_xy=True)
    geographic = shapely.transform(fill, project.transform, interleaved=False)
    return {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature", "properties": {"number": "9446", "from": "RS2", "to": "RM5"},
            "geometry": mapping(shapely.set_precision(geographic, 0.0000001)),
        }],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(extract(args.pdf), separators=(",", ":")) + "\n")
