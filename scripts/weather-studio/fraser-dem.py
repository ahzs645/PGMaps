"""Reproduce the optional terrain below the Fraser Valley radar volume.

python3 scripts/weather-studio/fraser-dem.py [cache-directory]
Requires GDAL and NumPy. Read the TIFF header and the two block rows
covering the crop (~1.62 MB total from the NOAA source).

NOAA National Centers for Environmental Information, 2022.
ETOPO 2022 15 Arc-Second Global Relief Model. https://doi.org/10.25921/fd45-gt74
PGMaps resamples the elevation field. The model includes bathymetry.
"""

from etopo import build

# TIFF header, then 256 x 256 blocks x=10..13 on rows y=9 and y=10.
RANGES = [
    (0, 65535, "832594ef508916b180e4f0dd8f6fb584dff91212e14045e75db2378fb74c7575"),
    (22408199, 23173120, "81332d2de8cfefcc141deab04a01b9220406bfef3112a4ab59e2cffd66a8ee90"),
    (24424422, 25199745, "b02232e34accb0a17702641d00f1f08fb8e728693822870f27f3444639410a32"),
]


if __name__ == "__main__":
    build("fraser", "N60W135", 31358547, RANGES)
