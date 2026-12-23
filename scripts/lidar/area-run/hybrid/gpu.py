"""Time a full Colab reference or a pipelined dense-tile pass over the same cached files."""

import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import tile_products

clock = time.perf_counter


def run(rows, raw, borders, output, reader, overlap):
    def decode(n):
        t = clock()
        points = reader(str(raw / rows[n]["filename"]))
        if list(points[1]) != rows[n]["box"] or points[-1] != int(rows[n]["points"]):
            raise ValueError(f"Unexpected tile header for {n}")
        return points, clock() - t

    names = list(rows)
    timings = {}
    start = clock()
    with ThreadPoolExecutor(1) as pool:
        future = pool.submit(decode, names[0]) if overlap else None
        for i, n in enumerate(names):
            points, read_s = future.result() if overlap else decode(n)
            future = None
            if overlap and i + 1 < len(names):
                future = pool.submit(decode, names[i + 1])
            neighbours = [borders / (t + ".npz") for t in rows[n]["near"]]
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
    p.add_argument("--rust", type=Path)
    p.add_argument("--overlap", action="store_true")
    args = p.parse_args()
    rows = json.loads(Path("manifest.json").read_text())
    reader = tile_products.read_points
    if args.rust:
        from rust_points import make_reader
        reader = make_reader(args.rust)
    args.output.mkdir()
    data = run(rows, args.raw, Path("borders"), args.output, reader, args.overlap)
    (args.output / "gpu.json").write_text(json.dumps(data, indent=2))
    print("DONE", data["elapsed"])


if __name__ == "__main__":
    main()
