"""Fetch the public data for PGMaps' FAIB comparison into a private working folder."""

import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlencode
from urllib.request import urlopen
from shutil import copyfileobj

from faib_sources import sha, sheets, ALL_SOURCES
from validate_faib import REFS

BASE = "https://nrs.objectstore.gov.bc.ca/"
INDEX = (
    BASE
    + "sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip?nochache=1"
)
AREAS = {
    "1207": "1207800,990000,1210200,993500",
    "1210": "1210550,891100,1214600,893200",
    "south": "1212400,889850,1214650,891650",
}
LAYERS = {
    "lines": "WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP",
    "sites": "WHSE_FOREST_VEGETATION.ISMC_FOREST_INVENTORY_SITES_SV",
}


def fetch(folder, name, url, expected=None):
    path = folder / name
    if not path.exists():
        with NamedTemporaryFile(dir=folder, delete=False) as tmp:
            try:
                with urlopen(url, timeout=240) as stream:
                    copyfileobj(stream, tmp)
                tmp.flush()
                if expected and sha(Path(tmp.name)) != expected:
                    raise ValueError(f"Digest mismatch for {name}")
                Path(tmp.name).replace(path)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
    elif expected and sha(path) != expected:
        raise ValueError(f"Unexpected file {name}")
    return path


def wfs(folder):
    for area, extent in AREAS.items():
        for key, layer in LAYERS.items():
            query = urlencode(
                dict(
                    service="WFS",
                    version="2.0.0",
                    request="GetFeature",
                    typeNames="pub:" + layer,
                    outputFormat="application/json",
                    count=200,
                    srsName="EPSG:3153",
                    CQL_FILTER=f"BBOX(SHAPE,{extent},'EPSG:3153')",
                )
            )
            path = fetch(
                folder,
                f"{key}-{area}.json",
                "https://openmaps.gov.bc.ca/geo/pub/ows?" + query,
            )
            report = json.loads(path.read_text())
            if report["numberMatched"] != len(report["features"]):
                raise ValueError("Incomplete WFS response")
            print(path.name, report["numberMatched"], flush=True)


def fetch_all(folder):
    folder.mkdir(parents=True, exist_ok=True)
    wfs(folder)
    index = fetch(folder, "index.zip", INDEX)
    print("Index digest", sha(index), flush=True)
    info = {**sheets(index), **sheets(index, True)}
    for k, record in info.items():
        name = record["file"]
        if Path(name).name != name or not name.startswith("bc_093"):
            raise ValueError("Unexpected filename")
        fetch(
            folder,
            name,
            BASE + f"gdwuts/093/{name[3:7]}/2024/pointcloud/" + name,
            ALL_SOURCES[k],
        )
        if k in REFS:
            url = record["reference"]
            if not url.startswith(BASE + "sihgte/"):
                raise ValueError("Unexpected reference URL")
            fetch(folder, Path(url).name, url, REFS[k])
        print(k, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--folder", type=Path, required=True)
    fetch_all(p.parse_args().folder)
