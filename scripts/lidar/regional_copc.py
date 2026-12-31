"""Build verified, indexed point clouds with PDAL or the Rust copc_converter."""

import argparse
from contextlib import ExitStack
from decimal import Decimal
import hashlib
import json
from math import ceil, floor
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

import laspy
import numpy as np

from prepare_full_tile import atomic_json


def writer_arguments(parser):
    parser.add_argument(
        "--copc-writer",
        choices=("pdal", "rust"),
        default="pdal",
        help="Use PDAL (default) or the optional Rust copc_converter CLI",
    )
    parser.add_argument("--pdal", default="pdal", help="Path to the PDAL executable")
    parser.add_argument(
        "--copc-converter", default="copc_converter", help="Path to the Rust executable"
    )


def require_writer(copc_writer, pdal, copc_converter):
    if copc_writer == "rust":
        if not shutil.which(copc_converter):
            raise RuntimeError("Install the Rust copc_converter or pass --copc-converter")
    elif copc_writer == "pdal":
        if not shutil.which(pdal):
            raise RuntimeError("COPC export requires PDAL with writers.copc")
    else:
        raise ValueError("Unknown COPC writer")


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def stage(source, work, bounds, block_size):
    # Both writers reorder points. Number every input row before any selection.
    with laspy.open(source) as reader:
        h = reader.header.copy()
        if h.point_format.id not in (6, 7, 8) or h.parse_crs() is None:
            raise ValueError("Expected georeferenced LAS point format 6, 7 or 8")
        if h.point_count >= 2**32 or "original_row" in h.point_format.dimension_names:
            raise ValueError("Cannot add an unambiguous uint32 original_row")
        h.add_extra_dim(laspy.ExtraBytesParams(name="original_row", type=np.uint32))
        if bounds is not None:
            # ScaledArrayView rounds comparison limits to the nearest LAS step.
            # Use half-open integer limits, reversing comparisons if the axis
            # runs backwards. Decimal keeps exact survey edges on their step.
            def limits(lower, upper, axis):
                origin = Decimal(str(h.offsets[axis]))
                scale = Decimal(str(h.scales[axis]))
                lo = (Decimal(str(lower)) - origin) / scale
                hi = (Decimal(str(upper)) - origin) / scale
                if scale < 0:
                    return floor(hi) + 1, floor(lo) + 1
                return ceil(lo), ceil(hi)

            west, east = limits(bounds[0], bounds[2], 0)
            south, north = limits(bounds[1], bounds[3], 1)
        offset = 0
        writers = {}
        if (
            block_size
            and np.prod(
                np.floor(h.maxs[:2] / block_size)
                - np.floor(h.mins[:2] / block_size)
                + 1
            )
            > 512
        ):
            raise ValueError("Too many grid blocks for one input sheet")
        with ExitStack() as stack:
            for block in reader.chunk_iterator(500_000):
                rows = np.arange(len(block), dtype=np.uint32) + offset
                offset += len(block)
                if bounds is not None:
                    mask = (
                        (block.X >= west)
                        & (block.X < east)
                        & (block.Y >= south)
                        & (block.Y < north)
                    )
                    block = block[mask]
                    rows = rows[mask]
                if len(rows) == 0:
                    continue
                pts = laspy.ScaleAwarePointRecord.zeros(len(rows), header=h)
                for key in block.array.dtype.names:
                    pts.array[key] = block.array[key]
                pts.original_row = rows
                if block_size:
                    xs = (
                        np.floor(np.asarray(block.x) / block_size).astype("i8")
                        * block_size
                    )
                    ys = (
                        np.floor(np.asarray(block.y) / block_size).astype("i8")
                        * block_size
                    )
                    cells = [
                        (int(x), int(y))
                        for x in np.unique(xs)
                        for y in np.unique(ys[xs == x])
                    ]
                else:
                    cells = [None]
                for cell in cells:
                    if cell not in writers:
                        target = work / f"part-{len(writers)}.las"
                        writers[cell] = (
                            target,
                            stack.enter_context(
                                laspy.open(target, mode="w", header=h.copy())
                            ),
                        )
                    _, writer = writers[cell]
                    writer.write_points(
                        pts if cell is None else pts[(xs == cell[0]) & (ys == cell[1])]
                    )
            if offset != h.point_count or not writers:
                raise ValueError("Incomplete source or empty selection")
    return offset, {cell: path for cell, (path, _) in writers.items()}


