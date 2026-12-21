"""Match stems and tips without loading a field roster or any research inputs."""

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist


def linked(obs, t, angle=0):
    # Same rotation control as air.match, retaining both indices for volume bins.
    a = np.deg2rad(angle)
    u, v = np.cos(a), np.sin(a)
    d = cdist(obs[:, :2], t[:, :2] @ np.array([[u, v], [-v, u]]))
    valid = (d <= 2) & (
        abs(obs[:, None, 2] - t[None, :, 2]) <= np.maximum(3, 0.25 * obs[:, None, 2])
    )
    i, j = linear_sum_assignment(np.where(valid, d, (min(d.shape) + 1) * 3))
    good = valid[i, j]
    return i[good], j[good]
