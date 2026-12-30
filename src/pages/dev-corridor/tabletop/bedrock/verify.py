"""Cross-check the published node IDs by projecting polygons to UTM and rasterising."""
import json
from pathlib import Path
import sys

import numpy as np
from osgeo import gdal, ogr, osr

from build import DATA, SITES


def reference(layer, grid):
    width, height, step = grid["columns"], grid["rows"], grid["step"]
    west, north = grid["west"]-step/2, grid["north"]+step/2
    target = osr.SpatialReference()
    target.ImportFromEPSG(grid["epsg"])
    src = layer.GetSpatialRef()
    to_utm = osr.CoordinateTransformation(src, target)
    to_bc = osr.CoordinateTransformation(target, src)
    bounds = to_bc.TransformBounds(west, north-step*height, west+step*width, north, 20)
    layer.SetSpatialFilterRect(*bounds)

    # Keep the source identifiers. GDAL tests the projected polygons at pixel
    # centres, independently of the generator's point queries in BC Albers.
    shapes = ogr.GetDriverByName("Memory").CreateDataSource("memory")
    planar = shapes.CreateLayer("bedrock", target, ogr.wkbPolygon)
    planar.CreateField(ogr.FieldDefn("id", ogr.OFTInteger))
    for feature in layer:
        geom = feature.GetGeometryRef()
        for raw in ([geom] if geom.GetGeometryName() == "POLYGON" else geom):
            l, r, b, t = raw.GetEnvelope()
            if l > bounds[2] or r < bounds[0] or b > bounds[3] or t < bounds[1]:
                continue
            polygon = raw.Clone()
            polygon.Segmentize(100)
            polygon.Transform(to_utm)
            obj = ogr.Feature(planar.GetLayerDefn())
            obj.SetField("id", int(feature.GetField("BEDROCK_UN")))
            obj.SetGeometry(polygon)
            planar.CreateFeature(obj)

    raster = gdal.GetDriverByName("MEM").Create("", width, height, 1, gdal.GDT_UInt32)
    raster.SetSpatialRef(target)
    raster.SetGeoTransform((west, step, 0, north, 0, -step))
    gdal.RasterizeLayer(raster, [1], planar, options=["ATTRIBUTE=id"])
    expected = raster.ReadAsArray()
    expected.ravel()[np.array([z is None for z in grid["dm"]])] = 0
    return expected


def verify(cache):
    source = gdal.OpenEx("/vsizip/" + str(cache / "shapes.zip"), gdal.OF_VECTOR)
    labels = json.loads((cache / "labels.json").read_bytes())["features"]
    unknown = [f["properties"]["BEDROCK_UNIT_ID"] for f in labels if not f["properties"]["ROCK_CLASS"]]
    for site in SITES:
        grid = json.loads((DATA / "grids" / (site+".json")).read_bytes())
        expected = reference(source.GetLayer(), grid)
        expected[np.isin(expected, unknown)] = 0
        file = json.loads((DATA / "bedrock" / (site+".json")).read_bytes())
        ids = np.array([0] + [unit["id"] for unit in file["units"]])
        indexes = np.array([np.repeat(r[1::2], np.diff([0]+r[::2])) for r in file["runs"]])
        mismatch = np.count_nonzero(ids[indexes] != expected)
        if mismatch:
            raise ValueError(f"Review {mismatch} differing samples on {site}, including any shared boundaries.")
        print(site, np.count_nonzero(expected), "mapped nodes verified")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 -B verify.py PRIVATE_CACHE")
    verify(Path(sys.argv[1]).resolve())
