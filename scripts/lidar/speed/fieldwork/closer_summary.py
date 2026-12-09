"""The tables of README.md's "Closer to FAIB" from `closer_job.py`'s per-tile JSON files.

    python3 closer_summary.py DIR [DIR ...]

Reads every `<sheet>.json` (and `<sheet>_trace.json`) in the directories, later directories adding
variants to a sheet the earlier ones hold, and prints Markdown tables: the CHM cells the same
to the centimetre where both products have a value, by variant and tile; the cells one product fills
and the other does not; how far apart the cells that differ are; the `-kill` sweep over the edge
rasters (variant `nowe`); and what the trace found in the cells still different.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

KILLS = (5, 10, 15, 20, 25, 30, 50, 100)
ORDER = ["base", "q", "ql", "o", "qo", "qoc", "qoe", "qoek", "qg", "qog", "qoge", "b", "qogb", "qogeb", "qogebn", "qoebn", "qoebnk",
         "nowf32", "now", "nowb", *(f"nowk{L}" for L in KILLS), *(f"nowkb{L}" for L in KILLS)]
LABEL = {
    "base": "As before (positions unrounded, overlap kept, edge down)",
    "q": "Positions rounded to the centimetre in BC Albers",
    "ql": "… after the 25 m lattice",
    "o": "Overlap returns left out",
    "qo": "Rounded, overlap left out",
    "qoc": "Rounded, overlap out of the CHM only",
    "qoe": "Rounded, overlap out, a row's edge in the cell above",
    "qoek": "… and the side of a metre kept",
    "qg": "Rounded, ground out of the CHM",
    "qog": "Rounded, overlap out, ground out of the CHM",
    "qoge": "… and the edge above",
    "b": "As before, with the neighbours' borders",
    "qogb": "Rounded, overlap and ground out, borders",
    "qogeb": "… and the edge above",
    "qogebn": "… with the neighbours for the ground only",
    "qoebn": "Rounded, overlap out, edge above, neighbours for the ground only",
    "qoebnk": "… and the side of a metre kept",
    "nowf32": "Defaults, positions and elevations kept as f32 (before 10 December)",
    "now": "Defaults (exact storage)",
    "nowb": "Defaults, with the neighbours' borders",
    **{f"nowk{L}": f"Defaults, `-kill {L}` on the CHM" for L in KILLS},
    **{f"nowkb{L}": f"Defaults, `-kill {L}` on the CHM and the bare earth" for L in KILLS},
}


def pct(v):
    return "–" if v is None else f"{100 * v:.1f} %"


def main():
    sheets: dict[str, dict] = {}
    traces: dict[str, dict] = {}
    for d in map(Path, sys.argv[1:]):
        for f in sorted(d.glob("*.json")):
            if f.stem.endswith("_trace"):
                traces[f.stem[:-6]] = json.loads(f.read_text())
                continue
            if "_" in f.stem:
                continue
            j = json.loads(f.read_text())
            sheets.setdefault(j["centre"], {}).update(j["variants"])
    names = sorted(sheets)
    variants = [v for v in ORDER if any(v in sheets[s] for s in names)]

    print("| Variant | " + " | ".join(names) + " |")
    print("|---|" + "---:|" * len(names))
    for v in variants:
        print(f"| {LABEL.get(v, v)} | " + " | ".join(pct(sheets[s].get(v, {}).get("chm", {}).get("same_share_of_both")) for s in names) + " |")
    print()
    print("| Variant | " + " | ".join(names) + " |")
    print("|---|" + "---:|" * len(names))
    for v in variants:
        print(f"| Bare earth, {LABEL.get(v, v)} | " + " | ".join(pct(sheets[s].get(v, {}).get("bem", {}).get("same_share_of_both")) for s in names) + " |")
    print()
    print("Cells one product fills (ours only inside / outside the tile; FAIB's only inside / outside):")
    print()
    print("| Variant | " + " | ".join(names) + " |")
    print("|---|" + "---|" * len(names))
    for v in variants:
        row = []
        for s in names:
            c = sheets[s].get(v, {}).get("chm")
            row.append("–" if not c else f"{c['ours_only']['inside_tile']:,} / {c['ours_only']['outside_tile']:,}; {c['faib_only']['inside_tile']:,} / {c['faib_only']['outside_tile']:,}")
        print(f"| {LABEL.get(v, v)} | " + " | ".join(row) + " |")
    print()
    print("How far apart the CHM cells that differ are (1 cm; 1-10 cm; over 10 cm):")
    print()
    print("| Variant | " + " | ".join(names) + " |")
    print("|---|" + "---|" * len(names))
    for v in variants:
        row = []
        for s in names:
            b = sheets[s].get(v, {}).get("chm", {}).get("differ_by")
            row.append("–" if not b else f"{b['1cm']:,}; {b['1_10cm']:,}; {b['over_10cm']:,}")
        print(f"| {LABEL.get(v, v)} | " + " | ".join(row) + " |")
    for kind in ("chm", "bem"):
        sw = {s: sheets[s]["nowe"][kind]["kill_sweep"] for s in names if "kill_sweep" in sheets[s].get("nowe", {}).get(kind, {})}
        if not sw:
            continue
        print()
        print(f"`-kill L` swept over the {'CHM' if kind == 'chm' else 'bare earth'} (cells only we fill / only FAIB fills, all tiles; then per tile):")
        print()
        ls = list(next(iter(sw.values())))
        print("| L (m) | Ours only | FAIB only | Sum | " + " | ".join(sw) + " |")
        print("|---:|---:|---:|---:|" + "---|" * len(sw))
        for L in ls:
            o = sum(sw[s][L]["ours_only"] for s in sw)
            f = sum(sw[s][L]["faib_only"] for s in sw)
            print(f"| {L} | {o:,} | {f:,} | {o + f:,} | " + " | ".join(f"{sw[s][L]['ours_only']:,} / {sw[s][L]['faib_only']:,}" for s in sw) + " |")
    bm = {s: sheets[s]["now"]["bem"].get("within_mm") for s in names if sheets[s].get("now", {}).get("bem", {}).get("within_mm")}
    if bm:
        print()
        print("Bare earth (defaults) within a distance of FAIB's, share of the cells both fill:")
        print()
        ts = list(next(iter(bm.values())))
        print("| Within | " + " | ".join(bm) + " |")
        print("|---|" + "---:|" * len(bm))
        for t in ts:
            print(f"| {t} mm | " + " | ".join(pct(bm[s][t]) for s in bm) + " |")
    if traces:
        print()
        print("Trace of the cells still different (both products filled, 30 m inside the tile):")
        print()
        for s in sorted(traces):
            t = traces[s]
            print(f"- {s}: {t['differing_cells_inside_30m']:,} cells; " + ", ".join(f"{k} {v:,}" for k, v in sorted(t["kinds"].items())))


if __name__ == "__main__":
    main()
