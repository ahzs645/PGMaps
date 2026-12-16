#!/usr/bin/env python3
"""Read which runs a resort reports closed, for the no-go marks on /dev/ski-hills.

    python3 scripts/ski-hills/read_report.py [hill ...]

Reads the resort's public lifts and grooming page once and writes `data/<hill>-report.json`: each
run's reported state and the heights it holds between, since a long run is reported by section.
Run by hand. The page prints the report's date and never calls it live; do not schedule this
without the resort's agreement.
"""

import html
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "src" / "pages" / "dev-ski-hills" / "data"
USER_AGENT = "ski-hill-map-builder/1.0"

# The page's own state classes. "Marginal" carries a warning sign there, not the cross of a closed run.
STATES = {"closed": "closed", "standby": "marginal", "groomed": "groomed", "open": "open"}

# Each section of the report: the lifts whose lower ends bound it (bottom, top), and what the resort's
# trail map calls that stretch of a run with more than one.
REPORTS = {
    "revelstoke": {
        "url": "https://www.revelstokemountainresort.com/mountain/conditions/lifts-grooming",
        "sections": {
            "Stoke Chair": ("The Stoke", None, "Upper"),
            "Stellar Chair": ("Stellar", None, None),
            "Ripper Chair": ("The Ripper", None, None),
            "Stoke Base to Revelation Lodge": ("Revelation Gondola - Upper", "The Stoke", "Mid"),
            "Revelation Lodge to Village Base": (None, "Revelation Gondola - Upper", "Lower"),
        },
    }
}


def text(markup):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", markup))).strip()


def read(hill_id):
    report = REPORTS[hill_id]
    lifts = {lift["name"]: lift["bottomM"] for lift in json.loads((DATA / f"{hill_id}.json").read_text())["lifts"]}
    request = urllib.request.Request(report["url"], headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        page = response.read().decode("utf-8")

    stamp = re.search(r"\b(20\d\d-\d\d-\d\d) (\d\d:\d\d):\d\d\b", text(page))
    if not stamp:
        raise SystemExit(f"{hill_id}: the report has no date; the page has changed")
    rows, section = [], None
    pattern = r'<h2[^>]*>(.*?)</h2>|class="run-name"[^>]*>(.*?)</td>.*?run-status--([\w-]+)"'
    for heading, name, state in re.findall(pattern, page, re.S):
        if heading:
            section = text(heading)
            continue
        if section not in report["sections"]:
            raise SystemExit(f"{hill_id}: unknown section {section!r}")
        if state not in STATES:
            raise SystemExit(f"{hill_id}: unknown state {state!r} for {text(name)}")
        bottom, top, stretch = report["sections"][section]
        low, high = (lifts[lift] if lift else None for lift in (bottom, top))
        rows.append({"name": text(name), "state": STATES[state], "section": stretch, "lowM": low, "highM": high})
    if not rows:
        raise SystemExit(f"{hill_id}: no runs in the report; the page has changed")

    result = {
        "source": report["url"],
        "reported": f"{stamp[1]}T{stamp[2]}",
        "read": datetime.now(timezone.utc).isoformat(timespec="minutes"),
        "runs": rows,
    }
    path = DATA / f"{hill_id}-report.json"
    path.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n")
    closed = sum(1 for row in rows if row["state"] == "closed")
    print(f"{hill_id}: report of {result['reported']}, {len(rows)} rows, {closed} closed")


if __name__ == "__main__":
    for item in sys.argv[1:] or list(REPORTS):
        read(item)
