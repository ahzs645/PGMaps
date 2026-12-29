"""Runs the benchmark's methods on its plots, one measured job at a time, and keeps each result on
Drive as it finishes. A plot and method already measured with return code 0 is skipped, so the
command resumes after an interruption.

    python3 run_bench.py [method,method,...] [--plots p1,p2] [--runs N]

Results: /content/tb/results/<method>/<plot>/ (measured.json, log.txt, labels, inner timings),
copied to My Drive/pgmaps-tree-benchmark/results. --runs N measures each job N times (run0, run1
... under the same folder; the first run's labels are scored) to see the spread of the times.
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

TB = Path("/content/tb")
DATA, RESULTS = TB / "data", TB / "results"
DRIVE = Path("/content/drive/MyDrive/pgmaps-tree-benchmark/results")

R = ["Rscript", str(TB / "lidr_one.R")]
METHODS = {
    # CHM and point methods from R
    "faib_lmf": lambda p, o: [*R, "faib_lmf", p, o],
    # FAIB's rule on FAIB's own CHM, raw and 3 x 3 mean (a control, not a method)
    "faib_chm_raw": lambda p, o: ["python3", str(TB / "faib_chm_tops.py"), p, o, "raw"],
    "faib_chm_mean": lambda p, o: ["python3", str(TB / "faib_chm_tops.py"), p, o, "mean"],
    "lidr_dalponte2016": lambda p, o: [*R, "dalponte2016", p, o],
    "lidr_silva2016": lambda p, o: [*R, "silva2016", p, o],
    "lidr_li2012": lambda p, o: [*R, "li2012", p, o],
    "foresttools_small": lambda p, o: [*R, "ft_small", p, o],
    "foresttools_ref": lambda p, o: [*R, "ft_ref", p, o],
    "foresttools_large": lambda p, o: [*R, "ft_large", p, o],
    # 3D point-cloud models
    "satv2_v3": lambda p, o: ["bash", str(TB / "run_satv2.sh"), p, o, "v3"],
    "satv2_v2": lambda p, o: ["bash", str(TB / "run_satv2.sh"), p, o, "v2"],
    "forestformer3d": lambda p, o: ["bash", str(TB / "run_ff3d.sh"), p, o],
    "scatr_als20": lambda p, o: ["bash", str(TB / "run_scatr.sh"), p, o],
    "treeiso": lambda p, o: ["bash", str(TB / "run_treeiso.sh"), p, o],
}


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("methods", nargs="?", default=",".join(METHODS))
    ap.add_argument("--plots")
    ap.add_argument("--runs", type=int, default=1)
    a = ap.parse_args()
    names, runs = a.methods.split(","), a.runs
    plots = a.plots.split(",") if a.plots else None
    meta = json.loads((DATA / "plots.json").read_text())
    for name in names:
        for p in meta["plots"]:
            if plots and p["id"] not in plots:
                continue
            out = RESULTS / name / p["id"]
            m = out / "measured.json"
            if m.exists() and json.loads(m.read_text())["returncode"] == 0:
                print(f"kept {name} {p['id']}", flush=True)
            else:
                if out.exists():
                    shutil.rmtree(out)
                plot = str(DATA / "plots" / f"{p['id']}.laz")
                res = subprocess.run([sys.executable, str(TB / "measure.py"), str(out), "--", *METHODS[name](plot, str(out))],
                                     capture_output=True, text=True)
                print(f"{name} {p['id']}: {(res.stdout + res.stderr).strip().splitlines()[-1:]}", flush=True)
            for k in range(1, runs):
                rk = out / f"run{k}"
                if (rk / "measured.json").exists():
                    continue
                subprocess.run([sys.executable, str(TB / "measure.py"), str(rk), "--",
                                *METHODS[name](str(DATA / "plots" / f"{p['id']}.laz"), str(rk / "work"))],
                               capture_output=True, text=True)
                shutil.rmtree(rk / "work", ignore_errors=True)
            if DRIVE.parent.exists():
                dest = DRIVE / name / p["id"]
                shutil.rmtree(dest, ignore_errors=True)
                shutil.copytree(out, dest, ignore=shutil.ignore_patterns("work", "*.laz", "*.las", "*.ply", "tmp*"))
    print("BENCH DONE", flush=True)


if __name__ == "__main__":
    main()
