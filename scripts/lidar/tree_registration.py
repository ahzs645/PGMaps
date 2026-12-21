"""Fit small per-survey offsets after independent tree detection.

All arrays have columns easting, northing and height above ground (metres).
A positive offset means the LiDAR observation exceeds the field value.
Subtract it from a candidate to express it in the reference frame.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from pyproj import CRS, Transformer
from scipy.ndimage import gaussian_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import min_weight_full_bipartite_matching
from scipy.spatial import cKDTree


def add_registration_options(parser):
    parser.add_argument(
        "--tree-controls", type=Path, help="Private fit/check/stem JSON"
    )
    parser.add_argument(
        "--registration-out", type=Path, help="Separate private association audit"
    )


def registration_args(parser):
    args = parser.parse_args()
    if args.tree_controls and not args.registration_out:
        parser.error("--tree-controls requires a private --registration-out path")
    if args.registration_out:
        reserved = [
            getattr(args, k, None) for k in ("tree_controls", "source", "output")
        ]
        if args.registration_out.resolve() in [p.resolve() for p in reserved if p]:
            parser.error("Registration needs a separate file")
    return args


def points(rows):
    x = np.asarray(rows, dtype=float)
    if x.shape == (0,):
        x = x.reshape(0, 3)
    if x.ndim != 2 or x.shape[1] != 3 or not np.isfinite(x).all():
        raise ValueError("Expected finite metric easting, northing and height")
    return x


def associate(stems, candidates, radius=2.0, *, use_height=True, margin=0.2):
    """Sparse, maximum-cardinality matching with minimum residual cost.

    Return indices into the original arrays. Only reciprocal, well-separated
    choices get a 'distinct' flag. All others require manual review.
    """
    stems, candidates = points(stems), points(candidates)
    if not np.isfinite(radius) or radius <= 0 or margin < 0:
        raise ValueError("Invalid association limits")
    n, m = len(stems), len(candidates)
    if not n or not m:
        return []
    edges = cKDTree(stems[:, :2]).sparse_distance_matrix(
        cKDTree(candidates[:, :2]), radius, output_type="coo_matrix"
    )
    i, j, d = edges.row, edges.col, edges.data
    dh = candidates[j, 2] - stems[i, 2]
    relative = np.abs(dh) / np.maximum(3.0, stems[i, 2] * 0.25)
    ok = relative <= 1 if use_height else np.ones(len(i), bool)
    cost = (d / radius) ** 2
    if use_height:
        cost += relative**2
    i, j, cost = i[ok], j[ok], cost[ok]
    # Each row can match a private dummy. One extra real link outweighs
    # any improvement in the sum of the bounded real costs.
    dummy = np.arange(n)
    graph = coo_matrix(
        (
            np.r_[1 + cost, np.full(n, 4.0 * (n + 1))],
            (np.r_[i, dummy], np.r_[j, m + dummy]),
        ),
        shape=(n, m + n),
    ).tocsr()
    _, assigned = min_weight_full_bipartite_matching(graph)
    selected = j == assigned[i]
    other_s, other_c = np.full(n, np.inf), np.full(m, np.inf)
    np.minimum.at(other_s, i[~selected], cost[~selected])
    np.minimum.at(other_c, j[~selected], cost[~selected])
    result = []
    for r, c, distance, height, value in zip(
        i[selected], j[selected], d[ok][selected], dh[ok][selected], cost[selected]
    ):
        gap = min(other_s[r], other_c[c]) - value
        result.append(
            {
                "stem": int(r),
                "candidate": int(c),
                "distance_m": float(distance),
                "dh_m": float(height),
                "cost": float(value),
                "margin": float(gap) if np.isfinite(gap) else None,
                "distinct": bool(gap >= margin and gap > 0 and value <= 0.5),
            }
        )
    return result


def _loss(stems, detections, offset):
    links = associate(stems, detections - offset)
    # Fixed denominator. An unmatched control gets the full penalty.
    return float(1 - sum(max(0, 1 - x["cost"]) for x in links) / len(stems)), len(links)


def calibrate(detections, fit, check):
    """Estimate translation by height-filtered displacement voting.

    Controls are unpaired. Both fit and check sets are external to the
    detector. No shift is applied unless separate controls support it.
    """
    d, f, v = map(points, (detections, fit, check))
    audit = {
        "status": "insufficient_controls",
        "offset_m": [0.0] * 3,
        "fit": len(f),
        "check": len(v),
        "detections": len(d),
    }
    if not len(f) and not len(v):
        audit["status"] = "no_controls"
        return audit
    if len(f) < 12 or len(v) < 8 or len(d) < 12:
        return audit
    if len(np.unique(np.vstack([f, v])[:, :2], axis=0)) != len(f) + len(v):
        raise ValueError("Control coordinates must be unique across fit and check")
    edges = cKDTree(f[:, :2]).sparse_distance_matrix(
        cKDTree(d[:, :2]), 4, output_type="coo_matrix"
    )
    delta = d[edges.col] - f[edges.row]
    keep = np.abs(delta[:, 2]) <= 3.0
    delta = delta[keep]
    if len(delta) < 8:
        return audit
    edges_m = np.arange(-4.125, 4.25, 0.25)
    hist = np.histogram2d(*delta[:, :2].T, bins=edges_m)[0]
    votes = gaussian_filter(hist, 1.8, mode="constant")
    peak = np.unravel_index(votes.argmax(), votes.shape)
    xy = np.asarray(peak) * 0.25 - 4
    shift = np.r_[xy, 0.0]
    for _ in range(3):
        links = associate(f, d - shift, radius=1.25)
        if len(links) < max(8, 0.3 * len(f)):
            return audit
        diffs = np.array([d[x["candidate"]] - f[x["stem"]] for x in links])
        shift = np.median(diffs, axis=0)
    audit.update(
        proposed_m=shift.tolist(),
        support=len(links),
        median_scatter_m=float(
            np.median(np.linalg.norm((diffs - shift)[:, :2], axis=1))
        ),
    )
    if np.linalg.norm(shift[:2]) > 3 or abs(shift[2]) > 2:
        audit["status"] = "out_of_range"
        return audit
    base, n0 = _loss(v, d, np.zeros(3))
    after, n1 = _loss(v, d, shift)
    audit.update(
        loss_raw=base, loss_trial=after, check_links_raw=n0, check_links_trial=n1
    )
    if n1 < max(5, n0, 0.35 * len(v)) or base - after < 0.05:
        audit["status"] = "no_validation_gain"
        return audit
    audit.update(status="accepted", offset_m=shift.tolist())
    return audit


def register_groups(groups, source, epsg, controls=None):
    """Run once per detector and survey. Return a separate, private audit."""
    crs = CRS.from_epsg(epsg)
    if not crs.is_projected or any(
        ax.unit_conversion_factor != 1 for ax in crs.axis_info[:2]
    ):
        raise ValueError("Use a projected horizontal CRS in metres")
    if controls is not None and (
        controls.get("source_sha256") != source
        or controls.get("epsg") != epsg
        or not source
    ):
        raise ValueError("Control survey or metric EPSG mismatch")
    controls = controls or {}
    sets = [controls.get(k, []) for k in ("fit", "check", "stems")]
    ids = [str(x["id"]) for group in sets for x in group]
    if len(set(ids)) != len(ids):
        raise ValueError("Duplicate control or target ID")
    fit, check, stems = [
        points([[r["e"], r["n"], r["height_m"]] for r in group]) for group in sets
    ]
    if (
        len(stems)
        and len(fit) + len(check)
        and (
            cKDTree(np.vstack([fit, check])[:, :2]).query(stems[:, :2])[0] < 0.01
        ).any()
    ):
        raise ValueError("Target coordinates overlap calibration controls")
    export = Transformer.from_crs(crs, 4326, always_xy=True)
    result = {
        "schema": 1,
        "source_sha256": source,
        "epsg": epsg,
        "methods": {},
        "convention": "candidate ENH minus offset_m equals reference ENH in metres",
    }
    for name, rows in groups.items():
        labels = [str(r[0]) for r in rows]
        if len(set(labels)) != len(labels):
            raise ValueError("Duplicate candidate ID within method")
        d = points([r[1:] for r in rows])
        audit = calibrate(d, fit, check)
        aligned = d - audit["offset_m"]
        # Joint assignment prevents two controls/targets claiming the same tree.
        all_stems = np.vstack([stems, fit, check])
        links = associate(all_stems, aligned)
        audit["targets"] = len(stems)
        audit["links"] = [
            dict(x, stem=sets[2][x["stem"]]["id"], candidate=labels[x["candidate"]])
            for x in links
            if x["stem"] < len(stems)
        ]
        if audit["status"] == "accepted":
            audit["aligned"] = [
                {"id": tag, "lon": lon, "lat": lat, "height_m": float(h)}
                for tag, (x, y, h) in zip(labels, aligned)
                for lon, lat in [export.transform(x, y, errcheck=True)]
            ]
        result["methods"][name] = audit
    return result


def write_registration(features, source, epsg, destination, controls_path=None):
    """Accept PGMaps inventory polygons with apex lon/lat or GeoJSON points."""
    if controls_path and not destination:
        raise ValueError("Specify a separate destination for the control audit")
    if not destination:
        return
    if controls_path and Path(destination).resolve() == Path(controls_path).resolve():
        raise ValueError("Registration output would replace the controls")
    project = Transformer.from_crs(4326, epsg, always_xy=True)
    groups = {}
    for feature in features:
        props = feature["properties"]
        if "lon" in props and "lat" in props:
            lon, lat = props["lon"], props["lat"]
        elif feature["geometry"]["type"] == "Point":
            lon, lat = feature["geometry"]["coordinates"][:2]
        else:
            raise ValueError("Provide candidate lon/lat for non-point geometry")
        e, n = project.transform(lon, lat, errcheck=True)
        groups.setdefault(props.get("method", "default"), []).append(
            (props["id"], e, n, props["height_m"])
        )
    controls = json.loads(Path(controls_path).read_text()) if controls_path else None
    result = register_groups(groups, source, epsg, controls)
    if controls_path:
        result["controls_sha256"] = hashlib.sha256(
            Path(controls_path).read_bytes()
        ).hexdigest()
    path = Path(destination)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("inventory", type=Path)
    cli.add_argument("--epsg", type=int, required=True)
    cli.add_argument("--controls", type=Path)
    cli.add_argument("--output", type=Path, required=True)
    opt = cli.parse_args()
    if opt.output.resolve() in [
        p.resolve() for p in [opt.inventory, opt.controls] if p
    ]:
        cli.error("Choose a separate output path")
    payload = json.loads(opt.inventory.read_text())
    digest = (
        payload.get("source_sha256")
        or hashlib.sha256(opt.inventory.read_bytes()).hexdigest()
    )
    write_registration(
        payload.get("crowns", payload)["features"],
        digest,
        opt.epsg,
        opt.output,
        opt.controls,
    )
