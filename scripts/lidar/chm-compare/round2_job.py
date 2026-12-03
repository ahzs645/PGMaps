"""Round 2 of the CHM comparison, on a Colab VM (started by `run_round2_on_colab.sh`).

    python round2_job.py accuracy lidr,lasr,pdal,whitebox     # a CPU VM
    python round2_job.py timing   lidr,lasr,pdal,whitebox,gpu # the T4 VM, every library in turn

accuracy, for the libraries named:
  fixture   each library's canopy step on the two fixtures (`fixture.py`), checked against the
            expected rasters;
  windows   four diagnostic windows a tile (`select_windows.py`); the shared input made once by lidR
            (`round2_lidr.R normalise`); every library's canopy step on it (comparison A), and every
            library's whole pipeline on the raw window (comparison B);
  chunks    lidR whole against chunked, on a 400 m box of the first tile (lidR only);
  density   lidR at 100, 50, 25 and 10 % of the pulses on two windows (lidR only);
  faib      lidR's p2r on FAIB's own BC Albers grid against FAIB's CHM, two windows of the second
            tile (lidR only).
timing, one library at a time, nothing else running:
  canopy    every library's canopy step on the whole first tile, normalised once by lidR (each
            script times each product);
  p2r       raw LAZ to p2r at 1 m (`p2r_matched.py`, `round2_lidr.R p2r`), three repeats in rotating
            order, each run's wall time, process-tree memory and GPU memory;
  then the GPU library's fixture and window products (the CPU VM has no GPU).
canopy-redo, on the T4 VM after timing: the whole-tile canopy step again for the libraries named,
  into timing_redo.json (`python round2_job.py canopy-redo lasr,gpu`).
lasr-redo, on the accuracy VM after it: lasR's fixture and window steps again (`python round2_job.py
  lasr-redo lasr`), after lasR 0.22 was found to accept LAStools-style filters silently and keep every
  point; the windows' shared inputs are reused.

Every step's failure is recorded and the job carries on. Results: /content/r2/out/<lane>.tar.gz.
"""

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path("/content/r2")
OUT = ROOT / "out"
WORK = ROOT / "work"
HERE = ROOT
SITES = json.loads((HERE / "sites.json").read_text())
FAIB_EPSG = 3005
THREADS = "2"
ENV = {**os.environ, "CHM_THREADS": THREADS, "OMP_NUM_THREADS": THREADS, "PATH": f"{ROOT}/pdalenv/bin:{os.environ['PATH']}"}
LOG = []


def note(**kw):
    LOG.append(kw)
    print(json.dumps(kw), flush=True)
    (OUT / "log.json").write_text(json.dumps(LOG, indent=1))


def sh(cmd, check=True, **kw) -> float:
    t0 = time.time()
    print("$ " + (cmd if isinstance(cmd, str) else " ".join(map(str, cmd))), flush=True)
    res = subprocess.run(cmd, shell=isinstance(cmd, str), capture_output=True, text=True, env=ENV, **kw)
    tail = (res.stdout + res.stderr).strip().splitlines()[-12:]
    if tail:
        print("\n".join(tail), flush=True)
    if check and res.returncode:
        raise RuntimeError(f"failed ({res.returncode}): {cmd if isinstance(cmd, str) else ' '.join(map(str, cmd))}\n" + "\n".join(tail))
    return round(time.time() - t0, 2)


def step(name, fn, *args):
    try:
        t = time.time()
        fn(*args)
        note(step=name, ok=True, s=round(time.time() - t, 1))
    except Exception as error:
        note(step=name, ok=False, error=str(error)[-1500:])


