"""Only checked releases may enter the client. Work in the private build directory."""

import gzip
from hashlib import sha256
import json
import struct
from pathlib import Path

from grid import X, Y, W, H, RES

# Year end bounds observations. Allow a full calendar day after the public
# catalogue entry, which is later than the file's HTTP last-modified date.
SOURCES = [
    (
        2019,
        "2021-02-09",
        "07227a4f73ad7e012edd84436ea8d4c681e1275d06cd507f22ca371a9fb25d63",
    ),
    (
        2022,
        "2024-02-28",
        "a014bf7f22b1e47266fa20e09bf9ad4ba97178f03911fd67a318265c834cd9cc",
    ),
]
# A later WFS download may have different coordinates despite an unchanged
# change-date field. Require a fresh boundary audit before replacing the grid.
for name, digest in [
    ("rows.bin", "57514762ab4bf962f6c582e8a69ce896118a889dae6e17586519a689e56b57af"),
    ("zones.json", "e4d34924b2618070ea159cfc6cca8af73ecf14d810e2b6df35137acc15780672"),
]:
    if sha256(Path(name).read_bytes()).hexdigest() != digest:
        raise ValueError(f"{name} changed. Check map history before repacking.")

editions = []
for year, available, checksum in SOURCES:
    assert Path(f"{year}.sha").read_text().split()[0] == checksum
    rows = json.loads(Path(f"stats{year}.json").read_text())
    editions.append(
        dict(observed=f"{year}-12-31", available=available, sha256=checksum, rows=rows)
    )
header = dict(
    version=1,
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
raw = struct.pack("<I", len(metadata)) + metadata + Path("rows.bin").read_bytes()
path = (
    Path(__file__).resolve().parents[2]
    / "packages/legal-rules/observations/pg-history.bin"
)
path.write_bytes(gzip.compress(raw, mtime=0))
print(path, path.stat().st_size)
