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
from sources import SOURCES, PARCELS
from disturbance import SEVERITY, expanded, high_burn, raster, read_events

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


def windows_for(year):
    """A new release changes only the evidence available from that day on."""
    dates = {y: day for y, day, _ in SOURCES}
    start = dates[year]
    end = min((d for d in dates.values() if d > start), default="9999-12-31")
    changes = {m["available"] for m in MASKS + PARCELS + SEVERITY}
    for day in sorted({start} | {d for d in changes if start < d < end}):

        def known(records):
            return [m for m in records if max(m["observed"], m["available"]) <= day]

        tenure = known(MASKS)[-1]
        yield dict(
            since=day,
            tenure=tenure,
            parcels=known(PARCELS)[-1] if tenure["source"] == "agreements" else None,
            severity=known(SEVERITY),
        )


def land_mask(window):
    mask = np.load(f"mask{window['tenure']['shift']}.npy", mmap_mode="r")
    parcel = window["parcels"]
    if not parcel:
        return mask
    # Precedence prevents a double deduction at tenure boundaries.
    return np.where(raster(f"p{parcel['observed'][:4]}.tif") == 1, np.uint8(1), mask)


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


def tally(grid, zones, n, mask, bins, original=None, events=None):
    """Accumulate hectares after whole-patch classification, in row-major order."""
    hist = np.zeros((n, 6, 128), dtype="int64")
    patches = np.zeros((n, 6, 5), dtype="int64")
    added = np.zeros((n, 3), dtype="int64")
    pos = 0
    for j in range(0, H, 250):
        s = slice(j, j + 250)
        idx = zones[s].astype("int32") * 6 + mask[s]
        hist += np.bincount((idx * 128 + grid[s]).ravel(), minlength=hist.size).reshape(
            hist.shape
        )
        young = (grid[s] & 64) > 0
        source = idx[young]
        stop = pos + len(source)
        patches += np.bincount(
            source * 5 + bins[pos:stop], minlength=patches.size
        ).reshape(patches.shape)
        pos = stop
        if original is not None:
            extra = (
                young & ((original[s] & 64) == 0) & ((mask[s] == 0) | (mask[s] == 5))
            )
            signal = events[s][extra]
            # Credit age-supported VRI events before adding any severe burn.
            reason = np.where(signal == 1, 0, np.where(signal == 2, 1, 2))
            added += np.bincount(
                zones[s][extra] * 3 + reason, minlength=added.size
            ).reshape(added.shape)
    assert pos == len(bins)
    return hist, patches, added


def cores(grid, zones, n, mask):
    from summarise import interior

    inside = np.zeros((n, 6, 2), dtype="int64")
    for i, bit in enumerate([8, 16]):
        cells = interior(grid, bit)
        region = zones[cells].astype("int32") * 6
        inside[:, :, i] = np.bincount(region + mask[cells], minlength=n * 6).reshape(
            n, 6
        )
        del cells, region
    return inside


def distribution(patches):
    by_class = patches / 16
    young = by_class.sum(axis=1)
    return dict(
        patches=(by_class[0] + by_class[5]).tolist(),
        excluded=young[1:5].tolist(),
        unresolved=young[5],
    )


def measure(year, window):
    keys = json.loads(Path("zones.json").read_text())
    raw = json.loads(Path(f"stats{year}.json").read_text())
    zones = np.load("zones.npy", mmap_mode="r")
    vri = np.load(f"vri{year}.npy", mmap_mode="r")
    n = len(keys) + 1
    last = window["severity"][-1]["year"] - 2000 if window["severity"] else 0
    mask = land_mask(window)
    hist, patches, _ = tally(
        vri, zones, n, mask, np.load(f"classes{year}.npy", mmap_mode="r")
    )
    inside = cores(vri, zones, n, mask)
    events = read_events(year)
    scenario = expanded(vri, events, high_burn(last))
    adjusted, bins, added = tally(
        scenario,
        zones,
        n,
        mask,
        np.load(f"newclasses{year}-{last}.npy", mmap_mode="r"),
        vri,
        events,
    )
    del events
    # A young stand confirmed by age was already an edge. Only severe burns
    # can change the age-based interior. Re-test the cores before clipping.
    changed = cores(scenario, zones, n, mask) if last else inside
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
        alternate = None
        if stock:
            stock = net_stock(stock, hist[a].sum(axis=0), inside[a].sum(axis=0))
            bit = 8 if stock["age"] == 121 else 16
            flags = np.arange(128)
            old = (
                adjusted[a].sum(axis=0)[:, (flags & (bit + 2)) == bit + 2].sum(axis=1)
                / 16
            )
            core = changed[a].sum(axis=0)[:, 0 if bit == 8 else 1] / 16
            alternate = dict(
                old=old[0] + old[5],
                interior=core[0] + core[5],
                removedOld=old[1:5].sum(),
                removedInterior=core[1:5].sum(),
            )
            assert (
                alternate["interior"] <= stock["interior"]
                and alternate["old"] <= stock["old"]
            )
        gross = patches[b].sum(axis=0)
        assert np.array_equal(gross.sum(axis=0) / 16, raw[i]["patches"])
        baseline = distribution(gross)
        effects = dict(
            **distribution(bins[b].sum(axis=0)),
            added=(added[b].sum(axis=0) / 16).tolist(),
            stock=alternate,
        )
        assert sum(effects["patches"]) == sum(baseline["patches"]) + sum(
            effects["added"]
        )
        rows.append(dict(raw[i], stock=stock, **baseline, effects=effects))
    return dict(**window, rows=rows)


def screen(year):
    result = [measure(year, w) for w in windows_for(year)]
    Path(f"scoped{year}.json").write_text(json.dumps(result))


if __name__ == "__main__":
    if sys.argv[1] == "masks":
        make_masks()
    else:
        screen(int(sys.argv[1]))
