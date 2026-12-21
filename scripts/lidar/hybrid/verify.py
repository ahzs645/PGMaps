"""Run after inventory.py. Validate the example across all exported populations."""

import json
from pathlib import Path
import numpy as np
import pandas as pd
import shapely as sh
from pyproj import Transformer

out = Path("outputs")


def table(f):
    return pd.read_csv(out / (f + ".csv"))


def close(a, b):
    np.testing.assert_allclose(a, b, atol=1e-6, rtol=1e-6)


def check():
    h, b, d, logs, c, u = [
        table(n) for n in ["hexagons", "stands", "candidates", "logs", "classes", "totals"]
    ]
    allrow = u.query("id=='All'").iloc[0]
    assert h.id.is_unique and d.id.is_unique and b.id.is_unique
    assert set(h.stand) == set(b.id) and set(d.hex) <= set(h.id)
    assert all(h.area_ha + 1e-8 >= h.valid_ha) and all(h.valid_ha > 0)
    for r in [h, b, u]:
        close(r.SPH_GT_10m * r.valid_ha, r.TOT_STEM_GT_10m)
        close(r.SPH_MERCH * r.valid_ha, r.TOT_STEM_MERCH)
        close(r.GROSS_MVOL_PRED_HA * r.DWB_Factor.fillna(0), r.NET_MVOL_PRED_HA)
        close(r.SPH_MERCH * r.NET_VOL_TREE.fillna(0), r.NET_MVOL_PRED_HA)
        close(r.SPH_GT_10m * np.pi * (r.QMD.fillna(0) / 200) ** 2, r.Basal_Area_Ha)
        close(r.TOT_STEM_GT_10m - r.detected, r.positive_gap - r.excess)
        close(r.TOT_STEM_MERCH, c.groupby("id")["count"].sum().loc[r.id].values)
        assert all(r.suppressed_ha + 1e-8 >= r.unlinked_suppressed_ha)
        assert all(r.SPH_GT_10m + 1e-8 >= r.unlinked_ha)
    assert c.groupby("id").size().eq(20).all() and ((c["count"] == 0) == c.dbh.isna()).all()
    co = table("cohorts")
    close(co.groupby("id")["count"].sum().reindex(h.id, fill_value=0).values, h.TOT_STEM_MERCH)
    for k in [
        "valid_ha",
        "area_ha",
        "TOT_STEM_MERCH",
        "TOT_STEM_GT_10m",
        "cad",
        "paid",
        "trim",
        "residual",
        "logs",
        "detected",
    ]:
        close(h[k].sum(), allrow[k])
        close(b[k].sum(), allrow[k])
        close(h.groupby("stand")[k].sum().loc[b.id].values, b[k])
    assert d.hex.map(h.set_index("id").stand).eq(d.stand).all()
    close(d.merchantableM3, d.paid + d.trim + d.residual)
    close(d.wholeStemM3, d.merchantableM3 + d.nonMerchantable)
    close(logs.m3.sum(), d.paid.sum())
    close(logs.cad.sum(), d.cad.sum())
    close(logs.trimM3.sum(), d.trim.sum())
    assert (
        len(logs) == d.logs.sum()
        and logs.groupby("id").cut.max().eq(logs.groupby("id").size()).all()
    )
    assert all(logs.smallEndCm >= logs["sort"].map(dict(Long=18, Saw=14, Pulp=10)))
    for k in ["m3", "cad"]:
        close(
            logs.groupby("id")[k].sum().reindex(d.id, fill_value=0).values,
            d["paid" if k == "m3" else "cad"],
        )

    def polys(name):
        t = Transformer.from_crs(4326, 3153, always_xy=True)
        return [
            sh.transform(sh.geometry.shape(f["geometry"]), t.transform, interleaved=False)
            for f in json.load(open(out / (name + ".geojson")))["features"]
        ]

    H = polys("hexagons")
    B = polys("stands")
    for q in [H, B]:
        assert all(v.is_valid and v.geom_type == "Polygon" for v in q)
        assert abs(sh.union_all(q).area - sh.area(q).sum()) < 0.005
    assert sh.symmetric_difference(sh.union_all(H), sh.union_all(B)).area < 0.02
    assert max(abs(sh.area(H) - h.area_ha * 1e4)) < 0.001
    meta = json.loads((out / "PGMaps.inventory.json").read_text())["calibration"]
    if meta["method"] == "Forest":
        close(h.SPH_GT_10m, h.forest_sph)
        close(h.NET_MVOL_PRED_HA, h.forest_net)
    else:
        z = table("folds")
        close(
            abs(z.Structure_sph - z.sph).mean(),
            table("comparison").query("target=='sph' and method=='Structure'").mae.iloc[0],
        )
        assert (
            z.paired.sum()
            == table("matching-controls").query("turn==0 and radius==2").links.iloc[0]
        )
    print("OK | cell, stand, class, cohort, volume, money, topology and calibration checks")


if __name__ == "__main__":
    check()
