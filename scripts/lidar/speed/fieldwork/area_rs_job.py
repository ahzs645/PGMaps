"""An area's products by the Rust engine, downloads included, with each tile decoded once and its
20 m border handed to the tiles next to it (README.md, tests 7, 9 and 10). Runs on a GPU VM with
`rs_tile` built; nothing comes back but timings and agreement figures.

    python3 area_rs_job.py OUT [--tiles 120] [--centre 093B062211] [--streams 4] [--ahead 10]
        [--reader-threads N] [--metrics] [--sequential 0]

1. **The area**: the `--tiles` sheets FAIB has finished nearest `--centre` (its product index), each
   joined to its LidarBC file by sheet and flight dates. FAIB's ZIPs are read for each sheet's grid
   and for the comparison.
2. **Three stages, overlapped**: downloads (`--streams` at once), a reader that decodes each tile
   once (`rs_tile --read-only`: its returns kept on disk, its border written) in raster order, and a
   worker that makes a tile's products (`rs_tile --returns`, `--gpu`, or every product with
   `--metrics`) as soon as its own returns and every neighbour's border are there. The reader runs at
   most `--ahead` tiles ahead of the worker; files are deleted as soon as nothing needs them.
3. **Against FAIB**: every tile's bare earth and CHM on all its cells (edges included, since the
   neighbours' borders are in) and on the interior.
4. `--sequential N` first runs N tiles the plain way (download, then one `rs_tile` on the LAZ alone),
   one after another, for the time of a run without overlap or borders; and the centre tile with its
   neighbours' LAZ read whole, against the same tile with their borders, for the cost of each and
   whether they agree.

Writes OUT/area.json (the summary) and OUT/tiles.jsonl (one line per tile).
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import io
import json
import re
import subprocess
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

BIN = "/content/pipe/rs_tile/target/release/rs_tile"
INDEX = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/4/query"
FAIB = "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution"
WORK = Path("/content/area_rs")


def sh(cmd: str) -> str:
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{cmd}\n{r.stdout[-800:]}\n{r.stderr[-1500:]}")
    return r.stdout


def lidarbc_files() -> dict:
    rows, offset = [], 0
    while True:
        data = {"f": "json", "where": "1=1", "outFields": "filename,s3Url", "returnGeometry": "false",
                "resultOffset": offset, "resultRecordCount": 1000, "orderByFields": "OBJECTID"}
        for attempt in range(6):  # the index answers 504 now and then
            try:
                with urllib.request.urlopen(urllib.request.Request(INDEX, data=urllib.parse.urlencode(data).encode()), timeout=300) as r:
                    feats = json.load(r).get("features", [])
                break
            except OSError:
                if attempt == 5:
                    raise
                time.sleep(10 * (attempt + 1))
        rows.extend(f["attributes"] for f in feats)
        if len(feats) < 1000:
            break
        offset += 1000
    return {r["filename"]: r["s3Url"] for r in rows if r.get("filename")}


def choose(n: int, centre: str):
    import geopandas as gpd

    raw = urllib.request.urlopen(f"{FAIB}/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip", timeout=600).read()
    d = WORK / "faib_index"
    zipfile.ZipFile(io.BytesIO(raw)).extractall(d)
    shp = next(d.rglob("*.shp"))
    idx = gpd.read_file(shp, columns=["map_tile", "status", "file"])  # never the staff fields
    idx = idx[idx.status == "faib_complete"].to_crs(3005)
    idx["mx"], idx["my"] = idx.geometry.centroid.x, idx.geometry.centroid.y
    c = idx[idx.map_tile == centre].iloc[0]
    idx["dist"] = np.hypot(idx.mx - c.mx, idx.my - c.my)
    files = lidarbc_files()
    chosen = []
    for _, row in idx.sort_values("dist").iterrows():
        m = re.findall(r"_(\d{8})_(\d{8})", row.file or "")
        if not m:
            continue
        dates = "_".join(m[0])
        s = row.map_tile.lower()
        laz = f"bc_{s[:7]}_{s[7]}_{s[8]}_{s[9]}"
        hit = [u for f, u in files.items() if f.startswith(laz) and dates in f]
        if hit:
            chosen.append({"sheet": row.map_tile, "laz": hit[0], "zip": f"{FAIB}/bc_{row.map_tile}_xli_bcalb_{dates}_FAIB.zip"})
        if len(chosen) == n:
            break
    return chosen


def fetch(url: str, path: Path):
    if not path.exists():
        tmp = path.with_suffix(".part")
        sh(f"curl -fsS --retry 3 -o {tmp} '{url}'")
        tmp.rename(path)
    return path.stat().st_size


def grid_of(tif):
    import rasterio

    with rasterio.open(tif) as g:
        return g.transform.c, g.transform.f, g.width, g.height


def touches(a, b, m=25.0):
    ax0, ay1, aw, ah = a
    bx0, by1, bw, bh = b
    return ax0 - m < bx0 + bw and bx0 - m < ax0 + aw and ay1 - ah - m < by1 and by1 - bh - m < ay1


def border_boxes(t, by, m=20.0) -> str:
    """Each neighbour's grid grown by its buffer: the part of this tile the neighbours read."""
    boxes = []
    for s in t["neighbours"]:
        x0, y1, w, h = by[s]["grid"]
        boxes.append(f"{x0 - m},{y1 - h - m},{x0 + w + m},{y1 + m}")
    return '"' + ";".join(boxes) + '"'


