"""Read the pinned New Graph sf bundles and compare to the two public articles."""

import argparse
import html
import json
import re
import subprocess
import warnings
from collections import Counter
from pathlib import Path

import numpy as np
import rdata
import shapely as sh
from catalogue import digest, fetch
from pyproj import Transformer

GQ = "2e40b8dc38a30190b5a62db74e35186e5cec0a34"
FRESH = "56b8f9b79b2c3b55dc1b024a30923e627307c787"
ARTICLES = {
    "GQ": "https://www.newgraphenvironment.com/gq/articles/gq-intro.html",
    "FRESH": "https://www.newgraphenvironment.com/fresh/articles/subbasin-query.html",
}
BUNDLES = {
    "bittner_lakes.rda": "961fe5d95d17a7e31a982907035b8866e5e569ea5eb9618739994910ab021dc3",
    "bittner_pscis.rda": "9733765ca90f55b9c7cad2c5f607fecd934e805c5d18c89ee80cc4ed03fea89a",
    "bittner_railway.rda": "b1d854a8e8f000659c1b9ce801e5a06e3ff8be8f6afce990dd0283ff98042a29",
    "bittner_roads.rda": "1f7f09f1c4eed500f3350e4e11e2412f856e370eb8b613ffd6887381ad743692",
    "bittner_streams.rda": "3dd258e876f3fa806946ec478ab438ef904f236d44382858483c79ac89a6f396",
    "bittner_wsd.rda": "00acf1c37cc9c44d9741ff3ce0c2e71ba41f604e910e89f4027f45eb1d81f362",
    "subbasin_data.rds": "1685370a4adc5256f137fc297fd8d69d37d512b09b0030d7f4a737a339a49975",
}


def inputs(folder, download):
    for name, sha in BUNDLES.items():
        path = folder / name
        if download and not path.exists():
            part = f"gq/{GQ}/data" if name.endswith(".rda") else f"fresh/{FRESH}/inst/extdata"
            fetch(f"https://raw.githubusercontent.com/NewGraphEnvironment/{part}/{name}", path)
        if digest(path) != sha:
            raise ValueError(f"Unexpected R data for {name}")
    for key, url in ARTICLES.items():
        path = folder / f"{key}.html"
        if download and not path.exists():
            fetch(url, path)


def project(geom, source, target):
    return sh.transform(
        geom, Transformer.from_crs(source, target, always_xy=True).transform, interleaved=False
    )


def feature(layer, geometry, **props):
    if geometry.is_empty:
        raise ValueError(f"Empty geometry in {layer}")
    return {
        "type": "Feature",
        "properties": {"layer": layer, **props},
        "geometry": sh.geometry.mapping(sh.orient_polygons(geometry)),
    }


def polygon(rings):
    return sh.Polygon(rings[0][:, :2], [r[:, :2] for r in rings[1:]])


def multi_polygon(parts):
    return sh.MultiPolygon([polygon(p) for p in parts])


def write_geo(path, features, credit):
    data = {"type": "FeatureCollection", "attribution": credit, "features": features}
    path.write_text(json.dumps(data, allow_nan=False, separators=(",", ":")), encoding="utf-8")


def check_shared(**data):
    subprocess.run(
        ["node", "--import", "tsx", str(Path(__file__).with_name("habitat.ts"))],
        input=json.dumps(data, allow_nan=False).encode(),
        check=True,
    )


