"""Private BC Trails map from a locally supplied, decoded Offline Maps export."""

import argparse
import csv
import json
import hashlib
import io
import os
import sqlite3
import tempfile
import zipfile
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path

import ijson
import numpy as np
import shapely
from pyproj import Transformer

import build_bc_trails as base
from bc_trails_match import PathRecord, alternatives, deduplicate

TO_METRES = Transformer.from_crs(4326, 3005, always_xy=True)
TO_WORLD = Transformer.from_crs(3005, 4326, always_xy=True)
PRIORITY = {
    "bc-recreation": 10,
    "municipal": 11,
    "parks-canada": 12,
    "canvec": 13,
    "fsr": 14,
    "review": 21,
    "fsr-review": 22,
    "heritage": 23,
    "osm": 30,
    "trailforks-overview": 31,
}
TRAIL_ID = 10_000_000
ROUTE_ID = 30_000_000
POINT_ID = 50_000_000
# Publisher revisions for the December snapshot. Bump the affected editions
# when releasing changed contents, independently of the ZIP schema.
REVISIONS = {"trails": 2, "trailforks": 2, "routes": 2, "osm": 1}


def clean(s):
    return " ".join(str(s or "").split())


def geojson(source, kind):
    path = source / f"extract/offline/Trailforks-BC-offline-{kind}.geojson"
    with path.open("rb") as file:
        for item in ijson.items(file, "features.item", use_float=True):
            props = item["properties"]
            if int(props["downloadrid"]) != 3002:
                raise ValueError("Expected region 3002")
            yield props, item["geometry"]


def valid_area(line):
    w, s, e, n = line.bounds
    return -141 <= w <= e <= -113 and 47 <= s <= n <= 61


def provider_stats(p, length):
    # Older records can repeat the totals of an entire trail system on each
    # connector. Keep the line but recalculate those profiles from the DEM.
    distance = float(p["stat_distance"] or 0)
    if (
        not (0.78 * length <= distance <= 1.22 * length)
        or not p.get("elevation_chart")
        or any(p.get(k) is None for k in ("stat_alt_climb", "stat_alt_descent", "stat_alt_max"))
    ):
        return {}
    ascent = float(p["stat_alt_climb"])
    descent = abs(float(p["stat_alt_descent"]))
    chart = p["elevation_chart"]
    z = np.cumsum(json.loads(chart) if isinstance(chart, str) else chart)
    if (
        not 0 <= ascent <= distance
        or not 0 <= descent <= distance
        or len(z) < 2
        or not np.all(np.isfinite(z))
        or z.min() < -100
        or z.max() > 5000
        or not z.any()
        or abs(z.max() - float(p["stat_alt_max"])) > max(75, distance * 0.04)
    ):
        return {}
    stats = dict(
        distance=round(distance, 1),
        climb=round(ascent, 1),
        descent=round(descent, 1),
        grade=round((ascent - descent) * 100 / distance, 1),
    )
    if len(z) > 64:
        z = np.interp(np.linspace(0, len(z) - 1, 64), np.arange(len(z)), z)
    stats["profile"] = np.rint(z).astype(int).tolist()
    if 0 < (p.get("stat_avg_time") or 0) <= 1e8:
        stats["seconds"] = round(p["stat_avg_time"])
    return stats


