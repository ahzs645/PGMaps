"""Recover printed priority fills and the channel on RN Figure 12. Specific to this PDF revision."""

import argparse
from collections import Counter
from pathlib import Path

import numpy as np
import shapely as sh
from pypdf import PdfReader, Transformation
from pypdf.generic import ContentStream
from pyproj import Transformer

from catalogue import digest
from examples import feature, write_geo

# Figure 12 legend in order of increasing rank, 1 is the highest priority.
COLORS = [(153, 52, 4), (217, 95, 14), (254, 153, 41), (254, 217, 142), (255, 255, 212)]


def recover(path, output):
    if digest(path) != "912f3d0f353f3a943f1695a3a6ad770976b83435e27358fbb96c41b89b1a62fc":
        raise ValueError("Use the original McTavish PDF from the reference manifest")
    reader = PdfReader(path)
    page = reader.pages[42]
    main = page["/Resources"]["/XObject"]["/Fm0"]
    overlay = main["/Resources"]["/XObject"]["/Fm6"]
    x0, y0, x1, y1 = map(float, overlay["/BBox"])
    measure = page["/VP"][0]["/Measure"]
    geographic = np.array(measure["/GPTS"], dtype=float).reshape(-1, 2)
    local = np.array(measure["/LPTS"], dtype=float).reshape(-1, 2)
    utm = Transformer.from_crs(4269, 26910, always_xy=True)
    control = np.column_stack(utm.transform(*geographic[:, ::-1].T))
    system = np.column_stack([local, np.ones(4)])
    fit = np.linalg.lstsq(system, control, rcond=None)[0]
    residual = np.linalg.norm(system @ fit - control, axis=1).max()
    if residual > 1:
        raise ValueError("Corner fit changed")
    wgs = Transformer.from_crs(26910, 4326, always_xy=True)

    def convert(pt):
        # These two form streams use the same top-down main frame.
        x, y = pt
        return wgs.transform(*([(x - x0) / (x1 - x0), (y1 - y) / (y1 - y0), 1] @ fit))

    def paths(ops):
        transform = Transformation()
        stack, rings = [], []
        for args, op in ops:
            if op == b"q":
                stack.append(transform)
            elif op == b"Q":
                transform = stack.pop()
            elif op == b"cm":
                transform = Transformation(tuple(map(float, args))).transform(transform)
            elif op == b"rg":
                color = tuple(round(float(c) * 255) for c in args)
            elif op in (b"m", b"l"):
                if op == b"m":
                    rings.append([])
                rings[-1].append(convert(transform.apply_on(tuple(map(float, args)))))
            elif op == b"B*":
                # Even-odd fill, including interior rings.
                geom = sh.symmetric_difference_all([sh.Polygon(ring) for ring in rings])
                repaired = not geom.is_valid
                if repaired:
                    geom = sh.make_valid(geom)
                yield feature(
                    "priority", geom, rank=COLORS.index(color) + 1, repaired=repaired, source="RN_43"
                )
                rings = []
            elif op == b"S":
                yield feature("channel", sh.LineString(rings[0]), source="RN_43")
                return

    features = list(paths(ContentStream(overlay, reader).operations))
    ops = ContentStream(main, reader).operations
    start = next(
        i
        for i, (args, op) in enumerate(ops)
        if op == b"RG" and list(map(float, args)) == [0, 0.773, 1] and float(ops[i - 1][0][4]) == 2165.625
    )
    (channel,) = paths(ops[start - 2 :])
    counts = Counter(f["properties"]["rank"] for f in features)
    if sum(counts.values()) != 55 or len(counts) != 5:
        raise ValueError("Unexpected number of Figure 12 fills")
    write_geo(
        output / "annie.geojson",
        features + [channel],
        "Derived from McTavish / Regional District of Nanaimo, 2022, Figure 12. Map precision only.",
    )
    print(f"{dict(counts)} printed fills. Maximum affine corner residual {residual:.2f} m.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    recover(args.folder / "RN.pdf", args.output)