def setup(engines):
    marker = ROOT / ".ready"
    if marker.exists():
        return
    codename = subprocess.run(["lsb_release", "-cs"], capture_output=True, text=True).stdout.strip()
    # the job's own interpreter: on Colab `pip` and `python` are not the same Python
    sh(f"{sys.executable} -m pip install -q 'laspy[lazrs]' rasterio scipy psutil pyproj whitebox matplotlib")
    if "lidr" in engines or "lasr" in engines:
        sh(f"curl -fsSL https://raw.githubusercontent.com/eddelbuettel/r2u/master/inst/scripts/add_cranapt_{codename}.sh | bash >/dev/null"
           " && apt-get install -y -qq r-cran-lidr r-cran-terra r-cran-sf r-cran-jsonlite r-cran-future libgdal-dev libgeos-dev libproj-dev >/dev/null")
    if "lasr" in engines:
        sh("Rscript -e \"if (!requireNamespace('lasR', quietly=TRUE)) install.packages('lasR', repos='https://r-lidar.r-universe.dev', Ncpus=2)\"")
    if "pdal" in engines:
        sh(f"cd {ROOT} && curl -fsSL https://micro.mamba.pm/api/micromamba/linux-64/latest | tar -xj bin/micromamba"
           f" && {ROOT}/bin/micromamba create -y -q -p {ROOT}/pdalenv -c conda-forge pdal >/dev/null")
    if "whitebox" in engines:
        sh(f"{sys.executable} -c 'import whitebox; whitebox.WhiteboxTools().version()'")
    cpu = subprocess.run("grep -m1 'model name' /proc/cpuinfo", shell=True, capture_output=True, text=True).stdout.split(":")[-1].strip()
    gpu = subprocess.run("nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null", shell=True, capture_output=True, text=True).stdout.strip()
    versions = subprocess.run(
        "Rscript -e 'for (p in c(\"lidR\",\"lasR\")) if (requireNamespace(p, quietly=TRUE)) cat(p, as.character(packageVersion(p)), \"\\n\")' 2>/dev/null;"
        f" {ROOT}/pdalenv/bin/pdal --version 2>/dev/null | grep -o 'pdal [0-9.]*';"
        f" {sys.executable} -c 'import cupy; print(\"cupy\", cupy.__version__)' 2>/dev/null; {sys.executable} -c 'import whitebox; print(whitebox.WhiteboxTools().version().splitlines()[0])' 2>/dev/null",
        shell=True, capture_output=True, text=True).stdout
    info = {"cpu": cpu, "cpus": os.cpu_count(), "memory_gb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30, 1),
            "gpu": gpu or None, "versions": versions.strip().splitlines()}
    marker.write_text(json.dumps(info))


def laz_of(site) -> Path:
    d = WORK / site["id"]
    d.mkdir(parents=True, exist_ok=True)
    laz = d / Path(site["laz_url"]).name
    if not laz.exists():
        sh(f"curl -fsS -o '{laz}' '{site['laz_url']}'")
    return laz


def canopy(engine, las, out: Path, box, freeze):
    """One library's canopy step on a normalised LAS, its rasters on the box's grid."""
    out.mkdir(parents=True, exist_ok=True)
    b = [str(v) for v in box]
    py = sys.executable
    if engine == "lidr":
        sh(["Rscript", f"{HERE}/canopy_lidr.R", str(las), str(out), *b, str(freeze)])
    elif engine == "lasr":
        sh(["Rscript", f"{HERE}/canopy_lasr.R", str(las), str(out), str(freeze)])
        finish(out, "lasr", box, ["p2r_1m", "p2r_050", "tin_050", "spikefree_050", "lspikefree_050"])
    elif engine == "pdal":
        sh([py, f"{HERE}/canopy_pdal.py", str(las), str(out), *b])
        finish(out, "pdal", box, ["p2r_1m", "p2r_050", "radius_050", "tin_050"])
    elif engine == "whitebox":
        sh([py, f"{HERE}/canopy_whitebox.py", str(las), str(out)])
        finish(out, "wbt", box, ["p2r_1m", "p2r_050", "tin_050", "dsm_050"])
    elif engine == "gpu":
        sh([py, f"{HERE}/canopy_gpu.py", str(las), str(out), *b])


