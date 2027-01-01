"""Assess the saved point assignments and 2D crown columns, with exact row correspondence."""

import argparse
import base64
import csv
import gzip
import io
from zipfile import ZipFile
import json
from pathlib import Path

import numpy as np
import laspy
from process import ANALYSIS_FIELDS
from faib_sources import sha
from scipy.spatial import cKDTree
import shapely
from assess_trees import APP, roof_hits
from crown_conflicts import grouping_fields, inventory_checks
from review_isolation import INVENTORY, UTM, get_points
from tree_structure import assess, FLAGS

COLUMNS = {"sat": 5, "forainet": 6, "fora-fixed": 9, "fora-variable": 10}
NAMES = {
    "pg-raw": "PGMaps raw",
    "pg-conservative": "PGMaps conservative splits",
    "pg-balanced": "PGMaps balanced splits",
    "pg-mean": "PGMaps smoothed",
    "pg-wide": "PGMaps wide",
    "faib-watershed": "FAIB-style peaks + PGMaps watershed",
    "sat": "SegmentAnyTree",
    "forainet": "ForAINet",
    "foresttools-base": "ForestTools reference",
    "foresttools-fine": "ForestTools fine",
    "foresttools-coarse": "ForestTools coarse",
    "fora-fixed": "FORA fixed",
    "fora-variable": "FORA variable",
}


class AssignmentIndex:
    """Build one core index for all candidate polygons and 3D labels."""

    def __init__(self, p):
        # Only polygon assignments have a two metre cutoff. A sorted
        # latitude slice avoids scanning all source rows for every footprint.
        canopy = np.flatnonzero(p[:, 3] >= 2)
        self.order = canopy[p[canopy, 1].argsort()]
        self.lon = p[self.order, 0]
        self.lat = p[self.order, 1]
        self.groups = {}
        for col in COLUMNS.values():
            keys = p[:, col]
            idx = keys.argsort(kind="stable")
            values = keys[idx]
            cuts = np.r_[0, np.flatnonzero(np.diff(values)) + 1, len(values)]
            self.groups[col] = {
                int(values[a]): idx[a:b]
                for a, b in zip(cuts, cuts[1:])
                if a < b and values[a] >= 0
            }

    def nearby(self, bounds):
        west, south, east, north = bounds
        lower = self.lat.searchsorted(south)
        upper = self.lat.searchsorted(north, side="right")
        lon = self.lon[lower:upper]
        return np.sort(self.order[lower:upper][(lon >= west) & (lon <= east)])


def assigned(f, p, index=None):
    props = f["properties"]
    col = COLUMNS.get(props["method"])
    if col is not None:
        out = (
            np.flatnonzero(p[:, col] == props["label"])
            if index is None
            else index.groups[col].get(props["label"], np.empty(0, dtype=int))
        )
        if len(out) != props["point_count"]:
            raise ValueError(f"Return count differs for {props['local_id']}")
        return out
    g = shapely.geometry.shape(f["geometry"])
    west, south, east, north = g.bounds
    lon, lat = p[:, 0], p[:, 1]
    if index is None:
        idx = np.flatnonzero(
            (lon >= west)
            & (lon <= east)
            & (lat >= south)
            & (lat <= north)
            & (p[:, 3] >= 2)
        )
    else:
        idx = index.nearby(g.bounds)

    return idx[shapely.intersects_xy(g, lon[idx], lat[idx])]


def group_methods(features, core, p):
    index = AssignmentIndex(p)
    methods = {}
    for el in features:
        v = el["properties"]
        if v["chunk"] == core:
            methods.setdefault(v["method"], []).append((el, assigned(el, p, index)))
    if methods.keys() - NAMES.keys():
        raise ValueError("Unexpected inventory method")
    return {name: methods[name] for name in NAMES if name in methods}


def correspondence(idx, labels, sizes):
    """Best intersection over union and substantial competing labels, all on the same source rows."""
    if not len(idx):
        return None, None, None
    keys, counts = np.unique(labels[idx], return_counts=True)
    candidates = [
        (n / (len(idx) + sizes[k] - n), int(k))
        for k, n in zip(keys, counts)
        if k in sizes
    ]
    best, label = max(candidates, default=(0, None))
    substantial = sum(
        1 for k, n in zip(keys, counts) if k in sizes and n >= 0.2 * len(idx)
    )
    return label, round(float(best), 4), substantial


