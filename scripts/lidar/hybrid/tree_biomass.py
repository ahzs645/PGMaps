"""Fit small PGMaps curves to synthetic Canada NFI calculator examples.

Write an input CSV with --input. Submit only these synthetic rows at
https://nfi.nfis.org/en/biomass_calc and save the response with Download results.
Run with --results to fit, score the held-out dimensions and emit the coefficients.
No plot observations or coordinates are required.
"""

import argparse
import csv
import json
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

CODES = {
    "PL": "PINU,CON,LAT",
    "SW": "PICE,GLA,",
    "AT": "POPU,TRE,",
    "SB": "PICE,MAR,",
    "EP": "BETU,PAP,",
    "BL": "ABIE,LAS,",
    "FD": "PSEU,MEN,GLA",
    "CW": "THUJ,PLI,",
    "LW": "LARI,OCC,",
    "HW": "TSUG,HET,",
    "AC": "POPU,BAL,",
    "BA": "ABIE,AMA,",
    "SE": "PICE,ENG,",
    "PJ": "PINU,BAN,",
    "SS": "PICE,SIT,",
    "DR": "ALNU,RUB,",
    "MB": "ACER,MAC,",
    "YC": "CHAM,NOO,",
}
FIT = [
    (5, 10),
    (8, 14),
    (10, 10),
    (10, 18),
    (12, 15),
    (15, 13),
    (15, 21),
    (17, 24),
    (20, 12),
    (20, 20),
    (20, 28),
    (25, 15),
    (25, 27),
    (30, 20),
    (30, 32),
    (35, 17),
    (35, 28),
    (40, 25),
    (40, 35),
    (45, 22),
    (50, 30),
    (50, 40),
    (60, 28),
    (65, 40),
    (75, 30),
    (85, 45),
    (100, 38),
    (115, 50),
]
TEST = [
    (25, 20),
    (8, 12),
    (13, 18),
    (18, 17),
    (21, 23),
    (27, 29),
    (34, 21),
    (41, 30),
    (55, 35),
    (70, 45),
    (90, 41),
    (110, 43),
]
HEADER = [
    "Tree_num",
    "Province",
    "Ecozone",
    "Genus",
    "Species",
    "Variety",
    "DBH",
    "Height",
]
OUTPUT = ["stem_wood", "stem_bark", "branches", "foliage"]


def cases():
    for sp, code in CODES.items():
        zone = "9" if sp == "PJ" else "14"
        for i, (d, h) in enumerate(FIT + TEST):
            yield [f"{sp}_{i}", "BC", zone, *code.split(","), str(d), str(h)]


def component(x, y):
    init = np.linalg.lstsq(x, np.log(np.maximum(0.5, y)), rcond=None)[0]
    fit = least_squares(lambda t: np.exp(x @ t) - y, init).x
    curve = np.r_[fit, 0]
    if np.max(np.abs(np.exp(x @ fit) - y)) > 1:
        curve = least_squares(
            lambda t: np.maximum(0, t[3] + np.exp(x @ t[:3])) - y, curve
        ).x
    return curve.round(8)


def train(path, dest):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        data = csv.reader(stream)
        if next(data) != HEADER + OUTPUT:
            raise ValueError("Expected NFI individual tree component columns")
        records = {}
        for row in data:
            if not row:
                continue
            if len(row) != 12 or row[0] in records:
                raise ValueError("Check the calculator input codes or duplicate keys")
            records[row[0]] = row
    x = np.c_[np.ones(len(FIT) + len(TEST)), np.log(FIT + TEST)]
    n = len(FIT)
    groups = {k: [] for k in CODES}
    for row in cases():
        r = records[row[0]]
        if r[:6] != row[:6] or list(map(float, r[6:8])) != list(map(float, row[6:])):
            raise ValueError("Calculator record differs from synthetic reference")
        groups[row[0].split("_")[0]].append(list(map(float, r[8:])))
    errors, curves = [], {}
    for code, rows in groups.items():
        y = np.array(rows)
        if not np.isfinite(y).all() or y.min() < 0:
            raise ValueError("Invalid component masses")
        params = np.array([component(x[:n], part) for part in y[:n].T])
        curves[code] = params.tolist()
        predictions = np.maximum(0, np.exp(x[n:] @ params[:, :3].T) + params[:, 3])
        errors.extend(abs(predictions.sum(1) - y[n:].sum(1)))
    print(
        "Held out", len(errors), "trees. MAE kg", np.mean(errors), "Max kg", max(errors)
    )
    dest.write_text(json.dumps(curves, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    which = parser.add_mutually_exclusive_group(required=True)
    which.add_argument("--input", type=Path)
    which.add_argument("--results", type=Path)
    parser.add_argument("--output", type=Path, default=Path("treeMass.json"))
    args = parser.parse_args()
    if args.input:
        with args.input.open("w", newline="") as stream:
            csv.writer(stream).writerows([HEADER, *cases()])
    else:
        train(args.results, args.output)