def verify(reference, result, cropped):
    classes = np.zeros(256, dtype=np.int64)
    with laspy.mmap(reference) as original, laspy.open(result) as reader:
        h = reader.header
        if (
            h.point_count != len(original.points)
            or h.parse_crs() != original.header.parse_crs()
            or not np.array_equal(h.scales, original.header.scales)
            or not np.array_equal(h.offsets, original.header.offsets)
            or h.point_format.id != original.header.point_format.id
            or set(h.point_format.dtype().names)
            != set(original.points.array.dtype.names)
        ):
            raise ValueError("COPC header, CRS or point dimensions changed")
        seen = np.zeros(h.point_count, dtype=bool)
        index = np.array(original.original_row) if cropped else None
        for block in reader.chunk_iterator(250_000):
            classes += np.bincount(np.asarray(block.classification), minlength=256)
            rows = block.array["original_row"]
            pos = np.searchsorted(index, rows) if index is not None else rows
            if (
                np.any(pos >= len(seen))
                or np.any(seen[pos])
                or len(np.unique(pos)) != len(pos)
            ):
                raise ValueError("Invalid or repeated COPC row")
            expected = original.points.array[pos]
            for field in expected.dtype.names:
                if not np.array_equal(
                    expected[field], block.array[field], equal_nan=True
                ):
                    raise ValueError(f"COPC changed {field}")
            seen[pos] = True
        if not seen.all():
            raise ValueError("Missing COPC rows")
    # Exercise spatial lookup too. A sequential LAS scan alone misses a broken index.
    with laspy.CopcReader.open(result) as reader:
        with laspy.open(reference) as src:
            pt = src.read_points(1)
            xy = np.array([pt.x[0], pt.y[0]])
            row = pt.original_row[0]
        sample = reader.query(laspy.copc.Bounds(xy - 1, xy + 1))
        if row not in sample.original_row:
            raise ValueError("COPC spatial query missed the reference row")
    return h, {str(i): int(n) for i, n in enumerate(classes) if n}


def block_name(folder, x, y):
    # The folder stays local. Its name becomes part of a relative URL only
    # when it passes the viewer's copcBlockPath rules and fits a filename.
    suffix = f"-{x}-{y}.copc.laz"
    if re.search(r"^[\s\ufeff]|[\\/%:?#\x00-\x1f\x7f]", folder) or len(
        (folder + suffix).encode("utf-8")
    ) > 255:
        folder = "block"
    return folder + suffix