def packed(array):
    return base64.b64encode(
        gzip.compress(array.astype("<i4").tobytes(), mtime=0, compresslevel=4)
    ).decode()


def read_source(source, data, cores, keep_points=False):
    """Match each cached return to the raw LAS row and verify the coordinates."""
    if sha(source) != data["source_sha256"]:
        raise ValueError("Source file differs from the inventory")
    all_points = np.concatenate(list(cores.values()))
    indices = all_points[:, 4].astype("i8")
    order = np.argsort(indices)
    ids = indices[order]
    if ids[0] < 0 or np.any(np.diff(ids) <= 0):
        raise ValueError("Unexpected original LAZ rows")
    x, y = UTM.transform(*all_points[:, :2].T)
    expected = np.rint(np.c_[x, y, all_points[:, 2]] * 100).astype("i4")
    classes = np.full(len(indices), -1, "i4")
    start = 0
    fields = laspy.DecompressionSelection.all() if keep_points else ANALYSIS_FIELDS
    with laspy.open(source, decompression_selection=fields) as f:
        header = f.header
        original = (
            laspy.ScaleAwarePointRecord.zeros(len(indices), header=header)
            if keep_points
            else None
        )
        for pts in f.chunk_iterator(2_000_000):
            end = start + len(pts)
            lo, hi = np.searchsorted(ids, [start, end])
            if hi > lo:
                offsets = ids[lo:hi] - start
                picked = order[lo:hi]
                xyz = np.column_stack(
                    [np.asarray(v)[offsets] for v in (pts.x, pts.y, pts.z)]
                )
                if not np.array_equal(np.rint(xyz * 100), expected[picked]):
                    raise ValueError("Coordinates do not match original LAZ rows")
                if original is not None:
                    original.array[picked] = pts.array[offsets]
                codes = np.asarray(pts.classification)[offsets].astype("i4")
                classes[picked] = codes + 256 * np.asarray(pts.withheld)[
                    offsets
                ].astype("i4")
            start = end
    if np.any(classes < 0):
        raise ValueError("Missing original LAZ rows")
    parts = np.split(classes, np.cumsum([len(p) for p in cores.values()])[:-1])
    return dict(zip(cores, parts, strict=True)), header, original


def export_clouds(
    target, header, original, cores, rows, selections, register, source_sha
):
    """Preserve full source point fields and add height and zero-based source row."""
    crs = header.parse_crs()
    if header.point_format.id != 6 or [c.to_epsg() for c in crs.sub_crs_list] != [
        3157,
        6647,
    ]:
        raise ValueError("Unexpected original point format or projection")
    clean = laspy.LasHeader(point_format=6, version="1.4")
    clean.scales = header.scales
    clean.offsets = header.offsets
    clean.add_crs(crs)
    clean.add_extra_dims(
        [
            laspy.ExtraBytesParams(
                name="original_row",
                type=np.uint32,
                description="Zero-based source LAZ row",
            ),
            laspy.ExtraBytesParams(
                name="hag_cm", type=np.int32, description="Height above terrain in cm"
            ),
        ]
    )
    points = laspy.ScaleAwarePointRecord.zeros(len(original), header=clean)
    for name in original.array.dtype.names:
        points.array[name] = original.array[name]
    starts = {}
    offset = 0
    for k, core in cores.items():
        starts[k] = offset
        end = offset + len(core)
        points.original_row[offset:end] = core[:, 4].astype("u4")
        points.hag_cm[offset:end] = np.rint(core[:, 3] * 100).astype("i4")
        offset = end
    tmp = target.with_suffix(target.suffix + ".part")
    with ZipFile(tmp, "w") as archive:
        archive.write(register, register.name)
        archive.writestr(
            "README.txt",
            f"""LiDARBC 093G086444  /  source SHA-256 {source_sha}
Join core/method/label.laz to the register using core, method and label.
Methods overlap. Point assignments use model instance IDs. Column assignments use 2D crown footprints above 2 m inclusive.
X and Y use EPSG 3157 metres. Z is CGVD2013 elevation. hag_cm is height above terrain in centimetres.
original_row is the zero-based index in the source LAZ. Original classifications and noise returns are preserved.
Derived from Province of British Columbia data under the Open Government Licence – British Columbia.
https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc
""",
        )
        for row, idx in zip(rows, selections, strict=True):
            if not len(idx):
                continue
            core = row["core"]
            selected = points[starts[core] + idx]
            cloud = laspy.LasData(clean.copy(), points=selected)
            buffer = io.BytesIO()
            cloud.write(buffer, do_compress=True, laz_backend=laspy.LazBackend.Lazrs)
            binary = buffer.getvalue()
            saved = laspy.read(io.BytesIO(binary), laz_backend=laspy.LazBackend.Lazrs)
            if (
                not np.array_equal(saved.points.array, selected.array)
                or saved.header.point_count != row["returns"]
                or saved.header.parse_crs() != crs
            ):
                raise ValueError("LAZ serialization changed source data")
            archive.writestr(f"{core}/{row['method']}/{row['label']}.laz", binary)
    tmp.replace(target)


