"""Array contracts for the Rust trial. Always use the local build."""

import ctypes as ct
from pathlib import Path

import numpy as np

lib = ct.CDLL(str(Path(__file__).resolve().with_name("libtops.so")))


def ptr(dtype):
    return np.ctypeslib.ndpointer(
        dtype=dtype, ndim=2, flags=("C_CONTIGUOUS", "ALIGNED")
    )


lib.tops.argtypes = [
    ptr("f4"),
    ptr("u1"),
    ct.c_size_t,
    ct.c_size_t,
    ct.c_float,
    ct.c_bool,
]
lib.crowns.argtypes = [ptr("f4"), ptr("u1"), ptr("u4"), ct.c_size_t, ct.c_size_t]
lib.tops.restype = lib.crowns.restype = ct.c_bool


def detect(data, minimum=5.0, variable=False):
    if data.ndim != 2 or min(data.shape) < 5:
        raise ValueError("Need at least five rows and columns")
    mask = np.zeros(data.shape, "u1")
    if not lib.tops(
        np.ascontiguousarray(data, "f4"), mask, *data.shape[::-1], minimum, variable
    ):
        raise ValueError("Invalid detector input")
    return mask


def delineate(data, seeds):
    if data.ndim != 2 or seeds.shape != data.shape:
        raise ValueError("Grid mismatch")
    labels = np.zeros(data.shape, "u4")
    if not lib.crowns(
        np.ascontiguousarray(data, "f4"),
        np.ascontiguousarray(seeds, "u1"),
        labels,
        *data.shape[::-1]
    ):
        raise ValueError("Invalid crown input")
    return labels
