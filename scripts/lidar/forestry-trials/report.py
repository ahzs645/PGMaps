"""Generate the offline forester review using the frozen study tables and point IDs."""

import os
from pathlib import Path

from common import col, folds, read

dest = Path(os.environ.get("REPORT", "."))
dest.mkdir(parents=True, exist_ok=True)


def data(n):
    return read(n, "result")


def get(n, **filter):
    a = [t for t in data(n) if all(t[k] == str(v) for k, v in filter.items())]
    assert len(a) == 1
    return a[0]


def table(head, rows, mark=None):
    return (
        '<div class="scroll"><table><tr>'
        + "".join("<th>" + str(x) + "</th>" for x in head)
        + "</tr>"
        + "".join(
            '<tr class="'
            + ("win" if j == mark else "")
            + '">'
            + "".join("<td>" + str(v) + "</td>" for v in r)
            + "</tr>"
            for j, r in enumerate(rows)
        )
        + "</table></div>"
    )


def box(a, b, c):
    return (
        '<div class="kpi">'
        + "".join("<div><b>" + x + "</b>" + y + "</div>" for x, y in (a, b, c))
        + "</div>"
    )


def pct(v):
    return f"{float(v):.1f}%"


pages = []


def page(section, body):
    i = len(pages) + 1
    pages.append(
        f'<article id="p{i}"><header><span>PGMaps　 /　 {section}</span><span>British Columbia　 •　 Dec 2026</span></header>{body}<footer><span>Planning research　 /　 Gaffney + BC reference plots</span><span>{i:02d}　/　08</span></footer></article>'
    )


rows = []
for key, name in [
    ("canopy", "Canopy height × cover"),
    ("raw-share-0.25", "75% canopy + 25% raw"),
    ("raw-share-0.5", "50% canopy + 50% raw"),
    ("raw-share-0.75", "25% canopy + 75% raw"),
    ("wb05_raw", "Raw 5 cm density"),
    ("col05", "5 cm filtered density"),
    ("grid", "PGMaps grid density"),
]:
    t = [get("counts", name=key, fold=g) for g in folds]
    v = float(t[0]["block"])
    rows.append(
        [
            name,
            *[pct(u["wape"]) for u in t],
            f"{float(t[0]['bias']):+.1f}%",
            f"{v:,.0f}",
            f"{v / 30:.1f}",
        ]
    )
page(
    "01　 Volume decision",
    """<h1>Would more processing change the block decision?</h1>
<aside>Keep the canopy estimate for screening. Carry a second estimate that gives raw treetop density a 25% weight. If the difference matters to the decision, verify the stand in the field.</aside>"""
    + box(
        ("2,789 m³", "Canopy · live net at 17.5 cm DBH"),
        ("2,608 m³", "75% canopy + 25% raw density"),
        ("−181 m³", "Change across 30 ha · −6.0 m³/ha"),
    )
    + """<h2>How predictions changed when whole groups were left out of fitting</h2>"""
    + table(
        [
            "Volume predictor",
            "Sheet error",
            "Region error",
            "BEC error",
            "Sheet bias",
            "Block m³",
            "m³/ha",
        ],
        rows,
        1,
    )
    + """
<p class="sm">Each blend combines separately calibrated volume estimates. Raw density means unfiltered Whitebox 5 cm peaks per hectare. Absolute error is the sum of absolute plot errors in m³ divided by observed m³. Bias retains the signs. Lower absolute error is better.</p>
<div class="note"><b>The 25% addition improved 8 of 12 plots and 5 of 6 sheets.</b> The 75% raw weight scored best by sheet, but worsened regional transfer. The same small dataset informed the choice. None of these estimates has a Gaffney cruise to verify it.</div>
<p class="tiny">The 12 BC field plots cover 0.642 ha. The three tests omit each of six LiDAR map sheets, three map prefixes or three ecological zones in turn. They reuse the same observations. The 30 ha totals use all 12 calibration plots and are planning scenarios.</p>""",
)
page("02　 Interactive crown review", Path("review.html").read_text())
crowns = []
for key, name in [
    ("grid", "PGMaps grid"),
    ("sam", "Two-view SAM"),
    ("wb05_raw", "Whitebox 5 cm raw"),
    ("base", "PGMaps fusion"),
    ("column", "Column filter"),
    ("bothColumn", "Column + both networks"),
    ("sat", "SegmentAnyTree"),
    ("fora", "ForAINet"),
]:
    if key in ("base", "column", "bothColumn"):
        r = get("support" if key == "bothColumn" else "rescue", method=key, seed=17)
        near = int(r["near"])
    else:
        r = get("ranking", method=key, site="all")
        near = sum(int(u[key]) for u in read("overlap") if int(u["taller_within_3m"]))
    crowns.append([name, r["matched"], near, r["extra"], r["resolved"], pct(r["f1"])])
