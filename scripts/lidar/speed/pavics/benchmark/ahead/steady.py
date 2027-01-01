"""Retest the faster download schedule without the unsuccessful worker layout."""

from choose_ahead import choose
from confirm import accepted, labels

original = "f36090011583f2c9e7ae471f48b25756756fa695bb924c1861fb4b8dc00ad7f0"
steady = "f4310e6f176ef81a3b32afe70c60b36dbea3ce9c7f6ba17c99603f8ff6b1bec1"
options = dict(pipeline=True, layout=False, reader=False, terrain=False, lead_seconds=240)


def check_layout(rows, layout):
    assert choose(rows)["pipeline"]
    assert not accepted(rows, layout) and layout["retries"] > rows[0]["retries"]
    assert layout["build"]["shared_workers.py"] == original
    assert (layout["groups"], layout["threads"]) == (12, 3)


def select(rows, layout, tuned):
    check_layout(rows, layout)
    normal, ahead = rows[:2]
    assert tuned["build"] == {**normal["build"], "shared_workers.py": steady}
    assert tuned["label"] == "confirm" and tuned["lead_seconds"] == 240
    assert tuned["pipeline"] and not tuned["reader"] and not tuned["terrain"]
    assert (tuned["groups"], tuned["threads"]) == (10, 4)
    assert tuned["binary"] == normal["binary"]
    for k in ("inputs", "products"):
        assert tuned[k] == normal[k]
    assert tuned["timings"].keys() == normal["timings"].keys()
    assert all(a > 0 and b > 0 for a, b in tuned["timings"].values())
    assert 0 < tuned["tiles_s"] <= tuned["seconds"] and 0 < tuned["peak"] <= 10
    assert 0 < tuned["rss"] < 96 and tuned["io"] == 6 and 0 < tuned["window"] <= 24
    if (
        tuned["retries"] <= normal["retries"]
        and tuned["seconds"] < normal["seconds"]
        and tuned["tiles_s"] < normal["tiles_s"]
        and tuned["advance_s"] > ahead["advance_s"]
        and tuned["overlap"] > 0
    ):
        return tuned
    # The first replay already verified the unchanged 10 x 4 layout and the
    # original lead estimate together. Never promote the failed layout run.
    return ahead


def replay():
    from checkpoint import digest, get, guard, release, root, store
    from trial import preflight, prior, q, trial

    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=prior)
        rows = [get(release / f"{name}.json") for name in labels]
        layout = get(release / "layout.json")
        check_layout(rows, layout)
        assert digest(release / "original_workers.py") == original
        build = preflight()
        assert build == {**layout["build"], "shared_workers.py": steady}
        assert not (release / "confirm.json").exists()
        row = trial("confirm", q.polygons(), release / "cache", build, settings=options)
        store(release / "confirm.json", row)
        print("Selected schedule", select(rows, layout, row)["label"], flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    replay()
