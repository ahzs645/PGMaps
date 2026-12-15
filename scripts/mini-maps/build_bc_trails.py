#!/usr/bin/env python3
"""Convert the BC Trails review snapshot to a PGMaps map and legend, optionally with offline elevation."""

import argparse
import bisect
import html
import csv
import gzip
import json
import math
import os
import re
import sqlite3
import subprocess
import tempfile
import zipfile
from collections import defaultdict
from contextlib import closing
from pathlib import Path
from xml.etree import ElementTree

import shapely
from mapbox_vector_tile.Mapbox.vector_tile_pb2 import tile
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType
from pyproj import Transformer

# Draw generalized data first so that detailed lines stay on top on both platforms.
# Each legend count refers to unique geometries, even when a line has multiple owners.
LAYERS = {
    "canvec": ("CanVec archive", "#85654d", True),
    "heritage": ("Historic routes", "#aa4927", False),
    "osm": ("OSM overview", "#607790", True),
    "trailforks-overview": ("Trailforks overview", "#9061c7", True),
    "review": ("BC pending review", "#cc425d", False),
    "bc-recreation": ("BC recreation", "#168352", True),
    "municipal": ("Municipal trails", "#1468c6", True),
    "parks-canada": ("Parks Canada", "#00848e", True),
    "trailforks-exact": ("Trailforks tracks", "#de7100", True),
    "fsr": ("FSR / access roads", "#7C88FF", True),
    "fsr-review": ("FSR · pending review", "#7C88FF", False),
    "starts": ("Provider start checks", "#2D55A0", True),
}
# The QGIS subset is a case-insensitive substring match, not a road inventory.
ACCESS_NAMES = ("fsr", "forest service road", "resource road", "rd access", "road access")
# Require both an explicit provider allowlist and an exact licence match in Sources.csv.
GOVERNMENT = {
    "bc_rec_display": ("British Columbia", "bc-recreation"),
    "bc_rec_review": ("British Columbia", "review"),
    "heritage": ("British Columbia", "heritage"),
    "canvec_50k": ("Canada", "canvec"),
    "parks_canada": ("Canada", "parks-canada"),
    "prince_george": ("City of Prince George", "municipal"),
    "north_vancouver": ("North Vancouver", "municipal"),
    "whistler_hiking": ("Resort Municipality of Whistler", "municipal"),
    "whistler_multi": ("Resort Municipality of Whistler", "municipal"),
    "whistler_winter": ("Resort Municipality of Whistler", "municipal"),
    "burnaby_parks": ("City of Burnaby", "municipal"),
    "burnaby_urban": ("City of Burnaby", "municipal"),
    "lake_country": ("District of Lake Country", "municipal"),
}
PRIVATE = {
    "osm": "osm",
    "trailforks_api": "trailforks-exact",
    "trailforks_mvt": "trailforks-overview",
}
PRIVATE_PROVIDERS = {
    "osm": "OpenStreetMap",
    "trailforks_api": "Trailforks",
    "trailforks_mvt": "Trailforks",
}
QUALITY_LABELS = {
    "source": "Source geometry",
    "overview": "Generalized overview",
    "exact": "Recorded track",
}
MAX_ZOOM = 12
MAX_SIZE = 200 * 1024 * 1024


ACTIVITIES = {
    "amtb": "Adaptive mountain biking",
    "atv": "ATV",
    "ebike": "E-bike",
    "fatbike": "Fat biking",
    "gravel": "Gravel cycling",
    "hike": "Hiking",
    "horse": "Horseback riding",
    "moto": "Motorcycling",
    "mototrials": "Motorcycle trials",
    "mtb": "Mountain biking",
    "skialpine": "Alpine skiing",
    "skibc": "Backcountry skiing",
    "skixc": "Cross-country skiing",
    "snowmobile": "Snowmobiling",
    "snowshoe": "Snowshoeing",
    "trailrun": "Trail running",
}


