"""Only checked releases may enter the client. Work in the private build directory."""

import gzip
from hashlib import sha256
import json
import struct
from pathlib import Path

from grid import X, Y, W, H, RES

from sources import SOURCES
from tenure import masks_for

# A later WFS download may have different coordinates despite an unchanged
# change-date field. Require a fresh boundary audit before replacing the grid.
for name, digest in [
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
    assert windows and [window["tenure"] for window in windows] == list(masks_for(year))
    for window in windows:
        editions.append(
            dict(
                observed=f"{year}-12-31", available=available, sha256=checksum, **window
            )
        )
header = dict(
    version=2,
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
raw = struct.pack("<I", len(metadata)) + metadata + Path("masked-rows.bin").read_bytes()
path = (
    Path(__file__).resolve().parents[2]
    / "packages/legal-rules/observations/pg-history.bin"
)
path.write_bytes(gzip.compress(raw, mtime=0))
print(path, path.stat().st_size)