def finish(out: Path, prefix, box, products):
    sys.path.insert(0, str(HERE))
    from engine_common import finish as align

    work = out / {"lasr": "lasr_work", "pdal": "pdal_work", "wbt": "wbt_work"}[prefix]
    res = {p: (1.0 if p.endswith("1m") else 0.5) for p in products}
    layers = sorted(f.stem for f in work.glob("pf_*.tif"))
    origins = align(work, out, prefix, tuple(box), res, layers or None)
    (out / f"{prefix}_origins.json").write_text(json.dumps(origins, indent=1))
    shutil.rmtree(work)


def fixture(engines):
    d = ROOT / "fixture"
    sh([sys.executable, f"{HERE}/fixture.py", "make", str(d)])
    box = json.loads((d / "bounds.json").read_text())
    outs = OUT / "fixture"
    for engine in engines:
        for f in ("p2r", "tin"):
            step(f"fixture {engine} {f}", canopy, engine, d / f"fixture_{f}.las", outs / f"{engine}__{f}", box, 1.0)
    sh([sys.executable, f"{HERE}/fixture.py", "check", str(d), str(outs)], check=False)


def windows_for(site) -> list:
    path = WORK / f"{site['id']}_windows.json"
    if not path.exists():
        sh([sys.executable, f"{HERE}/select_windows.py", str(laz_of(site)), site["id"], str(path)])
    return json.loads(path.read_text())


def shared_window(site, w):
    """The raw crop and the shared normalised input of one window (made by lidR, once)."""
    d = WORK / "windows" / w["name"]
    d.mkdir(parents=True, exist_ok=True)
    raw, norm = d / "raw.laz", d / "norm.las"
    b = [str(v) for v in w["box"]]
    if not raw.exists():
        sh(["Rscript", f"{HERE}/round2_lidr.R", "crop", str(laz_of(site)), str(raw), *b])
    if not norm.exists():
        sh(["Rscript", f"{HERE}/round2_lidr.R", "normalise", str(raw), str(norm), *b])
    meta = d / "meta.json"
    if not meta.exists():
        import laspy
        import numpy as np

        las = laspy.read(norm)
        x, y = np.asarray(las.x), np.asarray(las.y)
        c = w["core"]
        first = (np.asarray(las.return_number) == 1) & (x >= c[0]) & (x < c[2]) & (y >= c[1]) & (y < c[3])
        area = (c[2] - c[0]) * (c[3] - c[1])
        spacing = (area / max(int(first.sum()), 1)) ** 0.5
        meta.write_text(json.dumps({"first_returns_per_m2": round(first.sum() / area, 2), "pulse_spacing_m": round(spacing, 3),
                                    "freeze_m": round(3 * spacing, 2), "points": int(len(x))}))
    return raw, norm, json.loads(meta.read_text())


def windows(engines):
    allw = []
    for site in SITES:
        for w in windows_for(site):
            allw.append(w)
            raw, norm, meta = shared_window(site, w)
            w["meta"] = meta
            for engine in engines:
                step(f"A {w['name']} {engine}", canopy, engine, norm, OUT / "windows" / w["name"] / "A" / engine, w["box"], meta["freeze_m"])
                step(f"B {w['name']} {engine}", whole_pipeline, engine, raw, OUT / "windows" / w["name"] / "B" / engine, w["box"])
    (OUT / "windows.json").write_text(json.dumps(allw, indent=1))


