"""Physical-first worker placement and checks for the two-block SMT comparison."""

from math import isfinite
from statistics import mean

BLOCKS = ((295, 320), (497, 279))
COUNTS = {295: 33, 320: 13, 497: 19, 279: 20}
ORDER = ((40, 48, 56), (56, 48, 40))


def placement(physical, usage, threads):
    """Use one logical CPU per core first, then siblings of the least busy cores."""
    if threads not in (40, 48, 56) or len(physical) != 40:
        raise ValueError("Expected 40 physical cores and a measured pool size")
    cores = sorted(physical.values(), key=lambda group: mean(usage[i] for i in group))
    pairs = [sorted(group, key=lambda i: usage[i]) for group in cores]
    if any(len(group) != 2 for group in pairs) or len({i for g in pairs for i in g}) != 80:
        raise ValueError("Expected 80 distinct allowed logical CPUs in pairs")
    ids = [pair[0] for pair in pairs] + [pair[1] for pair in pairs[: threads - 40]]
    return [",".join(map(str, ids[i : i + 4])) for i in range(0, threads, 4)]


def choose(rows):
    if not __debug__:
        raise RuntimeError("Enable assertions")
    assert [(r["block"], r["threads"]) for r in rows] == [(j, n) for j, seq in enumerate(ORDER) for n in seq]
    for row in rows:
        j = row["block"]
        n = row["threads"]
        control = rows[0 if j == 0 else 5]
        assert row["products"] == control["products"] and row["build"] == rows[0]["build"]
        assert row["inputs"] == rows[0]["inputs"] and len(row["inputs"]) == 64
        assert set(row["products"]) == set(map(str, BLOCKS[j]))
        for key, area in row["products"].items():
            assert len(area["tiles"]) == COUNTS[int(key)] and len(area["chm"]) == 64
            assert all(len(h) == 64 for h in area["tiles"].values())
        assert 0 < row["tiles_s"] <= row["seconds"] and isfinite(row["seconds"])
        assert 0 < row["rss"] < 96 and 0 < row["peak"] <= n // 4 and 0 < row["rust_peak"] <= n // 4
        assert len(row["groups"]) == n // 4 and all(len(g.split(",")) == 4 for g in row["groups"])
        assert len({v for g in row["groups"] for v in g.split(",")}) == n
        assert row["cores"] == 40 and row["quiet"] and len(row["quiet"]) == 6
        assert quiet(row["quiet"])
    timings = {}
    winners = []
    for n in ORDER[0]:
        pair = [r for r in rows if r["threads"] == n]
        timings[str(n)] = dict(
            seconds=round(sum(r["seconds"] for r in pair), 3),
            tiles_s=round(sum(r["tiles_s"] for r in pair), 3),
            rss=max(r["rss"] for r in pair),
            peak_rust_threads=[4 * r["rust_peak"] for r in pair],
            full_samples=sum(r["full_samples"] for r in pair),
            holds=sum(r["holds"] for r in pair),
            throttled_samples=sum(r["throttled_samples"] for r in pair),
        )
        if n == 40:
            continue
        # A faster aggregate alone can result from an unusually quiet block.
        if all(
            r["rust_peak"] == n // 4
            and r["full_samples"] > 0
            and r["seconds"] < ref["seconds"]
            and r["tiles_s"] < ref["tiles_s"]
            for r, ref in zip(pair, (rows[0], rows[-1]))
        ):
            winners.append(n)
    winner = min(winners, key=lambda n: timings[str(n)]["seconds"], default=40)
    return dict(threads=winner, timings=timings)


def quiet(samples):
    # Each sample covers five seconds. The background on this shared server
    # was typically 52–55% when the production workers were stopped.
    return len(samples) == 6 and min(samples) >= 0 and mean(samples) <= 55 and max(samples) <= 60
