"""LidarBC's UTM to FAIB's BC Albers as closed-form maths, on the GPU (CuPy) or the CPU (NumPy).

LidarBC's tiles are NAD83(CSRS) / UTM 10N or 11N; FAIB's products are NAD83(CSRS) / BC Albers
(EPSG:3153). One datum and one ellipsoid (GRS80), so PROJ's own pipeline is only the inverse UTM and
the Albers equal-area conic, no shift grid (`+proj=pipeline +step +inv +proj=utm ... +step +proj=aea`).

- Inverse transverse Mercator: Krüger's series in n to the sixth power (Karney 2011, eqs. 11 and 36,
  coefficients from GeographicLib's `TransverseMercator`), which is what PROJ's `utm` (its extended
  `etmerc`) evaluates too.
- Albers equal-area conic on the ellipsoid: Snyder (1987), _Map projections: a working manual_,
  pp. 101-102, forward equations 3-12, 14-12 to 14-15.

Every step runs in float64. `to_bc_albers(xp, x, y, zone)` takes arrays of either module.
"""

import math

A_GRS80 = 6378137.0
F_GRS80 = 1 / 298.257222101
K0_UTM = 0.9996
FE_UTM = 500000.0

# BC Albers (EPSG:3005 / 3153)
LAT0, LON0, LAT1, LAT2 = 45.0, -126.0, 50.0, 58.5
FE_AEA, FN_AEA = 1000000.0, 0.0


def _krueger(n: float):
    n2, n3, n4, n5, n6 = n**2, n**3, n**4, n**5, n**6
    big_a = A_GRS80 / (1 + n) * (1 + n2 / 4 + n4 / 64 + n6 / 256)
    beta = [
        n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
        n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
        17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
        4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600,
        4583 * n5 / 161280 - 108847 * n6 / 3991680,
        20648693 * n6 / 638668800,
    ]
    # conformal latitude chi to geodetic latitude phi
    delta = [
        2 * n - 2 * n2 / 3 - 2 * n3 + 116 * n4 / 45 + 26 * n5 / 45 - 2854 * n6 / 675,
        7 * n2 / 3 - 8 * n3 / 5 - 227 * n4 / 45 + 2704 * n5 / 315 + 2323 * n6 / 945,
        56 * n3 / 15 - 136 * n4 / 35 - 1262 * n5 / 105 + 73814 * n6 / 2835,
        4279 * n4 / 630 - 332 * n5 / 35 - 399572 * n6 / 14175,
        4174 * n5 / 315 - 144838 * n6 / 6237,
        601676 * n6 / 22275,
    ]
    return big_a, beta, delta


N_TM = F_GRS80 / (2 - F_GRS80)
BIG_A, BETA, DELTA = _krueger(N_TM)
E2 = F_GRS80 * (2 - F_GRS80)
E = math.sqrt(E2)


def _qs(phi_deg: float) -> float:  # Snyder 3-12
    s = math.sin(math.radians(phi_deg))
    return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * math.log((1 - E * s) / (1 + E * s)))


def _m(phi_deg: float) -> float:
    s = math.sin(math.radians(phi_deg))
    return math.cos(math.radians(phi_deg)) / math.sqrt(1 - E2 * s * s)


M1, M2 = _m(LAT1), _m(LAT2)
Q0, Q1, Q2 = _qs(LAT0), _qs(LAT1), _qs(LAT2)
N_AEA = (M1 * M1 - M2 * M2) / (Q2 - Q1)
C_AEA = M1 * M1 + N_AEA * Q1
RHO0 = A_GRS80 * math.sqrt(C_AEA - N_AEA * Q0) / N_AEA


def to_bc_albers(xp, x, y, zone: int):
    """UTM easting and northing (NAD83(CSRS), northern hemisphere) to BC Albers metres, float64."""
    x = xp.asarray(x, dtype=xp.float64)
    y = xp.asarray(y, dtype=xp.float64)
    xi = y / (K0_UTM * BIG_A)
    eta = (x - FE_UTM) / (K0_UTM * BIG_A)
    xi_p, eta_p = xi.copy(), eta.copy()
    for j, b in enumerate(BETA, start=1):
        xi_p -= b * xp.sin(2 * j * xi) * xp.cosh(2 * j * eta)
        eta_p -= b * xp.cos(2 * j * xi) * xp.sinh(2 * j * eta)
    chi = xp.arcsin(xp.sin(xi_p) / xp.cosh(eta_p))
    lam = math.radians(-183 + 6 * zone) + xp.arctan2(xp.sinh(eta_p), xp.cos(xi_p))
    phi = chi.copy()
    for j, d in enumerate(DELTA, start=1):
        phi += d * xp.sin(2 * j * chi)
    s = xp.sin(phi)
    q = (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * xp.log((1 - E * s) / (1 + E * s)))
    rho = A_GRS80 * xp.sqrt(C_AEA - N_AEA * q) / N_AEA
    theta = N_AEA * (lam - math.radians(LON0))
    return FE_AEA + rho * xp.sin(theta), FN_AEA + RHO0 - rho * xp.cos(theta)


if __name__ == "__main__":
    # against PROJ on a grid across each UTM zone's part of BC
    import numpy as np
    from pyproj import Transformer

    worst = 0.0
    for zone, epsg in ((8, 3155), (9, 3156), (10, 3157), (11, 2955)):
        tr = Transformer.from_crs(epsg, 3153, always_xy=True)
        ex, ny = np.meshgrid(np.linspace(300000, 700000, 201), np.linspace(5350000, 6650000, 201))
        px, py = tr.transform(ex.ravel(), ny.ravel())
        ax, ay = to_bc_albers(np, ex.ravel(), ny.ravel(), zone)
        d = float(np.max(np.hypot(px - ax, py - ay)))
        worst = max(worst, d)
        print(f"zone {zone}: largest difference from PROJ {d * 1000:.6f} mm")
    print(f"worst {worst * 1000:.6f} mm")