def whole_pipeline(engine, raw, out: Path, box):
    """Comparison B: the library's own ground and canopy from the raw window (the first round's scripts)."""
    out.mkdir(parents=True, exist_ok=True)
    b = [str(v) for v in box]
    py = sys.executable
    if engine == "lidr":
        sh(["Rscript", f"{HERE}/chm_lidr.R", str(raw), str(out)])
        for f in out.glob("*.tif"):
            f.rename(out / f"lidr_{f.name}")
    elif engine == "lasr":
        sh(["Rscript", f"{HERE}/engine_lasr.R", str(raw), str(out)])
        sys.path.insert(0, str(HERE))
        from engine_common import finish as align

        align(out / "lasr_work", out, "lasr", tuple(box), {"p2r_1m": 1.0, "p2r_050": 0.5, "tin_050": 0.5},
              [f"pf_{th:02d}" for th in (0, 2, 5, 10, 15, 20, 25, 30)])
        shutil.rmtree(out / "lasr_work")
    elif engine == "pdal":
        sh([py, f"{HERE}/engine_pdal.py", str(raw), str(out), *b])
    elif engine == "whitebox":
        sh([py, f"{HERE}/engine_whitebox.py", str(raw), str(out), *b])
    elif engine == "gpu":
        sh([py, f"{HERE}/engine_gpu.py", str(raw), str(out), *b])


def chunks():
    site = SITES[0]
    import laspy

    with laspy.open(laz_of(site)) as f:
        h = f.header
    cx, cy = round((h.x_min + h.x_max) / 2), round((h.y_min + h.y_max) / 2)
    box = [cx - 200, cy - 200, cx + 200, cy + 200]
    sh(["Rscript", f"{HERE}/round2_lidr.R", "chunks", str(laz_of(site)), str(OUT / "chunks"), *map(str, box)])
    (OUT / "chunks" / "box.json").write_text(json.dumps(box))


def density():
    site = SITES[0]
    for w in windows_for(site):
        if w["kind"] in ("dense", "edge"):
            raw, _, _ = shared_window(site, w)
            step(f"density {w['name']}", sh, ["Rscript", f"{HERE}/round2_lidr.R", "density", str(raw), str(OUT / "density" / w["name"]), *map(str, w["box"])])


def faib():
    site = next(s for s in SITES if s.get("faib_zip"))
    d = WORK / "faib"
    d.mkdir(parents=True, exist_ok=True)
    z = d / "faib.zip"
    if not z.exists():
        sh(f"curl -fsS -o '{z}' '{site['faib_zip']}' && cd '{d}' && unzip -o -q faib.zip")
    chm = next(d.rglob("*bem_chm*.tif"))
    for w in windows_for(site):
        if w["kind"] in ("dense", "edge"):
            raw, _, _ = shared_window(site, w)
            step(f"faib {w['name']}", sh, ["Rscript", f"{HERE}/round2_lidr.R", "faib", str(raw), str(chm), str(OUT / "faib" / w["name"]),
                                           *map(str, w["core"]), str(FAIB_EPSG)])


def measured(cmd) -> dict:
    sys.path.insert(0, str(HERE))
    from engine_common import MEASURE

    res = subprocess.run([sys.executable, "-c", MEASURE, *cmd], capture_output=True, text=True, env=ENV)
    line = next((l for l in reversed((res.stdout + res.stderr).splitlines()) if l.startswith("MEASURED ")), None)
    out = json.loads(line[9:]) if line else {"returncode": res.returncode}
    if out.get("returncode"):
        out["tail"] = (res.stdout + res.stderr)[-1200:]
    stages = next((l for l in res.stdout.splitlines() if l.startswith('{"engine"')), None)
    if stages:
        out["stages_s"] = json.loads(stages).get("stages_s")
    return out


