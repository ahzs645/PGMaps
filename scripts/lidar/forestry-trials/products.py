"""Compare like-for-like gross pieces from the same set of measured trees."""

import csv
import io
import os
import subprocess
import tempfile

from common import read, save

rows = []
for top in [10, 15]:
    for min_dbh in [17.5, 22.5]:
        for label in ["short", "medium", "long", "mixed", "weighted"]:
            order = read("weighted-order" if label == "weighted" else "mixed-order")
            with tempfile.NamedTemporaryFile(mode="w", suffix=".csv") as fp:
                f = csv.DictWriter(fp, fieldnames=list(order[0]))
                f.writeheader()
                for t in order:
                    if label in ["mixed", "weighted", t["name"]]:
                        f.writerow(dict(t, top_cm=top))
                fp.flush()
                a = subprocess.run(
                    [
                        os.environ["EXE"],
                        "KBEC",
                        "inputs/intact.csv",
                        "3",
                        str(top),
                        str(min_dbh),
                        fp.name,
                    ],
                    capture_output=True,
                    check=True,
                    text=True,
                )
            rr = list(csv.DictReader(io.StringIO(a.stdout)))
            assert len(rr) == 243 and all(
                0 <= float(t["log_m3"]) <= float(t["eligible_m3"]) + 1e-8 for t in rr
            )
            rows.append(
                dict(
                    top=top,
                    dbh=min_dbh,
                    model=label,
                    eligible=sum(t["eligible"] == "true" for t in rr),
                    logs=sum(int(t["logs"]) for t in rr),
                    **{
                        k: sum(float(t[k]) for t in rr)
                        for k in ["eligible_m3", "log_m3", "objective"]
                    },
                )
            )
        assert rows[-2]["log_m3"] >= max(t["log_m3"] for t in rows[-5:]) - 1e-7
save("products", rows)
