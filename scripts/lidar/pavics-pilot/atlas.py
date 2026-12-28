from runner import products, refs, read, study, merge, cf, lab, rio, ndi, np, toXY
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
from matplotlib.patches import Patch


def prepare(q):
    i = q["i"]
    wk = products / str(i)
    d = read(wk / "summary.json")
    b, c, g = merge(q)
    r, layers, m, geom = refs(q, g, np.isfinite(b))
    x0, y0, x1, y1 = d["bounds"]
    ext = (x0, x1, y0, y1)
    with rio.open(wk / "drainage.tif") as f:
        hc, streams = f.read()
    with rio.open(wk / "road-review.tif") as f:
        rr = f.read()
        extent = tuple(f.bounds)
        rx = (extent[0], extent[2], extent[1], extent[3])
        assert f.crs.to_epsg() == 3153 and f.res == (5.0, 5.0)
    # Create a self-contained map without online map services.
    fig, ax = plt.subplots(2, 2, figsize=(12, 9), dpi=130, facecolor="#f6f7f4")
    fig.subplots_adjust(
        wspace=0.07, hspace=0.28, top=0.85, bottom=0.092, left=0.045, right=0.955
    )
    fig.text(
        0.055,
        0.945,
        "STUART–NECHAKO     /     LIDAR PILOT     /     OA " + str(i),
        fontsize=9,
        weight="bold",
        color="#21534e",
    )
    fig.text(
        0.055,
        0.895,
        d["name"] + "   ·   " + format(d["valid"] / 1e6, ".2f") + " km² of terrain",
        fontsize=21,
        weight="bold",
        color="#152d32",
    )
    fig.text(
        0.947,
        0.906,
        "Two adjacent sheets    /    BC Albers 3153\nNorth up    /    1 m terrain    /    5 m road scores",
        ha="right",
        fontsize=9,
        linespacing=1.5,
        color="#375653",
    )
    dy, dx = np.gradient(b)
    hs = np.clip((0.5 * dx - 0.5 * dy + 0.7071) / np.sqrt(1 + dy**2 + dx**2), -0.2, 1)

    def background(a, title):
        a.set_facecolor("#e1e7e6")
        a.set_xticks([])
        a.set_yticks([])
        a.set_title(
            title, loc="left", fontsize=11, color="#163b39", weight="bold", pad=7
        )
        for s in a.spines.values():
            s.set_edgecolor("#b6c5c1")
        a.imshow(
            hs, extent=ext, cmap="gray", vmin=-0.7, vmax=1.1, interpolation="bilinear"
        )
        a.set_xlim(x0, x1)
        a.set_ylim(y0, y1)

    def layer(a, data, colors, extent=ext, alpha=0.93):
        a.imshow(
            np.ma.masked_equal(data, 0),
            cmap=ListedColormap(colors),
            vmin=0.5,
            vmax=len(colors) + 0.5,
            extent=extent,
            interpolation="nearest",
            alpha=alpha,
        )

    def key(a, s):
        a.legend(
            handles=[Patch(facecolor=color, label=v) for color, v in s],
            loc="upper left",
            bbox_to_anchor=(-0.018, -0.012),
            frameon=False,
            ncol=len(s),
            fontsize=7.7,
            handlelength=0.95,
            columnspacing=1.1,
            borderaxespad=0.1,
        )

    a = ax[0, 0]
    background(a, "01    Drainage and mapped streams")
    layer(a, ndi.maximum_filter((streams > 1).astype("u1"), size=6), ["#008dd5"])
    layer(a, ndi.maximum_filter(layers["streams"].astype("u1"), size=10), ["#562493"])
    key(a, [("#008dd5", "Terrain ≥1 ha"), ("#562493", "Freshwater Atlas")])
    a = ax[0, 1]
    background(a, "02    Road review areas")
    layer(a, np.maximum(0, rr[2].astype("i") - 1), ["#f8e497", "#e94818"], rx)
    layer(
        a,
        ndi.maximum_filter((layers["dra"] | layers["ften"]).astype("u1"), size=5),
        ["#033e4a"],
    )
    key(a, [("#e94818", "Top 1%"), ("#f8e497", "Next 4%"), ("#033e4a", "Mapped roads")])
    a = ax[1, 0]
    background(a, "03    Potential crossings")
    layer(
        a,
        ndi.maximum_filter((layers["dra"] | layers["ften"]).astype("u1"), size=7),
        ["#033e4a"],
    )
    layer(a, ndi.maximum_filter((streams > 1).astype("u1"), size=4), ["#008dd5"])
    for f in read(wk / "crossings.geojson")["features"]:
        x, y = toXY(*f["geometry"]["coordinates"])
        isnear = f["properties"]["fwa20"]
        a.scatter(
            x,
            y,
            c="#b52754" if isnear else "#f1b436",
            s=38 if isnear else 20,
            edgecolors="white",
            linewidths=0.6,
            zorder=5 if isnear else 4,
        )
    key(
        a, [("#b52754", "Within 20 m of mapped stream"), ("#f1b436", "Other candidate")]
    )
    a = ax[1, 1]
    background(a, "04    Height above 1 ha drainage")
    layer(a, hc, ["#c27d5b", "#0e837d", "#8fc6b5", "#e3e5d7"], alpha=0.75)
    key(
        a,
        [
            ("#c27d5b", "Negative"),
            ("#0e837d", "0–2 m"),
            ("#8fc6b5", ">2–5 m"),
            ("#e3e5d7", ">5 m"),
        ],
    )
    fig.text(
        0.055,
        0.035,
        "PAVICS    /    Preliminary screening only. Line widths exaggerated. No field classification or culvert confirmation.",
        color="#3a5457",
        fontsize=8,
    )
    fig.text(
        0.947,
        0.035,
        "LiDARBC   ·   FWA   ·   DRA   ·   FTEN   /   OGL–BC",
        ha="right",
        color="#3a5457",
        fontsize=8,
    )
    fig.savefig(wk / "preview.png", dpi=130)
    plt.close(fig)
    print("map", i, flush=True)


if __name__ == "__main__":
    from PIL import Image

    with cf.ProcessPoolExecutor(2) as pool:
        list(pool.map(prepare, study))
    images = [
        Image.open(products / str(q["i"]) / "preview.png").convert("RGB") for q in study
    ]
    images[0].save(
        lab / "site-atlas.pdf",
        save_all=True,
        append_images=images[1:],
        resolution=130.0,
        quality=91,
    )
    print("atlas", len(images))
