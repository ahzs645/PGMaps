"""Write side-by-side held-out road estimates and the updated crossing shortlist."""

from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.ndimage import maximum_filter
from PIL import Image
from matplotlib import use

use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
import rasterio as rio
from terrain import load, sites, output, product, project, raster, read


def page(i):
    b, c, g, _ = load(i)
    meta = read(product(i) / "summary.json")
    x0, y0, x1, y1 = meta["bounds"]
    world = [x0, x1, y0, y1]
    good = np.isfinite(b)
    roads = raster(i, g, good, "dra") | raster(i, g, good, "ften")
    fwa = raster(i, g, good)
    pts = [
        p["properties"]
        for p in read(output / "all-contacts.geojson")["features"]
        if p["properties"]["area_id"] == i
    ]
    with rio.open(output / f"compare-{i}.tif") as src:
        pred = src.read(2)
        bounds = src.bounds
    with rio.open(product(i) / "road-review.tif") as src:
        prior = src.read(3)
    dy, dx = np.gradient(b)
    shade = np.clip(
        (0.45 * dx - 0.45 * dy + 0.65) / np.sqrt(1 + dx * dx + dy * dy), -0.2, 1
    )
    # Fit portrait and landscape pairs to a common, unrotated page.
    fig, axes = plt.subplots(1, 3, figsize=(14, 8.5), dpi=125, facecolor="#f9faf7")
    fig.subplots_adjust(left=0.045, right=0.955, bottom=0.185, top=0.80, wspace=0.065)
    ttl = "#153c39"

    def text(x, y, s, size, color=ttl, **kw):
        fig.text(x, y, s, fontsize=size, color=color, **kw)

    text(
        0.045,
        0.92,
        "STUART–NECHAKO    /    ROAD AND WATER REVIEW                                  OA %s"
        % i,
        10,
        weight="bold",
    )
    text(0.045, 0.852, meta["name"], 25, weight="bold")
    priority = sum(p["priority"] for p in pts)
    new = sum(p["priority"] and not p["was_priority"] for p in pts)
    text(
        0.955,
        0.874,
        f"{good.sum() / 1e6:.2f} km² of terrain    ·    {priority} priority contacts    ·    {new} added",
        13,
        ha="right",
    )
    text(
        0.955,
        0.839,
        "North up     /     BC Albers 3153     /     5 m road ranks",
        9,
        ha="right",
    )

    def draw(ax, a, palette, ext=world, alpha=1.0):
        ax.imshow(
            np.ma.masked_equal(a, 0),
            extent=ext,
            vmin=0.5,
            vmax=len(palette) + 0.5,
            cmap=ListedColormap(palette),
            interpolation="nearest",
            alpha=alpha,
        )

    road = maximum_filter(roads.astype("u1"), size=8)
    for ax, title in zip(
        axes,
        [
            "01    Original trees",
            "02    Transfer + local boosting",
            "03    Mapped roads and streams",
        ],
    ):
        ax.set_xticks([])
        ax.set_yticks([])
        ax.set_facecolor("#e7ecea")
        ax.set_title(title, color=ttl, loc="left", fontsize=13, pad=9, weight="bold")
        for border in ax.spines.values():
            border.set_color("#ccd6ce")
        ax.imshow(shade, extent=world, cmap="gray", vmin=-0.55, vmax=1.12)
        ax.set_xlim(x0, x1)
        ax.set_ylim(y0, y1)
    for ax, rank in zip(axes[:2], [prior, pred]):
        draw(
            ax,
            np.maximum(0, rank.astype("i") - 1),
            ["#ffce60", "#c83225"],
            [bounds.left, bounds.right, bounds.bottom, bounds.top],
        )
        ax.plot([x0 + 60, x0 + 560], [y0 + 60, y0 + 60], color=ttl, lw=2)
    last = axes[2]
    draw(last, road, ["#154d4a"])
    draw(last, maximum_filter(fwa.astype("u1"), size=9), ["#0c75ce"])
    for p in pts:
        if p["priority"]:
            x, y = project(p["longitude"], p["latitude"])
            last.scatter(
                x,
                y,
                s=44,
                c="#8d288f" if p["was_priority"] else "#ea6318",
                edgecolor="white",
                linewidth=1,
            )
    for x, color, s in [
        (0.046, "#c83225", "Top 1%"),
        (0.158, "#bd7900", "Next 4%"),
        (0.286, ttl, "500 m bar"),
        (0.45, "#154d4a", "Road"),
        (0.55, "#0c75ce", "FWA stream"),
        (0.69, "#8d288f", "Retained contact"),
        (0.85, "#ea6318", "Added contact"),
    ]:
        text(x, 0.117, s, 11, color, weight="bold")
    text(
        0.045,
        0.066,
        "Scores rank potential corridors within each sample. A contact requires field review. Line widths are exaggerated.",
        10,
    )
    text(
        0.045,
        0.034,
        "PAVICS   /   LiDARBC, DRA, FTEN and FWA under OGL–BC   /   BCFISHPASS under ODbL   /   Ladysmith weights by KeeganShaw-GIS",
        8,
    )
    fig.savefig(output / f"map-{i}.png")
    plt.close(fig)
    print("page", i, flush=True)


if __name__ == "__main__":
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(page, sites()))
    images = [Image.open(output / f"map-{i}.png").convert("RGB") for i in sites()]
    images[0].save(
        output / "road-comparison.pdf",
        save_all=True,
        append_images=images[1:],
        resolution=125.0,
        quality=92,
    )
    print(len(images), "pages")
