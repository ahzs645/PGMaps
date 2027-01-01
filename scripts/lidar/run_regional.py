"""Build the buffered main or validation region from the pinned source files."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
from crown_grid import METHODS


def run(
    source,
    output,
    region,
    workers,
    device,
    index=None,
    ancillary=None,
    inventory="faib-watershed",
    copc=False,
    pdal="pdal",
    copc_writer="pdal",
    copc_converter="copc_converter",
    copc_scratch=None,
    copc_block_size=500,
):
    from regional_cover import resolve_device

    if copc:
        from regional_copc import require_writer

        require_writer(copc_writer, pdal, copc_converter)
    device = resolve_device(device)
    base = Path(__file__).parent
    ancillary = ancillary or source
    index = index or source / "index.zip"
    output.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")

    def step(script, *args):
        subprocess.run([sys.executable, base / script, *args], env=env, check=True)

    stage, terrain, metrics, archive = [
        output / k for k in ("stage", "terrain", "metrics", "archive")
    ]
    step(
        "faib_sources.py",
        "--source",
        source,
        "--index",
        index,
        "--work",
        stage,
        "--workers",
        str(min(2, workers)),
        *(["--validation"] if region == "south" else [])
    )
    step(
        "faib_terrain.py",
        "--stage",
        stage,
        "--output",
        terrain,
        "--workers",
        str(workers),
    )
    step(
        "faib_metrics.py",
        "--terrain",
        terrain,
        "--output",
        metrics,
        "--workers",
        str(workers),
    )
    step(
        "faib_products.py",
        "--work",
        output,
        "--lines",
        ancillary,
        "--output",
        archive,
        "--device",
        device,
        "--inventory",
        inventory,
    )
    step(
        "validate_faib.py",
        "--stage",
        stage,
        "--products",
        archive,
        "--references",
        ancillary,
    )

    if copc:
        from regional_copc import regional

        regional(
            source,
            stage,
            output / "copc",
            pdal=pdal,
            copc_writer=copc_writer,
            copc_converter=copc_converter,
            scratch=copc_scratch,
            block_size=copc_block_size,
        )


if __name__ == "__main__":
    from regional_copc import writer_arguments

    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, required=True)
    p.add_argument(
        "--output",
        type=Path,
        required=True,
        help="New directory for intermediates and archive",
    )
    p.add_argument("--region", choices=["main", "south"], default="main")
    p.add_argument("--workers", type=int, choices=[1, 2, 3, 4], default=4)
    p.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto")
    p.add_argument(
        "--inventory", choices=["none", "all", *METHODS], default="faib-watershed"
    )
    p.add_argument("--index", type=Path)
    p.add_argument(
        "--copc-block-size",
        type=int,
        choices=[250, 500, 1000],
        default=500,
        help="Block width in source metres for indexed exports",
    )
    p.add_argument(
        "--copc",
        action="store_true",
        help="Export lossless, spatially indexed original source sheets after validation",
    )
    writer_arguments(p)
    p.add_argument(
        "--copc-scratch",
        type=Path,
        help="Temporary space for one numbered LAS at a time",
    )
    p.add_argument(
        "--ancillary",
        type=Path,
        help="Alternate folder containing GeoBC lines and FAIB references",
    )
    run(**vars(p.parse_args()))
