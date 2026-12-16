"""Require six complete, identical areas and measured improvement before activation."""

from math import isfinite

BLOCKS = ((295, 320), (497, 279), (337, 669))
COUNTS = {295: 33, 320: 13, 497: 19, 279: 20, 337: 7, 669: 8}
ORDER = (
    ("six", "adaptive", "recover", "eight", "two"),
    ("adaptive", "six", "recover", "two", "eight"),
    ("six", "adaptive", "recover", "eight", "two"),
)
METRICS = (
    "seconds",
    "tiles_s",
    "downloads_s",
    "wire_bytes",
    "saved",
    "retries",
    "injected",
    "resumed",
    "read_s",
    "decompress_s",
    "parse_s",
    "ground_s",
    "bucket_s",
    "load_s",
    "triangulate_cpu_s",
    "heights_cpu_s",
)


def decide(rows):
    if not __debug__:
        raise RuntimeError("Enable assertions")
    assert [(r["block"], r["mode"]) for r in rows] == [(i, v) for i, seq in enumerate(ORDER) for v in seq]
    seen = set()
    for i, ids in enumerate(BLOCKS):
        block = [r for r in rows if r["block"] == i]
        ref = block[0]
        n = sum(COUNTS[k] for k in ids)
        assert {int(k): len(v["tiles"]) for k, v in ref["products"].items()} == {k: COUNTS[k] for k in ids}
        assert len(ref["inputs"]) == n and not seen.intersection(ref["inputs"])
        seen.update(ref["inputs"])
        for t in ref["inputs"].values():
            assert t["returns"] > 100_000_000 and t["bytes"] > 0 and len(t["sha256"]) == 64
        for product in ref["products"].values():
            assert len(product["chm"]) == 64 and all(len(h) == 64 for h in product["tiles"].values())
        for r in block:
            mode = r["mode"]
            assert r["build"] == rows[0]["build"] and r["inputs"] == ref["inputs"]
            assert r["products"] == ref["products"] and r["count"] == n
            assert r["batch"] == (2_000_000 if mode == "two" else 8_000_000)
            assert all(isfinite(r[k]) and r[k] >= 0 for k in METRICS)
            assert 0 < r["rss"] < 96 and 0 < r["peak"] <= 10 and 0 < r["peak_io"] <= 6 + (mode == "adaptive")
            assert 0 < r["downloads_s"] <= r["tiles_s"] <= r["seconds"]
            assert r["read_s"] > 0 and r["decompress_s"] > 0 and r["ground_s"] > 0
            assert r["injected"] == (n if mode == "recover" else 0)
            if mode in ("two", "eight"):
                assert not any(r[k] for k in ("retries", "wire_bytes", "saved", "resumed"))
            else:
                assert r["wire_bytes"] + r["saved"] >= sum(t["bytes"] for t in r["inputs"].values())
    assert len(seen) == 100
    return select(rows)


def select(rows):
    totals = {}
    groups = {}
    for mode in ORDER[0]:
        runs = groups[mode] = [r for r in rows if r["mode"] == mode]
        totals[mode] = {k: round(sum(r[k] for r in runs), 3) for k in METRICS}
        totals[mode]["peak_io"] = max(r["peak_io"] for r in runs)
        totals[mode]["rss"] = max(r["rss"] for r in runs)

    def faster(test, base, *metrics):
        return (
            all(totals[test][k] < totals[base][k] for k in ("seconds", "tiles_s", *metrics))
            and sum(r["seconds"] < c["seconds"] for r, c in zip(groups[test], groups[base])) >= 2
        )

    resume = (
        faster("recover", "six", "downloads_s", "wire_bytes")
        and totals["recover"]["resumed"] >= 95
        and totals["recover"]["saved"] > 0
    )
    adaptive = (
        faster("adaptive", "six", "downloads_s")
        and all(r["peak_io"] == 7 for r in groups["adaptive"])
        and totals["adaptive"]["retries"] <= totals["six"]["retries"]
    )
    smaller = faster("two", "eight", "read_s", "decompress_s")
    return dict(resume=resume, adaptive=adaptive, batch=2_000_000 if smaller else 8_000_000, totals=totals)
