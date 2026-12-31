"""Render selected successes and failures with each complete cropped point set."""

import json
import os
from pathlib import Path

import numpy as np
from manual import labels
from sections import draw
from separation.audit import build_gallery

names = {
    "column": "PGMaps ranker",
    "SCFI": "FIV2 · first",
    "SCFI2": "FIV2 · repeat",
    "plusFI": "PG + FI · first",
    "plusFI2": "PG + FI · repeat",
    "pair": "PG + FI + FF · first",
    "pair2": "PG + FI + FF · repeat",
    "fill": "Fill · first",
    "split": "Split · first",
    "fill2": "Fill · repeat",
    "split2": "Split · repeat",
}
examples = [
    (
        "EN22063_10",
        [51, 52, 58, 46],
        "Original four",
        "FIV2 loses tree 51 on the repeat",
        "The same four trees are in both runs. Inspect the turquoise crown and its lower returns. A unique match requires at least 50% overlap.",
        ["SCFI", "SCFI2"],
    ),
    (
        "EN22063_5",
        [4, 5],
        "Recovered tree",
        "Two supported crowns share a candidate",
        "Using the repeat run, the split gives tree 5 its own ID. Its overlap rises from 20% to 75%. Inspect the lower branches on both trees.",
        ["plusFI2", "split2"],
    ),
    (
        "EN22065_10",
        [51, 52],
        "Failed split",
        "A second ID can still misplace the boundary",
        "Tree 51 remains below the match threshold. The overlap for tree 52 falls from 76% to 69%. This example argues for keeping the original boundary.",
        ["plusFI2", "split2"],
    ),
    (
        "EN22063_5",
        [4, 5],
        "Run sensitivity",
        "The ranker changes its mind about tree 5",
        "The first combination separates both trees. The repeat merges them. Compare this view with Recovered tree to see what the split rule repairs.",
        ["plusFI", "plusFI2"],
    ),
]


def main():
    dest = Path(os.getenv("REPORT", "."))
    build_gallery(
        ["result/audit"], names, [(k, t, s, b) for k, t, s, _, b, _ in examples], labels
    )
    study = json.loads(Path("gallery.json").read_text())
    study.update(order=list(names), highlight="plusFI2")
    for scene, (_, tags, _, heading, note, methods) in zip(
        study["cases"], examples, strict=True
    ):
        scene.update(
            heading=heading,
            methods=methods,
            description="Select an ID to isolate the candidate. Switch to Point errors for missed and foreign returns.",
        )
        assert scene["note"] == note
        p = np.array(scene["points"])
        for i, m in enumerate(names):
            for a in scene["info"][m]:
                truth = p[:, 3] == a["manual"]
                best = (p[:, 4 + i] == a["candidate"]) & (a["candidate"] > 0)
                assert (truth & best).sum() == a["kept"] and (truth & ~best).sum() == a[
                    "missed"
                ]
                assert (best & ~truth).sum() + a["outside_crop"] == a["foreign"]
    for i, title, note, filename in [
        (
            0,
            "One of four trees disappears on the repeat",
            "The source cloud is identical. FIV2 no longer returns a match for tree 51 in the single-thread pass.",
            "Four-trees",
        ),
        (
            1,
            "The split recovers a second tree",
            "PGMaps with FIV2 grouped these trees together on the repeat. The split uses vertical returns near both tips.",
            "Recovered",
        ),
        (
            2,
            "Two IDs still leave a poor boundary",
            "The same test separates some returns from tree 51, but too few to match it. Tree 52 loses overlap.",
            "Failed",
        ),
    ]:
        scene = study["cases"][i]
        draw(
            study,
            scene,
            [None, *scene["methods"]],
            dest / (filename + ".png"),
            title,
            note,
        )
    src = Path(__file__).resolve().parents[1] / "separation"
    page = (src / "boundary.html").read_text()
    a = page.index('<p class="fine">* The two')
    b = page.index("</p>", a)
    page = (
        page[:a]
        + '<p class="fine">FI means SCATR FIV2 and FF means ForestFormer3D. The repeat replaces the FIV2 masks with single-thread predictions and refits the ranker. Fill attaches nearby lower returns to supported crowns. Split also separates competing vertical groups. These are exploratory CPU results. This viewer covers drone labels only.'
        + page[b:]
    )
    page = page.replace(
        '<option value="all">', '<option selected value="all">'
    ).replace(
        "The default table excludes that entire plot.",
        "Choose the other 12 plots to exclude it.",
    )
    page = page.replace("__JS__", (src / "boundary.js").read_text()).replace(
        "__DATA__", json.dumps(study, separators=(",", ":"))
    )
    (dest / "Tree-review.html").write_text(page)


if __name__ == "__main__":
    main()