def activities_label(raw):
    labels = []
    for text in re.split("[,;]", raw or ""):
        token = text.strip().removeprefix("act_")
        if not token:
            continue
        # Parks Canada's supplied activity codes lack a key in the snapshot.
        default = (
            "Activity code " + token if token.isdigit() else token.replace("_", " ").capitalize()
        )
        labels.append(ACTIVITIES.get(token, default))
    return ", ".join(labels)


def difficulty_label(source, raw, palette):
    if source in ("trailforks_api", "trailforks_mvt"):
        return palette.get(raw, palette[""])["label"]
    if not raw:
        return ""
    if source == "osm" and raw.isdigit():
        return "OSM grade " + raw
    return raw.replace("_", " ").capitalize()


def colour(value):
    value = value.strip().upper()
    if not re.fullmatch("#[A-F0-9]{6}", value):
        raise ValueError("Expected a six-digit hex colour")
    return value


def local_styles(source):
    # The captured legend also contains unrelated base map features. Use only Trails.
    with (source / "docs/Trailforks-map-symbols.csv").open(encoding="utf-8-sig", newline="") as f:
        (trail,) = [
            r for r in csv.DictReader(f) if r["group"] == "trails" and r["swatch_type"] == "line"
        ]
    with (source / "docs/Trailforks-trail-difficulty-style.csv").open(
        encoding="utf-8-sig", newline=""
    ) as f:
        palette = {
            r["difficulty"]: dict(label=r["label"].strip(), color=colour(r["color"]))
            for r in csv.DictReader(f)
        }
    if set(palette) != {"", *map(str, range(1, 14))} or palette[""]["label"] != "Unknown":
        raise ValueError("Expected 13 trail grades and Unknown")
    # ElementTree parses the supplied style as data without loading the external QGIS DTD.
    qml = ElementTree.parse(source / "styles/trailforks-approx.qml")
    symbols = {
        s.attrib["name"]: {o.get("name"): o.get("value") for o in s.iter("Option")}
        for s in qml.iter("symbol")
    }
    styles = {}
    for rule in qml.iter("rule"):
        test = rule.get("filter", "")
        match = re.search(r"""^"primary_source" = '([a-z_]+)'""", test)
        if not match:
            continue
        provider = match[1]
        symbol = symbols[rule.attrib["symbol"]]
        color = colour(symbol["line_color"])
        style = dict(color=color, dashed=symbol["line_style"] == "dash")
        if provider in ("trailforks_api", "trailforks_mvt"):
            grade = re.search(r"= ([0-9]+)$", test)
            code = grade[1] if grade else ""
            if color != palette[code]["color"]:
                raise ValueError("Difficulty colour differs between CSV and QGIS style")
            style.update(color=colour(trail["color"]), palette=list(palette.values()))
        if provider in styles and styles[provider] != style:
            raise ValueError("Inconsistent line style for " + provider)
        styles[provider] = style
    combined = {key: styles[source] for source, key in PRIVATE.items()} | {
        key: styles["bc_data"] for _, key in GOVERNMENT.values()
    }
    fsr = source / "styles/fsr-approx.qml"
    if fsr.exists():
        options = {o.get("name"): o.get("value") for o in ElementTree.parse(fsr).iter("Option")}
        if options.get("line_style") != "dash" or colour(options["line_color"]) != LAYERS["fsr"][1]:
            raise ValueError("Check the FSR line colour and dash style")
    combined["fsr"] = combined["fsr-review"] = dict(dashed=True)
    return palette, combined


def profile_samples(track):
    """Resample by distance. Never pair mismatched arrays or extrapolate gaps."""
    distances = list(map(float, track["distance"].split(",")))
    heights = list(map(float, track["altitude"].split(",")))
    if (
        len(distances) != len(heights)
        or len(heights) < 2
        or distances[0] != 0
        or distances[-1] <= 0
        or distances != sorted(distances)
        or not all(map(math.isfinite, distances + heights))
    ):
        return None
    samples = []
    for i in range(101):
        d = i * distances[-1] / 100
        j = min(bisect.bisect_right(distances, d), len(heights) - 1)
        fraction = (d - distances[j - 1]) / (distances[j] - distances[j - 1] or 1)
        samples.append(round(heights[j - 1] + fraction * (heights[j] - heights[j - 1]), 1))
    return samples


