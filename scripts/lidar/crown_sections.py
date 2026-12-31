"""Build the offline section atlas from the regional comparison and core register."""

import argparse
import base64
import csv
import gzip
import json
from pathlib import Path

import numpy as np

from assess_inventory import NAMES
from check_refinement import DOCS, METHODS
from review_isolation import INTERIORS, interior_labels, isolation

BASE = METHODS[0]


def section_line(x, y, angle, width=2):
    return dict(
        x=round(float(x), 2),
        y=round(float(y), 2),
        angle=round(float(angle), 1),
        width=width,
    )


def initial_line(core, label, points, top):
    # Three diagnostic cuts on the development core. Two more show known high outliers.
    if core == "7-25":
        if label == 52:
            a, b = np.array(INTERIORS[4])[:2], np.array(INTERIORS[5])[:2]
            return section_line(*((a + b) / 2), np.degrees(np.arctan2(*(b - a)[::-1])))
        if label == 39:
            return section_line(*INTERIORS[12][:2], 22)
        if label == 23:
            return section_line(25, 48.5, 0, 3)
        if label in (46, 47):
            peak = points[points[:, 2].argmax(), :2]
            angle = np.degrees(np.arctan2(*(peak - top)[::-1]))
            return section_line(*((top + peak) / 2), (angle + 90) % 180 - 90)
    # Through the recorded peak, parallel to the upper cloud's major axis.
    upper = points[points[:, 2] >= np.percentile(points[:, 2], 99) / 2, :2]
    angle = 0
    if len(upper) > 1:
        dx, dy = np.linalg.eigh(np.cov(upper.T))[1][:, -1]
        angle = (np.degrees(np.arctan2(dy, dx)) + 90) % 180 - 90
    return section_line(*top, angle)


def crowns_for_core(key, origin, rows, xyz, ids):
    rows = [r for r in rows if r["core"] == key]
    # Saved viewer labels originate in a smaller watershed window. Link via
    # the retained local apex, never by equating its ID with a sheet ID.
    link = {
        int(r["parent_label"]): int(r["parent_sheet_id"])
        for r in rows
        if r["method"] == "pg-conservative" and r["label"] == r["parent_label"]
    }
    out = {}
    for row in rows:
        if row["method"] != BASE:
            continue
        label = int(row["label"])
        sheet_id = link[label]
        points = xyz[ids == sheet_id]
        if not len(points) or key == "7-25" and len(points) != int(row["returns"]):
            raise ValueError(f"Unexpected membership for {key} #{label}")
        top = np.array([row["easting"], row["northing"]], float) - origin
        out[label] = dict(
            sheet=sheet_id,
            count=len(points),
            viewer_count=int(row["returns"]),
            top=top.round(2).tolist(),
            note=row["note"],
            action=row["action"],
            line=initial_line(key, label, points, top),
        )
    if set(link.values()) != set(np.unique(ids[ids >= 0])) or len(link) != len(out):
        raise ValueError(f"Missing regional ID in {key}")
    return out


def block_data(key, source, block, marks, rows):
    xyz = source["xyz"]
    labels = source["ref"]
    if not np.isfinite(xyz).all() or not np.array_equal(
        interior_labels(*xyz.T, marks), labels
    ):
        raise ValueError(f"Unexpected geometry or interior labels in {key}")
    methods = list(block["scores"])
    arrays = [source[name] for name in methods]
    for name, ids in zip(methods, arrays, strict=True):
        actual = isolation(labels, ids)
        if any(
            not np.isclose(v, block["scores"][name]["score"][k])
            for k, v in actual.items()
        ):
            raise ValueError(f"Mismatched isolation score in {key} for {name}")
    ids = source[BASE]
    if block["epsg"] == 3157:
        crowns = crowns_for_core(key, block["origin"], rows, xyz, ids)
    else:
        # No saved core label on these sheets. Keep the actual grid label.
        crowns = {}
        for ident in np.unique(ids[ids >= 0]):
            points = xyz[ids == ident]
            top = points[points[:, 2].argmax(), :2]
            crowns[int(ident)] = dict(
                sheet=int(ident),
                count=len(points),
                note="The initial transect goes through the highest return in this regional crown.",
                line=initial_line(key, ident, points, top),
            )
    # Preserve NPZ row numbers for traceability. XYZ columns are centimetres.
    keep = xyz[:, 2] >= 2
    columns = [*np.rint(xyz.T * 100), np.arange(len(xyz)), labels, *arrays]
    packed = np.asarray(columns, dtype="<i4")[:, keep].copy(order="C")
    binary = base64.b64encode(
        gzip.compress(packed.tobytes(), compresslevel=5, mtime=0)
    ).decode()
    return dict(
        epsg=block["epsg"],
        origin=block["origin"],
        sheet=block["sheet"],
        n=int(keep.sum()),
        methods=methods,
        crowns=crowns,
        marks=[m for i, m in enumerate(marks) if (labels == i).any()],
        data=binary,
        scores={
            name: dict(
                top=q["count"],
                resolved=q["score"]["resolved"],
                marked=q["score"]["anchors"],
            )
            for name, q in block["scores"].items()
        },
    )


def run(plots, register, output, results):
    report = json.loads(results.read_bytes())
    marks = {"7-25": INTERIORS}
    for name in ("crown", "holdout"):
        marks.update(json.loads((DOCS / f"lidar-{name}-interiors.json").read_bytes()))
    with register.open() as fp:
        rows = list(csv.DictReader(fp))
    blocks = {}
    for key, block in report["blocks"].items():
        with np.load(plots / (key + ".npz")) as source:
            blocks[key] = block_data(key, source, block, marks[key], rows)
    if len(blocks) != 14 or len(blocks["7-25"]["crowns"]) != 37:
        raise ValueError("Unexpected coverage for this study")
    payload = json.dumps(
        dict(blocks=blocks, names=NAMES), allow_nan=False, separators=(",", ":")
    ).replace("<", r"\u003c")
    template = Path(__file__).with_name("crown_sections.html").read_text()
    output.write_text(template.replace("__CROWN_DATA__", payload))
    print(
        len(blocks),
        "blocks,",
        sum(b["n"] for b in blocks.values()),
        "returns,",
        sum(len(b["crowns"]) for b in blocks.values()),
        "linked candidates",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ["plots", "register", "output"]:
        parser.add_argument("--" + key, type=Path, required=True)
    parser.add_argument(
        "--results", type=Path, default=DOCS / "lidar-refinement-results.json"
    )
    run(**vars(parser.parse_args()))
