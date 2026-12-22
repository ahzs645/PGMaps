"""Score the dead-tree methods against blind/labels.txt (see make_blind_sheets.py).

    python score_blind_labels.py

The labels come from the same photos the models saw, so this ranks methods; it isn't field accuracy.
"""

import json
from collections import Counter

import numpy as np

from common import WORK
from make_blind_sheets import flags

if __name__ == "__main__":
    key = json.load(open(WORK / "blind/key.json"))
    labels = (WORK / "blind/labels.txt").read_text().split()
    picks = key["picks"][: len(labels)]
    assert set(labels) <= set("DLBU") and len(picks) == len(labels), "one of D L B U per crown, in order"
    by_tile = {t: flags(t, key["year"])[1] for t in {q["t"] for q in picks}}
    print("labels", dict(Counter(labels)))
    methods = list(next(iter(by_tile.values())))
    flagged = {m: np.array([by_tile[q["t"]][m][q["i"]] for q in picks]) for m in methods}
    flagged["dte and lidar_dim"] = flagged["dte"] & flagged["lidar_dim"]
    lab = np.array(labels)
    for m, f in flagged.items():
        clear = f & (lab != "U")
        print(
            f"{m:20s} flagged {f.sum()}, clear {clear.sum()}, dead {(lab[clear] == 'D').sum()}, "
            f"live conifer {(lab[clear] == 'L').sum()}, broadleaf {(lab[clear] == 'B').sum()}"
        )
    r = np.array(["random" in q["why"] for q in picks])
    print(f"random crowns: {r.sum()}, dead {(lab[r] == 'D').sum()}; only these can show how many dead trees are missed")
