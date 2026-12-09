"""Which return FAIB's CHM took in each cell where ours differs, and what sets it apart (README.md,
"Closer to FAIB"). Run by `closer_job.py` on the VM.

    python3 -I trace_faib.py <tile.laz> <FAIB bem_chm.tif> <our run dir> <utm zone> <out.json>
        [--quantize 0.01] [--overlap keep|drop|chm] [--edge down|up] [--chm-drop-classes 2] [--sample 30000]

Only cells inside the tile's own extent and at least 30 m in from its edge are traced, where the
neighbours' returns cannot reach (the TIN's buffer is 20 m). The returns are read again here with
laspy, moved to BC Albers, rounded as the run rounded them, and given heights from a Delaunay TIN of
the ground returns in each 250 m block grown by 20 m, as the engine does; heights are rounded to the
centimetre, as `lasheight -replace_z` stores them. Each sampled cell is then put in one class:

- **ours_check_failed**: the highest height recomputed here is not the run's (the trace is unsure);
- **faib_lower, top_excluded**: FAIB's value is a return in the cell below our highest: the returns
  above it are ones FAIB left out (their attributes are counted);
- **faib_from_next_cell**: FAIB's value is a return of an adjacent cell lying within 1 cm of the
  shared edge (by side), i.e. FAIB put that return in this cell;
- **faib_higher, excluded_by_us**: FAIB's value is a return in the cell that the run dropped;
- **no_return_matches**: no return within 1.1 cm of FAIB's value nearby: its height differs (its
  ground, or its height rounding), with the nearest difference;
- **faib_only** / **ours_only**: one product has the cell and the other has not.

Prints one JSON line and writes the full counts to out.json.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from reproject import to_bc_albers  # noqa: E402

BLOCK = 250.0
BUFFER = 20.0
TOL = 0.011


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("laz", type=Path)
    ap.add_argument("ref")
    ap.add_argument("ours", type=Path)
    ap.add_argument("zone", type=int)
    ap.add_argument("out", type=Path)
    ap.add_argument("--quantize", type=float, default=0.0)
    ap.add_argument("--overlap", default="keep")
    ap.add_argument("--edge", default="down")
    ap.add_argument("--chm-drop-classes", default="")
    ap.add_argument("--one-only", action="store_true", help="sample the cells one product fills as well")
    ap.add_argument("--sample", type=int, default=30000)
    a = ap.parse_args()

    import laspy
    import rasterio
    from rasterio.features import rasterize
    from scipy.ndimage import binary_erosion
    from scipy.spatial import Delaunay
    from shapely.geometry import Polygon

    with rasterio.open(a.ref) as s:
        _, fchm = s.read().astype(np.float64)
        tr, h, w = s.transform, s.height, s.width
    x0, y1 = tr.c, tr.f
    ochm = np.fromfile(a.ours / "chm.f32", "<f4").reshape(h, w).astype(np.float64)

    # the tile's own extent on the grid, 30 m in
    with laspy.open(a.laz) as f:
        (lx0, ly0), (lx1, ly1) = f.header.mins[:2], f.header.maxs[:2]
        fmt = f.header.point_format.id
    t = np.linspace(0, 1, 200)
    bx = np.concatenate([lx0 + (lx1 - lx0) * t, np.full(200, lx1), lx1 - (lx1 - lx0) * t, np.full(200, lx0)])
    by = np.concatenate([np.full(200, ly0), ly0 + (ly1 - ly0) * t, np.full(200, ly1), ly1 - (ly1 - ly0) * t])
    ax, ay = to_bc_albers(np, bx, by, a.zone)
    inside = rasterize([(Polygon(zip(ax, ay)), 1)], out_shape=(h, w), transform=tr, fill=0).astype(bool)
    inside = binary_erosion(inside, iterations=30)

    o_has, f_has = ~np.isnan(ochm), ~np.isnan(fchm)
    one_only = inside & (o_has != f_has)
    differ = inside & o_has & f_has & (np.abs(ochm - fchm) >= 0.005)
    if a.one_only:
        differ |= one_only
    rows, cols = np.nonzero(differ)
    rng = np.random.default_rng(1)
    if len(rows) > a.sample:
        k = rng.choice(len(rows), a.sample, replace=False)
        rows, cols = rows[k], cols[k]
    want = np.zeros((h, w), bool)
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            want[np.clip(rows + dr, 0, h - 1), np.clip(cols + dc, 0, w - 1)] = True
    # the blocks (250 m from the grid's corner) holding sampled cells, grown by the buffer
    blocks = {(int(c // BLOCK), int(r // BLOCK)) for r, c in zip(rows, cols)}

    # read every return: keep the ground (for the TINs) and the returns in wanted cells
    keep = {k: [] for k in ("x", "y", "z", "cls", "over", "held", "synth", "key", "ret", "nret", "chan", "src", "angle", "user")}
    gx, gy, gz = [], [], []
    with laspy.open(a.laz) as f:
        for p in f.chunk_iterator(5_000_000):
            x, y = to_bc_albers(np, np.asarray(p.x, np.float64), np.asarray(p.y, np.float64), a.zone)
            if a.quantize > 0:
                x, y = np.round(x / a.quantize) * a.quantize, np.round(y / a.quantize) * a.quantize
            z = np.asarray(p.z, np.float64)
            cls = np.asarray(p.classification, np.int16)
            if fmt >= 6:
                over = np.asarray(p.overlap, bool) | (cls == 12)
                held = np.asarray(p.withheld, bool)
                synth, key = np.asarray(p.synthetic, bool), np.asarray(p.key_point, bool)
                chan = np.asarray(p.scanner_channel, np.int16)
                angle = np.asarray(p.scan_angle, np.float64) * 0.006
            else:
                over = cls == 12
                held = np.asarray(p.withheld, bool)
                synth, key = np.asarray(p.synthetic, bool), np.asarray(p.key_point, bool)
                chan = np.zeros(len(cls), np.int16)
                angle = np.asarray(p.scan_angle_rank, np.float64)
            noise = (cls == 7) | (cls == 18)
            g = (cls == 2) & ~held & ~noise
            if a.overlap in ("1", "drop"):  # dropped altogether, ground included
                g &= ~over
            gx.append(x[g]); gy.append(y[g]); gz.append(z[g])
            col = np.floor((x - x0)).astype(np.int64)
            down = (y1 - y)
            row = (np.ceil(down) - 1 if a.edge == "up" else np.floor(down)).astype(np.int64)
            ok = (col >= 0) & (col < w) & (row >= 0) & (row < h) & ~noise
            ok[ok] = want[row[ok], col[ok]]
            for name, v in (("x", x), ("y", y), ("z", z), ("cls", cls), ("over", over), ("held", held), ("synth", synth), ("key", key),
                            ("ret", np.asarray(p.return_number)), ("nret", np.asarray(p.number_of_returns)), ("chan", chan),
                            ("src", np.asarray(p.point_source_id)), ("angle", angle), ("user", np.asarray(p.user_data))):
                keep[name].append(np.asarray(v)[ok])
    P = {k: np.concatenate(v) for k, v in keep.items()}
    gx, gy, gz = np.concatenate(gx), np.concatenate(gy), np.concatenate(gz)

    # heights from each block's TIN
    hgt = np.full(len(P["x"]), np.nan)
    bcol = np.floor((P["x"] - x0) / BLOCK).astype(np.int64)
    brow = np.floor((y1 - P["y"]) / BLOCK).astype(np.int64)
    for (bc, br) in blocks:
        bx0, bx1 = x0 + bc * BLOCK, x0 + (bc + 1) * BLOCK
        byt, byb = y1 - br * BLOCK, y1 - (br + 1) * BLOCK
        gsel = (gx >= bx0 - BUFFER) & (gx < bx1 + BUFFER) & (gy > byb - BUFFER) & (gy <= byt + BUFFER)
        psel = np.nonzero((bcol == bc) & (brow == br))[0]
        if gsel.sum() < 3 or len(psel) == 0:
            continue
        # local coordinates, as the engine's chunks
        G = np.c_[gx[gsel] - bx0, gy[gsel] - byt]
        tri = Delaunay(G)
        q = np.c_[P["x"][psel] - bx0, P["y"][psel] - byt]
        s = tri.find_simplex(q)
        okq = s >= 0
        T = tri.transform[s[okq]]
        bary = np.einsum("ijk,ik->ij", T[:, :2], q[okq] - T[:, 2])
        lam = np.c_[bary, 1 - bary.sum(1)]
        zg = (gz[gsel][tri.simplices[s[okq]]] * lam).sum(1)
        hgt[psel[okq]] = P["z"][psel[okq]] - zg
    hgt = np.round(np.maximum(hgt, 0.0), 2)
    hgt[hgt > 80] = np.nan

    pc = np.floor(P["x"] - x0).astype(np.int64)
    down = y1 - P["y"]
    pr = (np.ceil(down) - 1 if a.edge == "up" else np.floor(down)).astype(np.int64)
    dropped = P["held"].copy()
    if a.overlap in ("1", "drop", "chm"):
        dropped |= P["over"]
    if a.chm_drop_classes:
        dropped |= np.isin(P["cls"], [int(c) for c in a.chm_drop_classes.split(",")])
    order = np.lexsort((pc, pr))
    keys = pr[order] * w + pc[order]
    uniq, first = np.unique(keys, return_index=True)
    last = np.r_[first[1:], len(keys)]
    span = dict(zip(uniq.tolist(), zip(first.tolist(), last.tolist())))

    def in_cell(r, c):
        s = span.get(int(r) * w + int(c))
        return order[s[0]:s[1]] if s else np.zeros(0, np.int64)

    def attrs(ix, tag, counter):
        for i in ix:
            counter[f"{tag}.class={int(P['cls'][i])}"] += 1
            counter[f"{tag}.overlap={int(P['over'][i])}"] += 1
            counter[f"{tag}.withheld={int(P['held'][i])}"] += 1
            counter[f"{tag}.synthetic={int(P['synth'][i])}"] += 1
            counter[f"{tag}.keypoint={int(P['key'][i])}"] += 1
            counter[f"{tag}.return={int(P['ret'][i])}/{int(P['nret'][i])}"] += 1
            counter[f"{tag}.channel={int(P['chan'][i])}"] += 1
            counter[f"{tag}.abs_angle_over_20={int(abs(P['angle'][i]) > 20)}"] += 1

    kinds = Counter()
    att = Counter()
    sides = Counter()
    nearest = []
    gaps = []
    for r, c in zip(rows, cols):
        f, o = fchm[r, c], ochm[r, c]
        ix = in_cell(r, c)
        ix = ix[~np.isnan(hgt[ix])]
        used = ix[~dropped[ix]]
        if np.isnan(f):
            kinds["ours_only"] += 1
            attrs(used, "ours_only", att)
            continue
        if np.isnan(o):
            kinds["faib_only"] += 1
            kinds["faib_only.returns_in_cell" if len(ix) else "faib_only.no_returns_in_cell"] += 1
            attrs(ix, "faib_only_cell", att)
            continue
        mine = hgt[used].max() if len(used) else np.nan
        if not (abs(mine - o) < 0.006):
            kinds["ours_check_failed"] += 1
            continue
        if f < o and np.any(np.abs(hgt[used] - f) < TOL):
            kinds["faib_lower.top_excluded"] += 1
            above = used[hgt[used] > f + TOL]
            top = used[np.argmax(hgt[used])]
            dx, dy = (P["x"][top] - x0) % 1.0, (y1 - P["y"][top]) % 1.0
            on_col = min(dx, 1 - dx) < 0.005
            on_row = min(dy, 1 - dy) < 0.005
            kinds["faib_lower.top_on_" + ("both_edges" if on_col and on_row else "column_edge" if on_col else "row_edge" if on_row else "no_edge")] += 1
            gaps.append(float(o - f))
            attrs(above, "excluded_by_faib", att)
            attrs(used, "cell_all", att)
            continue
        if f > o and np.any(np.abs(hgt[ix[dropped[ix]]] - f) < TOL):
            kinds["faib_higher.excluded_by_us"] += 1
            attrs(ix[dropped[ix] & (np.abs(hgt[ix] - f) < TOL)], "kept_by_faib", att)
            continue
        hit = None
        for dr, dc, side in ((-1, 0, "above"), (1, 0, "below"), (0, -1, "left"), (0, 1, "right")):
            jx = in_cell(r + dr, c + dc)
            jx = jx[~np.isnan(hgt[jx]) & ~dropped[jx]]
            if not len(jx):
                continue
            # within 1 cm of the shared edge
            if side == "above":
                near = np.abs((y1 - P["y"][jx]) - r) <= 0.0101
            elif side == "below":
                near = np.abs((y1 - P["y"][jx]) - (r + 1)) <= 0.0101
            elif side == "left":
                near = np.abs((P["x"][jx] - x0) - c) <= 0.0101
            else:
                near = np.abs((P["x"][jx] - x0) - (c + 1)) <= 0.0101
            if np.any(near & (np.abs(hgt[jx] - f) < TOL)):
                hit = side
                break
        if hit:
            kinds["faib_from_next_cell"] += 1
            sides[hit] += 1
            continue
        kinds["no_return_matches"] += 1
        if len(used):
            nearest.append(float(np.min(np.abs(hgt[used] - f))))
            kinds["no_return_matches.faib_" + ("higher" if f > o else "lower")] += 1

    n = np.array(nearest)
    res = {
        "sampled_cells": int(len(rows)),
        "differing_cells_inside_30m": int(differ.sum()),
        "one_only_cells_inside_30m": {"ours": int((one_only & o_has).sum()), "faib": int((one_only & f_has).sum())},
        "kinds": dict(kinds),
        "next_cell_sides": dict(sides),
        "no_match_nearest_m": {q: round(float(np.quantile(n, v)), 3) for q, v in (("p25", 0.25), ("p50", 0.5), ("p75", 0.75), ("p90", 0.9))} if len(n) else None,
        "faib_lower_gap_m": {q: round(float(np.quantile(gaps, v)), 3) for q, v in (("p25", 0.25), ("p50", 0.5), ("p75", 0.75), ("p90", 0.9))} if gaps else None,
        "attributes": dict(att),
        "point_format": int(fmt),
    }
    a.out.write_text(json.dumps(res, indent=1))
    print(json.dumps({k: res[k] for k in ("sampled_cells", "differing_cells_inside_30m", "one_only_cells_inside_30m", "kinds", "next_cell_sides", "no_match_nearest_m", "faib_lower_gap_m")}))


if __name__ == "__main__":
    main()
