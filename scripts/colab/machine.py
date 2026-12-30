"""What a job on a rented Colab machine may use (docs/colab-jobs.md). Sent beside every job.py.

A job reads IN (the folder that was sent) and KIT (the files kept on the server for this sort of job), and leaves what it makes in OUT.
"""

import json
import os
import shutil
import subprocess
import sys
import time

HOME = os.environ.get("COLAB_JOB_HOME", "/content/job")
IN, KIT, OUT, KEPT = f"{HOME}/in", f"{HOME}/kit", f"{HOME}/out", f"{HOME}/kept"
PART = 16 * 1024 * 1024
options = json.loads(os.environ.get("COLAB_JOB_OPTIONS", "{}"))
"""What was asked for with the job."""


def say(**what):
    """What the job is doing, for whoever waits: step="Training", progress=0.4. Anything else is kept with the result."""
    try:
        with open(f"{HOME}/state.json") as file:
            state = json.load(file)
    except FileNotFoundError:
        state = {}
    state.update(what)
    with open(f"{HOME}/state.next", "w") as file:
        json.dump(state, file)
    os.replace(f"{HOME}/state.next", f"{HOME}/state.json")


def left():
    """Seconds until the job is ended. What is in OUT by then is still fetched."""
    return float(os.environ.get("COLAB_JOB_UNTIL", "inf")) - time.time()


def run(*command, **more):
    print("+", *command, flush=True)
    return subprocess.run(command, check=True, **more)


def pip(*what):
    run(sys.executable, "-m", "pip", "install", "-q", *what)


def in_parts(whole):
    """A file in parts to fetch, beside it."""
    parts = 0
    with open(whole, "rb") as file:
        while piece := file.read(PART):
            with open(f"{whole}.{parts:04d}", "wb") as part:
                part.write(piece)
            parts += 1
    return {"name": os.path.basename(whole), "at": os.path.dirname(whole), "parts": parts, "size": os.path.getsize(whole)}


def keep(file):
    """Keeps a file that took long to make, such as a built wheel. The next job of this sort on the same GPU finds it in KEPT."""
    os.makedirs(f"{HOME}/keep", exist_ok=True)
    say(keep=in_parts(shutil.copy(file, f"{HOME}/keep")))
