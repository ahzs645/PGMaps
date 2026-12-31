"""Measure round 2's results (downloaded by `run_round2_on_colab.sh`); runs anywhere.

    python compare_round2.py <results>/round2

Reads <round2>/accuracy and <round2>/timing and writes <round2>/round2.json, the tables printed
here, and one figure a window (<round2>/figures/<window>.png).

On every window, measured over its 150 m core only (the 30 m buffer gives the triangulations their
context and is left out):

- A, same input: each library's product against lidR's product of the same name, cell for cell,
  and the libraries' TIN and pit-free against lidR's with `highest = FALSE` (the same points).
- B, whole pipelines: each library's own ground and canopy from the raw window. Its p2r against its
  own p2r in A is the ground's effect alone, because a highest-return raster of the same points
  differs only through the heights it was given.
- Surface structure for every product: missing cells, cells under 2 m (gap area), dips (a cell at
  least 2 m below the median of its eight neighbours where that median is 5 m or more: dips that
  kept a height, dips to 0 m and dips to no data counted apart), and treetops (local maxima of 4 m
  or more in a 3 x 3 window on a 3 x 3 mean, FAIB's rule) matched to lidR p2r's within 1.5 m.
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import Resampling, reproject
from scipy import ndimage

REF = "lidr"


def read(path: Path):
    with rasterio.open(path) as src:
        a = src.read(1).astype(np.float64)
        if src.nodata is not None and not np.isnan(src.nodata):
            a[a == src.nodata] = np.nan
        return a, src.transform, src.crs


def placed(crs) -> bool:
    """A CRS that locates the grid on the earth; WhiteboxTools' rasters read as an unnamed engineering CRS."""
    return crs is not None and (crs.is_projected or crs.is_geographic)


def on_grid(path: Path, ref_path: Path) -> tuple[np.ndarray, bool | str]:
    """The raster on the reference grid, and how it got there: False when it was already on it,
    True when it was resampled, "no crs" when it is the same grid but carries no CRS (WhiteboxTools
    writes none), which is taken as the reference's and recorded."""
    a, t, crs = read(path)
    r, rt, rcrs = read(ref_path)
    same_grid = all(abs(getattr(t, k) - getattr(rt, k)) < 1e-9 for k in "abcdef") and a.shape == r.shape
    if same_grid and crs == rcrs:
        return a, False
    if same_grid and not (placed(crs) and placed(rcrs)):
        return a, "no crs"
    if not (placed(crs) and placed(rcrs)):
        raise ValueError(f"{path.name}: no CRS and not on the reference grid; cannot place it")
    out = np.full(r.shape, np.nan)
    reproject(a, out, src_transform=t, src_crs=crs, dst_transform=rt, dst_crs=rcrs, resampling=Resampling.nearest,
              src_nodata=np.nan, dst_nodata=np.nan)
    return out, True


def core_slice(ref_path: Path, core):
    _, t, _ = read(ref_path)
    c0 = int(round((core[0] - t.c) / t.a)); c1 = int(round((core[2] - t.c) / t.a))
    r0 = int(round((t.f - core[3]) / -t.e)); r1 = int(round((t.f - core[1]) / -t.e))
    return slice(r0, r1), slice(c0, c1)


def agreement(ref, got) -> dict:
    hr, hg = ~np.isnan(ref), ~np.isnan(got)
    both = hr & hg
    union = int((hr | hg).sum())
    out = {"cells": int(ref.size), "both": int(both.sum()),
           "only_ref": int((hr & ~hg).sum()), "only_other": int((hg & ~hr).sum()), "union": union}
    if both.any():
        d = got[both] - ref[both]
        a = np.abs(d)
        out.update(bias_m=round(float(d.mean()), 3), mae_m=round(float(a.mean()), 3),
                   rmse_m=round(float(np.sqrt((d ** 2).mean())), 3), p99_abs_m=round(float(np.percentile(a, 99)), 3),
                   exact=round(float((a < 1e-3).mean()), 4), within_10cm=round(float((a <= 0.1).mean()), 4),
                   within_50cm=round(float((a <= 0.5).mean()), 4))
    return out