def trail_details(source, supplement=None):
    records = {}
    path = source / "source/Trailforks-BC-trails.jsonl.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf8") as rows:
            for row in map(json.loads, rows):
                stat = row["stats"]
                info = dict(
                    distance=float(stat["distance"]),
                    climb=float(stat["alt_climb"]),
                    descent=abs(float(stat["alt_descent"])),
                    grade=float(stat["grade"]),
                )
                if float(stat["time"]) > 0:
                    info["seconds"] = round(float(stat["time"]))
                profile = profile_samples(row["track"])
                if profile:
                    info["profile"] = profile
                description = " ".join(
                    html.unescape(
                        re.sub(r"<[^>]*>|\[[^\]]*\]", " ", row.get("description") or "")
                    ).split()
                )
                if description:
                    info["description"] = (
                        description
                        if len(description) <= 450
                        else description[:449].rsplit(" ", 1)[0] + "…"
                    )
                tags = ", ".join(tag["name"] for tag in (row.get("tags") or [])[:6])
                if tags:
                    info["tags"] = tags[:180]
                records["trailforks_api", str(row["trailid"])] = info
    if supplement:
        for sid, fields in json.loads(supplement.read_text()).items():
            records["trailforks_mvt", sid] = fields
    return records


def write_index_row(index, fid, layer, props, bounds, region, trail=None):
    row = [
        fid,
        layer,
        props["name"],
        *(round(float(v), 7) for v in bounds),
        props["source_label"],
        props["quality_label"],
        props["difficulty"],
        props["activities"],
        props["length_m"],
        region or "",
    ]
    if trail is not None:
        row.append(trail)
    line = (
        json.dumps(row, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n"
    ).encode()
    if len(line) > 4096 or index.tell() + len(line) > 40 * 1024 * 1024:
        raise ValueError("Mini map search index exceeds the size limit")
    index.write(line)


def read_register(path, local):
    providers, notices = {}, []
    with path.open(encoding="utf-8-sig", newline="") as src:
        for row in csv.DictReader(src):
            key = row["layer"]
            if key not in GOVERNMENT:
                continue
            if (
                key in providers
                or row["licence"] != "OGL – " + GOVERNMENT[key][0]
                or not row["provider"].strip()
                or not row["credit"].strip()
                or not row["terms"].startswith("https://")
            ):
                raise ValueError(f"Check licence register for {key}")
            providers[key] = "CanVec" if key == "canvec_50k" else row["provider"].strip()
            for sentence in row["credit"].strip().split(". "):
                notices.append(sentence.rstrip(".") + ".")
    if providers.keys() != GOVERNMENT.keys():
        raise ValueError(f"Missing licence rows for {GOVERNMENT.keys() - providers.keys()}")
    if local:
        notices += [
            "© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright",
            "Trailforks https://www.trailforks.com/about/data/",
            "Provider start checks from Trailforks and AllTrails listings, for comparison only.",
        ]
    return " ".join(dict.fromkeys(notices)), providers


def category(source, source_id, review, local, name=""):
    if source == "bc_data":
        key, sep, record = source_id.partition("/")
        if key not in GOVERNMENT or not sep or not record:
            raise ValueError(f"Unrecognized government source ID {source_id}")
        layer = GOVERNMENT[key][1]
        # The display flag applies even to a secondary identity of the same geometry.
        if review or layer == "review":
            if not local:
                return None
            layer = "review"
    else:
        if not local:
            return None
        layer = PRIVATE[source]
    # Assign each line exactly once, retaining the source and quality in its properties.
    if local and name:
        folded = name.casefold()
        if any(term in folded for term in ACCESS_NAMES):
            return "fsr-review" if layer == "review" else "fsr"
    return layer


def wkb(blob):
    if blob[:3] != b"GP\x00" or blob[3] & 0xF1 != 1 or int.from_bytes(blob[4:8], "little") != 3005:
        raise ValueError("Expected a standard little-endian EPSG:3005 GeoPackage geometry")
    envelope = (blob[3] >> 1) & 7
    if envelope > 4:
        raise ValueError("Invalid GeoPackage envelope")
    size = (0, 32, 48, 48, 64)[envelope]
    return blob[8 + size :]


# Use primary-provider attributes only. Other identities may include private names or URLs.
ROWS = """
    SELECT g.fid, g.geometry_id, g.primary_source, g.primary_source_id,
           i.name, i.quality, g.geom, i.difficulty, i.activities, g.length_m, i.region, EXISTS (
               SELECT 1 FROM trail_identities AS t
               WHERE t.geometry_id=g.geometry_id AND t.source='bc_data'
                     AND t.source_layer='bc_rec_review'
           )
    FROM trail_geometries AS g
    JOIN trail_identities AS i ON i.geometry_id=g.geometry_id
         AND i.source=g.primary_source AND i.source_id=g.primary_source_id
    WHERE ? OR g.primary_source='bc_data'
    ORDER BY g.fid
"""


def start_checks(db, transform, last_line_id):
    # Point and line FIDs start at 1 independently. The search index shares one ID space.
    for fid, provider, listing, area, result, blob in db.execute(
        "SELECT fid, provider, listing, area, coverage_result, geom FROM trail_heads ORDER BY fid"
    ):
        point = shapely.from_wkb(wkb(blob))
        if point.geom_type != "Point" or point.is_empty or fid <= 0:
            raise ValueError(f"Invalid start check at {fid}")
        point = shapely.transform(point, transform.transform, interleaved=False)
        if not point.is_valid:
            raise ValueError(f"Invalid start check coordinates at {fid}")
        props = dict(
            name=listing or "",
            source_label=provider,
            source_id=str(fid),
            layer_label=LAYERS["starts"][0],
            quality_label=result or "Start check",
            difficulty="",
            activities="",
            length_m=0,
            region=area or "",
        )
        yield last_line_id + fid, props, point


def terrain_features(db, local, details):
    # Use uncut source geometry in metres. Never sample PMTiles fragments.
    for row in db.execute(ROWS, (local,)):
        fid, _, source, sid, name, _, blob, _, _, length, _, review = row
        info = details.get((source, sid), {})
        if category(source, sid, review, local, name) and (
            not info.get("profile") or info.get("relative")
        ):
            yield fid, shapely.from_wkb(wkb(blob)), length


def add_terrain(fid, layer, trail, props, terrain):
    if not trail.get("profile") or trail.get("relative"):
        data = terrain[fid]
        if "climb" in trail:
            # Some providers supply a measured climb but no usable chart.
            if "profile" in data:
                trail.pop("relative", None)
                trail.update(profile=data["profile"], terrain="cop30-profile")
        else:
            trail.pop("relative", None)
            trail.update(data)
    if layer in ("fsr", "fsr-review"):
        trail["route"] = "Access road"
    elif props["difficulty"] == "Chair lift":
        trail["route"] = "Chair lift"
    elif "climb" in trail:
        # A scalar is enough for a data-driven style. The apps own the NPS
        # thresholds and palette, never a giant list of feature IDs.
        props["hike_m2"] = (trail.get("distance") or props["length_m"]) * trail["climb"]


def export(db, output, local, providers, palette, details, terrain=None):
    transform = Transformer.from_crs(3005, 4326, always_xy=True)
    west, south, east, north = 180, 90, -180, -90
    expected = defaultdict(set)
    total = db.execute(
        "SELECT COUNT(*) FROM trail_geometries WHERE ? OR primary_source='bc_data'", (local,)
    ).fetchone()[0]
    rows = db.execute(ROWS, (local,))
    last_id = read = 0
    with (
        output.open("w", encoding="utf-8") as dst,
        output.with_name("index.ndjson").open("wb") as index,
    ):
        while batch := rows.fetchmany(500):
            selected = []
            for (
                fid,
                gid,
                source,
                sid,
                name,
                quality,
                blob,
                difficulty,
                activities,
                length,
                region,
                review,
            ) in batch:
                if fid <= last_id:
                    raise ValueError(f"Duplicate primary identity at {fid}")
                last_id = fid
                read += 1
                layer = category(source, sid, review, local, name)
                if layer:
                    if not math.isfinite(length) or length < 0:
                        raise ValueError(f"Invalid length at {fid}")
                    expected[layer].add(fid)
                    props = dict(
                        id=gid,
                        name=name or "",
                        source=source,
                        source_id=sid,
                        quality=quality,
                        source_label=providers[sid.partition("/")[0]]
                        if source == "bc_data"
                        else PRIVATE_PROVIDERS[source],
                        quality_label=QUALITY_LABELS[quality],
                        layer_label=LAYERS[layer][0],
                        difficulty=difficulty_label(source, difficulty, palette),
                        activities=activities_label(activities),
                        length_m=length,
                    )
                    selected.append((fid, layer, props, wkb(blob), region))
            if not selected:
                continue
            lines = shapely.from_wkb([item[3] for item in selected])
            if not all(
                line.geom_type in ("LineString", "MultiLineString") and not line.is_empty
                for line in lines
            ):
                raise ValueError("Only nonempty trail lines are supported")
            lines = shapely.transform(lines, transform.transform, interleaved=False)
            x0, y0, x1, y1 = shapely.total_bounds(lines)
            if not all(map(math.isfinite, (x0, y0, x1, y1))):
                raise ValueError("Invalid transformed coordinates")
            west, south, east, north = min(west, x0), min(south, y0), max(east, x1), max(north, y1)
            # Use the same approximate trail location for taps, table and search.
            centres = shapely.get_coordinates(
                shapely.line_interpolate_point(lines, 0.5, normalized=True)
            )
            for (fid, layer, props, _, region), geometry, bounds, centre in zip(
                selected, shapely.to_geojson(lines), shapely.bounds(lines), centres, strict=True
            ):
                trail = dict(details.get((props["source"], props["source_id"]), {}))
                if trail.pop("name", props["name"]) != props["name"]:
                    raise ValueError("Supplement name differs from source feature")
                region = trail.pop("region", region)
                props["activities"] = trail.pop("activities", props["activities"])
                if region:
                    props["region"] = region
                trail["at"] = [round(float(v), 2) for v in centre]
                if terrain is not None:
                    add_terrain(fid, layer, trail, props, terrain)
                props["layer_id"] = layer
                props["trail"] = json.dumps(
                    trail, ensure_ascii=False, separators=(",", ":"), allow_nan=False
                )
                write_index_row(index, fid, layer, props, bounds, region, trail)
                feature = dict(
                    type="Feature", id=fid, tippecanoe=dict(layer=layer), properties=props
                )
                dst.write(
                    json.dumps(feature, ensure_ascii=False)[:-1] + ',"geometry":' + geometry + "}\n"
                )
        if local:
            for fid, props, point in start_checks(db, transform, last_id):
                expected["starts"].add(fid)
                west, south = min(west, point.x), min(south, point.y)
                east, north = max(east, point.x), max(north, point.y)
                write_index_row(index, fid, "starts", props, point.bounds, props["region"])
                feature = dict(
                    type="Feature",
                    id=fid,
                    tippecanoe=dict(layer="starts"),
                    properties=props,
                    geometry=point.__geo_interface__,
                )
                dst.write(json.dumps(feature, ensure_ascii=False, allow_nan=False) + "\n")
    if read != total or not expected:
        raise ValueError("Empty selection or missing primary identities")
    return [round(float(v), 7) for v in (west, south, east, north)], expected


def verify_tiles(path, expected, max_zoom, point_layers=("starts",)):
    """Check that each selected feature survived tiling in its legend layer."""
    found = {name: set() for name in expected}
    with path.open("rb") as f:
        src = MmapSource(f)
        reader = Reader(src)
        header, metadata = reader.header(), reader.metadata()
        if (
            header["version"] != 3
            or header["tile_type"] != TileType.MVT
            or header["tile_compression"] != Compression.GZIP
            or header["max_zoom"] != max_zoom
            or header["metadata_length"] > 512 * 1024
            or len(json.dumps(metadata)) > 2 * 1024 * 1024
        ):
            raise ValueError(f"Unsupported PMTiles output {header}")
        if str(path.parent.resolve()) in json.dumps(metadata) or "file://" in json.dumps(metadata):
            raise ValueError("Found a local path in tile metadata")
        if {layer["id"] for layer in metadata["vector_layers"]} != set(expected):
            raise ValueError(f"Unexpected source layers {metadata['vector_layers']}")
        count = largest = 0
        for (z, x, y), data in all_tiles(src):
            count += 1
            largest = max(largest, len(data))
            if z != max_zoom:
                continue
            decoded = tile.FromString(gzip.decompress(data))
            for layer in decoded.layers:
                shape = tile.Point if layer.name in point_layers else tile.LineString
                for feature in layer.features:
                    if feature.type != shape or not feature.geometry:
                        raise ValueError(f"Empty or unexpected geometry at {z}/{x}/{y}")
                    found[layer.name].add(feature.id)
    print(
        f"{count:,} tiles · largest {largest:,} bytes · metadata {header['metadata_length']:,} bytes",
        flush=True,
    )
    for name, ids in expected.items():
        if ids != found[name]:
            diff = ids ^ found[name]
            raise ValueError(
                f"z{max_zoom} {name} differs by {len(diff)} features including {sorted(diff)[:5]}"
            )


def build(source, output_dir, edition, tmp, supplement=None, dem_cache=None, fetch_dem=False):
    local = edition == "local"
    attribution, providers = read_register(source / "source/Sources.csv", local)
    palette, styles = local_styles(source) if local else ({}, {})
    title = "BC Trails" + (" · Local review" if local else "")
    warning = (
        "Private review only. Do not redistribute. OSM and Trailforks overview lines are generalized. "
        "Access roads are inferred from names. Provider points are comparison checks only. "
        if local
        else "Open government layers only. Review-only trails excluded. "
    )
    description = (
        warning + "BC Trails consolidation, 12 Dec 2026. CanVec and historic routes may be "
        "decades old. For planning only. Check access, closures and conditions independently."
    )
    if dem_cache:
        title += " · Offline terrain"
        description += (
            " Includes estimated terrain from a 30 m surface model. Short climbs may be missed."
        )
        attribution += (
            " Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence "
            "and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. "
            "The organisations in charge of the Copernicus programme by law or by delegation do not incur "
            "any liability for any use of the Copernicus WorldDEM-30."
        )
        for key in LAYERS:
            if key not in ("starts", "fsr", "fsr-review"):
                style = styles.setdefault(key, {})
                style["hiking"] = True
                palette_items = style.pop("palette", [])
                lifts = [item for item in palette_items if item["label"] == "Chair lift"]
                if lifts and key == "trailforks-overview":
                    style["palette"] = lifts
    uri = (source / "data/trails_deduped.gpkg").resolve().as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        details = trail_details(source, supplement) if local else {}
        terrain = None
        if dem_cache:
            from bc_trails_dem import profiles

            terrain = profiles(terrain_features(db, local, details), dem_cache, fetch_dem)
        bounds, ids = export(db, tmp / "lines.geojson", local, providers, palette, details, terrain)
    manifest = dict(
        format="pgmaps-minimap-v2",
        id=f"bc-trails-{edition}",
        title=title,
        description=description,
        attribution=attribution,
        bounds=bounds,
        layers=[
            dict(
                id=key,
                label=label,
                color=color,
                geometry="point" if key == "starts" else "line",
                count=len(ids[key]),
                visible=visible,
            )
            | styles.get(key, {})
            for key, (label, color, visible) in LAYERS.items()
            if key in ids
        ],
    )
    suffix = "-terrain" if dem_cache else ""
    target = output_dir / f"BC-Trails-{edition}{suffix}.pgmaps.zip"
    package_map(tmp, target, manifest, ids)


def package_map(tmp, target, manifest, ids, extra_flags=(), *, max_zoom=MAX_ZOOM, detail=16):
    """Tile, check every full-resolution ID and publish the validated ZIP atomically."""
    output_dir = target.parent
    title, attribution, description, bounds = (manifest[k] for k in ("title", "attribution", "description", "bounds"))
    if max(len(attribution), len(description)) > 2000:
        raise ValueError("Attribution or description exceeds 2,000 characters")
    point_layers = {item["id"] for item in manifest["layers"] if item["geometry"] == "point"}
    points = sum(len(ids[key]) for key in point_layers)
    print(
        f"{title} · {sum(map(len, ids.values())) - points:,} lines · {points} points · {bounds}",
        flush=True,
    )
    # Keep absolute paths out of the embedded generator command.
    subprocess.run(
        [
            "tippecanoe",
            "--output=map.pmtiles",
            "--name=" + title,
            "--no-tile-stats",
            "--quiet",
            "--attribution=" + attribution,
            "--description=" + description,
            "--minimum-zoom=0",
            f"--maximum-zoom={max_zoom}",
            f"--full-detail={detail}",
            "--low-detail=12",
            "--simplify-only-low-zooms",
            "--drop-densest-as-needed",
            *extra_flags,
            "lines.geojson",
        ],
        cwd=tmp,
        check=True,
    )
    tiles = tmp / "map.pmtiles"
    verify_tiles(tiles, ids, max_zoom, point_layers)
    # Use a real seekable file so both local headers contain final sizes and CRCs.
    with tempfile.NamedTemporaryFile(dir=output_dir, delete=False) as f:
        partial = Path(f.name)
    try:
        with zipfile.ZipFile(partial, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as z:
            z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode())
            z.write(tiles, "map.pmtiles")
            z.write(tmp / "index.ndjson", "index.ndjson")
        if partial.stat().st_size > MAX_SIZE:
            raise ValueError("Archive exceeds 200 MiB")
        with zipfile.ZipFile(partial) as z:
            if z.testzip() or any(i.extra or i.comment or i.flag_bits for i in z.infolist()):
                raise ValueError("Unexpected ZIP structure or CRC failure")
        os.replace(partial, target)
    finally:
        partial.unlink(missing_ok=True)
    print(f"{target} · {target.stat().st_size:,} bytes", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="BC-Trails-Consolidated-2026-12-12 directory")
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--edition", choices=("open", "local"), default="open")
    parser.add_argument(
        "--trail-details", type=Path, help="Private overview details by Trailforks ID"
    )
    parser.add_argument("--work-dir", type=Path, help="Existing directory for intermediate files")
    parser.add_argument(
        "--dem-cache", type=Path, help="Embed terrain from a Copernicus GLO-30 tile directory"
    )
    parser.add_argument(
        "--fetch-dem", action="store_true", help="Download missing public tiles to --dem-cache"
    )
    args = parser.parse_args()
    if args.fetch_dem and not args.dem_cache:
        parser.error("--fetch-dem requires --dem-cache")
    if args.trail_details and args.edition != "local":
        parser.error("Additional trail details are private and require --edition local")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.work_dir) as tmp:
        build(
            args.source,
            args.output_dir,
            args.edition,
            Path(tmp),
            args.trail_details,
            args.dem_cache,
            args.fetch_dem,
        )


if __name__ == "__main__":
    main()
