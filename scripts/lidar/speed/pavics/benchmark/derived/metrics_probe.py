"""Screen optional 20 m metrics on completed dense scratch returns. Never change the queue."""

import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import time


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def replay(binary, stream, grid, folder, metrics):
    cmd = [
        binary,
        "x",
        folder,
        "--returns",
        f"/proc/self/fd/{stream.fileno()}",
        "--grid",
        grid,
        "--direct-returns",
        "--threads",
        "1",
    ]
    if metrics:
        cmd.append("--metrics")
    start = time.monotonic()
    subprocess.run(
        cmd,
        pass_fds=(stream.fileno(),),
        check=True,
        timeout=1200,
        stdout=subprocess.DEVNULL,
        env=dict(
            os.environ,
            PGMAPS_CANOPY_BOUNDS="1",
            PGMAPS_GUARDED_CM="1",
            RAYON_NUM_THREADS="1",
        ),
    )
    seconds = time.monotonic() - start
    extra = (
        sum((folder / k).stat().st_size for k in ("csm.f32", "treetops.f64"))
        if metrics
        else 0
    )
    return (
        seconds,
        json.loads((folder / "rs_tile.json").read_text())["timings_s"]["total_s"],
        extra,
        [digest(folder / k) for k in ("bem.f32", "chm.f32")],
    )


def screen(root, maximum=128):
    if len(os.sched_getaffinity(0)) != 1:
        raise RuntimeError("Run with taskset on one production CPU")
    manifest = json.loads((root / "engine.json").read_text())
    binary = root / "releases" / manifest["release"] / "rust/rs_tile"
    if digest(binary) != manifest["sha256"]["rs_tile"]:
        raise RuntimeError("Unknown engine")
    seen = set()
    times = []
    until = time.monotonic() + 600
    while len(times) < maximum and time.monotonic() < until:
        for path in sorted((root / "scratch").glob("*/*/r.ret")):
            if (
                path.parent.name in seen
                or not (path.parent / "read/rs_tile.json").is_file()
            ):
                continue
            try:
                stream = path.open("rb")
            except FileNotFoundError:
                continue
            with stream:
                header = stream.read(32)
                if len(header) != 32:
                    continue
                n = struct.unpack_from("<Q", header, 16)[0]
                if (
                    n < 80000000
                    or n > 160000000
                    or os.fstat(stream.fileno()).st_size != 32 + 13 * n
                ):
                    continue
                plan = root / "plans" / (path.parent.parent.name + ".json")
                tile = next(
                    t
                    for t in json.loads(plan.read_text())["tiles"]
                    if t["sheet"] == path.parent.name
                )
                grid = ",".join(map(str, tile["grid"]))
                seen.add(path.parent.name)
                print("points", n, flush=True)
                runs = {}
                with tempfile.TemporaryDirectory() as tmp:
                    for flag in (len(times) % 2, 1 - len(times) % 2):
                        folder = Path(tmp) / str(flag)
                        folder.mkdir()
                        runs[flag] = replay(binary, stream, grid, folder, flag)
                        print("metrics", flag, runs[flag][:3], flush=True)
                if runs[0][3] != runs[1][3]:
                    raise RuntimeError("Base raster mismatch")
                times.append([runs[0][1], runs[1][1]])
                print("equal", len(times), flush=True)
                if len(times) >= 2 and all(b >= 1.1 * a for a, b in times):
                    print(
                        "Stop after consistent regression of at least 10%", flush=True
                    )
                    return
                if len(times) == maximum:
                    return
            break
        else:
            time.sleep(10)
    print("Finished screening", len(times), flush=True)


if __name__ == "__main__":
    screen(Path.cwd())
