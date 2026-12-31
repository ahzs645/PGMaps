"""The weather forecasts that were really out at each replay's now. See docs/corridor-twin.md.

    pip install -r scripts/corridor/requirements-twin.txt
    python scripts/corridor/forecast.py fetch CACHE   # about 2 GB read in byte ranges, a few MB kept
    python scripts/corridor/forecast.py build CACHE   # writes src/pages/dev-corridor/twin/data/forecast.json
    python scripts/corridor/forecast.py check CACHE   # holds dynamical.org's copy of GEFS to NOAA's own files

The best single run is NOAA's GFS, read from the public archive. The spread is NOAA's GEFS ensemble, read from
dynamical.org's copy (CC BY 4.0), which keeps the 00 UTC runs. Neither archive had October 2018 in that form, so that
place reads both from the older GEFS files: its unvaried run and its 20 varied ones.

A run counts only if every file read from it was in the archive before the replay's now, by the archive's own
time stamps. Values are those of the model's nearest grid point. Nothing is corrected towards the station.
"""

import argparse
import http.client
import json
import math
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "src/pages/dev-corridor/twin/data"
GFS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/"
GEFS = "https://noaa-gefs-pds.s3.amazonaws.com/"
DYNAMICAL = (
    "https://dynamical-noaa-gefs.s3.us-west-2.amazonaws.com/noaa-gefs-forecast-35-day/v0.2.0.icechunk"
)
STATION = "https://api.weather.gc.ca/collections/climate-stations/items?f=json&CLIMATE_IDENTIFIER="
# Hours after its nominal time by which a whole run can be counted on: GFS takes 3.5 to 5, the ensemble about 6.
OUT_BY = {"gfs": 5, "gefs": 7}

HOPE, MERRITT = "1113543", "1125073"
# The replay's now, the file and key its station records are in, and the stations whose spread the models read.
PLACES = {
    "shuswap": ("2023-08-15T22:00", "shuswap", "weather", {"1163842": "all"}),
    # The slope's soil water reads the rain at both stations.
    "coldwater": ("2021-11-14T20:00", "coldwater", "weather", {HOPE: "all", MERRITT: "rain"}),
    "shelley": ("2018-10-10T01:00", "shelley", "weather", {"1096453": "all"}),
    # The Beaverley line has the same now and the same station.
    "shelley-2024": ("2024-08-15T20:00", "shelley", "weather2024", {"1096453": "all"}),
    "mcbride": ("2025-08-14T13:00", "robson", "2025", {"1160H99": "all"}),
    "mcbride-2021": ("2021-07-29T19:00", "robson", "2021", {"1160H99": "all"}),
    "mcbride-2023": ("2023-05-05T22:00", "robson", "2023", {"1160H99": "all"}),
}
WANTED = {
    "TMP:2 m above ground": "temp",
    "RH:2 m above ground": "humidity",
    "UGRD:10 m above ground": "u",
    "VGRD:10 m above ground": "v",
    "GUST:surface": "gust",
    "APCP:surface": "rain",
    "HGT:surface": "ground",
}


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def read(url: str, span: tuple[int, int | None] | None = None, method="GET"):
    """The bytes of a file, or of a part of it, and when the archive says it was put there."""
    headers = {"User-Agent": "grib-range-reader/1.0"}
    if span:
        headers["Range"] = f"bytes={span[0]}-{'' if span[1] is None else span[1]}"
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers=headers, method=method)
            with urllib.request.urlopen(request, timeout=120) as response:
                return response.read(), parsedate_to_datetime(response.headers["Last-Modified"] or "Thu, 1 Jan 1970 00:00:00 GMT")
        except (OSError, http.client.HTTPException):
            if attempt == 3:
                raise
    raise AssertionError


def places():
    """Every replay with its stations: id, position, spread wanted, and the hours its record runs past now."""
    for name, (now, file, key, spread) in PLACES.items():
        raw = json.loads((OUT / f"{file}.json").read_text())[key]
        stations = raw if isinstance(raw, list) else [raw]
        start = utc(now)
        end = max(s["hours"][-1][0] for s in stations) - start.timestamp() / 60
        yield name, start, math.floor(end / 60), stations, spread