def bittner(folder, output):
    def read(name):
        key = "bittner_" + name
        return rdata.read_rda(folder / (key + ".rda"))[key]

    watershed = read("wsd").iloc[0]
    boundary = polygon(watershed.geom)
    area = project(boundary, 4326, 3005).area / 10000
    frame = sh.box(*boundary.buffer(0.004).bounds)
    features = [feature("catchment", boundary, measured_ha=area, supplied_ha=float(watershed.area_ha))]
    for name in ["roads", "railway"]:
        for lines in read(name).geom:
            clipped = sh.MultiLineString([a[:, :2] for a in lines]).intersection(frame)
            if not clipped.is_empty:
                features.append(feature(name, clipped))
    for lake in read("lakes").geom:
        features.append(feature("lake", multi_polygon(lake)))
    for row in read("streams").itertuples():
        if row.stream_order >= 3:
            features.append(feature("stream", sh.LineString(row.geom[:, :2]), order=int(row.stream_order)))

    article = (folder / "GQ.html").read_text()
    widget = re.search(
        r'<script type="application/json" data-for="htmlwidget-[^"]+">(.*?)</script>', article, re.DOTALL
    )
    layers = json.loads(widget[1])["x"]["layers"]
    snapshot = next(layer["source"]["data"]["features"] for layer in layers if layer["id"] == "pscis")
    expected = {int(f["properties"]["stream_crossing_id"]): f for f in snapshot}
    sites = read("pscis")
    found, candidates = {}, []
    for row in sites.itertuples():
        point = sh.MultiPoint(row.geom[:, :2])
        candidates.append(
            {
                "id": str(int(row.stream_crossing_id)),
                "status": row.barrier_result_code,
                "geometry": sh.geometry.mapping(point),
            }
        )
        if not point.intersects(boundary):
            continue
        site, status = int(row.stream_crossing_id), row.barrier_result_code
        original = expected[site]
        if status != original["properties"]["barrier_result_code"] or not sh.equals_exact(
            point, sh.geometry.shape(original["geometry"]), 1e-8
        ):
            raise ValueError(f"GQ point or classification changed for {site}")
        found[site] = status
        features.append(feature("crossing", point, id=site, status=status, road=row.road_name))
    if (len(sites), len(found), round(area)) != (23, 10, 4008) or found.keys() != expected.keys():
        raise ValueError("Bittner watershed or selection changed")
    check_shared(boundary=sh.geometry.mapping(boundary), sites=candidates, expected=found)
    write_geo(
        output / "bittner.geojson",
        features,
        "BC Freshwater Atlas, DRA, railway and PSCIS via New Graph Environment gq " + GQ,
    )
    return {
        "bundle": GQ,
        "area_ha": area,
        "supplied_ha": float(watershed.area_ha),
        "total": len(sites),
        "matched": len(found),
        "status": dict(Counter(found.values())),
    }


def habitat_class(accessible, spawning, rearing, lake_rearing):
    if accessible:
        if spawning:
            return "Spawning"
        if rearing:
            return "Rearing"
        if lake_rearing:
            return "Lake rearing"
    return None


def roads_near_streams(data, boundary, output):
    """Transfer E02 Table 10 to FRESH. Only DRA counts, independent of fish accessibility."""
    roads = sh.union_all(
        [
            sh.MultiLineString(g) if isinstance(g, list) else sh.LineString(g)
            for key in ("roads_other", "highways")
            for g in data[key].geom
        ]
    ).intersection(boundary)
    streams = [sh.LineString(g) for g in data["result"]["streams"].geom]
    index = sh.STRtree(streams)
    candidates = index.geometries.take(index.query(roads, predicate="dwithin", distance=50))

    def within(segments):
        # Combine the buffers before measuring, so a road near two channels contributes once.
        return roads.intersection(sh.union_all(sh.buffer(candidates, 50, quad_segs=segments)))

    near = within(32)
    delta = abs(near.length - within(16).length)
    if not 0 < near.length <= roads.length or delta > 0.001 * near.length:
        raise ValueError("Unstable road length near water")
    density = (near.length / 1000) / (boundary.area / 1e6)
    rank = 1 if density < 0.1 else 3 if density > 0.3 else 2
    write_geo(
        output / "road-proximity.geojson",
        [
            feature("dra", project(roads, 3005, 4326), length_m=roads.length),
            feature("within_50m", project(near, 3005, 4326), length_m=near.length),
        ],
        "DRA and Freshwater Atlas via New Graph Environment fresh. E02 Table 10 applied to the example.",
    )
    return {
        "dra_km": roads.length / 1000,
        "within_50m_km": near.length / 1000,
        "km_per_km2": density,
        "table_10_score": rank,
        "buffer_resolution_delta_m": delta,
    }


