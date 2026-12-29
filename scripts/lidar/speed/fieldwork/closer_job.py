"""How close each change to the engine brings a tile's CHM and bare earth to FAIB's (README.md,
"Closer to FAIB"). Runs on a VM with `rs_tile` built; only figures come back.

    python3 closer_job.py OUT --centres 092L072444,094A072114 [--variants base,q,qo,qob] [--trace qob]

For each centre sheet: FAIB's finished sheets round it (its product index), the centre's LidarBC
file and those of the sheets whose grids touch its grid, FAIB's ZIP for each grid. Then the centre's
products made several ways (`VARIANTS`: each a set of the engine's switches, alone or with the
neighbours' 20 m borders), each compared with FAIB's on every cell of FAIB's grid:

- **same**: both have the cell, within 0.5 cm (the CHM) or 0.5 cm (the bare earth);
- **ours only** / **FAIB's only**: one has the cell and the other has not, split into cells inside
  the centre's own LidarBC tile (its header's extent moved to BC Albers) and outside it;
- the same figures on the inner cells (50 m in from the grid's edge), as the first field tests counted.

`--trace` names the variant whose remaining differences `trace_faib.py` follows return by return.
Writes OUT/<centre>.json and prints one line a variant.
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import os
import re
import sys
import time
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(1, str(HERE.parent))
import area_rs_job as ar  # noqa: E402
from reproject import to_bc_albers  # noqa: E402

WORK = Path("/content/closer")
BIN = os.environ.get("RS_TILE_BIN", ar.BIN)
# --albers alone (the exact formula): the 25 m lattice is within 2 µm, enough to move a return across
# a half-centimetre when positions are rounded to the centimetre
COMMON = "--albers"
Q = {"QUANTIZE": "0.01"}
O = {"DROP_OVERLAP": "drop"}
OC = {"DROP_OVERLAP": "chm"}
E = {"CELL_EDGE": "up"}
G = {"CHM_DROP_CLASSES": "2"}
LATTICE = "--albers-lattice 25"
N0 = {"NEIGHBOUR_CHM": "0"}
NOW = {"NOW": "1"}
VARIANTS = {
    # name: (switches, neighbours' borders[, extra arguments])
    "base": ({}, False),
    "q": (Q, False),
    "ql": (Q, False, LATTICE),  # rounded after the 25 m lattice, as the first field tests ran
    "o": (O, False),
    "qo": ({**Q, **O}, False),
    "qoc": ({**Q, **OC}, False),
    "qoe": ({**Q, **O, **E}, False),
    "qg": ({**Q, **G}, False),
    "qog": ({**Q, **O, **G}, False),
    "qoge": ({**Q, **O, **G, **E}, False),
    "b": ({}, True),
    "qogeb": ({**Q, **O, **G, **E}, True),
    "qogebn": ({**Q, **O, **G, **E, **N0}, True),  # the neighbours for the ground only
    "qoebn": ({**Q, **O, **E, **N0}, True),
    "now": (NOW, False),  # the engine's defaults (exact storage since 10 December 2026)
    "nowb": (NOW, True),
    # the same with the edges of the triangles each cell was read from, for the `-kill` sweep
    "nowe": ({**NOW, "EDGE_OUT": "1"}, False),
    # positions and elevations read back as the f32s the engine kept before 10 December 2026
    "nowf32": ({**NOW, "EXACT": "0"}, False),
    # heights read at each return's position as reprojected, rounded only to find its cell
    "nowra": ({**NOW, "ROUND_AFTER": "1"}, False),
    "nowrab": ({**NOW, "ROUND_AFTER": "1"}, True),
    # elevations rounded to the centimetre, as a copy reprojected at FAIB's 0.01 m scales stores them
    "nowz": ({**NOW, "QUANTIZE_Z": "0.01"}, False),
    "nowzb": ({**NOW, "QUANTIZE_Z": "0.01"}, True),
    # the TIN's positions as f32s of the whole coordinate, as a tool keeping absolute f32s would
    "nowf": ({**NOW, "TIN_F32_ABS": "1"}, False),
    # every reprojected position moved by a constant (millimetres east, north) before rounding
    **{f"nows{dx}_{dy}": ({**NOW, "ALBERS_SHIFT": f"{dx / 1000},{dy / 1000}"}, False)
       for dx, dy in ((0, 0.1), (0, 0.2), (0, 0.3), (0, 0.5), (0, 1), (0, -0.2), (0.2, 0), (-0.2, 0), (0.2, 0.2), (-0.2, 0.2),
                       (0, -0.05), (0, -0.1), (0, -0.15), (0, -0.25), (0, -0.3), (0, -0.4), (0, -0.5))},
    # the inverse UTM by Snyder's series rather than Krüger's, alone and with a further shift north (mm)
    "nowtm": ({**NOW, "TM": "snyder"}, False),
    **{f"nowtms{dy}": ({**NOW, "TM": "snyder", "ALBERS_SHIFT": f"0,{dy / 1000}"}, False) for dy in (-0.05, -0.1, -0.15)},
    # `lasheight -kill L` on the CHM, and the same rule on the bare earth
    **{f"nowk{L}": ({**NOW, "KILL_M": str(L)}, False) for L in (5, 10, 15, 20, 25, 30, 50, 100)},
    **{f"nowkb{L}": ({**NOW, "KILL_M": str(L), "BEM_KILL_M": str(L)}, False) for L in (5, 10, 15, 20, 25, 30, 50, 100)},
}

# the `-kill` lengths the edge rasters are swept over (metres)
SWEEP = (2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 250, 500)


# the engine's rules before 9 December 2026; each variant changes some of them
BEFORE = {"QUANTIZE": "0", "DROP_OVERLAP": "0", "CELL_EDGE": "down", "NEIGHBOUR_CHM": "1"}


def run(cmd: str, env: dict) -> dict:
    # `NOW=1`: the engine's own defaults with this variant's other switches, none of the earlier rules
    use = {k: v for k, v in env.items() if k != "NOW"} if env.get("NOW") else {**BEFORE, **env}
    full = " ".join(f"{k}={v}" for k, v in use.items()) + " " + cmd
    return json.loads(ar.sh(full).strip().splitlines()[-1])


def footprint(laz: Path, transform, shape) -> np.ndarray:
    """The tile's own extent (its header's box in UTM, moved to BC Albers) as a mask on FAIB's grid."""
    import laspy
    from rasterio.features import rasterize
    from shapely.geometry import Polygon

    with laspy.open(laz) as f:
        (x0, y0), (x1, y1) = f.header.mins[:2], f.header.maxs[:2]
    zone = int(re.search(r"utm(\d+)_", laz.name).group(1))
    t = np.linspace(0, 1, 200)
    xs = np.concatenate([x0 + (x1 - x0) * t, np.full(200, x1), x1 - (x1 - x0) * t, np.full(200, x0)])
    ys = np.concatenate([np.full(200, y0), y0 + (y1 - y0) * t, np.full(200, y1), y1 - (y1 - y0) * t])
    ax, ay = to_bc_albers(np, xs, ys, zone)
    return rasterize([(Polygon(zip(ax, ay)), 1)], out_shape=shape, transform=transform, fill=0).astype(bool)