def timing(engines, canopy_only=False, record="timing.json"):
    site = SITES[0]
    laz = laz_of(site)
    import laspy
    import math

    with laspy.open(laz) as f:
        h = f.header
    box = [math.floor(h.x_min), math.floor(h.y_min), math.ceil(h.x_max), math.ceil(h.y_max)]
    norm = WORK / "full_norm.las"
    if not norm.exists():
        t = sh(["Rscript", f"{HERE}/round2_lidr.R", "normalise", str(laz), str(norm), *map(str, box)])
        note(step="timing shared normalise (lidR, whole tile in memory)", s=t)
    import numpy as np

    las = laspy.read(norm)
    first = int((np.asarray(las.return_number) == 1).sum())
    area = (box[2] - box[0]) * (box[3] - box[1])
    freeze = round(3 * (area / first) ** 0.5, 2)
    del las
    results = {"box": box, "freeze_m": freeze, "canopy": {}, "p2r": []}
    for engine in engines:
        out = OUT / "timing" / "canopy" / engine
        out.mkdir(parents=True, exist_ok=True)
        b = [str(v) for v in box]
        cmd = {
            "lidr": ["Rscript", f"{HERE}/canopy_lidr.R", str(norm), str(out), *b, str(freeze)],
            "lasr": ["Rscript", f"{HERE}/canopy_lasr.R", str(norm), str(out), str(freeze)],
            "pdal": [sys.executable, f"{HERE}/canopy_pdal.py", str(norm), str(out), *b],
            "whitebox": [sys.executable, f"{HERE}/canopy_whitebox.py", str(norm), str(out)],
            "gpu": [sys.executable, f"{HERE}/canopy_gpu.py", str(norm), str(out), *b],
        }[engine]
        r = measured(cmd)
        own = next(out.glob("*.json"), None)
        r["products_s"] = json.loads(own.read_text()).get("timings_s") if own else None
        results["canopy"][engine] = r
        for d in out.glob("*_work"):
            shutil.rmtree(d)
        for f in out.glob("*.tif"):  # the timing run's rasters are not compared; the windows' are
            f.unlink()
        note(step=f"timing canopy {engine}", **{k: v for k, v in r.items() if k != "products_s"})
        (OUT / record).write_text(json.dumps(results, indent=1))
    if canopy_only:
        return
    order = [e for e in ["lidr", "lasr", "pdal", "whitebox", "gpu", "gpu-cputri"] if e.split("-")[0] in engines]
    for rep in range(3):
        rotated = order[rep % len(order):] + order[: rep % len(order)]
        for engine in rotated:
            out = OUT / "timing" / f"p2r_{engine}_{rep}.tif"
            if engine == "lidr":
                cmd = ["Rscript", f"{HERE}/round2_lidr.R", "p2r", str(laz), str(out)]
            else:
                cmd = [sys.executable, f"{HERE}/p2r_matched.py", engine, str(laz), str(out), *map(str, box)]
            r = measured(cmd)
            r.update(engine=engine, repeat=rep, position=rotated.index(engine))
            results["p2r"].append(r)
            if rep:
                out.unlink(missing_ok=True)  # keep the first repeat's rasters to compare
            note(step=f"timing p2r {engine} #{rep}", **{k: v for k, v in r.items() if k != "tail"})
            (OUT / "timing.json").write_text(json.dumps(results, indent=1))


def main():
    lane, engines = sys.argv[1], sys.argv[2].split(",")
    OUT.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    os.chdir(HERE)
    setup(engines)
    note(step="vm", **json.loads((ROOT / ".ready").read_text()))
    if lane == "accuracy":
        step("fixture", fixture, engines)
        step("windows", windows, engines)
        if "lidr" in engines:
            step("chunks", chunks)
            step("density", density)
            step("faib", faib)
    elif lane == "canopy-redo":
        # the whole-tile canopy step again for the libraries named, into timing_redo.json: lasR's first
        # run ignored its filters, and the GPU's stopped on a chunk CuPy would not triangulate
        step("canopy redo", timing, engines, True, "timing_redo.json")
    elif lane == "lasr-redo":
        # lasR again on the fixture and every window, after its LAStools-style filters were found
        # to be ignored; the windows' shared inputs are reused, and the archive holds everything
        step("fixture", fixture, ["lasr"])
        step("windows", windows, ["lasr"])
    else:
        step("timing", timing, engines)
        if "gpu" in engines:
            step("fixture gpu", fixture, ["gpu"])
            step("windows gpu", windows, ["gpu"])
    shutil.make_archive(str(OUT.parent / lane), "gztar", OUT)
    note(step="done", lane=lane)


if __name__ == "__main__":
    main()
