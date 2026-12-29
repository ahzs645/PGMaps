"""One decoder process feeds a CUDA process through two alternating buffers."""

import argparse
import json
import multiprocessing
import shutil
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from rust_points import buffers, make_reader

clock = time.perf_counter


def decode(library, laz, scratch):
    t = clock()
    crs, box, x, _, _, _, total = make_reader(library)(laz, scratch)
    return crs, box, len(x), total, clock() - t


def run(rows, raw, output, library, scratch):
    import tile_products

    names = list(rows)
    if 26 * max(int(row["points"]) for row in rows.values()) > shutil.disk_usage(scratch).free:
        raise ValueError("Insufficient space for two decoded tiles")
    timings = {}
    start = clock()
    with tempfile.TemporaryDirectory(dir=scratch) as work, ProcessPoolExecutor(
            max_workers=1, mp_context=multiprocessing.get_context("spawn")) as pool:
        def launch(i):
            path = Path(work) / str(i % 2)
            laz = str(raw / rows[names[i]]["filename"])
            return path, pool.submit(decode, library, laz, path)

        path, future = launch(0)
        for i, n in enumerate(names):
            row = rows[n]
            crs, box, size, total, read_s = future.result()
            if list(box) != row["box"] or total != int(row["points"]):
                raise ValueError(f"Unexpected tile header for {n}")
            points = (crs, box, *(a[:size] for a in buffers(total, path, "r")), total)
            if i + 1 < len(names):
                path, future = launch(i + 1)
            neighbours = [Path("borders") / (name + ".npz") for name in row["near"]]
            t = clock()
            info = tile_products.products(points, output, n, neighbours, read_s)
            del points
            timings[n] = dict(read=read_s, products=clock() - t, details=info["timings_s"])
            print(n, round(read_s, 2), round(timings[n]["products"], 2), round(clock() - start, 2), flush=True)
    return dict(elapsed=clock() - start, detail=timings)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("raw", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--rust", type=Path, required=True)
    p.add_argument("--scratch", type=Path, default=Path("/dev/shm"))
    args = p.parse_args()
    args.output.mkdir()
    rows = json.loads(Path("manifest.json").read_text())
    data = run(rows, args.raw, args.output, args.rust, args.scratch)
    (args.output / "gpu.json").write_text(json.dumps(data, indent=2))
    print("DONE", data["elapsed"])


if __name__ == "__main__":
    main()
