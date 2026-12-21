"""BC plot calibration. No stem information enters candidate generation."""

from pathlib import Path
import numpy as np
import pandas as pd
import scipy.ndimage as nd
from scipy.spatial.distance import cdist
from scipy.optimize import linear_sum_assignment
from scipy.sparse.csgraph import connected_components
from skimage.segmentation import watershed
from sklearn.linear_model import Ridge
from sklearn.ensemble import ExtraTreesRegressor
from pyproj import Transformer, Proj

out = Path("outputs")
aba = ["cover3", "cover10", "p95", "mean", "sd"]
itc = ["peaks", "peakMean", "areaMean", "peakSD"]
targets = ["sph", "merch", "ba", "gross", "net", "suppressed"]


def detect(H, x0, y0, sigma=0.4, *, min_height=10):
    """Co-ordinates refer to pixel centres. Segment crowns on the buffered tile."""
    ok = np.isfinite(H)
    blur = lambda h: nd.gaussian_filter(h.astype(float), sigma)
    S = blur(np.where(ok, H, 0)) / np.maximum(blur(ok), 1e-6)
    mask = ok & (H > 3)
    markers, n = nd.label(
        (S == nd.maximum_filter(S, 3)) & mask & (S >= 4), structure=np.ones((3, 3))
    )
    labels = watershed(-S, markers, mask=mask, connectivity=2)
    a = np.bincount(labels.ravel(), minlength=n + 1)
    # Highest raw metre pixel in each basin, ties broken by first raster index.
    ids = np.arange(1, n + 1)
    m = nd.maximum(np.where(ok, H, 0), labels, ids)
    ids = ids[m > min_height]
    ix = (
        nd.minimum(
            np.where(np.r_[0, m][labels] == H, np.arange(H.size).reshape(H.shape), H.size),
            labels,
            ids,
        ).astype(int)
        if len(ids)
        else np.array([], int)
    )
    y, x = np.unravel_index(ix, H.shape)
    tab = pd.DataFrame(dict(id=ids, x=x + x0, y=y0 - y, h=H[y, x], area=a[ids]))
    return tab, np.where(np.isin(labels, ids), labels, 0).astype("int32")


def features(h, c, area):
    h = h[np.isfinite(h)].astype(float)
    return dict(
        cover3=(h > 3).mean(),
        cover10=(h > 10).mean(),
        p95=np.percentile(h, 95),
        mean=h.mean(),
        sd=h.std(),
        peaks=len(c) / area,
        peakMean=c.h.mean() if len(c) else 0.0,
        areaMean=c.area.mean() if len(c) else 0.0,
        peakSD=c.h.std(ddof=0) if len(c) else 0.0,
    )


def match(d, t, r=2):
    # Maximum cardinality before distance. Each candidate and field tree may be used once.
    M = cdist(d[["x", "y"]], t[["x", "y"]])
    penalty = (len(d) + 1) * (r + 1)
    cost = np.c_[np.where(M <= r, M, penalty * 2), np.full((len(d), len(d)), penalty)]
    i, j = linear_sum_assignment(cost)
    keep = j < len(t)
    i = i[keep]
    j = j[keep]
    a = d.iloc[i].reset_index(drop=True).copy()
    for k in [
        "HEIGHT",
        "DBH",
        "HEIGHT_SOURCE",
        "SPECIES",
        "CR_CL",
        "VOL_WSV",
        "VOL_MER",
        "BROKEN_TOP_IND",
    ]:
        a[k] = t.iloc[j][k].to_numpy()
    a["key"] = t.index.to_numpy()[j]
    a["distance"] = M[i, j]
    return a


