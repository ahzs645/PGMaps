"""The tables of README.md's "Closer to FAIB" from `closer_job.py`'s per-tile JSON files.

    python3 closer_summary.py DIR [DIR ...]

Reads every `<sheet>.json` (and `<sheet>_trace.json`) in the directories, later directories adding
variants to a sheet the earlier ones hold, and prints three Markdown tables: the CHM cells the same
to the centimetre where both products have a value, by variant and tile; the cells one product fills
and the other does not; and what the trace found in the cells still different.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ORDER = ["base", "q", "ql", "o", "qo", "qoc", "qoe", "qoek", "qg", "qog", "qoge", "b", "qogb", "qogeb", "qogebn", "qoebn", "qoebnk"]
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
    if traces:
        print()
        print("Trace of the cells still different (both products filled, 30 m inside the tile):")
        print()
        for s in sorted(traces):
            t = traces[s]
            print(f"- {s}: {t['differing_cells_inside_30m']:,} cells; " + ", ".join(f"{k} {v:,}" for k, v in sorted(t["kinds"].items())))


if __name__ == "__main__":
    main()
