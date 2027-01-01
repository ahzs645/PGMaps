"""Build a local review PDF from audited GIS layers and test output."""

import argparse
import csv
import json
import textwrap
from pathlib import Path

import matplotlib as mpl

mpl.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import rasterio
import shapely as sh
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.collections import LineCollection
from matplotlib.lines import Line2D
from matplotlib.patches import Rectangle
from pyproj import Transformer
from shapely.plotting import patch_from_polygon

INK, MUTED, TEAL = "#142f39", "#445e65", "#00685e"
PALE, WATER, GOLD = "#f0f4ef", "#297b9a", "#b25b20"
mpl.rcParams.update({"text.color": INK, "font.size": 11, "pdf.fonttype": 42, "font.family": "DejaVu Sans"})


def read_csv(path):
    with path.open(encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def sheet(i, title, label, credit):
    f = plt.figure(figsize=(12, 8))
    f.text(0.05, 0.936, "DDC ACCESS     /     BC WATERSHED ATLAS", color=TEAL, size=10, weight="bold")
    f.text(0.95, 0.936, f"{label.upper()}      •      {i:02} / 09", ha="right", size=9, color=MUTED)
    f.text(0.05, 0.855, title, size=27, weight="bold")
    for y in [0.82, 0.082]:
        f.add_artist(Line2D([0.05, 0.95], [y, y], transform=f.transFigure, lw=0.7, color="#bdceca"))
    f.text(0.05, 0.042, credit, size=8.3, color=MUTED)
    return f


def note(f, y, head, body, x=0.597, width=51):
    f.text(x, y, head, size=13, weight="bold", va="top")
    f.text(x, y - 0.043, textwrap.fill(body, width), va="top", color=MUTED, size=10.5, linespacing=1.42)


def key(f, i, color, label, count):
    x, y = 0.598, 0.71 - i * 0.041
    f.add_artist(Rectangle((x, y - 0.004), 0.012, 0.018, transform=f.transFigure, color=color))
    f.text(x + 0.023, y, label, va="baseline", size=11)
    f.text(0.94, y, str(count), ha="right", weight="bold")


def map_frame(f, bounds, scale):
    ax = f.add_axes([0.05, 0.124, 0.5, 0.66])
    x0, y0, x1, y1 = bounds
    side = max((x1 - x0) / 6, (y1 - y0) / 5.28) * 1.09
    cx, cy = (x1 + x0) / 2, (y1 + y0) / 2
    ax.set(
        xlim=(cx - 3 * side, cx + 3 * side), ylim=(cy - 2.64 * side, cy + 2.64 * side), xticks=[], yticks=[]
    )
    ax.set_facecolor(PALE)
    for spine in ax.spines.values():
        spine.set_visible(False)
    sx, sy = cx - 2.78 * side, cy - 2.39 * side
    ax.plot([sx, sx + scale], [sy, sy], color=INK, lw=2.4, zorder=12)
    ax.text(
        sx,
        sy + 0.065 * side,
        f"{scale / 1000:g} km",
        size=9,
        weight="bold",
        zorder=12,
        bbox={"facecolor": PALE, "edgecolor": "none", "pad": 0.25},
    )
    ax.text(
        0.96,
        0.94,
        "N ↑",
        ha="right",
        transform=ax.transAxes,
        weight="bold",
        zorder=12,
        bbox={"facecolor": PALE, "edgecolor": "none", "pad": 2},
    )
    return ax


def layers(path):
    fs = json.loads(path.read_text())["features"]
    transform = Transformer.from_crs(4326, 3005, always_xy=True).transform
    gs = sh.transform([sh.geometry.shape(f["geometry"]) for f in fs], transform, interleaved=False)
    if not sh.is_valid(gs).all():
        raise ValueError(f"Invalid geometry in {path}")
    return [(g, f["properties"]) for g, f in zip(gs, fs)]


def draw(ax, rows, layer, color, lw, z, dash="solid", select=lambda p: True):
    segments = [
        np.asarray(part.coords)
        for g, p in rows
        if p["layer"] == layer and select(p)
        for part in sh.get_parts(g)
    ]
    ax.add_collection(LineCollection(segments, colors=color, linewidths=lw, linestyles=dash, zorder=z))


def base(ax, rows):
    for geom, props in rows:
        layer = props["layer"]
        if layer == "catchment":
            ax.add_patch(patch_from_polygon(geom, fc="#dfebde", ec="#3c675e", lw=1.1))
        elif layer in ("lake", "lakes", "wetlands"):
            ax.add_patch(
                patch_from_polygon(
                    geom, fc="#a6d5e2" if layer != "wetlands" else "#adcdb1", ec="none", zorder=2
                )
            )
    for road in ("roads", "fsr", "roads_other", "highways"):
        draw(ax, rows, road, "#939f99", 0.45 if road != "highways" else 1, 3)
    draw(ax, rows, "railway", "#6b625e", 0.7, 4, "dashed")


def graham(folder):
    f = sheet(
        1,
        "Graham Lake watershed, Denman Island",
        "LiDAR reconstruction",
        "GRA  •  Ecofish, 2024, PDF 3, 5 and 17   /   LiDARBC 2018–19, NAD83(CSRS) UTM zone 10N   /   Printed outline estimated from Map 1",
    )
    trials = read_csv(folder / "graham-sensitivity.csv")
    chosen = next(
        t for t in trials if t["lake_inside_m2"] == t["lake_total_m2"] and t["touches_edge_or_gap"] == "False"
    )
    with rasterio.open(folder / "graham.tif") as src:
        catchment, lake, reference, streams = src.read() == 1
        ax = map_frame(f, [369600, 5485230, 373500, 5488950], 500)
        ax.contourf(
            np.arange(src.width) + 369400.5,
            5489199.5 - np.arange(src.height),
            catchment,
            levels=[0.5, 1.5],
            colors=["#bcded1"],
        )
        for field, c, width, z in [(catchment, TEAL, 1.4, 4), (reference, GOLD, 0.85, 5)]:
            ax.contour(
                np.arange(src.width) + 369400.5,
                5489199.5 - np.arange(src.height),
                field,
                levels=[0.5],
                colors=[c],
                linewidths=width,
                zorder=z,
            )
        for field, c, s in [(streams, WATER, 0.65), (lake, WATER, 0.26)]:
            r, col = np.where(field)
            ax.scatter(col + 369400.5, 5489199.5 - r, s=s, c=c, lw=0, marker="s", rasterized=True, zorder=6)
    pt = [float(chosen[k]) for k in ("easting", "northing")]
    ax.scatter(*pt, s=49, c=INK, ec="white", lw=1, zorder=9)
    ax.annotate(
        "Outlet",
        pt,
        xytext=(12, 18),
        textcoords="offset points",
        ha="center",
        arrowprops={"arrowstyle": "-", "lw": 0.6},
        size=9,
        weight="bold",
    )
    ax.text(370010, 5485350, "Graham Lake", color=WATER, weight="bold", size=10)
    ax.annotate(
        "",
        (372790, 5485780),
        (370870, 5485375),
        arrowprops={"arrowstyle": "-", "color": WATER, "lw": 0.7},
        zorder=8,
    )
    f.text(0.597, 0.76, "Land draining to the outlet", size=14, weight="bold")
    key(f, 0, TEAL, "D8 model on 1 m terrain", f"{float(chosen['land_km2']):.4f} km²")
    key(f, 1, GOLD, "Ecofish report", "2.38 km²")
    key(f, 2, WATER, "Water and modelled streams", "")
    note(
        f,
        0.58,
        f"{float(chosen['map_iou']):.1%} overlap with the printed outline",
        "The overlap compares the intersection and union of the two basins, including the lake. The orange line comes from map colours. This is an approximate comparison at print scale.",
    )
    note(
        f,
        0.361,
        "The outlet changes the result",
        "A 20 m search missed part of the lake. The 30 m search was the first to include it all. The lake itself measured 138,519 m², 1.44% above the reported 136,550 m². Stream display uses the Sarita cutoff as a trial.",
    )
    return f


def bittner(folder, ex):
    f = sheet(
        2,
        "Fish passage at Bittner Creek",
        "Inventory overlay",
        "GQ  •  New Graph Environment, gq 0.25.2   /   BC Freshwater Atlas, Digital Road Atlas, railway and PSCIS   /   BC Albers",
    )
    rows = layers(folder / "bittner.geojson")
    ax = map_frame(f, rows[0][0].bounds, 1000)
    base(ax, rows)
    draw(ax, rows, "stream", WATER, 1.1, 5)
    colors = {"BARRIER": "#bd3232", "POTENTIAL": "#db750d", "PASSABLE": "#087558", "UNKNOWN": "#884d98"}
    offsets = {
        196199: (14, -9),
        196197: (-18, -12),
        196198: (-17, 12),
        196191: (-12, -9),
        196101: (10, -9),
        196193: (-10, -7),
    }
    for geom, props in rows:
        if props["layer"] != "crossing":
            continue
        pt = geom.centroid
        site = props["id"]
        off = offsets.get(site, (9, 6))
        ax.scatter(
            pt.x,
            pt.y,
            s=25 if site in (196198, 196197) else 47,
            color=colors[props["status"]],
            ec="white",
            zorder=8,
            lw=0.8,
        )
        ax.annotate(
            str(site),
            (pt.x, pt.y),
            xytext=off,
            textcoords="offset points",
            size=8,
            ha="right" if off[0] < 0 else "left",
            va="center",
            weight="bold",
            zorder=9,
            arrowprops={"arrowstyle": "-", "lw": 0.5, "color": INK},
            bbox={"fc": "white", "ec": "none", "pad": 0.8},
        )
    f.text(0.597, 0.76, "PSCIS assessments", size=14, weight="bold")
    for i, (status, color) in enumerate(colors.items()):
        key(f, i, color, status.title(), ex["status"][status])
    note(
        f,
        0.525,
        "10 of 23 crossings fall inside",
        "The watershed intersection reproduced every published site ID, location and passage label. Streets are grey, rail is dashed and blue streams start at order 3.",
    )
    note(
        f,
        0.329,
        "4,008 ha at the published precision",
        f"The boundary measures {ex['area_ha']:,.2f} ha in BC Albers. Its supplied area is {ex['supplied_ha']:,.2f} ha. The inventory supplies the assessments. A road intersection alone cannot establish a barrier.",
    )
    return f


def bulkley(folder, ex):
    f = sheet(
        3,
        "Coho habitat in the Upper Bulkley",
        "Model output",
        "FRESH  •  New Graph Environment, fresh 0.61.2   /   BC Freshwater Atlas, bcfishpass, BC fish observations, roads and rail   /   BC Albers",
    )
    rows = layers(folder / "bulkley.geojson")
    ax = map_frame(f, rows[0][0].bounds, 5000)
    base(ax, rows)
    draw(ax, rows, "stream", "#85bed2", 0.48, 2)
    colors = {"Spawning": "#1454a5", "Rearing": "#c95227", "Lake rearing": "#187340"}
    for i, (label, color) in enumerate(colors.items()):
        draw(ax, rows, "stream", color, 1.4, 5, select=lambda p, label=label: p["habitat"] == label)
        key(f, i, color, label, f"{ex['km'][label]:.2f} km")
    for name, marker, color, size in [
        ("crossings", "o", "#6a7977", 4),
        ("coho_observation", "o", "#112d38", 16),
        ("falls", "^", "#9d2a69", 48),
    ]:
        xy = np.array([[g.x, g.y] for g, p in rows if p["layer"] == name])
        ax.scatter(*xy.T, marker=marker, c=color, s=size, ec="white", lw=0.35, zorder=7)
    f.text(0.597, 0.76, "199.7 km of potential habitat", size=14, weight="bold")
    note(
        f,
        0.571,
        "499 of 2,167 stream segments",
        "Each stream can contain multiple pieces. Applying the class priority to the supplied flags matched all 3,262 labels. We counted unique stream IDs and measured each classified piece once.",
    )
    note(
        f,
        0.354,
        "How to read the points",
        "Dark dots show 27 coho observations. Four barrier falls appear as triangles. The model treats the 341 crossings in grey as passable for this scenario. We used the supplied network and access flags.",
    )
    return f


def annie(folder):
    f = sheet(
        4,
        "Riparian priorities along Annie Creek",
        "Recovered cartography",
        "RN  •  McTavish Resource & Management Consultants for the Regional District of Nanaimo, 2022   /   Table 15 and Figure 12, PDF 42–43   /   BC Albers",
    )
    rows = layers(folder / "annie.geojson")
    ax = map_frame(f, sh.total_bounds([g for g, _ in rows]), 500)
    colors = ["#993404", "#d95f0e", "#fe9929", "#fed98e", "#ffffd4"]
    for g, props in rows:
        if props["layer"] == "priority":
            ax.add_patch(patch_from_polygon(g, fc=colors[props["rank"] - 1], ec="#736c59", lw=0.38))
    draw(ax, rows, "channel", "white", 2.2, 4)
    draw(ax, rows, "channel", WATER, 1.2, 5)
    f.text(0.597, 0.76, "Priority rank and published score", size=14, weight="bold")
    for i, limits in enumerate(["28–72", "73–103", "104–128", "129–150", "151–186"]):
        key(f, i, colors[i], ["1   Highest", "2", "3", "4", "5   Lowest"][i], limits)
    note(
        f,
        0.478,
        "55 printed fills and one channel",
        "The PDF carries vector shapes and four geographic corners. We matched the fills to its legend and repaired one self-intersection. These are approximate drawing boundaries.",
    )
    note(
        f,
        0.279,
        "The wider study covered 5,409 polygons",
        "The published rank counts and average scores reconcile. Recalculating the ranks requires the original polygon attributes and weights.",
    )
    return f


def parsnip(folder):
    f = sheet(
        5,
        "Checking Parsnip crossing records",
        "Field evidence",
        "N13  •  New Graph Environment for SER Northern BC, 2020   /   PDF 15, 20–24 and site tables   /   Coordinates interpreted as NAD83 UTM zone 10N",
    )
    sites = read_csv(folder / "parsnip.csv")
    tests = [r for r in read_csv(folder / "calculations.csv") if r["source"] == "N13"]
    flags = {r["case"] for r in tests if r["status"] == "review"}
    xy = np.array([[float(s["easting"]), float(s["northing"])] for s in sites])
    ax = map_frame(f, [*xy.min(axis=0), *xy.max(axis=0)], 10000)
    ax.grid(False)
    shifts = {
        "125345": (9, -7),
        "125403": (8, 8),
        "125128": (-7, -16),
        "125179": (-11, -16),
        "125180": (-10, 18),
        "125175": (9, 14),
        "125186": (-8, 4),
        "57696": (5, -12),
        "57695": (-7, 5),
        "125098": (-9, -5),
        "125000": (5, 9),
        "125247": (-8, -8),
        "125231": (7, 6),
        "CV1": (8, -8),
    }
    for s, pt in zip(sites, xy):
        site = s["site"]
        color = GOLD if site in flags else TEAL if s["reach_page"] else "#75848a"
        off = shifts.get(site, (9, 5))
        ax.scatter(*pt, c=color, s=43, ec="white", zorder=6)
        ax.annotate(
            site,
            pt,
            xytext=off,
            textcoords="offset points",
            ha="right" if off[0] < 0 else "left",
            va="center",
            size=8.5,
            weight="bold",
            arrowprops={"arrowstyle": "-", "lw": 0.45},
            zorder=7,
        )
    f.text(0.597, 0.76, "Downstream width ÷ diameter", size=14, weight="bold")
    for i, (text, color, count) in enumerate(
        [
            ("Matches within 0.05", TEAL, len(tests) - len(flags)),
            ("Review measurement", GOLD, len(flags)),
            ("No paired width", "#75848a", 1),
        ]
    ):
        key(f, i, color, text, count)
    note(
        f,
        0.562,
        "Keep the original field result",
        "These colours compare numbers only. The downstream reach average can differ from the width used by the crossing assessor. All 17 sites have a reported barrier result.",
    )
    note(
        f,
        0.339,
        "Largest difference at 125231",
        "The follow-up reach is 3.1 m wide. Dividing by the 1.2 m pipe diameter gives 2.58. The assessment reports 3.8. Recover the original width measurement before using this ratio to score sites.",
    )
    return f


def experiment(folder):
    f = sheet(
        6,
        "How road fill redirects a stream",
        "Synthetic terrain",
        "HU  •  Forest Ecosystem Solutions and MN Gaboury Associates, 2019   /   PDF 8–9, 30–33 and 42–45   /   PGMaps Priority-Flood and D8 on a 1 m test grid",
    )
    data = json.loads((folder / "experiment.json").read_text())
    for i, (key_name, title) in enumerate(
        [("raw", "Unmodified road fill"), ("corrected", "After the 2 m buffer on each side")]
    ):
        ax = f.add_axes([0.05 + i * 0.462, 0.373, 0.438, 0.386])
        ax.set(xlim=(0, 360), ylim=(320, 0), xticks=[], yticks=[])
        ax.set_aspect("equal")
        ax.set_facecolor(PALE)
        ax.axhspan(206, 214, fc="#948675")
        if i:
            ax.add_patch(Rectangle((178, 204), 4, 12, facecolor="white"))
        for label, color, s in [("fine", "#85bed2", 1.3), ("coarse", "#144e84", 4)]:
            ax.scatter(*np.array(data[key_name][label]).T, s=s, c=color, marker="s", edgecolor="none")
        ax.scatter(179, 310, c=GOLD, s=31, marker="v")
        ax.set_title(title, size=12, weight="bold", pad=8)
        for spine in ax.spines.values():
            spine.set_visible(False)
    note(
        f,
        0.328,
        "The same outlet receives a larger catchment",
        f"At the orange marker the contributing area rises from {data['raw']['areaHa']:.2f} to {data['corrected']['areaHa']:.2f} ha. Light blue starts at 1,000 upstream cells and dark blue at 20,000. The brown band is the road. This grid touches the model edge.",
        0.05,
        57,
    )
    note(
        f,
        0.328,
        "What the real report lets us check",
        "At 20% annual exceedance probability the printed equations give 385.17 m³/s, a stage of 4.56 m and a 3.24 m rise. Reproducing the actual channel paths needs the 2015 terrain, crossing edits and manual cleanup.",
        0.516,
        56,
    )
    return f


def kettle(folder):
    f = sheet(
        7,
        "Kettle River floodplain sheet index",
        "Map index",
        "I01  •  NHC for the Regional District of Kootenay Boundary, 2023   /   PDF 42 and 56–62   /   NAD83(CSRS) UTM zone 11N",
    )
    features = json.loads((folder / "sheet-frames.geojson").read_text())["features"]
    transform = Transformer.from_crs(4617, 2955, always_xy=True).transform
    sheets = {
        p["page"] - 56: (
            sh.transform(sh.geometry.shape(item["geometry"]), transform, interleaved=False),
            p["url"],
        )
        for item in features
        if (p := item["properties"])["name"] == "RockCreekMidway_MapLayout" and p["map_id"].startswith("I01_")
    }
    if set(sheets) != set(range(1, 7)):
        raise ValueError("Check the six Kettle River sheets")
    ax = map_frame(f, sh.total_bounds([g for g, _ in sheets.values()]), 2000)
    for i, (g, url) in sheets.items():
        ax.add_patch(patch_from_polygon(g, fc="#86cabb80", ec=TEAL, lw=1.5))
        ax.text(
            g.centroid.x,
            g.centroid.y,
            f"Sheet {i}",
            ha="center",
            va="center",
            color=TEAL,
            size=10,
            weight="bold",
            url=url,
        )
    ax.text(0.055, 0.88, "Rock Creek", transform=ax.transAxes, size=11, weight="bold")
    ax.text(0.94, 0.09, "Midway", transform=ax.transAxes, size=11, weight="bold", ha="right")
    errors = read_csv(folder / "kettle-index.csv")
    maximum = max(float(r["max_error_px"]) for r in errors)
    note(
        f,
        0.78,
        "Open a sheet by clicking its label",
        "The outlines come from six georeferenced PDF pages. Darker strips show where the sheets overlap. These rectangles describe page coverage only.",
    )
    note(
        f,
        0.574,
        "Checking the layout",
        f"All six frames line up with the printed index. The largest edge difference was {maximum:.1f} pixels at a page width of 700 pixels. The small locator maps were excluded.",
    )
    note(
        f,
        0.358,
        "A flood construction level of 589.8 m",
        "In the worked example on page 42, the building sits 374 m along a 657 m gap between the 589.5 m and 590.0 m isolines. Linear interpolation gives 589.785 m. The report also offers the upstream value of 590.0 m.",
    )
    return f


def cowichan(folder):
    f = sheet(
        8,
        "Cowichan River design flows",
        "Equation check",
        "C06  •  NHC for the Cowichan Valley Regional District, 2020   /   PDF 38–39, Tables 7–10   /   Riverbottom Road   /   Rounded gauge inputs",
    )
    rows = read_csv(folder / "cowichan.csv")
    years = [int(r["years"]) for r in rows]
    ax = f.add_axes([0.105, 0.238, 0.429, 0.49])
    ax.set(xscale="log", xlabel="Return period in years", ylim=(0, 1100))
    ax.set_xticks(years, labels=years)
    ax.minorticks_off()
    ax.tick_params(colors=MUTED, length=0, pad=8, labelsize=10)
    ax.xaxis.labelpad = 12
    ax.spines[:].set_visible(False)
    for name, c, marker, style, size in [
        ("as_printed_m3s", GOLD, "o", "--", 5),
        ("smaller_over_larger_m3s", TEAL, "o", "-", 6),
        ("table_9_m3s", INK, "o", "", 10),
    ]:
        ax.plot(
            years,
            [float(r[name]) for r in rows],
            marker=marker,
            ls=style,
            color=c,
            markerfacecolor="none" if c == INK else c,
            markersize=size,
            linewidth=1.8,
        )
    ax.grid(axis="y", color="#cbd4d2", lw=0.7)
    ax.set_axisbelow(True)
    f.text(0.078, 0.755, "Estimated flow before the climate adjustment (m³/s)", weight="bold", size=11)
    f.text(0.597, 0.76, "Which area belongs on top?", size=14, weight="bold")
    key(f, 0, GOLD, "Equation as printed", "232 / 141")
    key(f, 1, TEAL, "Ratio consistent with Table 9", "141 / 232")
    key(f, 2, INK, "Reported flow", "Rings")
    note(
        f,
        0.578,
        "The smaller basin receives less flow",
        "Scale the flow gained between gauges by the area ratio raised to 0.75, then add the lake outflow. Putting 141 km² on top matches all eight printed results within 1 m³/s.",
    )
    note(
        f,
        0.35,
        "Why the order matters",
        "For the 200-year event, the printed formula gives 929 m³/s. Inverting the ratio gives 621.4 m³/s against 622 in the table. With the study’s 20% allowance the estimate is 745.7 m³/s against 746. Confirm the convention before design use.",
    )
    return f


def road_proximity(folder, bulk):
    f = sheet(
        9,
        "Roads close to water in the Upper Bulkley",
        "Method transfer",
        "E02  •  BC GIS Indicator-Based Watershed Assessment Procedure, PDF 19–20   /   FRESH example, Digital Road Atlas and FWA   /   BC Albers",
    )
    context = layers(folder / "bulkley.geojson")
    rows = layers(folder / "road-proximity.geojson")
    ax = map_frame(f, context[0][0].bounds, 5000)
    base(ax, [(g, p) for g, p in context if p["layer"] in ("catchment", "lakes", "wetlands")])
    draw(ax, context, "stream", "#6daac8", 0.53, 3)
    draw(ax, rows, "dra", "#3e5257", 1.15, 4)
    draw(ax, rows, "within_50m", "#cc470d", 3.3, 6)
    result = bulk["roads_close_to_water"]
    f.text(0.597, 0.76, "Road length within 50 m of a stream", size=14, weight="bold")
    key(f, 0, "#cc470d", "Roads within 50 m", f"{result['within_50m_km']:.2f} km")
    key(f, 1, "#3e5257", "All DRA roads", f"{result['dra_km']:.2f} km")
    key(f, 2, "#6daac8", "Stream network", "")
    note(
        f,
        0.582,
        f"{result['km_per_km2']:.3f} km of road per km²",
        f"Divide the orange length by the {bulk['area_km2']:.2f} km² basin area. Overlapping stream buffers count once. The result falls below 0.1, the lowest band in Table 10.",
    )
    note(
        f,
        0.366,
        "What the score covers",
        "This applies a provincial method to a separate example. It counts Digital Road Atlas lines in the snapshot and excludes the separate forest service road layer. Verify coverage before screening a site. Proximity alone cannot establish sediment delivery.",
    )
    return f


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    out = parser.parse_args().output
    ex = json.loads((out / "examples.json").read_text())
    with PdfPages(
        out / "watershed-review.pdf", metadata={"Title": "DDC Access | Watershed map reproductions"}
    ) as pdf:
        sources = {s["id"]: s["source"] for s in read_csv(out / "sources.csv")}
        pages = [
            ("GRA", 17, graham),
            ("GQ", 0, lambda folder: bittner(folder, ex["bittner"])),
            ("FRESH", 0, lambda folder: bulkley(folder, ex["bulkley"])),
            ("RN", 43, annie),
            ("N13", 20, parsnip),
            ("HU", 31, experiment),
            ("I01", 56, kettle),
            ("C06", 38, cowichan),
            ("E02", 19, lambda folder: road_proximity(folder, ex["bulkley"])),
        ]
        for source, number, draw_page in pages:
            page = draw_page(out)
            url = sources[source] + (f"#page={number}" if number else "")
            page.text(0.95, 0.042, "Open source ↗", color=TEAL, size=9, weight="bold", ha="right", url=url)
            pdf.savefig(page)
            plt.close(page)
