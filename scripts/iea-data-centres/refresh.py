#!/usr/bin/env python3
"""Refresh the PGMaps IEA data centre project. Python 3.10+, standard library only."""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zlib
from collections import Counter
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

PAGE = "https://www.iea.org/data-and-statistics/data-tools/energy-and-ai-observatory?tab=Data+centre+map"
BLOB = "https://iea.blob.core.windows.net/scripts/ai-observatory/ai-observatory.js"
# Azure's Data Lake API reads the same public object in the IEA storage account.
DFS = BLOB.replace(".blob.", ".dfs.")
ORIGIN = "http://localhost:3000"
OUTPUT = Path(__file__).resolve().parents[2] / "public/data/projects/iea-data-centres"
ITU = ("https://bbmaps.itu.int/geoserver/itu-geocatalogue/wfs?service=WFS&version=1.0.0"
       "&request=GetFeature&typeName=itu-geocatalogue:trx_geocatalogue&outputFormat=application/json"
       "&srsName=EPSG:4326&CQL_FILTER=type_inf%3D%27Fibre%20Operational%27&propertyName=geom,uid")
# The CABLE snapshot cited by IEA. Geometry and status must use the same revision.
CABLE = "https://raw.githubusercontent.com/hasan-soliman/CABLE/380d2c7ac0fc5c46c522003a2ab1a69b513289ca/web/public/api/v3/"
ROUTES = CABLE + "cable/cable-geo.json"
ACTIVE = CABLE + "status/in-service.json"
GRID_TILE = "https://openinframap.org/tiles/1/0/0.pbf"
LIMIT = 24 * 1024 * 1024
CATEGORIES = {"greater": "Operating >500 MW", "less": "Operating <500 MW", "greater2026": "Planned >500 MW"}
FIELDS = ("hub_name", "type", "longitude", "latitude", "value", "market")


