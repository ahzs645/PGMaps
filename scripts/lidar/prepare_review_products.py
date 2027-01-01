"""Join already-decoded, local review data. Never contact 3DTrees or include request metadata.

See src/pages/dev-lidar/explorer/DATA.md for the exact inputs. The final uncompressed
product is verified against the application's pinned fingerprints before being saved.
"""
import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path

from pack_nazko_survey import fingerprints

POINTS = {
    3792: "115ac90d40c5f2176ffcd3ea6b7c6bc9285d53213e15c67386f4c506dbc2313c",
    3793: "b873f9de057e0d8b8afcaee9ea5c748b4700e351f428123c242b0b2d933b69aa",
    3794: "5332007672230d8c8078796f1e103736cf5022fc43735c6a406ae923b2be176e",
}
OCCUPANCY = {3792: (538_823, 23_999_010), 3793: (284_843, 35_839_882), 3794: (233_002, 19_873_539)}
MEMBERS = {3794: 0, 3792: 27, 3793: 28}


def read_tables(folder: Path, survey: int):
    tables = {key: json.loads((folder / f"{key}.json").read_bytes()) for key in ("fm", "sat")}
    counts = [sum(row["n_trees"] for row in table) for table in tables.values()]
    if any(len(table) != 16 for table in tables.values()) or counts != {3792: [804, 665], 3793: [402, 415]}[survey]:
        raise ValueError(f"Check the model assignment for survey {survey}")
    return tables


def assemble(survey: int, folder: Path, terrain: bytes):
    raw = gzip.decompress((folder / "points.gz").read_bytes())
    if sha256(raw).hexdigest() != POINTS[survey] or not raw.endswith(b"}"):
        raise ValueError(f"Unexpected point data for survey {survey}")
    products = {}
    rasters = json.loads((folder / "grids.json").read_bytes())["rasters"]
    if survey == 3794:
        rasters["dtm"] = {**json.loads(terrain), "schema": "nazko-raster-v1", "dataset": 3794}
    else:
        products["tiles"] = read_tables(folder, survey)
    if set(rasters) != {"dtm", "dsm", "chm"} or any(r["dataset"] != survey for r in rasters.values()):
        raise ValueError(f"Unexpected raster identity for survey {survey}")
    voxels = json.loads((folder / "voxels.json").read_bytes())
    cells, total = OCCUPANCY[survey]
    if voxels["dataset"] != survey or len(voxels["entries"]) != 2 * cells or sum(voxels["entries"][1::2]) != total:
        raise ValueError(f"Unexpected occupied cell counts for survey {survey}")
    products.update(rasters=rasters, voxels=voxels)
    # Preserve all original point decimals, including coordinates on tile and raster edges.
    return raw[:-1] + b"," + json.dumps(products, separators=(",", ":"), allow_nan=False).encode()[1:]


def prepare(inputs: Path, output: Path):
    expected, _ = fingerprints()
    terrain = gzip.decompress((inputs / "terrain.gz").read_bytes())
    if sha256(terrain).hexdigest() != expected[1]:
        raise ValueError("Missing reference fingerprints or unrecognized terrain")
    products = {"terrain.preview": terrain}
    for survey, index in MEMBERS.items():
        raw = assemble(survey, inputs / str(survey), terrain)
        if sha256(raw).hexdigest() != expected[index]:
            raise ValueError(f"Survey {survey} did not match the verified reference")
        products["nazko.preview" if survey == 3794 else f"{survey}.preview"] = raw
    output.mkdir(parents=True, exist_ok=True)
    for name, raw in products.items():
        part = gzip.compress(raw, compresslevel=5, mtime=0)
        if len(raw) > 40 * 1024**2 or len(part) > 12 * 1024**2:
            raise ValueError("Oversized review member")
        with (output / name).open("xb") as target:
            target.write(part)
        print(f"{name}  {len(part):,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    prepare(**vars(parser.parse_args()))