def train_table():
    P = pd.read_csv("pairs.csv")
    T = pd.read_csv("field.csv")
    assert T.site.nunique() == len(P) and P.site.is_unique
    T = T[(T.LV_D == "L") & (T.S_F == "S") & (T.HEIGHT > 10) & (T.DBH >= 2)].copy()
    assert (
        T.TREE_WT.eq(1).all()
        and T[["HEIGHT", "DBH", "VOL_MER", "VOL_DWB", "CR_CL"]].notna().all().all()
    )
    assert (T.VOL_MER + 1e-8 >= T.VOL_DWB).all()
    T["sph"] = 1.0
    T["merch"] = (T.VOL_MER > 0) * 1.0
    T["ba"] = np.pi * (T.DBH / 200) ** 2
    T["gross"] = T.VOL_MER
    T["net"] = T.VOL_DWB
    T["suppressed"] = (T.CR_CL == "S") * 1.0
    proj = Proj(3153)
    tr = Transformer.from_crs(3153, 4326, always_xy=True)
    if "x" in P:
        M = cdist(P[["x", "y"]], P[["x", "y"]])
        _, P["group"] = connected_components(
            (M < 5000) | (P.url.values[:, None] == P.url.values), directed=False
        )
        P["conv"] = [
            proj.get_factors(*tr.transform(p.x, p.y)).meridian_convergence for p in P.itertuples()
        ]
    T["unlinked"] = 1.0
    controls = []
    rows = []
    links = []
    trials = []
    for p in P.itertuples():
        v = np.load(f"crops/{p.site}.npz")
        H = v["chm"]
        x0, y0 = float(v["x"]), float(v["y"])
        y, x = np.indices(H.shape)
        h = H[np.hypot(x0 + x, y0 - y) <= p.rad]
        assert np.isfinite(h).mean() >= 0.95
        t = T[(T.site == p.site) & (T.DISTANCE <= p.rad)].copy()
        assert len(t) == (T.site == p.site).sum()
        ang = np.radians(t.AZIMUTH - p.conv)
        t["x"] = np.sin(ang) * t.DISTANCE
        t["y"] = np.cos(ang) * t.DISTANCE
        for sigma in [0.4, 0.75, 1.0, 1.25]:
            d, _ = detect(H, x0, y0, sigma)
            d = d[np.hypot(d.x, d.y) <= p.rad]
            a = match(d, t)
            trials.append(
                dict(
                    sigma=sigma,
                    group=p.group,
                    n=len(d),
                    ref=len(t),
                    links=len(a),
                    suppressedMatched=(a.CR_CL == "S").sum(),
                    absSPH=abs(len(d) - len(t)) / p.ha,
                )
            )
            if sigma == 0.4:
                T.loc[a.key, "unlinked"] = 0.0
                for turn in [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]:
                    theta = ang + np.radians(turn)
                    u = t.assign(x=np.sin(theta) * t.DISTANCE, y=np.cos(theta) * t.DISTANCE)
                    for tol in [1.0, 1.5, 2.0, 2.5, 3.0] if turn == 0 else [2.0]:
                        j = match(d, u, tol)
                        controls.append(
                            dict(
                                plot=p.Index + 1,
                                group=p.group,
                                turn=turn,
                                radius=tol,
                                links=len(j),
                                suppressed=(j.CR_CL == "S").sum(),
                                sum_error=abs(j.HEIGHT - j.h).sum(),
                            )
                        )
                links.append(a.assign(group=p.group, bec=p.bec))
                rows.append(
                    {
                        **features(h, d, p.ha),
                        **(t[targets].sum() / p.ha).to_dict(),
                        "count": len(d),
                        "field": len(t),
                        "paired": len(a),
                    }
                )
    P = pd.concat([P, pd.DataFrame(rows)], axis=1)
    a = (
        pd.DataFrame(trials)
        .groupby("sigma")
        .agg(dict(n="sum", ref="sum", links="sum", suppressedMatched="sum", absSPH="mean"))
    )
    a["precision"] = a.links / a.n
    a["recall"] = a.links / a.ref
    a["F1"] = 2 * a.links / (a.n + a.ref)
    print(a.round(3))
    a.to_csv(out / "detectors.csv")
    control = (
        pd.DataFrame(controls)
        .groupby(["turn", "radius"])[["links", "suppressed", "sum_error"]]
        .sum()
        .reset_index()
    )
    control["height_mae"] = control.sum_error / control.links
    control.to_csv(out / "matching-controls.csv", index=False)
    T["unlinkedS"] = T.unlinked * T.suppressed
    P["unlinked"] = (P.field - P.paired) / P.ha
    P["unlinkedS"] = P.site.map(T.groupby("site").unlinkedS.sum()).fillna(0) / P.ha
    return P, T, pd.concat(links, ignore_index=True)


def weights(a, b, model):
    cols = aba if model in ["ABA", "WeightedABA"] else itc if model == "ITC" else aba + itc
    x = a[cols].values
    y = b[cols].values
    if model in ["Light", "Structure", "WeightedABA"]:
        x = x.copy()
        y = y.copy()
        x[:, 5:] *= 0.25
        y[:, 5:] *= 0.25
        if model in ["Structure", "WeightedABA"]:
            x[:, 1] *= 2
            y[:, 1] *= 2
            x[:, 2] *= 1.5
            y[:, 2] *= 1.5
        sd = a[cols].values.std(0)
    else:
        sd = x.std(0)
    if model.startswith("Forest"):
        X = a[targets].to_numpy()
        rf = ExtraTreesRegressor(
            n_estimators=160, max_features=0.8, min_samples_leaf=1, random_state=125
        ).fit(x, X / np.maximum(X.std(0), 0.001))
        shared = rf.apply(y)[:, None, :] == rf.apply(x)[None, :, :]
        return (shared / shared.sum(1, keepdims=True)).mean(2)
    dist = cdist(y / np.maximum(sd, 1e-6), x / np.maximum(sd, 1e-6))
    k = 1 if model == "Nearest" else 4
    w = np.zeros_like(dist)
    ij = np.argsort(dist, axis=1)[:, :k]
    np.put_along_axis(w, ij, 1 / (np.take_along_axis(dist, ij, axis=1) + 0.05) ** 2, axis=1)
    return w / w.sum(1, keepdims=True)


