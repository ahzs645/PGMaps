"""Identify complete matching FAIB packages. No substitution of mosaic pixels."""

import hashlib
import io
import json
from pathlib import Path
import re
import time
from urllib.request import Request, urlopen
import zipfile

BASE = "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/"
INDEX = "FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX_20261216151700.dbf"
ARCHIVE_SHA = "a2e8c20e6362e9f6fa7e37e00ef340855c242d1391d149c475ed076dfcc7c208"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def index_rows(path):
    import shapefile

    if sha(path) != ARCHIVE_SHA:
        raise ValueError("Review the index version before rebuilding the queue exclusions")
    with zipfile.ZipFile(path) as z:
        db = shapefile.Reader(dbf=io.BytesIO(z.read(INDEX)))
        return [
            [r["map_tile"], r["file"], r["objstore"]]
            for r in db.iterRecords(fields=["map_tile", "file", "status", "objstore"])
            if r["status"] == "faib_complete" and r["objstore"] and r["file"]
        ]


def archive_member(url, sheet, filename):
    """Read the ZIP central directory only. Require the correct sheet, dates and raster."""
    dates = re.search(r"_(\d{8}_\d{8})\.laz$", filename, re.I)
    if not dates or url != f"{BASE}bc_{sheet}_xli_bcalb_{dates[1]}_FAIB.zip":
        raise ValueError("Check FAIB acquisition")
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"Range": "bytes=-32768"}), timeout=30) as resp:
                span = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", resp.headers.get("Content-Range", ""))
                if resp.status != 206 or resp.url != url or not span:
                    raise ValueError("Unexpected object response")
                start, end, size = map(int, span.groups())
                tail = resp.read(32769)
                if end + 1 != size or len(tail) != size - start or len(tail) > 32768:
                    raise ValueError("Incomplete ZIP directory")
            with zipfile.ZipFile(io.BytesIO(tail)) as z:
                prefix = f"bc_{sheet}_xli_bcalb_{dates[1]}_bem_chm_"
                (chm,) = [
                    i
                    for i in z.infolist()
                    if Path(i.filename).name.startswith(prefix)
                    and i.filename.lower().endswith(".tif")
                    and i.file_size
                    and i.compress_size
                ]
                return dict(archive=url, member=chm.filename, bytes=chm.file_size, crc=chm.CRC)
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 + attempt)


def key(tile):
    return tile["sheet"].replace("_", "").upper(), tile["filename"].lower()


def audit(root, folder):
    read = lambda p: json.loads(p.read_bytes())
    index = {(s.upper(), f.lower()): u for s, f, u in read(folder / "completed.json")}
    counts = {"full": 0, "partial": 0, "none": 0}
    plans = {}
    for area in read(root / "queue.json"):
        i = area["id"]
        d = root / "products" / f"OA-{i:04d}"
        if (d / "run.json").exists():
            continue
        path = root / "plans" / f"{i}.json"
        tiles = read(path)["tiles"]
        if not tiles or len(tiles) != area["tiles"]:
            raise ValueError("Plan changed")
        n = sum(key(t) in index for t in tiles)
        counts["full" if n == len(tiles) else "partial" if n else "none"] += 1
        if n != len(tiles) or d.exists():
            continue
        entries = {}
        for tile in tiles:
            k = key(tile)
            entries[tile["sheet"]] = archive_member(index[k], *k)
            if len(entries) % 20 == 0:
                print("checked", i, len(entries), flush=True)
        if len(entries) != len(tiles):
            raise ValueError("Repeated sheet")
        plans[str(i)] = dict(name=area["name"], plan_sha256=sha(path), products=entries)
    return dict(index=INDEX, index_sha256=ARCHIVE_SHA, counts=counts, areas=plans)


if __name__ == "__main__":
    import sys

    if len(sys.argv) == 3 and sys.argv[1] == "--index":
        print(json.dumps(index_rows(Path(sys.argv[2]))))
    elif sys.argv[1:] == ["--audit"]:
        folder = Path(__file__).resolve().parent
        result = audit(Path.cwd(), folder)
        with (folder / "faib.json").open("x") as f:
            json.dump(result, f, indent=1)
        print("checked", result["counts"], list(result["areas"]))
    else:
        raise SystemExit("Use --index PATH or --audit")
