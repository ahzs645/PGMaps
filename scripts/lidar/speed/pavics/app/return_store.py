"""Bounded Linux RAM scratch for .ret files. Missing capacity uses the usual workspace."""
import os
from pathlib import Path
import struct
import sys
import threading
import psutil


def anonymous_fd():
    """Some Linux Python builds omit os.memfd_create even when glibc has it."""
    if sys.platform != "linux":
        return None
    try:
        if hasattr(os, "memfd_create"):
            fd = os.memfd_create("chm-returns", os.MFD_CLOEXEC)
        else:
            import ctypes

            create = ctypes.CDLL(None, use_errno=True).memfd_create
            create.argtypes = (ctypes.c_char_p, ctypes.c_uint)
            create.restype = ctypes.c_int
            fd = create(b"chm-returns", 1)  # MFD_CLOEXEC
        if fd < 0:
            return None
        if not Path(f"/proc/self/fd/{fd}").exists():
            os.close(fd)
            return None
        return fd
    except (AttributeError, OSError):
        return None


def return_size(source):
    """Reserve for every point, including those the reader may discard."""
    with source.open("rb") as f:
        head = f.read(375)
    if len(head) < 227 or head[:4] != b"LASF":
        return 0
    count = struct.unpack_from("<I", head, 107)[0]
    if struct.unpack_from("<H", head, 94)[0] >= 375 and len(head) == 375:
        count = max(count, struct.unpack_from("<Q", head, 247)[0])
    return 32 + 13 * count if count else 0


class ReturnStore:
    def __init__(self, budget=16 * 2**30):
        self.budget = budget
        self.lock = threading.Lock()
        self.files = {}
        self.reserved = self.peak = 0

    def allocate(self, path, size):
        with self.lock:
            if path in self.files:
                raise ValueError("Duplicate scratch allocation")
            if not size or size + self.reserved > self.budget or psutil.virtual_memory().available < 128 * 2**30:
                return False
            fd = anonymous_fd()
            if fd is None:
                return False
            self.files[path] = fd, size
            self.reserved += size
            self.peak = max(self.peak, self.reserved)
            return True

    def handle(self, path):
        with self.lock:
            if path not in self.files:
                return path, ()
            fd, _ = self.files[path]
            return f"/proc/self/fd/{fd}", (fd,)

    def discard(self, path):
        with self.lock:
            if path in self.files:
                fd, size = self.files.pop(path)
                self.reserved -= size
                os.close(fd)
            else:
                path.unlink(missing_ok=True)

    def release_area(self, area):
        # Called after all futures for the area have stopped, also on failures.
        with self.lock:
            for path in list(self.files):
                if path.parent.parent == area:
                    fd, size = self.files.pop(path)
                    self.reserved -= size
                    os.close(fd)
