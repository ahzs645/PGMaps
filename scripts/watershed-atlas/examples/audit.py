"""Measure the DK045 reconstruction against plan ink before any geometry correction."""

import json
import sys
from pathlib import Path

import fitz
import numpy as np
from pyproj import Transformer
from rasterio import Affine
from rasterio.features import rasterize, shapes
from scipy import ndimage as nd
from shapely.geometry import mapping, shape
from shapely.ops import transform, unary_union

pdf, kit, out = map(Path, sys.argv[1:4])
out.mkdir(exist_ok=True, parents=True)
doc = fitz.open(pdf)
page = doc[0]
# Extract the overlapping 300 dpi ESRI strips in PDF page coordinates. The image
# transforms have a negative Y axis. The final two images are outside the frame.
strips = [im for im in page.get_image_info(xrefs=True) if im["width"] == 3785]
assert len(strips) == 21
x, y, right, _ = strips[0]["bbox"]
step = (right - x) / 3785
image = np.full((3000, 3785, 3), 255, dtype="uint8")
for im in strips:
    row = round((im["bbox"][1] - y) / step)
    tile = fitz.Pixmap(doc, im["xref"])
    pixels = np.frombuffer(tile.samples, dtype=np.uint8).reshape(
        tile.height, tile.width, -1
    )
    image[row : row + tile.height] = pixels[::-1, :, :3]

# Printed grid controls in page points. Work in metres in EPSG:26910.
dx = step * 500 / 283.43
dy = step * 500 / 283.42
aff = Affine(
    dx,
    0,
    458000 + (x - 277.19) * 500 / 283.43,
    0,
    -dy,
    5481000 + (544.05 - y) * 500 / 283.42,
)


def window(w, s, e, n):
    left, top = map(round, ~aff * (w, n))
    right, bottom = map(round, ~aff * (e, s))
    return image[top:bottom, left:right], aff * Affine.translation(left, top)


project = Transformer.from_crs(4326, 26910, always_xy=True)
inverse = Transformer.from_crs(26910, 4326, always_xy=True)


def features(name):
    path = (
        out / ("adjusted-" + name + ".geojson")
        if len(sys.argv) > 4 and name in ("context", "layers")
        else kit / ("DK045-" + name + ".geojson")
    )
    return [
        (f["properties"], transform(project.transform, shape(f["geometry"])))
        for f in json.loads(path.read_text())["features"]
    ]


layers = features("layers")
context = features("context")
roads = features("roads")
areas = {p["role"]: g for p, g in layers if p["role"] in ("reserve", "management")}
areas["retention"] = next(g for p, g in context if p["kind"] == "retention")


def ink(img, col):
    return np.all(img == col, axis=-1)


def draw(g, grid, dims):
    return rasterize([(g, 1)], out_shape=dims, transform=grid, dtype="uint8").astype(
        bool
    )


def closed(mask, r):
    # Euclidean closing joins printed stipple and small gaps in overprinted fill.
    solid = nd.distance_transform_edt(~mask) <= r / dx
    filled = nd.distance_transform_edt(solid) > r / dx
    holes, _ = nd.label(~filled)
    counts = np.bincount(holes.ravel()) * dx * dy
    cells, _ = nd.label(filled | (counts[holes] < 100))
    return (cells > 0) & (np.bincount(cells.ravel())[cells] * dx * dy > 100)


panel, grid = window(458245, 5480700, 459020, 5481080)
north = grid.f + grid.e * (np.arange(panel.shape[0])[:, None] + 0.5)
# The proposed road shares the reserve red. Remove isolated road strokes via
# connected-component size and position before closing. No traced zone is used.
red = ink(panel, [255, 0, 0])
ids, _ = nd.label(red, np.ones((3, 3)))
sizes = np.bincount(ids.ravel())
red &= (north > 5480955) & ((sizes[ids] < 50) | (sizes[ids] > 1700))
cyan = ink(panel, [0, 169, 230])
green = ink(panel, [212, 232, 197])
ref = []


def add(g, **p):
    ref.append(
        dict(
            type="Feature",
            properties=p,
            geometry=mapping(transform(inverse.transform, g)),
        )
    )


def region(mask):
    return unary_union(
        [
            shape(g)
            for g, v in shapes(mask.astype("uint8"), mask=mask, transform=grid)
            if v
        ]
    ).simplify(0.65, preserve_topology=True)


def metrics(a, b):
    common = (a & b).sum()
    return dict(
        referenceHa=round(a.sum() * dx * dy / 1e4, 3),
        tracedHa=round(b.sum() * dx * dy / 1e4, 3),
        bothHa=round(common * dx * dy / 1e4, 3),
        missHa=round((a & ~b).sum() * dx * dy / 1e4, 3),
        extraHa=round((b & ~a).sum() * dx * dy / 1e4, 3),
        iou=round(100 * common / (a | b).sum(), 1),
        recall=round(100 * common / a.sum(), 1),
    )


results = []
for radius in [4, 5, 6]:
    reserve = closed(red, radius)
    management = closed(cyan, radius) & ~reserve
    retention = closed(green, radius)
    z = dict(
        reserve=reserve,
        management=management,
        retention=retention,
        combined=reserve | management,
    )
    sim = {k: draw(g, grid, red.shape) for k, g in areas.items()}
    sim["combined"] = sim["reserve"] | sim["management"]
    results.append(
        dict(radius=radius, **{k: metrics(mask, sim[k]) for k, mask in z.items()})
    )
    if radius == 5:
        for k, mask in z.items():
            if k != "combined":
                add(region(mask), role=k)
        for k in ["combined", "retention"]:
            add(region(z[k] & ~sim[k]), role=k + "-missing")
            add(region(sim[k] & ~z[k]), role=k + "-extra")

panel, grid = window(458175, 5480700, 459040, 5481800)
groups = {
    "S1–S4": [230, 0, 0],
    "S5–S6": [10, 147, 252],
    "drainage": [0, 112, 255],
    "break": [0, 92, 230],
    "block": [255, 170, 0],
}
lines = {}
for k, col in groups.items():
    mask = ink(panel, col)
    if k == "block":
        geom = (
            next(g for p, g in context if p["kind"] == "harvest")
            .difference(areas["retention"])
            .boundary
        )
    else:
        geom = unary_union([g for p, g in layers if p["symbol"] == k])
    distance = nd.distance_transform_edt(~draw(geom, grid, mask.shape))[mask] * dx
    lines[k] = dict(
        pixels=int(mask.sum()),
        within2=round(float(100 * np.mean(distance <= 2)), 1),
        within5=round(float(100 * np.mean(distance <= 5)), 1),
        p95=round(float(np.percentile(distance, 95)), 2),
    )
    if k == "break":
        labels, num = nd.label(mask, np.ones((3, 3)))
        assert num == 2
        lines[k]["centreOffsets"] = [
            round(
                geom.distance(
                    shape({"type": "Point", "coordinates": grid * (c + 0.5, r + 0.5)})
                ),
                2,
            )
            for r, c in nd.center_of_mass(mask, labels, range(1, num + 1))
        ]


def save(n, v):
    (out / n).write_text(
        json.dumps(v, ensure_ascii=False, separators=(",", ":"), default=float)
    )


prefix = "revised-" if len(sys.argv) > 4 else ""
save(prefix + "reference.geojson", dict(type="FeatureCollection", features=ref))
save(prefix + "overlap.json", dict(areas=results, ink=lines))
print(results[1], lines)
print(
    [
        tuple(m[k]["iou"] for k in ["reserve", "management", "retention", "combined"])
        for m in results
    ]
)
