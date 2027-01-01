"""One-time size sample of the paused queue. Fetch only public LAS headers."""

from collections import defaultdict
from http.client import HTTPException, HTTPSConnection
import json
import math
from pathlib import Path
import random
import re
import struct
import sys
import time
from urllib.parse import urlsplit

HOST = "nrs.objectstore.gov.bc.ca"
SEED = 20261216


def parse_header(raw, content_range):
    span = re.fullmatch(r"bytes 0-374/(\d+)", content_range)
    if not span or int(span[1]) <= 375 or len(raw) != 375 or raw[:4] != b"LASF":
        raise ValueError("Expected a 375-byte LAS prefix and total object size")
    size = struct.unpack_from("<H", raw, 94)[0]
    if raw[24] != 1 or size < 227:
        raise ValueError("Unrecognized LAS header")
    count = struct.unpack_from("<I", raw, 107)[0]
    if raw[25] >= 4 and size >= 375:
        count = struct.unpack_from("<Q", raw, 247)[0] or count
    if not count:
        raise ValueError("Missing LAS point count")
    return count, int(span[1])


def header(url):
    parts = urlsplit(url)
    if (parts.scheme, parts.netloc) != ("https", HOST) or parts.query or parts.fragment:
        raise ValueError("Only public LidarBC objects are expected")
    # Use a single connection at a time. Do not follow redirects or read a full object.
    for attempt in range(3):
        conn = HTTPSConnection(HOST, timeout=15)
        try:
            conn.request("GET", parts.path.replace(" ", "%20"), headers={"Range": "bytes=0-374"})
            with conn.getresponse() as response:
                if response.status != 206:
                    raise OSError(f"Unexpected HTTP status {response.status}")
                return parse_header(response.read(376), response.getheader("Content-Range", ""))
        except (OSError, HTTPException):
            if attempt == 2:
                raise
            time.sleep(2 + attempt)
        finally:
            conn.close()


def sample(remaining, fetch=header):
    """One entry per group of up to 40 in each area. Weight by the group size."""
    rng = random.Random(SEED)
    totals = defaultdict(int)
    for tiles in remaining:
        if not tiles:
            continue
        totals["areas"] += 1
        groups = math.ceil(len(tiles) / 40)
        for j in range(groups):
            block = tiles[j * len(tiles) // groups : (j + 1) * len(tiles) // groups]
            points, size = fetch(rng.choice(block)["laz"])
            totals["samples"] += 1
            totals["entries"] += len(block)
            totals["estimated_points"] += points * len(block)
            totals["estimated_bytes"] += size * len(block)
            if totals["samples"] % 100 == 0:
                print("Headers checked", totals["samples"], file=sys.stderr, flush=True)
    return dict(seed=SEED, **totals)


def backlog(root, checkpoint):
    for area in json.loads((root / "queue.json").read_bytes()):
        key = str(area["id"])
        if key in checkpoint["complete"]:
            continue
        receipts = checkpoint["partial"].get(key, {})
        plan = json.loads((root / "plans" / (key + ".json")).read_bytes())
        yield [t for t in plan["tiles"] if t["sheet"] not in receipts]


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "--sample":
        raise SystemExit("From the private queue root use --sample RELEASE/checkpoint.json")
    cp = json.loads(Path(sys.argv[2]).read_bytes())
    result = sample(backlog(Path.cwd(), cp))
    print(json.dumps(result, indent=2))
