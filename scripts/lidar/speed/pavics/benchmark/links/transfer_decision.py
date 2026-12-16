"""Check the paired 85-tile trial and choose the shared transfer limit."""

from math import isfinite

BLOCKS = ((295, 320), (497, 279))
ORDER = ((6, 10), (10, 6))
COUNTS = {295: 33, 320: 13, 497: 19, 279: 20}


def choose(rounds):
    if not __debug__:
        raise RuntimeError("Enable assertions for release checks")
    assert len(rounds) == 4
    seen = set()
    sums = {}
    for n in (6, 10):
        sums[n] = dict(seconds=0, tiles_s=0, downloads_s=0, retries=0)
    for j, ids in enumerate(BLOCKS):
        pair = rounds[2 * j : 2 * j + 2]
        assert tuple(x["limit"] for x in pair) == ORDER[j]
        old, new = sorted(pair, key=lambda r: r["limit"])
        assert old["products"] == new["products"] and old["inputs"] == new["inputs"]
        assert old["build"] == new["build"]
        assert {int(i): len(v["tiles"]) for i, v in old["products"].items()} == {i: COUNTS[i] for i in ids}
        for v in old["products"].values():
            assert len(v["chm"]) == 64 and all(len(h) == 64 for h in v["tiles"].values())
        assert len(old["inputs"]) == sum(COUNTS[i] for i in ids)
        for k, t in old["inputs"].items():
            assert (
                k not in seen and len(t["sha256"]) == 64 and t["returns"] > 100_000_000 and t["bytes"] > 0
            )
            seen.add(k)
        for r in pair:
            n = r["limit"]
            assert r["peak_io"] == n and 0 < r["peak"] <= 10 and r["rss"] < 96
            assert 0 < r["downloads_s"] <= r["tiles_s"] <= r["seconds"] and isfinite(r["seconds"])
            assert r["retries"] >= 0
            for k in sums[n]:
                sums[n][k] += r[k]
    assert len(seen) == 85 and all(r["build"] == rounds[0]["build"] for r in rounds)
    # Compare wall time through readback, the whole tile phase, and the span
    # until the last validated download. Stage sums across threads are not wall times.
    faster = all(sums[10][k] < sums[6][k] for k in ("seconds", "tiles_s", "downloads_s"))
    limit = 10 if faster and sums[10]["retries"] <= sums[6]["retries"] else 6
    return dict(
        transfers=limit,
        timings={str(k): v for k, v in sums.items()},
        count=len(seen),
        source_bytes=sum(x["bytes"] for r in rounds[::2] for x in r["inputs"].values()),
        returns=sum(x["returns"] for r in rounds[::2] for x in r["inputs"].values()),
    )
