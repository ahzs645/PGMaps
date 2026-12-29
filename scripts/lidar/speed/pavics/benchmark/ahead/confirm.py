"""Recheck trial results before replaying the selected combination with fresh downloads."""

from choose_ahead import choose

labels = ("normal", "ahead", "control", "optimized", "twelve")


def settings(rows):
    choice = choose(rows)
    for row in rows:
        assert row["reader"] == row["terrain"] == (row["label"] in ("optimized", "twelve"))
        assert row["pipeline"] == (row["label"] == "ahead")
    # Only combine the two Rust switches when both stages and the full run improved.
    # Independently confirm an isolated stage winner if the other stage regressed.
    reader = choice["reader"]["faster"]
    terrain = choice["terrain"]["faster"]
    if reader and terrain and not choice["combined"]:
        reader = terrain = False
    layout = choice["layout_12x3"] and all(rows[4][k] < rows[2][k] for k in ("seconds", "tiles_s"))
    # If the four-minute estimate admitted the next area under three minutes
    # before assembly, try the upper end of the requested range in confirmation.
    lead = 300 if rows[1]["advance_s"] < 180 else 240
    return dict(
        pipeline=choice["pipeline"],
        layout=layout,
        reader=reader,
        terrain=terrain,
        lead_seconds=lead if choice["pipeline"] else 0,
    )


def accepted(rows, final):
    opts = settings(rows)
    normal = rows[0]
    assert final["label"] == "confirm" and final["build"] == normal["build"]
    assert all(final[key] == opts[key] for key in ("reader", "terrain", "pipeline", "lead_seconds"))
    assert (final["groups"], final["threads"]) == ((12, 3) if opts["layout"] else (10, 4))
    assert final["binary"] == (rows[3] if opts["reader"] or opts["terrain"] else normal)["binary"]
    assert final["inputs"] == normal["inputs"] and final["products"] == normal["products"]
    assert final["timings"].keys() == normal["timings"].keys()
    assert all(a > 0 and b > 0 for a, b in final["timings"].values())
    assert 0 < final["tiles_s"] <= final["seconds"] and 0 < final["peak"] <= final["groups"]
    assert 0 < final["rss"] < 96 and final["io"] == 6
    assert 0 < final["window"] <= (24 if opts["pipeline"] else 12)
    if opts["pipeline"]:
        assert final["advance_s"] > 0 and final["overlap"] > 0
    return (
        any(opts.values())
        and final["retries"] <= normal["retries"]
        and final["seconds"] < normal["seconds"]
        and final["tiles_s"] < normal["tiles_s"]
    )


def replay():
    from checkpoint import get, guard, release, root, store
    from trial import preflight, prior, q, trial

    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=prior)
        rows = [get(release / f"{name}.json") for name in labels]
        assert get(release / "choices.json") == choose(rows)
        assert not (release / "cache").exists() and not (release / "confirm.json").exists()
        opts = settings(rows)
        print("Selected for confirmation", opts, flush=True)
        if not any(opts.values()):
            return
        build = preflight()
        assert rows[0]["build"] == build
        row = trial("confirm", q.polygons(), release / "cache", build, settings=opts)
        store(release / "confirm.json", row)
        print("Confirmed improvement", accepted(rows, row), flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    replay()
