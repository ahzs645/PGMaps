"""Freeze the existing queue, retaining the known unresolved footprint failure."""

from checkpoint import collect, digest, guard, root

baseline = root / "releases/ahead-3wj3bm8l"
previous = "e37425dbee7aa51d88561f3d93c4868f59274cc0703f2b70c33ebf25072875ae"
# Keep this failure and its seven receipts visible. Never bypass a footprint check.
issues = {
    "568": "Footprint mismatch bc_093m061_2_2_2_xyes_12_utm09_2018.laz zone=9 grid=[885262, 1181081, 1614, 1442]"
}


if __name__ == "__main__":
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        assert digest(root / "engine.json") == previous
        collect(baseline=baseline, expected_issues=issues)
