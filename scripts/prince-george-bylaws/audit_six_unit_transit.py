#!/usr/bin/env python3
"""Screen Prince George GTFS service against BC's prescribed-stop frequency test."""

import argparse
from collections import defaultdict
import csv
from datetime import date, timedelta
from hashlib import sha256
import io
import json
from pathlib import Path
from zipfile import ZipFile

# Closed windows give the transit service the benefit of departures on either endpoint.
WINDOWS = ((7 * 3600, 19 * 3600), (10 * 3600, 18 * 3600), (10 * 3600, 18 * 3600))
THRESHOLDS = tuple((end - start) // (15 * 60) for start, end in WINDOWS)
REVIEW_PAIRS = (("105017", "15-PRG"), ("105002", "15-PRG"), ("105016", "10-PRG"))


def read_rows(archive, name):
    with archive.open(name + ".txt") as file, io.TextIOWrapper(file, encoding="utf-8-sig", newline="") as text:
        yield from csv.DictReader(text)


def time_seconds(value):
    if not value:
        return None
    h, m, s = map(int, value.split(":"))
    return h * 3600 + m * 60 + s


def service_calendar(archive):
    dates = defaultdict(set)
    if "calendar.txt" in archive.namelist():
        weekdays = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
        for row in read_rows(archive, "calendar"):
            start = date.fromisoformat(row["start_date"])
            end = date.fromisoformat(row["end_date"])
            for offset in range((end - start).days + 1):
                day = start + timedelta(days=offset)
                if row[weekdays[day.weekday()]] == "1":
                    dates[row["service_id"]].add(day)
    if "calendar_dates.txt" in archive.namelist():
        for row in read_rows(archive, "calendar_dates"):
            day = date.fromisoformat(row["date"])
            if row["exception_type"] == "1":
                dates[row["service_id"]].add(day)
            elif row["exception_type"] == "2":
                dates[row["service_id"]].discard(day)
            else:
                raise ValueError("Unrecognized calendar exception")
    return dates


def bucket(day):
    return max(0, day.weekday() - 4)


def add_calls(output, days, pair, timestamp):
    if timestamp is None:
        return
    for day in days:
        start, end = WINDOWS[bucket(day)]
        if start <= timestamp <= end:
            output[pair][day].add(timestamp)


def maxima(calls):
    values = [0, 0, 0]
    for day, times in calls.items():
        slot = bucket(day)
        values[slot] = max(values[slot], len(times))
    return values


def meets_threshold(values):
    return all(a >= b for a, b in zip(values, THRESHOLDS, strict=True))


def audit(path):
    with ZipFile(path) as archive:
        if "frequencies.txt" in archive.namelist():
            raise ValueError("Frequency-template trips need expansion before this scheduled-stop audit")
        info = next(read_rows(archive, "feed_info"))
        agency = next(read_rows(archive, "agency"))
        if agency["agency_timezone"] != "America/Vancouver":
            raise ValueError("Unexpected agency timezone for the prescribed local service windows")
        dates = service_calendar(archive)
        if {bucket(day) for days in dates.values() for day in days} != {0, 1, 2}:
            raise ValueError("A weekday, Saturday and Sunday service calendar is required")
        stops = {row["stop_id"]: row for row in read_rows(archive, "stops")}
        bus_routes = {row["route_id"]: row for row in read_rows(archive, "routes") if row["route_type"] == "3"}
        trips = {
            row["trip_id"]: row for row in read_rows(archive, "trips")
            if row["route_id"] in bus_routes and dates.get(row["service_id"])
        }
        trip_stops = defaultdict(list)
        for row in read_rows(archive, "stop_times"):
            if row["trip_id"] in trips:
                trip_stops[row["trip_id"]].append(row)

    arrivals = defaultdict(lambda: defaultdict(set))
    departures = defaultdict(lambda: defaultdict(set))
    for trip_id, rows in trip_stops.items():
        trip = trips[trip_id]
        days = dates[trip["service_id"]]
        rows.sort(key=lambda row: int(row["stop_sequence"]))
        for index, row in enumerate(rows):
            if row["stop_id"] not in stops:
                raise ValueError("Stop times reference a missing stop")
            pair = (row["stop_id"], trip["route_id"])
            if row["pickup_type"] != "1" or row["drop_off_type"] != "1":
                add_calls(arrivals, days, pair, time_seconds(row["arrival_time"]))
            if index < len(rows) - 1 and row["pickup_type"] in ("", "0"):
                add_calls(departures, days, pair, time_seconds(row["departure_time"]))

    def describe(pair):
        stop_id, route_id = pair
        stop = stops[stop_id]
        return {
            "stop_id": stop_id,
            "stop_name": stop["stop_name"],
            "coordinates": [float(stop["stop_lon"]), float(stop["stop_lat"])],
            "route": bus_routes[route_id]["route_short_name"],
            "maximum_boardable_departures": maxima(departures.get(pair, {})),
            "maximum_raw_arrivals": maxima(arrivals.get(pair, {})),
        }

    raw_only = [describe(pair) for pair, calls in sorted(arrivals.items()) if meets_threshold(maxima(calls))]
    possible = [describe(pair) for pair, calls in sorted(departures.items()) if meets_threshold(maxima(calls))]
    return {
        "feed_version": info["feed_version"],
        "start": date.fromisoformat(info["feed_start_date"]).isoformat(),
        "end": date.fromisoformat(info["feed_end_date"]).isoformat(),
        "sha256": sha256(path.read_bytes()).hexdigest(),
        "feed_stops": len(stops),
        "scheduled_bus_routes": len(bus_routes),
        "stop_route_pairs_with_boardable_service_in_window": len(departures),
        "boardable_maxima_anywhere": [
            max(maxima(values)[slot] for values in departures.values()) for slot in range(3)
        ],
        "review_stops": [describe(pair) for pair in REVIEW_PAIRS if pair[0] in stops and pair[1] in bus_routes],
        "arrival_count_candidates": raw_only,
        "possible_boardable_candidates": possible,
        # Passing the strongest-day upper bound would need a service-period and municipal review before parcel mapping.
        "qualifying_catchment_parcels": None if possible else 0,
        "schedule_k_overlaps_with_qualifying_catchments": None if possible else 0,
    }


def terminal_catchments(stops, assessment_path, cadastre_path):
    # Optional GIS check uses the same BC Albers inputs as the earlier parcel audit.
    from shapely import normalize, to_wkb
    from shapely.geometry import Point
    from shapely.strtree import STRtree
    from audit_parcels import PROJECTION, polygons

    assessment, _, assessment_shapes = polygons(assessment_path)
    cadastre, _, cadastre_shapes = polygons(cadastre_path)
    assessment_index = STRtree(assessment_shapes)
    cadastre_index = STRtree(cadastre_shapes)
    output = []
    for stop in stops:
        point = Point(PROJECTION.transform(*stop["coordinates"]))
        assessment_ids = sorted(assessment_index.query(point, predicate="dwithin", distance=400))
        cadastre_ids = sorted(cadastre_index.query(point, predicate="dwithin", distance=400))
        cadastre_rows = []
        for i in cadastre_ids:
            cadastre_rows.append({
                "pid": cadastre[i]["ParcelID"],
                "zoning_attribute": cadastre[i]["Zoning"],
                "whole_parcel_area_m2": round(cadastre_shapes[i].area, 2),
                "distance_m": round(cadastre_shapes[i].distance(point), 2),
                "within_statutory_area_band": 281 <= cadastre_shapes[i].area <= 4050,
            })
        output.append({
            "stop_id": stop["stop_id"],
            "status": "raw_arrival_review_only",
            "assessment_record_ids": [assessment[i]["oid_evbc"] for i in assessment_ids],
            "unique_assessment_footprints": len({to_wkb(normalize(assessment_shapes[i])) for i in assessment_ids}),
            "city_cadastre_parcels": cadastre_rows,
        })
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("feeds", nargs="+", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--parcel-data", nargs=2, type=Path, metavar=("ASSESSMENT", "CADASTRE"))
    args = parser.parse_args()
    report = {
        "windows": ["Weekdays 07:00–19:00", "Saturday 10:00–18:00", "Sunday 10:00–18:00"],
        "count_thresholds": THRESHOLDS,
        "feeds": [audit(path) for path in args.feeds],
    }
    if args.parcel_data:
        report["terminal_review_catchments"] = terminal_catchments(
            report["feeds"][-1]["arrival_count_candidates"], *args.parcel_data
        )
        report["parcel_source_sha256"] = {
            path.name: sha256(path.read_bytes()).hexdigest() for path in args.parcel_data
        }
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