def compare(ours_dir: Path, ref) -> dict:
    import rasterio

    with rasterio.open(ref) as s:
        fbem, fchm = s.read().astype(np.float64)
        h, w = s.height, s.width
    bem = np.fromfile(ours_dir / "bem.f32", "<f4").reshape(h, w)
    chm = np.fromfile(ours_dir / "chm.f32", "<f4").reshape(h, w)
    inner = np.zeros((h, w), bool)
    inner[50:-50, 50:-50] = True

    def same(a, b, mask):
        both = mask & ~np.isnan(a) & ~np.isnan(b)
        return round(float((np.abs(a - b)[both] < 0.005).mean()), 4) if both.any() else None

    full = np.ones((h, w), bool)
    return {"chm_all": same(chm, fchm, full), "chm_interior": same(chm, fchm, inner), "bem_all": same(bem, fbem, full),
            "bem_interior": same(bem, fbem, inner), "filled_in_one_only": int((np.isnan(chm) != np.isnan(fchm)).sum())}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--tiles", type=int, default=120)
    ap.add_argument("--centre", default="093B062211")
    ap.add_argument("--streams", type=int, default=4)
    ap.add_argument("--ahead", type=int, default=10)
    ap.add_argument("--reader-threads", type=int, default=0)
    ap.add_argument("--metrics", action="store_true")
    ap.add_argument("--sequential", type=int, default=0)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(exist_ok=True)
    tiles = choose(a.tiles, a.centre)
    print("area", len(tiles), "tiles", flush=True)

    # FAIB's ZIPs first (small): each sheet's grid, and the comparison
    def zip_grid(t):
        d = WORK / t["sheet"]
        d.mkdir(exist_ok=True)
        z = d / "faib.zip"
        fetch(t["zip"], z)
        with zipfile.ZipFile(z) as zf:
            for name in zf.namelist():
                if "bem_chm" in name and name.endswith(".tif"):
                    zf.extract(name, d)
                    t["ref"] = str(d / name)
                if "_csm_" in name and name.endswith(".tif"):
                    zf.extract(name, d)
                    t["csm"] = str(d / name)
        z.unlink()
        t["grid"] = grid_of(t["ref"])
        t["dir"] = d

    with cf.ThreadPoolExecutor(16) as ex:
        list(ex.map(zip_grid, tiles))
    by = {t["sheet"]: t for t in tiles}
    for t in tiles:
        t["neighbours"] = [u["sheet"] for u in tiles if u is not t and touches(t["grid"], u["grid"])]
    # raster order: north to south, west to east, so a tile's neighbours are read close to it
    order = sorted(tiles, key=lambda t: (-round(t["grid"][1] / 500), t["grid"][0]))
    # the reader must reach a tile's last neighbour while the worker waits on the tile
    pos = {t["sheet"]: i for i, t in enumerate(order)}
    need = max(max([pos[s] for s in t["neighbours"]] + [i]) - i for i, t in enumerate(order)) + 2
    a.ahead = max(a.ahead, need)
    summary: dict = {"tiles": len(tiles), "returns": 0, "reader_ahead": a.ahead}
    machine = sh("nproc; nvidia-smi --query-gpu=name --format=csv,noheader; free -g | awk '/Mem/{print $2}'").split()
    summary["machine"] = {"vcpus": int(machine[0]), "gpu": " ".join(machine[1:-1]), "ram_gb": int(machine[-1])}
    common = "--albers --albers-lattice 25"

    if a.sequential:
        # the plain way: download, then the LAZ alone, one tile after another
        t0 = time.time()
        seq = []
        for t in order[: a.sequential]:
            laz = t["dir"] / Path(t["laz"]).name
            td = time.time()
            fetch(t["laz"], laz)
            dl = time.time() - td
            g = ",".join(str(v) for v in t["grid"])
            j = json.loads(sh(f"{BIN} {laz} {t['dir']}/alone {common} --grid {g} --gpu").strip().splitlines()[-1])
            seq.append({"sheet": t["sheet"], "download_s": round(dl, 2), "total_s": j["timings_s"]["total_s"], "returns": j["returns_kept"]})
            if t is not order[0]:
                laz.unlink()
        summary["sequential"] = {"tiles": len(seq), "wall_s": round(time.time() - t0, 1), "rows": seq}
        print("sequential", json.dumps(summary["sequential"]), flush=True)
        # the centre tile with its neighbours read whole, against their borders
        centre = max(order, key=lambda t: len(t["neighbours"]))
        ns = [by[s] for s in centre["neighbours"]]
        for t in [centre, *ns]:
            fetch(t["laz"], t["dir"] / Path(t["laz"]).name)
        g = ",".join(str(v) for v in centre["grid"])
        whole = json.loads(sh(f"{BIN} {centre['dir'] / Path(centre['laz']).name} {centre['dir']}/whole {common} --grid {g} --gpu "
                              f"--neighbours {','.join(str(t['dir'] / Path(t['laz']).name) for t in ns)}").strip().splitlines()[-1])
        reads = []
        for t in ns:
            tg = ",".join(str(v) for v in t["grid"])
            reads.append(json.loads(sh(f"{BIN} {t['dir'] / Path(t['laz']).name} {t['dir']}/rd {common} --grid {tg} --border-out {t['dir']}/b.border --border-boxes {border_boxes(t, by)} --read-only").strip().splitlines()[-1]))
        border = json.loads(sh(f"{BIN} {centre['dir'] / Path(centre['laz']).name} {centre['dir']}/border {common} --grid {g} --gpu "
                               f"--neighbours {','.join(str(t['dir'] / 'b.border') for t in ns)}").strip().splitlines()[-1])
        a_chm = np.fromfile(centre["dir"] / "whole" / "chm.f32", "<f4")
        b_chm = np.fromfile(centre["dir"] / "border" / "chm.f32", "<f4")
        a_bem = np.fromfile(centre["dir"] / "whole" / "bem.f32", "<f4")
        b_bem = np.fromfile(centre["dir"] / "border" / "bem.f32", "<f4")
        eq = lambda x, y: int(np.sum(~((np.isnan(x) & np.isnan(y)) | (x == y))))  # noqa: E731
        summary["borders"] = {
            "centre": centre["sheet"], "neighbours": len(ns),
            "whole_neighbours_s": whole["timings_s"]["total_s"], "neighbour_returns_whole": whole["neighbour_returns"],
            "border_s": border["timings_s"]["total_s"], "neighbour_returns_border": border["neighbour_returns"],
            "border_share_of_tile": [round(r["border_out"]["share_of_tile"], 4) for r in reads],
            "chm_cells_differ": eq(a_chm, b_chm), "bem_cells_differ": eq(a_bem, b_bem),
        }
        print("borders", json.dumps(summary["borders"]), flush=True)
        for t in [centre, *ns]:
            (t["dir"] / Path(t["laz"]).name).unlink(missing_ok=True)
            (t["dir"] / "b.border").unlink(missing_ok=True)

    # the overlapped run
    t_start = time.time()
    lock = threading.Lock()
    read_done: dict[str, float] = {}
    done: set[str] = set()
    events = {t["sheet"]: threading.Event() for t in tiles}
    rows = []
    download_bytes = [0]
    sem = threading.Semaphore(a.ahead)

    def download(t):
        sem.acquire()  # released when the worker has finished the tile
        laz = t["dir"] / Path(t["laz"]).name
        td = time.time()
        b = fetch(t["laz"], laz)
        with lock:
            download_bytes[0] += b
        t["download_s"] = round(time.time() - td, 2)
        return t

    def reader():
        threads = f"--threads {a.reader_threads}" if a.reader_threads else ""
        with cf.ThreadPoolExecutor(a.streams) as ex:
            for t in ex.map(download, order):
                laz = t["dir"] / Path(t["laz"]).name
                g = ",".join(str(v) for v in t["grid"])
                j = json.loads(sh(f"{BIN} {laz} {t['dir']}/read {common} --grid {g} --border-out {t['dir']}/b.border --border-boxes {border_boxes(t, by)} "
                                  f"--dump-returns {t['dir']}/r.ret --read-only {threads}").strip().splitlines()[-1])
                laz.unlink()
                t["read"] = j
                with lock:
                    read_done[t["sheet"]] = time.time() - t_start
                events[t["sheet"]].set()

    rt = threading.Thread(target=reader)
    rt.start()
    work_s = 0.0
    for t in order:
        for s in [t["sheet"], *t["neighbours"]]:
            events[s].wait()
        g = ",".join(str(v) for v in t["grid"])
        nb = ",".join(str(by[s]["dir"] / "b.border") for s in t["neighbours"])
        extra = f"--metrics --cells {','.join(str(v) for v in grid_of(t['csm']))}" if a.metrics else "--gpu"
        tw = time.time()
        j = json.loads(sh(f"{BIN} x {t['dir']}/out --returns {t['dir']}/r.ret --grid {g} {extra} " + (f"--neighbours {nb}" if nb else "")).strip().splitlines()[-1])
        work_s += time.time() - tw
        (t["dir"] / "r.ret").unlink()
        sem.release()
        done.add(t["sheet"])
        # a border is deleted once every tile that reads it is done
        for s in [t["sheet"], *t["neighbours"]]:
            if all(n in done for n in [s, *by[s]["neighbours"]]):
                (by[s]["dir"] / "b.border").unlink(missing_ok=True)
        c = compare(t["dir"] / "out", t["ref"])
        row = {"sheet": t["sheet"], "returns": t["read"]["returns_kept"], "neighbour_returns": j["neighbour_returns"],
               "download_s": t["download_s"], "read_s": t["read"]["timings_s"]["total_s"], "work_s": j["timings_s"]["total_s"],
               "border_share": round(t["read"]["border_out"]["share_of_tile"], 4), "done_at_s": round(time.time() - t_start, 1), **c}
        rows.append(row)
        with open(a.out / "tiles.jsonl", "a") as f:
            f.write(json.dumps(row) + "\n")
        for p in (t["dir"] / "out").glob("*.f32"):
            p.unlink()
        print("tile", json.dumps(row), flush=True)
    rt.join()
    wall = time.time() - t_start
    ret = sum(r["returns"] for r in rows)
    summary.update({
        "returns": ret, "download_gb": round(download_bytes[0] / 1e9, 1), "wall_s": round(wall, 1),
        "s_per_million_returns": round(wall / (ret / 1e6), 4), "worker_busy_s": round(work_s, 1),
        "sum_download_s": round(sum(r["download_s"] for r in rows), 1), "sum_read_s": round(sum(r["read_s"] for r in rows), 1),
        "sum_work_s": round(sum(r["work_s"] for r in rows), 1),
        "neighbour_returns_share": round(sum(r["neighbour_returns"] for r in rows) / ret, 4),
        "chm_identical_all_cells_median": float(np.median([r["chm_all"] for r in rows if r["chm_all"] is not None])),
        "chm_identical_interior_median": float(np.median([r["chm_interior"] for r in rows if r["chm_interior"] is not None])),
        "bem_identical_all_cells_median": float(np.median([r["bem_all"] for r in rows if r["bem_all"] is not None])),
        "metrics": a.metrics,
    })
    (a.out / "area.json").write_text(json.dumps(summary, indent=1))
    print("AREA DONE", json.dumps(summary), flush=True)


if __name__ == "__main__":
    main()