def read_offline(source, kind, regions, palette, exceptions, supplement):
    seen = set()
    for p, g in geojson(source, kind):
        sid = str(p["id"])
        if sid in seen or not 0 < int(sid) < 20_000_000:
            raise ValueError("Invalid or duplicate Offline Maps ID")
        seen.add(sid)
        if g["type"] != "LineString":
            raise ValueError("Expected a trail line")
        line = shapely.remove_repeated_points(shapely.LineString(g["coordinates"]))
        name = clean(p["title"])
        if not valid_area(line) or not line.is_valid or not line.length:
            exceptions.append(
                (kind, sid, name, "Out of area" if not valid_area(line) else "Zero length")
            )
            continue
        line = shapely.transform(line, TO_METRES.transform, interleaved=False)
        length = round(line.length, 3)
        route = kind == "routes"
        status = [
            flag.replace("_", " ")
            for flag in ("closed", "planned", "restricted_access", "hidden")
            if p.get(flag)
        ]
        layer = (
            "routes"
            if route
            else "restricted"
            if status
            else "fsr"
            if any(k in name.casefold() for k in base.ACCESS_NAMES)
            else "offline"
        )
        detail = provider_stats(p, length)
        for key in ("area", "surface", "direction", "description", "tags", "report"):
            if key in supplement.get(sid, {}) and not route:
                detail[key] = supplement[sid][key]
        if status:
            detail["description"] = (
                "Offline snapshot: " + ", ".join(status) + ". Check current access."
            )
        city = regions.get(int(p.get("index_city") or 0), "")
        area = regions.get(int(p.get("rid") or 0), "")
        if city and area and city != area and (not route):
            detail.setdefault("area", area)
        activities = ", ".join(v for k, v in base.ACTIVITIES.items() if p.get("act_" + k))
        props = dict(
            source_label="Trailforks",
            quality_label="Offline route" if route else "Offline track",
            difficulty=base.difficulty_label("trailforks_api", str(p["difficulty"]), palette),
            activities=activities,
            length_m=length,
        )
        fid = (ROUTE_ID if route else TRAIL_ID) + int(sid)
        yield PathRecord(
            fid,
            layer,
            "route" if route else "offline",
            sid,
            name,
            line,
            props,
            detail,
            city or area,
            2 if status else 0,
        )


def cached_terrain(cache, fid, line, length):
    original = cache.get(fid)
    # Never reuse a supplied track profile as terrain for another source.
    if not original or original[13].get("terrain") not in ("cop30", "cop30-parts"):
        return {}
    if abs(original[11] - length) > 0.005:
        raise ValueError("Base terrain length mismatch")
    bounds = shapely.transform(line, TO_WORLD.transform, interleaved=False).bounds
    if max(abs(v - o) for v, o in zip(bounds, original[3:7], strict=True)) > 1e-6:
        raise ValueError("Base terrain location mismatch")
    return {
        k: v
        for k, v in original[13].items()
        if k in ("climb", "descent", "terrain", "profile", "grade")
    }


def read_old(db, offline, providers, palette, cache):
    # RAW identities include aliases the older primary-only export did not
    # draw. Suppress every matched ID, not just the primary one.
    identities = defaultdict(list)
    for (
        gid,
        sid,
        name,
        diff,
        act,
        region,
    ) in db.execute("""SELECT geometry_id,source_id,name,difficulty,activities,region
      FROM trail_identities WHERE source in ('trailforks_api','trailforks_mvt') ORDER BY source_id"""):
        if sid not in offline:
            identities[gid].append((sid, name, diff, act, region))
    for fid, gid, src, sid, name, quality, blob, diff, act, length, region, review in db.execute(
        base.ROWS, (True,)
    ):
        if src.startswith("trailforks"):
            if not identities[gid]:
                continue
            if sid in offline:
                sid, name, diff, act, region = identities[gid][0]
            if src == "trailforks_api":
                raise ValueError("Unexpected unmatched API track")
        layer = base.category(src, sid, review, True, name)
        if layer == "fsr" and src != "bc_data":
            layer = base.PRIVATE[src]
        line = shapely.from_wkb(base.wkb(blob))
        detail = cached_terrain(cache, fid, line, length)
        props = dict(
            source_label=providers[sid.partition("/")[0]]
            if src == "bc_data"
            else base.PRIVATE_PROVIDERS[src],
            difficulty=base.difficulty_label(src, diff, palette),
            activities=base.activities_label(act),
            length_m=length,
            quality_label=base.QUALITY_LABELS[quality],
        )
        yield PathRecord(
            fid, layer, src, sid, name or "", line, props, detail, region or "", PRIORITY[layer]
        )


def osm_layer(tags):
    if tags.get("category") != "trail-like" or any(
        tags.get(field) in ("private", "no") for field in ("foot", "access")
    ):
        return None
    highway = tags["highway"]
    if highway in ("path", "track", "bridleway"):
        return "osm-paths"
    if highway in ("footway", "cycleway", "pedestrian", "steps"):
        return "osm-links"
    return None


