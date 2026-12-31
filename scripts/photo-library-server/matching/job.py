"""Finds where the photos that were sent were taken: installs what match.py needs and runs it, with the kit called `match`.

The job.py of a matching job (docs/colab-jobs.md).
"""

import json
import os
import subprocess
import sys
import time

from machine import HOME, IN, KIT, OUT, left, pip, say

# Free to use, all of them: LightGlue and DINOv2 Apache-2.0, MegaLoc MIT, ALIKED and PoseLib BSD-3.
LIGHTGLUE = "https://github.com/cvg/LightGlue/archive/refs/heads/main.zip"

say(step="Installing")
pip(LIGHTGLUE, "poselib", "embreex", "trimesh", "transformers", "moderngl")
# The card can draw without a screen, but Colab does not tell the drawing library so.
os.makedirs("/usr/share/glvnd/egl_vendor.d", exist_ok=True)
with open("/usr/share/glvnd/egl_vendor.d/10_nvidia.json", "w") as file:
    json.dump({"file_format_version": "1.0.0", "ICD": {"library_path": "libEGL_nvidia.so.0"}}, file)
with open(f"{IN}/photos.json") as file:
    rows = json.load(file)
env = {**os.environ, "MATCH_DEVICE": "cuda", "OMP_NUM_THREADS": "1"}


def matching(n, some):
    """Matches these photos, and answers how it is going each time it is asked."""
    photos, results = f"{IN}/photos-{n}.json", f"{HOME}/results-{n}.json"
    with open(photos, "w") as file:
        json.dump(some, file)

    # A photo that hangs ends the program, which then goes on with the next one.
    for _ in range(40):
        command = [sys.executable, "-u", f"{IN}/match.py", photos, results, OUT, str(max(0, left() - 60))]
        program = subprocess.Popen(command, cwd=KIT, env=env)
        while program.poll() is None:
            yield found(results)
        yield found(results)
        if program.returncode == 0:
            break


def found(results):
    if not os.path.exists(results):
        return {}
    with open(results) as file:
        return json.load(file)


say(step="Looking at the placed photos")
# With no photos it works out what both of the others then find there.
for _ in matching("none", []):
    time.sleep(1)
say(step="Matching", progress=0)
# One for each processor: the graphics card has time and room for both.
several = {n: matching(n, rows[n :: os.cpu_count()]) for n in range(os.cpu_count())}
results = {}
while several and left() > 5:
    time.sleep(2)
    for n, one in list(several.items()):
        if (answers := next(one, None)) is None:
            del several[n]
        else:
            # One that is being done now is marked so.
            results.update({id: answer for id, answer in answers.items() if answer.get("fail") != "going on"})
    with open(f"{OUT}/results.next", "w") as file:
        json.dump(results, file)
    os.replace(f"{OUT}/results.next", f"{OUT}/results.json")
    say(progress=round(len(results) / len(rows), 3))
if not results:
    sys.exit("The matching did not begin.")
