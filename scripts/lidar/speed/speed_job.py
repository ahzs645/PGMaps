"""Where a tile's time goes, measured on a Colab VM (never on a person's computer): downloads from
LidarBC's object store and LAZ decompression. Results are printed as `RESULT <json>` lines and
written to OUT/<test>.json.

    python speed_job.py downloads URLS.txt OUT [--streams 1,3,6,12,24] [--secs 45]
    python speed_job.py decode LAZ OUT [--threads 2,4,8,12] [--repeat 2]
    python speed_job.py where OUT

- **downloads**: N streams at once, each reading its own tile from URLS.txt (one URL a line) to
  nowhere for `--secs` seconds. A tile that ends is followed by the next unused one, so a stream never
  idles. Reports bytes, MB/s over all streams and each stream's own rate.
- **decode**: decompresses one LAZ with laspy's Rust decompressor (lazrs) every way worth comparing:
  every field or only the fields the products use (XY, returns, Z, classification and its flags,
  read through LAS 1.4's layered compression), on 1 thread or all of them, and the rasters' own reading
  loop with each. Each run is its own process, so a run never finds the file in a warm decoder.
- **where**: the object store's address, the time to connect to it and to its first byte.
"""

import json
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

HOST = "nrs.objectstore.gov.bc.ca"


def result(out: Path, name: str, data: dict):
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{name}.json").write_text(json.dumps(data, indent=1))
    print("RESULT " + json.dumps({"test": name, **data}), flush=True)


def downloads(urls_file: str, out: Path, streams: list[int], secs: float):
    urls = [u.strip() for u in open(urls_file) if u.strip()]
    lock = threading.Lock()
    rows = []
    for n in streams:
        queue = list(urls)
        got = [0] * n
        stop = time.time() + secs

        def stream(k):
            while time.time() < stop:
                with lock:
                    if not queue:
                        return
                    url = queue.pop(0)
                try:
                    with urllib.request.urlopen(url, timeout=60) as r:
                        while time.time() < stop:
                            b = r.read(1 << 20)
                            if not b:
                                break
                            got[k] += len(b)
                except Exception as e:  # noqa: BLE001 - reported, the stream moves on
                    print(f"stream {k}: {e}", flush=True)

        t0 = time.time()
        threads = [threading.Thread(target=stream, args=(k,)) for k in range(n)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        took = time.time() - t0
        rate = [g / took / 1e6 for g in got]
        row = {"streams": n, "seconds": round(took, 1), "gb": round(sum(got) / 1e9, 2), "mb_s": round(sum(got) / took / 1e6, 1),
               "per_stream_mb_s": {"min": round(min(rate), 1), "median": round(sorted(rate)[n // 2], 1), "max": round(max(rate), 1)}}
        print(json.dumps(row), flush=True)
        rows.append(row)
    result(out, f"downloads-{socket.gethostname()}", {"rows": rows, "cpus": os.cpu_count()})


DECODE = r"""
import json, sys, time
import laspy, numpy as np
laz, mode, fields = sys.argv[1], sys.argv[2], sys.argv[3]
sel = None
if fields == "used":
    D = laspy.DecompressionSelection
    sel = D.XY_RETURNS_CHANNEL | D.Z | D.CLASSIFICATION | D.FLAGS
backend = laspy.LazBackend.LazrsParallel if mode == "parallel" else laspy.LazBackend.Lazrs
t0 = time.time()
n = 0
with laspy.open(laz, laz_backend=backend, decompression_selection=sel or laspy.DecompressionSelection.all()) as r:
    total = r.header.point_count
    for pts in r.chunk_iterator(10_000_000):
        n += len(pts)
        if sys.argv[4] == "extract":  # the rasters' own loop: scaled coordinates, class, flags
            cls = np.asarray(pts.classification)
            held = np.asarray(pts.withheld, dtype=bool)
            keep = (cls != 7) & (cls != 18) & ~held
            x = np.asarray(pts.x)[keep].astype(np.float32)
            y = np.asarray(pts.y)[keep].astype(np.float32)
            z = np.asarray(pts.z)[keep].astype(np.float32)
            first = (np.asarray(pts.return_number) == 1)[keep]
            checksum = float(z[::1000].sum()) + int(cls.sum()) + int(first.sum())
print(json.dumps({"points": n, "of": total, "s": round(time.time() - t0, 2)}))
"""


def decode(laz: str, out: Path, threads: list[int], repeat: int):
    size = os.path.getsize(laz)
    script = out / "decode_one.py"
    out.mkdir(parents=True, exist_ok=True)
    script.write_text(DECODE)
    rows = []
    cases = [("single", "all", "decode", 1), ("single", "used", "decode", 1)]
    cases += [("parallel", f, w, t) for t in threads for f in ("all", "used") for w in ("decode", "extract")]
    for mode, fields, work, nthreads in cases:
        for k in range(repeat):
            env = dict(os.environ, RAYON_NUM_THREADS=str(nthreads))
            res = subprocess.run([sys.executable, str(script), laz, mode, fields, work], capture_output=True, text=True, env=env)
            line = (res.stdout.strip().splitlines() or [""])[-1]
            if res.returncode or not line.startswith("{"):
                print(f"{mode} {fields} {work} {nthreads}: failed {res.stderr[-600:]}", flush=True)
                continue
            r = json.loads(line)
            row = {"backend": mode, "fields": fields, "work": work, "threads": nthreads, "run": k, **r,
                   "mpts_s": round(r["points"] / r["s"] / 1e6, 1), "mb_s": round(size / r["s"] / 1e6, 1)}
            print(json.dumps(row), flush=True)
            rows.append(row)
    result(out, f"decode-{socket.gethostname()}", {"laz": Path(laz).name, "bytes": size, "cpus": os.cpu_count(), "rows": rows})


def where(out: Path):
    ips = sorted({a[4][0] for a in socket.getaddrinfo(HOST, 443)})
    timing = subprocess.run(["curl", "-s", "-o", "/dev/null", "-r", "0-0", "-w",
                             "%{time_namelookup} %{time_connect} %{time_appconnect} %{time_starttransfer}",
                             f"https://{HOST}/gdwuts/092/092k/2024/pointcloud/bc_092k004_2_1_1_xyes_8_utm10_20240203_20240203.laz"],
                            capture_output=True, text=True).stdout.split()
    trace = subprocess.run(["bash", "-lc", f"command -v tracepath >/dev/null && tracepath -n -m 25 {HOST} | tail -8"],
                           capture_output=True, text=True).stdout
    result(out, f"where-{socket.gethostname()}", {"ips": ips, "dns_connect_tls_first_byte_s": timing, "trace": trace})


if __name__ == "__main__":
    cmd = sys.argv[1]
    opts = {a: sys.argv[i + 1] for i, a in enumerate(sys.argv) if a.startswith("--")}
    if cmd == "downloads":
        downloads(sys.argv[2], Path(sys.argv[3]), [int(s) for s in opts.get("--streams", "1,3,6,12,24").split(",")],
                  float(opts.get("--secs", 45)))
    elif cmd == "decode":
        decode(sys.argv[2], Path(sys.argv[3]), [int(s) for s in opts.get("--threads", "2,4,8,12").split(",")],
               int(opts.get("--repeat", 2)))
    elif cmd == "where":
        where(Path(sys.argv[2]))
