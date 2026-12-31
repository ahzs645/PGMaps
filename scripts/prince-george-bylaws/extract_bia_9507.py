#!/usr/bin/env python3
"""Georeference the traced dashed boundary on Bylaw 9507 Appendix A."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer
import shapely
from shapely.geometry import Polygon, mapping

PDF_SHA256 = "fccfadaf51fb12f7b5cece1d9af2208e816527d908438bf20f6c9acb0dc9e2a4"
# Render page 6 at 115 dpi using pdftoppm, then rotate 25 degrees CCW with PIL,
# expanding to 1422 × 1561. The source coordinates come from City road centreline
# intersections projected to NAD83 / UTM 10N. The final six are held out of the fit.
CONTROLS = [
    ("Victoria / 3rd", 539, 601, 516477.380978, 5974414.341615),
    ("George / 3rd", 906, 601, 516896.053613, 5974215.897476),
    ("Prince Rupert / 4th", 331, 678, 516200.451095, 5974440.505620),
    ("Vancouver / 6th", 431, 827, 516236.509717, 5974212.856112),
    ("Dominion / 6th", 807, 827, 516660.815352, 5974010.977224),
    ("Victoria / 9th", 538, 1054, 516232.122712, 5973898.185227),
    ("Queensway / 5th", 1002, 751, 516927.455235, 5973990.043968),
    ("Brunswick / 2nd", 627, 525, 516622.030359, 5974454.040863),
    ("Winnipeg / 3rd", 230, 602, 516123.509220, 5974581.976751),
    ("Brunswick / 6th", 628, 827, 516457.563348, 5974107.354980),
    ("Quebec / 4th", 718, 676, 516639.693855, 5974231.153481),
    ("Dominion / 3rd", 807, 601, 516783.635611, 5974269.488480),
    ("Victoria / 8th", 539, 979, 516273.416215, 5973984.140604),
    ("Queensway / 3rd", 1001, 600, 517009.352616, 5974162.020847),
]
TRACE = [
    (230, 602), (429, 601), (431, 558), (447, 542), (460, 525), (428, 504), (493, 442),
    (524, 468), (538, 451), (538, 403), (956, 401), (957, 523), (1001, 524), (1000, 875),
    (957, 914), (899, 858), (850, 903), (804, 905), (798, 1071), (713, 1148), (702, 1137),
    (624, 1138), (624, 1094), (611, 1093), (611, 1054), (539, 1054), (540, 905), (434, 906),
    (434, 678), (332, 679), (333, 641), (230, 641),
]
FIT_COUNT = 8
REVIEW_MARGIN_METRES = 6


def extract(pdf):
    if sha256(pdf.read_bytes()).hexdigest() != PDF_SHA256:
        raise ValueError("Bylaw 9507 PDF edition changed. Recheck the trace and controls.")
    pixels = np.array([[x, y, 1] for _, x, y, _, _ in CONTROLS])
    ground = np.array([[e, n] for _, _, _, e, n in CONTROLS])
    affine = np.linalg.lstsq(pixels[:FIT_COUNT], ground[:FIT_COUNT], rcond=None)[0]
    heldout_errors = np.linalg.norm(pixels[FIT_COUNT:] @ affine - ground[FIT_COUNT:], axis=1)
    if heldout_errors.max() > REVIEW_MARGIN_METRES:
        raise ValueError("The Appendix A alignment exceeds the review margin.")
    trace = Polygon(np.array([[x, y, 1] for x, y in TRACE]) @ affine)
    if not trace.is_valid:
        raise ValueError("The traced Appendix A boundary is invalid.")
    project = Transformer.from_crs(26910, 4326, always_xy=True)
    geographic = shapely.transform(trace, project.transform, interleaved=False)
    return {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {
                "margin_m": REVIEW_MARGIN_METRES,
                "holdout_max_m": round(float(heldout_errors.max()), 2),
            },
            "geometry": mapping(shapely.set_precision(geographic, 0.0000001)),
        }],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(extract(args.pdf), separators=(",", ":")) + "\n")
