"""Build the corridor twin's limit record: how often a condition's limits were passed in the years on record.

    python scripts/corridor/record.py fetch CACHE   # about 55 MB from api.weather.gc.ca, and the CER incident list
    python scripts/corridor/record.py build CACHE   # writes src/pages/dev-corridor/twin/data/record.json

Needs only the standard library. See docs/corridor-twin.md, "How often a limit was passed".

Nothing here is modelled. Flow, rain and wind are published readings, and fuel moisture is each hour's published
temperature and humidity put through the formula the page uses for its own reading. LIMITS repeats the page's limits:
record.test.ts fails when the two differ, so change them together and build again.
"""

import argparse
import csv
import io
import json
import math
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "src/pages/dev-corridor/twin/data/record.json"
GEOMET = "https://api.weather.gc.ca/collections/"
GAUGE = "08LG048"
LIMITS = {
    "flow": {"direction": "above", "high": 166, "medium": 67.4},
    "rain_24h": {"direction": "above", "high": 100, "medium": 50},
    "wind": {"direction": "above", "high": 40, "medium": 25},
    "fuel_moisture": {"direction": "below", "high": 5, "medium": 9},
}
# Hourly stations the page reads, with the first year each has.
HOURLY = {"1163842": 2006, "1160H99": 1993, "1096453": 2009, "1113543": 2012}
# Hope's airport has had four stations in a row. Each day takes the first of these that has a total, and from the day
# the page's own station starts, only that one.
HOPE_BEFORE = ("1113540", "1113539", "1113541")
HOPE_NOW, HOPE_NOW_FROM = "1113543", date(2012, 8, 2)
# A new flood is counted once the river has been under the limit for a week. Weather needs one day clear of it.
APART = {"flow": 7}
# A limit passed in more spells than this is listed at the high limit only, and counted in days a year.
LISTED = 60
# An hourly day counts as read with this many of its hours.
HOURS_READ = 20
# The two pipelines from Hope to Merritt, for incident reports.
CORRIDOR = (-121.6, 49.3, -120.5, 50.2)

# What a public list says happened near a gauge or station in a spell, by the day the spell starts. From D. Septer,
# "Flooding and Landslide Events, Southern British Columbia, 1808-2006" (Province of B.C.), read page by page: the part
# and the page of the PDF stand after each one. A spell without a line here had none we could tie to it.
FOLLOWED = {
    "flow": {
        "1980-12-26": "The river washed out Coldwater Road in half a dozen places and some railway track",  # 3, p. 6
        "1984-01-04": "Ice carried by the flood damaged banks and dykes on the Coldwater",  # 3, p. 47
    },
    "rain_24h": {
        "1951-02-09": "Slides blocked the highway and three trainloads of passengers were stuck at Hope",  # 2, p. 7
        "1972-03-05": "An avalanche killed three people on a mine road north of Hope",  # 2, p. 113
        "1974-01-29": "Snow avalanches closed the highway from Hope to Princeton",  # 2, p. 138
        "1975-12-02": "All highways around Hope were damaged",  # 2, p. 153
        "1979-12-14": "A slide blocked a lane of the highway 5 km east of Hope",  # 2, p. 168
        "1984-01-04": "20 families had to leave their homes in Hope",  # 3, p. 45
        "1989-11-09": "The Coquihalla River uncovered and slightly damaged the Trans Mountain pipeline 15 km upstream of Hope. It was not found until the next August",  # 3, p. 68
        "1990-11-09": "Slides and washouts closed all main roads out of Hope",  # 3, p. 78
        "2002-01-07": "A slide closed the highway west of Hope and damaged five homes",  # 3, p. 140
        "2006-11-06": "Hope declared a local emergency when debris blocked the Coquihalla River",  # 3, p. 170
    },
}


