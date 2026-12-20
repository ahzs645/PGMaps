"""Checked rank 1 VRI archives. Year end bounds the observations.

Use the first full day after both catalogue listing and file modification.
"""

SOURCES = [
    (
        2018,
        "2020-02-05",
        "e1e8568860ca570e50912027fd8f94c464c75ee58f6101529879f8e556ef4ba9",
    ),
    (
        2019,
        "2021-02-09",
        "07227a4f73ad7e012edd84436ea8d4c681e1275d06cd507f22ca371a9fb25d63",
    ),
    (
        2020,
        "2022-06-10",
        "c2fb0e0e539e6f5033488e97c5233aa90e59a7b015f9a407548729d34979b43e",
    ),
    (
        2021,
        "2023-06-07",
        "e03e86344ba83da4c750c7631d001486345457fee96e64f09fe97855a33264d5",
    ),
    (
        2022,
        "2024-02-28",
        "a014bf7f22b1e47266fa20e09bf9ad4ba97178f03911fd67a318265c834cd9cc",
    ),
    (
        2023,
        "2025-05-29",
        "09e5ddd6986dd558011b2c5f2d48dff88e655e22d1e66f798774175cd4e289f7",
    ),
    (
        2024,
        "2026-05-27",
        "3d729bc1d1bf9dbfa5407142a58069f6bddee2e040bb6a52f9626dd0346b66fd",
    ),
]

# First full day after the public capture. Keep the archived parcel maps
# separate from the ministry's generalized forest cover ownership layer.
PARCELS = [
    dict(
        observed="2018-11-12",
        available="2018-11-14",
        shift=21,
        capture="20181113181955",
    ),
    dict(
        observed="2022-04-12",
        available="2022-04-14",
        shift=22,
        capture="20220413222830",
    ),
    dict(
        observed="2023-08-21",
        available="2023-08-23",
        shift=23,
        capture="20230822211343",
    ),
]

# National Burned Area Composite (Natural Resources Canada). The 2018 file
# also has an identical earlier capture. Use the copy actually read here.
FIRES = [
    dict(
        year=year,
        observed=observed,
        available=available,
        capture=capture,
        filename=name,
    )
    for year, observed, available, capture, name in [
        (
            2018,
            "2019-05-31",
            "2020-02-23",
            "20200222004703",
            "nbac_2018_r9_20190919.zip",
        ),
        (
            2019,
            "2019-12-31",
            "2022-09-14",
            "20220913202339",
            "nbac_2019_r9_20210810.zip",
        ),
        (
            2020,
            "2020-12-31",
            "2022-09-14",
            "20220913202333",
            "nbac_2020_r9_20210810.zip",
        ),
        (
            2021,
            "2021-12-31",
            "2022-09-14",
            "20220913202312",
            "nbac_2021_r9_20220624.zip",
        ),
        (
            2022,
            "2022-12-31",
            "2024-02-10",
            "20240209154939",
            "nbac_2022_r12_20230630.zip",
        ),
        (2023, "2024-04-26", "2024-10-30", "20241029085306", "nbac_2023_20240530.zip"),
    ]
]
