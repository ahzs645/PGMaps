"""Reproduce a blind crown-interior check and a separate FAIB position comparison."""

import argparse
import base64
import gzip
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from inventory_points import decode, point_files
import rasterio
import shapefile
import shapely
from pyproj import Transformer
from scipy import ndimage as ndi
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist
from skimage.morphology import h_maxima
from skimage.segmentation import watershed

from faib_products import crowns
from crown_grid import raster_method
from export_regional import check_source
from process import SOURCE_SHA

# Offsets from the SW corner of 7-25, radius and minimum return height in m.
# Chosen from unlabeled plan views and a relief map of the upper envelope.
# Preserve this set when adding models. Only interiors, no presumed stems.
INTERIORS = [
    (4.6, 16.6, 1.85, 23),
    (8.0, 15.8, 1.45, 23),
    (11.45, 18.5, 1.9, 23),
    (3.2, 21.6, 2.1, 23),
    (7.25, 21.2, 1.45, 23),
    (11.35, 24, 2.4, 23),
    (1.8, 26.6, 1.55, 23),
    (7.55, 27, 1.75, 23),
    (9, 34, 2.85, 24),
    (19, 23, 2.1, 21),
    (26.3, 20, 2.65, 20),
    (31.4, 29.5, 2.35, 20),
    (26.8, 35.6, 2.6, 21),
    (47.35, 35.5, 1.9, 21),
    (41.3, 7.6, 2, 20),
]

INVENTORY = Path(__file__).resolve().parents[2] / "src/pages/dev-lidar/inventory"
UTM = Transformer.from_crs(4326, 3157, always_xy=True)
ALBERS = Transformer.from_crs(3157, 3153, always_xy=True)
BACK = Transformer.from_crs(3153, 3157, always_xy=True)


def agreement(ref, pred, radius):
    # Maximize match count before minimizing distance. One row per tree.
    dist = cdist(ref[:, :2], pred[:, :2])
    i, j = linear_sum_assignment(
        np.where(dist <= radius, dist, radius * (len(ref) + 1) + 1)
    )
    keep = dist[i, j] <= radius
    i, j = i[keep], j[keep]
    return dict(
        matches=len(i),
        ref=len(ref),
        pred=len(pred),
        error_m=float(np.abs(ref[i, 2] - pred[j, 2]).sum()),
        distance_m=float(dist[i, j].sum()),
    )


def combine(rows):
    common = sum(x["matches"] for x in rows)
    a, b = [sum(x[k] for x in rows) for k in ("ref", "pred")]
    return dict(
        matched=common,
        reference=a,
        detections=b,
        f1=round(2 * common / (a + b), 4) if a + b else None,
        height_mae=(
            round(sum(r["error_m"] for r in rows) / common, 3) if common else None
        ),
        distance=(
            round(sum(r["distance_m"] for r in rows) / common, 3) if common else None
        ),
    )


def interior_labels(x, y, h, marks):
    out = np.full(len(h), -1, dtype=int)
    for i, (cx, cy, r, minimum) in enumerate(marks):
        mask = ((x - cx) ** 2 + (y - cy) ** 2 < r * r) & (h >= minimum)
        if mask.sum() >= 10:
            if (out[mask] >= 0).any():
                raise ValueError("Overlapping reference interiors")
            out[mask] = i
    return out


def prominent(x, y, h, prominence):
    # High-support summits on a 25 cm envelope built from raw returns.
    z = np.zeros((200, 200))
    np.maximum.at(
        z, ((y * 4).astype(int).clip(0, 199), (x * 4).astype(int).clip(0, 199)), h
    )
    z = ndi.gaussian_filter(ndi.maximum_filter(z, 3), 1.5)
    markers, n = ndi.label(h_maxima(z, prominence) & (z > 8))
    chosen = []
    for r, c in sorted(
        ndi.maximum_position(z, markers, range(1, n + 1)) if n else [],
        key=lambda p: -z[p],
    ):
        a, b = (c + 0.5) / 4, (r + 0.5) / 4
        if min(a, b, 50 - a, 50 - b) >= 2 and all(
            (a - u) ** 2 + (b - v) ** 2 >= 9 for u, v, _, _ in chosen
        ):
            chosen.append((a, b, 1.5, z[r, c] - 4))
    return interior_labels(x, y, h, chosen)


