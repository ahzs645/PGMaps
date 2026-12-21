"""Pilot inventory, public BC Albers CHM and conventional stand overlay."""

from calibrate import (
    train_table,
    dbh,
    detect,
    compare,
    local,
    out,
    weights,
    score,
    features,
    aba,
    itc,
    targets,
)
import argparse
import numpy as np
import pandas as pd
import subprocess
import json
import re
import os
import math
from pathlib import Path
import rasterio
from rasterio.features import shapes
import shapely as sh
from shapely.ops import transform
from pyproj import Transformer
from scipy.spatial.distance import cdist
from collections import Counter

pg = Path(os.environ.get("PGMAPS", Path(__file__).resolve().parent / "../../..")).resolve()
src = Path("inputs")
to_ll = Transformer.from_crs(3153, 4326, always_xy=True).transform
to_bc = Transformer.from_crs(4326, 3153, always_xy=True).transform


def taper(a, mode="full"):
    text = a[["species", "bec", "dbhCm", "heightM"]].to_json(orient="records", double_precision=14)
    args = [str(pg / "node_modules/.bin/tsx"), "scripts/lidar/hybrid/run.ts", mode]
    result = subprocess.run(
        args,
        cwd=pg,
        check=True,
        input=text,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def validate(L):
    d, s = dbh(L)
    v = pd.DataFrame(index=d.index)
    for name in ["Jucker", "Height", "Local", "DBH"]:
        a = d.assign(species=d.SPECIES, dbhCm=d[name], heightM=d.h if name != "DBH" else d.HEIGHT)
        values = taper(a, "volume")
        v[name] = [i["wholeStemM3"] if i else np.nan for i in values]
    mask = v.notna().all(axis=1)
    for name in v.columns:
        s.append(score(name, "whole_m3", v.loc[mask, name], d.loc[mask, "VOL_WSV"]))
    print(pd.DataFrame(s).round(4))
    pd.DataFrame(s).to_csv(out / "diameter.csv", index=False)
    return d


def get_inputs():
    meta = json.loads((src / "source.json").read_text())
    W, S, E, N = meta["bounds"]
    aoi = sh.box(W, S, E, N)
    if (src / "boundary.geojson").exists():
        aoi = transform(
            to_bc,
            sh.union_all(
                [
                    sh.geometry.shape(f["geometry"])
                    for f in json.loads((src / "boundary.geojson").read_text())["features"]
                ]
            ),
        ).intersection(aoi)
    with rasterio.open(src / "chm.tif") as f:
        assert (
            f.crs.to_epsg() == 3153
            and f.res == (1.0, 1.0)
            and f.transform.e == -1
            and f.transform.a == 1
        )
        H = f.read(1, masked=True).astype("float32").filled(np.nan)
        H[(H < 0) | (H > 80)] = np.nan
        x0, y0 = f.xy(0, 0)
        affine = f.transform
        assert sh.box(*f.bounds).covers(aoi.buffer(14)), "Provide at least 14 m of context"
    vri = []
    for row in json.loads((src / "vri.geojson").read_text())["features"]:
        p = row["properties"]
        b = transform(to_bc, sh.geometry.shape(row["geometry"])).intersection(aoi)
        mix = {k: float(n) for k, n in re.findall(r"([A-Z]+) ([\d.]+)%", p["mix"])}
        if not b.is_empty:
            vri.append((b, p["stand"], mix, p["leading"], p))
    return meta, aoi, H, x0, y0, affine, vri


def hexagons(aoi):
    # Stable lattice anchored at BC Albers origin. Use identical expressions on shared vertices.
    s = np.sqrt(800 / (3 * np.sqrt(3)))
    a = s / 2
    b = s * np.sqrt(3) / 2
    W, S, E, N = aoi.bounds
    for q in range(math.floor(W / (a * 3)) - 1, math.ceil(E / (a * 3)) + 2):
        for r in range(math.floor((S / b - q) / 2) - 1, math.ceil((N / b - q) / 2) + 2):
            hex = sh.Polygon(
                [
                    (round((3 * q + i) * a, 6), round((2 * r + q + j) * b, 6))
                    for i, j in [(2, 0), (1, 1), (-1, 1), (-2, 0), (-1, -1), (1, -1)]
                ]
            )
            g = hex.intersection(aoi)
            if g.area > 1e-6:
                if g.geom_type != "Polygon":
                    raise ValueError("Split multipart edge cells before clustering")
                yield q, r, g, hex


def mix_of(poly, vri):
    m = Counter()
    p = []
    for b, key, mix, _, _ in vri:
        area = poly.intersection(b).area
        if area > 0:
            p.append((area, key))
            m.update({sp: share * area / poly.area for sp, share in mix.items()})
    if sum(m.values()) > 100.1:
        raise ValueError("Overlapping VRI polygons")
    if sum(m.values()) < 99.9:
        m["UNK"] = 100 - sum(m.values())
    return dict(m), max(p, default=(0, 0))[1]


def label(m):
    return " ".join(
        k + str(round(v)) for k, v in sorted(m.items(), key=lambda k: (-k[1], k[0])) if v >= 0.5
    )


def grid(aoi, H, x0, y0, D, vri):
    cells = []
    geo = []
    assigned = set()
    for q, r, g, h in hexagons(aoi):
        k = f"H{len(cells) + 1:03d}"
        u, v = h.centroid.coords[0]
        i = int(y0 - v)
        j = int(u - x0)
        sl = np.s_[max(i - 13, 0) : i + 15, max(j - 14, 0) : j + 16]
        hh = H[sl]
        yy, xx = np.indices(hh.shape)
        xx = xx + x0 + sl[1].start
        yy = y0 - (yy + sl[0].start)
        m = sh.intersects_xy(h, xx, yy)
        sub = D.loc[sh.intersects_xy(h, D.x.to_numpy(), D.y.to_numpy())]
        idx = [
            x
            for x in sub.index[sh.intersects_xy(g, sub.x.to_numpy(), sub.y.to_numpy())]
            if x not in assigned
        ]
        D.loc[idx, "hex"] = k
        assigned.update(idx)
        valid = np.isfinite(hh)
        share = sh.area(
            sh.intersection(
                g, sh.box(xx[~valid] - 0.5, yy[~valid] - 0.5, xx[~valid] + 0.5, yy[~valid] + 0.5)
            )
        ).sum()
        if valid[m].mean() < 0.95 or share > g.area * 0.05:
            raise ValueError("Low coverage. Mask unsupported land before running.")
        mix, key = mix_of(g, vri)
        cells.append(
            dict(
                id=k,
                q=q,
                r=r,
                area_ha=g.area / 1e4,
                valid_ha=(g.area - share) / 1e4,
                context=valid[m].mean(),
                detected=len(idx),
                vri=key,
                SPECIES_LABEL=label(mix),
                leading=max(mix, key=mix.get),
                **{"pct_" + sp: value for sp, value in mix.items()},
                **features(hh[m], sub, 0.04),
            )
        )
        geo.append(g)
    A = pd.DataFrame(cells)
    for col in A.filter(regex="^pct_"):
        A[col] = A[col].fillna(0)
    assert D.hex.notna().all() and A.detected.sum() == len(D)
    assert abs(A.area_ha.sum() * 1e4 - aoi.area) < 0.001
    return A, geo


def fit(A, P, T, method):
    W = weights(P, A, method)
    assert np.allclose(W.sum(1), 1)
    for key, method in [("aba", "WeightedABA"), ("equal", "Hybrid"), ("forest", "Forest")]:
        A[key + "_sph"], A[key + "_net"] = (weights(P, A, method) @ P[["sph", "net"]].values).T
    A["donor_sd"] = np.sqrt(np.maximum(W @ P.sph.values**2 - (W @ P.sph.values) ** 2, 0))
    dist = cdist(
        A[aba + itc].values / P[aba + itc].std().values,
        P[aba + itc].values / P[aba + itc].std().values,
    )
    A["distance"] = dist.min(1)
    A["outside"] = ((A[aba + itc] < P[aba + itc].min()) | (A[aba + itc] > P[aba + itc].max())).any(
        axis=1
    )
    # An expected list. Sum hectares times donor mass before any non-linear summary.
    j = P.index.to_series().set_axis(P.site).loc[T.site].values
    perha = W[:, j] / P.ha.values[j]
    assert np.allclose(perha @ T[targets].values, W @ P[targets].values)
    return perha * A.valid_ha.values[:, None]


def summary(key, a, w, T):
    # a = valid hectares and w = expected number of copies of each donor stem.
    I = w > 0
    w = w[I]
    t = T[I]
    N = w.sum()
    m = t.merch.values
    merch = w @ m
    d = t.DBH.values
    h = t.HEIGHT.values
    b = t.ba.values
    order = np.argsort(-d, kind="stable")
    top = (
        np.minimum(w[order], np.maximum(0, 100 * a - np.r_[0, w[order].cumsum()[:-1]]))
        if N
        else np.array([])
    )
    g = w @ t.gross.values / a
    n = w @ t.net.values / a
    row = dict(
        id=key,
        GROSS_MVOL_PRED_HA=g,
        DWB_Factor=n / g if g else None,
        NET_MVOL_PRED_HA=n,
        TOT_STEM_GT_10m=N,
        SPH_GT_10m=N / a,
        TOT_STEM_MERCH=merch,
        SPH_MERCH=merch / a,
        Basal_Area_Ha=w @ b / a,
        AV_DIAM=w @ d / N if N else None,
        LoreyHt=w @ (b * h) / (w @ b) if N else None,
        Top_Height=top @ h[order] / top.sum() if N else None,
        QMD=np.sqrt(w @ d**2 / N) if N else None,
        MAX_HT=h.max() if N else None,
        NET_VOL_TREE=n * a / merch if merch else None,
        suppressed_ha=w @ t.suppressed.values / a,
        unlinked_ha=w @ t.unlinked.values / a,
        unlinked_suppressed_ha=w @ t.unlinkedS.values / a,
    )
    widths = []
    for k in range(10, 50, 2):
        use = (h >= k) & ((h < k + 2) | (k == 48)) & (m == 1)
        c = w[use].sum()
        mu = w[use] @ d[use] / c if c else None
        widths.append(dict(id=key, lo=k, hi=k + 2 if k != 48 else None, count=c, sph=c / a, dbh=mu))
    cohorts = []
    if merch:
        # Fractional tie sharing at a cohort boundary, so donor order cannot influence shares.
        groups, ind = np.unique(-h, return_inverse=True)
        sums = np.bincount(ind, w * m)
        before = sums.cumsum() - sums
        for lo, hi in [(0, 0.2), (0.2, 0.5), (0.5, 1.0)]:
            share = np.maximum(
                0, np.minimum(before + sums, hi * merch) - np.maximum(before, lo * merch)
            ) / np.maximum(sums, 1e-12)
            sp = pd.Series(w * m * share[ind]).groupby(t.SPECIES.values).sum()
            c = sp.sum()
            mix = (100 * sp[sp > 1e-10] / c).to_dict()
            cohorts.append(
                dict(id=key, cohort=int(100 * hi), count=c, mix=label(mix), raw=json.dumps(mix))
            )
    assert np.isclose(sum(x["count"] for x in widths), merch)
    return row, widths, cohorts


def cluster(A, G, minimum=0.4, maximum=2.0, mixwt=1):
    # Adjacency-constrained weighted Ward merges. No crossing point contacts or gaps.
    m = A.filter(regex="^pct_").to_numpy() / 100
    x = np.c_[m * mixwt, A.SPH_GT_10m / 1000, A.Top_Height.fillna(0) / 25]
    mass = A.area_ha.to_numpy().copy()
    adj = [set() for _ in G]
    sets = {i: [i] for i in range(len(A))}
    idx = sh.STRtree(G)
    for i, g in enumerate(G):
        for j in idx.query(g, predicate="intersects"):
            if i != j and g.boundary.intersection(G[j].boundary).length > 1e-5:
                adj[i].add(int(j))
    while True:
        best = None
        for i in sorted(sets):
            if mass[i] >= minimum - 1e-8:
                continue
            for j in adj[i]:
                a = mass[i]
                b = mass[j]
                if a + b > maximum + 1e-8:
                    continue
                dist = x[i] - x[j]
                key = (a * b / (a + b) * (dist @ dist), min(i, j), max(i, j))
                if best is None or key < best:
                    best = key
        if best is None:
            break
        _, i, j = best
        x[i] = (x[i] * mass[i] + x[j] * mass[j]) / (mass[i] + mass[j])
        mass[i] += mass[j]
        sets[i].extend(sets.pop(j))
        adj[i] = (adj[i] | adj[j]) - {i, j}
        for n in adj[i]:
            adj[n].discard(j)
            adj[n].add(i)
    labels = np.empty(len(A), dtype=object)
    polys = {}
    for j, ix in enumerate(sets.values()):
        key = f"S{j + 1:02d}"
        labels[ix] = key
        g = sh.union_all([G[i] for i in ix])
        assert g.is_valid and g.geom_type == "Polygon" and g.area / 10000 <= maximum + 1e-7
        polys[key] = g
    assert sh.symmetric_difference(sh.union_all(G), sh.union_all(list(polys.values()))).area < 0.001
    return labels, polys


def within(A, groups):
    out = {}
    for key in ["SPH_GT_10m", "Top_Height", "NET_MVOL_PRED_HA", "p95"]:
        x = A[key].fillna(0).to_numpy()
        w = A.valid_ha.to_numpy()
        ss = 0
        for g in set(groups):
            mask = groups == g
            ss += w[mask] @ (x[mask] - np.average(x[mask], weights=w[mask])) ** 2
        out[key] = np.sqrt(ss / w.sum())
    return out


def gj(rows, geom, name):
    features = [
        dict(type="Feature", geometry=sh.geometry.mapping(transform(to_ll, g)), properties=p)
        for p, g in zip(
            json.loads(rows.to_json(orient="records", double_precision=13)), geom, strict=True
        )
    ]
    data = dict(type="FeatureCollection", features=features)
    (out / (name + ".geojson")).write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))
    return data