def compact(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def number(n):
    return type(n) in (float, int) and math.isfinite(n)


def validate(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("No hub records")
    clean = []
    for i, row in enumerate(rows, 1):
        if not isinstance(row, dict) or not all(k in row for k in FIELDS):
            raise ValueError(f"Record {i} has missing fields")
        if not all(isinstance(row[k], str) and row[k].strip() for k in ("hub_name", "market", "type")):
            raise ValueError(f"Record {i} has invalid labels")
        if row["type"] not in CATEGORIES:
            raise ValueError(f"Unrecognised hub type at record {i}. Check the IEA legend before updating the mapping.")
        for k, limit in (("longitude", 180), ("latitude", 90)):
            if not number(row[k]) or abs(row[k]) > limit:
                raise ValueError(f"Bad {k} at record {i}")
        mw = row["value"]
        if mw is not None and (not number(mw) or mw < 0):
            raise ValueError(f"Bad MW value at record {i}")
        clean.append({k: row[k] for k in FIELDS})
    # Positions and names can coincide across different records.
    return clean


def extract(script):
    """Read only JSON literals. Never execute the downloaded JavaScript."""
    decoder = json.JSONDecoder()
    candidates = []
    # IEA bundles the records as JSON.parse(`[...]`). A build may use an
    # unescaped array or a quoted JSON string instead of a template string.
    for match in re.finditer(r'\[\s*\{\s*"', script):
        if '"hub_name"' not in script[match.start():match.start() + 500]:
            continue
        try:
            value, end = decoder.raw_decode(script, match.start())
        except ValueError:
            continue
        if isinstance(value[0], dict) and "hub_name" in value[0]:
            candidates.append((value, len(script[match.start():end].encode("utf-8"))))
    for match in re.finditer(r'JSON\.parse\(\s*(?="\[)', script):
        try:
            raw, _ = decoder.raw_decode(script, match.end())
            if '"hub_name"' in raw[:500]:
                candidates.append((json.loads(raw), len(raw.encode("utf-8"))))
        except ValueError:
            continue
    if len(candidates) != 1:
        raise ValueError(f"Expected one hub array, found {len(candidates)}. Review the source format.")
    rows, size = candidates[0]
    return validate(rows), size


def request(url, origin, etag=None, probe=False):
    headers = {"User-Agent": "DataCentreMap/1.0", "Origin": origin, "Accept-Encoding": "identity"}
    if etag:
        headers["If-None-Match"] = etag
    if probe:
        headers["Range"] = "bytes=0-0"
    try:
        response = urlopen(Request(url, headers=headers), timeout=35)
    except HTTPError as error:
        if error.code != 304:
            raise
        error.close()
        return None
    with response:
        if response.status not in ([200, 206] if probe else [200]):
            raise ValueError(f"Unexpected HTTP status {response.status}")
        body = response.read(1 if probe else LIMIT + 1)
        if len(body) > LIMIT:
            raise ValueError("Response exceeds 24 MiB limit")
        return response.status, response.headers, body


def probe(origin):
    """Check simple, non-credentialed GET access. A network error is inconclusive."""
    ok = False
    for url in (PAGE, BLOB, DFS, ITU, ROUTES, GRID_TILE):
        print(url)
        for source in dict.fromkeys([origin, "https://www.iea.org"] if url in (PAGE, BLOB, DFS) else [origin]):
            try:
                status, headers, _ = request(url, source, probe=True)
            except (OSError, HTTPException, ValueError) as exc:
                print(f"  Unreachable here ({exc}). CORS unknown.")
                break
            allow = headers.get("Access-Control-Allow-Origin")
            permitted = "allowed" if allow in (source, "*") else "blocked by CORS"
            print(f"  {source}  HTTP {status}  Access-Control-Allow-Origin: {allow or '(absent)'}  {permitted}")
            ok |= url in (BLOB, DFS)
    return 0 if ok else 1


def summary(snapshot):
    rows = snapshot["hubs"]
    meta = snapshot["meta"]
    counts = Counter(r["type"] for r in rows)
    markets = len({r["market"] for r in rows})
    print(f"{len(rows)} records in {markets} markets. " + ", ".join(f"{name}: {counts[k]}" for k, name in CATEGORIES.items()))
    print(f"Module {meta['moduleBytes']:,} bytes | embedded hub JSON {meta['hubBytes']:,} bytes | local snapshot {len(compact(snapshot)):,} bytes")
    print(f"Source last modified: {meta.get('lastModified') or 'unknown'}")
    if meta.get("origin"):
        print(f"GET from {meta['origin']} on {urlsplit(meta['url']).hostname} | Access-Control-Allow-Origin: {meta.get('allowOrigin') or '(absent)'}")


def publish(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    out = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    temporary = Path(out.name)
    try:
        with out:
            out.write(body)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def refresh(path, *, origin=ORIGIN, force=False, source_file=None):
    old = {}
    if path.is_file():
        try:
            existing = json.loads(gzip.decompress(path.read_bytes()))
            validate(existing["hubs"])
            meta = existing["meta"]
            if isinstance(meta, dict) and all(k in meta for k in ("etag", "moduleBytes", "hubBytes")):
                old = meta
        except (KeyError, TypeError, ValueError, gzip.BadGzipFile, EOFError, zlib.error):
            print("Local snapshot is invalid. Requesting a complete copy.", file=sys.stderr)
    if source_file:
        url, headers = None, {}
        body = source_file.read_bytes()
    else:
        # Prefer the last successful endpoint, keeping validation tokens host-specific.
        urls = (DFS, BLOB) if old.get("url") == DFS else (BLOB, DFS)
        for url in urls:
            etag = old.get("etag") if old.get("url") == url and not force else None
            try:
                result = request(url, origin, etag)
            except (OSError, HTTPException, ValueError) as exc:
                print(f"{urlsplit(url).hostname}: {exc}", file=sys.stderr)
                continue
            if result is None:
                if not etag:
                    raise ValueError("Unexpected 304 without a matching cache entry")
                print("HTTP 304. Source unchanged, kept the existing snapshot.")
                summary(existing)
                return None
            _, headers, body = result
            break
        else:
            raise ValueError("Neither IEA endpoint was reachable. You can also import a saved module with --input.")
    rows, size = extract(body.decode("utf-8-sig"))
    snapshot = {"meta": {
        "page": PAGE, "url": url, "etag": headers.get("ETag"),
        "lastModified": headers.get("Last-Modified"),
        "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "moduleBytes": len(body), "hubBytes": size,
        "origin": origin if url else None, "allowOrigin": headers.get("Access-Control-Allow-Origin"),
    }, "hubs": rows}
    summary(snapshot)
    return snapshot


def fetch_json(url, origin):
    _, headers, raw = request(url, origin)
    print(f"{urlsplit(url).hostname} | {len(raw):,} bytes | Access-Control-Allow-Origin: "
          f"{headers.get('Access-Control-Allow-Origin') or '(absent)'}")
    return json.loads(raw)


def network_lines(collection, active_ids=None):
    """Retain source vertices and omit route metadata the map does not use."""
    features = collection["features"]
    if collection.get("numberMatched", len(features)) != len(features):
        raise ValueError("Incomplete line response")
    lines = []
    missing = 0
    for feature in features:
        if active_ids is not None and feature["properties"]["id"] not in active_ids:
            continue
        geom = feature["geometry"]
        if geom is None:
            missing += 1
            continue
        if geom["type"] not in ("LineString", "MultiLineString"):
            raise ValueError("Expected line geometry")
        parts = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
        for part in parts:
            if len(part) < 2 or not all(number(x) and number(y) and abs(x) <= 180 and abs(y) <= 90 for x, y in part):
                raise ValueError("Invalid route coordinates")
            lines.append(part)
    if not lines:
        raise ValueError("No usable route geometry")
    print(f"{len(lines):,} line parts | omitted {missing} null geometries")
    # Batch rows to avoid tens of thousands of empty property objects.
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {}, "geometry": {"type": "MultiLineString", "coordinates": lines[i:i+256]}}
        for i in range(0, len(lines), 256)
    ]}


