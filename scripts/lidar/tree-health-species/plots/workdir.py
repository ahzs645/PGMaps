"""Moves to the work folder named by TREE_WORK (outside the Git checkout) and makes the tree benchmark's code importable."""

import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if "TREE_WORK" not in os.environ:
    raise SystemExit("Set TREE_WORK to a work folder outside the Git checkout.")
WORK = Path(os.environ["TREE_WORK"]).resolve()
if WORK.is_relative_to(HERE.parents[3]):
    raise SystemExit("TREE_WORK is inside the Git checkout. Use a folder outside it.")
sys.path.insert(0, str(HERE.parents[1] / "tree-benchmark"))
for sub in ("sentinel", "photos"):
    (WORK / sub).mkdir(parents=True, exist_ok=True)
os.chdir(WORK)
