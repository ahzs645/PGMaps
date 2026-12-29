"""Inputs: DK045 PDF, original field kit directory, Marvin Creek source folder, output."""

import hashlib
import json
import sys
from pathlib import Path

import fitz
import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio.features import geometry_mask
from shapely import force_2d
from shapely.geometry import LineString, Point, Polygon, box, mapping, shape
from shapely.ops import transform

pdf, kit, src, out = map(Path, sys.argv[1:5])
out.mkdir(exist_ok=True, parents=True)


def save(n, v):
    (out / n).write_text(json.dumps(v, ensure_ascii=False, separators=(",", ":")))


def read(path):
    return json.loads(path.read_bytes())


def collection(fs):
    return dict(type="FeatureCollection", features=fs)


def feature(g, p, epsg=3157):
    t = Transformer.from_crs(epsg, 4326, always_xy=True)
    return dict(
        type="Feature",
        properties=p,
        geometry=mapping(transform(t.transform, force_2d(g))),
    )


doc = fitz.open(pdf)
clip = fitz.Rect(375, 94, 865, 710)
doc[0].get_pixmap(matrix=fitz.Matrix(2, 2), clip=clip).save(str(out / "sheet.png"))
# Add the green pocket between the two orange legs. It is a graphic hypothesis only.
pocket = [
    (392, 282),
    (373, 292),
    (364, 309),
    (382, 342),
    (401, 344),
    (414, 354),
    (435, 351),
    (444, 327),
    (474, 298),
    (529, 279),
]


def grid(pts):
    return [
        (
            458000 + (404 + x / 2.5 - 277.19) * 500 / 283.43,
            5481000 + (544.05 - 470 - y / 2.5) * 500 / 283.42,
        )
        for x, y in pts
    ]


context = read(kit / "DK045-context.geojson")
p = next(f for f in context["features"] if f["properties"]["kind"] == "retention")
t = Transformer.from_crs(4326, 26910, always_xy=True)
old = transform(t.transform, shape(p["geometry"]))
# Replace the straight closing segment, retaining the measured upstream limit.
coords = list(old.exterior.coords)
anchor = grid([(392, 282), (528, 281)])
index = [
    next(i for i, c in enumerate(coords) if Point(c).distance(Point(x)) < 0.01)
    for x in anchor
]
assert abs(index[0] - index[1]) == 1
insert = grid(pocket[1:-1])
coords[max(index) : max(index)] = insert if index[0] < index[1] else insert[::-1]
new = Polygon(coords)
assert new.is_valid
p.update(
    feature(new, dict(kind="retention", name="Visible green fill · unverified"), 26910)
)
save("adjusted-context.geojson", context)
print("Green before and after", old.area / 1e4, new.area / 1e4)
plan = read(kit / "DK045-plan.geojson")
f = next(f for f in plan["features"] if f["properties"]["name"] == "Str 1.2-R2")
coords = f["geometry"]["coordinates"]
toLL = Transformer.from_crs(26910, 4326, always_xy=True)
coords[2:3] = [
    toLL.transform(458000 + x, 5481000 + y)
    for x, y in [(680, -114), (668, -124), (673, -135), (683, -142), (685, -160)]
]
f["properties"]["streamReach"]["geometrySource"] = (
    "DK045 p. 1 · revised bend south of DK1"
)
save("adjusted.geojson", plan)
# A real FTEN block, two survey points and a 1 m DEM, with illustrative roads only.
tile = "093g027_3_3_4"
meta = next(t for t in read(src / "tiles.json") if t["maptile"] == tile)
t = Transformer.from_crs(4326, 3157, always_xy=True)


def elements(path):
    for f in read(path)["features"]:
        yield f["properties"], transform(t.transform, shape(f["geometry"]))


