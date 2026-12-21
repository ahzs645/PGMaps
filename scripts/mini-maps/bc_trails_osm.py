"""Build trail Mini maps from a British Columbia OpenStreetMap PBF, independently of other providers."""

import argparse
import hashlib
import json
import sqlite3
import tempfile
from collections import Counter
from contextlib import closing
from pathlib import Path

from dataclasses import dataclass

import numpy as np
import shapely

from bc_trails_dem import profiles
from bc_trails_offline import TO_METRES, PathRecord, clean, save_map, valid_area

GROUPS = {
    "path": "paths",
    "bridleway": "paths",
    "track": "tracks",
    "footway": "walking",
    "steps": "walking",
    "pedestrian": "walking",
    "cycleway": "cycling",
}


def layer_for(tags):
    layer = GROUPS.get(tags.get("highway"))
    if not layer or tags.get("area") == "yes":
        return None
    if any(tags.get(k) in ("no", "private") for k in ("access", "foot")):
        return None
    return layer


def extract(pbf, output):
    import osmium

    factory = osmium.geom.WKBFactory()
    ways = (
        osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
        .with_filter(osmium.filter.TagFilter(*[("highway", v) for v in GROUPS]))
    )
    counts = Counter()
    if output.exists():
        raise FileExistsError(output)
    with tempfile.TemporaryDirectory(dir=output.parent) as folder:
        temp = Path(folder) / "ways.sqlite"
        with closing(sqlite3.connect(temp)) as db:
            db.execute(
                "CREATE TABLE ways(id INTEGER PRIMARY KEY, layer TEXT, name TEXT, kind TEXT, surface TEXT, geom BLOB, fingerprint BLOB UNIQUE)"
            )
            for way in ways:
                tags = way.tags
                layer = layer_for(tags)
                if not layer:
                    counts["excluded"] += 1
                    continue
                try:
                    line = shapely.from_wkb(factory.create_linestring(way))
                except (osmium.InvalidLocationError, RuntimeError):
                    counts["incomplete"] += 1
                    continue
                if not line.is_valid or not line.length or not valid_area(line):
                    counts["invalid"] += 1
                    continue
                # Collapse coincident ways in either direction, preferring a named way.
                signature = hashlib.sha256(shapely.normalize(line).wkb).digest()
                name = clean(tags.get("name") or tags.get("name:en"))
                db.execute(
                    """INSERT INTO ways VALUES(?,?,?,?,?,?,?)
                   ON CONFLICT(fingerprint) DO UPDATE SET id=excluded.id, name=excluded.name,
                     layer=excluded.layer, kind=excluded.kind, surface=excluded.surface, geom=excluded.geom
                   WHERE ways.name='' AND excluded.name<>''""",
                    (
                        way.id,
                        layer,
                        name,
                        tags["highway"],
                        clean(tags.get("surface")),
                        line.wkb,
                        signature,
                    ),
                )
                counts[layer] += 1
                if sum(counts.values()) % 50000 == 0:
                    print("Scanned", counts, flush=True)
            print("Before matching", counts, flush=True)
            print(
                "Unique lines",
                db.execute(
                    "SELECT layer,count(*),sum(name<>''),sum(length(geom)) FROM ways GROUP BY layer"
                ).fetchall(),
                flush=True,
            )
            db.commit()
        temp.rename(output)


@dataclass(frozen=True)
class Edition:
    slug: str
    title: str
    description: str
    legend: dict
    zoom: int


