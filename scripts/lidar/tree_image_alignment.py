"""Screen canopy and imagery grid alignment without any tree locations.

Inputs share a north-up metric grid. Positive east and north indicate where
to sample the image relative to the canopy pixel. This shift only applies to
image features. Canopy parallax makes it unsafe as a field or ground shift.
"""

import numpy as np
from scipy import ndimage as ndi


def image_offset(chm, image, resolution=1.0, limit_m=3.0):
    h, b = np.asarray(chm, float), np.asarray(image, float)
    if (
        h.ndim != 2
        or h.shape != b.shape
        or not 0 < resolution <= limit_m
        or not np.isfinite(limit_m)
    ):
        raise ValueError("Expected matching metric grids and positive resolution")
    audit = {"status": "insufficient_overlap", "image_sample_en_m": [0.0, 0.0]}
    valid = np.isfinite(h) & np.isfinite(b)
    r = round(limit_m / resolution)
    pad = r + int(np.ceil(3 / resolution))
    if min(h.shape) < 4 * pad + 12 or valid.sum() < 1000:
        return audit
    h = np.where(valid, h, 0)
    b = np.where(valid, b, 0)

    def texture(x):
        return ndi.gaussian_filter(x, 0.6 / resolution) - ndi.gaussian_filter(
            x, 2.5 / resolution
        )

    u, v = map(texture, (h, b))
    ok = ndi.minimum_filter(valid, size=2 * pad + 1, mode="constant") & (
        ndi.gaussian_filter(h, 1 / resolution) > 3
    )
    i, j = np.where(ok)
    left = j < h.shape[1] // 2 - pad
    right = j > h.shape[1] // 2 + pad
    if min(left.sum(), right.sum()) < 500:
        return audit

    def search(sel):
        y, x = i[sel], j[sel]
        step = max(1, len(y) // 12000)
        y, x = y[::step], x[::step]

        def standardize(z):
            return (z - z.mean()) / max(z.std(), 1e-9)

        a = standardize(u[y, x])
        return {
            (dc, -dr): float(np.mean(a * standardize(v[y + dr, x + dc])))
            for dc in range(-r, r + 1)
            for dr in range(-r, r + 1)
        }

    fit, check = search(left), search(right)
    k = max(fit, key=fit.get)
    audit.update(
        trial_en_m=[float(x * resolution) for x in k],
        fit_correlation=fit[k],
        check_raw=check[0, 0],
        check_trial=check[k],
    )
    if (
        k == (0, 0)
        or fit[k] - fit[0, 0] < 0.02
        or check[k] - check[0, 0] < 0.02
        or check[k] < 0.15
    ):
        audit["status"] = "no_validation_gain"
    elif max(map(abs, k)) >= r:
        audit["status"] = "search_boundary"
    else:
        audit.update(status="accepted", image_sample_en_m=audit["trial_en_m"])
    return audit
