"""Compare each engine's canopy height models with lidR's, cell for cell, and tabulate their speed.

Reads only results already downloaded (`run_on_colab.sh` and `run_engines_on_colab.sh`), so it runs
anywhere:

    python compare_engines.py <results dir>

lidR is the reference because it is the published implementation of every method here. A cell
counts as agreeing when both hold a height; a cell one engine fills and the other leaves empty is
counted apart, never as a difference of zero. Writes <results>/engines/compare.json and
<results>/engines/<site>_engines.png.
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import Resampling, reproject

PAIRS = {
    # engine product -> lidR product it is measured against
    "p2r_1m": "p2r_1m",
    "p2r_050": "p2r_050",
    "p2r_050_sub": "p2r_050_sub",
    "radius_050": "p2r_050_sub",
    "tin_050": "tin_050",
    "pitfree_050": "pitfree_050",
    "dsm_050": "pitfree_050",
}
PREFIX = {"pdal": "pdal", "whitebox": "wbt", "gpu": "gpu", "lasr": "lasr"}


def placed(crs) -> bool:
    """A CRS that locates the grid on the earth."""
    return crs is not None and (crs.is_projected or crs.is_geographic)


def read_on(ref_path: Path, path: Path) -> tuple[np.ndarray, np.ndarray, bool]:
    """Both rasters on the reference grid; `moved` says whether the engine's grid had to be resampled."""
    with rasterio.open(ref_path) as ref, rasterio.open(path) as src:
        a = ref.read(1).astype(np.float32)
        if ref.nodata is not None and not np.isnan(ref.nodata):
            a[a == ref.nodata] = np.nan
        res = ref.transform.a
        rt, st = ref.transform, src.transform
        dc = (st.c - rt.c) / res
        dr = (rt.f - st.f) / res
        # a direct copy needs the same CRS and the same affine terms apart from the origin, which
        # must sit a whole number of cells away
        # WhiteboxTools writes no CRS (it reads as an unnamed engineering CRS): taken as the
        # reference's and recorded as "no crs"
        no_crs = not (placed(src.crs) and placed(ref.crs))
        src_crs = ref.crs if no_crs else src.crs
        same_res = (no_crs or src.crs == ref.crs) and all(abs(getattr(st, k) - getattr(rt, k)) < 1e-9 for k in "abde")
        if same_res and abs(dc - round(dc)) < 1e-6 and abs(dr - round(dr)) < 1e-6:
            b = np.full(a.shape, np.nan, np.float32)
            s = src.read(1).astype(np.float32)
            c0, r0 = int(round(dc)), int(round(dr))
            rs, cs = max(0, r0), max(0, c0)
            re, ce = min(a.shape[0], r0 + s.shape[0]), min(a.shape[1], c0 + s.shape[1])
            if re > rs and ce > cs:
                b[rs:re, cs:ce] = s[rs - r0 : re - r0, cs - c0 : ce - c0]
            moved = "no crs" if no_crs else False
        else:
            b = np.full(a.shape, np.nan, np.float32)
            reproject(src.read(1).astype(np.float32), b, src_transform=src.transform, src_crs=src_crs,
                      dst_transform=ref.transform, dst_crs=ref.crs, resampling=Resampling.nearest,
                      src_nodata=np.nan, dst_nodata=np.nan)
            moved = "no crs, resampled" if no_crs else True
        if src.nodata is not None and not np.isnan(src.nodata):
            b[b == src.nodata] = np.nan
    return a, b, moved


def agreement(ref: np.ndarray, eng: np.ndarray) -> dict:
    has_r, has_e = ~np.isnan(ref), ~np.isnan(eng)
    both = has_r & has_e
    union = int((has_r | has_e).sum())
    out = {
        "both": int(both.sum()),
        "only_lidr_share": round(float((has_r & ~has_e).sum()) / union, 4) if union else None,
        "only_engine_share": round(float((has_e & ~has_r).sum()) / union, 4) if union else None,
    }
    d = (eng - ref)[both]
    if d.size == 0:
        return out
    a = np.abs(d)
    x, y = ref[both], eng[both]
    r = float(np.corrcoef(x, y)[0, 1]) if x.std() > 0 and y.std() > 0 else None
    out.update({
        "bias_m": round(float(d.mean()), 3),
        "mae_m": round(float(a.mean()), 3),
        "rmse_m": round(float(np.sqrt((d**2).mean())), 3),
        "p99_abs_m": round(float(np.percentile(a, 99)), 3),
        "exact": round(float((a == 0).mean()), 4),
        "within_1cm": round(float((a <= 0.01).mean()), 4),
        "within_10cm": round(float((a <= 0.1).mean()), 4),
        "within_50cm": round(float((a <= 0.5).mean()), 4),
        "r": None if r is None else round(r, 4),
    })
    return out