def read_osm(source, db, cache):
    # Some OSM lines share a geometry with another provider. Look up the OSM
    # identity and original tags even when it is not the primary identity.
    tags = {}
    for name in ("OSM-Cranbrook-Hill-highways.geojson", "OSM-highways-near-checks.geojson"):
        with (source / "source" / name).open("rb") as f:
            for props in ijson.items(f, "features.item.properties"):
                tags[name, props["osm_id"]] = props
    for fid, sid, ref, blob, length in db.execute("""
        SELECT g.fid,i.source_id,i.raw_source_ref,g.geom,g.length_m
        FROM trail_identities i JOIN trail_geometries g USING(geometry_id)
        WHERE i.source='osm' ORDER BY g.fid"""):
        p = tags[ref, sid]
        layer = osm_layer(p)
        if not layer:
            continue
        line = shapely.from_wkb(base.wkb(blob))
        detail = cached_terrain(cache, fid, line, length)
        kind = p["highway"].capitalize()
        surface = clean(p.get("surface")).replace("_", " ")
        detail["surface"] = kind + (" · " + surface if surface else "")
        props = dict(
            source_label="OpenStreetMap",
            quality_label=kind,
            difficulty="",
            activities="",
            length_m=length,
        )
        yield PathRecord(fid, layer, "osm", sid, clean(p.get("name")), line, props, detail, "", 0)


def load(source, db, cache, extras, kind="trails"):
    if kind == "osm":
        return list(read_osm(source, db, cache)), []
    palette, _ = base.local_styles(source)
    with closing(
        sqlite3.connect(
            (source / "extract/offline/Trailforks-BC-offline.sqlite").resolve().as_uri()
            + "?mode=ro&immutable=1",
            uri=True,
        )
    ) as offline:
        offline.execute("PRAGMA trusted_schema=OFF")
        regions = {
            int(i): clean(n)
            for i, n in offline.execute("select id,title from regions_info where downloadrid=3002")
        }
    exceptions = []
    dataset = "routes" if kind == "routes" else "trails"
    rows = list(read_offline(source, dataset, regions, palette, exceptions, extras))
    if kind == "trailforks":
        rows = [r for r in rows if r.layer == "offline" and r.props["difficulty"] != "Chair lift"]
    print(
        "Offline input",
        kind,
        len(rows),
        len(exceptions),
        "flagged, DEM needed",
        sum("climb" not in r.detail for r in rows),
        flush=True,
    )
    if kind == "trails":
        _, providers = base.read_register(source / "source/Sources.csv", True)
        ids = {r.sid for r in rows}
        rows.extend(read_old(db, ids, providers, palette, cache))
    return rows, exceptions


def merge_names(rows, duplicates):
    aliases = defaultdict(set)
    owners = defaultdict(set)
    for r in rows:
        if r.fid not in duplicates:
            continue
        keep = duplicates[r.fid]
        if r.name and r.name.casefold() != keep.name.casefold():
            aliases[keep.fid].add(clean(r.name))
        owners[keep.fid].add(r.props["source_label"])
        if r.source == keep.source == "offline":
            activities = set(
                filter(None, (r.props["activities"] + ", " + keep.props["activities"]).split(", "))
            )
            keep.props["activities"] = ", ".join(sorted(activities))
    for r in rows:
        if r.fid in aliases:
            text = r.detail.get("tags", "")
            for alias in sorted(aliases[r.fid]):
                candidate = ", ".join(filter(None, [text, alias]))
                if len(candidate) <= 590:
                    text = candidate
            if text:
                r.detail["tags"] = text
        if r.fid in owners:
            extra = sorted(owners[r.fid] - {r.props["source_label"]})
            if extra:
                r.props["source_label"] += " + " + " + ".join(extra)


