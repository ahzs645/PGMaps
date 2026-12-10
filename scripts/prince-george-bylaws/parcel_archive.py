#!/usr/bin/env python3
"""Store reproducible City parcel and zoning observations for PGMaps date comparison."""
import argparse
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


def append_observation(directory, parcels, zones, parcel_source, zoning_source, observed_at):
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
    if entries and observed_at < entries[-1]["observedAt"]:
        raise ValueError("Append observations in chronological order")
    if entries and identity == [entries[-1][kind]["hash"] for kind in blobs]:
        return None
    if entries and observed_at == entries[-1]["observedAt"]:
        raise ValueError("An observation with this timestamp already exists")

    layers = directory / "layers"
    layers.mkdir(parents=True, exist_ok=True)
    for raw, metadata in blobs.values():
        file = layers / (metadata["hash"] + ".geojson.gz")
        if not file.exists():
            file.write_bytes(gzip.compress(raw, mtime=0))

    entry = {"observedAt": observed_at, **{kind: metadata for kind, (_, metadata) in blobs.items()}}
    entries.append(entry)
    temporary = manifest.with_suffix(".tmp")
    temporary.write_bytes(encoded(index) + b"\n")
    temporary.replace(manifest)
    return entry


def main():
    from refresh_parcel_audits import CADASTRE, ZONING
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("parcels", type=Path)
    parser.add_argument("zoning", type=Path)
    parser.add_argument("--observed-at", required=True)
    parser.add_argument("--parcels-observed-at")
    parser.add_argument("--zoning-observed-at")
    args = parser.parse_args()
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