page(
    "03　 Individual trees",
    """<h1>More hidden trees came with more unmatched IDs</h1><aside>On 13 drone plots, the filter accepted a weaker candidate when a taller neighbour and at least 3 m of vertically connected returns supported a second tree.</aside>"""
    + table(
        [
            "Method · first seed",
            "Matched / 504",
            "Obscured / 217",
            "Unmatched IDs",
            "Pairs / 2,503",
            "F1",
        ],
        crowns,
        4,
    )
    + """
<div class="cols"><div><h3>Three training seeds</h3><p>The filter found 88 obscured trees on average, up from 72. It added 37 unmatched IDs and raised mean F1 from 55.1% to 55.6%. Some unmatched IDs may represent unlabelled trees. Use these candidates for review.</p></div>
<div><h3>Separate airborne test</h3><p>Among 1,120 field stems, nearby matches rose from 434 to 443. Rotating the predictions gave 392 to 401 by chance. The excess stayed at roughly 42. Count-based volume error held at 42.9%.</p></div></div>
<div class="note">A treetop count can be useful for volume even when the tree boundaries are poor. The raw method generated 1,121 eligible candidates for 504 reference trees. Its count needs a local calibration.</div>
<p class="tiny">Manual matching requires a unique ID with ≥50% point overlap by intersection over union. F1 balances precision and recall. Pairs count both members matched within 5 m. Obscured means a neighbour over 2 m taller within 3 m. Models trained on the other three sites. Field proximity uses 2 m and height tolerance only.</p>""",
)


def optics():
    rows = [["Training mean only", "—", "—", "0 / 12", "50.5 pp"]]
    for m, n in [
        ("pooled", "Canopy"),
        ("zone", "Canopy + BEC zone"),
        ("variant", "Canopy + BEC variant"),
        ("aug", "Canopy + August"),
        ("seasonal", "Canopy + three dates"),
        ("optical only", "Three dates alone"),
        ("reflectance", "Canopy + six bands"),
    ]:

        def item(k, fold="sheet", m=m):
            return get(k, fold=fold, model=m, dx=0, dy=0)

        a = item("species")
        rows.append(
            [
                n,
                pct(item("volume")["wape"]),
                pct(item("volume", "region")["wape"]),
                a["lead"] + " / 12",
                f"{float(a['tv']):.1f} pp",
            ]
        )
    return rows


