"""Validate complete paired evidence. The two switches affect separate Rust processes."""

from math import isfinite

BLOCKS = ((295,), (180,), (206,), (497, 320))
COUNTS = {295: 33, 180: 40, 206: 24, 497: 19, 320: 13}
SWITCHES = ("PGMAPS_GUARDED_CM", "PGMAPS_CANOPY_BOUNDS")
FLAGS = {"control": (0, 0), "both": (1, 1), "parse": (1, 0), "canopy": (0, 1)}
FIELDS = ("parse", "read", "decompress", "heights", "triangulate", "ground", "product", "bucket")
REQUIRED = {"parse": ("parse", "read"), "canopy": ("heights", "ground", "product")}


def order(mode):
    assert mode in FLAGS and mode != "control"
    return [(j, m) for j in range(len(BLOCKS)) for m in ((mode, "control") if j % 2 else ("control", mode))]


def validate(rows, mode):
    if not __debug__:
        raise RuntimeError("Enable assertions")
    assert [(r["block"], r["mode"]) for r in rows] == order(mode)
    seen = set()
    for j, ids in enumerate(BLOCKS):
        a, b = rows[2 * j : 2 * j + 2]
        assert a["products"] == b["products"] and a["hashes"] == b["hashes"]
        # A first pair recorded under the previous limit remains valid
        # within that pair only. It cannot authorize a higher limit.
        archived = j == 0 and mode == "both" and len(a["groups"]) == len(b["groups"]) == 10
        if not (j == 0 and mode != "both" and len(a["groups"]) == 10):
            assert a["groups"] == b["groups"]
        assert set(a["products"]) == {str(i) for i in ids}
        keys = set()
        for i in ids:
            area = a["products"][str(i)]
            assert len(area["chm"]) == 64 and len(area["tiles"]) == COUNTS[i]
            assert all(len(h) == 64 for h in area["tiles"].values()) and not keys.intersection(area["tiles"])
            keys.update(area["tiles"])
        assert not seen.intersection(keys)
        seen.update(keys)
        assert set(a["hashes"]) == keys
        for item in a["hashes"].values():
            assert set(item) == {"r.ret", "edge.border", "bem.f32", "chm.f32"}
            assert all(len(h) == 64 for h in item.values())
        for row in (a, b):
            assert row["inputs"] == rows[0]["inputs"] and len(row["inputs"]) == 64
            assert row["binaries"] == rows[0]["binaries"] and len(set(row["binaries"])) == 2
            assert row["build"]["rs_tile"] == row["binaries"][int(row["mode"] != "control")]
            assert row["flags"] == list(FLAGS[row["mode"]])
            old_pair = archived or (
                j == 0 and mode != "both" and row["mode"] == "control" and len(row["groups"]) == 10
            )
            workers = 10 if old_pair else 2
            assert 0 < row["rss"] < 96 and 0 < row["peak"] <= workers
            assert len(row["groups"]) == workers and all(len(g.split(",")) == 4 for g in row["groups"])
            assert len({c for g in row["groups"] for c in g.split(",")}) == workers * 4
            assert 0 < row["tiles_s"] <= row["seconds"] and isfinite(row["seconds"])
            assert set(row["times"]) == keys
            for t in row["times"].values():
                assert all(isfinite(t[k]) and t[k] > 0 for k in FIELDS)
                assert t["guarded"] == bool(row["flags"][0])
    assert len(seen) == 129


def aggregate(rows, mode):
    validate(rows, mode)
    series = []
    for j in range(len(BLOCKS)):
        pair = {r["mode"]: r for r in rows[2 * j : 2 * j + 2]}
        a, b = pair["control"], pair[mode]
        for r in (a, b):
            item = {
                k: r[k]
                for k in ("block", "mode", "tiles_s", "seconds", "rss", "peak", "cpu", "throttled", "samples")
            }
            item["workers"] = len(r["groups"])
            if item["workers"] == 2:
                item.update(account_peak=r["account_peak"], account_mean=r["account_mean"])
            item["count"] = len(r["times"])
            item.update({k: round(sum(t[k] for t in r["times"].values()), 3) for k in FIELDS})
            if r is b:
                item["wins"] = {
                    k: sum(t[k] < a["times"][name][k] for name, t in b["times"].items()) for k in FIELDS
                }
            series.append(item)
    return series


def select(series, mode):
    assert __debug__ and mode in ("both", "parse", "canopy")
    assert [(r["block"], r["mode"]) for r in series] == [(j, k) for j in range(4) for k in ("control", mode)]
    base, trial = series[::2], series[1::2]
    for r in series:
        assert r["count"] == sum(COUNTS[i] for i in BLOCKS[r["block"]])
        assert all(isfinite(r[k]) and r[k] > 0 for k in (*FIELDS, "tiles_s", "seconds"))
    totals = {}
    for k in (*FIELDS, "tiles_s", "seconds"):
        a, b = (round(sum(row[k] for row in copies), 3) for copies in (base, trial))
        blocks = sum(t[k] < c[k] for c, t in zip(base, trial))
        tiles = sum(t["wins"][k] for t in trial) if k in FIELDS else None
        # Require the new CPU budget to win independently of historical timings.
        pairs = [(c, t) for c, t in zip(base, trial) if c["workers"] == t["workers"] == 2]
        assert len(pairs) >= 3
        limited = dict(
            control=round(sum(c[k] for c, t in pairs), 3),
            candidate=round(sum(t[k] for c, t in pairs), 3),
            blocks=sum(t[k] < c[k] for c, t in pairs),
            files=sum(t["count"] for c, t in pairs),
            tiles=sum(t["wins"][k] for c, t in pairs) if k in FIELDS else None,
        )
        totals[k] = dict(control=a, candidate=b, blocks=blocks, tiles=tiles, limited=limited)

    def wins(k):
        t = totals[k]
        reduced = t["limited"]
        return (
            t["candidate"] < t["control"]
            and t["blocks"] >= 3
            and (t["tiles"] is None or t["tiles"] > 64)
            and reduced["candidate"] < reduced["control"]
            and reduced["blocks"] >= 2
            and (reduced["tiles"] is None or reduced["tiles"] * 2 > reduced["files"])
        )

    passed = [
        flag for flag, keys in REQUIRED.items() if mode in ("both", flag) and all(wins(k) for k in keys)
    ]
    faster = wins("tiles_s") and wins("seconds")
    eligible = passed == (["parse", "canopy"] if mode == "both" else [mode]) and faster
    return dict(mode=mode, passed=passed, totals=totals, faster=faster, eligible=eligible)
