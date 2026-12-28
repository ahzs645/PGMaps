"""Runs on the rented machine: installs gsplat, trains on the photos sent, and leaves the splat in parts to fetch.

Started by worker.mjs with its options as JSON. What it is doing goes to state.json, which the worker reads.
The scene is not moved or scaled (gsplat does so otherwise), so the splat stays in the metres its cameras are in.
"""

import glob
import json
import os
import re
import shutil
import subprocess
import sys
import time
import traceback

HOME = "/content/job"
GSPLAT = "512d366"  # Version 1.6.0, not yet on PyPI. The last one there asks for an older numpy than Colab's.
TRANSFORM = "@playcanvas/splat-transform@3.13.1"
PART = 16 * 1024 * 1024
STARTED = time.time()
options = json.loads(sys.argv[1])
state = {}


def say(**what):
    state.update(what)
    with open(f"{HOME}/state.next", "w") as file:
        json.dump(state, file)
    os.replace(f"{HOME}/state.next", f"{HOME}/state.json")


def left():
    return options["seconds"] - (time.time() - STARTED)


def run(*command, **more):
    print("+", *command, flush=True)
    subprocess.run(command, check=True, **more)


def in_parts(whole):
    """A file in parts to fetch, beside it."""
    parts = 0
    with open(whole, "rb") as file:
        while piece := file.read(PART):
            with open(f"{whole}.{parts:04d}", "wb") as part:
                part.write(piece)
            parts += 1
    return {"name": os.path.basename(whole), "at": os.path.dirname(whole), "parts": parts, "size": os.path.getsize(whole)}


def unpack():
    say(step="Unpacking the photos")
    with open(f"{HOME}/input.tar.gz", "wb") as whole:
        for part in sorted(glob.glob(f"{HOME}/input.tar.gz.*")):
            with open(part, "rb") as file:
                shutil.copyfileobj(file, whole)
    os.makedirs(f"{HOME}/scene", exist_ok=True)
    run("tar", "-xzf", f"{HOME}/input.tar.gz", "-C", f"{HOME}/scene", "--no-same-owner")


def install():
    say(step="Installing gsplat")
    run("nvidia-smi")
    run("git", "clone", "-q", "https://github.com/nerfstudio-project/gsplat", f"{HOME}/gsplat")
    run("git", "-C", f"{HOME}/gsplat", "checkout", "-q", GSPLAT)
    run("git", "-C", f"{HOME}/gsplat", "submodule", "update", "--init", "--recursive", "-q")
    # Colab's own torch stays: the list pins another, and what is only for other trainers takes long to build.
    skip = re.compile(r"^(torch|torchvision|nvidia-ncore|ppisp|git\+.*(fused-ssim|fused-bilagrid))\b")
    with open(f"{HOME}/gsplat/examples/requirements.txt") as file:
        wanted = [line.strip() for line in file if line.strip() and not line.startswith("#")]
    pip = [sys.executable, "-m", "pip"]
    run(*pip, "install", "-q", "--no-build-isolation", "ninja", "jaxtyping", "rich", *[one for one in wanted if not skip.match(one)])
    # Building its CUDA code takes many minutes, so the worker keeps what was built and sends it the next time.
    for wheel in glob.glob(f"{HOME}/wheel/*.whl"):
        try:
            run(*pip, "install", "-q", wheel)
            run(sys.executable, "-c", "import torch, gsplat.csrc")
            return
        except subprocess.CalledProcessError:
            print("The kept build does not fit this machine any more.", flush=True)
    say(step="Building gsplat")
    run(*pip, "wheel", "-q", "--no-build-isolation", "--no-deps", "-w", f"{HOME}/built", f"{HOME}/gsplat")
    (wheel,) = glob.glob(f"{HOME}/built/*.whl")
    run(*pip, "install", "-q", "--force-reinstall", "--no-deps", wheel)
    say(wheel=in_parts(wheel))


def train():
    steps = options["steps"]
    out = f"{HOME}/result"
    saves = [str(step) for step in range(5000, steps, 5000)] + [str(steps)]
    command = [
        sys.executable, "simple_trainer.py", "mcmc",
        "--data-dir", f"{HOME}/scene", "--data-factor", str(options["shrink"]), "--result-dir", out,
        "--no-normalize-world-space", "--disable-viewer", "--disable-video",
        "--max-steps", str(steps), "--strategy.cap-max", str(options["splats"]),
        "--save-ply", "--ply-steps", *saves, "--eval-steps", str(steps), "--save-steps", str(steps),
    ]  # fmt: skip
    print("+", *command, flush=True)
    say(step="Training", progress=0)
    log = f"{HOME}/train.txt"
    with open(log, "w") as file:
        training = subprocess.Popen(command, cwd=f"{HOME}/gsplat/examples", stdout=file, stderr=subprocess.STDOUT)
    # Six minutes are kept to pack the splat and send it back.
    while training.poll() is None and left() > 360:
        time.sleep(5)
        with open(log, errors="replace") as file:
            said = re.findall(rf"(\d+)/{steps} ", file.read())
        if said:
            say(progress=round(int(said[-1]) / steps, 3))
    in_time = training.poll() is not None
    if not in_time:
        training.kill()
    with open(log, errors="replace") as file:
        print(re.sub(r"[^\n]*\r", "", file.read())[-5000:], flush=True)
    made = sorted(glob.glob(f"{out}/ply/*.ply"), key=lambda name: int(re.findall(r"\d+", os.path.basename(name))[0]))
    if not made:
        raise RuntimeError("The training made no splat." if in_time else "There was not enough time to train.")
    scores = {}
    for name in sorted(glob.glob(f"{out}/stats/val_step*.json")):
        with open(name) as file:
            scores = json.load(file)
    say(progress=None, trained=os.path.basename(made[-1]), in_time=in_time, scores=scores)
    return made[-1]


def cameras():
    """Where each photo was taken from, and which way is down and ahead there, for the page to start from."""
    import pycolmap

    scene = pycolmap.Reconstruction(f"{HOME}/scene/sparse/0")
    shots = []
    for image in sorted(scene.images.values(), key=lambda one: one.name):
        from_world = image.cam_from_world
        turn = (from_world() if callable(from_world) else from_world).rotation.matrix()
        camera = scene.cameras[image.camera_id]
        shots.append({
            "name": image.name, "at": [round(float(one), 4) for one in image.projection_center()],
            "ahead": [round(float(one), 5) for one in turn[2]], "down": [round(float(one), 5) for one in turn[1]],
            "focal": camera.focal_length_y / camera.height, "wide": camera.width / camera.height,
        })  # fmt: skip
    return shots


def pack(ply):
    say(step="Packing the splat")
    os.makedirs(f"{HOME}/out", exist_ok=True)
    os.replace(ply, f"{HOME}/out/splat.ply")
    with open(f"{HOME}/out/cameras.json", "w") as file:
        json.dump(cameras(), file)
    try:
        run("npx", "-y", TRANSFORM, "-g", "cpu", f"{HOME}/out/splat.ply", f"{HOME}/out/splat.sog", timeout=max(30, min(240, left() - 200)))
    except (OSError, subprocess.SubprocessError) as error:
        print("No small copy:", error, flush=True)
    made = [f"{HOME}/out/{name}" for name in ("splat.ply", "splat.sog", "cameras.json")]
    files = [in_parts(whole) for whole in made if os.path.exists(whole)]
    say(files=files, seconds=round(time.time() - STARTED), done=True)


try:
    unpack()
    install()
    pack(train())
except Exception as error:
    traceback.print_exc()
    say(failed=f"{type(error).__name__}: {error}"[:500])
