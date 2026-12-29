"""Small preflight tests for PAVICS. No pilot outputs modified."""

import numpy as np
import pandas as pd

from hydro4 import burn, topography
from score4 import folds, local, local_cut


def run():
    # A raised road across flat approaches. Do not change the input, or bridge missing support.
    z = np.zeros((121, 121), dtype="f")
    z[:, 58:63] = 1.25
    before = z.copy()
    corrected, count = burn(z, [(60, 60), (61, 60)])
    assert count == 1 and corrected[60, 60] == 0 and np.array_equal(z, before)
    z[60, 60] = np.nan
    assert burn(z, [(60, 60)])[1] == 0
    surface = np.zeros_like(z)
    vals = topography(surface, [{"row": 60, "col": 60, "cells": 10000}])[0]
    assert vals["open50"] == 90 == vals["negative8"] and np.isclose(
        vals["twi"], np.log(2000000)
    )
    surface[60, 61] = 1
    assert topography(surface, [{"row": 60, "col": 60, "cells": 1}])[0]["open8"] < 90
    surface[60, 61] = np.nan
    assert topography(surface, [{"row": 60, "col": 60, "cells": 1}])[0]["open8"] is None
    train = pd.DataFrame(
        {
            "site": [1, 2, 3, 4, 5],
            "branch": ["a", "a", "b", "c", "d"],
            "target": [0, 0, 1, 1, 0],
            "x": [0, 6000, 5000, 5500, 11000],
            "y": [0] * 5,
            "cells": [5, 6, 7, 5000, 10000],
            "support": [True] * 5,
            "slope": [0] * 5,
        }
    )
    _, fold, part = next(folds(train, train.iloc[:1]))
    assert (
        list(fold.index) == [3, 4]
        and local_cut(fold) == 1
        and local(fold, part).iloc[0] == 1
    )
    print(
        "Passed road fill, missing terrain, openness, wetness, geographic isolation and cutoff tests"
    )


if __name__ == "__main__":
    run()