def edition(group):
    label = {
        "trails": (
            "BC trails",
            "Paths and bridleways with an optional cycleway layer.",
            {
                "paths": ("Paths and bridleways", "#168352", True),
                "cycling": ("Cycleways", "#2969ac", False),
            },
            12,
        ),
        "tracks": (
            "BC tracks",
            "Tracks can include unpaved service and resource roads.",
            {"tracks": ("Tracks", "#168352", True)},
            12,
        ),
        "west": (
            "Footways west",
            "Footways starting west of 123° W. Entire ways stay together.",
            {"walking": ("Footways, pedestrian ways and steps", "#168352", True)},
            14,
        ),
        "east": (
            "Footways east",
            "Footways starting at or east of 123° W. Entire ways stay together.",
            {"walking": ("Footways, pedestrian ways and steps", "#168352", True)},
            14,
        ),
    }
    title, summary, legend, zoom = label[group]
    description = (
        "British Columbia · OpenStreetMap via Geofabrik. "
        + summary
        + " Each line is an individual OSM way. Elevation and hiking effort are estimates for that segment. Confirm current access and conditions."
    )
    return Edition("osm-" + group, "OSM · " + title, description, legend, zoom)


def read_ways(db, group, spec):
    for layer in spec.legend:
        cur = db.execute(
            "select id,name,kind,surface,geom from ways where layer=? order by id", (layer,)
        )
        while batch := cur.fetchmany(5000):
            lines = shapely.from_wkb([r[-1] for r in batch])
            lon = shapely.get_x(shapely.get_point(lines, 0))
            metres = shapely.transform(lines, TO_METRES.transform, interleaved=False)
            for (fid, name, kind, surface, _), x, line in zip(batch, lon, metres, strict=True):
                if layer == "walking" and (x < -123) != (group == "west"):
                    continue
                length = round(line.length, 3)
                if length <= 0:
                    raise ValueError(f"Invalid way {fid}")
                props = dict(
                    source_label="OpenStreetMap",
                    quality_label=kind.capitalize(),
                    difficulty="",
                    activities="",
                    length_m=length,
                )
                details = {}
                if surface:
                    details["surface"] = surface.replace("_", " ").capitalize()[:200]
                yield PathRecord(fid, layer, "osm", str(fid), name, line, props, details, "", 0)


def add_profiles(rows, cache, fetch):
    # Summarize the full samples first. The chart uses fewer points to keep
    # search in the existing 40 MiB bound on both platforms.
    sampled = profiles([(r.fid, r.line, r.line.length) for r in rows], cache, fetch)
    for r in rows:
        detail = sampled[r.fid]
        z = detail["profile"]
        if len(z) > 32:
            detail["profile"] = (
                np.rint(np.interp(np.linspace(0, len(z) - 1, 32), np.arange(len(z)), z))
                .astype(int)
                .tolist()
            )
        if abs(detail.get("grade", 0)) > 1000:
            del detail["grade"]
        r.detail.update(detail)


def build(db_path, output, group, cache, fetch, work):
    spec = edition(group)
    output.mkdir(parents=True, exist_ok=True)
    with (
        closing(
            sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)
        ) as db,
        tempfile.TemporaryDirectory(dir=work) as tmp,
    ):
        db.execute("PRAGMA trusted_schema=OFF")
        rows = list(read_ways(db, group, spec))
        print(spec.title, len(rows), flush=True)
        add_profiles(rows, cache, fetch)
        result = save_map(
            None,
            db,
            rows,
            {},
            Path(tmp),
            output / f"BC-OSM-{group}.pgmaps.zip",
            cache,
            False,
            "osm",
            [],
            {},
            osm_edition=spec,
        )
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    step = commands.add_parser("extract")
    step.add_argument("pbf", type=Path)
    step.add_argument("db", type=Path)
    pack = commands.add_parser("build")
    pack.add_argument("db", type=Path)
    pack.add_argument("output", type=Path)
    pack.add_argument("--group", choices=["trails", "tracks", "west", "east"], required=True)
    pack.add_argument("--dem-cache", type=Path, required=True)
    pack.add_argument("--fetch-dem", action="store_true")
    pack.add_argument("--work-dir", type=Path)
    args = parser.parse_args()
    if args.action == "extract":
        extract(args.pbf, args.db)
    else:
        build(args.db, args.output, args.group, args.dem_cache, args.fetch_dem, args.work_dir)