def sources():
    out = {
        "peaks.csv": f"{GEOMET}hydrometric-annual-peaks/items?f=csv&limit=500&STATION_NUMBER={GAUGE}",
        "incidents.csv": "https://www.cer-rec.gc.ca/open/incident/pipeline-incidents-data.csv",
    }
    # The service hands out at most 10,000 rows at a time.
    for part in range(4):
        page = f"f=csv&limit=10000&offset={part * 10000}"
        out[f"flow-{part}.csv"] = f"{GEOMET}hydrometric-daily-mean/items?{page}&STATION_NUMBER={GAUGE}&sortby=DATE"
        for station in (*HOPE_BEFORE, HOPE_NOW):
            out[f"daily-{station}-{part}.csv"] = (
                f"{GEOMET}climate-daily/items?{page}&CLIMATE_IDENTIFIER={station}&sortby=LOCAL_DATE"
                "&properties=LOCAL_DATE,TOTAL_PRECIPITATION,TOTAL_PRECIPITATION_FLAG"
            )
    for station, first in HOURLY.items():
        for year in range(first, date.today().year + 1):
            out[f"hourly-{station}-{year}.csv"] = (
                f"{GEOMET}climate-hourly/items?f=csv&limit=10000&CLIMATE_IDENTIFIER={station}"
                f"&datetime={year}-01-01%2000:00:00/{year}-12-31%2023:00:00&sortby=LOCAL_DATE"
                "&properties=LOCAL_DATE,TEMP,RELATIVE_HUMIDITY,WIND_SPEED,PRECIP_AMOUNT"
            )
    return out


def fetch(cache: Path) -> None:
    cache.mkdir(parents=True, exist_ok=True)
    for name, url in sources().items():
        target = cache / name
        if target.exists():
            continue
        print("fetching", name, flush=True)
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=600) as response:
            target.write_bytes(response.read())


def table(cache: Path, pattern: str):
    found = sorted(cache.glob(pattern))
    if not found:
        raise SystemExit(f"Nothing in {cache} matches {pattern}: run fetch first")
    for path in found:
        raw = path.read_bytes()
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1252")
        yield from csv.DictReader(io.StringIO(text))


def number(row, key):
    return float(row[key]) if row[key] else None


def flow(cache: Path):
    """The mean flow of each day, m³/s. A day with a level but no flow has no reading."""
    return {
        date.fromisoformat(row["DATE"]): round(float(row["DISCHARGE"]), 2)
        for row in table(cache, "flow-*.csv")
        if row["DISCHARGE"]
    }


def moments(cache: Path):
    """The highest moment of each year, m³/s, for the years it was published."""
    return sorted(
        [row["DATE"][:10], round(float(row["PEAK"]), 1)]
        for row in table(cache, "peaks.csv")
        if row["DATA_TYPE_EN"] == "Discharge" and row["PEAK_CODE_EN"] == "Maximum"
    )


def day_rain(cache: Path):
    """Rain and melted snow of each day at Hope's airport, mm."""
    totals = {}
    for station in (*HOPE_BEFORE, HOPE_NOW):
        for row in table(cache, f"daily-{station}-*.csv"):
            day = date.fromisoformat(row["LOCAL_DATE"][:10])
            # A and F mark the total of several days written down on the last one.
            if not row["TOTAL_PRECIPITATION"] or row["TOTAL_PRECIPITATION_FLAG"] in ("A", "F"):
                continue
            if (day >= HOPE_NOW_FROM) == (station == HOPE_NOW):
                totals.setdefault(day, float(row["TOTAL_PRECIPITATION"]))
    return totals


def by_hour(cache: Path, station: str, reading):
    """Each hour's reading by day, in the station's standard time."""
    days = defaultdict(list)
    for row in table(cache, f"hourly-{station}-*.csv"):
        value = reading(row)
        if value is not None:
            days[date.fromisoformat(row["LOCAL_DATE"][:10])].append(value)
    return days


def running_rain(cache: Path, station: str):
    """The most rain in any 24 hours that end on each day, mm. An hour with no reading adds nothing."""
    hours = {
        datetime.fromisoformat(row["LOCAL_DATE"]): float(row["PRECIP_AMOUNT"])
        for row in table(cache, f"hourly-{station}-*.csv")
        if row["PRECIP_AMOUNT"]
    }
    most = {}
    for hour in hours:
        total = sum(hours.get(hour - timedelta(hours=back), 0) for back in range(24))
        most[hour.date()] = max(most.get(hour.date(), 0), round(total, 1))
    return most


def moisture(row):
    """Fine fuel moisture at rest with the air, %: `equilibriumMoisture` in the toolkit's fire-spread.ts."""
    temperature, humidity = number(row, "TEMP"), number(row, "RELATIVE_HUMIDITY")
    if temperature is None or not humidity:
        return None
    return (
        0.942 * humidity**0.679
        + 11 * math.exp((humidity - 100) / 10)
        + 0.18 * (21.1 - temperature) * (1 - math.exp(-0.115 * humidity))
    )