p, g = next(
    (p, g)
    for p, g in elements(src / (tile + ".blocks"))
    if p["CUT_BLOCK_SKEY"] == 190414
)
assert p["CUT_BLOCK_FOREST_FILE_ID"] == "TFL52" and p["CUT_BLOCK_ID"] == "5"
base = src / (tile + ".tif")
with rasterio.open(base) as r:
    assert r.crs.to_epsg() == 6653 and r.res == (1, 1)
    r.read(1, masked=True).astype("<f4").filled(np.nan).tofile(out / "tile.f32")
    save(
        "tile.json",
        dict(
            width=r.width,
            height=r.height,
            cellM=1,
            origin=list(r.transform * (0.5, 0.5)),
        ),
    )
    subset = r.window(515460, 5904630, 516360, 5905530)
    arr = r.read(1, window=subset, masked=True)
    affine = r.window_transform(subset)
    cellmask = geometry_mask([g], arr.shape, affine, invert=True)
    assert arr[cellmask].count() == cellmask.sum() and box(*r.bounds).covers(g)
    print("DEM", arr.shape, arr.count(), cellmask.sum(), r.crs)
    heights = arr.filled(np.nan)
    assert np.isfinite(heights).all()
    save(
        "marvin-dem.json",
        dict(
            width=arr.shape[1],
            height=arr.shape[0],
            epsg=3157,
            pixelSize=[1, -1],
            origin=list(affine * (0.5, 0.5)),
            values=np.round(heights.astype(float), 2).ravel().tolist(),
        ),
    )
    # Hillshade is for display. The routing engine receives the original cell values.
    sy, sx = np.gradient(heights)
    light = (0.65 * sx - 0.45 * sy + 0.67) / np.sqrt(1 + sx * sx + sy * sy)
    hill = np.clip(180 + 145 * (light - 0.6), 42, 252)
    Image.fromarray(np.uint8(hill)).save(out / "relief.png")
    with rasterio.open(
        out / "Marvin-1m.tif",
        "w",
        driver="GTiff",
        width=arr.shape[1],
        height=arr.shape[0],
        count=1,
        dtype="float32",
        crs=r.crs,
        transform=affine,
        compress="deflate",
    ) as target:
        target.write(heights, 1)
bounds = box(515460, 5904630, 516360, 5905530)
features = [feature(g, dict(kind="harvest", name="TFL52 · CP 7M · block 5 · 2007"))]
for h, l in elements(src / (tile + ".json")):
    if not l.intersects(bounds):
        continue
    line = force_2d(l.intersection(bounds))
    # Withhold field-filled widths. An independent check uses upstream predictors only.
    features.append(
        feature(
            line,
            dict(
                name="FWA " + str(h["linear_feature_id"]),
                kind="stream",
                upstream_area_ha=h["upstream_area_ha"],
                map_upstream=h["map_upstream"],
                streamReach=dict(
                    streamId=str(h["blue_line_key"]),
                    reachId=str(h["linear_feature_id"]),
                    streamOrder=h["stream_order"],
                    geometrySource="FWA",
                    gradientPercent=100 * h["gradient"]
                    if h["gradient"] is not None
                    else None,
                ),
            ),
        )
    )
save("marvin-context.geojson", collection(features))
obs = [
    dict(
        id=str(h["STREAM_SAMPLE_SITE_ID"]),
        date=h["SURVEY_DATE"][:10],
        coordinate=feature(pt, {})["geometry"]["coordinates"],
        channelWidthM=h["CHANNEL_WIDTH"],
    )
    for h, pt in elements(src / "data/fiss_sites.json")
    if g.covers(pt) and h["CHANNEL_WIDTH"]
]
print("sites", obs)
save("marvin-sites.json", obs)
save(
    "marvin-info.json",
    dict(
        tile=tile,
        source=meta["s3Url"],
        tiffSHA256=hashlib.sha256(base.read_bytes()).hexdigest(),
        validBlockCells=int(cellmask.sum()),
        areaHa=p["PLANNED_GROSS_BLOCK_AREA"],
        blockKey=p["CUT_BLOCK_SKEY"],
        opening=p["OPENING_ID"],
        harvest=p["DISTURBANCE_END_DATE"],
    ),
)
roads = [
    [(515670, 5905170), (515775, 5905186), (515890, 5905130), (516030, 5905020)],
    [(515670, 5905170), (515799, 5905114), (515933, 5905060), (516030, 5905020)],
    [(515670, 5905170), (515751, 5905050), (515862, 5904995), (516030, 5905020)],
]
save(
    "marvin-roads.geojson",
    collection(
        [
            feature(LineString(r), dict(name=n))
            for r, n in zip(roads, ["North", "Central", "South"])
        ]
    ),
)