def structure(chm: np.ndarray, res: float) -> dict:
    missing = np.isnan(chm)
    filled = np.where(missing, 0.0, chm)
    # neighbours' median, ignoring no data
    stack = []
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            if dr or dc:
                stack.append(np.roll(np.roll(np.where(missing, np.nan, chm), dr, 0), dc, 1))
    with np.errstate(all="ignore"), __import__("warnings").catch_warnings():
        __import__("warnings").simplefilter("ignore", RuntimeWarning)
        med = np.nanmedian(np.stack(stack), axis=0)
    in_canopy = med >= 5
    dip = in_canopy & (missing | (filled <= med - 2))
    dip_kept = dip & ~missing & (filled > 0)
    dip_zero = dip & ~missing & (filled <= 0)
    dip_nodata = dip & missing
    sm = ndimage.uniform_filter(filled, 3)
    peaks = (sm == ndimage.maximum_filter(sm, 3)) & (sm >= 4) & ~missing
    gaps = ~missing & (chm < 2)
    labels, n = ndimage.label(gaps)
    return {
        "missing_share": round(float(missing.mean()), 4),
        "gap_share": round(float(gaps.mean()), 4),
        "gaps": int(n),
        "dips_per_ha_kept_height": round(float(dip_kept.sum()) / (chm.size * res * res / 1e4), 1),
        "dips_per_ha_to_zero": round(float(dip_zero.sum()) / (chm.size * res * res / 1e4), 1),
        "dips_per_ha_to_nodata": round(float(dip_nodata.sum()) / (chm.size * res * res / 1e4), 1),
        "treetops": int(peaks.sum()),
        "_peaks": np.argwhere(peaks),
        "mean_m": round(float(np.nanmean(chm)), 2) if (~missing).any() else None,
    }


def match_tops(a: np.ndarray, b: np.ndarray, res: float, within=1.5) -> dict:
    if not len(a) or not len(b):
        return {"matched": 0}
    from scipy.spatial import cKDTree

    d, _ = cKDTree(b * res).query(a * res, distance_upper_bound=within)
    m = int(np.isfinite(d).sum())
    return {"matched": m, "matched_share_of_ref": round(m / len(a), 3), "mean_offset_m": round(float(d[np.isfinite(d)].mean()), 3) if m else None}


def products(d: Path) -> dict:
    return {f.stem.split("_", 1)[1]: f for f in sorted(d.glob("*.tif")) if "_" in f.stem}


def window_report(wdir: Path, w: dict, timing_wdir: Path | None) -> dict:
    report = {"kind": w["kind"], "stats": w["stats"], "meta": w.get("meta"), "A": {}, "B": {}, "ground_effect": {}, "structure": {}}
    A = {e.name: products(e) for e in sorted((wdir / "A").iterdir())} if (wdir / "A").exists() else {}
    B = {e.name: products(e) for e in sorted((wdir / "B").iterdir())} if (wdir / "B").exists() else {}
    if timing_wdir is not None:
        for part, store in (("A", A), ("B", B)):
            g = timing_wdir / part / "gpu"
            if g.exists():
                store["gpu"] = products(g)
    ref = A.get(REF, {})
    if not ref:
        return report
    rows, cols = core_slice(ref["p2r_050"], w["core"])
    rows1, cols1 = core_slice(ref["p2r_1m"], w["core"])

    def crop(name, arr):
        return arr[rows1, cols1] if name.endswith("1m") else arr[rows, cols]

    ref_tops = None
    for engine, prods in A.items():
        for name, path in prods.items():
            target = name
            # lidR's own variants, against the base product they vary
            own = {"tin_050_hi": "tin_050", "pitfree_050_hi": "pitfree_050", "p2r_050_sub": "p2r_050",
                   "spikefree_050": "pitfree_050", "lspikefree_050": "pitfree_050"}
            if engine == REF:
                if name not in own:
                    continue
                target = own[name]
            if engine != REF and name in ("radius_050",):
                target = "p2r_050_sub"
            if engine != REF and name.startswith("dsm_050"):
                target = "pitfree_050"
            base = name.replace("_gputri", "")
            if engine != REF and base != name:
                target = base
            if target not in ref:
                continue
            got, moved = on_grid(path, ref[target])
            want, _, _ = read(ref[target])
            report["A"].setdefault(engine, {})[name] = {"vs_lidr": target, "resampled": moved, **agreement(crop(target, want), crop(target, got))}
        for name, path in prods.items():
            if name.endswith("_050") or name.endswith("_050_hi") or name.endswith("_gputri") or name.endswith("_sub"):
                arr, _ = on_grid(path, ref["p2r_050"])
                s = structure(arr[rows, cols], 0.5)
                if engine == REF and name == "p2r_050":
                    ref_tops = s["_peaks"]
                report["structure"].setdefault(engine, {})[name] = s
    for engine, items in report["structure"].items():
        for name, s in items.items():
            s.update({"treetops_vs_lidr_p2r": match_tops(ref_tops if ref_tops is not None else np.empty((0, 2)), s.pop("_peaks"), 0.5)})
    for engine, prods in B.items():
        for name in ("p2r_1m", "p2r_050", "pitfree_050", "tin_050"):
            if name in prods and name in ref:
                got, moved = on_grid(prods[name], ref[name])
                want, _, _ = read(ref[name])
                report["B"].setdefault(engine, {})[name] = {"resampled": moved, **agreement(crop(name, want), crop(name, got))}
        own = A.get(engine, {})
        if "p2r_1m" in prods and "p2r_1m" in own:
            got, _ = on_grid(prods["p2r_1m"], ref["p2r_1m"])
            mine, _ = on_grid(own["p2r_1m"], ref["p2r_1m"])
            report["ground_effect"][engine] = agreement(crop("p2r_1m", mine), crop("p2r_1m", got))
    return report


