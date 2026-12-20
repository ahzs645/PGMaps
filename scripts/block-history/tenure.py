"""Dated Prince George land masks. Build once, then apply after landscape measurement."""

import gzip
import json
import sys
from hashlib import sha256
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import rasterize

from grid import H, W, TRANSFORM
from sources import SOURCES

# Ordered by cutoff. Each three-bit class is stored alongside the six-bit order unit.
# The first two reconstruct agreement records. The third replaces them with a
# province-wide ownership snapshot (one primary designation per cell).
MASKS = [
    dict(source="agreements", observed="2020-01-15", available="2020-01-16", shift=6),
    dict(source="agreements", observed="2021-01-13", available="2021-01-14", shift=9),
    dict(source="ownership", observed="2024-12-17", available="2024-12-20", shift=12),
]
LAYER_HASHES = {
    "": "945841a7c613d3fd9973b76980508ca2c126845e062a1d89e003732e3ba7655c",
    "_ADDITION": "3537bf71b39a4993fe98ec086c58efda150c734c5cc412a5a5ad43aba6af1b27",
    "_DELETION": "b3b970b66be60012a058553b1d23fd582ae86eb4d94ce0ada422db19a0a506bf",
}
OWNERSHIP = "1c6f5bff0b19e30064106b381af9318bc477e172c48994739285498daa931aa5"
PIXELS = "c16af17083f46f1152c7130e650cbccab96b64f1e493575dd739e11c26613400"


def ownership_classes():
    """Same four exclusion groups as oldForest/landBase.ts. Keep code 78."""
    lut = np.zeros(256, dtype="uint8")
    lut[40:60] = lut[80:90] = 1
    lut[72], lut[77], lut[79] = 2, 3, 4
    # Missing and unresolved cells stay in the proxy, with their own warning.
    lut[0] = lut[91] = 5
    return lut


def load_features(suffix):
    with gzip.open(f"tfl{suffix}.json.gz") as f:
        page = json.load(f)
    rows = page["features"]
    digest = sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()
    if digest != LAYER_HASHES[suffix] or len(rows) != int(page["numberMatched"]):
        raise ValueError(f"Recheck history and completeness for FADM_TFL{suffix}")
    return rows


def effective(row, day):
    fields = row["properties"]
    start = fields["EFFECTIVE_DATE"]
    stamp = fields["WHEN_UPDATED"]
    end = fields["RETIREMENT_DATE"]
    return bool(
        start
        and stamp
        and max(start[:10], stamp[:10]) <= day
        and (not end or end[:10] > day)
    )


def agreements(sources, day, size=(H, W), transform=TRANSFORM):
    """Apply only dated changes to the matching licence, from its agreement onward."""
    result = np.zeros(size, dtype="uint8")
    for record in sources[""]:
        if not effective(record, day):
            continue
        p = record["properties"]
        shapes = [(record["geometry"], 2)]
        changes = []
        for layer, code in [("_ADDITION", 2), ("_DELETION", 0)]:
            for amendment in sources[layer]:
                a = amendment["properties"]
                if (
                    effective(amendment, day)
                    and p["FOREST_FILE_ID"]
                    and a["FOREST_FILE_ID"] == p["FOREST_FILE_ID"]
                    and a["EFFECTIVE_DATE"] >= p["EFFECTIVE_DATE"]
                ):
                    changes.append(
                        (
                            a["EFFECTIVE_DATE"],
                            a["WHEN_UPDATED"],
                            code,
                            amendment["geometry"],
                        )
                    )
        shapes.extend(
            (g, code) for _, _, code, g in sorted(changes, key=lambda item: item[:3])
        )
        # Avoid erasing an overlapping licence when a deletion is rasterized.
        if changes:
            part = rasterize(shapes, out_shape=size, transform=transform, dtype="uint8")
            np.maximum(result, part, out=result)
        else:
            rasterize(shapes, out=result, transform=transform)
    return result


def make_masks():
    zones = np.load("zones.npy", mmap_mode="r")
    if zones.max() >= 64:
        raise ValueError("Too many units for locator encoding")
    sources = {key: load_features(key) for key in LAYER_HASHES}
    for meta in MASKS:
        if meta["source"] == "agreements":
            values = agreements(sources, meta["observed"])
        else:
            if sha256(Path("Ownership.zip").read_bytes()).hexdigest() != OWNERSHIP:
                raise ValueError("Unexpected ownership edition")
            with rasterio.open("ownership.tif") as src:
                assert (
                    src.shape == (H, W)
                    and src.transform == TRANSFORM
                    and src.crs.to_epsg() == 3005
                )
                pixels = src.read(1)
            if sha256(pixels).hexdigest() != PIXELS or np.any(pixels[zones > 0] == 0):
                raise ValueError(
                    "Ownership grid changed or incomplete. Check linearization of curved boundaries."
                )
            values = ownership_classes()[pixels]
            del pixels
        np.save(f"mask{meta['shift']}.npy", values)
        print(meta, np.bincount(values[zones > 0], minlength=6) / 16, flush=True)
        del values
    masks = [
        (m["shift"], np.load(f"mask{m['shift']}.npy", mmap_mode="r")) for m in MASKS
    ]
    with open("masked-rows.bin", "wb") as f:
        for i, row in enumerate(zones):
            packed = row.astype("<u2")
            for shift, mask in masks:
                packed |= mask[i].astype("<u2") << shift
            packed[row == 0] = 0
            end = np.r_[np.flatnonzero(packed[1:] != packed[:-1]) + 1, W]
            f.write(np.column_stack((end, packed[end - 1])).astype("<u2").tobytes())


