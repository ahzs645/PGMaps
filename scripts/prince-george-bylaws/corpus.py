#!/usr/bin/env python3
"""Index and extract documents linked by the City of Prince George bylaw register."""

import argparse
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
from tempfile import NamedTemporaryFile
import time
from urllib.parse import parse_qs, urljoin, urlsplit
from urllib.request import Request, urlopen

from lxml import html

REGISTER = "https://www.princegeorge.ca/city-services/bylaw-enforcement/bylaws"
USER_AGENT = "pg-law municipal bylaw index researcher"
ATTACHMENT_LINKS = (
    '//article//*[contains(@class,"field--name-field-")]/'
    'descendant::a[@href and (@type="application/pdf" or '
    'contains(translate(@href,"PDF","pdf"),".pdf"))]'
)
SIGNALS = {
    "closure or dedication": r"\b(?:road|highway|lane|street) clos(?:ure|ing)\b|\bremove highway dedication\b",
    "zoning": r"\b(?:re)?zoning\b|\bland use contract\b|\bsiting and use\b",
    "community plan": r"\bofficial community plan\b|\bland use plan\b",
    "parcel or service area": r"\b(?:parcel tax|local (?:area|service|improvement)|specified area|service area|boundary extension|annexation|benefit(?:ting|ing) area|tax exemption|business improvement area)\b",
    "development": r"\b(?:development (?:permit|cost charge|procedures|approval)|subdivision|building bylaw|floodplain|sign bylaw|heritage|soil removal)\b",
    "infrastructure": r"\b(?:highways?|traffic|parking|water|sewer|drainage|stormwater|street|sidewalk|transit|garbage collection)\b",
    "environment and public space": r"\b(?:park(?:s)?|cemeter(?:y|ies)|animal|public places?|tree|riparian|smoke|air quality|fireworks|noise|open (?:air|burning))\b",
}
TEXT_SIGNALS = {
    "legal land description": r"\b(?:district lot|parcel identifier|cadastral|plan (?:[A-Z]{2,4} )?\d{3,}|statutory right of way)\b",
    "schedule or map": r"\b(?:as shown on|as outlined on|zoning map|schedule\s+[a-z0-9]+\s+(?:map|area|plan)|map attached)\b",
    "mapped or named area": r"\b(?:floodplain|development permit area|service area|zone boundary|zoning boundary|municipal boundary|riparian)\b",
}


def digest(data):
    return sha256(data).hexdigest()


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as file:
        staging = Path(file.name)
        try:
            file.write(data)
            file.close()
            staging.replace(path)
        finally:
            staging.unlink(missing_ok=True)


def json_file(path, data):
    save(path, (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode())


def get(url, cache, refresh=False):
    if cache.exists() and not refresh:
        return cache.read_bytes()
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=40) as response:
                data = response.read()
            save(cache, data)
            return data
        except OSError as error:
            if getattr(error, "code", None) in (401, 403, 404, 410) or attempt == 2:
                raise
            time.sleep(2 ** attempt)


def clean(value):
    return " ".join(value.split())


def register_signals(record):
    text = f'{record["title"]} {record.get("record_description") or record["register_description"]}'
    return [name for name, pattern in SIGNALS.items() if re.search(pattern, text, re.I)]


def gis_review_hint(record):
    title = record["title"]
    tags = set(record["register_signals"])
    documents = record["documents"]
    if re.search(r"\b(?:loan authorization|reserve fund|equipment financing)\b", title, re.I):
        return "project or finance context"
    if tags.intersection({"closure or dedication", "zoning", "community plan", "parcel or service area"}):
        return "boundary or parcel candidate"
    if tags or any(any(doc.get("spatial_signals", {}).values()) for doc in documents):
        return "site or layer candidate"
    if record["status"] != "indexed" or any(doc["status"] in ("needs_ocr", "document_error") for doc in documents):
        return "source review needed"
    return "no spatial signal spotted"


def listing(data):
    tree = html.fromstring(data)
    rows = []
    for row in tree.xpath('//div[contains(@class,"view-id-bylaws")]//tbody/tr'):
        cells = row.xpath("./td")
        if len(cells) != 4:
            raise ValueError("Unexpected City register table layout")
        links = cells[0].xpath("./a[@href]")
        if len(links) != 1 or not re.fullmatch(r"/node/\d+", links[0].get("href")):
            raise ValueError("Unexpected City register record link")
        title, number, adopted, description = [clean(cell.text_content()) for cell in cells]
        rows.append({
            "record_id": links[0].get("href").split("/")[-1],
            "title": title, "number": number,
            "adopted": datetime.strptime(adopted, "%m/%d/%Y").date().isoformat() if adopted else "",
            "register_description": description, "record_url": urljoin(REGISTER, links[0].get("href")),
        })
    pages = tree.xpath('//li[contains(@class,"pager__item--last")]/a/@href')
    last_page = int(parse_qs(urlsplit(pages[0]).query)["page"][0]) if pages else 0
    if not rows:
        raise ValueError("City register returned no records")
    return rows, last_page


def fetch_register(cache, pool, refresh):
    def fetch_page(page):
        data = get(f"{REGISTER}?page={page}", cache / "register" / f"{page}.html", refresh)
        rows, last = listing(data)
        for row in rows:
            row["register_page"] = page + 1
        return rows, last

    first, last = fetch_page(0)
    register = [first, *(rows for rows, _ in pool.map(fetch_page, range(1, last + 1)))]
    records = [row for page in register for row in page]
    if len({row["record_id"] for row in records}) != len(records):
        raise ValueError("Register pages contain duplicate records. Rerun with --refresh.")
    return records, len(register)


