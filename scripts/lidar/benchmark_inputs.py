"""Load public, hash-pinned raster and species data for compute benchmarks."""

import base64
import hashlib
import json
import urllib.request

import numpy as np
import rasterio

REVISION = "73ba4128858588f61c18c6bca5ef06aa3011ba94"
SNAPSHOTS = (
    f"https://raw.githubusercontent.com/ahzs645/PGMaps/{REVISION}/src/pages/dev-lidar/"
)
PRODUCTS = "https://ahzs645.github.io/PGMaps/data/lidar-analysis/bc-093g086/"
HASHES = {
    "height-1m.tif": "4b8ff88f3297a2e68274380b555dd4528641028e82eb2f4e319c2e1ff9099bf8",
    "height-detail.generated.json": "8ed9d87bd4a03f29f1481cc2bbedb2329c50a7aabc100d9daa2f2033304e2d54",
    "forestry.generated.json": "4384b1ebd3ed3ee612af6ddc7cb6197d9582c0b631b4b34b5f9511913e037374",
    "species.generated.json": "275e1c260f52464d3c257f27ae0e4901ffaa43a5f372f139df9c901787fec7bf",
}


def read_input(name, local):
    if local:
        data = (local / name).read_bytes()
    else:
        base = PRODUCTS if name.endswith(".tif") else SNAPSHOTS
        with urllib.request.urlopen(base + name, timeout=45) as stream:
            data = stream.read()
    if hashlib.sha256(data).hexdigest() != HASHES[name]:
        raise ValueError(f"Unrecognized input {name}")
    return json.loads(data) if name.endswith(".json") else data


def raster_inputs(local):
    meta = read_input("height-detail.generated.json", local)
    with rasterio.MemoryFile(
        read_input("height-1m.tif", local)
    ) as buf, buf.open() as ds:
        h = ds.read(1, masked=True).filled(np.nan)
    bits = np.frombuffer(base64.b64decode(meta["mask_base64"]), dtype="u1")
    valid = (
        np.unpackbits(bits, bitorder="little", count=h.size)
        .reshape(h.shape)
        .astype(bool)
    )
    if valid.sum() != meta["eligible_cells"] or not np.isfinite(h[valid]).all():
        raise ValueError("Invalid eligibility mask")
    return np.where(valid, h, np.nan)