page(
    "04　 Seasonal imagery",
    """<h1>Satellite imagery helped species screening a little</h1><aside>Nine Sentinel-2 scenes covered June, August and September of the field years. Each scene supplied 10–20 m observations across the plots. These are stand-level signals.</aside>"""
    + table(
        [
            "Input",
            "Volume · sheet",
            "Volume · region",
            "Leading group correct",
            "Mix error",
        ],
        optics(),
        5,
    )
    + """
<p class="sm">The target is the share of basal area in pine, spruce, fir and broadleaves, computed from the listed stem diameters. Mix error is the average percentage of basal area that would have to change groups to reproduce each plot. Species columns use sheet holdouts.</p>
<div class="three"><div><h3>What changed</h3>Three dates found the leading group on three plots, up from one. Optical data alone tied that result. Errors in composition stayed close to half the basal area.</div><div><h3>Position sensitivity</h3>Moving all samples 10 m north, south, east or west gave 40.7–42.0% volume error. The original canopy model scored 40.3%. More wavelengths did not close the gap.</div><div><h3>Ecological transfer</h3>Test BEC strata with more plots before assigning local coefficients. Automatic selection among 19 structural predictors increased sheet error to 49.9%.</div></div>
<div class="note">Keep species output at the plot level. For a tree-level test, use field-confirmed species linked to crowns, seasonal fine-resolution imagery and independent sites. A 10 m pixel often contains several crowns.</div>""",
)


def cellmap():
    d = {r["cell"]: r for r in data("hectares")}
    s = '<div class="matrix">'
    for r in range(1, 6):
        for c in "ABCDEF":
            key = c + str(r)
            v = float(d[key]["gap"])
            color = (
                "#954721"
                if v >= 200
                else "#c57644"
                if v >= 150
                else "#f2cc9e"
                if v >= 80
                else "#f7edd8"
                if v >= 0
                else "#b7d9ce"
            )
            s += f'<div style="background:{color};color:{"white" if v >= 150 else "#183f37"}"><small>{key}</small><b>{v:+.0f}</b></div>'
    return s + "</div>"


page(
    "05　 Field priorities",
    """<h1>Start with the spruce stands in eastern Gaffney</h1><aside>Published VRI gives 5,914 m³. Spruce-leading stands account for 88.3% of its 3,125 m³ difference from the original canopy estimate. The large gaps merit inspection.</aside>
<div class="cols"><div class="stack"><h3>VRI minus 75/25 blend · m³ per hectare　 ↑ N</h3>"""
    + cellmap()
    + """<p class="sm">One hectare per square. VRI is higher in every cell. Darker orange means a larger gap. Cells are ordered by BC Albers northing and easting. These are differences between estimates.</p></div>
<div class="stack"><h3>Keep the measures separate</h3>"""
    + table(
        ["VRI leader", "Area ha", "VRI m³", "Canopy m³"],
        [
            ["Spruce", "13.08", "4,189", "1,430"],
            ["Pine", "16.48", "1,680", "1,334"],
            ["Black spruce", "0.44", "46", "26"],
        ],
    )
    + """
<p>On the 12 shared plot footprints, VRI had +44.0% bias and 69.8% absolute error. Canopy had −1.6% and 40.3%. Inventory projection and observation years differ.</p>
<p><b>Diagnostic visits</b>　Check F1 and F4, then compare with A3. Record species, living and dead basal area, stocking, large diameters and disturbance. Check projection year and mapped boundaries.</p></div></div>
<div class="note">Draw a separate probability sample for accuracy. Visits selected because the estimates disagree would bias a validation result. Official AVAST, FAIB Tier 2 and harvested volumes for this footprint remain unavailable.</div>
<p class="tiny">Parent polygons were intersected by area. Values are rounded independently. The blended block is 3,306 m³ below VRI. Neither signed difference measures actual harvest error.</p>""",
)


def sectors():
    rows = []
    for layout, frm, title in [
        ("one_sector", 0.25, "One sector · 25%"),
        ("opposed", 0.25, "Opposite sectors · 25%"),
        ("opposed", 0.5, "Opposite sectors · 50%"),
        ("opposed", 0.75, "Opposite sectors · 75%"),
    ]:
        rows.append(
            [
                title,
                *[
                    pct(
                        get("sectors", layout=layout, fraction=frm, method=k)[
                            "mean_abs"
                        ]
                    )
                    for k in ["canopy", "sample", "half", "prior", "sector_weight"]
                ],
            ]
        )
    return rows