def isolation(ref, pred):
    """One-to-one IoU on marked returns. Unassigned points lower recall."""
    marked = ref >= 0
    keys, ri = np.unique(ref[marked], return_inverse=True)
    valid = pred[marked] >= 0
    ids, ci = np.unique(pred[marked][valid], return_inverse=True)
    M = np.zeros((len(keys), len(ids)), int)
    np.add.at(M, (ri[valid], ci), 1)
    sizes = np.bincount(ri)[:, None]
    iou = M / (sizes + M.sum(axis=0) - M)
    i, j = linear_sum_assignment(-iou)
    scores = np.zeros(len(keys))
    scores[i] = iou[i, j]
    substantial = M >= sizes * 0.2
    return dict(
        marked=int(marked.sum()),
        anchors=len(keys),
        assigned=int(valid.sum()),
        iou_sum=float(scores.sum()),
        resolved=int((scores >= 0.5).sum()),
        splits=int((substantial.sum(axis=1) > 1).sum()),
        merges=int((substantial.sum(axis=0) > 1).sum()),
        missed=int((substantial.sum(axis=1) == 0).sum()),
    )


def pool(rows):
    a = {k: sum(r[k] for r in rows) for k in rows[0]}
    a["iou"] = round(a.pop("iou_sum") / a["anchors"], 4) if a["anchors"] else None
    return a


def get_points(key, data):
    saved = decode(point_files(INVENTORY / "points")[key].read_bytes())
    if saved["chunk"] != key:
        raise ValueError("Wrong core point labels")
    for attr in ["source_sha256", "run_id"]:
        if saved[attr] != data[attr]:
            raise ValueError("Stale core point labels")
    return np.array(saved["points"])


def saved_methods(data, key, p):
    for method in data["methods"]:
        name = method["id"]
        feats = [
            f
            for f in data["crowns"]["features"]
            if f["properties"]["chunk"] == key and f["properties"]["method"] == name
        ]
        props = [f["properties"] for f in feats]
        coords = np.array(
            [(*UTM.transform(t["lon"], t["lat"]), t["height_m"]) for t in props]
        ).reshape(-1, 3)
        col = {"sat": 5, "forainet": 6, "fora-fixed": 9, "fora-variable": 10}.get(name)
        if col:
            labels = p[:, col].astype(int)
            labels[~np.isin(labels, [t["label"] for t in props])] = -1
        else:
            labels = np.full(len(p), -1, int)
            lon, lat = p[:, :2].T
            for f in feats:
                g = shapely.geometry.shape(f["geometry"])
                l, b, r, t = g.bounds
                idx = np.flatnonzero(
                    (lon >= l) & (lon <= r) & (lat >= b) & (lat <= t) & (p[:, 3] >= 2)
                )
                labels[idx[shapely.contains_xy(g, lon[idx], lat[idx])]] = f[
                    "properties"
                ]["label"]
        yield name, coords, labels


def timed(fn):
    out = fn()
    times = []
    for _ in range(31):
        start = perf_counter()
        fn()
        times.append((perf_counter() - start) * 1000)
    return out, round(float(np.median(times)), 4)


def candidates(labels, tops, inside):
    good = inside(tops) & (tops[:, 2] >= 5)
    return tops[good], np.where(np.isin(labels, np.flatnonzero(good) + 1), labels, -1)


def render(path, x, y, h, models, marks):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Circle

    names = [
        "Height from original returns",
        "SegmentAnyTree",
        "ForAINet",
        "ForestTools · fine",
        "ForestTools · reference",
        "ForestTools · coarse",
        "FORA · fixed",
        "FORA · variable",
        "PGMaps · raw",
        "PGMaps · mean",
        "PGMaps · wide",
        "FAIB-style peaks + PGMaps",
    ]
    fig, axes = plt.subplots(3, 4, figsize=(15, 13.3), facecolor="#f6f8f7")
    order = np.argsort(h)
    order = order[h[order] >= 2]
    rng = np.random.default_rng(725)
    for k, ax in enumerate(axes.flat):
        ax.set_aspect("equal")
        ax.set_facecolor("#101d29")
        ax.set_xlim(0, 50)
        ax.set_ylim(0, 50)
        ax.set_xticks([])
        ax.set_yticks([])
        ax.set_title(
            names[k], loc="left", fontsize=11, fontweight="bold", color="#153334"
        )
        if k:
            xy, labels = list(models.values())[k - 1]
            by_id = np.unique(labels[labels >= 0])
            colors = plt.cm.turbo(rng.permutation(np.linspace(0.09, 0.93, len(by_id))))
            col = labels[order]
            c = np.zeros((len(col), 4))
            c[:] = (0.29, 0.33, 0.4, 1)
            c[col >= 0] = colors[np.searchsorted(by_id, col[col >= 0])]
            ax.scatter(x[order], y[order], s=1.5, c=c, lw=0)
            m = pool([isolation(marks, labels)])
            ax.set_xlabel(
                f'{len(xy)} peaks    ·    {m["resolved"]}/15 isolated    ·    {m["iou"]:.3f} IoU',
                fontsize=10,
            )
        else:
            ax.scatter(
                x[order],
                y[order],
                s=1.5,
                c=h[order],
                cmap="viridis",
                vmin=10,
                vmax=30,
                lw=0,
            )
            ax.set_xlabel("Yellow ≥30 m    ·    purple ≤10 m", fontsize=10)
        for a, b, r, _ in INTERIORS:
            ax.add_patch(
                Circle((a, b), r, facecolor="none", edgecolor="white", lw=0.72)
            )
    fig.suptitle(
        "Tree isolation    /    Block 7-25     •     50 × 50 m     •     113,727 returns",
        x=0.035,
        ha="left",
        fontsize=19,
        fontweight="bold",
        color="#133932",
    )
    fig.text(
        0.035,
        0.94,
        "White rings mark 15 independently reviewed crown interiors. Colours separate instances within each panel. Grey returns are unassigned.",
        fontsize=11,
    )
    fig.text(
        0.035,
        0.016,
        "Plan view of returns ≥2 m, highest on top. Scores use the marked upper returns only. A one-to-one overlap of at least 0.50 counts as isolated. No surveyed stems.",
        fontsize=10,
    )
    fig.tight_layout(rect=[0.015, 0.032, 0.99, 0.924], h_pad=2.7, w_pad=1.5)
    fig.savefig(path, dpi=145)
    plt.close(fig)


