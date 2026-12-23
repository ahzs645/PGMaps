"""Find the trees tall enough to reach a scanned wire if they fell. See docs/corridor-twin.md.

    pip install -r scripts/corridor/requirements.txt
    python scripts/corridor/tall_trees.py fetch CACHE   # two LidarBC tiles, about 730 MB
    python scripts/corridor/tall_trees.py build CACHE   # writes src/pages/dev-corridor/twin/data/tall-trees.json

Reads the wires already fitted in prince-george.json and lidar-sample.json, and
checks them against the raw returns before anything is measured from them. What
is written is measured: treetops, the ground under them and the wires. Which
trees could reach is worked out from those in twin/tallTrees.ts.
"""

import argparse
import json
import urllib.request
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, maximum_filter
from scipy.spatial import cKDTree

PAGE = Path(__file__).resolve().parents[2] / "src/pages/dev-corridor"
OUT = PAGE / "twin/data/tall-trees.json"
STORE = "https://nrs.objectstore.gov.bc.ca/gdwuts/"
TILES = {
    "beaverley": "093/093g/2024/pointcloud/bc_093g076_4_4_3_xyes_8_utm10_20240713_20240713.laz",
    "mcbride-2021": "093/093h/2021/pointcloud/bc_093h039_2_3_3_xyes_8_utm10_2021.laz",
}
SIDE = 80  # metres read each side of the line
CELL = 0.5  # metres, for the highest return in each cell
KEEP = 7.0  # metres short of a wire that is still written, a little over the page's 6 m limit
LEAST = 5.0  # metres: anything lower is not called a tree
BIN = 10  # metres of line for each reading of the strip's edge


def fetch(cache: Path) -> None:
    cache.mkdir(parents=True, exist_ok=True)
    for path in TILES.values():
        target = cache / Path(path).name
        if target.exists():
            continue
        print("fetching", target.name, flush=True)
        part = target.with_suffix(".part")
        request = urllib.request.Request(STORE + path, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=600) as response, part.open("wb") as out:
            while block := response.read(1 << 20):
                out.write(block)
        part.rename(target)


def lines():
    """The supports and fitted wires of both places, in metres right of the line of supports.

    Last, the half width and depth of a support, how far off a wire is looked for, and how far under the wires another
    one hangs.
    """
    study = json.loads((PAGE / "prince-george.json").read_text())
    sample = json.loads((PAGE / "lidar-sample.json").read_text())
    yield (
        "beaverley",
        [node["point"] for node in study["nodes"][: len(study["checks"])]],
        [[(b["start"], b["end"], b["sag"], b["offset"], b["offset"]) for b in s["bands"]] for s in study["spans"]],
        (14, 3, 3, 0),
    )
    yield (
        "mcbride-2021",
        [pole["point"] for pole in sample["poles"]],
        [[(w["z0"], w["z1"], w["sag"], -w["y0"], -w["y1"]) for w in s["wires"]] for s in sample["spans"]],
        (2, 2, 0.45, 3.3),
    )


def returns(path: Path, points):
    """Every return near the line, with the supports in the scan's own metres."""
    with laspy.open(path) as scan:
        crs = scan.header.parse_crs().to_2d()
        if not crs.is_projected or crs.axis_info[0].unit_name != "metre":
            raise ValueError("Use a LAZ file in a projected metre CRS")
        to_scan = Transformer.from_crs(4326, crs, always_xy=True)
        supports = np.array([to_scan.transform(*point) for point in points])
        ends = np.diff(supports, axis=0)
        lengths = np.hypot(*ends.T)
        parts = []
        for chunk in scan.chunk_iterator(4_000_000):
            xy = np.column_stack((chunk.x, chunk.y))
            kind = np.asarray(chunk.classification)
            near = np.zeros(len(xy), bool)
            for start, end, length in zip(supports, ends, lengths):
                along, across = (xy - start) @ end / length, (xy - start) @ [end[1], -end[0]] / length
                near |= (along > -30) & (along < length + 30) & (np.abs(across) < SIDE + 5)
            near &= kind != 7  # noise
            if near.any():
                parts.append(np.column_stack((xy[near], np.asarray(chunk.z)[near], kind[near])))
    return np.vstack(parts), supports, to_scan


