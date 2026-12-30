"""Runs a job on the rented machine: unpacks what was sent, runs its job.py, and packs what it left in OUT.

Started by worker.mjs, which reads state.json. A job that runs out of time is ended, and what it had made by then is packed all the same.
"""

import glob
import json
import os
import shutil
import subprocess
import sys
import time
import traceback

given = json.loads(sys.argv[1])
os.environ["COLAB_JOB_OPTIONS"] = json.dumps(given["options"])
# Time to pack what there is, and for the worker to fetch it.
os.environ["COLAB_JOB_UNTIL"] = str(time.time() + given["seconds"] - given.get("packing", 180))

from machine import HOME, IN, KEPT, KIT, OUT, in_parts, left, run, say  # noqa: E402


def unpack(name, to):
    """An archive that came in parts, joined and unpacked."""
    os.makedirs(to, exist_ok=True)
    whole = f"{HOME}/{name}"
    with open(whole, "wb") as file:
        for part in sorted(glob.glob(f"{whole}.*")):
            with open(part, "rb") as piece:
                shutil.copyfileobj(piece, file)
            os.remove(part)
    if os.path.getsize(whole):
        run("tar", "-xzf", whole, "-C", to, "--no-same-owner")
    os.remove(whole)


try:
    began = time.time()
    say(step="Unpacking")
    unpack("input.tar.gz", IN)
    unpack("kit.tar.gz", KIT)
    for folder in (OUT, KEPT):
        os.makedirs(folder, exist_ok=True)
    say(step="Working")
    # What it prints goes to log.txt, as this does.
    job = subprocess.Popen([sys.executable, "-u", f"{IN}/job.py"], cwd=IN, env={**os.environ, "PYTHONPATH": HOME}, start_new_session=True)
    in_time = True
    while job.poll() is None:
        time.sleep(1)
        if left() < 0:
            in_time = False
            os.killpg(job.pid, 9)
            job.wait()
    if in_time and job.returncode:
        with open(f"{HOME}/log.txt", errors="replace") as file:
            said = [line.strip() for line in file if line.strip()]
        raise RuntimeError(said[-1] if said else f"The job ended with {job.returncode}.")
    if not os.listdir(OUT):
        raise RuntimeError("The job left nothing." if in_time else "There was not enough time.")
    say(step="Packing", progress=None)
    run("tar", "-cf", f"{HOME}/out.tar", "-C", OUT, ".")
    say(files=in_parts(f"{HOME}/out.tar"), in_time=in_time, seconds=round(time.time() - began), done=True)
except Exception as error:
    traceback.print_exc()
    say(failed=str(error)[:500] or type(error).__name__)
