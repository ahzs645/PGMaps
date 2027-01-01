"""Offline C API measurements for native-check.mjs, using treegen-native's own binding."""

import base64
import ctypes as c
import json
import math
import runpy
import sys
from pathlib import Path


def measure(api, name, seed):
    # Read the preset without overriding its height. The actual mesh may extend
    # past it, for example when a spray of leaves projects above the crown.
    recipe, height = c.c_void_p(), c.c_double()
    api._call("tg_recipe_create", name.encode(), c.byref(recipe))
    try:
        api._call("tg_recipe_get_number", recipe, b"height", c.byref(height))
    finally:
        api.library.tg_recipe_destroy(recipe)

    triangles, bottom, top, alpha = 0, math.inf, -math.inf, None
    for part in api.grow(name, seed=seed, detail="balanced", resolution=128):
        xyz, indices = part["positions"], part["indices"]
        if not indices or len(indices) % 3 or max(indices) >= len(xyz) // 3:
            raise ValueError(f"{name} seed {seed} has invalid native triangles")
        if not all(map(math.isfinite, xyz)):
            raise ValueError(f"{name} seed {seed} has non-finite positions")
        triangles += len(indices) // 3
        bottom = min(bottom, min(xyz[1::3]))
        top = max(top, max(xyz[1::3]))
        if part["is_leaf"]:
            _, rgba = part["colour"]
            alpha = base64.b64encode(rgba[3::4]).decode("ascii")
    if top <= bottom:
        raise ValueError(f"{name} seed {seed} has no vertical extent")
    return {"height": height.value, "span": top - bottom, "triangles": triangles, "alpha": alpha}


def main(source, library):
    binding = runpy.run_path(str(Path(source) / "samples/grow.py"))
    api = binding["TreeGen"](library)
    if api.library.tg_version() != 1:  # TG_VERSION 0.1
        raise ValueError("Expected treegen-native API 0.1")
    api.library.tg_set_threads_per_plant(1)
    api.library.tg_species_kind.restype = c.c_char_p
    names = api.species()
    kinds = [api.library.tg_species_kind(i).decode() for i in range(len(names))]
    results = [measure(api, row["name"], row["seed"]) for row in json.load(sys.stdin)]
    json.dump({"names": names, "kinds": kinds, "results": results}, sys.stdout, allow_nan=False)


if __name__ == "__main__":
    main(*sys.argv[1:])