def save_map(
    source,
    db,
    rows,
    duplicates,
    tmp,
    target,
    dem_cache,
    fetch,
    kind,
    exceptions,
    alternate,
    *,
    osm_edition=None,
):
    from bc_trails_dem import profiles

    if kind == "osm":
        attribution = (
            "© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright"
        )
    elif kind == "trailforks":
        attribution = "Trailforks https://www.trailforks.com/about/data/"
    else:
        attribution, _ = base.read_register(source / "source/Sources.csv", True)
    attribution += (
        " Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence "
        "and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. "
        "The organisations in charge of the Copernicus programme by law or by delegation do not incur "
        "any liability for any use of the Copernicus WorldDEM-30."
    )
    palette = list(base.local_styles(source)[0].values()) if kind != "osm" else []
    merge_names(rows, duplicates)
    kept = [r for r in rows if r.fid not in duplicates]
    missing = [(r.fid, r.line, r.line.length) for r in kept if "climb" not in r.detail]
    terrain = profiles(missing, dem_cache, fetch)
    legend = {
        k: v
        for k, v in base.LAYERS.items()
        if k not in ("starts", "fsr", "fsr-review", "trailforks-exact")
    }
    legend.update(
        {
            "osm": ("OSM overview", "#607790", False),
            "trailforks-overview": ("Additional overviews", "#607790", False),
            "offline": (
                "Trailforks trails" if kind == "trailforks" else "BC offline trails",
                "#168352",
                True,
            ),
            "osm-paths": ("Paths and tracks", "#168352", True),
            "osm-links": ("Footways, cycleways and steps", "#607790", False),
            "alternatives": ("Possible overlaps", "#926B9D", False),
            "restricted": ("Closed / restricted / planned", "#bb5445", False),
            "fsr": base.LAYERS["fsr"],
            "fsr-review": base.LAYERS["fsr-review"],
            "starts": ("Provider start checks", "#2D55A0", False),
            "routes": ("Offline routes", "#168352", True),
            "places": ("Places", "#d96421", False),
            "parking": ("Parking", "#159FD5", True),
        }
    )
    if osm_edition:
        legend = osm_edition.legend
    ids = defaultdict(set)
    extents = []
    stats = Counter()
    with (tmp / "lines.geojson").open("w") as dst, (tmp / "index.ndjson").open("wb") as index:

        def emit(fid, layer, geom, props, region, detail):
            ids[layer].add(fid)
            bounds = geom.bounds
            extents.append(bounds)
            props.update(layer_label=legend[layer][0], layer_id=layer, region=region)
            base.write_index_row(index, fid, layer, props, bounds, region, detail)
            if detail:
                props["trail"] = json.dumps(
                    detail, separators=(",", ":"), allow_nan=False, ensure_ascii=False
                )
            feature = dict(type="Feature", id=fid, tippecanoe=dict(layer=layer), properties=props)
            dst.write(
                json.dumps(feature, ensure_ascii=False, allow_nan=False)[:-1]
                + ',"geometry":'
                + shapely.to_geojson(geom)
                + "}\n"
            )

        for r in kept:
            line = shapely.transform(r.line, TO_WORLD.transform, interleaved=False)
            props = dict(r.props, source=r.source, source_id=r.sid, name=clean(r.name))
            centre = shapely.line_interpolate_point(line, 0.5, normalized=True)
            trail = dict(r.detail, at=[round(centre.x, 2), round(centre.y, 2)])
            if "climb" not in trail:
                trail.update(terrain[r.fid])
            if r.layer in ("fsr", "fsr-review"):
                trail["route"] = "Access road"
            elif props["difficulty"] == "Chair lift":
                trail["route"] = "Chair lift"
            else:
                props["hike_m2"] = (trail.get("distance") or props["length_m"]) * trail["climb"]
            stats[trail.get("terrain", "supplied")] += 1
            stats["charts"] += int("profile" in trail)
            stats["hiking"] += int("hike_m2" in props)
            emit(
                r.fid,
                "alternatives" if r.fid in alternate else r.layer,
                line,
                props,
                clean(r.region),
                trail,
            )
        if kind == "trails":
            for fid, props, point in base.start_checks(db, TO_WORLD, POINT_ID):
                emit(fid, "starts", point, props, props["region"], None)
        if kind in ("trails", "trailforks", "routes"):
            with closing(sqlite3.connect(
                (source / "extract/offline/Trailforks-BC-offline.sqlite").resolve().as_uri()
                + "?mode=ro&immutable=1", uri=True,
            )) as offline:
                offline.execute("PRAGMA trusted_schema=OFF")
                regions = {int(i): clean(n) for i, n in offline.execute(
                    "select id,title from regions_info where downloadrid=3002"
                )}
            seen = set()
            for i, (p, g) in enumerate(geojson(source, "places"), 1):
                # Category 2 is parking, including named lots without "parking" in the title.
                parking = p["type"] == "poi" and p["catid"] == 2 and p["featureonmap"] == 1
                if not parking and kind != "routes":
                    continue
                pt = shapely.Point(g["coordinates"])
                name = clean(p["title"]) or ("Parking" if parking else "Place")
                key = (parking, "" if parking else name, pt.x, pt.y)
                if not valid_area(pt) or key in seen:
                    exceptions.append(
                        (
                            "places",
                            p["key"],
                            name,
                            "Out of area" if not valid_area(pt) else "Identical place",
                        )
                    )
                    continue
                seen.add(key)
                props = dict(
                    name=name,
                    source_label="Trailforks",
                    source_id=str(p["id"]),
                    quality_label="Parking" if parking else "Offline place",
                    difficulty="",
                    activities="",
                    length_m=0,
                )
                if parking:
                    # Retain the point before zoom-dependent vector tile quantisation.
                    props.update(longitude=pt.x, latitude=pt.y)
                    emit(60_000_000 + int(p["id"]), "parking", pt, props,
                         regions.get(p["rid"], ""), None)
                else:
                    emit(POINT_ID + i, "places", pt, props, "", None)
    print("Saved profiles", stats, "Index bytes", (tmp / "index.ndjson").stat().st_size, flush=True)
    bounds = np.asarray(extents)
    bounds = [float(v) for v in (*bounds[:, :2].min(axis=0), *bounds[:, 2:].max(axis=0))]
    layers = []
    for key, (label, color, visible) in legend.items():
        if key not in ids:
            continue
        point = key in ("starts", "places", "parking")
        layer = dict(
            id=key,
            label=label,
            color=color,
            count=len(ids[key]),
            visible=visible,
            geometry="point" if point else "line",
        )
        if key in ("osm", "trailforks-overview", "fsr", "fsr-review", "restricted", "alternatives"):
            layer["dashed"] = True
        if not point and key not in ("fsr", "fsr-review"):
            layer["hiking"] = True
            if palette and key in ("offline", "trailforks-overview", "restricted", "routes"):
                layer["palette"] = palette
        layers.append(layer)
    title = "BC Trails · Offline Maps" if kind == "trails" else "BC Routes & Places"
    description = (
        "Private review only. Do not redistribute. BC region 3002, 14 Dec 2026. "
        + (
            "Offline trails with government context. Possible overlaps preserves close government alternatives. Extra overviews are generalized. Access roads are inferred by name. Provider points are comparison checks. Archive and historic routes may be decades old. "
            if kind == "trails"
            else "Longer itineraries can share trails. Places start hidden. "
        )
        + "Includes 30 m surface model estimates where needed. The map can include unsanctioned trails. Check current access, closures and conditions independently."
    )
    if kind == "osm":
        title = "OSM · Trail sample"
        description = (
            "OpenStreetMap sample from Cranbrook Hill and around 111 trail starts, December 2026. "
            "Coverage is partial. Paths and tracks are visible. Other links are optional. "
            "Elevations are surface model estimates. Check access and current conditions."
        )
    elif kind == "trailforks":
        title = "Trailforks · BC trails"
        description = (
            "Private review only. Do not redistribute. BC Offline Maps trails, 14 Dec 2026. "
            "Excludes lifts, named access roads and tracks flagged closed, planned, hidden or restricted. "
            "May include unsanctioned trails. Some profiles use estimated terrain. Check access and current conditions."
        )
    if "parking" in ids:
        description += " Includes mapped parking locations. Check posted restrictions."
    if osm_edition:
        title = osm_edition.title
        description = osm_edition.description
    manifest = dict(
        format="pgmaps-minimap-v2",
        id="bc-offline-" + (osm_edition.slug if osm_edition else kind),
        revision=REVISIONS[kind],
        title=title,
        description=description,
        attribution=attribution,
        bounds=bounds,
        layers=layers,
    )
    base.package_map(
        tmp,
        target,
        manifest,
        ids,
        ("--maximum-tile-bytes=1750000",),
        max_zoom=osm_edition.zoom if osm_edition else base.MAX_ZOOM,
        detail=(32 - osm_edition.zoom) if osm_edition else 16,
    )
    return dict(counts={k: len(v) for k, v in ids.items()}, profiles=stats)


