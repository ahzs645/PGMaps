"""Recover pinned public ZIPs and align the three supplementary map series.

Run outside the repository with the GDAL command line tools. A ZIP already
present under its capture timestamp is checked before use, even offline.
"""

import hashlib
from pathlib import Path
import subprocess
import tempfile
import zipfile

from disturbance import SEVERITY
from sources import FIRES, PARCELS

ARCHIVE = "https://web.archive.org/web/"
PARCEL = "https://pub.data.gov.bc.ca/datasets/4cf233c2-f020-4f7a-9b87-1923252fbc24/pmbc_parcel_fabric_poly_svw.zip"
CANADA = "https://cwfis.cfs.nrcan.gc.ca/downloads/nbac/"
MINISTRY = (
    "https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/"
)
BURNS = {
    2023: "Burn_Severity_Historic_2023/provincial_burn_severity_2023.gdb.zip",
    2024: "Burn_Severity_SameYear_2024/provincial_burn_severity_2024_sameyear.gdb.zip",
}
DIGEST = {
    "20181113181955": "594939d70ec4a77a435c45a7305707eb6e48b91731d78e8d071042a1f380c197",
    "20220413222830": "ec2a9e27e18c5cf75fb4913da128856c8559968ed9501d1aadd262e786061fd0",
    "20230822211343": "8c29577557f91b47744a30cc0a06415c7bb9ffe5cdef26fd43e0af9998c4179f",
    "20200222004703": "ee8631b0fc90d284a186988882b8994d456e4d9688d517681c432b9f76c0d869",
    "20220913202339": "e1f214fe0704bfd875ba1958af90058ba0f196d7eb65ac3df74263229b8ccb4f",
    "20220913202333": "bfd2308b905ea4d710dd497a2c86bb71dfc414f43db1d5242d76f77db0dfd81d",
    "20220913202312": "32487223d6dea01c0ef202a756a4e6585ae1344c25a1340358a5506288e320f5",
    "20240209154939": "4c625ef56a8c20e887b5826a3aa37bf629b9a18af4ac5e5d1ac11d43705467cb",
    "20241029085306": "dc8bf2a90fc6df52d1fd324e5052b49bec8b04e0b7c3a2446b28c02154912407",
}
BOUNDS = "825000 875000 1400000 1375000".split()


def run(*args):
    subprocess.run(args, check=True)


def download(name, url, checksum):
    path = Path(name + ".zip")
    if not path.is_file():
        run("curl", "-fsSL", "--retry", "2", url, "-o", str(path) + ".part")
        Path(str(path) + ".part").rename(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError(
            f"Wrong edition: {path}. Do not substitute a current download."
        )
    return path


def render(path, output, layer, fields, query, shapefile=False):
    with tempfile.TemporaryDirectory() as temp:
        with zipfile.ZipFile(path) as archive:
            # Omit the invalid .sbn index in the 2021 perimeter release.
            for name in archive.namelist():
                if not shapefile or name.lower().endswith(
                    (".shp", ".shx", ".prj", ".dbf")
                ):
                    archive.extract(name, temp)
        (source,) = Path(temp).rglob("*.shp" if shapefile else "*.gdb")
        linear = Path(temp) / "linear.gpkg"
        options = (
            [
                # Canada Atlas Lambert. The 2022 .prj carries an obsolete authority ID.
                "-s_srs",
                "EPSG:3978",
                "-spat_srs",
                "EPSG:3005",
                "-t_srs",
                "EPSG:3005",
                "-nlt",
                "PROMOTE_TO_MULTI",
            ]
            if shapefile
            else ["-nlt", "CONVERT_TO_LINEAR", "-select", fields]
        )
        run(
            "ogr2ogr",
            "-f",
            "GPKG",
            *options,
            "-spat",
            *BOUNDS,
            "-lco",
            "SPATIAL_INDEX=NO",
            "-nln",
            "shapes",
            linear,
            source,
            *([layer] if layer else []),
        )
        run(
            "gdal_rasterize",
            "--config",
            "GDAL_CACHEMAX",
            "640",
            "-q",
            "-optim",
            "RASTER",
            "-ot",
            "Byte",
            "-te",
            *BOUNDS,
            "-tr",
            "25",
            "25",
            "-of",
            "GTiff",
            "-co",
            "TILED=YES",
            "-co",
            "COMPRESS=DEFLATE",
            *query,
            linear,
            output,
        )


def parcels(meta, path):
    day = meta["observed"]
    active = f"""PARCEL_STATUS='Active' AND OWNER_TYPE IN ('Private','Municipal','Local Government','Federal')
      AND (PARCEL_START_DATE IS NULL OR date(PARCEL_START_DATE)<='{day}')
      AND (WHEN_UPDATED IS NULL OR date(WHEN_UPDATED)<='{day}')"""
    render(
        path,
        f"p{day[:4]}.tif",
        "PMBC_PARCEL_FABRIC_POLY_SVW",
        "OWNER_TYPE,PARCEL_STATUS,PARCEL_START_DATE,WHEN_UPDATED",
        ["-burn", "1", "-l", "shapes", "-where", active],
    )


def perimeter(meta, path):
    year = meta["year"]
    agency = (
        "ADMIN_AREA='BC' AND (PRESCRIBED IS NULL OR PRESCRIBED='No')"
        if year == 2023
        else "AGENCY='BC'"
    )
    render(
        path,
        f"nbac{year}.tif",
        None,
        None,
        ["-burn", "1", "-l", "shapes", "-where", f"YEAR={year} AND {agency}"],
        True,
    )


def severity(meta, path):
    year = meta["year"]
    query = f"""SELECT Shape, CASE BURN_SEVERITY_RATING WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END AS level
      FROM shapes WHERE FIRE_YEAR='{year}' AND BURN_SEVERITY_RATING IN ('High','Medium','Low')
      AND POST_FIRE_IMAGE_DATE >= '{year}-01-01' AND date(POST_FIRE_IMAGE_DATE) <= '{meta["observed"]}' ORDER BY level"""
    render(
        path,
        f"severity{year-2000}.tif",
        f"provincial_burn_severity_{year}",
        "FIRE_YEAR,BURN_SEVERITY_RATING,POST_FIRE_IMAGE_DATE",
        ["-a", "level", "-sql", query],
    )


if __name__ == "__main__":
    for meta in PARCELS + FIRES:
        stamp = meta["capture"]
        source = CANADA + meta["filename"] if "filename" in meta else PARCEL
        path = download(stamp, ARCHIVE + stamp + "/" + source, DIGEST[stamp])
        if "filename" in meta:
            perimeter(meta, path)
        else:
            parcels(meta, path)
    for meta in SEVERITY:
        path = download(
            f"fire{meta['year']-2000}", MINISTRY + BURNS[meta["year"]], meta["sha256"]
        )
        severity(meta, path)