def run_for(now: datetime, model: str, every: int) -> datetime:
    """The newest run that would be out by `now`, from runs that start every so many hours."""
    ready = now - timedelta(hours=OUT_BY[model])
    return ready.replace(hour=ready.hour // every * every, minute=0)


def steps(run: datetime, now: datetime, end: int, fine: int, near: int, coarse: int, last_fine=10**6):
    """Hours of a run to read: from the step at or before now to the first one past the end of the record."""
    age = round((now - run).total_seconds() / 3600)
    lead, leads = age // fine * fine, []
    while not leads or leads[-1] < age + end:
        leads.append(lead)
        step = fine if lead < min(age + near, last_fine) else coarse
        # A coarse step lands on the hours the model keeps.
        lead = (lead // step + 1) * step
    return leads


def messages(index: str):
    """Byte range, name and description of every wanted field in a GRIB file's index."""
    lines = [line.split(":") for line in index.splitlines() if line]
    for i, line in enumerate(lines):
        field = WANTED.get(f"{line[3]}:{line[4]}")
        if field:
            end = int(lines[i + 1][1]) - 1 if i + 1 < len(lines) else None
            yield int(line[1]), end, field, line[5]


def grid_values(blob: bytes, points):
    """The field at the grid point nearest each position, with where that point is."""
    import eccodes

    handle = eccodes.codes_new_from_message(blob)
    found = []
    for lng, lat in points:
        near = eccodes.codes_grib_find_nearest(handle, lat, lng % 360)[0]
        found.append((near.value, (round((near.lon + 180) % 360 - 180, 3), round(near.lat, 3)), near.distance))
    cell = eccodes.codes_get(handle, "iDirectionIncrementInDegrees")
    eccodes.codes_release(handle)
    return found, cell


def grib_step(cache: Path, url: str, tag: str, points, fields=None) -> dict:
    """One forecast step at the points asked for, kept as a small file so that a stopped run can go on."""
    target = cache / f"{tag}.json"
    if target.exists():
        return json.loads(target.read_text())
    index, _ = read(url + ".idx")
    wanted = [m for m in messages(index.decode()) if fields is None or m[2] in fields]
    # Fields that lie side by side in the file come in one request.
    parts = []
    for start, end, field, words in wanted:
        if parts and parts[-1][1] is not None and parts[-1][1] + 1 == start:
            parts[-1][1] = end
            parts[-1][2].append((start, end, field, words))
        else:
            parts.append([start, end, [(start, end, field, words)]])
    out = {"url": url, "values": [], "stamp": 0}
    for start, end, inside in parts:
        blob, stamp = read(url, (start, end))
        out["stamp"] = max(out["stamp"], stamp.timestamp())
        for a, b, field, words in inside:
            found, cell = grid_values(blob[a - start : None if b is None else b - start + 1], points)
            out["cell"] = cell
            out["at"] = [[*place, round(km, 1)] for _, place, km in found]
            out["values"].append([field, words, [value for value, _, _ in found]])
    target.parent.mkdir(parents=True, exist_ok=True)
    half = target.with_suffix(".part")
    half.write_text(json.dumps(out))
    half.rename(target)
    return out


def bucket(words: str) -> tuple[float, float]:
    """The hours an accumulation covers, from `6-12 hour acc fcst` or `0-5 day acc fcst`."""
    match = re.match(r"(\d+)-(\d+) (hour|day) acc", words)
    if not match:
        raise ValueError(f"not an accumulation: {words}")
    size = 24 if match[3] == "day" else 1
    return int(match[1]) * size, int(match[2]) * size


def fallen(files: dict[int, dict], leads, point: int):
    """Millimetres since the step before, from accumulations that start again every six hours.

    A step inside a bucket is the difference of two totals from the same start. The total since the run began, where
    the file has one, is what the sum of the parts is held to."""
    amounts, whole = [], {}
    totals = {}
    for lead in leads:
        for field, words, values in files[lead]["values"]:
            if field == "rain":
                start, end = bucket(words)
                assert end == lead, (words, lead)
                totals[(start, end)] = values[point]
                if start == 0:
                    whole[lead] = values[point]
    for before, lead in zip(leads, leads[1:]):
        starts = [start for start, end in totals if end == lead and start > 0] or [0]
        start = max(starts)
        if start == before:
            amount = totals[(start, lead)]
        elif start < before:
            amount = totals[(start, lead)] - totals[(start, before)]
        else:
            # A six-hour bucket that began after the last step read: only the total since the start spans the gap.
            amount = whole[lead] - whole[before]
        # Totals are packed to a sixteenth of a millimetre or so.
        assert amount > -0.2, f"rain fell upwards: {amount} at {lead}"
        amounts.append(max(0.0, amount))
    if leads[0] in whole and leads[-1] in whole:
        assert abs(sum(amounts) - (whole[leads[-1]] - whole[leads[0]])) < 0.02 * whole[leads[-1]] + 0.6
    return [0.0, *amounts]


def blowing(u: float, v: float) -> tuple[float, float]:
    """km/h, and the bearing it comes from."""
    return math.hypot(u, v) * 3.6, math.degrees(math.atan2(-u, -v)) % 360


def gfs_url(run: datetime, lead: int) -> str:
    return f"{GFS}gfs.{run:%Y%m%d/%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{lead:03}"


def gefs_2018_url(run: datetime, member: int, lead: int) -> str:
    name = f"gep{member:02}" if member else "gec00"
    return f"{GEFS}gefs.{run:%Y%m%d/%H}/pgrb2a/{name}.t{run:%H}z.pgrb2af{lead:02}"


def single(now: datetime, end: int):
    """The model, run and steps of the best single forecast at a time."""
    if now.year >= 2021:
        run = run_for(now, "gfs", 6)
        return "GFS", run, steps(run, now, end, 1, 48, 3, last_fine=120)
    run = run_for(now, "gefs", 6)
    return "GEFS control", run, steps(run, now, end, 6, 0, 6)


def fetch(cache: Path) -> None:
    jobs = []
    for name, now, end, stations, spread in places():
        points = [s["point"] for s in stations]
        model, run, leads = single(now, end)
        if model == "GFS":
            jobs += [(gfs_url(run, lead), f"gfs/{name}-f{lead:03}", points, None) for lead in leads]
            jobs.append((gfs_url(run, 0), f"gfs/{name}-ground", points, ("ground",)))
        else:
            for member in range(21):
                jobs += [
                    (gefs_2018_url(run, member, lead), f"gefs/{name}-{member:02}-f{lead:03}", points, None)
                    for lead in leads
                ]
            jobs.append((gefs_2018_url(run, 0, 0), f"gefs/{name}-ground", points, ("ground",)))
        for station in stations:
            target = cache / f"station-{station['id']}.json"
            if not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(read(STATION + station["id"])[0])
        if model == "GFS":
            ensemble(cache, name, now, end, stations, spread)
    left = [job for job in jobs if not (cache / f"{job[1]}.json").exists()]
    print(len(jobs), "steps,", len(left), "to read", flush=True)
    with ThreadPoolExecutor(4) as pool:
        for i, _ in enumerate(pool.map(lambda job: grib_step(cache, job[0], *job[1:]), left), 1):
            if i % 50 == 0:
                print(i, flush=True)


def ensemble(cache: Path, name: str, now: datetime, end: int, stations, spread) -> None:
    """The 31 runs of the last 00 UTC ensemble at each station, in one small file."""
    target = cache / "gefs" / f"{name}.json"
    if target.exists():
        return
    import icechunk
    import xarray

    repo = icechunk.Repository.open(icechunk.http_storage(DYNAMICAL))
    data = xarray.open_zarr(repo.readonly_session("main").store, chunks=None)
    run = run_for(now, "gefs", 24)
    leads = steps(run, now, end, 3, 72, 6)
    last = leads[-1]
    # Every member's last file has to have been out by now.
    stamps = [
        read(
            f"{GEFS}gefs.{run:%Y%m%d/%H}/atmos/pgrb2sp25/{'gep%02d' % m if m else 'gec00'}.t{run:%H}z.pgrb2s.0p25.f{last:03}",
            method="HEAD",
        )[1].timestamp()
        for m in range(31)
    ]
    out = {"run": run.isoformat(), "leads": leads, "stamp": max(stamps), "stations": {}}
    names = {
        "temp": "temperature_2m",
        "humidity": "relative_humidity_2m",
        "u": "wind_u_10m",
        "v": "wind_v_10m",
        "rain": "precipitation_surface",
    }
    for station in stations:
        if station["id"] not in spread:
            continue
        lng, lat = station["point"]
        lng, lat = round(lng * 4) / 4, round(lat * 4) / 4
        cut = data.sel(init_time=f"{run:%Y-%m-%dT%H}", longitude=lng, latitude=lat).sel(
            lead_time=slice(timedelta(0), timedelta(hours=last))
        )
        hours = [int(value) for value in cut.lead_time.values.astype("timedelta64[h]").astype(int)]
        fields = {}
        for key, field in names.items():
            values = cut[field].transpose("lead_time", "ensemble_member").values
            assert values.shape == (len(hours), 31), values.shape
            fields[key] = [[None if math.isnan(v) else float(v) for v in row] for row in values]
        out["stations"][station["id"]] = {"at": [lng, lat], "hours": hours, **fields}
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(out))
    print(name, "ensemble of", run, "last file out", datetime.fromtimestamp(max(stamps), timezone.utc), flush=True)


def tidy(value: float, digits=0):
    number = round(value, digits)
    return int(number) if number == int(number) else number


def columns(files, leads, i: int, digits: int) -> dict:
    """A station's forecast by column, from the steps of one GRIB run."""
    rows = {key: [] for key in ("temp", "humidity", "wind", "windFrom", "gust")}
    for lead in leads:
        got = {field: values[i] for field, words, values in files[lead]["values"] if field != "rain"}
        speed, bearing = blowing(got["u"], got["v"])
        rows["temp"].append(tidy(got["temp"] - 273.15, digits))
        rows["humidity"].append(tidy(got["humidity"]))
        rows["wind"].append(tidy(speed, digits))
        rows["windFrom"].append(tidy(bearing) % 360)
        if "gust" in got:
            rows["gust"].append(tidy(got["gust"] * 3.6))
    if not rows["gust"]:
        del rows["gust"]
    rows["rain"] = [tidy(v, 1) for v in fallen(files, leads, i)]
    return rows


def minute(stamp: float) -> str:
    return datetime.fromtimestamp(stamp, timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def build(cache: Path) -> None:
    out = {}
    for name, now, end, stations, spread in places():
        model, run, leads = single(now, end)
        folder = "gfs" if model == "GFS" else "gefs"
        load = lambda tag: json.loads((cache / folder / f"{name}-{tag}.json").read_text())
        tag = "" if model == "GFS" else "00-"
        files = {lead: load(f"{tag}f{lead:03}") for lead in leads}
        stamp = max(file["stamp"] for file in files.values())
        assert stamp < now.timestamp(), f"{name}: the {model} run was not out yet"
        ground = load("ground")["values"][0][2]
        first = files[leads[0]]
        place = {
            "best": {
                "model": model,
                "run": minute(run.timestamp()),
                "out": minute(stamp),
                "cell": first["cell"],
                "leads": leads,
                "stations": {},
            }
        }
        for i, station in enumerate(stations):
            height = json.loads((cache / f"station-{station['id']}.json").read_text())["features"][0]["properties"]
            *at, km = first["at"][i]
            place["best"]["stations"][station["id"]] = {
                "point": at,
                "km": km,
                "ground": round(ground[i]),
                "height": round(float(height["ELEVATION"])),
                **columns(files, leads, i, 1),
            }
        place["runs"] = members_2018(cache, name, run, leads, stations) if model != "GFS" else members(cache, name, now)
        out[name] = place
        print(name, model, place["best"]["run"], "out", place["best"]["out"], "ensemble", place["runs"]["run"], place["runs"]["out"])
        for station in stations:
            sums(name, station, now, place)
    path = OUT / "forecast.json"
    path.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(path.name, round(path.stat().st_size / 1024), "KB")


def members_2018(cache: Path, name: str, run: datetime, leads, stations) -> dict:
    runs, stamp = [], 0
    for member in range(21):
        files = {l: json.loads((cache / "gefs" / f"{name}-{member:02}-f{l:03}.json").read_text()) for l in leads}
        stamp = max(stamp, *(file["stamp"] for file in files.values()))
        runs.append([columns(files, leads, i, 0) for i in range(len(stations))])
    assert stamp < next(now for place, now, *_ in places() if place == name).timestamp()
    return {
        "model": "GEFS",
        "run": minute(run.timestamp()),
        "out": minute(stamp),
        "cell": files[leads[0]]["cell"],
        "count": 21,
        "leads": leads,
        "stations": {
            station["id"]: {key: [r[i][key] for r in runs] for key in ("temp", "humidity", "wind", "windFrom", "rain")}
            for i, station in enumerate(stations)
        },
    }


def members(cache: Path, name: str, now: datetime) -> dict:
    raw = json.loads((cache / "gefs" / f"{name}.json").read_text())
    assert raw["stamp"] < now.timestamp(), f"{name}: the ensemble was not out yet"
    leads, stations = raw["leads"], {}
    for ident, got in raw["stations"].items():
        at = {hour: k for k, hour in enumerate(got["hours"])}
        rain = []
        for m in range(31):
            row = [0]
            for before, lead in zip(leads, leads[1:]):
                # The copy keeps a mean rate over each of the model's own steps, in mm a second.
                inside = [(a, b) for a, b in zip(got["hours"], got["hours"][1:]) if a >= before and b <= lead]
                assert inside[0][0] == before and inside[-1][1] == lead
                amount = sum(got["rain"][at[b]][m] * (b - a) * 3600 for a, b in inside)
                assert amount > -0.05, amount
                row.append(tidy(max(0, amount), 1))
            rain.append(row)
        entry = {"rain": rain}
        if PLACES[name][3][ident] == "all":
            wind = [[blowing(got["u"][at[l]][m], got["v"][at[l]][m]) for l in leads] for m in range(31)]
            entry |= {
                "temp": [[tidy(got["temp"][at[l]][m]) for l in leads] for m in range(31)],
                "humidity": [[tidy(got["humidity"][at[l]][m]) for l in leads] for m in range(31)],
                "wind": [[tidy(speed) for speed, _ in row] for row in wind],
                "windFrom": [[tidy(bearing) % 360 for _, bearing in row] for row in wind],
            }
        stations[ident] = entry
    return {
        "model": "GEFS",
        "run": minute(utc(raw["run"][:16]).timestamp()),
        "out": minute(raw["stamp"]),
        "cell": 0.25,
        "count": 31,
        "leads": leads,
        "stations": stations,
    }


def sums(name, station, now, place) -> None:
    """How the first two days of the forecast stand against what the station then recorded, to read by eye."""
    minutes = now.timestamp() / 60
    age = round((now - utc(place["best"]["run"][:16])).total_seconds() / 3600)
    rain = [v for l, v in zip(place["best"]["leads"], place["best"]["stations"][station["id"]]["rain"]) if age < l <= age + 48]
    record = [row[5] for row in station["hours"] if minutes < row[0] <= minutes + 48 * 60]
    known = [v for v in record if v is not None]
    print(f"   {station['station']}: rain in 48 h {sum(rain):.0f} mm forecast, {sum(known):.0f} recorded in {len(known)} h")


def check(cache: Path) -> None:
    """Reads a few ensemble fields from NOAA's own files and holds dynamical.org's copy to them."""
    for name, member, lead in (("coldwater", 7, 30), ("shuswap", 21, 45), ("mcbride-2023", 0, 36)):
        raw = json.loads((cache / "gefs" / f"{name}.json").read_text())
        run = utc(raw["run"][:16])
        ident, got = next(iter(raw["stations"].items()))
        who = f"gep{member:02}" if member else "gec00"
        base = f"{GEFS}gefs.{run:%Y%m%d/%H}/atmos/pgrb2sp25/{who}.t{run:%H}z.pgrb2s.0p25.f"
        files = {l: grib_step(cache, f"{base}{l:03}", f"check/{name}-{member}-f{l:03}", [got["at"]]) for l in (lead - 3, lead)}
        values = {field: v[0] for field, _, v in files[lead]["values"]}
        k = got["hours"].index(lead)
        copy = {key: got[key][k][member] for key in ("temp", "humidity", "u", "v")}
        copy["rain"] = got["rain"][k][member] * 3 * 3600
        values["temp"] -= 273.15
        values["rain"] = fallen(files, [lead - 3, lead], 0)[1]
        print(name, ident, who, f"f{lead}", {key: (round(values[key], 2), round(copy[key], 2)) for key in copy})
        for key, limit in {"temp": 0.1, "humidity": 1, "u": 0.1, "v": 0.1, "rain": 0.2}.items():
            assert abs(values[key] - copy[key]) <= limit, (key, values[key], copy[key])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=("fetch", "build", "check"))
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    {"fetch": fetch, "build": build, "check": check}[args.step](args.cache)
