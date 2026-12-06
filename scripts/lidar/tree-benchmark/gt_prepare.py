"""Field truth for the tree methods: FAIB's permanent sample plots (PSPs) whose every live tree is mapped,
measured within a year of a LidarBC flight over them, cropped from the LidarBC point clouds.

    python3 gt_prepare.py MANIFEST.json TREES.csv OUT [--sites a,b]

MANIFEST.json and TREES.csv come from the plot search (see README): the PSP visits chosen, each with its
plot design and the LidarBC tiles round it, and FAIB's tree detail rows for those sites (ground plot
compilations, version 3, Open Government Licence - British Columbia). For each plot, OUT/plots/<site>.laz
is the point cloud CROP_M either side of the plot centre, in the tile's CRS, and OUT/field/<site>.csv its
trees: position from the plot centre by azimuth (degrees from north, as recorded) and horizontal distance,
taken along the ellipsoid from the centre's DGPS position and projected to the tile's CRS. Tiles are read
once, cropped for every plot on them, and deleted.
"""
import csv
import json
import os
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

import laspy
import numpy as np
from pyproj import CRS, Geod, Transformer

CROP_M = 40.0   # plot radius (at most 18 m) + a 20 m buffer for crowns crossing the edge
GEOD = Geod(ellps="GRS80")


def _projcs(wkt: str) -> str:
    """The PROJCS[...] inside a WKT, for compound CRSs written vertical first, which PROJ refuses."""
    i = wkt.index("PROJCS[")
    depth = 0
    for j in range(i, len(wkt)):
        depth += wkt[j] == "["; depth -= wkt[j] == "]"
        if wkt[j] == "]" and depth == 0:
            return wkt[i:j + 1]
    raise ValueError("unbalanced WKT")


def tile_crs(header) -> CRS:
    try:
        crs = header.parse_crs()
    except Exception:  # a compound CRS PROJ will not build: take its horizontal part
        for v in list(header.vlrs) + list(getattr(header, "evlrs", None) or []):
            wkt = getattr(v, "string", None)
            if wkt and "PROJCS[" in wkt:
                return CRS.from_wkt(_projcs(wkt))
        raise
    if crs is None:
        raise ValueError("tile has no CRS")
    return crs.sub_crs_list[0] if crs.is_compound else crs


ZONE_EPSG = {7: 3154, 8: 3155, 9: 3156, 10: 3157, 11: 2955, 12: 2956}  # NAD83(CSRS) / UTM zone n N


def covers_any(url: str, boxes: dict) -> bool:
    """Whether the tile's own bounds reach any plot box, read from its header alone. A listed tile is its
    map sheet, not its coverage: many sheets hold points over only part of their area. Only to skip a
    download, so the zone in the file name will do (a datum's metre or two is well inside the margin)."""
    import io, re
    try:
        req = urllib.request.Request(url, headers={"Range": "bytes=0-374"})
        head = urllib.request.urlopen(req, timeout=60).read()
        off = int.from_bytes(head[96:100], "little")
        req = urllib.request.Request(url, headers={"Range": f"bytes=0-{off - 1}"})
        hd = laspy.LasHeader.read_from(io.BytesIO(urllib.request.urlopen(req, timeout=60).read()))
        z = re.search(r"_utm(\d+)_", url)
        crs = CRS.from_epsg(ZONE_EPSG[int(z.group(1))])
    except Exception as e:  # cannot tell: download it
        print(f"header unread {url}: {e}", flush=True)
        return True
    to = Transformer.from_crs(4326, crs, always_xy=True)
    m = CROP_M + 100
    for lon, lat in boxes.values():
        x, y = to.transform(lon, lat)
        if hd.mins[0] - m <= x <= hd.maxs[0] + m and hd.mins[1] - m <= y <= hd.maxs[1] + m:
            return True
    return False


def download(url: str, dest: Path):
    if dest.exists() and dest.stat().st_size > 0:
        return
    tmp = dest.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=600) as r, open(tmp, "wb") as f:
        while True:
            b = r.read(1 << 24)
            if not b:
                break
            f.write(b)
    tmp.rename(dest)


def crop_tile(path: Path, boxes: dict) -> dict:
    """Points of one tile inside each plot's box, read in chunks. boxes: site -> (lon, lat)."""
    out = {}
    with laspy.open(path) as f:
        crs = tile_crs(f.header)
        to = Transformer.from_crs(4326, crs, always_xy=True)
        centres = {s: to.transform(lon, lat) for s, (lon, lat) in boxes.items()}
        parts = defaultdict(list)
        for pts in f.chunk_iterator(5_000_000):
            x, y = np.asarray(pts.x), np.asarray(pts.y)
            for s, (cx, cy) in centres.items():
                m = (np.abs(x - cx) <= CROP_M) & (np.abs(y - cy) <= CROP_M)
                if m.any():
                    parts[s].append(pts[m].copy())
        for s in boxes:
            out[s] = (f.header, crs, centres[s], parts.get(s, []))
    return out