def products(D, T, w, A, groups):
    # Keep two independent ledgers. Project detected candidates and a weighted field-list scenario.
    tables = []
    D["heightM"] = D.h
    b = T.assign(heightM=T.HEIGHT, dbhCm=T.DBH, species=T.SPECIES)
    expected = taper(b)
    good = np.array([i is not None for i in expected]) & (T.BROKEN_TOP_IND.values == "N")
    unknown = w[:, ~good] @ T.merch.values[~good]
    print("unsupported donor merch", unknown.sum())
    vals = np.array(
        [
            [sum(k["sort"] == s for k in row["logs"]) for s in ["Long", "Saw", "Pulp"]]
            + [row[k] for k in ("merchantableM3", "paid", "trim", "residual", "cad")]
            if row
            else [0] * 8
            for row in expected
        ]
    )
    sim = pd.DataFrame(
        (w * (good * T.merch.values)) @ vals,
        columns=["Long", "Saw", "Pulp", "merch_m3", "paid", "trim", "residual", "cad"],
    )
    sim["unsupported_stems"] = unknown
    sim.insert(0, "hex", A.id)
    sim["outside"] = A.outside
    assert np.allclose(sim.paid + sim.trim + sim.residual, sim.merch_m3)
    sim.to_csv(out / "weighted-products.csv", index=False)
    for mode in ["full", "short"]:
        R = taper(D, mode)
        ledger = []
        sums = []
        for t, b in zip(D.itertuples(), R, strict=True):
            if b is None:
                sums.append({})
                continue
            logs = b.pop("logs")
            assert abs(b["paid"] + b["trim"] + b["residual"] - b["merchantableM3"]) < 1e-8
            assert abs(sum(i["cad"] for i in logs) - b["cad"]) < 1e-7
            for cut, k in enumerate(logs):
                d = k["smallEndCm"]
                key = next((str(n) for n in [20, 30, 45, 60, 80, 90] if d <= n), "90+")
                ledger.append(
                    dict(
                        id=t.id,
                        hex=t.hex,
                        stand=t.stand,
                        proxy=t.species,
                        cut=cut + 1,
                        topBin=key,
                        **k,
                    )
                )
            sums.append({**b, "logs": len(logs)})
        rows = pd.DataFrame(sums, index=D.index)
        df = pd.DataFrame(ledger)
        if mode == "full":
            for key in rows:
                D[key] = rows[key]
            df.to_csv(out / "logs.csv", index=False)
            grouped = (
                df.groupby(["proxy", "lengthM", "topBin"])
                .agg(logs=("id", "size"), volume=("m3", "sum"), cad=("cad", "sum"))
                .reset_index()
            )
            grouped["logs_ha"] = grouped.logs / A.valid_ha.sum()
            grouped["m3_per_log"] = grouped.volume / grouped.logs
            grouped.to_csv(out / "sorts.csv", index=False)
        tables.append(
            dict(
                schedule=mode,
                matched=len(D) - rows.cad.isna().sum(),
                missing=rows.cad.isna().sum(),
                **rows[
                    [
                        "wholeStemM3",
                        "merchantableM3",
                        "paid",
                        "trim",
                        "residual",
                        "nonMerchantable",
                        "cad",
                        "logs",
                    ]
                ]
                .sum()
                .to_dict(),
            )
        )
    print(tables)
    pd.DataFrame(tables).to_csv(out / "schedules.csv", index=False)


