"""Writes `src/lib/climate/fixtures/cd-kootenay-lake.json` for `climateDeparture.test.ts`.

From cd's published vignette data (NewGraphEnvironment/cd, MIT; `inst/vignette-data/kootenay_lake.rds`,
built by its `data-raw/kootenay_lake_vignette_data.R`: baseline 1951–1980, trends from 1951 and 1981,
2015–2025 against 1951–1980 by Welch's t). The values are ERA5-Land area means (CC BY 4.0, modified
Copernicus Climate Change Service information). Keeps the Kootenay Lake region's annual and summer
series of a few variables and cd's own baseline, trend and comparison rows for them.

    venv/bin/pip install rdata
    venv/bin/python -I scripts/cd/make-cd-fixture.py <cd checkout>/inst/vignette-data/kootenay_lake.rds src/lib/climate/fixtures/cd-kootenay-lake.json
"""
import json
import math
import sys
import warnings

import rdata

warnings.simplefilter("ignore")
d = rdata.read_rds(sys.argv[1])
VARS = ["tmean", "prcp", "snow_cover", "snowmelt_doy_50"]
PERIODS = ["annual", "summer"]


def keep(df):
    return df[df.variable.isin(VARS) & df.period.isin(PERIODS)]


def num(v):
    v = float(v)
    return None if math.isnan(v) else v


def series(df):
    out = {}
    for (v, p), g in keep(df).groupby(["variable", "period"]):
        g = g.sort_values("year")
        out[f"{v}/{p}"] = {"years": [int(y) for y in g.year], "values": [num(x) for x in g.value]}
    return out


r = d["regional"]
out = {
    "source": "NewGraphEnvironment/cd inst/vignette-data/kootenay_lake.rds (regional and KOTL)",
    "regional": {
        "series": series(r["ts"]),
        "baseline": [
            {"variable": x.variable, "period": x.period, "baseline_mean": num(x.baseline_mean)}
            for x in keep(r["bl"]).itertuples()
        ],
        "trend": [
            {
                "variable": x.variable,
                "period": x.period,
                "trend_start": int(x.trend_start),
                "slope": num(x.slope),
                "intercept": num(x.intercept),
                "mk_pvalue": num(x.mk_pvalue),
                "n_years": int(x.n_years),
                "anomaly_type": x.anomaly_type,
            }
            for x in keep(r["trn"]).itertuples()
        ],
        "compare": [
            {
                "variable": x.variable,
                "period": x.period,
                "mean_a": num(x.mean_a),
                "mean_b": num(x.mean_b),
                "difference": num(x.difference),
                "p_value": num(x.p_value),
            }
            for x in keep(r["cmp"]).itertuples()
        ],
    },
}
k = d["wsg"]["KOTL"]
t = k["trn"]
kotl = t[(t.variable == "tmean") & (t.period == "annual")]
out["kotl_tmean_annual"] = {
    "series": series(k["ts"][(k["ts"].variable == "tmean") & (k["ts"].period == "annual")])["tmean/annual"],
    "trend": [
        {"trend_start": int(x.trend_start), "slope": num(x.slope), "intercept": num(x.intercept),
         "mk_pvalue": num(x.mk_pvalue), "n_years": int(x.n_years)}
        for x in kotl.itertuples()
    ],
}
json.dump(out, open(sys.argv[2], "w"), separators=(",", ":"))
