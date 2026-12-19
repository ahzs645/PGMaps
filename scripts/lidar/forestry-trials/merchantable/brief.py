"""Print the forestry comparison from the stored held-out predictions and measured plots."""

import os
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from common import ids, read, sheet, y
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.patches import Rectangle

out = Path(os.getenv("REPORT", "."))
ink = "#123c39"
teal = "#03796d"
light = "#e1ede7"
grey = "#4e6766"
orange = "#b85622"
bg = "#fcfaf5"


def page(num, section, title, sub):
    fig = plt.figure(figsize=(14, 8.1), facecolor=bg)

    def put(x, y, title, sz=12, c=ink, b=False, side="left"):
        fig.text(
            x,
            y,
            title,
            fontsize=sz,
            color=c,
            ha=side,
            va="center",
            weight="bold" if b else "normal",
        )

    put(0.04, 0.951, "PGMAPS    /    " + section.upper(), 11, teal, True)
    put(
        0.96,
        0.951,
        "BRITISH COLUMBIA     /     " + str(num).zfill(2),
        10,
        grey,
        True,
        "right",
    )
    put(0.04, 0.872, title, 25, ink, True)
    put(0.04, 0.805, sub, 12, grey)
    return fig, put


def report():
    stats = read("volume", "result")
    val = {(r["method"], r["predictor"], r["holdout"]): r for r in stats}
    cases = [
        ("canopy", "area", "Canopy height × cover"),
        ("raw5", "count", "Whitebox 5 cm density"),
        ("raw5", "raw75", "75% Whitebox + 25% canopy"),
        ("FF3D", "blend_count", "75% canopy + 25% ForestFormer3D"),
        ("FF3D", "crown", "ForestFormer3D crown area × height"),
        ("rank", "count", "PGMaps ranker density"),
        ("plusFI", "count", "PGMaps + FIV2 density"),
        ("pair", "count", "PGMaps + FIV2 + ForestFormer3D density"),
    ]
    with PdfPages(out / "Forester-brief.pdf") as pdf:
        fig, put = page(
            1,
            "Live net volume at 17.5 cm",
            "More detailed tree boundaries did not reliably improve volume",
            "12 BC field plots   /   0.642 ha   /   65.08 m³ compiled live net volume   /   Lower absolute error is better.",
        )
        for x, title in [
            (0.04, "PREDICTOR"),
            (0.405, "SHEET ERROR"),
            (0.704, "BIAS"),
            (0.825, "REGION"),
            (0.945, "BEC ZONE"),
        ]:
            put(x, 0.727, title, 10, grey, True, "left" if x < 0.5 else "right")
        for i, (m, t, name) in enumerate(cases):
            y0 = 0.67 - 0.063 * i
            hi = i in [2, 3]
            if hi:
                fig.add_artist(
                    Rectangle(
                        (0.03, y0 - 0.0315),
                        0.935,
                        0.063,
                        facecolor=light,
                        zorder=-1,
                        transform=fig.transFigure,
                    )
                )
            v = val[m, t, "sheet"]
            put(0.04, y0, name, 11.5, teal if hi else ink, hi)
            w = float(v["wape"])
            fig.add_artist(
                Rectangle(
                    (0.405, y0 - 0.009),
                    0.174 * w / 50,
                    0.018,
                    facecolor=teal if hi else "#779795",
                    transform=fig.transFigure,
                )
            )
            put(0.618, y0, f"{w:.2f}%", 11, ink, True, "right")
            put(
                0.704,
                y0,
                format(float(v["bias"]), "+.2f") + "%",
                11,
                grey,
                False,
                "right",
            )
            for x, g in [(0.825, "region"), (0.945, "zone")]:
                put(
                    x,
                    y0,
                    format(float(val[m, t, g]["wape"]), ".2f") + "%",
                    11,
                    ink,
                    hi,
                    "right",
                )
        put(
            0.04,
            0.159,
            "The ForestFormer3D blend beat Whitebox density on 6 plots and lost on 6. The difference is under 0.03 percentage points.",
            12,
            teal,
            True,
        )
        put(
            0.04,
            0.099,
            "Errors are total absolute plot differences divided by compiled volume. Bias is signed. Each test withheld a whole group before fitting.",
            10.5,
            grey,
        )
        put(
            0.04,
            0.057,
            "Six sheets, three map regions and three BEC zones reuse the same plots. The crown proxy was added after the first comparison.",
            10.5,
            grey,
        )
        fig.savefig(out / "Volume.png", dpi=145)
        pdf.savefig(fig)
        plt.close(fig)
        fig, put = page(
            2,
            "Field comparison",
            "Small net bias hides large errors on individual plots",
            "Each row compares live net volume per hectare on one held-out plot. The 75% canopy blend uses 25% ForestFormer3D density.",
        )
        data = read("predictions", "result")
        series = [
            ("raw5", "count", "Whitebox density", orange),
            ("FF3D", "blend_count", "Canopy blend", teal),
        ]
        ax = fig.add_axes([0.226, 0.18, 0.70, 0.53], facecolor=bg)
        ax.set_xlim(0, 250)
        ax.set_ylim(len(ids) - 0.5, -0.5)
        ax.set_yticks(
            range(len(ids)), labels=[s + "    " + k for s, k in zip(sheet, ids)]
        )
        ax.set_xticks(range(0, 251, 50))
        ax.tick_params(length=0, pad=9, labelsize=10, colors=grey)
        ax.xaxis.grid(True, color="#dfebe5")
        ax.spines[:].set_visible(False)
        ax.scatter(
            y,
            range(len(ids)),
            c=ink,
            s=54,
            marker="D",
            label="Compiled field volume",
            zorder=6,
        )
        for i, (m, t, title, c) in enumerate(series):
            pred = np.array(
                [
                    float(v["predicted"])
                    for v in data
                    if v["holdout"] == "sheet"
                    and v["method"] == m
                    and v["predictor"] == t
                ]
            )
            at = np.arange(len(ids)) + (i - 0.5) * 0.27
            ax.hlines(at, y, pred, colors=c, lw=1.25, alpha=0.8)
            ax.scatter(pred, at, c=c, s=44, label=title, zorder=5)
        ax.legend(
            loc="lower left",
            bbox_to_anchor=(0, 1.01),
            ncol=3,
            frameon=False,
            fontsize=11,
        )
        put(0.042, 0.743, "SHEET            PLOT", 10, grey, True)
        put(0.946, 0.138, "m³/ha", 10, grey, True)
        put(
            0.04,
            0.087,
            "Plot 4047027 measured 233 m³/ha. Whitebox estimated 116 and the canopy blend estimated 114. Both missed about half.",
            12,
            teal,
            True,
        )
        put(
            0.04,
            0.045,
            "The sample contains no independent cruise of the full Gaffney block. These are preliminary research estimates.",
            10,
            grey,
        )
        fig.savefig(out / "Plots.png", dpi=145)
        pdf.savefig(fig)
        plt.close(fig)
        for n in ["Four-trees", "Recovered", "Failed"]:
            fig = plt.figure(figsize=(14, 8.1), facecolor=bg)
            a = fig.add_axes([0, 0, 1, 1])
            a.imshow(plt.imread(out / (n + ".png")))
            a.axis("off")
            pdf.savefig(fig, dpi=145)
            plt.close(fig)


if __name__ == "__main__":
    report()
