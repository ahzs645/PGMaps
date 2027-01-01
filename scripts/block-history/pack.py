"""Only checked releases may enter the client. Work in the private build directory."""

import gzip
from hashlib import sha256
import json
import struct
import numpy as np
from pathlib import Path

from grid import X, Y, W, H, RES

from sources import SOURCES, FIRES
from tenure import windows_for

# A later WFS download may have different coordinates despite an unchanged
# change-date field. Require a fresh boundary audit before replacing the grid.
for name, digest in [
    ("signals.bin", "d8188c80d01e41eb5910e53e464002f8b06452d462ff4c7366ceafd69a6e62d2"),
    (
        "signals.json",
        "a1e01608b0e76d1282db650e57ed7115c648e06488b1b4a9a8c5e898ff814637",
    ),
    (
        "masked-rows.bin",
        "8640497208d9402e0d6aa6a3deee698949981524aafe5f689cdf80c70b6a4a5c",
    ),
    ("rows.bin", "57514762ab4bf962f6c582e8a69ce896118a889dae6e17586519a689e56b57af"),
    ("zones.json", "e4d34924b2618070ea159cfc6cca8af73ecf14d810e2b6df35137acc15780672"),
]:
    if sha256(Path(name).read_bytes()).hexdigest() != digest:
        raise ValueError(f"{name} changed. Check map history before repacking.")

editions = []
for year, available, checksum in SOURCES:
    assert Path(f"{year}.sha").read_text().split()[0] == checksum
    windows = json.loads(Path(f"scoped{year}.json").read_text())
    assert windows and [
        {k: v for k, v in w.items() if k != "rows"} for w in windows
    ] == list(windows_for(year))
    for window in windows:
        editions.append(
            dict(
                observed=f"{year}-12-31", available=available, sha256=checksum, **window
            )
        )
# Encode run lengths and dictionary indices in separate columns. This
# reduces both mobile transfer and the size of the decompressed browser map.
runs = np.fromfile("signals.bin", dtype="<u2").reshape(-1, 3)
lengths = np.diff(runs[:, 0], prepend=0)
lengths[1:][runs[:-1, 0] == W] += W
assert lengths.min() > 0 and lengths.sum() == W * H
pairs = runs[:, 1].astype("uint32") | (runs[:, 2].astype("uint32") << 16)
entries, refs = np.unique(pairs, return_inverse=True)
assert len(entries) <= 65536
signals = json.loads(Path("signals.json").read_text())
header = dict(
    version=3,
    locations=(entries & 65535).tolist(),
    signals=[signals[i] for i in entries >> 16],
    perimeters=FIRES,
    x=X,
    y=Y,
    resolution=RES,
    width=W,
    height=H,
    keys=json.loads(Path("zones.json").read_text()),
    mapAvailable="2014-12-12",
    editions=editions,
)
metadata = json.dumps(header, separators=(",", ":")).encode()
raw = (
    struct.pack("<I", len(metadata))
    + metadata
    + np.array([lengths, refs], dtype="<u2").tobytes()
)
path = (
    Path(__file__).resolve().parents[2]
    / "packages/legal-rules/observations/pg-history.bin"
)
path.write_bytes(gzip.compress(raw, mtime=0))
print(path, path.stat().st_size)