def figure(wdir: Path, w: dict, timing_wdir: Path | None, out: Path):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    A = {e.name: products(e) for e in sorted((wdir / "A").iterdir())} if (wdir / "A").exists() else {}
    if timing_wdir is not None and (timing_wdir / "A" / "gpu").exists():
        A["gpu"] = products(timing_wdir / "A" / "gpu")
    ref = A.get(REF, {})
    if "pitfree_050" not in ref:
        return
    rows, cols = core_slice(ref["p2r_050"], w["core"])
    show = [("lidr", "p2r_050"), ("lidr", "pitfree_050"), ("lidr", "pitfree_050_hi"), ("lidr", "spikefree_050"), ("lidr", "lspikefree_050"),
            ("lasr", "pitfree_050"), ("lasr", "lspikefree_050"), ("pdal", "pitfree_050"), ("whitebox", "pitfree_050"), ("gpu", "pitfree_050_gputri")]
    show = [(e, p) for e, p in show if p in A.get(e, {})]
    fig, axes = plt.subplots(2, len(show), figsize=(2.3 * len(show), 5.0), squeeze=False)
    base, _, _ = read(ref["pitfree_050"])
    base = base[rows, cols]
    for j, (engine, name) in enumerate(show):
        arr, _ = on_grid(A[engine][name], ref["p2r_050"])
        arr = arr[rows, cols]
        top, bottom = axes[0][j], axes[1][j]
        top.imshow(np.ma.masked_invalid(arr), vmin=0, vmax=35, cmap="viridis", interpolation="nearest")
        top.imshow(np.ma.masked_where(~np.isnan(arr), np.ones_like(arr)), cmap="Reds", vmin=0, vmax=1, alpha=0.9, interpolation="nearest")
        top.set_title(f"{engine}\n{name}", fontsize=7)
        bottom.imshow(arr - base, vmin=-5, vmax=5, cmap="RdBu_r", interpolation="nearest")
        bottom.set_title("minus lidR pit-free", fontsize=7)
        for ax in (top, bottom):
            ax.set_xticks([]), ax.set_yticks([])
    fig.suptitle(f"{w['name']} ({w['kind']}): 150 m core, heights 0–35 m (red: no data); differences ±5 m", fontsize=8)
    fig.tight_layout()
    fig.savefig(out, dpi=110)
    plt.close(fig)


def chunk_report(d: Path) -> dict:
    if not (d / "box.json").exists():
        return {}
    box = json.loads((d / "box.json").read_text())
    out = {}
    for prod in ("p2r_050", "pitfree_050"):
        whole_path = d / f"whole_{prod}.tif"
        if not whole_path.exists():
            continue
        whole, t, _ = read(whole_path)
        for f in sorted(d.glob(f"c*_{prod}.tif")):
            tag = f.stem.replace(f"_{prod}", "")
            size, shift = int(tag.split("_")[0][1:]), int(tag.split("_")[2][1:])
            got, _ = on_grid(f, whole_path)
            # cells within 5 m of an internal chunk boundary, against the rest
            xs = t.c + (np.arange(whole.shape[1]) + 0.5) * t.a
            ys = t.f + (np.arange(whole.shape[0]) + 0.5) * t.e
            gx = ((xs - box[0] - shift) % size); gy = ((ys - box[1] - shift) % size)
            near_x = np.minimum(gx, size - gx) <= 5
            near_y = np.minimum(gy, size - gy) <= 5
            strip = near_y[:, None] | near_x[None, :]
            out.setdefault(prod, {})[tag] = {"near_boundaries": agreement(whole[strip], got[strip]),
                                             "interior": agreement(whole[~strip], got[~strip])}
    return out


def density_report(d: Path) -> dict:
    out = {}
    for wdir in sorted(p for p in d.iterdir() if p.is_dir()) if d.exists() else []:
        stats = json.loads((wdir / "density.json").read_text()) if (wdir / "density.json").exists() else {}
        res = {"stats": stats}
        for prod in ("p2r_050", "pitfree_050", "spikefree_050", "lspikefree_050"):
            full = wdir / f"d100_{prod}.tif"
            if not full.exists():
                continue
            ref, _, _ = read(full)
            s_ref = structure(ref, 0.5)
            for p in (50, 25, 10):
                f = wdir / f"d{p:03d}_{prod}.tif"
                if f.exists():
                    got, _ = on_grid(f, full)
                    s = structure(got, 0.5)
                    res.setdefault(prod, {})[p] = {**agreement(ref, got), "missing_share": s["missing_share"],
                                                   "dips_per_ha": round(s["dips_per_ha_kept_height"] + s["dips_per_ha_to_zero"] + s["dips_per_ha_to_nodata"], 1),
                                                   "treetops": s["treetops"], "treetops_full": s_ref["treetops"],
                                                   **match_tops(s_ref["_peaks"], s["_peaks"], 0.5)}
        out[wdir.name] = res
    return out