def screened(heights, classes):
    # Match the regional non-ground class screen. Keep unscreened heights for auditing.
    ok = np.isin(classes, [1, 3, 4, 5])
    return dict(
        excluded_n=int((~ok).sum()),
        noise_n=int(np.isin(classes % 256, [7, 18]).sum()),
        screened_max_m=float(heights[ok].max()) if ok.any() else None,
    )


def load_features(refined):
    data = json.loads((INVENTORY / "inventory.generated.json").read_bytes())
    extra = json.loads(
        gzip.decompress((APP / "regional/data/crowns.grid").read_bytes())
    )
    for key in ("run_id", "source_sha256"):
        if data[key] != extra[key]:
            raise ValueError("Mismatched inventories")
    features = data["crowns"]["features"] + extra["features"]
    if refined:
        variants = json.loads(gzip.decompress(refined.read_bytes()))
        if variants["grids"]["parent_revision"] != extra["revision"] or any(
            data[key] != variants[key] for key in ("run_id", "source_sha256")
        ):
            raise ValueError("Mismatched crown refinement")
        features += variants["features"]
    return data, extra, features


def run(products, output, source, asset=None, html=None, clouds=None, refined=None):
    # Visual observations are specific to the exact source, method revision and candidate.
    notes = json.loads(
        (APP.parents[2] / "docs/research/lidar-tree-notes.json").read_bytes()
    )
    data, extra, features = load_features(refined)
    if (
        data["source_sha256"]
        != json.loads((products / "summary.json").read_bytes())["source_sha256"]
    ):
        raise ValueError("Mismatched inventories")
    cores = {
        f["properties"]["id"]: get_points(f["properties"]["id"], data)
        for f in data["support"]["features"]
    }
    classes, header, original = read_source(
        source, data, cores, keep_points=clouds is not None
    )
    selections = []
    rows = []
    blocks = {}
    records = {}
    for f in data["support"]["features"]:
        core = f["properties"]["id"]
        p = cores[core]
        if len(p) != f["properties"]["returns"] or len(set(p[:, 4])) != len(p):
            raise ValueError("Unexpected source row inventory")
        origin = np.rint(UTM.transform(*f["geometry"]["coordinates"][0][0])).astype(int)
        xy = np.column_stack(UTM.transform(*p[:, :2].T)).round(2)
        pts = np.c_[xy, p[:, 3]]
        if np.any(xy < origin) or np.any(xy >= origin + 50):
            raise ValueError("Point outside declared core")
        block = dict(
            origin=origin.tolist(),
            classes=packed(classes[core]),
            points=packed(
                np.c_[
                    np.rint((xy - origin) * 100),
                    np.rint(p[:, 3] * 100),
                    np.rint(p[:, 2] * 100),
                    p[:, 4],
                ]
            ),
        )
        memberships = []
        offset = 0
        methods = group_methods(features, core, p)
        checks = inventory_checks(np.column_stack([xy - origin, p[:, 3]]), methods)
        sizes = {
            method: {
                el["properties"]["label"]: int((p[idx, 3] >= 2).sum())
                for el, idx in items
            }
            for method, items in methods.items()
            if method in COLUMNS
        }
        for method, items in methods.items():
            props = [el["properties"] for el, _ in items]
            lon, lat = np.array([(v["lon"], v["lat"]) for v in props]).T
            centers = np.column_stack(UTM.transform(lon, lat))
            roofs = roof_hits(lon, lat, products)
            d, j = cKDTree(centers).query(centers, k=2)
            for i, ((el, idx), v) in enumerate(zip(items, props, strict=True)):
                xyz = pts[idx].copy()
                xyz[:, :2] -= centers[i]
                near = int(j[i, 1]) if len(items) > 1 else None
                edge = v["boundary"] or (
                    len(idx) > 0
                    and np.any((xy[idx] < origin + 0.3) | (xy[idx] >= origin + 49.7))
                )
                metrics = assess(
                    xyz,
                    v["height_m"],
                    edge,
                    d[i, 1] if near is not None else None,
                    roofs[i],
                )
                above = idx[p[idx, 3] >= 2]
                metrics.update(screened(p[above, 3], classes[core][above]))
                matches = {}
                for peer, col in [("sat", 5), ("forainet", 6)]:
                    label, iou, groups = (
                        correspondence(above, p[:, col], sizes.get(peer, {}))
                        if peer != method
                        else (None, None, None)
                    )
                    matches.update(
                        {
                            peer + "_id": label,
                            peer + "_iou": iou,
                            peer + "_groups": groups,
                        }
                    )
                band = (xyz[:, 2] >= 0.8) & (xyz[:, 2] <= 1.8)
                stem = (
                    int(np.sum(band & (p[idx, 8] == 2)))
                    if method == "forainet"
                    else None
                )
                review = notes.get(v["id"], dict(action=None, note=None))
                item = dict(
                    id=v["id"],
                    core=core,
                    method=method,
                    label=v["label"],
                    assignment="point" if method in COLUMNS else "column",
                    parent_label=v.get("parent_label"),
                    sheet_id=v.get("sheet_id"),
                    parent_sheet_id=v.get("parent_sheet_id"),
                    easting=round(centers[i, 0], 2),
                    northing=round(centers[i, 1], 2),
                    lon=v["lon"],
                    lat=v["lat"],
                    inventory_height_m=round(v["height_m"], 2),
                    footprint_m2=v["crown_area_m2"],
                    edge=int(edge),
                    nearest_id=props[near]["label"] if near is not None else None,
                    breast_band_n=int(band.sum()) if method in COLUMNS else None,
                    predicted_stem_band_n=stem,
                    **metrics,
                    **matches,
                    **review,
                    **grouping_fields(checks[v["id"]]),
                )
                if v["id"] in records:
                    raise ValueError("Duplicate tree identity")
                records[v["id"]] = {
                    **metrics,
                    **matches,
                    **review,
                    "grouping": checks[v["id"]],
                }
                rows.append(item)
                memberships.append(idx)
                if clouds:
                    selections.append(idx)
                offset += len(idx)
        block["members"] = packed(np.concatenate(memberships))
        blocks[core] = block
        print(core, len(p), offset, flush=True)
    output.mkdir(parents=True, exist_ok=True)
    with (output / "tree-assessments.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    if clouds:
        export_clouds(
            clouds,
            header,
            original,
            cores,
            rows,
            selections,
            output / "tree-assessments.csv",
            data["source_sha256"],
        )
    if asset:
        metadata = dict(
            run_id=data["run_id"],
            source_sha256=data["source_sha256"],
            revision=extra["revision"],
            flags=FLAGS,
            records=records,
        )
        asset.write_bytes(
            gzip.compress(
                json.dumps(metadata, allow_nan=False, separators=(",", ":")).encode(),
                mtime=0,
            )
        )
    payload = dict(blocks=blocks, rows=rows, names=NAMES, flags=FLAGS)
    if html:
        text = json.dumps(payload, allow_nan=False, separators=(",", ":")).replace(
            "<", r"\u003c"
        )
        template = Path(__file__).with_name("tree_assessment.html").read_text()
        html.write_text(template.replace("__ASSESSMENT__", text))
    print("Total", len(rows))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--products", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--source", type=Path, required=True)
    p.add_argument("--asset", type=Path)
    p.add_argument(
        "--refined",
        type=Path,
        default=APP / "regional/data/refined.grid",
        help="Crown split proposals for this inventory (defaults to the viewer asset)",
    )
    p.add_argument("--html", type=Path)
    p.add_argument(
        "--clouds",
        type=Path,
        help="Export original candidate returns as a ZIP of LAZ files",
    )
    run(**vars(p.parse_args()))