page(
    "06　 Sampling decisions",
    """<h1>Measure the stand you want to estimate</h1><aside>In the simulation, measuring some of the target plot was useful. Borrowing a correction from the closest plot on the same map sheet increased error.</aside>
<h2>Simulated field observations · mean absolute volume error</h2>"""
    + table(
        [
            "Share of plot sampled",
            "Canopy",
            "Sample",
            "Equal blend",
            "Weighted¹",
            "Adjusted²",
        ],
        sectors(),
        1,
    )
    + """
<p class="sm">We used each field stem’s position and volume and randomized the sector direction 5,000 times. The sample estimate expands the observed stems by the sampled fraction. ¹ Weights use estimated relative reliability from other sheets. ² The latter also adjusts for spatial concentration measured on those sheets.</p>
<div class="cols"><div class="stack"><h3>What a field sample could add</h3><p>At 25% in two opposite sectors, equal weighting was nearly as good as the more complex approach. At 50%, uncertainty weighting reduced error from 23.5% to 18.8%. These simulations cover parts of small plots. They cannot prescribe a block cruise intensity.</p></div>
<div class="stack"><h3>Observed neighbours · 11 plots</h3>"""
    + table(
        ["Input", "Absolute error", "Bias"],
        [
            ["Canopy only", "33.8%", "−10.6%"],
            ["25% neighbour ratio", "38.0%", "−5.7%"],
            ["50% neighbour ratio", "48.5%", "−0.9%"],
            ["Neighbour ratio only", "69.6%", "+8.9%"],
        ],
    )
    + """</div></div>
<div class="note">Small signed bias can hide large errors in both directions. A 50% neighbour correction came close to zero bias and still made the estimates substantially worse.</div>
<p class="tiny">Simulation totals come from individual field stems. The main comparison uses compiled plot volume. These differ by 0.141 m³ on one plot. The corrected simulation consistently uses the listed stems for scoring.</p>""",
)
rows = []
for k, title in [
    ("BC", "Province-wide"),
    ("BEC", "BEC curve"),
    ("shape", "Crown model"),
    ("shape_blend", "BEC + crown"),
    ("shape_sat_blend", "BEC + crown + imagery"),
]:
    h = get("diameters", method=k, fold="sheet", subset="all")
    v = get("gross", method=k, fold="sheet")
    rows.append(
        [
            title,
            f"{float(h['mae']):.2f} cm",
            pct(v["bias"]),
            pct(v["plot_wape"]),
            pct(v["large_bias"]),
        ]
    )
page(
    "07　 Merchantability",
    """<h1>Check the big trees before predicting log supply</h1><aside>On 512 candidate stem pairs, a slightly smaller diameter error produced a much larger gross volume shortfall. The test fixes the listed species and height to isolate diameter effects.</aside>"""
    + table(
        [
            "Diameter model",
            "Mean absolute error",
            "Gross bias",
            "Plot error",
            "Bias ≥30 cm",
        ],
        rows,
        1,
    )
    + """
<div class="cols"><div class="stack"><h3>Ten large stems</h3><p>Only ten measured stems reached 30 cm. The BEC curve missed 9.1 cm on average in this group. Its diameter estimates put just two stems above the threshold. Summing class probabilities suggested 11.1 large stems, but that total cannot locate them.</p><p>Of 512 paired stems, 162 met the 17.5 cm limit. Pairing is uncertain. Missing stems, incorrect species and height errors would introduce additional uncertainty.</p></div>
<div class="stack"><h3>Separate bucking trial · 243 intact trees</h3>"""
    + table(
        ["Order", "Top", "Pieces", "Gross m³"],
        [
            [title, str(top) + " cm", t["logs"], f"{float(t['log_m3']):.2f}"]
            for m, title, top in [
                ("short", "3.7 m", 10),
                ("medium", "4.9 m", 10),
                ("long", "6.1 m", 10),
                ("mixed", "Mixed", 10),
                ("medium", "4.9 m", 15),
                ("mixed", "Mixed", 15),
            ]
            for t in [get("products", model=m, top=top, dbh=17.5)]
        ],
        3,
    )
    + """</div></div>
<div class="note">At a 10 cm top, allowing mixed lengths added 5.84 m³ over fixed 4.9 m logs. These simulated gross pieces assume a 30 cm stump, 10 cm trim and the listed dimensions. Verify defects, grade, actual cut patterns, prices and mill recovery before valuing them.</div>""",
)
net = []
for n, lab in [
    ("column", "Column filter"),
    ("satColumn", "+ SegmentAnyTree"),
    ("foraColumn", "+ ForAINet"),
    ("bothColumn", "+ Both"),
    ("shuffled", "+ Both shuffled"),
]:
    a = [t for t in data("rescue" if n == "column" else "support") if t["method"] == n]
    assert len(a) == 3
    net.append(
        [
            lab,
            *[f"{col(a, j).mean():.1f}" for j in ["matched", "near", "extra"]],
            f"{col(a, 'f1').mean():.2f}%",
        ]
    )
