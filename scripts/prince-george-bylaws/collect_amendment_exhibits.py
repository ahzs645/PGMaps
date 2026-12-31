#!/usr/bin/env python3
"""Find original zoning attachments in the public Prince George Council archive."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import json
from pathlib import Path
import re
import subprocess
from threading import Lock
import time
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit

from lxml import html

BASE = "https://pub-princegeorge.escribemeetings.com"
TYPES = ("Regular Council Meeting", "Special Council Meeting", "Public Hearing")
BYLAW = re.compile(r"(?:\bbylaw\s*(?:no\.?\s*)?|\b(?:bl|bylaw)[ _-]*|^)(\d{4})(?!\d)", re.I)
ZONING = re.compile(r"(?:rezoning|rezone|zoning bylaw|zoning amendment|\bRZ\d{6}\b)", re.I)
FILE = re.compile(r"filestream\.ashx$", re.I)
REQUEST_SPACING_SECONDS = 1.5
request_lock = Lock()
last_request = 0.0


def pace_requests():
    global last_request
    with request_lock:
        time.sleep(max(0, REQUEST_SPACING_SECONDS - (time.monotonic() - last_request)))
        last_request = time.monotonic()


def fetch(url, dest, payload=None):
    if urlsplit(url).netloc != urlsplit(BASE).netloc:
        raise ValueError(f"Unexpected Council archive host: {url}")
    if dest.exists():
        return dest.read_bytes()
    for attempt in range(3):
        params = ["curl", "--silent", "--show-error", "--max-time", "25", "--write-out", "\n%{http_code}", url]
        if payload:
            params += ["--header", "Content-Type: application/json; charset=utf-8", "--data-binary", "@-"]
        pace_requests()
        result = subprocess.run(params, input=payload, capture_output=True, check=False)
        data, _, code = result.stdout.rpartition(b"\n")
        if result.returncode == 0 and code == b"200":
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            return data
        if attempt == 2 or code in {b"403", b"404", b"410"}:
            raise OSError(f"Archive response {code.decode(errors='replace')} for {url}")
        time.sleep(45 if code == b"429" else attempt + 1)


def meeting_list(year, kind, cache):
    out = {}
    page = 1
    while True:
        params = json.dumps({"type": kind, "pageNumber": page}).encode()
        path = cache / "meetings" / f"{year}-{kind.replace(' ', '-')}-{page}.json"
        data = json.loads(fetch(f"{BASE}/MeetingsCalendarView.aspx/PastMeetings?Year={year}", path, params))["d"]
        meetings = data["Meetings"]
        if not meetings:
            break
        for meeting in meetings:
            if str(meeting["Year"]) == str(year):
                out[meeting["Id"]] = meeting
        if len(out) >= int(data["TotalCount"]):
            break
        page += 1
        if page > 12:
            raise ValueError(f"Unexpected archive pagination for {year} {kind}")
    return list(out.values())


def attachment_id(href):
    absolute = urljoin(BASE, href or "")
    info = urlsplit(absolute)
    docid = (parse_qs(info.query).get("DocumentId") or [""])[0]
    return docid if info.netloc == urlsplit(BASE).netloc and FILE.search(info.path) and docid.isdigit() else ""


def scan(meeting, cache, ids):
    links = [l for packet in meeting.get("AllCategorizedMeetingLinks", []) for l in packet.get("Package", [])]
    primary = {l["Type"]: l["Url"] for l in links if l["Format"] == "HTML" and l["Type"] in {"Merged", "Agenda"}}
    relative = primary.get("Merged") or primary.get("Agenda")
    if not relative:
        return []
    url = urljoin(BASE, relative)
    tree = html.fromstring(fetch(url, cache / "agenda" / f"{meeting['Id']}.html"))
    adopted_match = datetime.strptime(meeting["DateLong"], "%B %d, %Y").date().isoformat()
    found = []
    for a in tree.xpath("//a[@href]"):
        docid = attachment_id(a.get("href"))
        if not docid:
            continue
        title = " ".join(a.text_content().split()) or (a.get("data-original-title") or "").strip()
        actual = {m.group(1) for m in BYLAW.finditer(title)} & ids
        contexts = a.xpath('ancestor::div[contains(concat(" ", normalize-space(@class), " "), " AgendaItem ")][1]')
        item = " ".join(contexts[0].text_content().split()) if contexts else ""
        related = ({m.group(1) for m in BYLAW.finditer(item)} & ids) if item and ZONING.search(item) else set()
        category = "bylaw" if actual else "report"
        if category == "report" and not re.search(r"report|application|staff|minutes", title, re.I):
            continue
        for number in sorted(actual or related):
            found.append((number, {
                "id": docid, "title": title, "meetingDate": adopted_match, "agenda": url,
                "kind": category,
            }))
    return found


def preferred_documents(rows, manifest):
    """Keep alternate copies in the index. Download one agenda bylaw and one related report per number."""
    def priority(doc, adopted):
        when = datetime.fromisoformat(doc["meetingDate"]).date()
        delta = (adopted - when).days
        final = bool(re.search(r"final|certified|cert_fr|original", doc["title"], re.I))
        return (abs(delta), delta < 0, not final, -int(doc["id"]))

    bylaw, reports = {}, {}
    for row in rows:
        date = datetime.fromisoformat(row["adopted"]).date()
        candidates = manifest.get(row["number"], [])
        originals = [doc for doc in candidates if doc["kind"] == "bylaw"]
        supporting = [doc for doc in candidates if doc["kind"] == "report"]
        if originals:
            best = min(originals, key=lambda doc: priority(doc, date))
            bylaw[best["id"]] = best
        if supporting:
            best = min(supporting, key=lambda doc: priority(doc, date))
            reports[best["id"]] = best
    return list(dict.fromkeys([*bylaw, *reports]))


def run(register, cache, output, workers, skip_download):
    rows = json.loads(register.read_text())
    ids = {row["number"] for row in rows}
    years = sorted({int(row["adopted"][:4]) for row in rows}, reverse=True)
    listing = [(year, kind) for year in years for kind in TYPES]
    meetings, problems = {}, []
    candidates = defaultdict(dict)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = [(task, pool.submit(meeting_list, *task, cache)) for task in listing]
        for (year, kind), request in results:
            try:
                meetings.update({m["Id"]: m for m in request.result()})
            except Exception as exc:
                problems.append({"stage": "list", "year": year, "type": kind, "detail": str(exc)})
        print(f"Found {len(meetings)} meeting records across {years[-1]}–{years[0]}", flush=True)
        results = [(m, pool.submit(scan, m, cache, ids)) for m in meetings.values()]
        for m, request in results:
            try:
                for number, candidate in request.result():
                    old = candidates[number].get(candidate["id"])
                    if not old or (old["kind"] == "report" and candidate["kind"] == "bylaw"):
                        candidates[number][candidate["id"]] = candidate
            except Exception as exc:
                problems.append({"stage": "agenda", "id": m["Id"], "detail": str(exc)})
        print(f"Found attachments for {len(candidates)} amendments", flush=True)
        manifest = {n: sorted(docs.values(), key=lambda doc: (doc["kind"], doc["meetingDate"], doc["id"]))
                    for n, docs in sorted(candidates.items())}
        year_counts = defaultdict(int)
        for meeting in meetings.values():
            year_counts[str(meeting["Year"])] += 1
        report = {"meetingsByYear": dict(sorted(year_counts.items())), "sources": manifest, "errors": problems}
        output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        if not skip_download:
            docs = preferred_documents(rows, manifest)
            print(f"Downloading {len(docs)} preferred attachments", flush=True)
            results = [(id, pool.submit(fetch, f"{BASE}/filestream.ashx?{urlencode({'DocumentId':id})}", cache / "pdf" / f"{id}.pdf")) for id in docs]
            for id, request in results:
                try:
                    if not request.result().startswith(b"%PDF"):
                        raise ValueError("Attachment was not a PDF")
                except Exception as exc:
                    problems.append({"stage": "attachment", "id": id, "detail": str(exc)})
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(f"Wrote {output} ({len(problems)} archive query issues)", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("register", type=Path)
    parser.add_argument("cache", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--skip-download", action="store_true")
    args = parser.parse_args()
    run(args.register, args.cache, args.output, args.workers, args.skip_download)