def bulkley(folder, output):
    data = rdata.read_rds(folder / "subbasin_data.rds")
    result = data["result"]
    habitat = result["habitat"]

    # In the pinned bundle R bit64 identifiers occupy the bits of IEEE doubles.
    def identifiers(frame):
        return frame.linear_feature_id.to_numpy(dtype=np.float64).view(np.int64)

    stream_ids, piece_ids = identifiers(result["streams"]), identifiers(habitat)
    if (
        len(set(stream_ids)) != len(stream_ids)
        or set(stream_ids) != set(piece_ids)
        or np.any(stream_ids <= 0)
    ):
        raise ValueError("Habitat pieces no longer partition the same set of FWA stream IDs")
    boundary = polygon(data["aoi"].geom.iloc[0])
    transform = Transformer.from_crs(3005, 4326, always_xy=True).transform
    features = []

    def add(layer, geom, **props):
        features.append(feature(layer, sh.transform(geom, transform, interleaved=False), **props))

    add("catchment", boundary)
    for layer in ["lakes", "wetlands"]:
        for g in result[layer].geom:
            add(layer, multi_polygon(g))
    for layer in ["roads_other", "railway", "fsr", "highways"]:
        for g in data[layer].geom:
            add(layer, sh.MultiLineString(g) if isinstance(g, list) else sh.LineString(g))
    for layer in ["crossings", "falls"]:
        for g in result[layer].geom:
            add(layer, sh.Point(g))
    coho = result["fish_obs"].query("species_code == 'CO'", engine="python")
    for g in coho.geom:
        add("coho_observation", sh.Point(g))

    pieces = []
    lengths, classes, ids = Counter(), Counter(), set()
    for fid, row in zip(piece_ids, habitat.itertuples(), strict=True):
        category = habitat_class(row.accessible, row.spawning, row.rearing, row.lake_rearing)
        expected = row.habitat_type if isinstance(row.habitat_type, str) else None
        if category != expected:
            raise ValueError(f"FRESH piece label mismatch for {fid}")
        segment = sh.LineString(row.geom)
        pieces.append(
            {
                "streamId": str(fid),
                "lengthM": segment.length,
                "accessible": bool(row.accessible),
                "spawning": bool(row.spawning),
                "rearing": bool(row.rearing),
                "lakeRearing": bool(row.lake_rearing),
                "expected": expected,
            }
        )
        if category:
            ids.add(fid)
            lengths[category] += segment.length / 1000
            classes[category] += 1
        add("stream", segment, linear_feature_id=int(fid), habitat=category, accessible=bool(row.accessible))

    check_shared(pieces=pieces, km=lengths, streams=len(stream_ids), classified=len(ids))
    article = (folder / "FRESH.html").read_text()
    text = " ".join(html.unescape(re.sub("<[^>]*>", " ", article)).split())
    targets = [
        f"{len(stream_ids)} stream segments",
        f"{len(ids)} of them with coho habitat",
        f"{len(habitat)} pieces",
        f"{sum(lengths.values()):.1f} km of classed habitat",
        f"{classes['Lake rearing']} pieces ({lengths['Lake rearing']:.1f} km",
        f"{len(result['lakes'])} lakes",
        f"{len(result['wetlands'])} wetlands",
        f"{len(result['crossings'])} crossings",
        f"{len(result['falls'])} barrier falls",
        f"{len(coho)} coho observations",
        f"{len(result['fish_obs'])} total fish observations",
    ]
    missing = [s for s in targets if s not in text]
    if missing:
        raise ValueError(f"Check the FRESH article against these calculated results: {missing}")
    write_geo(
        output / "bulkley.geojson",
        features,
        "BC Freshwater Atlas, BC roads, rail and fish observations, bcfishpass via New Graph Environment fresh "
        + FRESH,
    )
    return {
        "bundle": FRESH,
        "area_km2": boundary.area / 1e6,
        "roads_close_to_water": roads_near_streams(data, boundary, output),
        "streams": len(stream_ids),
        "pieces": len(habitat),
        "habitat_streams": len(ids),
        "counts": dict(classes),
        "km": dict(lengths),
        "checks": targets,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    inputs(args.folder, args.download)
    # rdata returns the underlying matrices for sf classes. Constructors above implement their geometry.
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", "Missing constructor for R class")
        summary = {"bittner": bittner(args.folder, args.output), "bulkley": bulkley(args.folder, args.output)}
    (args.output / "examples.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(summary)
