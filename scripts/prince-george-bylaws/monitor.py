"""Observe register metadata and the PDFs used by the municipal screen. Never replace a reviewed edition."""

import argparse
import csv
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "docs/research/prince-george-bylaws"
OUT = ROOT / "src/maps/bcassessment/bylaws/municipal"
TRACKED = [
    "7850",
    "9525",
    "8618",
    "9030",
    "6343",
    "8390",
    "9482",
    "8285",
    "9423",
    "7202",
    "8065",
    "7661",
    "9507",
    "7557",
    "7825",
]


def source_id(row):
    return row["number"].split(",")[0].strip()


def inventory():
    with (BASE / "bylaws.csv").open(encoding="utf-8") as f:
        return list(csv.DictReader(f))


def compare(old, new):
    before = {r["record_id"]: r for r in old}
    after = {r["record_id"]: r for r in new}
    if not before or not after or len(before) != len(old) or len(after) != len(new):
        raise ValueError("Missing or duplicate register records")
    changes = []
    for key in sorted(before.keys() | after.keys()):
        a, b = before.get(key), after.get(key)
        if not a:
            kind = "added"
        elif not b:
            kind = "missing"
        elif any(a[k] != b[k] for k in ("title", "number", "adopted")):
            kind = "modified"
        else:
            continue
        changes.append(
            {
                "id": key,
                "kind": kind,
                "number": (b or a)["number"],
                "title": (b or a)["title"],
                "possible_repeal": "repeal" in (b or a)["title"].lower(),
                "possible_amendment": "amend" in (b or a)["title"].lower(),
            }
        )
    return changes


def pdf(row, work):
    from corpus import ATTACHMENT_LINKS, get
    from lxml import html

    name = row["record_id"]
    base = row["record_url"]
    doc = html.fromstring(get(base, work / (name + ".html")))
    if not doc.xpath('//article//*[contains(@class,"field--name-field-bylaw-number")]'):
        raise ValueError("Bylaw record unavailable")
    urls = list(
        dict.fromkeys(urljoin(base, a.get("href")) for a in doc.xpath(ATTACHMENT_LINKS))
    )
    if urls != ([row["document_urls"]] if row["document_urls"] else []):
        return "attachment list changed"
    if not urls:
        return "no attachment"
    link = urlsplit(urls[0])
    if link.scheme != "https" or link.hostname != "www.princegeorge.ca":
        raise ValueError("Unrecognized PDF host")
    data = get(urls[0], work / (name + ".pdf"))
    if (
        not data.startswith(b"%PDF")
        or sha256(data).hexdigest() != row["document_sha256"]
    ):
        return "PDF changed"
    return "matched"


def council_evidence(work):
    """Check the archive separately from the register, keeping documents outside Git."""
    from collect_amendment_exhibits import fetch

    packets = json.loads((OUT / "contracts.json").read_text())
    cases = json.loads((BASE / "council-variances.json").read_text())
    sources = [(item["minutes"], item["pdfSha256"]) for item in cases]
    for record in packets:
        for part in ("packet", "minutes"):
            sources.append((record[part]["url"], record[part]["sha256"]))
    checked = {}
    for url, expected in sources:
        pdf_url = url.split("#")[0]
        if pdf_url not in checked:
            try:
                data = fetch(pdf_url, work / f"minutes-{len(checked)}.pdf")
                checked[pdf_url] = sha256(data).hexdigest() if data.startswith(b"%PDF") else None
            except OSError:
                checked[pdf_url] = None
        if expected != checked[pdf_url]:
            raise ValueError(f"Council source changed or unavailable: {pdf_url}")
    return checked


def preserve_dates(stamp, previous):
    """Support only individually observed dates with identical evidence."""
    if previous and all(previous.get(key) == stamp[key] for key in ("records", "catalogue", "inventory", "documents")):
        dates = set(previous.get("previous", [])) | {previous["observed"]}
        if max(dates) > stamp["observed"]:
            raise ValueError("Refusing to backdate an observation")
        stamp["previous"] = sorted(dates - {stamp["observed"]})
    else:
        stamp["previous"] = []
    return stamp


def main():
    from corpus import fetch_register
    from lxml.etree import LxmlError

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument(
        "--all-pdfs", action="store_true", help="Check every indexed attachment"
    )
    parser.add_argument(
        "--record",
        action="store_true",
        help="Record a clean public observation for screening",
    )
    args = parser.parse_args()
    rows = inventory()
    target = [r for r in rows if source_id(r) in TRACKED]
    if sorted(source_id(r) for r in target) != sorted(TRACKED):
        raise ValueError("Missing or ambiguous core source")
    start = datetime.now(ZoneInfo("America/Vancouver"))
    report = {
        "checkedAt": start.isoformat(),
        "records": 0,
        "changes": [],
        "documents": {},
        "errors": [],
        "clean": False,
    }
    with TemporaryDirectory() as tmp, ThreadPoolExecutor(3) as pool:
        work = Path(tmp)
        try:
            current, pages = fetch_register(work, pool, True)
            report.update(
                records=len(current), pages=pages, changes=compare(rows, current)
            )
        except (OSError, ValueError, KeyError, LxmlError) as error:
            report["errors"].append(str(error))

        def inspect(row):
            try:
                return pdf(row, work)
            except (OSError, ValueError, KeyError, LxmlError) as error:
                return "unavailable: " + str(error)

        check = (
            rows
            if args.all_pdfs
            else target + [r for r in rows if not r["document_urls"]]
        )
        for row, status in zip(check, pool.map(inspect, check)):
            report["documents"][row["record_id"]] = {
                "number": row["number"],
                "status": status,
            }
            if status != "matched" and not (
                status == "no attachment" and row["status"] == "no_pdf_listed"
            ):
                report["errors"].append(row["number"] + " " + status)
        try:
            report["council"] = council_evidence(work)
        except (ValueError, OSError) as error:
            report["errors"].append(str(error))
    if datetime.now(ZoneInfo("America/Vancouver")).date() != start.date():
        report["errors"].append("Date changed during observation")
    report["clean"] = not (report["errors"] or report["changes"])
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(
        f"{report['records']} register rows, {len(report['changes'])} metadata changes, {len(report['errors'])} problems"
    )
    if not report["clean"]:
        raise SystemExit(1)
    if args.record:
        stamp = {
            "observed": start.date().isoformat(),
            "records": len(rows),
            "catalogue": sha256((OUT / "catalogue.json").read_bytes()).hexdigest(),
            "inventory": sha256((BASE / "bylaws.csv").read_bytes()).hexdigest(),
            "documents": {source_id(r): r["document_sha256"] for r in target},
        }
        path = OUT / "observation.json"
        previous = json.loads(path.read_text()) if path.exists() else None
        path.write_text(json.dumps(preserve_dates(stamp, previous), indent=2) + "\n")


if __name__ == "__main__":
    main()
