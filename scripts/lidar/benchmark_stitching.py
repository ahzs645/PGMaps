"""Replay CPU identity joins on saved cores, with simulated overlaps. No inference."""

import json
import statistics
import time
import numpy as np

import merge_full_pointgroup as now
from review_isolation import INVENTORY, get_points


class ReferenceComponents(now.Components):
    def resolve(self, values):
        result = values.copy()
        valid = result >= 0
        unique, inverse = np.unique(result[valid], return_inverse=True)
        result[valid] = np.array([self.root(x) for x in unique], dtype=np.int32)[
            inverse
        ]
        return result


def reference_join(components, previous, labels, threshold=0.3):
    """Return local-ID mapping and halo assignments; match by source-point IoU."""
    previous = components.resolve(previous)
    result = previous.copy()
    mapping = {}
    old_ids, old_counts = np.unique(previous[previous >= 0], return_counts=True)
    old_sizes = dict(zip(old_ids.tolist(), old_counts.tolist()))
    for local_id in np.unique(labels[labels >= 0]):
        mask = labels == local_id
        ids, counts = np.unique(previous[mask & (previous >= 0)], return_counts=True)
        matches = []
        for old, intersection in zip(ids, counts):
            union = int(mask.sum()) + old_sizes[int(old)] - int(intersection)
            if intersection / union > threshold:
                matches.append(int(old))
        if matches:
            global_id = matches[0]
            for other in matches[1:]:
                global_id = components.join(global_id, other)
        else:
            global_id = components.add()
        mapping[int(local_id)] = global_id
        result[mask & (result < 0)] = global_id
    return mapping, result


def fixture(a, b, c):
    old = np.full(len(a), -1, dtype=np.int32)
    mask = a >= 0
    unique, old[mask] = np.unique(a[mask], return_inverse=True)
    return old, b, c, len(unique)


def apply(item, baseline):
    a, b, owner, n = item
    cc = ReferenceComponents() if baseline else now.Components()
    cc.parents = list(range(n))
    join = reference_join if baseline else now.stitch_tile
    m, v = join(cc, a, b)
    local = b[owner]
    if baseline:
        ids = np.full(len(local), -1, dtype=np.int32)
        for lab, glob in m.items():
            ids[local == lab] = glob
    else:
        ids = now.map_owner_labels(local, m)
    return cc.parents, m, v, ids


def check(item):
    a = apply(item, True)
    b = apply(item, False)
    assert a[:2] == b[:2] and all(np.array_equal(x, y) for x, y in zip(a[2:], b[2:]))


if __name__ == "__main__":
    data = json.loads((INVENTORY / "inventory.generated.json").read_bytes())
    rng = np.random.default_rng(20261212)
    for i in range(500):
        n = int(rng.integers(0, 500))
        a, b = (
            rng.integers(-2, rng.integers(1, 50), n, dtype=np.int32) for _ in range(2)
        )
        check(fixture(a, b * 28003, rng.random(n) < 0.6))
    tests = {"half_overlap": [], "different_models": []}
    for f in data["support"]["features"]:
        p = get_points(f["properties"]["id"], data)
        x = p[:, 0]
        center = (x.min() + x.max()) / 2
        for k, l in [(5, 6), (6, 5)]:
            a, b = p[:, [k, l]].astype(np.int32).T
            tests["half_overlap"].append(
                fixture(np.where(x < center, a, -1), a, x >= center)
            )
            tests["different_models"].append(fixture(b, a, x >= center))
    out = {}
    for key, items in tests.items():
        for item in items:
            check(item)
        ms = {"old": [], "new": []}
        for k in range(7):
            for baseline in ([True, False] if k % 2 == 0 else [False, True]):
                t = time.perf_counter()
                for item in items:
                    apply(item, baseline)
                ms["old" if baseline else "new"].append(
                    (time.perf_counter() - t) * 1000
                )
        ms["ratio"] = statistics.median(ms["old"]) / statistics.median(ms["new"])

        out[key] = ms
    print(json.dumps(out, indent=2))
