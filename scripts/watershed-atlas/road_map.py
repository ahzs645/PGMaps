"""Draw the Graham Lake trials and cross-check area exchange using exported GIS features."""

import json
import sys
from pathlib import Path

import matplotlib
import numpy as np
import rasterio
import shapely as sh
from pyproj import Transformer

matplotlib.use("Agg")
from matplotlib import pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import Patch
from shapely.plotting import plot_polygon


def draw(folder):
    rows = json.loads((folder / "graham-road-results.json").read_text())
    features = json.loads((folder / "graham-road-layers.geojson").read_text())["features"]
    project = Transformer.from_crs(4326, 3157, always_xy=True).transform

    def geom(f):
        return sh.transform(sh.geometry.shape(f["geometry"]), project, interleaved=False)

    shapes = {
        (f["properties"]["scenario"], f["properties"]["role"]): geom(f)
        for f in features
        if f["properties"]["role"] != "stream-design"
    }
    base = shapes["existing", "catchment"]
    outlet = shapes["existing", "outlet"]
    road = shapes["all", "alignment"]
    with rasterio.open(folder / "graham-road-ground.tif") as tif:
        z = tif.read(1, masked=True).filled(np.nan)
        left, bottom, right, top = tif.bounds
    dy, dx = np.gradient(z)
    light = np.clip(0.88 + 0.58 * (dx - dy), 0.47, 1)
    ink, blue, rust, green, gold = "#132f39", "#177f95", "#bd542c", "#1d7c5f", "#efae24"
    fig = plt.figure(figsize=(14, 8), facecolor="white")

    def label(x, y, text, size=10, color=ink, weight="normal", **kw):
        fig.text(x, y, text, fontsize=size, color=color, weight=weight, **kw)

    label(
        0.04,
        0.94,
        "PG MAPS    /    FORESTRY ROADS                                   GRAHAM LAKE    •    DENMAN ISLAND, BC",
        10,
        green,
        "bold",
    )
    label(0.04, 0.867, "Two pipe locations give similar areas but different crossing paths", 22, ink, "bold")
    label(
        0.04,
        0.82,
        "One downstream outlet drains 4.4191 ha on existing ground. Each trial uses the same hypothetical road and 1 m terrain grid.",
        13,
    )
    handles = [
        Patch(color=blue, label="Shared ground"),
        Patch(color=rust, label="Lost to outlet"),
        Patch(color=green, label="Gained by outlet"),
        Line2D([], [], color=ink, lw=2, label="Road centreline"),
        Line2D([], [], color="#044d73", lw=1.5, label="Design stream"),
        Line2D([], [], marker="o", color=ink, markerfacecolor=gold, lw=0, label="Fixed outlet"),
    ]
    fig.legend(
        handles=handles,
        loc="lower left",
        bbox_to_anchor=(0.033, 0.75),
        frameon=False,
        ncol=6,
        fontsize=10,
        labelcolor=ink,
    )
    for i, (r, title) in enumerate(
        zip(rows, ["Fill only", "Pipe at 97.22 m", "Pipe at 100.00 m"], strict=True)
    ):
        x = 0.04 + 0.315 * i
        label(x, 0.709, f"0{i + 1}    {title}", 14, ink, "bold")
        ax = fig.add_axes([x, 0.283, 0.29, 0.404])
        ax.imshow(light, extent=[left, right, bottom, top], cmap="Greys_r", vmin=0, vmax=1)
        design = shapes[r["id"], "catchment"]
        if not base.is_valid or not design.is_valid:
            raise ValueError("Invalid catchment geometry")
        shared = base.intersection(design)
        gained = design.difference(base)
        lost = base.difference(design)
        for g, key in [
            (base, "existingAreaHa"),
            (design, "designAreaHa"),
            (gained, "gainedHa"),
            (lost, "lostHa"),
        ]:
            if abs(g.area - r[key] * 10000) > 0.1:
                raise ValueError(f"Mismatch in exported {key}")
        if abs(shared.area / base.union(design).area - r["overlapFraction"]) > 1e-6:
            raise ValueError("Mismatch in exported overlap")
        for region, color in [(lost, rust), (shared, blue), (gained, green)]:
            for poly in sh.get_parts(region):
                if poly.geom_type == "Polygon" and not poly.is_empty:
                    plot_polygon(
                        poly,
                        ax=ax,
                        facecolor=color,
                        edgecolor=color,
                        alpha=0.6,
                        linewidth=0.52,
                        add_points=False,
                    )
        for f in features:
            if f["properties"]["scenario"] == r["id"] and f["properties"]["role"] == "stream-design":
                ax.plot(*geom(f).xy, color="#044d73", linewidth=1)
        ax.plot(*road.xy, color=ink, lw=2)
        ax.scatter(*outlet.xy, s=56, color=gold, edgecolors=ink, zorder=4)
        ax.set(xlim=(370055, 370545), ylim=(5488385, 5488775))
        ax.axis("off")
        ax.plot([0.276, 0.276 + 100 / 490], [0.15, 0.15], color=ink, lw=2, transform=ax.transAxes)
        ax.text(0.276, 0.17, "100 m", transform=ax.transAxes, fontsize=9, color=ink)
        ax.text(
            0.06, 0.87, "N\n↑", ha="center", transform=ax.transAxes, color=ink, weight="bold", fontsize=10
        )
        label(
            x,
            0.242,
            f"{r['designAreaHa']:.4f} ha    /    {100 * r['overlapFraction']:.3f}% overlap",
            13,
            ink,
            "bold",
        )
        label(x, 0.205, f"Gained {r['gainedHa']:.4f} ha    ·    Lost {r['lostHa']:.4f} ha", 10)
        hit = r["crossings"][0]["through"]
        note = (
            "Trace enters the pipe channel"
            if hit
            else "Trace misses the pipe channel"
            if r["pipeCount"]
            else "No pipe in this design"
        )
        label(x, 0.16, note, 11, green if hit else rust, "bold")
    label(
        0.04,
        0.106,
        "Overlap is the intersection divided by the union of the two upstream areas. A trace starts where an existing stream enters the road footprint.",
        10,
    )
    label(
        0.04,
        0.071,
        "Planning trial only. Confirm the channel, inverts and flow in the field. Neither a routed path nor high overlap proves hydraulic capacity or fish passage.",
        10,
    )
    label(
        0.04,
        0.029,
        "Source    LiDARBC 2018–19    /    Open Government Licence – British Columbia    /    EPSG:3157    /    2 ha stream threshold    /    400 m buffer",
        9,
        "#496470",
    )
    fig.savefig(folder / "graham-road-review.pdf", dpi=200)
    plt.close(fig)


if __name__ == "__main__":
    draw(Path(sys.argv[1]))