def expanded_calibration(folder):
    """Read a BC replay folder without refitting against the target area."""
    plots = pd.read_csv(folder / "map/donors.csv")
    trees = pd.read_csv(folder / "map/list.csv")
    links = pd.read_csv(folder / "out/candidate_folds.csv")
    if len(plots) < 4 or not plots.site.is_unique or not (plots.ha > 0).all():
        raise ValueError("Expected at least four distinct donor plots with positive area")
    if not trees.site.isin(plots.site).all() or not links["plot"].isin(plots.site).all():
        raise ValueError("Tree and diameter records must refer to known donor plots")
    if not np.isfinite(plots[aba + itc + targets + ["ha"]]).all().all():
        raise ValueError("Incomplete plot features")
    if not np.isfinite(trees[targets + ["DBH", "HEIGHT", "unlinked", "unlinkedS"]]).all().all():
        raise ValueError("Incomplete donor list")
    counts = trees.groupby("site")[targets].sum().reindex(plots.site, fill_value=0)
    if not np.allclose(counts.values, plots[targets].values * plots.ha.values[:, None]):
        raise ValueError("Plot totals and expanded donor stems disagree")
    measured = links[(links.HEIGHT_SOURCE == "Field measured") & (links.BROKEN_TOP_IND == "N")]
    values = measured[["DBH", "h", "area"]].values
    if measured.group.nunique() < 2 or not np.isfinite(values).all() or not (values > 0).all():
        raise ValueError("Need positive measured diameter links from multiple groups")
    return plots, trees, measured


