"""Plot measured LiDAR coordinates and their associated instance assignments."""

import json
import os
from pathlib import Path

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle


def draw(study, case, keys, outfile, title, note):
    tags = case["tags"]
    p = np.array(case["points"])
    colors = ["#37e7bd", "#ff9161", "#72b7ff", "#ffdc61"]
    by_id = {id: colors[i] for i, id in enumerate(tags)}
    loc = np.isin(p[:, 3], tags)
    x, y, z = p[:, :3].T / 100.0
    theta = np.deg2rad(case["angle"])
    side = x * np.cos(theta) - y * np.sin(theta)
    w = max(abs(side[loc])) + 0.26
    base = "#112e32"
    ink = "#103837"
    fig = plt.figure(figsize=(15.6, 8.3), facecolor="#fcfbf6")

    def label(a, b, t, **kwargs):
        fig.text(
            a, b, t, **dict({"color": ink, "va": "center", "fontsize": 12}, **kwargs)
        )

    label(
        0.038,
        0.951,
        "PGMAPS     /     INDIVIDUAL TREE REVIEW",
        color="#136f61",
        weight="bold",
        fontsize=12,
    )
    label(
        0.964,
        0.951,
        "BORFIT    /    " + case["plot"] + "    /    BRITISH COLUMBIA",
        ha="right",
        fontsize=11,
        color="#416761",
        weight="bold",
    )
    label(0.037, 0.882, title, fontsize=25, weight="bold")
    label(0.038, 0.825, note, color="#435f5a", fontsize=13)
    step = 0.94 / len(keys)
    for j, m in enumerate(keys):
        left = 0.035 + j * step
        width = step - 0.012
        fig.add_artist(
            Rectangle(
                (left, 0.113),
                width,
                0.66,
                transform=fig.transFigure,
                color=base,
                zorder=-1,
            )
        )
        rows = case["info"][m or "column"]
        if m:
            ids = p[:, 4 + list(study["names"]).index(m)]
            owners = {
                r["match"]: r["manual"]
                for r in sorted(rows, key=lambda r: r["iou"])
                if r["match"] > 0
            }
            marked = np.array([owners.get(i, -1) for i in ids])
            heading = study["names"][m]
            count = str(sum(r["match"] > 0 for r in rows)) + "/" + str(len(tags))
        else:
            marked = p[:, 3]
            heading = "Manual IDs"
            count = "BC"
        label(
            left + 0.011,
            0.74,
            heading,
            weight="bold",
            fontsize=11 if len(heading) > 17 else 13,
            color="white",
        )
        label(
            left + width - 0.01, 0.74, count, color="#abded3", ha="right", fontsize=12
        )
        ax = fig.add_axes([left + 0.006, 0.237, width - 0.012, 0.463], facecolor=base)
        ax.set(xlim=(-w, w), ylim=(1.8, case["height"] + 0.42))
        ax.axis("off")
        for h in np.arange(5, case["height"] + 0.1, 5):
            ax.axhline(h, color="#285156", lw=0.75, zorder=0)
            ax.text(
                -w * 0.98, h + 0.15, str(int(h)) + " m", color="#a9c9c6", fontsize=8
            )
        rem = loc & (marked <= 0)
        ax.scatter(side[rem], z[rem], s=1.5, c="#859a99", lw=0, alpha=0.85)
        for id, col in by_id.items():
            use = marked == id
            ax.scatter(side[use], z[use], s=2.3, c=col, lw=0, alpha=0.92)
        for i, r in enumerate(rows):
            pos = left + width * (i + 0.5) / len(tags)
            label(
                pos,
                0.207,
                "#" + str(tags[i]),
                fontsize=11,
                weight="bold",
                ha="center",
                color=colors[i],
            )
            label(
                pos,
                0.166,
                ("{:.1%}".format(r["iou"]) if m else f"{r['kept'] + r['missed']:,}"),
                fontsize=11,
                ha="center",
                color="white",
                weight="bold",
            )
        label(
            left + width / 2,
            0.132,
            "Full-plot IoU" if m else "Returns per tree",
            ha="center",
            color="#b4d2ce",
            fontsize=9,
        )
    label(
        0.038,
        0.073,
        "Colour marks unique matches at 50% IoU. Grey marks other or missing assignments. Percentages show each tree’s best overlap.",
        fontsize=11,
    )
    label(
        0.038,
        0.034,
        "Full-depth projection with horizontal enlargement for visibility. Source  ·  Kruse et al. (2026), BorFIT, PANGAEA.980505, CC BY 4.0.",
        fontsize=10,
        color="#526d65",
    )
    plt.savefig(outfile, dpi=135)
    plt.close(fig)


if __name__ == "__main__":
    study = json.loads(Path("gallery.json").read_text())
    out = Path(os.environ.get("REPORT", "."))
    draw(
        study,
        study["cases"][0],
        [None, "graph", "SCFI", "pair"],
        out / "Four-trees.png",
        "Two methods found all four trees. They disagreed on tree 46.",
        "The fine search kept all 756 returns from tree 46 and added 406 from tree 58. SCATR FIV2 kept 428 and added none.",
    )
    draw(
        study,
        study["cases"][0],
        [None, "TYZJ4E", "FF3D", "SCATR", "SCFI"],
        out / "External-models.png",
        "How the pretrained models separated the same four trees",
        "The two SCATR models use different training data. FIV2 assigns distinct IDs to trees 46 and 58. The ALS model groups them together.",
    )
