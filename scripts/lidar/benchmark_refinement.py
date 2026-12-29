"""CPU comparison with preloaded inputs and verified original point membership."""

import argparse
import gzip
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from assess_inventory import INVENTORY, APP, get_points, AssignmentIndex, assigned
from refine_crowns import load_sheet, refine, PRESETS
from benchmark_crowns import segment


def benchmark(sheet, output, repetitions=5):
    data = json.loads((INVENTORY / "inventory.generated.json").read_bytes())
    features = list(data["crowns"]["features"])
    for asset in ("crowns.grid", "refined.grid"):
        features += json.loads(
            gzip.decompress((APP / "regional/data" / asset).read_bytes())
        )["features"]
    tested = []
    for f in data["support"]["features"]:
        name = f["properties"]["id"]
        p = get_points(name, data)
        selected = [el for el in features if el["properties"]["chunk"] == name]
        runs = {"scan": [], "indexed": []}
        for j in range(repetitions + 1):
            for mode in (list(runs) if j % 2 == 0 else list(runs)[::-1]):
                start = perf_counter()
                db = AssignmentIndex(p) if mode == "indexed" else None
                result = [assigned(el, p, db) for el in selected]
                ms = (perf_counter() - start) * 1000
                if j == 0 and mode == "scan":
                    expected = result
                elif any(
                    not np.array_equal(x, y)
                    for x, y in zip(expected, result, strict=True)
                ):
                    raise ValueError("Assignment changed")
                if j:
                    runs[mode].append(round(ms, 3))
        tested.append(dict(id=name, points=len(p), candidates=len(selected), **runs))
    inputs = load_sheet(sheet)
    labels, z, table, tr = inputs
    tests = {k: [] for k in ["raw", "base", *PRESETS]}
    rng = np.random.default_rng(725)
    # The base pass times only watershed using precomputed markers.
    from skimage.segmentation import watershed
    import rasterio

    marker = np.zeros_like(labels)
    owned = table[table[:, 5] == 1]
    r, c = rasterio.transform.rowcol(tr, *owned[:, 1:3].T)
    marker[r, c] = owned[:, 0].astype("i4")
    for j in range(repetitions + 1):
        for name in rng.permutation(list(tests)):
            start = perf_counter()
            if name == "raw":
                segment(z, None, "pg-raw")
            elif name == "base":
                watershed(-z, marker, mask=z >= 2)
            else:
                refine(*inputs, name)
            if j:
                tests[name].append(round((perf_counter() - start) * 1000, 3))
    medians = {k: round(float(np.median(v)), 3) for k, v in tests.items()}
    total = {
        k: round(float(np.median(np.sum([r[k] for r in tested], axis=0))), 3)
        for k in ("scan", "indexed")
    }
    out = dict(
        sheet=sheet.name,
        repetitions=repetitions,
        assignment_ms=tested,
        median_total_ms=total,
        segmentation_ms=tests,
        median_sheet_ms=medians,
    )
    output.write_text(json.dumps(out, indent=2) + "\n")
    print(total, medians)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sheet", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    benchmark(**vars(parser.parse_args()))