def match_routes(rows):
    # Routes are itineraries. Never conflate one with its constituent trails.
    kept = {}
    dup = {}
    for r in rows:
        signature = shapely.normalize(r.line).wkb
        if signature in kept:
            dup[r.fid] = kept[signature]
        else:
            kept[signature] = r
    return dup


def terrain_cache(path, gpkg):
    if not path:
        return {}
    # Optimisation for the known December snapshot only. New datasets should
    # resample via the public DEM cache, even if feature IDs happen to match.
    for src, digest in (
        (path, "00eaa52eb36cc2286b378f874b677954e919cef1a436a2e3a17d3ba5b10c0db6"),
        (gpkg, "cf9b41d5bc8f0846d07267e17e7f97faa1be70f44363f1e67a92a3ab1fe1b8f9"),
    ):
        with src.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise ValueError("Unrecognised terrain snapshot. Omit --terrain-base to resample.")
    with zipfile.ZipFile(path) as z:
        return {r[0]: r for r in map(json.loads, z.open("index.ndjson")) if len(r) == 14}


def write_csv(z, name, header, rows):
    def safe(v):
        if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")):
            return "'" + v
        return v

    with (
        z.open(name, "w") as stream,
        io.TextIOWrapper(stream, encoding="utf-8-sig", newline="") as text,
    ):
        writer = csv.writer(text)
        writer.writerow(header.split())
        writer.writerows([safe(v) for v in row] for row in rows)