def field_trees(rows, lon, lat, crs):
    to = Transformer.from_crs(4326, crs, always_xy=True)
    out = []
    for r in rows:
        if r["LV_D"] != "L" or r["S_F"] == "F" or not r["AZIMUTH"] or not r["DISTANCE"]:
            continue
        az, d = float(r["AZIMUTH"]), float(r["DISTANCE"])
        tlon, tlat, _ = GEOD.fwd(lon, lat, az, d)
        x, y = to.transform(tlon, tlat)
        out.append({"tree": r["TREE_NO"], "x": x, "y": y, "az": az, "dist": d, "species": r["SPECIES"],
                    "dbh": r["DBH"], "height": r["HEIGHT"], "height_source": r["HEIGHT_SOURCE"],
                    "crown_class": r["CR_CL"], "broken_top": r["BROKEN_TOP_IND"], "residual": r["RESIDUAL"]})
    return out


def main(manifest, trees_csv, out, only=None):
    out = Path(out); (out / "plots").mkdir(parents=True, exist_ok=True); (out / "field").mkdir(exist_ok=True)
    (out / "tiles").mkdir(exist_ok=True)
    man = [m for m in json.loads(Path(manifest).read_text()) if not only or m["site"] in only]
    trees = defaultdict(list)
    for r in csv.DictReader(open(trees_csv)):
        trees[(r["SITE_IDENTIFIER"], r["VISIT_NUMBER"])].append(r)
    by_tile = defaultdict(list)
    for m in man:
        if not (out / "plots" / f"{m['site']}.laz").exists():
            for t in m["tiles"]:
                by_tile[t["s3Url"]].append(m)
    pending = defaultdict(list)  # site -> parts from each of its tiles
    need = {m["site"]: len(m["tiles"]) for m in man}
    seen = defaultdict(int)
    for k, (url, ms) in enumerate(sorted(by_tile.items()), 1):
        dest = out / "tiles" / url.rsplit("/", 1)[1]
        try:
            boxes = {m["site"]: (m["lon"], m["lat"]) for m in ms}
            if covers_any(url, boxes):
                download(url, dest)
                got = crop_tile(dest, boxes)
            else:
                print(f"tile misses its plots {url}", flush=True)
                got = {}
        except Exception as e:  # a tile that will not read leaves its plots out, by name
            print(f"tile failed {url}: {e}", flush=True)
            got = {}
        finally:
            dest.unlink(missing_ok=True)
        for m in ms:
            s = m["site"]; seen[s] += 1
            if got.get(s) and got[s][3]:
                pending[s].append(got[s])
            if seen[s] < need[s]:
                continue
            got_parts = pending.pop(s, [])
            parts = [(h, p) for h, _, _, ps in got_parts for p in ps]
            if not parts:
                print(f"plot {s}: no points", flush=True); continue
            header, crs, (cx, cy), _ = got_parts[0]
            las = laspy.LasData(laspy.LasHeader(point_format=header.point_format, version=header.version))
            las.header.scales, las.header.offsets = header.scales, header.offsets
            las.header.add_crs(crs)
            arrays = []
            for h, p in parts:
                if p.point_format.id != header.point_format.id:
                    raise ValueError(f"plot {s}: tiles of different point formats")
                a = p.array.copy()
                if not (np.allclose(h.scales, header.scales) and np.allclose(h.offsets, header.offsets)):
                    for dim, k in (("X", 0), ("Y", 1), ("Z", 2)):  # same coordinates, the first tile's integers
                        real = a[dim] * h.scales[k] + h.offsets[k]
                        a[dim] = np.round((real - header.offsets[k]) / header.scales[k]).astype(a[dim].dtype)
                arrays.append(a)
            las.points = laspy.ScaleAwarePointRecord(np.concatenate(arrays), header.point_format,
                                                     header.scales, header.offsets)
            pts = las.points
            las.write(out / "plots" / f"{s}.laz")
            ft = field_trees(trees[(s, m["visit"])], m["lon"], m["lat"], crs)
            with open(out / "field" / f"{s}.csv", "w", newline="") as f:
                w = csv.DictWriter(f, fieldnames=list(ft[0]) if ft else ["tree"]); w.writeheader(); w.writerows(ft)
            m2 = dict(m, centre_x=cx, centre_y=cy, crs=crs.to_wkt(), points=len(pts), field_trees=len(ft))
            (out / "field" / f"{s}.json").write_text(json.dumps(m2))
            print(f"plot {s}: {len(pts)} points, {len(ft)} trees", flush=True)
        print(f"tile {k}/{len(by_tile)} done", flush=True)
    print("GT_DONE")


if __name__ == "__main__":
    only = set(sys.argv[5].split(",")) if len(sys.argv) > 5 and sys.argv[4] == "--sites" else None
    main(sys.argv[1], sys.argv[2], sys.argv[3], only)
