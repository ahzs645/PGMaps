"""The chosen visit's tree records, dead trees included, for each prepared plot.

    python plot_visits.py faib_tree_detail.csv

The file is in FAIB's permanent sample plot compilation (Open Government Licence - British Columbia):
https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/psp/
"""

import workdir  # noqa: F401  moves to TREE_WORK

import os
import sys

SOURCE = os.path.abspath(sys.argv[1])
import csv
import glob
import json
import pickle

if __name__ == "__main__":
    plots = {f[-12:-5]: json.load(open(f)) for f in glob.glob("field/*.json")}
    with open(SOURCE, encoding="latin1") as f:
        rows = [
            q
            for q in csv.DictReader(f)
            if q["SITE_IDENTIFIER"] in plots and q["VISIT_NUMBER"] == plots[q["SITE_IDENTIFIER"]]["visit"]
        ]
    pickle.dump(rows, open("visit.pkl", "wb"))
    print(len(rows), "stems,", sum(q["LV_D"] == "D" and q["S_F"] == "S" for q in rows), "standing dead")
