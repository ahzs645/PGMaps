"""Verify the matched inputs and timed output records before selecting any settings."""

from pathlib import Path
import math


def choose(network, paired, scheduled):
    # Both concurrency settings must have processed exactly the same files.
    assert [(run["group"], run["transfers"]) for run in network] == [(0, 6), (0, 8), (1, 8), (1, 6)]

    def index(run):
        return {(r["i"], r["sheet"]): r["download_bytes"] for r in run["rows"]}

    scope = set()
    for left, right in (network[:2], network[2:]):
        group = index(left)
        assert group == index(right) and len(group) == 23 and not scope.intersection(group)
        assert sum(group.values()) == left["bytes"] == right["bytes"]
        assert left["sha256"] == right["sha256"] and len(left["sha256"]) == len(group)
        scope.update(group)
    times = {n: sum(r["seconds"] for r in network if r["transfers"] == n) for n in (6, 8)}
    retries = {n: sum(len(r["retries"]) for r in network if r["transfers"] == n) for n in (6, 8)}
    assert all(math.isfinite(r["seconds"]) and r["seconds"] > 0 for r in network)
    transfers = 8 if times[8] < times[6] and retries[8] <= retries[6] else 6
    rows = paired["rows"]
    summary = paired["summary"]
    assert {(r["i"], r["k"]) for r in rows} == scope and len(rows) == summary["n"] == 46
    assert sum(r["returns"] for r in rows) == summary["returns"] and summary["peak"] <= 10
    for r in rows:
        assert set(r["digests"]) == {"edge.border", "r.ret"}
        assert r["old"]["file"] == r["new"]["file"] and r["old"]["border"] == r["new"]["border"]
        assert all(0 < r[method]["seconds"] < 1600 for method in ["old", "new"])
    for method in ["old", "new"]:
        assert round(sum(r[method]["seconds"] for r in rows), 3) == summary[method]
    wins = sum(r["new"]["seconds"] < r["old"]["seconds"] for r in rows)
    assert wins == summary["wins"]
    reader = "new" if summary["new"] < summary["old"] and wins > len(rows) / 2 else "old"
    cfg = scheduled["settings"]
    assert cfg["transfers"] == transfers and cfg["reader"] == summary[reader + "_binary"]
    wanted = {(i, p) for i in (206, 312) for p in ("grid", "dense")}
    for name in ("rounds", "mosaics"):
        assert len(scheduled[name]) == 4 and {(r["id"], r["policy"]) for r in scheduled[name]} == wanted
    rounds = scheduled["rounds"]
    for row in rounds:
        assert row["peak_workers"] <= 10 and row["experiment"] == cfg and row["seconds"] > 0
        assert {r["sheet"] for r in row["tiles"]} == {k for i, k in scope if i == row["id"]}

    def tile_hashes(method):
        return {
            (r["id"], t["sheet"]): t["sha256"] for r in rounds if r["policy"] == method for t in r["tiles"]
        }

    assert tile_hashes("grid") == tile_hashes("dense")
    for i in (206, 312):
        assert len({r["sha256"] for r in scheduled["mosaics"] if r["id"] == i}) == 1
    wall = {p: sum(r["seconds"] for r in rounds if r["policy"] == p) for p in ["grid", "dense"]}
    assert wall == scheduled["seconds"]
    return dict(
        transfers=transfers,
        transfer_seconds=times,
        retries=retries,
        reader=reader,
        binary=cfg["reader"],
        read_seconds={m: summary[m] for m in ("old", "new")},
        wins=wins,
        schedule="dense" if wall["dense"] < wall["grid"] else "grid",
        schedule_seconds=wall,
    )
