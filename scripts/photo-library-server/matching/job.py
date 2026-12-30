"""Finds where the photos that were sent were taken: installs what match.py needs and runs it, with the kit called `match`.

The job.py of a matching job (docs/colab-jobs.md).
"""

import json
import os
import subprocess
import sys
import time

from machine import IN, KIT, OUT, left, pip, say

# Free to use, all of them: LightGlue and DINOv2 Apache-2.0, ALIKED and PoseLib BSD-3.
LIGHTGLUE = "https://github.com/cvg/LightGlue/archive/refs/heads/main.zip"
RESULTS = f"{OUT}/results.json"

say(step="Installing")
pip(LIGHTGLUE, "poselib", "embreex", "trimesh", "transformers")
with open(f"{IN}/photos.json") as file:
    rows = json.load(file)
say(step="Matching", progress=0)
env = {**os.environ, "MATCH_DEVICE": "cuda", "PYTHONPATH": KIT}
# A photo that hangs ends the program, which then goes on with the next one.
for _ in range(40):
    command = [sys.executable, "-u", f"{IN}/match.py", f"{IN}/photos.json", RESULTS, str(max(0, left() - 60))]
    matching = subprocess.Popen(command, cwd=KIT, env=env)
    while matching.poll() is None:
        time.sleep(5)
        if os.path.exists(RESULTS):
            with open(RESULTS) as file:
                say(progress=round(len(json.load(file)) / len(rows), 3))
    if matching.returncode == 0:
        break
if not os.path.exists(RESULTS):
    sys.exit("The matching did not begin.")