def compare(ours: Path, ref: str, inside: np.ndarray) -> dict:
    import rasterio

    with rasterio.open(ref) as s:
        fbem, fchm = s.read().astype(np.float64)
        h, w = s.height, s.width
    inner = np.zeros((h, w), bool)
    inner[50:-50, 50:-50] = True
    out = {}
    for name, f, a in (("chm", fchm, np.fromfile(ours / "chm.f32", "<f4").reshape(h, w)), ("bem", fbem, np.fromfile(ours / "bem.f32", "<f4").reshape(h, w))):
        o_has, f_has = ~np.isnan(a), ~np.isnan(f)
        both = o_has & f_has
        same = both & (np.abs(a - f) < 0.005)
        filled = int((o_has | f_has).sum())
        out[name] = {
            "cells_filled_in_either": filled,
            "same_share_of_either": round(float(same.sum() / max(filled, 1)), 4),
            "same_share_of_both": round(float(same.sum() / max(both.sum(), 1)), 4),
            "same_inner": round(float((same & inner).sum() / max((both & inner).sum(), 1)), 4),
            "within_10cm_of_both": round(float((both & (np.abs(a - f) <= 0.10)).sum() / max(both.sum(), 1)), 4),
            "ours_only": {"inside_tile": int((o_has & ~f_has & inside).sum()), "outside_tile": int((o_has & ~f_has & ~inside).sum())},
            "faib_only": {"inside_tile": int((~o_has & f_has & inside).sum()), "outside_tile": int((~o_has & f_has & ~inside).sum())},
            "differ_inside_tile": int((both & ~same & inside).sum()),
            "differ_outside_tile": int((both & ~same & ~inside).sum()),
        }
        d = np.abs(a - f)[both]
        # how far apart the cells that differ are: a centimetre of rounding, or more
        out[name]["differ_by"] = {"1cm": int(((d >= 0.005) & (d < 0.015)).sum()), "1_10cm": int(((d >= 0.015) & (d <= 0.10)).sum()),
                                  "over_10cm": int((d > 0.10).sum())}
        if name == "bem":
            # FAIB's bare earth is stored to well under a millimetre, so its surface can be compared finer
            out[name]["within_mm"] = {str(t): round(float((d <= t / 1000).sum() / max(d.size, 1)), 4) for t in (0.01, 0.1, 0.5, 1, 2, 5)}
        edge_file = ours / f"{name}_edge.f32"
        if edge_file.exists():
            e = np.fromfile(edge_file, "<f4").reshape(h, w)
            sweep = {}
            for L in SWEEP:
                o_k = o_has & (e <= L)
                sweep[str(L)] = {"ours_only": int((o_k & ~f_has).sum()), "faib_only": int((~o_k & f_has).sum()),
                                 "ours_only_inside": int((o_k & ~f_has & inside).sum()), "faib_only_inside": int((~o_k & f_has & inside).sum()),
                                 "both": int((o_k & f_has).sum())}
            out[name]["kill_sweep"] = sweep
            # the edges of the cells only we fill and of those both fill
            for k, m in (("ours_only", o_has & ~f_has), ("both", both)):
                v = e[m & ~np.isnan(e)]
                out[name][f"edge_{k}_pct"] = {str(q): round(float(np.percentile(v, q)), 2) for q in (1, 5, 10, 25, 50, 75, 90, 95, 99)} if v.size else {}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--centres", required=True)
    ap.add_argument("--variants", default="base,q,o,qo,qoe,qog,qoge,b,qogeb,qogebn")
    ap.add_argument("--trace", default="none")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(exist_ok=True)
    ar.WORK = WORK
    for centre in a.centres.split(","):
        t0 = time.time()
        borders = any(VARIANTS[v][1] for v in a.variants.split(","))
        tiles = ar.choose(16 if borders else 1, centre)
        if not tiles or tiles[0]["sheet"] != centre:
            print(centre, "not among FAIB's finished sheets with a LidarBC file", flush=True)
            continue

        def get_grid(t):
            d = WORK / t["sheet"]
            d.mkdir(exist_ok=True)
            z = d / "faib.zip"
            ar.fetch(t["zip"], z)
            with zipfile.ZipFile(z) as zf:
                for name in zf.namelist():
                    if "bem_chm" in name and name.endswith(".tif"):
                        zf.extract(name, d)
                        t["ref"] = str(d / name)
            t["grid"] = ar.grid_of(t["ref"])
            t["dir"] = d
            return t

        with cf.ThreadPoolExecutor(16) as ex:
            tiles = [t for t in ex.map(get_grid, tiles) if "ref" in t]
        c = tiles[0]
        ns = [t for t in tiles[1:] if ar.touches(c["grid"], t["grid"])]
        by = {t["sheet"]: t for t in tiles}
        for t in ns:
            t["neighbours"] = [c["sheet"]]
        c["neighbours"] = [t["sheet"] for t in ns]

        def get_laz(t):
            t["path"] = t["dir"] / Path(t["laz"]).name
            ar.fetch(t["laz"], t["path"])
            return t

        if not borders:
            ns = []  # no variant reads the neighbours
        with cf.ThreadPoolExecutor(12) as ex:
            list(ex.map(get_laz, [c, *ns]))
        import rasterio

        with rasterio.open(c["ref"]) as s:
            inside = footprint(c["path"], s.transform, (s.height, s.width))
        g = ",".join(str(v) for v in c["grid"])
        summary = {"centre": centre, "neighbours": len(ns), "inside_tile_cells": int(inside.sum()), "variants": {}}
        for name in a.variants.split(","):
            env, borders, *extra = VARIANTS[name]
            args = f"{COMMON} {' '.join(extra)}"
            out = c["dir"] / name
            nb = ""
            if borders:
                for t in ns:
                    tg = ",".join(str(v) for v in t["grid"])
                    run(f"{BIN} {t['path']} {t['dir']}/rd {args} --grid {tg} --border-out {t['dir']}/{name}.border "
                        f"--border-boxes {ar.border_boxes(t, by)} --read-only", env)
                nb = "--neighbours " + ",".join(f"{t['dir']}/{name}.border" for t in ns)
            j = run(f"{BIN} {c['path']} {out} {args} --grid {g} {nb}", env)
            r = compare(out, c["ref"], inside)
            r["env"], r["borders"], r["total_s"] = env, borders, j["timings_s"]["total_s"]
            summary["variants"][name] = r
            print(centre, name, json.dumps({k: r["chm"][k] for k in ("same_share_of_both", "same_inner", "ours_only", "faib_only")}),
                  "bem", r["bem"]["same_share_of_both"], flush=True)
            if name != a.trace:
                for f in ("chm.f32", "bem.f32", "chm_edge.f32", "bem_edge.f32"):
                    (out / f).unlink(missing_ok=True)
            for t in ns:
                (t["dir"] / f"{name}.border").unlink(missing_ok=True)
        if a.trace in summary["variants"]:
            env = VARIANTS[a.trace][0]
            zone = re.search(r"utm(\d+)_", c["path"].name).group(1)
            try:
                tr = ar.sh(f"python3 -I {HERE / 'trace_faib.py'} {c['path']} {c['ref']} {c['dir'] / a.trace} {zone} {a.out / (centre + '_trace.json')}"
                           + (" --quantize 0.01 --overlap drop --edge up" if env.get("NOW") else
                            f" --quantize {env.get('QUANTIZE', 0)} --overlap {env.get('DROP_OVERLAP', 'keep')} --edge {env.get('CELL_EDGE', 'down')}")
                           + (f" --chm-drop-classes {env['CHM_DROP_CLASSES']}" if "CHM_DROP_CLASSES" in env else ""))
                summary["trace"] = json.loads(tr.strip().splitlines()[-1])
                print(centre, "trace", json.dumps(summary["trace"])[:3000], flush=True)
            except RuntimeError as e:
                print(centre, "trace failed", str(e)[-1500:], flush=True)
        summary["wall_s"] = round(time.time() - t0, 1)
        (a.out / f"{centre}.json").write_text(json.dumps(summary, indent=1))
        for t in [c, *ns]:
            t["path"].unlink(missing_ok=True)
    print("CLOSER DONE", flush=True)


if __name__ == "__main__":
    os.environ.setdefault("PYTHONUNBUFFERED", "1")
    main()