def surveyed(path, cores):
    import csv

    plots = {}
    seen = set()
    with path.open() as f:
        for row in csv.DictReader(f):
            key = row["chunk"]
            if (
                key not in cores
                or not row["tree_id"].strip()
                or (key, row["tree_id"]) in seen
            ):
                raise ValueError("Invalid survey core or duplicate tree")
            seen.add((key, row["tree_id"]))
            x, y, h = map(float, (row["easting"], row["northing"], row["height_m"]))
            a, b, _ = cores[key]
            if not (a <= x < a + 50 and b <= y < b + 50 and np.isfinite(h) and h >= 5):
                raise ValueError(
                    "Survey requires trees >=5 m in the declared EPSG:3157 core"
                )
            plots.setdefault(key, []).append((x, y, h))
    if not plots:
        raise ValueError("No survey measurements")
    return {k: np.array(rows) for k, rows in plots.items()}


def run(native, sheet, output, plot=None, field=None, export=None, html=None):
    check_source(sheet)
    data = json.loads((INVENTORY / "inventory.generated.json").read_bytes())
    summary = json.loads((native / "summary.json").read_bytes())
    if summary["source_sha256"] != SOURCE_SHA or data["source_sha256"] != SOURCE_SHA:
        raise ValueError("Regional, native and inventory sources must match")
    if export:
        from experimental_crowns import CrownExport

        extra = CrownExport(
            data, native, sheet, INVENTORY.parent / "volume/vri.generated.json"
        )
    cores = {}
    with rasterio.open(native / "height-1m.tif") as ds:
        for f in data["support"]["features"]:
            key = f["properties"]["id"]
            a, b = np.round(UTM.transform(*f["geometry"]["coordinates"][0][0])).astype(
                int
            )
            win = rasterio.windows.from_bounds(
                a - 16, b - 16, a + 66, b + 66, ds.transform
            )
            z = ds.read(1, window=win, masked=True, boundless=True).filled(np.nan)
            core = z[16:-16, 16:-16]
            if np.isfinite(core).sum() >= 2375 and (core >= 5).sum() >= 750:
                cores[key] = (a, b, z)
    choice = sorted(cores)[int(data["source_sha256"][:16], 16) % len(cores)]
    if choice != "7-25":
        raise ValueError("New inventory needs a fresh blind review")
    with shapefile.Reader(str(sheet / "treetops.shp")) as reader:
        albers = np.array(
            [(*s.shape.points[0], s.record[0]) for s in reader.iterShapeRecords()]
        )
    utm = np.column_stack([*BACK.transform(*albers[:, :2].T), albers[:, 2]])
    plots = surveyed(field, cores) if field else {}
    result = {}
    for key, (a, b, z) in cores.items():
        p = get_points(key, data)
        x, y = UTM.transform(*p[:, :2].T)
        dx, dy = x - a, y - b
        h = p[:, 3]
        inside = (
            lambda q: (q[:, 0] >= a)
            & (q[:, 0] < a + 50)
            & (q[:, 1] >= b)
            & (q[:, 1] < b + 50)
        )
        models = {name: (xy, lbl) for name, xy, lbl in saved_methods(data, key, p)}
        times = {}
        for mode in ["raw", "mean", "wide"]:
            name = "pg-" + mode
            (r, c, grid), ms = timed(lambda: raster_method(z, mode))
            i = (66 - np.round(dy, 2)).astype(int)
            j = (16 + np.round(dx, 2)).astype(int)
            models[name] = candidates(
                grid[i, j], np.c_[a - 16 + c + 0.5, b + 66 - r - 0.5, z[r, c]], inside
            )
            times[name] = ms
            if export:
                extra.add(
                    key,
                    name,
                    grid,
                    rasterio.transform.from_origin(a - 16, b + 66, 1, 1),
                    3157,
                    np.c_[a - 16 + c + 0.5, b + 66 - r - 0.5, z[r, c]],
                    inside,
                    a,
                    b,
                )
        # Exact clipped regional peaks. The subsequent watershed is PGMaps only.
        with rasterio.open(sheet / "bem_chm.tif") as ds:
            col, row = (~ds.transform) * ALBERS.transform(a + 25, b + 25)
            win = rasterio.windows.Window(int(col) - 50, int(row) - 50, 101, 101)
            bem, chm = ds.read(window=win, boundless=True)
            tr = ds.window_transform(win)
        i, j = rasterio.transform.rowcol(tr, *albers[:, :2].T)
        local = (i >= 0) & (i < 101) & (j >= 0) & (j < 101)
        markers = np.zeros(chm.shape, np.int32)
        markers[i[local], j[local]] = np.arange(1, local.sum() + 1)
        _, times["faib-peaks"] = timed(lambda: crowns(bem, chm))
        grid, times["watershed-only"] = timed(
            lambda: watershed(-chm, markers, mask=chm >= 2)
        )
        ii, jj = rasterio.transform.rowcol(tr, *ALBERS.transform(x, y))
        models["faib-watershed"] = candidates(grid[ii, jj], utm[local], inside)
        if export:
            extra.add(key, "faib-watershed", grid, tr, 3153, utm[local], inside, a, b)
        ref = models["faib-watershed"][0]
        if len(ref) != int((inside(utm) & (utm[:, 2] >= 5)).sum()):
            raise ValueError("Window missing treetops")
        checks = {str(v): prominent(dx, dy, h, v) for v in (1, 1.5, 2, 3)}
        if key == choice:
            checks["blind"] = interior_labels(dx, dy, h, INTERIORS)
            blind = checks["blind"]
            sensitivity = {}
            for skip in np.unique(blind[blind >= 0]):
                masked = np.where(blind == skip, -1, blind)
                for name, (_, labels) in models.items():
                    score = pool([isolation(masked, labels)])["iou"]
                    sensitivity.setdefault(name, []).append(score)
            if html:
                columns = np.column_stack(
                    (
                        dx * 100,
                        dy * 100,
                        h * 100,
                        *(labels for xy, labels in models.values()),
                    )
                )
                if np.abs(columns).max() > 32767:
                    raise ValueError("Point columns require a wider type")
                ordered = np.rint(columns[np.argsort(h)]).astype("<i2")
                binary = base64.b64encode(
                    gzip.compress(ordered.tobytes(), mtime=0)
                ).decode()
            if plot:
                render(plot, dx, dy, h, models, checks["blind"])
        result[key] = dict(
            returns=len(p),
            cover=float((z[16:-16, 16:-16] >= 5).mean()),
            timing_ms=times,
            methods={},
        )
        for name, (xy, labels) in models.items():
            row = {str(r): agreement(ref, xy, r) for r in (2, 5)}
            if key in plots:
                row["field"] = agreement(plots[key], xy, 2)
            row["isolation"] = {k: isolation(v, labels) for k, v in checks.items()}
            result[key]["methods"][name] = row
    summary = {}
    for label, keys in [("draw", [choice]), ("pooled", list(cores))]:
        summary[label] = {}
        for name in models:
            rows = [result[k]["methods"][name] for k in keys]
            agg = {r: combine([q[r] for q in rows]) for r in ("2", "5")}
            agg["isolation"] = {
                v: pool([r["isolation"][v] for r in rows])
                for v in rows[0]["isolation"]
                if v != "blind" or label == "draw"
            }
            field_rows = [r["field"] for r in rows if "field" in r]
            if field_rows:
                agg["field_2m"] = combine(field_rows)
            summary[label][name] = agg
    if html:
        template = Path(__file__).with_name("isolation_review.html").read_text()
        payload = json.dumps(
            dict(binary=binary, marks=INTERIORS, stats=summary["draw"]), allow_nan=False
        )
        html.write_text(template.replace("__DATA__", payload))
    if export:
        extra.save(export)
    output.write_text(
        json.dumps(
            dict(
                source=data["source_sha256"],
                run=data["run_id"],
                draw=choice,
                leave_one_interior_out=sensitivity,
                cores={
                    k: {x: y for x, y in v.items() if x != "methods"}
                    for k, v in result.items()
                },
                summary=summary,
            ),
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("native", "sheet", "output", "plot", "field", "export", "html"):
        parser.add_argument(
            "--" + name, type=Path, required=name in ("native", "sheet", "output")
        )
    run(**vars(parser.parse_args()))