def masks_for(year):
    """Pair vintages only when their availability intervals intersect."""
    dates = {y: day for y, day, _ in SOURCES}
    end = min((v for v in dates.values() if v > dates[year]), default="9999-12-31")
    for i, meta in enumerate(MASKS):
        until = MASKS[i + 1]["available"] if i + 1 < len(MASKS) else "9999-12-31"
        if meta["available"] < end and dates[year] < until:
            yield meta


def net_stock(stock, h, inside):
    """Check the gross stock against the original analysis before deducting land."""
    flags = np.arange(128)
    bit = 8 if stock["age"] == 121 else 16
    base = h[:, (flags & 2) > 0].sum(axis=1) / 16
    old = h[:, (flags & (bit + 2)) == bit + 2].sum(axis=1) / 16
    unknown = h[:, (flags & 6) == 2].sum(axis=1) / 16
    core = inside[:, 0 if bit == 8 else 1] / 16
    assert [base.sum(), old.sum(), unknown.sum(), core.sum()] == [
        stock[key] for key in ("base", "old", "unknown", "interior")
    ]
    return dict(
        stock,
        base=base[0] + base[5],
        old=old[0] + old[5],
        interior=core[0] + core[5],
        unknown=unknown[0] + unknown[5],
        excluded=base[1:5].tolist(),
        unresolved=base[5],
        removedOld=old[1:5].sum(),
        removedInterior=core[1:5].sum(),
    )


def screen(year):
    from summarise import interior

    keys = json.loads(Path("zones.json").read_text())
    raw = json.loads(Path(f"stats{year}.json").read_text())
    zones = np.load("zones.npy", mmap_mode="r")
    vri = np.load(f"vri{year}.npy", mmap_mode="r")
    bins = np.load(f"classes{year}.npy", mmap_mode="r")
    output = []
    n = len(keys) + 1
    for meta in masks_for(year):
        mask = np.load(f"mask{meta['shift']}.npy", mmap_mode="r")
        # Axes: order map code, land category, inventory flags or patch class.
        hist = np.zeros((n, 6, 128), dtype="int64")
        patches = np.zeros((n, 6, 5), dtype="int64")
        pos = 0
        for j in range(0, H, 250):
            s = slice(j, j + 250)
            idx = zones[s].astype("int32") * 6 + mask[s]
            hist += np.bincount(
                (idx * 128 + vri[s]).ravel(), minlength=hist.size
            ).reshape(hist.shape)
            source = idx[(vri[s] & 64) > 0]
            stop = pos + len(source)
            patches += np.bincount(
                source * 5 + bins[pos:stop], minlength=patches.size
            ).reshape(patches.shape)
            pos = stop
        assert pos == len(bins)
        output.append((meta, mask, hist, patches, np.zeros((n, 6, 2), dtype="int64")))
    assert output
    for i, bit in enumerate([8, 16]):
        # Exclusions change the accounting area. Do not grow artificial edges.
        cells = interior(vri, bit)
        region = zones[cells].astype("int32") * 6
        for _, mask, _, _, inside in output:
            inside[:, :, i] = np.bincount(
                region + mask[cells], minlength=n * 6
            ).reshape(n, 6)
        del cells, region
    result = []
    for meta, _, hist, patches, inside in output:
        rows = []
        for i, (d, u, k) in enumerate(keys):
            a = [
                j
                for j, (district, unit, _) in enumerate(keys, 1)
                if (district, unit) == (d, u)
            ]
            b = [
                j
                for j, (district, _, ndu) in enumerate(keys, 1)
                if (district, ndu) == (d, k)
            ]
            stock = raw[i]["stock"]
            if stock:
                stock = net_stock(stock, hist[a].sum(axis=0), inside[a].sum(axis=0))
            by_class = patches[b].sum(axis=0) / 16
            assert np.array_equal(by_class.sum(axis=0), raw[i]["patches"])
            young = by_class.sum(axis=1)
            rows.append(
                dict(
                    raw[i],
                    stock=stock,
                    patches=(by_class[0] + by_class[5]).tolist(),
                    excluded=young[1:5].tolist(),
                    unresolved=young[5],
                )
            )
        result.append(dict(tenure=meta, rows=rows))
    Path(f"scoped{year}.json").write_text(json.dumps(result))


if __name__ == "__main__":
    if sys.argv[1] == "masks":
        make_masks()
    else:
        screen(int(sys.argv[1]))