def extract_pdf(path, out):
    proc = subprocess.run(
        ["pdftotext", "-layout", "-enc", "UTF-8", str(path), "-"],
        check=True, capture_output=True, timeout=120,
    )
    text = proc.stdout.decode("utf-8")
    pages = text.removesuffix("\f").split("\f")
    low_text = [i for i, page in enumerate(pages, 1) if len(re.findall(r"[A-Za-z]{3,}", page)) < 8]
    save(out, proc.stdout)
    return pages, low_text


def process_record(record, root, refresh):
    key = record["record_id"]
    folder = root / "records" / key
    result = {
        **record,
        "record_description": "",
        "register_signals": register_signals(record),
        "instrument_kind": (
            "amendment" if re.search(r"\bamend(?:ment|ing)\b", record["title"], re.I)
            else "repeal" if re.search(r"\brepeal\b", record["title"], re.I)
            else "other"
        ),
        "documents": [],
    }
    try:
        data = get(record["record_url"], folder / "record.html", refresh)
        tree = html.fromstring(data)
        if not tree.xpath('//article//*[contains(@class,"field--name-field-bylaw-number")]'):
            raise ValueError("City record lacks the bylaw number field")
        descriptions = tree.xpath(
            '//article//*[contains(@class,"field--name-field-description")]'
            '//*[contains(@class,"field__item")]'
        )
        if descriptions:
            result["record_description"] = clean(descriptions[0].text_content())
            result["register_signals"] = register_signals(result)
        links = tree.xpath(ATTACHMENT_LINKS)
        urls = dict.fromkeys(urljoin(record["record_url"], link.get("href")) for link in links)
    except (OSError, ValueError) as error:
        return {**result, "status": "record_error", "error": str(error)}
    for i, url in enumerate(urls, 1):
        doc = {"url": url}
        try:
            # Include URL identity in cache keys so a replacement link cannot reuse old bytes.
            stem = f"{i}-{digest(url.encode())[:12]}"
            pdf = folder / f"{stem}.pdf"
            payload = get(url, pdf, refresh)
            if b"%PDF-" not in payload[:1024]:
                pdf.unlink(missing_ok=True)
                raise ValueError("Attachment did not return a PDF")
            doc.update(sha256=digest(payload), size_bytes=len(payload), local_pdf=str(pdf.relative_to(root)))
            out = folder / f"{stem}.txt"
            pages, low = extract_pdf(pdf, out)
            doc.update(
                status="needs_ocr" if len(low) == len(pages) else "text_extracted",
                local_text=str(out.relative_to(root)), pages=len(pages), low_text_pages=low,
                spatial_signals={
                    name: [i for i, page in enumerate(pages, 1) if re.search(pattern, clean(page), re.I)]
                    for name, pattern in TEXT_SIGNALS.items()
                },
            )
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            doc.update(status="document_error", error=str(error))
        result["documents"].append(doc)
    return {**result, "status": "indexed" if urls else "no_pdf_listed"}


def write_index(output, records):
    fields = [
        "record_id", "number", "title", "adopted", "instrument_kind", "register_page",
        "status", "gis_review_hint", "register_signals", "spatial_signals", "document_urls", "document_sha256",
        "document_status", "page_count", "low_native_text_pages", "ocr_text_pages",
        "remaining_low_text_pages", "record_url",
    ]
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        for record in records:
            docs = record["documents"]
            row = {key: record.get(key, "") for key in fields}
            row["gis_review_hint"] = gis_review_hint(record)
            row["register_signals"] = "; ".join(record["register_signals"])
            row["spatial_signals"] = "; ".join(sorted({k for doc in docs for k, pages in doc.get("spatial_signals", {}).items() if pages}))
            for field, key in (("document_urls", "url"), ("document_sha256", "sha256"), ("document_status", "status")):
                row[field] = " | ".join(doc.get(key, "") for doc in docs)
            row["page_count"] = sum(doc.get("pages", 0) for doc in docs)
            row["low_native_text_pages"] = sum(len(doc.get("low_text_pages", [])) for doc in docs)
            row["ocr_text_pages"] = sum(len(doc.get("ocr_pages", [])) for doc in docs)
            row["remaining_low_text_pages"] = sum(
                len(doc.get("remaining_low_text_pages", doc.get("low_text_pages", []))) for doc in docs
            )
            writer.writerow(row)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot-date", required=True, type=lambda value: datetime.strptime(value, "%Y-%m-%d").date().isoformat())
    parser.add_argument("--root", type=Path, default=Path("work"))
    parser.add_argument("--index", type=Path, default=Path("data/bylaws.csv"))
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--refresh", action="store_true", help="Re-fetch register pages, record pages and PDFs")
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        records, page_count = fetch_register(args.root, pool, args.refresh)
        print(f"Read {len(records)} City records across {page_count} register pages", flush=True)
        processed = []
        for record in pool.map(lambda row: process_record(row, args.root, args.refresh), records):
            processed.append(record)
            if len(processed) % 50 == 0:
                print(f"Processed {len(processed)} records", flush=True)
    json_file(args.root / "corpus.json", {
        "schema": "pg-law-corpus/v1",
        "register_url": REGISTER,
        "snapshot_date": args.snapshot_date,
        "register_pages": page_count,
        "records": processed,
    })
    write_index(args.index, processed)
    errors = [r for r in processed if r["status"] == "record_error" or any(d["status"] == "document_error" for d in r["documents"])]
    print(f"Wrote {args.index} and {args.root / 'corpus.json'} with {len(errors)} record or document errors")
    return int(bool(errors))


if __name__ == "__main__":
    raise SystemExit(main())