def run(calibration=None):
    out.mkdir(exist_ok=True)
    if calibration is None:
        P, T, L = train_table()
        compare(P)
        cal = validate(L)
        method = "Structure"
    else:
        P, T, cal = expanded_calibration(calibration)
        method = "Forest"
    from sklearn.linear_model import Ridge
    from calibrate import design

    log = np.log(cal.DBH)
    model = Ridge(alpha=1.0).fit(design(cal), log)
    spec = dict(
        intercept=model.intercept_,
        beta=model.coef_.tolist(),
        smear=np.exp(log - model.predict(design(cal))).mean(),
        min_height=float(cal.h.min()),
        max_height=float(cal.h.max()),
        min_m2=int(cal.area.min()),
        max_m2=int(cal.area.max()),
    )
    (out / "dbh-model.json").write_text(json.dumps(spec, indent=2))
    meta, aoi, H, x0, y0, aff, vri = get_inputs()
    D, M = detect(H, x0, y0)
    D = D.loc[sh.intersects_xy(aoi, D.x.to_numpy(), D.y.to_numpy())].copy()
    D["dbhCm"] = local(cal, D)
    D["bec"] = meta["bec"]
    D["species"] = [
        next((l for g, _, m, l, _ in vri if g.covers(sh.Point(x, y))), "UNK")
        for x, y in zip(D.x, D.y)
    ]
    D["dbh_extrapolated"] = (
        (D.h < cal.h.min())
        | (D.h > cal.h.max())
        | (D.area < cal.area.min())
        | (D.area > cal.area.max())
    )
    A, G = grid(aoi, H, x0, y0, D, vri)
    w = fit(A, P, T, method)
    T = T.assign(bec=T.site.map(P.set_index("site").bec))
    heights = []
    cohorts = []
    attrs = []
    for i, v in A.iterrows():
        u, h, c = summary(v.id, v.valid_ha, w[i], T)
        attrs.append(u)
        heights += h
        cohorts += c
    A = A.merge(pd.DataFrame(attrs), on="id")
    A["gap"] = A.TOT_STEM_GT_10m - A.detected
    A["positive_gap"] = A.gap.clip(lower=0)
    A["excess"] = (-A.gap).clip(lower=0)
    A["stand"], polys = cluster(A, G)
    D["stand"] = D.hex.map(A.set_index("id").stand)
    stats = []
    for name, x in [
        ("VRI dominant overlap", A.vri.values),
        ("Default", A.stand.values),
        ("Small", cluster(A, G, 0.2, 1.0)[0]),
        ("Large", cluster(A, G, 0.8, 3.0)[0]),
        ("Structure only", cluster(A, G, 0.4, 2.0, 0)[0]),
    ]:
        areas = A.area_ha.groupby(x).sum()
        stats.append(
            dict(
                method=name,
                units=len(areas),
                min_ha=areas.min(),
                max_ha=areas.max(),
                **within(A, x),
            )
        )
    print(pd.DataFrame(stats).round(2))
    pd.DataFrame(stats).to_csv(out / "stand-tests.csv", index=False)
    products(D, T, w, A, polys)
    for k in ["cad", "paid", "residual", "trim", "logs"]:
        A[k] = A.id.map(D.groupby("hex")[k].sum()).fillna(0.0)
    total = []
    B = []
    for key in list(polys) + ["All", "Range"]:
        m = (
            np.ones(len(A), bool)
            if key == "All"
            else ~A.outside
            if key == "Range"
            else A.stand == key
        )
        a = A.loc[m]
        area = a.valid_ha.sum()
        if not area:
            continue
        u, h, c = summary(key, area, w[m].sum(0), T)
        heights += h
        cohorts += c
        mix = {s[4:]: np.average(a[s], weights=a.area_ha) for s in A.filter(regex="^pct_")}
        u.update(
            area_ha=a.area_ha.sum(),
            valid_ha=area,
            SPECIES_LABEL=label(mix),
            flagged_ha=a[a.outside].valid_ha.sum(),
            cells=len(a),
            below_min=a.area_ha.sum() < 0.4 - 1e-8,
        )
        for k in [
            "detected",
            "positive_gap",
            "excess",
            "gap",
            "cad",
            "paid",
            "residual",
            "trim",
            "logs",
        ]:
            u[k] = a[k].sum()
        if key in polys:
            B.append(u)
        else:
            total.append(u)
    for d in total:
        print(d)
    B = pd.DataFrame(B)
    for name, rows in [
        ("hexagons", A),
        ("stands", B),
        ("candidates", D),
        ("classes", pd.DataFrame(heights)),
        ("cohorts", pd.DataFrame(cohorts)),
        ("totals", pd.DataFrame(total)),
    ]:
        rows.to_csv(out / (name + ".csv"), index=False)
    gj(A, G, "hexagons")
    gj(B, list(polys.values()), "stands")
    (out / "PGMaps.inventory.json").write_text(
        json.dumps(
            dict(
                format="pgmaps-hybrid-1",
                calibration=dict(plots=len(P), method=method, links=len(cal)),
                cells=json.loads((out / "hexagons.geojson").read_text())["features"],
                stands=json.loads((out / "stands.geojson").read_text())["features"],
            ),
            separators=(",", ":"),
        )
    )
    gj(D, sh.points(D.x, D.y), "candidates")
    crowns = {}
    for geom, id in shapes(M, mask=np.isin(M, D.id.values), transform=aff):
        crowns.setdefault(int(id), []).append(sh.geometry.shape(geom))
    gj(D, [sh.union_all(crowns[k]).intersection(aoi) for k in D.id], "crowns")
    print(
        "eligible", len(D), "supported", D.cad.notna().sum(), "DBH flags", D.dbh_extrapolated.sum()
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--calibration",
        type=Path,
        help="BC replay folder with map/donors.csv, map/list.csv and out/candidate_folds.csv",
    )
    run(parser.parse_args().calibration)
