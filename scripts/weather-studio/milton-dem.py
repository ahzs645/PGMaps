"""Rebuild the optional ETOPO terrain for the Hurricane Milton radar replay.

python3 scripts/weather-studio/milton-dem.py [cache-directory]
Requires GDAL and NumPy. Fetches four byte ranges (~1.58 MB) from
one NOAA GeoTIFF. https://doi.org/10.25921/fd45-gt74
"""

from etopo import build

# TIFF header and three block rows containing the west Florida coast.
RANGES = [
    (0, 16383, "8878ad8cf72e599fdd5f40d152af4760bdb8ed0ee72551bb41570ac557c5052f"),
    (2651167, 3219973, "9600ba9467a45c5b97f7c61532d72781869bb1863ef6f4cc299ef4774e3b7c75"),
    (4194859, 4714351, "f1259c70bd36ee95a3f2ee72295d70d4bb7de9e6ffe31c24ba2883a11a44d85e"),
    (5508124, 5981268, "d4daa491b544c79156ab3e8286d973a0ad00a254fe1c478b902e673edf6d1413"),
]


if __name__ == "__main__":
    build("milton", "N30W090", 19408859, RANGES)