def faib_report(d: Path) -> dict:
    out = {}
    for wdir in sorted(p for p in d.iterdir() if p.is_dir()) if d.exists() else []:
        a, b = wdir / "faib_chm_1m.tif", wdir / "lidr_p2r_1m_albers.tif"
        if a.exists() and b.exists():
            faib, _, _ = read(a)
            got, moved = on_grid(b, a)
            out[wdir.name] = {"resampled": moved, **agreement(faib, got)}
    return out


def strip(o):
    if isinstance(o, dict):
        return {str(k): strip(v) for k, v in o.items() if not str(k).startswith("_")}
    if isinstance(o, list):
        return [strip(v) for v in o]
    if isinstance(o, np.ndarray):
        return None
    if isinstance(o, (np.floating, float)) and not np.isfinite(o):
        return None
    if isinstance(o, np.generic):
        return o.item()
    return o


def main(root: Path):
    acc, tim = root / "accuracy", root / "timing"
    report = {"vm": {}, "fixture": {}, "windows": {}, "chunks": {}, "density": {}, "faib": {}, "timing": {}}
    for lane in (acc, tim):
        log = lane / "log.json"
        if log.exists():
            entries = json.loads(log.read_text())
            report["vm"][lane.name] = next((e for e in entries if e.get("step") == "vm"), None)
            report.setdefault("failures", {})[lane.name] = [e for e in entries if e.get("ok") is False]
        f = lane / "fixture" / "fixture_check.json"
        if f.exists():
            report["fixture"].update(json.loads(f.read_text()))
    wins = json.loads((acc / "windows.json").read_text()) if (acc / "windows.json").exists() else []
    (root / "figures").mkdir(exist_ok=True)
    for w in wins:
        wdir = acc / "windows" / w["name"]
        twdir = tim / "windows" / w["name"]
        report["windows"][w["name"]] = window_report(wdir, w, twdir if twdir.exists() else None)
        figure(wdir, w, twdir if twdir.exists() else None, root / "figures" / f"{w['name']}.png")
    report["chunks"] = chunk_report(acc / "chunks")
    report["density"] = density_report(acc / "density")
    report["faib"] = faib_report(acc / "faib")
    if (tim / "timing.json").exists():
        t = json.loads((tim / "timing.json").read_text())
        p2r = {}
        for r in t.get("p2r", []):
            p2r.setdefault(r["engine"], []).append(r)
        summary = {}
        for engine, runs in p2r.items():
            ok = [r for r in runs if r.get("returncode") == 0]
            walls = sorted(r["wall_s"] for r in ok)
            summary[engine] = {"runs": len(runs), "ok": len(ok), "wall_s": [r.get("wall_s") for r in runs],
                               "median_s": walls[len(walls) // 2] if walls else None,
                               "spread_s": round(walls[-1] - walls[0], 2) if walls else None,
                               "peak_tree_rss_mb": max((r.get("peak_tree_rss_mb") or 0) for r in runs),
                               "peak_gpu_mb": max((r.get("peak_gpu_mb") or 0) for r in runs),
                               "stages_s": next((r.get("stages_s") for r in ok if r.get("stages_s")), None)}
        report["timing"] = {"box": t.get("box"), "freeze_m": t.get("freeze_m"), "p2r": summary, "canopy": t.get("canopy")}
        # the first repeat's rasters, against lidR's
        ref = tim / "timing" / "p2r_lidr_0.tif"
        if ref.exists():
            for f in sorted((tim / "timing").glob("p2r_*_0.tif")):
                engine = f.stem[4:-2]
                if engine != "lidr":
                    try:
                        got, moved = on_grid(f, ref)
                    except ValueError as e:  # Whitebox: no CRS, grid anchored on the westernmost return
                        summary[engine]["vs_lidr"] = {"not_compared": str(e)}
                        continue
                    want, _, _ = read(ref)
                    summary[engine]["vs_lidr"] = {"resampled": moved, **agreement(want, got)}
    report = strip(report)
    (root / "round2.json").write_text(json.dumps(report, indent=1))
    print(json.dumps({k: (list(v) if isinstance(v, dict) else v) for k, v in report.items() if k != "vm"}, indent=1)[:3000])


if __name__ == "__main__":
    main(Path(sys.argv[1]))
