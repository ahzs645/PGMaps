"""Selective laz-rs decoding and native packing into the tile_products buffers."""

import ctypes as c
import math
from pathlib import Path

import laspy
import numpy as np


def buffers(count, scratch=None, mode="w+"):
    """Three float32 arrays and one boolean, optionally in a shared memory file."""
    types = (np.float32, np.float32, np.float32, np.bool_)
    if scratch is None:
        return [np.empty(count, dtype) for dtype in types]
    data = np.memmap(scratch, dtype="u1", shape=(13 * count,), mode=mode)
    return [np.ndarray(count, dtype=dtype, buffer=data, offset=i * count * 4)
            for i, dtype in enumerate(types)]


def make_reader(library):
    pack = c.CDLL(str(Path(library).resolve())).pack_las14
    ptr = c.c_void_p
    pack.argtypes = [ptr, c.c_size_t, c.c_size_t, ptr, ptr, c.c_double, c.c_double, ptr, ptr, ptr, ptr]
    pack.restype = c.c_size_t
    selection = (laspy.DecompressionSelection.base().decompress_z()
                 .decompress_classification().decompress_flags())

    def read_points(laz, scratch=None):
        with laspy.open(laz, laz_backend=laspy.LazBackend.LazrsParallel,
                        decompression_selection=selection) as reader:
            h = reader.header
            if h.point_format.id not in range(6, 11):
                raise ValueError("Selective packing requires LAS point formats 6 through 10")
            box = (*map(math.floor, h.mins[:2]), *map(math.ceil, h.maxs[:2]))
            n = h.point_count
            scales, offsets = [np.require(v, dtype=np.float64, requirements=["C", "A"])
                              for v in (h.scales, h.offsets)]
            if scales.shape != (3,) or offsets.shape != (3,):
                raise ValueError("Invalid LAS coordinate metadata")
            outputs = buffers(n, scratch)
            kept = total = 0
            for pts in reader.chunk_iterator(8_000_000):
                a = pts.array
                total += len(a)
                if a.ndim != 1 or not a.flags.c_contiguous or a.itemsize < 30 or total > n:
                    raise ValueError("Unexpected LAS buffer")
                size = pack(a.ctypes.data, len(a), a.itemsize, scales.ctypes.data, offsets.ctypes.data,
                            box[0], box[3], *(v[kept:].ctypes.data for v in outputs))
                if size > len(a):
                    raise ValueError("Invalid packed point count")
                kept += size
            if total != n:
                raise ValueError(f"Expected {n} points, read {total}")
            return h.parse_crs(), box, *(v[:kept] for v in outputs), n

    return read_points