class Span:
    """One span's own metres: x along it from its first support, y to the right."""

    def __init__(self, a, b, wires, gate, cloud):
        self.origin, self.length = a, float(np.hypot(*(b - a)))
        self.along = (b - a) / self.length
        self.right = np.array([self.along[1], -self.along[0]])
        x, y = self.local(cloud[:, :2])
        t = x / self.length
        between = (x > 5) & (x < self.length - 5) & (np.abs(y) < 20)
        x, y, z, t = x[between], y[between], cloud[between, 2], t[between]
        self.wires = []
        # The study gives heights and spacing. Where the wires hang beside the mapped supports is read off the returns.
        for z0, z1, sag, y0, y1 in wires:
            level = np.abs(z - (z0 + (z1 - z0) * t - 4 * sag * t * (1 - t))) < 1
            off = y - (y0 + (y1 - y0) * t)
            on = level & (np.abs(off) < gate)
            for _ in range(4):
                fit = np.polyfit(t[on], off[on], 1)
                on = level & (np.abs(off - np.polyval(fit, t)) < 0.6)
            error = z[on] - (z0 + (z1 - z0) * t[on] - 4 * sag * t[on] * (1 - t[on]))
            if on.sum() < 100 or abs(np.median(error)) > 0.1:
                raise ValueError("The stored wire does not fit this scan")
            y0, y1 = y0 + np.polyval(fit, 0), y1 + np.polyval(fit, 1)
            self.wires.append((y0, y1, z0, z1, sag))
            print(f"  wire {len(self.wires)}: {on.sum()} returns, median {np.median(error):+.3f} m from the fit")

    def local(self, xy):
        offset = xy - self.origin
        return offset @ self.along, offset @ self.right

    def wire_points(self):
        t = np.linspace(0, 1, int(self.length * 4) + 1)
        for y0, y1, z0, z1, sag in self.wires:
            xy = self.origin + np.outer(t * self.length, self.along) + np.outer(y0 + (y1 - y0) * t, self.right)
            yield np.column_stack((xy, z0 + (z1 - z0) * t - 4 * sag * t * (1 - t)))


