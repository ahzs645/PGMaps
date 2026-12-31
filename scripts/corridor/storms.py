"""Set the corridor twin's river model on earlier storms, and measure how far off it usually is.

    python scripts/corridor/storms.py CACHE   # CACHE is record.py's; writes src/pages/dev-corridor/twin/data/storms.json

Needs only the standard library, and the hourly rain at Hope and daily flows that `record.py fetch` keeps.

The rule below was written down, and committed, before the script was run or its effect on the replay of 14 November
2021 was seen. It was written by somebody who knew how that flood ended, which no rule can undo: so nothing in it is
fitted to that flood, and nothing after October 2021 is read.

1. Storms. Every hour from October to January, December 2012 to October 2021, that ends 24 h with 50 mm of rain or more
   at Hope Airport. Such hours less than 72 h apart are one storm. Spring is left out: snowmelt fills the river then.
2. Run. The model starts at 00:00 three days before the day of the first such hour, as the replay does, at the gauge's
   mean flow of the day before that. It falls back to that same flow. Days run on Pacific standard time.
3. Score. The days from that first hour's day to two days after the last hour's. The error of a day is the log of model
   over gauge, so twice as much and half as much count alike. A storm's error is the root of its mean square, and each
   storm weighs the same.
4. Left out. A storm with a scored day that has no flow, is under ice or was read for part of the day, and one with
   more than 6 hours of its rain missing. Fewer missing hours count as dry.
5. Form. Gain alone is fitted, with `keep` 26 h and `loss` 1 mm an hour as they were set by hand. One more setting is
   tried two ways: `keep`, or ground that must first get wet (`wet`, mm). The better of the two is used only if it cuts
   the error on storms left out by a tenth or more.
6. Error. One storm is left out at a time, the model is fitted to the rest, and the storm's highest daily mean is held
   to the gauge's. The outlook's best estimate keeps the fitted gain. Each run of the ensemble divides it by one of
   those ratios, taken at even steps through the sorted list in a fixed shuffled order, so the spread is the measured one.
7. Confidence on the page, out of 4: 3 if eight in ten of those ratios are within 1.5 times, 2 if within 2 times, or 1.
"""

import argparse
import json
import math
from datetime import date, datetime, timedelta
from pathlib import Path

from record import GAUGE, HOPE_NOW, table

OUT = Path(__file__).resolve().parents[2] / "src/pages/dev-corridor/twin/data/storms.json"
FIRST, LAST = datetime(2012, 12, 1), datetime(2021, 11, 1)
MONTHS = (10, 11, 12, 1)
STORM_MM, APART_H, LEAD_DAYS, TAIL_DAYS, MISSING_H = 50, 72, 3, 2, 6
BY_HAND = {"keep": 26, "loss": 1, "wet": 0}
# Steps of 2% to 5%: finer than the error by far.
GAINS = [1.02**i for i in range(0, 350)]
KEEPS = [6 * 1.05**i for i in range(0, 58)]
WETS = [2 * 1.1**i for i in range(0, 57)]
WORTH = 0.9
HOUR, DAY = timedelta(hours=1), timedelta(days=1)


def readings(cache: Path):
    """Hourly rain by the hour it ends at, daily flow, and the days whose flow is not a full reading."""
    rain = {
        datetime.fromisoformat(row["LOCAL_DATE"]): float(row["PRECIP_AMOUNT"])
        for row in table(cache, f"hourly-{HOPE_NOW}-*.csv")
        if row["PRECIP_AMOUNT"] and datetime.fromisoformat(row["LOCAL_DATE"]) < LAST
    }
    flow, poor = {}, set()
    for row in table(cache, "flow-*.csv"):
        day = date.fromisoformat(row["DATE"][:10])
        if row["DISCHARGE"] and day < LAST.date():
            flow[day] = float(row["DISCHARGE"])
            if row["DISCHARGE_SYMBOL_EN"] in ("Ice Conditions", "Partial Day"):
                poor.add(day)
    return rain, flow, poor


def storms(cache: Path):
    rain, flow, poor = readings(cache)
    runs, hour = [], FIRST
    while hour < LAST:
        if hour.month in MONTHS and sum(rain.get(hour - back * HOUR, 0) for back in range(24)) >= STORM_MM:
            if runs and hour - runs[-1][1] < APART_H * HOUR:
                runs[-1][1] = hour
            else:
                runs.append([hour, hour])
        hour += HOUR
    kept, left = [], []
    for first, last in runs:
        # A reading at 00:00 is the last hour of the day before.
        first_day, last_day = (first - HOUR).date(), (last - HOUR).date()
        start = first_day - LEAD_DAYS * DAY
        days = [first_day + i * DAY for i in range((last_day - first_day).days + TAIL_DAYS + 1)]
        begin = datetime.combine(start, datetime.min.time())
        hours = [begin + (i + 1) * HOUR for i in range(((days[-1] - start).days + 1) * 24)]
        missing = sum(hour not in rain for hour in hours)
        before = start - DAY
        why = (
            "no full flow reading"
            if any(day not in flow or day in poor for day in (before, *days))
            else "rain missing"
            if missing > MISSING_H
            else None
        )
        if why:
            left.append([first_day.isoformat(), why])
            continue
        kept.append(
            {
                "day": first_day.isoformat(),
                "start": start.isoformat(),
                "before": round(flow[before], 2),
                "rain": [round(rain.get(hour, 0), 1) for hour in hours],
                # Whole days from the start of the run to the first one scored.
                "from": LEAD_DAYS,
                "flow": [round(flow[day], 2) for day in days],
            }
        )
    return kept, left