def audit_files(z, db, rows, duplicates, audit, alternate, exceptions, routes, route_dup, stats):
    byfid = {r.fid: r for r in rows}
    offline = {r.sid: r for r in rows if r.source == "offline"}
    if len(byfid) != len(rows):
        raise ValueError("Feature ID collision")
    counts = Counter()

    def crosswalk():
        for fid, primary, sid, src, other, name in db.execute("""
            SELECT g.fid,g.primary_source,g.primary_source_id,i.source,i.source_id,i.name
            FROM trail_geometries g JOIN trail_identities i USING (geometry_id)
            ORDER BY g.fid,i.source,i.source_id"""):
            # An OSM alias can also be attached to a replaced API geometry.
            r = offline.get(other) if src.startswith("trailforks") else None
            if src.startswith("trailforks"):
                counts["replaced_ids" if r else "additional_ids"] += 1
            if r is None:
                r = byfid.get(fid)
                if r is None and primary.startswith("trailforks"):
                    r = offline[sid]
            keep = duplicates.get(r.fid, r)
            yield src, other, clean(name), fid, keep.fid, keep.source, keep.sid, keep.name

    write_csv(
        z,
        "original-identities.csv",
        "source id name original_fid map_fid kept_source kept_id kept_name",
        crosswalk(),
    )
    write_csv(
        z,
        "offline-identities.csv",
        "type id name map_fid kept_id kept_name",
        (
            (r.source, r.sid, r.name, k.fid, k.sid, k.name)
            for group, dup in ((offline.values(), duplicates), (routes, route_dup))
            for r in group
            for k in [dup.get(r.fid, r)]
        ),
    )
    write_csv(z, "exceptions.csv", "type id name reason", exceptions)
    header = "source id name original_layer fid length_m other_source other_id other_name other_layer other_fid other_length_m reason coverage_pct other_coverage_pct max_median_m max_gap_m"

    def pair(p):
        a, b, reason, x, y, m, w = p
        return (
            a.source,
            a.sid,
            a.name,
            a.layer,
            a.fid,
            round(a.line.length, 1),
            b.source,
            b.sid,
            b.name,
            b.layer,
            b.fid,
            round(b.line.length, 1),
            reason,
            round(x * 100, 2),
            round(y * 100, 2),
            round(m, 2),
            round(w, 2),
        )

    merges = [p for p in audit if p[2] != "review"]
    review = [p for p in audit if p[2] == "review" and p[0].fid not in duplicates]
    if {p[0].fid for p in merges} != set(duplicates) or any(
        r.fid in duplicates for r in duplicates.values()
    ):
        raise ValueError("Missing or chained merge")
    write_csv(z, "merges.csv", header, map(pair, merges))
    write_csv(
        z,
        "possible-overlaps.csv",
        header,
        (pair(p) for p in review if alternate.get(p[0].fid) is p[1]),
    )
    write_csv(
        z, "review.csv", header, map(pair, sorted(review, key=lambda p: (-min(p[3:5]), p[5])))
    )
    counts.update(
        dict(
            offline_valid=len(offline),
            new_valid=len(offline) - counts["replaced_ids"],
            merged_lines=len(duplicates),
            gov_to_offline=sum(
                a.source == "bc_data" and b.source == "offline" for a, b, *_ in merges
            ),
            gov_to_gov=sum(a.source == b.source == "bc_data" for a, b, *_ in merges),
            gov_offline_close_pairs=sum(
                a.source == "bc_data" and b.source == "offline" and min(x, y) >= 0.9
                for a, b, _, x, y, *_ in review
            ),
            possible_overlaps=len(alternate),
            review_pairs=len(review),
            routes_merged=len(route_dup),
        )
    )
    stats["audit"] = counts
    z.writestr("counts.json", json.dumps(stats, indent=2))
    z.writestr(
        "README.txt",
        """BC Trails · Private comparison for PGMaps
Original identities links the consolidated GeoPackage to the new map. Offline identities links valid Offline Maps trails and routes to their displayed IDs. Exceptions lists excluded records.
In merges.csv the first record was suppressed and the other record kept. Original source files are unchanged.
Review pairs are candidates, not confirmed duplicates. A line can appear more than once. Possible overlaps is the subset used for the optional layer. Its first record remains available but starts hidden. Other layers marked for review, restricted, historic or generalized also start hidden.
Distances are approximate BC Albers metres sampled along each part at intervals of at most 10 m. Coverage is the percentage of samples within 12 m of the other line in each direction. Max median is the larger of the two median distances. Max gap can be large where a shorter section was contained in a longer line.
Routes are separate. Heights and effort are estimates. Offline data and access flags reflect a snapshot. No basemap tiles or live trail conditions are included.
""",
    )
    print("Audit", counts, flush=True)