def update_project(folder, *, origin=ORIGIN, force=False, source_file=None, hubs_only=False):
    pending = {}
    hubs = refresh(folder / "hubs.json.gz", origin=origin, force=force, source_file=source_file)
    if hubs:
        pending["hubs.json.gz"] = hubs
    if not hubs_only:
        pending["terrestrial.geojson.gz"] = network_lines(fetch_json(ITU, origin))
        routes = fetch_json(ROUTES, origin)
        active = {c["id"] for c in fetch_json(ACTIVE, origin)["cables"]}
        pending["submarine.geojson.gz"] = network_lines(routes, active)
    # Validate every requested source before replacing any previous snapshot.
    prepared = {name: gzip.compress(compact(data), mtime=0) for name, data in pending.items()}
    for name, body in prepared.items():
        path = folder / name
        if not path.exists() or path.read_bytes() != body:
            publish(path, body)
        print(f"{name} | {len(body):,} bytes compressed")


def update_catalog(folder):
    """Keep PGMaps search results in sync when the source date or counts change."""
    snapshot = json.loads(gzip.decompress((folder / "hubs.json.gz").read_bytes()))
    package_path = folder.with_suffix(".json")
    project = json.loads(package_path.read_text(encoding="utf-8"))
    original = compact(project)
    rows = snapshot["hubs"]
    counts = {"Hub records": len(rows), "Markets": len({row["market"] for row in rows})}
    for metric in project["catalogMetrics"]:
        if metric["label"] in counts:
            metric["value"] = str(counts[metric["label"]])
    modified = snapshot["meta"].get("lastModified")
    if modified:
        date = parsedate_to_datetime(modified)
        project["updated"] = f"{date.day} {date:%b %Y}"
    else:
        project["updated"] = "Local import"
    if original != compact(project):
        publish(package_path, (json.dumps(project, ensure_ascii=False, indent=2) + "\n").encode())
        indexer = Path(__file__).resolve().parents[1] / "generate-project-index.mjs"
        subprocess.run(["node", str(indexer)], check=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--origin", default=ORIGIN, help="HTTP(S) origin for CORS checks")
    cli.add_argument("--hubs-only", action="store_true", help="skip the two fibre sources")
    cli.add_argument("--snapshot-only", action="store_true", help="leave the tracked catalog unchanged")
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--probe", action="store_true", help="check response headers without saving data")
    mode.add_argument("--force", action="store_true", help="ignore the cached IEA ETag")
    mode.add_argument("--input", type=Path, help="use an already downloaded ai-observatory.js")
    args = cli.parse_args()
    if not re.fullmatch(r"https?://(?:[a-zA-Z0-9.-]+|\[[a-fA-F\d:]+\])(?::\d{1,5})?", args.origin):
        cli.error("--origin must be a bare origin, for example https://example.org")
    if args.probe:
        return probe(args.origin)
    try:
        update_project(OUTPUT, origin=args.origin, force=args.force, source_file=args.input, hubs_only=args.hubs_only)
        if not args.snapshot_only:
            update_catalog(OUTPUT)
    except (OSError, HTTPException, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as error:
        print(f"Project refresh failed. {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