def spells(days, past, worst, apart):
    """Runs of days past a limit: [first day, days it spans, days past, peak, days from the first to the peak]."""
    runs = []
    for day in sorted(day for day, value in days.items() if past(value)):
        if runs and (day - runs[-1][-1]).days < apart + 1:
            runs[-1].append(day)
        else:
            runs.append([day])
    out = []
    for run in runs:
        peak = worst(days[day] for day in run)
        at = next(day for day in run if days[day] == peak)
        out.append([run[0].isoformat(), (run[-1] - run[0]).days + 1, len(run), round(peak, 1), (at - run[0]).days])
    return out


def record(metric, station, name, days, read=None, **more):
    """One gauge's or station's record against its limits. `days` holds each day's worst reading."""
    limits = LIMITS[metric]
    above = limits["direction"] == "above"
    worst = max if above else min
    past = {
        level: (lambda value, limit=limits[level]: value >= limit if above else value <= limit)
        for level in ("high", "medium")
    }
    years = []
    for year in range(min(days).year, max(days).year + 1):
        found = {day: value for day, value in days.items() if day.year == year}
        years.append(
            [
                year,
                sum(1 for day in found if read is None or read[day] >= HOURS_READ),
                sum(map(past["medium"], found.values())),
                sum(map(past["high"], found.values())),
                round(worst(found.values()), 1) if found else None,
            ]
        )
    apart = APART.get(metric, 1)
    listed = "medium"
    runs = spells(days, past["medium"], worst, apart)
    if len(runs) > LISTED:
        listed, runs = "high", spells(days, past["high"], worst, apart)
    notes = FOLLOWED.get(metric, {})
    lost = set(notes) - {run[0] for run in runs}
    if lost:
        raise SystemExit(f"{metric}: no spell starts on {sorted(lost)}")
    return {
        "metric": metric,
        "station": station,
        "name": name,
        "limits": limits,
        "from": min(days).isoformat(),
        "to": max(days).isoformat(),
        "apart": apart,
        "years": years,
        "listed": listed,
        "spells": runs,
        **({"followed": notes} if notes else {}),
        **more,
    }


def exposures(cache: Path):
    """Reports to the CER of a pipe uncovered or hit by nature between Hope and Merritt: [number, day]."""
    west, south, east, north = CORRIDOR
    out = []
    for row in table(cache, "incidents.csv"):
        try:
            lng, lat = float(row["Longitude"]), float(row["Latitude"])
        except ValueError:
            continue
        natural = "Natural or Environmental Forces" in row["Why It Happened"]
        if west < lng < east and south < lat < north and natural and row["Incident Types"].startswith("Operation Beyond"):
            month, day, year = map(int, row["Reported Date"].split(" ")[0].split("/"))
            out.append([row["Incident Number"], date(year, month, day).isoformat()])
    return sorted(out, key=lambda item: item[1])


def build(cache: Path) -> None:
    records = [record("flow", GAUGE, "Coldwater River near Brookmere", flow(cache), moments=moments(cache))]
    running = running_rain(cache, HOPE_NOW)
    high = LIMITS["rain_24h"]["high"]
    records.append(
        record(
            "rain_24h",
            HOPE_NOW,
            "Hope Airport",
            day_rain(cache),
            hourly={"from": min(running).isoformat(), "spells": spells(running, lambda mm: mm >= high, max, 1)},
        )
    )
    for metric, station, name, reading, worst in (
        ("wind", "1163842", "Kamloops Airport", lambda row: number(row, "WIND_SPEED"), max),
        ("wind", "1160H99", "Blue River", lambda row: number(row, "WIND_SPEED"), max),
        ("fuel_moisture", "1163842", "Kamloops Airport", moisture, min),
        ("fuel_moisture", "1096453", "Prince George Airport", moisture, min),
        ("fuel_moisture", "1160H99", "Blue River", moisture, min),
    ):
        hours = by_hour(cache, station, reading)
        days = {day: worst(values) for day, values in hours.items()}
        records.append(record(metric, station, name, days, {day: len(values) for day, values in hours.items()}))
    text = json.dumps({"records": records, "incidents": exposures(cache)}, separators=(",", ":"), ensure_ascii=False)
    OUT.write_text(text + "\n")
    print(OUT.name, round(OUT.stat().st_size / 1024), "KB")
    for item in records:
        print(item["metric"], item["name"], item["from"], item["to"], len(item["spells"]), "spells at", item["listed"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["fetch", "build"])
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    {"fetch": fetch, "build": build}[args.step](args.cache)