page(
    "08　 Processing and verification",
    """<h1>Extra neural processing has yet to earn its cost</h1><aside>We added agreement with each Hugging Face model to the column filter and repeated each fit three times. Shuffling that evidence within each plot scored at least as well.</aside>"""
    + table(
        ["Mean across three seeds", "Matched", "Obscured", "Unmatched IDs", "F1"],
        net,
        0,
    )
    + """
<div class="cols"><div class="stack"><h3>CPU cross-check</h3><p>On 6,483 voxels, spconv’s untouched 1 × 1 weight layout changed 1,514 ForAINet semantic classes. After matching the layout used by our NumPy adapter, both implementations agreed on every class. That verifies one convention.</p><p>Next, compare upstream CUDA tensors, clusters, point IDs, speed and memory on identical crops. No paid job ran in this round. The earlier full-tile run verified point coverage only.</p></div>
<div class="stack"><h3>Harvest check</h3><p>The Rust scale command now rejects reused footprint IDs. A synthetic two-block check had zero net bias and 10% absolute error. The test suite passed 22 checks, or 25 with GIS enabled.</p><p>For a real test, freeze the forecast, match the harvested boundary and dates, reconcile tickets and residuals, then apply the same utilization and deductions. A Gaffney scale comparison remains open.</p></div></div>
<p class="tiny">Research adaptations　 <a href="https://doi.org/10.3390/f6082608">Tompalski</a> · <a href="https://doi.org/10.5558/tfc2014-072">White</a> · <a href="https://doi.org/10.3390/rs17101761">Montzka</a> · <a href="https://doi.org/10.3389/ffgc.2021.745916">Temesgen</a> · <a href="https://doi.org/10.1093/forestry/cpad033">Penner</a>. Methods, controls, filenames and limitations are in the evidence package.</p>
<p class="tiny">Modified and recoloured <a href="https://doi.org/10.1594/PANGAEA.980505">BorFIT</a> data by Kruse, Schladebach, Broers, Hao, Tretton and Gorshunova (2026), <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Contains modified Copernicus Sentinel data 2024–2025 via AWS Earth Search. Contains information licensed under the <a href="https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc">Open Government Licence – British Columbia</a>, © Province of British Columbia.</p>""",
)
out = (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PGMaps · Gaffney inventory trials</title><style>'
    + Path("style.css").read_text()
    + "</style><body><nav>"
    + "".join(
        f'<a href="#p{j + 1}">{v}</a>'
        for j, v in enumerate(
            [
                "Volume",
                "3D trees",
                "Detection",
                "Satellite",
                "Field map",
                "Sampling",
                "Products",
                "Verification",
            ]
        )
    )
    + "</nav>"
    + "".join(pages)
    + "<script>const cases="
    + Path("result/cases.json").read_text()
    + ";\n"
    + Path("viewer.js").read_text()
    + "</script></body></html>"
)
(dest / "Gaffney-inventory-trials.html").write_text(out)
