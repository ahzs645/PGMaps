"""Real COGs with scene classifications. Predict on plots, never duplicate plot labels across trees."""

import numpy as np

from common import (
    area,
    bec,
    canopy,
    col,
    f,
    fit,
    folds,
    ids,
    read,
    save,
    score,
    slope,
    x,
    y,
    zone,
)
from optical import Transformer, extract, footprint, sites

bands = ["red", "green", "nir", "rededge1", "rededge2", "swir16"]
offsets = [(0, 0), (10, 0), (-10, 0), (0, 10), (0, -10)]
ratios = ["NDVI", "NDRE", "RE", "NDMI"]


def summarize():
    rec = []
    trans = Transformer.from_crs(3005, 32610, always_xy=True)
    ha = {r["cell"]: r for r in read("Gaffney-hectares")}
    for item in read("scenes", "satellite"):
        source = item["scene"]
        sub = {
            b: dict(np.load("satellite/" + source + "_" + b + ".npz"))
            for b in bands + ["scl"]
        }
        for name, pt in sites(item["region"]).items():
            if name.startswith("cell"):
                cell = ha[name[4:]]
                xx, yy = np.meshgrid(np.arange(100) + 0.5, np.arange(100) + 0.5)
                px, py = trans.transform(
                    xx.ravel() + float(cell["easting_sw"]),
                    yy.ravel() + float(cell["northing_sw"]),
                )
            else:
                px, py = footprint(name, pt)
            for dx, dy in offsets:
                a = {b: extract(d, name, px + dx, py + dy) for b, d in sub.items()}
                clean = np.isin(a.pop("scl"), [4, 5])
                good = clean & np.all([v > 0 for v in a.values()], axis=0)
                # Earth Search earthsearch:boa_offset_applied is true. These COGs have already been adjusted.
                assert all(bool(t["offset_applied"]) for t in sub.values())
                res = {b: float(v[good].mean() * sub[b]["scale"]) for b, v in a.items()}
                for k, i, j in [
                    ("NDVI", "nir", "red"),
                    ("NDRE", "nir", "rededge1"),
                    ("RE", "rededge2", "rededge1"),
                    ("NDMI", "nir", "swir16"),
                ]:
                    res[k] = (res[i] - res[j]) / (res[i] + res[j])
                rec.append(
                    dict(
                        site=name,
                        scene=source,
                        month=item["month"],
                        dx=dx,
                        dy=dy,
                        valid=good.mean(),
                        scl_ok=clean.mean(),
                        **res,
                    )
                )
    print(
        "valid",
        min(t["valid"] for t in rec if not t["dx"] and not t["dy"]),
        min(t["valid"] for t in rec),
    )
    assert min(t["valid"] for t in rec if not t["dx"] and not t["dy"]) >= 0.9
    save("s2", rec)


def encode(arr):
    return np.column_stack([arr == k for k in sorted(set(arr))]).astype(float)


