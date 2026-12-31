"""Select trial options only after complete matched comparisons."""

from collections import Counter
import math


def choose(inputs, paired, mosaics):
    if not __debug__:
        raise RuntimeError("Assertions must be enabled")
    by = {(x["i"], x["key"]): x for x in inputs}
    counts = Counter(i for i, _ in by)
    assert counts == {543: 30, 364: 12, 402: 17} and len(by) == len(inputs) == 59
    assert all(x["returns"] > 100000000 for x in inputs)
    rows = paired["rows"]
    assert len(rows) == 59 and {(r["i"], r["key"]) for r in rows} == set(by)
    assert Counter(r["first"] for r in rows) == {"old": 30, "new": 29}
    assert paired["peak_workers"] <= 10 and paired["peak_gib"] < 96 and paired["peak_scratch"] <= 32 * 2**30
    assert len({(r["old_binary"], r["new_binary"]) for r in rows}) == 1
    for r in rows:
        assert r["returns"] == by[r["i"], r["key"]]["returns"]
        assert r["old"]["file"] == r["new"]["file"] and r["old"]["border"] == r["new"]["border"]
        assert len(r["ram_sha256"]) == len(r["edge_sha256"]) == 64
        assert "utm_table_s" in r["new"]["timings"] and "utm_table_s" not in r["old"]["timings"]
        for k in ("new", "old"):
            timing = r[k]["timings"]
            assert (
                timing["parse_s"] > 0
                and timing["dump_returns_s"] > 0
                and r[k]["load"] > 0
                and r["disk_load"] > 0
            )

    def comparison(left, right):
        assert len(left) == len(right) and all(math.isfinite(s) and s > 0 for s in left + right)
        return dict(
            control=round(math.fsum(left), 4),
            candidate=round(math.fsum(right), 4),
            wins=sum(b < a for a, b in zip(left, right)),
            n=len(left),
        )

    def win(c):
        return c["candidate"] < c["control"] and 2 * c["wins"] > c["n"]

    def stage(k, fn):
        return [fn(r[k]["timings"], r[k]["load"]) for r in rows]

    def compare(fn):
        return comparison(stage("old", fn), stage("new", fn))

    # Include table initialization. Isolate output writes from coordinate conversion.
    projection = compare(lambda t, _: t["parse_s"] + t.get("utm_table_s", 0))
    reader = compare(lambda t, _: t["total_s"] - t["dump_returns_s"])
    scratch = compare(lambda t, load: t["dump_returns_s"] + load)
    disk = comparison([r["old"]["load"] for r in rows], [r["disk_load"] for r in rows])
    ram_vs_disk = comparison(
        [r["old"]["timings"]["dump_returns_s"] + r["disk_load"] for r in rows],
        stage("new", lambda t, load: t["dump_returns_s"] + load),
    )
    methods = mosaics["rows"]
    assert len(methods) == 12
    controls = []
    candidates = []
    for i, n in counts.items():
        block = [x for x in methods if x["i"] == i]
        assert [x["method"] for x in block] == ["deflate", "plain", "plain", "deflate"]
        assert len({x["sha256"] for x in block}) == 1 and all(x["tiles"] == n for x in block)
        controls.extend([block[0], block[3]])
        candidates.extend([block[1], block[2]])

    def mosaic(key):
        return comparison([r[key] for r in controls], [r[key] for r in candidates])

    wall = mosaic("elapsed")
    assembly = mosaic("assembly")
    return dict(
        schedule="grid",
        transfers=6,
        cache_utm=win(projection) and win(reader),
        direct=win(disk),
        ram=win(disk) and win(scratch) and win(ram_vs_disk),
        plain=win(wall) and win(assembly),
        projection=projection,
        reader=reader,
        scratch=scratch,
        disk_reload=disk,
        ram_vs_disk=ram_vs_disk,
        mosaic_wall=wall,
        mosaic_assembly=assembly,
        retained=sum(r["returns"] for r in rows),
        input_bytes=sum(r["download_bytes"] for r in inputs),
        binary=rows[0]["new_binary"],
    )
