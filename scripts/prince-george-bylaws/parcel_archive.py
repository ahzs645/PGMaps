#!/usr/bin/env python3
"""Store reproducible City parcel and zoning observations for PGMaps date comparison."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path

import shapely
from shapely.geometry import mapping, shape


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def normalized_layer(features, kind):
    fields = ("ParcelID", "LegalPlanID") if kind == "parcels" else ("ZONECODE",)
    output = []
    for feature in features:
        if not feature.get("geometry") or feature["geometry"]["type"] not in ("Polygon", "MultiPolygon"):
            raise ValueError(f"Missing {kind} polygon in City observation")
        geometry = shapely.normalize(shapely.force_2d(shape(feature["geometry"])))
        props = feature["properties"]
        output.append(encoded({
            "type": "Feature",
            "geometry": mapping(geometry),
            "properties": {key: props.get(key) for key in fields},
        }))
    if not output:
        raise ValueError(f"Empty City {kind} observation")
    return b'{"type":"FeatureCollection","features":[' + b",".join(sorted(output)) + b"]}\n"


def append_observation(directory, parcels, zones, parcel_source, zoning_source, observed_at, *, backfill=False):
    stamp = datetime.fromisoformat(observed_at.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Observation time must include a time zone")
    observed_at = stamp.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    manifest = directory / "index.json"
    index = json.loads(manifest.read_text()) if manifest.exists() else {"version": 1, "snapshots": []}
    if index["version"] != 1:
        raise ValueError("Unsupported parcel archive format")

    blobs = {}
    for kind, features, source in (("parcels", parcels, parcel_source), ("zoning", zones, zoning_source)):
        raw = normalized_layer(features, kind)
        digest = sha256(raw).hexdigest()
        blobs[kind] = (raw, {"hash": digest, "count": len(features), "source": source})

    entries = index["snapshots"]
    identity = [metadata["hash"] for _, metadata in blobs.values()]
    if entries and observed_at < entries[-1]["observedAt"] and not backfill:
        raise ValueError("Append observations in chronological order")
    for entry in entries:
        if entry["observedAt"] == observed_at:
            if identity == [entry[kind]["hash"] for kind in blobs]:
                return None
            raise ValueError("An observation with this timestamp already exists")
    previous = next((entry for entry in reversed(entries) if entry["observedAt"] < observed_at), None)
    if previous and identity == [previous[kind]["hash"] for kind in blobs]:
        return None

    layers = directory / "layers"
    layers.mkdir(parents=True, exist_ok=True)
    for raw, metadata in blobs.values():
        file = layers / (metadata["hash"] + ".geojson.gz")
        if not file.exists():
            file.write_bytes(gzip.compress(raw, mtime=0))

    entry = {"observedAt": observed_at, **{kind: metadata for kind, (_, metadata) in blobs.items()}}
    entries.append(entry)
    entries.sort(key=lambda row: row["observedAt"])
    temporary = manifest.with_suffix(".tmp")
    temporary.write_bytes(encoded(index) + b"\n")
    temporary.replace(manifest)
    return entry


def main():
    from refresh_parcel_audits import CADASTRE, ZONING, query_layer
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("parcels", type=Path, nargs="?")
    parser.add_argument("zoning", type=Path, nargs="?")
    parser.add_argument("--city-history", action="store_true", help="Query the City archive at the stated historic moment")
    parser.add_argument("--observed-at", required=True)
    parser.add_argument("--parcels-observed-at")
    parser.add_argument("--zoning-observed-at")
    args = parser.parse_args()
    if args.city_history:
        if args.parcels or args.zoning or args.parcels_observed_at or args.zoning_observed_at:
            parser.error("Use only --observed-at with --city-history")
        moment = datetime.fromisoformat(args.observed_at.replace("Z", "+00:00"))
        if moment.tzinfo is None or moment >= datetime.now(timezone.utc):
            parser.error("A historic City query needs a past timestamp and time zone")
        with ThreadPoolExecutor(2) as pool:
            parcel_result = pool.submit(query_layer, CADASTRE, "ParcelID,LegalPlanID", moment)
            zone_result = pool.submit(query_layer, ZONING, "ZONECODE", moment)
            parcels, parcel_source = parcel_result.result()
            zones, zone_source = zone_result.result()
        for source in (parcel_source, zone_source):
            source["observedAt"] = args.observed_at
            source["retrievedAt"] = datetime.now(timezone.utc).isoformat()
        entry = append_observation(args.archive, parcels, zones, parcel_source, zone_source, args.observed_at, backfill=True)
        print(f"Archived City layers as of {entry['observedAt']}" if entry else "Archive layers unchanged")
        return
    if not args.parcels or not args.zoning:
        parser.error("Provide both archived GeoJSON files or use --city-history")
    entry = append_observation(
        args.archive,
        json.loads(args.parcels.read_text())["features"],
        json.loads(args.zoning.read_text())["features"],
        {"url": CADASTRE, "observedAt": args.parcels_observed_at or args.observed_at,
         "inputSha256": sha256(args.parcels.read_bytes()).hexdigest()},
        {"url": ZONING, "observedAt": args.zoning_observed_at or args.observed_at,
         "inputSha256": sha256(args.zoning.read_bytes()).hexdigest()},
        args.observed_at,
    )
    print(f"Archived {entry['observedAt']}" if entry else "Archive layers unchanged")


if __name__ == "__main__":
    main()
