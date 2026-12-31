"""Versioned PointGroup checkpoints shared by inference, resume, export and merge."""

import hashlib
import io
import json
from importlib.util import find_spec

import numpy as np

LEGACY = "npz"
DELTA = "delta-npz-zstd-v1"
SUFFIX = {LEGACY: ".npz", DELTA: ".npz.zst"}
FIELDS = {
    "source_rows": "u4",
    "core": "?",
    "semantic": "i1",
    "instance": "i4",
    "predictions_per_return": "u2",
}
DELTAS = ("source_rows", "semantic", "instance")


def choose_encoding(mode="auto"):
    if mode == "npz":
        return LEGACY
    if mode not in ("auto", "zstd"):
        raise ValueError("Unknown cache codec")
    if find_spec("zstandard") is None:
        if mode == "auto":
            return LEGACY
        raise RuntimeError("Install zstandard to use the Zstd tree cache")
    return DELTA


def payload_path(meta_path, meta):
    encoding = meta.get("point_encoding", LEGACY)
    if encoding not in SUFFIX:
        raise ValueError("Unknown tree cache encoding")
    if meta.get("tile", meta_path.stem[5:]) != meta_path.stem[5:]:
        raise ValueError("Mismatched checkpoint tile")
    return meta_path.with_suffix(SUFFIX[encoding])


def verified_bytes(path, meta):
    blob = payload_path(path, meta).read_bytes()
    if hashlib.sha256(blob).hexdigest() != meta["point_output_sha256"]:
        raise ValueError("Tile checkpoint checksum mismatch")
    return blob


def validate(values, n):
    if (
        n <= 0
        or set(values) != set(FIELDS)
        or any(
            a.dtype != np.dtype(FIELDS[k]) or a.shape != (n,) for k, a in values.items()
        )
    ):
        raise ValueError("Invalid tree checkpoint arrays")


def write_tile(meta_path, encoding, **arrays):
    """Replace the payload atomically. The runner publishes the JSON marker last."""
    validate(arrays, len(arrays["core"]))
    buf = io.BytesIO()
    if encoding == DELTA:
        import zstandard as zstd

        # Preserve the dtype during both operations, including unsigned rollover.
        for name in DELTAS:
            a = arrays[name]
            arrays[name] = np.diff(a, prepend=np.zeros(1, dtype=a.dtype))
        np.savez(buf, **arrays)
        blob = zstd.ZstdCompressor(level=1, write_checksum=True).compress(
            buf.getvalue()
        )
    elif encoding == LEGACY:
        np.savez_compressed(buf, **arrays)
        blob = buf.getvalue()
    else:
        raise ValueError("Unknown tree cache encoding")
    info = dict(
        point_encoding=encoding, point_output_sha256=hashlib.sha256(blob).hexdigest()
    )
    target = payload_path(meta_path, info)
    tmp = target.with_suffix(target.suffix + ".tmp")
    tmp.write_bytes(blob)
    tmp.replace(target)
    return info


def read_tile(path, meta=None):
    if meta is None:
        meta = json.loads(path.read_text())
    blob = verified_bytes(path, meta)
    delta = meta.get("point_encoding") == DELTA
    if delta:
        import zstandard as zstd

        n = meta["buffered_returns"]
        # The five vectors total twelve bytes per point plus NPY and ZIP headers.
        if (
            not isinstance(n, int)
            or n <= 0
            or not 12 * n <= zstd.frame_content_size(blob) <= 12 * n + 8192
        ):
            raise ValueError("Unexpected tree checkpoint size")
        blob = zstd.ZstdDecompressor().decompress(blob, allow_extra_data=False)
    with np.load(io.BytesIO(blob), allow_pickle=False) as data:
        result = dict(data)
    if delta:
        validate(result, n)
        for name in DELTAS:
            a = result[name]
            np.cumsum(a, dtype=a.dtype, out=a)
        if result["core"].sum() != meta["core_returns"]:
            raise ValueError("Tree checkpoint ownership differs")
    return result