def treetops(cloud, ground, supports, spans, frame):
    """The highest point of each crown that stands out from its neighbours, with the ground straight under it."""
    clear_across, clear_along, _, lower = frame
    plants = cloud[cloud[:, 3] != 2]
    # Ground is looked up a million returns at a time, which keeps the memory down.
    parts = np.array_split(plants, len(plants) // 10**6 + 1)
    height = np.concatenate([part[:, 2] - ground(part[:, :2]) for part in parts])
    plants, height = plants[height > 0.3], height[height > 0.3]
    # Nothing at a support or on a wire is a tree.
    keep = np.ones(len(plants), bool)
    for i, support in enumerate(supports):
        span = spans[min(i, len(spans) - 1)]
        offset = plants[:, :2] - support
        keep &= (np.abs(offset @ span.along) > clear_along) | (np.abs(offset @ span.right) > clear_across + 2)
    wire = cKDTree(np.vstack([points for span in spans for points in span.wire_points()]))
    keep &= wire.query(plants[:, :3], distance_upper_bound=1.2)[0] > 1.2
    # Beside McBride a thinner wire that was never fitted hangs about 3.3 m under the three.
    if lower:
        keep &= wire.query(plants[:, :3] + [0, 0, lower], distance_upper_bound=1.2)[0] > 1.2
    plants, height = plants[keep], height[keep]
    low = plants[:, :2].min(0)
    column = ((plants[:, :2] - low) / CELL).astype(int)
    surface = np.zeros(column.max(0) + 1)
    np.maximum.at(surface, (column[:, 0], column[:, 1]), height)
    smooth = gaussian_filter(surface, 1)
    peak = np.zeros(surface.shape, bool)
    # Taller trees have wider crowns, so a peak has to be the highest within 0.8 m and a twentieth of its height.
    for tall in range(4, 60, 4):
        reach = int(np.ceil((0.8 + 0.05 * (tall + 2)) / CELL))
        disc = np.hypot(*np.mgrid[-reach : reach + 1, -reach : reach + 1]) <= reach
        band = (smooth >= tall) & (smooth < tall + 4)
        peak |= band & (smooth == maximum_filter(smooth, footprint=disc))
    index = cKDTree(plants[:, :2])
    tops = []
    for x, y in np.argwhere(peak) * CELL + low + CELL / 2:
        around = plants[index.query_ball_point((x, y), 1)]
        if not len(around):
            continue
        top = around[around[:, 2].argmax()]
        base = float(ground(top[None, :2])[0])
        # A crown has returns through it. A stray return, a bird or a wire has not.
        under = plants[index.query_ball_point(top[:2], 1.25), 2]
        slices = np.unique(np.floor(top[2] - under[(under <= top[2]) & (under > top[2] - 5)]))
        if top[2] - base >= LEAST and len(slices) >= 3:
            tops.append((top[0], top[1], base, top[2] - base))
    tops = np.unique(np.array(tops), axis=0)
    return tops, plants, height


def strip_edges(span, plants, height):
    """Metres out to where trees over 5 m begin to cover half the ground, each 10 m along, left then right."""
    x, y = span.local(plants[:, :2])
    out = []
    for side in (-1, 1):
        row = []
        for start in np.arange(0, span.length, BIN):
            here = (x >= start) & (x < start + BIN) & (y * side > 0) & (y * side < SIDE) & (height >= LEAST)
            cells = np.unique(np.column_stack(((x[here] - start) // 1, (y[here] * side) // 1)).astype(int), axis=0)
            cover = np.bincount(cells[:, 1], minlength=SIDE)[:SIDE] / BIN if len(cells) else np.zeros(SIDE)
            window = np.convolve(cover, np.ones(5) / 5, "valid")
            hit = np.flatnonzero((window >= 0.5) & (cover[: len(window)] > 0))
            row.append(float(hit[0]) if len(hit) else np.nan)
        # One gap or one leaning crown does not move the edge: take the middle of five readings.
        row = np.array(row)
        smooth = []
        for i in range(len(row)):
            near = row[max(0, i - 2) : i + 3]
            smooth.append(int(np.nanmedian(near)) if np.isfinite(near).sum() * 2 > len(near) else None)
        out.append(smooth)
    return out


def build(cache: Path) -> None:
    places = {}
    for name, points, fitted, frame in lines():
        tile = Path(TILES[name]).name
        print(name, tile, flush=True)
        cloud, supports, to_scan = returns(cache / tile, points)
        earth = cloud[cloud[:, 3] == 2]
        near = cKDTree(earth[:, :2])

        def ground(xy):
            distance, at = near.query(xy, k=6)
            weight = 1 / (distance + 0.1)
            return (earth[at, 2] * weight).sum(1) / weight.sum(1)

        spans = [Span(a, b, wires, frame[2], cloud) for a, b, wires in zip(supports, supports[1:], fitted)]
        tops, plants, height = treetops(cloud, ground, supports, spans, frame)
        # The nearest point of any wire to each tree's base, and the span it is on.
        distances, ends = [], []
        for span in spans:
            wires = np.vstack(list(span.wire_points()))
            distance, at = cKDTree(wires).query(np.column_stack((tops[:, :2], tops[:, 2])))
            distances.append(distance)
            count = len(wires) // len(span.wires)
            ends.append(np.where(at % count == 0, -1, np.where(at % count == count - 1, 1, 0)))
        distances, ends = np.array(distances), np.array(ends)
        own = distances.argmin(0)
        end = ends[own, np.arange(len(own))]
        # Past the first or the last support the trees stand beside a span that was not fitted.
        beside = ~((own == 0) & (end == -1) | (own == len(spans) - 1) & (end == 1))
        rows = []
        for i, span in enumerate(spans):
            x, y = span.local(tops[:, :2])
            mine = (own == i) & beside & (np.abs(y) < SIDE)
            edges = strip_edges(span, plants, height)
            print(f"  span {i + 1}: {mine.sum()} trees, tallest {tops[mine, 3].max(initial=0):.1f} m")
            if mine.any() and tops[mine, 3].max() + KEEP + max(abs(w[0]) for w in span.wires) > SIDE:
                raise ValueError("Read a wider strip: a tree this tall could stand outside it")
            trees = []
            short = np.where(mine, distances.min(0) - tops[:, 3], np.inf)
            # The one that comes closest is always written, so a span with none can say how far short it falls.
            listed = (short <= KEEP) | ((short == short.min()) & mine)
            for j in np.flatnonzero(listed):
                lng, lat = to_scan.transform(*tops[j, :2], direction="INVERSE")
                edge = edges[int(y[j] > 0)][min(len(edges[0]) - 1, max(0, int(x[j] // BIN)))]
                # Drawn from 6 m behind the tree to past the wire and where its tip would lie.
                wires = np.vstack(list(span.wire_points()))
                to = wires[((wires - tops[j, :3]) ** 2).sum(1).argmin(), :2] - tops[j, :2]
                far = float(np.hypot(*to))
                past = max(far + 10, tops[j, 3] + 4)
                heights = ground(tops[j, :2] + np.outer(np.arange(-6, past + 3, 3) / far, to))
                # The highest plant in each metre of that section, 1.5 m either side of it.
                offset = plants[:, :2] - tops[j, :2]
                along, across = offset @ to / far, offset @ [to[1], -to[0]] / far
                inside = (np.abs(across) < 1.5) & (along >= -6.5) & (along < past) & (height > 0.3)
                crowns = np.full(int(past + 7), -np.inf)
                place = np.minimum(np.round(along[inside] + 6).astype(int), len(crowns) - 1)
                np.maximum.at(crowns, place, plants[inside, 2] - tops[j, 2])
                trees.append(
                    [
                        round(lng, 6),
                        round(lat, 6),
                        *(round(float(v), 1) for v in (x[j], y[j], tops[j, 2], tops[j, 3])),
                        None if edge is None else int(abs(y[j]) >= edge),
                        [round(float(v - tops[j, 2]), 1) for v in heights],
                        [round(float(v), 1) if np.isfinite(v) else None for v in crowns],
                    ]
                )
            rows.append(
                dict(
                    length=round(span.length, 1),
                    wires=[[round(float(v), 2) for v in wire] for wire in span.wires],
                    seen=int(mine.sum()),
                    tallest=round(float(tops[mine, 3].max(initial=0)), 1),
                    edges=edges,
                    trees=sorted(trees, key=lambda tree: tree[2]),
                )
            )
            print(f"          {len(trees)} written")
        places[name] = dict(tile=tile, side=SIDE, spans=rows)
    OUT.write_text(json.dumps(places, separators=(",", ":"), allow_nan=False) + "\n")
    print(OUT.name, OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["fetch", "build"])
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    dict(fetch=fetch, build=build)[args.step](args.cache)