def score(method, key, p, v):
    e = np.asarray(p) - np.asarray(v)
    return dict(
        method=method,
        target=key,
        n=len(e),
        mae=np.mean(abs(e)),
        bias=e.mean(),
        rmse=np.mean(e**2) ** 0.5,
        refMean=np.mean(v),
    )


def compare(P):
    records = []
    oof = P[["group", "bec", "gap", "ha", "count", "field", "paired"] + aba + itc + targets].copy()
    records.append(score("Zero", "suppressed", np.zeros(len(P)), P.suppressed))
    records.append(score("Raw peaks", "sph", P.peaks, P.sph))
    for method in [
        "ABA",
        "ITC",
        "Hybrid",
        "Nearest",
        "Forest",
        "Light",
        "Structure",
        "WeightedABA",
    ]:
        y = np.zeros((len(P), len(targets)))
        for k in P.group.unique():
            a = P[P.group != k]
            b = P[P.group == k]
            y[b.index] = weights(a, b, method) @ a[targets].values
        for j, key in enumerate(targets):
            records.append(score(method, key, y[:, j], P[key]))
            oof[method + "_" + key] = y[:, j]
    for name in ["unlinked", "unlinkedS"]:
        oof[name] = P[name]
        for method in ["Structure", "WeightedABA", "Zero"]:
            y = np.zeros(len(P))
            if method != "Zero":
                for group in P.group.unique():
                    a = P[P.group != group]
                    b = P[P.group == group]
                    y[b.index] = weights(a, b, method) @ a[name].values
            records.append(score(method, name, y, P[name]))
            oof[method + "_" + name] = y
    # A paired cluster bootstrap resamples spatial blocks, keeping every plot in the block.
    rng = np.random.default_rng(7)
    groups = P.group.unique()
    draw = rng.choice(groups, size=(10000, len(groups)))
    parts = []
    for name in ["sph", "merch", "net", "suppressed", "unlinked", "unlinkedS"]:
        refs = ["WeightedABA"]
        if name == "sph":
            refs += ["peaks"]
        if name in ["suppressed", "unlinked", "unlinkedS"]:
            refs += ["Zero"]
        for ref in refs:
            y = P.peaks if ref == "peaks" else 0 if ref == "Zero" else oof[ref + "_" + name]
            diff = abs(oof["Structure_" + name] - P[name]) - abs(y - P[name])
            vals = diff.groupby(P.group).sum().values[draw].sum(1) / P.groupby(
                "group"
            ).size().values[draw].sum(1)
            parts.append(
                dict(
                    target=name,
                    against=ref,
                    difference=diff.mean(),
                    lo=np.percentile(vals, 2.5),
                    hi=np.percentile(vals, 97.5),
                )
            )
    pd.DataFrame(parts).to_csv(out / "paired-differences.csv", index=False)
    s = pd.DataFrame(records)
    print(s.pivot(index="method", columns="target", values="mae").round(2))
    oof.to_csv(out / "folds.csv", index=False)
    s.to_csv(out / "comparison.csv", index=False)
    b = oof.groupby("group").apply(
        lambda q: pd.Series(
            {
                "raw": abs(q.peaks - q.sph).mean(),
                "hybrid": abs(q.Structure_sph - q.sph).mean(),
                "ABA": abs(q.WeightedABA_sph - q.sph).mean(),
            }
        ),
        include_groups=False,
    )
    print(b.round(1))
    b.to_csv(out / "regions.csv")


def design(df):
    return np.log(np.c_[df.h, np.sqrt(4 * df.area / np.pi)])


def local(a, b, cols=2):
    x = design(a)[:, :cols]
    y = design(b)[:, :cols]
    model = Ridge(alpha=1.0).fit(x, np.log(a.DBH))
    return np.exp(model.predict(y)) * np.exp(np.log(a.DBH) - model.predict(x)).mean()


def dbh(L):
    l = L[(L.HEIGHT_SOURCE == "Field measured") & (L.BROKEN_TOP_IND == "N")].copy()
    l["Jucker"] = 0.557 * (l.h * np.sqrt(l.area * 4 / np.pi)) ** 0.809 * np.exp(0.056**2 / 2)
    for k in l.group.unique():
        a = l[l.group != k]
        b = l[l.group == k]
        for n, name in enumerate(["Height", "Local"]):
            l.loc[b.index, name] = local(a, b, n + 1)
    scores = [score(m, "dbh", l[m], l.DBH) for m in ["Jucker", "Height", "Local"]]
    print(len(L), len(l), len(l.group.unique()), pd.DataFrame(scores).round(2))
    return l, scores


if __name__ == "__main__":
    p, t, l = train_table()
    print(len(t), t.HEIGHT_SOURCE.value_counts(), t.suppressed.sum(), p.group.nunique())
    compare(p)
    dbh(l)
