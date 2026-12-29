"""Runs one command and measures it: wall time, the peak resident memory of its whole process tree,
and the peak GPU memory in use while it ran (the VM runs one measured job at a time, so the GPU's
total is the job's). Writes measured.json beside the command's log.

    python3 measure.py OUTDIR -- cmd args...
"""

import json
import subprocess
import sys
import threading
import time
from pathlib import Path

import psutil

try:
    import pynvml

    pynvml.nvmlInit()
    GPU = pynvml.nvmlDeviceGetHandleByIndex(0)
except Exception:  # no GPU, or no NVML
    GPU = None


def main() -> None:
    out = Path(sys.argv[1])
    cmd = sys.argv[sys.argv.index("--") + 1:]
    out.mkdir(parents=True, exist_ok=True)
    base_gpu = pynvml.nvmlDeviceGetMemoryInfo(GPU).used if GPU else 0
    peak = {"rss": 0, "gpu": 0}
    t0 = time.time()
    with open(out / "log.txt", "w") as log:
        proc = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)
        root = psutil.Process(proc.pid)
        done = threading.Event()

        def poll():
            while not done.is_set():
                try:
                    rss = sum(p.memory_info().rss for p in [root, *root.children(recursive=True)])
                    peak["rss"] = max(peak["rss"], rss)
                except psutil.Error:
                    pass
                if GPU:
                    peak["gpu"] = max(peak["gpu"], pynvml.nvmlDeviceGetMemoryInfo(GPU).used - base_gpu)
                done.wait(0.2)

        th = threading.Thread(target=poll, daemon=True)
        th.start()
        rc = proc.wait()
        done.set()
        th.join()
    m = {
        "cmd": cmd, "returncode": rc, "wall_s": round(time.time() - t0, 2),
        "peak_rss_mb": round(peak["rss"] / 2**20), "peak_gpu_mb": round(peak["gpu"] / 2**20),
    }
    (out / "measured.json").write_text(json.dumps(m, indent=1))
    print("MEASURED " + json.dumps(m), flush=True)
    sys.exit(rc)


if __name__ == "__main__":
    main()
