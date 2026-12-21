"""Build the offline review with preferred cases plus explicitly selected best pairs."""

import itertools
import json
import os
from pathlib import Path

import numpy as np
from audit import build_gallery, panels, read

from score import external, labels

names = {
    "column": "PGMaps column",
    "rank": "PGMaps ranker",
    "graph": "Fine 3D search",
    "sat": "SegmentAnyTree",
    "fora": "ForAINet",
    "IMHF3G": "TreeLearn 10 m",
    "TYZJ4E": "TreeLearn small",
    "SCATR": "SCATR · ALS",
    "SCFI": "SCATR · FIV2",
    "FF3D": "ForestFormer3D",
    "plusFI": "Ranker + FIV2",
    "pair": "Ranker + FIV2 + FF3D",
    "hybrid": "Expanded ranker",
}


def choices():
    examples = []

    def add(index, title, heading, methods, note):
        k, tags, *_ = panels[index]
        examples.append((k, tags, title, heading, methods, note))

    add(
        0,
        "Original four",
        "Can each model separate the four trees?",
        ["graph", "SCFI"],
        "This first run matched all four. In a repeat, SCATR lost tree 51. The 14 cm search was developed using this example.",
    )
    add(
        1,
        "Strong four",
        "Two neighbouring crowns shared an ID",
        ["rank", "SCATR"],
        "The original column method gave trees 89 and 90 the same ID. See which alternative recovers both crowns.",
    )
    add(
        2,
        "Close pair",
        "Two crown centres only 1.24 m apart",
        ["SCFI", "FF3D"],
        "This pair was selected for its strong result with the fine 3D search. Compare both transformer predictions.",
    )
    add(
        3,
        "Difficult pair",
        "A finer search can lose a good boundary",
        ["graph", "hybrid"],
        "The old column method found both trees here. Check whether adding external predictions helps the ranker recover them.",
    )
    add(
        4,
        "Another plot",
        "Shorter trees test the limits of the models",
        ["TYZJ4E", "SCATR"],
        "Four trees that the earlier column method matched. Grey returns can reveal a missed tree or an additional fragment.",
    )
    # Best minimum IoU among matched pairs with upper crown centres within 3 m.
    for method, title in [
        ("SCATR", "Best ALS"),
        ("SCFI", "Best FIV2"),
        ("FF3D", "Best FF3D"),
        ("TYZJ4E", "Best small"),
        ("pair", "Best two-model"),
        ("hybrid", "Best five-model"),
    ]:
        rows = [
            r
            for r in read("external-trees")
            if r["method"] == method
            and int(r["matched"]) > 0
            and int(r["points"]) >= 300
        ]
        opts = []
        for a, b in itertools.combinations(rows, 2):
            if a["plot"] != b["plot"]:
                continue
            dist = np.hypot(
                float(a["x"]) - float(b["x"]), float(a["y"]) - float(b["y"])
            )
            if dist <= 3:
                opts.append(
                    (
                        min(float(a["iou"]), float(b["iou"])),
                        a["plot"],
                        [int(a["tree"]), int(b["tree"])],
                        dist,
                    )
                )
        if not opts:
            continue
        _val, k, tags, dist = max(opts)
        examples.append(
            (
                k,
                tags,
                title,
                names[method] + " on its strongest close pair",
                ["rank", method],
                f"Upper crown centres are {dist:.2f} m apart. This example maximizes the lower of the two IoUs among matched pairs within 3 m, with at least 300 returns each.",
            )
        )
    return examples


def make():
    examples = choices()

    def load(k):
        p, y, a = labels(k, external)
        return p, y, {m: a[m] for m in names}

    build_gallery(
        ["external"], names, [(k, t, n, f) for k, t, n, _, _, f in examples], load
    )
    study = json.loads(Path("gallery.json").read_text())
    result = sorted(
        (r for r in study["rows"] if r["group"] == "all"), key=lambda x: -x["f1"]
    )
    study.update(order=[r["method"] for r in result], highlight=result[0]["method"])
    for scene, (_, tags, _, heading, methods, _) in zip(
        study["cases"], examples, strict=True
    ):
        data = np.array(scene["points"])
        for i, m in enumerate(names):
            for r in scene["info"][m]:
                ref = data[:, 3] == r["manual"]
                best = (data[:, 4 + i] == r["candidate"]) & (r["candidate"] > 0)
                assert (ref & best).sum() == r["kept"] and (ref & ~best).sum() == r[
                    "missed"
                ]
                assert (best & ~ref).sum() + r["outside_crop"] == r["foreign"]

        def describe(m, scene=scene, tags=tags):
            a = scene["info"][m]
            return (
                names[m]
                + " matched "
                + str(sum(z["match"] > 0 for z in a))
                + " of "
                + str(len(tags))
                + " trees. "
            )

        scene.update(
            heading=heading,
            methods=methods,
            description="".join(describe(m) for m in methods)
            + "Select an ID to inspect the right panel’s errors.",
        )
    src = Path(os.environ["d"])
    page = (src / "boundary.html").read_text()
    start = page.index('<p class="fine">* The two')
    end = page.index("</p>", start)
    page = (
        page[:start]
        + """<p class="fine">The neural predictions use CPU adapters. Full vendor GPU runs may differ. TreeLearn uses one plot per pass and ForestFormer3D uses one centred pass. SCATR uses both released stages. FF3D means ForestFormer3D. The expanded ranker adds all five new outputs, with the target site excluded during training. SelectAnyTree has no public inference release at this revision. The other 12 plots exclude the original example. The table shows one frozen run. In a repeat with single-thread FIV2, the ranker with FIV2 scored 64.86% F1 and the ranker with both FIV2 and FF3D scored 64.81%. The small lead reversed. The original ranker scored 59.11%."""
        + page[end:]
    )
    page = (
        page.replace('<option value="all">', '<option selected value="all">')
        .replace(
            "The default table excludes that entire plot.",
            "Choose the other 12 plots to exclude it.",
        )
        .replace("The learned ranker always trains", "Each ranker trains")
    )
    page = page.replace("__JS__", (src / "boundary.js").read_text()).replace(
        "__DATA__", json.dumps(study, separators=(",", ":"))
    )
    (Path(os.environ.get("REPORT", ".")) / "BC-model-review.html").write_text(page)


if __name__ == "__main__":
    make()