def build(
    source,
    dest,
    *,
    bounds=None,
    pdal="pdal",
    copc_writer="pdal",
    copc_converter="copc_converter",
    expected=None,
    scratch=None,
    block_size=None,
):
    if block_size is not None and (
        block_size <= 0 or bounds is not None or dest.name.endswith(".laz")
    ):
        raise ValueError("Block export requires a fresh directory and no bounds")
    if not block_size and not dest.name.endswith(".copc.laz"):
        raise ValueError("Use a .copc.laz destination")
    if bounds is not None and (
        not np.isfinite(bounds).all()
        or bounds[0] >= bounds[2]
        or bounds[1] >= bounds[3]
    ):
        raise ValueError("Expected finite west, south, east, north in source CRS")
    require_writer(copc_writer, pdal, copc_converter)
    if dest.exists() or (not block_size and dest.with_suffix(".json").exists()):
        raise FileExistsError(dest)
    digest = sha(source)
    if expected is not None and digest != expected:
        raise ValueError("COPC source checksum mismatch")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=scratch or dest.parent) as work, TemporaryDirectory(
        dir=dest.parent
    ) as tmp:
        count, parts = stage(source, Path(work), bounds, block_size)
        folder = Path(tmp) / "files"
        folder.mkdir()
        files = []
        for cell, reference in parts.items():
            if cell is None:
                name = dest.name
                extent = bounds
            else:
                x, y = cell
                name = block_name(dest.name, x, y)
                extent = [x, y, x + block_size, y + block_size]
            result = folder / name
            if copc_writer == "rust":
                # Keep the temporary octree alongside the uncompressed staging file.
                subprocess.run(
                    [copc_converter, str(reference), str(result), "--threads", "4",
                     "--memory-limit", "2G", "--temp-dir", str(reference.parent)],
                    check=True,
                )
            else:
                write_pdal(pdal, reference, result)
            meta = describe(reference, result, extent, source, digest, count, copc_writer)
            files.append(meta)
            atomic_json(result.with_suffix(".json"), meta)
            reference.unlink()
        if not block_size:
            result.replace(dest)
            result.with_suffix(".json").replace(dest.with_suffix(".json"))
            return meta
        if sum(f["points"] for f in files) != count:
            raise ValueError("Incomplete COPC set")
        manifest = dict(
            schema_version=1,
            block_size=block_size,
            source_sha256=digest,
            points=count,
            files=files,
        )
        atomic_json(folder / "index.json", manifest)
        folder.rename(dest)
        return manifest


def write_pdal(pdal, reference, result):
    pipeline = [
        dict(type="readers.las", filename=str(reference)),
        dict(
            type="writers.copc",
            filename=str(result),
            threads=4,
            forward="all",
            extra_dims="all",
            fixed_seed=True,
        ),
    ]
    subprocess.run(
        [pdal, "pipeline", "--stdin"],
        input=json.dumps(pipeline),
        text=True,
        check=True,
    )


def describe(reference, result, bounds, source, digest, count, writer):
    h, classes = verify(reference, result, bounds is not None)
    crs = h.parse_crs()
    components = crs.sub_crs_list if crs.is_compound else [crs]
    horizontal = next((c for c in components if c.is_projected or c.is_geographic), None)
    vertical = next((c for c in components if c.is_vertical), None)
    meta = dict(
        schema_version=1,
        source=source.name,
        source_sha256=digest,
        source_points=count,
        file=result.name,
        sha256=sha(result),
        bytes=result.stat().st_size,
        points=h.point_count,
        writer=writer,
        crs=crs.to_wkt(),
        horizontal_epsg=horizontal.to_epsg() if horizontal else None,
        vertical_epsg=vertical.to_epsg() if vertical else None,
        classification_counts=classes,
        minimum=h.mins.tolist(),
        maximum=h.maxs.tolist(),
        selection_xy=bounds,
        identity=["source_sha256", "original_row"],
        row_base=0,
    )
    return meta


def regional(source, stage_dir, output, block_size=500, **kwargs):
    from faib_sources import region, SOUTH, OUTPUTS

    keys = [SOUTH] if SOUTH in region(stage_dir) else OUTPUTS
    files = []
    for key in keys:
        info = json.loads((stage_dir / key / "source.json").read_text())
        result = build(
            source / info["file"],
            output / key,
            expected=info["sha256"],
            block_size=block_size,
            **kwargs,
        )
        files.extend(dict(f, file=f"{key}/{f['file']}") for f in result["files"])
    atomic_json(
        output / "index.json",
        dict(schema_version=1, block_size=block_size, files=files),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("dest", type=Path)
    p.add_argument(
        "--bounds",
        nargs=4,
        type=float,
        help="Half-open west south east north, in source coordinates",
    )
    p.add_argument(
        "--block-size",
        type=int,
        help="Write a directory of COPCs on this source-coordinate grid",
    )
    writer_arguments(p)
    p.add_argument("--scratch", type=Path)
    p.add_argument("--expected", help="Expected source SHA-256")
    info = build(**vars(p.parse_args()))
    print(
        info.get("file", "Indexed COPC blocks"), info["points"], info["source_sha256"]
    )