def response(storm, keep, loss, wet):
    """Mean of each scored day for a gain of 1, over the flow it started from. Flow is that flow plus gain times this."""
    decay, over, store, hourly = math.exp(-1 / keep), 0.0, 0.0, []
    for rain in storm["rain"]:
        store = store * 0.988 + rain
        share = store / (store + wet) if store else 0
        over = over * decay + max(0, rain - loss) * share * (1 - decay)
        hourly.append(over)
    return [sum(hourly[day * 24 : day * 24 + 24]) / 24 for day in range(storm["from"], len(hourly) // 24)]


def error(storm, unit, gain):
    logs = [math.log((storm["before"] + gain * u) / seen) for u, seen in zip(unit, storm["flow"])]
    return sum(value * value for value in logs) / len(logs)


class Shape:
    """One form of the model with every storm's error at every gain worked out once."""

    def __init__(self, found, **settings):
        self.settings = {**BY_HAND, **settings}
        self.units = [response(storm, **self.settings) for storm in found]
        self.errors = [[error(s, unit, gain) for gain in GAINS] for s, unit in zip(found, self.units)]

    def fit(self, without=None):
        sums = [sum(row[g] for i, row in enumerate(self.errors) if i != without) for g in range(len(GAINS))]
        best = min(range(len(GAINS)), key=sums.__getitem__)
        return sums[best], best


def fit(shapes, without=None):
    """The shape and the gain with the least error, over all storms or all but one."""
    found = [(*shape.fit(without), shape) for shape in shapes]
    _, gain, shape = min(found, key=lambda item: item[0])
    return shape, gain


def held_out(found, shapes):
    """Root mean square error on storms left out, and each one's highest day, model over gauge."""
    squares, ratios = [], []
    for i, storm in enumerate(found):
        shape, gain = fit(shapes, i)
        squares.append(shape.errors[i][gain])
        ratios.append(max(storm["before"] + GAINS[gain] * u for u in shape.units[i]) / max(storm["flow"]))
    return math.sqrt(sum(squares) / len(squares)), ratios


def main(cache: Path) -> None:
    found, left = storms(cache)
    print(len(found), "storms;", "left out:", left)
    forms = {
        "gain": [Shape(found)],
        "keep": [Shape(found, keep=keep) for keep in KEEPS],
        "wet": [Shape(found, wet=wet) for wet in WETS],
    }
    tried = {name: held_out(found, shapes) for name, shapes in forms.items()}
    second = min(("keep", "wet"), key=lambda name: tried[name][0])
    form = second if tried[second][0] <= WORTH * tried["gain"][0] else "gain"
    shape, gain = fit(forms[form])
    ratios = sorted(tried[form][1])
    middle = (ratios[(len(ratios) - 1) // 2] + ratios[len(ratios) // 2]) / 2
    within = lambda times: sum(1 / times <= ratio <= times for ratio in ratios) / len(ratios)
    confidence = 3 if within(1.5) >= 0.8 else 2 if within(2) >= 0.8 else 1
    for storm, ratio in zip(found, tried[form][1]):
        print(storm["day"], f"{sum(storm['rain']):.0f} mm, gauge {max(storm['flow']):.0f}, model over gauge {ratio:.2f}")
    print({name: round(value[0], 3) for name, value in tried.items()}, "uses", form)
    print(f"median {middle:.2f}, range {ratios[0]:.2f} to {ratios[-1]:.2f}, within 1.5x {within(1.5):.0%}, 2x {within(2):.0%}")
    out = {
        "gauge": GAUGE,
        "station": HOPE_NOW,
        "model": {key: round(value, 2) for key, value in {"gain": GAINS[gain], **shape.settings}.items()},
        "form": form,
        "errors": {name: round(value[0], 3) for name, value in tried.items()},
        "confidence": confidence,
        "storms": [{**storm, "ratio": round(ratio, 3)} for storm, ratio in zip(found, tried[form][1])],
        "left": left,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(out["model"], OUT.name, round(OUT.stat().st_size / 1024), "KB")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cache", type=Path)
    main(parser.parse_args().cache)