def run():
    s2 = read("s2", "result")
    data = {(r["site"], r["month"], int(r["dx"]), int(r["dy"])): r for r in s2}
    units = read("units")
    keys = list(ids) + ["cell" + r["id"] for r in units]
    n = len(ids)
    pos = np.arange(n)
    block = np.arange(n, len(keys))
    group4 = {"PL": 0, "SW": 1, "SE": 1, "SB": 1, "BL": 2, "AT": 3, "EP": 3}
    shares = np.zeros((n, 4))
    for t in f:
        shares[list(ids).index(t["site"]), group4[t["species"]]] += float(t["dbh"]) ** 2
    shares /= shares.sum(axis=1)[:, None]
    # Residual variation in the net volume per unit of canopy predictor.
    # Penalty fixed before comparison. Unrepresented BEC levels fall back to the training average.
    base = np.r_[x, col(units, "predictor")]
    z = encode(np.r_[zone, np.repeat("SBS", len(units))])
    bz = encode(np.r_[bec, np.repeat("SBSmk1", len(units))])
    assert abs(slope(pos) * sum(base[block]) - 2789.28415344) < 0.02
    ledger = []
    species = []
    detail = []
    ba = []
    units_out = []
    for dx, dy in offsets:
        features = lambda month, cols, dx=dx, dy=dy: np.array(
            [[float(data[k, month, dx, dy][c]) for c in cols] for k in keys]
        )
        early, summer, fall = [features(k, ratios) for k in ("06", "08", "09")]
        seasons = np.column_stack([early, summer, fall])
        delta = np.column_stack([summer - early, fall - summer])
        sets = {
            "pooled": base[:, None][:, :0],
            "zone": z,
            "variant": bz,
            "aug": summer,
            "seasonal": seasons,
            "change": delta,
            "aug+change": np.column_stack([summer, delta]),
            "zone+seasonal": np.column_stack([z, seasons]),
            "reflectance": np.column_stack(
                [features(k, bands) for k in ("06", "08", "09")]
            ),
        }
        for name, feat in sets.items():
            if (dx or dy) and name in ["pooled", "zone", "variant"]:
                continue
            for optical_only in [False, True] if name == "seasonal" else [False]:
                label = "optical only" if optical_only else name
                xx = np.ones_like(base) if optical_only else base
                weights = area * xx[:n] ** 2
                spvar = feat if optical_only else np.column_stack([base, feat])

                def volume(tr, te, xx=xx, feat=feat, weights=weights):
                    return xx[te] * fit(feat, y / xx[:n], tr, te, weights).clip(0)

                total = volume(pos, block)
                if dx == dy == 0:
                    units_out.extend(
                        {"model": label, "cell": keys[i][4:], "pred_m3": val}
                        for i, val in zip(block, total)
                    )
                for fold, groups in folds.items():
                    p = np.zeros(n)
                    sp = np.zeros_like(shares)
                    for group in sorted(set(groups)):
                        tr = pos[groups != group]
                        te = pos[groups == group]
                        p[te] = volume(tr, te)
                        j = fit(spvar, shares, tr, te).clip(0)
                        sp[te] = j / j.sum(axis=1)[:, None]
                    s = {"fold": fold, "model": label, "dx": dx, "dy": dy}
                    if name == "pooled" and not optical_only:
                        np.testing.assert_allclose(p, canopy(groups))
                    ledger.append(dict(**s, **score(p), m3_30ha=sum(total)))
                    diff = abs(sp - shares) * 100
                    species.append(
                        dict(
                            **s,
                            tv=diff.sum(axis=1).mean() / 2,
                            lead=int(sum(sp.argmax(1) == shares.argmax(1))),
                            pine=diff[:, 0].mean(),
                            spruce=diff[:, 1].mean(),
                            fir=diff[:, 2].mean(),
                            broadleaf=diff[:, 3].mean(),
                        )
                    )
                    if dx == dy == 0:
                        for i, k in enumerate(ids):
                            detail.append(
                                dict(
                                    **s,
                                    site=k,
                                    area=area[i],
                                    obs=y[i],
                                    pred=p[i],
                                    gap_m3=area[i] * (p[i] - y[i]),
                                )
                            )
                            for j, cl in enumerate(
                                ["pine", "spruce", "fir", "deciduous"]
                            ):
                                ba.append(
                                    dict(
                                        **s,
                                        site=k,
                                        group=cl,
                                        observed=shares[i, j],
                                        estimated=sp[i, j],
                                    )
                                )
    save("volume", ledger)
    save("volume-holdouts", detail)
    save("block", units_out)
    save("species", species)
    save("basal-shares", ba)
    for t, r in zip(ledger, species):
        if t["dx"] == t["dy"] == 0 and t["fold"] != "zone":
            print(
                t["fold"],
                t["model"],
                *(round(t[k], 2) for k in ["wape", "bias", "m3_30ha"]),
                round(r["tv"], 2),
                r["lead"],
            )


if __name__ == "__main__":
    summarize()
    run()
