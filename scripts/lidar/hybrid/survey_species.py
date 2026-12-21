"""Compare registered multi-resolution imagery on field-verified crown identities."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from affine import Affine
from calibrate import detect
from crown_species import crown_features, evaluate, groups
from validation import anchors, check, read


def extract(folder, out):
    anchors(folder, full=True)
    field = read(folder, "census", "plot_id stem_id")
    index = read(folder, "imagery", "plot_id")
    check(
        index.chip.is_unique and index.chip.str.fullmatch("[a-zA-Z0-9_-]+").all(),
        "use distinct simple chip names",
    )
    check(set(index.plot_id) == set(field.plot_id), "supply an image set for every plot")
    check(not index.zone.eq("All").any(), "All is reserved for the summary")
    boxes = {}
    samples = []
    audit = []
    signature = None
    for entry in index.itertuples():
        chip = entry.chip
        path = folder / "imagery" / chip

        def load(name):
            with rasterio.open(path / (name + ".tif")) as src:
                return (
                    src.read(masked=True).astype("float64").filled(np.nan),
                    src.transform,
                    src.crs,
                )

        rgb, tr, cr = load("rgb")
        ch, tc, cc = load("chm")
        labels, tl, cl = load("labels")
        check(
            cc and cc.is_projected and cc.linear_units_factor[1] == 1 and cr == cc == cl,
            "use a common projected metre CRS",
        )
        check(
            tc == Affine(1, 0, tc.c, 0, -1, tc.f) and len(ch) == 1,
            "need a north-up 1 m canopy model",
        )
        check(tr.a > 0, "RGB must run west to east")
        factor = round(1 / tr.a)
        check(
            factor in (2, 4, 5, 10, 20) and (tr * Affine.scale(factor)).almost_equals(tc),
            "RGB must align at 5, 10, 20, 25 or 50 cm",
        )
        h, w = ch.shape[1:]
        check(
            rgb.shape == (3, h * factor, w * factor)
            and labels.shape == (1, h * factor, w * factor)
            and tr == tl,
            "check image and label grids",
        )
        present = labels[np.isfinite(labels)]
        check(
            ((present >= 0) & (present == np.floor(present))).all(),
            "use whole nonnegative crown IDs",
        )
        bands = np.empty((0, h, w))
        if (path / "bands.tif").exists():
            bands, tb, cb = load("bands")
            check(
                tb == tc and cb == cc and bands.shape[1:] == (h, w) and len(bands) >= 2,
                "use aligned multiband 1 m spectra",
            )
        sig = (factor, cc, len(bands))
        check(
            signature is None or signature == sig,
            "use one CRS, native resolution and band count per experiment",
        )
        signature = sig
        boxes[chip] = rasterio.transform.array_bounds(h, w, tc)
        peaks = {s: detect(ch[0], tc.c + 0.5, tc.f - 0.5, s)[0] for s in [0.4, 0.75, 1.0]}
        for row in field[field.plot_id == entry.plot_id].itertuples():
            log = dict(plot_id=entry.plot_id, stem_id=row.stem_id, chip=chip, reason="missed")
            audit.append(log)
            if row.status == "missed":
                continue
            check(
                row.crown_id.isascii()
                and row.crown_id.isdecimal()
                and str(int(row.crown_id)) == row.crown_id
                and 0 < int(row.crown_id) <= 2**32 - 1,
                "expected canonical positive integer crown IDs",
            )
            mask = labels[0] == int(row.crown_id)
            check(mask.any(), "absent labelled crown in " + chip)
            features = crown_features(rgb, ch[0], bands, mask, factor)
            if not features:
                log["reason"] = "nodata"
                continue
            for s, d in peaks.items():
                x = ((d.x.to_numpy() - tc.c) * factor).astype(int)
                y = ((tc.f - d.y.to_numpy()) * factor).astype(int)
                features[f"hits_{s}"] = int(mask[y, x].sum())
            log["reason"] = "used"
            samples.append(
                dict(
                    indvdID=f"{chip}/{row.stem_id}",
                    siteID=entry.zone,
                    taxonID=row.species,
                    canopyPosition="suppressed" if row.suppressed == "yes" else "other",
                    height=row.measured_h_m,
                    chip=chip,
                    **features,
                )
            )
    out.mkdir(exist_ok=True, parents=True)
    pd.DataFrame(audit).to_csv(out / "imagery_coverage.csv", index=False)
    check(samples, "no labelled crowns with usable pixels")
    table = pd.DataFrame(samples)
    table["group"] = table.chip.map(groups(boxes, table.rename(columns={"chip": "rsFile"})))
    return table, f"rgb_{100 // factor}cm"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    table, name = extract(args.folder, args.out)
    evaluate(table, args.out, name)