def figure(site: str, lidr_layers: Path, engine_dirs: dict, out: Path):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    rows = ["p2r_050", "pitfree_050"]
    cols = [("lidR", None)] + [(e, d) for e, d in engine_dirs.items()]
    fig, axes = plt.subplots(len(rows), len(cols), figsize=(2.6 * len(cols), 2.8 * len(rows)), squeeze=False)
    for i, product in enumerate(rows):
        ref_path = lidr_layers / f"lidar_{product}.tif"
        if not ref_path.exists():
            continue
        with rasterio.open(ref_path) as ref:
            h, w = ref.shape
        # a 150 m window from the middle of the tile, 300 cells at 0.5 m
        r0, c0, n = h // 2 - 150, w // 2 - 150, 300
        for j, (engine, d) in enumerate(cols):
            ax = axes[i][j]
            ax.set_xticks([]), ax.set_yticks([])
            if d is None:
                data = rasterio.open(ref_path).read(1)
            else:
                path = d / f"{PREFIX[engine]}_{product}.tif"
                if not path.exists():
                    ax.set_title(f"{engine}\n(no {product})", fontsize=8)
                    continue
                data = read_on(ref_path, path)[1]
            ax.imshow(data[r0 : r0 + n, c0 : c0 + n], vmin=0, vmax=35, cmap="viridis", interpolation="nearest")
            ax.set_title(f"{engine}\n{product}", fontsize=8)
    fig.suptitle(f"{site}: 150 m window, heights 0–35 m", fontsize=9)
    fig.tight_layout()
    fig.savefig(out, dpi=110)
    plt.close(fig)


def main(results: Path):
    engines_dir = results / "engines"
    report = {}
    for site_dir in sorted(p for p in results.iterdir() if (p / "layers").is_dir()):
        site = site_dir.name
        layers = site_dir / "layers"
        summary = json.loads((site_dir / "summary.json").read_text()) if (site_dir / "summary.json").exists() else {}
        lidr_speed = summary.get("speed", {})
        entry = {
            "lidr": {
                "wall_s": lidr_speed.get("lidr_s"),
                "timings_s": summary.get("lidr", {}).get("timings_s"),
                "points": lidr_speed.get("points"),
            },
            "engines": {},
        }
        engine_dirs = {}
        for engine, prefix in PREFIX.items():
            d = engines_dir / f"{engine}_{site}"
            if not (d / "record.json").exists():
                continue
            record = json.loads((d / "record.json").read_text())
            engine_dirs[engine] = d
            products = {}
            for product, against in PAIRS.items():
                path = d / f"{prefix}_{product}.tif"
                ref_path = layers / f"lidar_{against}.tif"
                if not path.exists() or not ref_path.exists():
                    continue
                ref, eng, moved = read_on(ref_path, path)
                products[product] = {"against_lidr": against, "resampled": moved, **agreement(ref, eng)}
            entry["engines"][engine] = {
                "wall_s": record.get("run", {}).get("wall_s"),
                "peak_tree_rss_mb": record.get("run", {}).get("peak_tree_rss_mb", record.get("run", {}).get("peak_rss_mb")),
                "peak_gpu_mb": record.get("run", {}).get("peak_gpu_mb"),
                "status": record.get("status", "ok" if record.get("run", {}).get("returncode") == 0 else "failed"),
                "returncode": record.get("run", {}).get("returncode"),
                "timings_s": record.get("engine_info", {}).get("timings_s"),
                "version": record.get("engine_info", {}).get("version"),
                "vm": record.get("vm"),
                "products": products,
            }
        report[site] = entry
        if engine_dirs:
            figure(site, layers, engine_dirs, engines_dir / f"{site}_engines.png")
    (engines_dir / "compare.json").write_text(json.dumps(report, indent=1))
    for site, entry in report.items():
        print(f"\n## {site}: whole runs (each library's own product set, so not one method's time)")
        print("| library | wall s | peak tree MB | peak GPU MB | status |")
        print(f"| lidR | {entry['lidr']['wall_s']} | | | |")
        for engine, e in entry["engines"].items():
            print(f"| {engine} | {e['wall_s']} | {e.get('peak_tree_rss_mb')} | {e.get('peak_gpu_mb')} | {e.get('status')} |")
        print(f"\n## {site}: agreement with lidR, cell for cell")
        print("| library | product | vs lidR | bias m | MAE m | exact | ≤10 cm | only lidR | only library |")
        for engine, e in entry["engines"].items():
            for product, q in e["products"].items():
                print(f"| {engine} | {product} | {q['against_lidr']}{' (resampled)' if q['resampled'] else ''} | "
                      f"{q.get('bias_m')} | {q.get('mae_m')} | {q.get('exact')} | {q.get('within_10cm')} | "
                      f"{q.get('only_lidr_share')} | {q.get('only_engine_share')} |")

if __name__ == "__main__":
    main(Path(sys.argv[1]))