def build(args):
    source = args.source.resolve()
    gpkg = source / "data/trails_deduped.gpkg"
    args.output.mkdir(parents=True, exist_ok=True)
    extras = (
        {}
        if args.source_only == "osm"
        else {sid: d for (_, sid), d in base.trail_details(source, args.trail_details).items()}
    )
    cache = {} if args.source_only == "trailforks" else terrain_cache(args.terrain_base, gpkg)
    with (
        closing(sqlite3.connect(gpkg.as_uri() + "?mode=ro&immutable=1", uri=True)) as db,
        tempfile.TemporaryDirectory(dir=args.work_dir) as directory,
    ):
        db.execute("PRAGMA trusted_schema=OFF")
        rows, exceptions = load(source, db, cache, extras, args.source_only or "trails")
        cache.clear()
        if args.source_only:
            kind = args.source_only
            if not rows:
                raise ValueError("No usable lines for " + kind)
            if kind == "trailforks":
                duplicates, _ = deduplicate(rows)
                name = "BC-Trails-Trailforks"
            else:
                duplicates = {}
                name = "BC-Trails-OSM-sample"
            result = save_map(
                source,
                db,
                rows,
                duplicates,
                Path(directory),
                args.output / (name + ".pgmaps.zip"),
                args.dem_cache,
                args.fetch_dem,
                kind,
                exceptions,
                {},
            )
            print(result)
            return
        dup, audit = deduplicate(rows)
        visible = {"offline", "fsr"} | {
            k for k, v in base.LAYERS.items() if v[2] and k not in ("osm", "trailforks-overview")
        }
        alternate = alternatives(audit, dup, visible)
        print("Government alternatives", len(alternate), flush=True)
        routes, skipped = load(source, db, {}, {}, "routes")
        route_dup = match_routes(routes)
        exceptions.extend(skipped)
        stats = {}
        for kind, name, records, suppress, hide in [
            ("trails", "BC-Trails-Offline", rows, dup, alternate),
            ("routes", "BC-Routes-Places", routes, route_dup, {}),
        ]:
            tmp = Path(directory) / kind
            tmp.mkdir()
            stats[kind] = save_map(
                source,
                db,
                records,
                suppress,
                tmp,
                args.output / (name + ".pgmaps.zip"),
                args.dem_cache,
                args.fetch_dem,
                kind,
                exceptions,
                hide,
            )
        with tempfile.NamedTemporaryFile(dir=args.output, delete=False) as f:
            path = Path(f.name)
        try:
            with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as z:
                audit_files(
                    z, db, rows, dup, audit, alternate, exceptions, routes, route_dup, stats
                )
            os.replace(path, args.output / "BC-Trails-audit.zip")
        finally:
            path.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--dem-cache", type=Path, required=True)
    parser.add_argument("--fetch-dem", action="store_true")
    parser.add_argument(
        "--terrain-base", type=Path, help="Reuse the verified 14 December local terrain ZIP"
    )
    parser.add_argument("--trail-details", type=Path)
    parser.add_argument(
        "--source-only",
        choices=("trailforks", "osm"),
        help="Build one independent map before cross-source matching",
    )
    parser.add_argument("--work-dir", type=Path)
    build(parser.parse_args())
