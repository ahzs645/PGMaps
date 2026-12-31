#!/usr/bin/env python3
"""OCR low-text pages and build a local page-search and bylaw reference index."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import csv
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess

from corpus import TEXT_SIGNALS, clean, digest, gis_review_hint, json_file, register_signals, save, write_index

BYLAW_NUMBER = re.compile(r"\bby[- ]?laws?\s*(?:no\.?\s*|number\s*)?(\d{4})(?!\d)", re.I)
OCR_CONFIG = "tesseract-150dpi-psm3-v1"


def read_pages(path):
    return path.read_text(encoding="utf-8").removesuffix("\f").split("\f")


def run_ocr(pdf, page, path):
    if not path.exists():
        png = subprocess.run(
            ["pdftoppm", "-f", str(page), "-l", str(page), "-r", "150",
             "-gray", "-png", "-singlefile", str(pdf)],
            capture_output=True, check=True, timeout=45,
        )
        ocr = subprocess.run(
            ["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "3"],
            input=png.stdout, capture_output=True, check=True, timeout=50,
            env={**os.environ, "OMP_THREAD_LIMIT": "1"},
        )
        save(path, ocr.stdout)
    return path.read_text(encoding="utf-8")


def recognize(root, relative_pdf, checksum, pages, low_pages):
    status = {}
    for i in low_pages:
        path = root / "ocr" / OCR_CONFIG / checksum / f"{i}.txt"
        try:
            text = run_ocr(root / relative_pdf, i, path)
            if len(re.findall(r"[A-Za-z]{3,}", text)) >= 8:
                pages[i - 1] = text
                status[i] = "ocr"
            else:
                status[i] = "low_text"
        except (OSError, subprocess.SubprocessError):
            status[i] = "ocr_error"
    return status


def prewarm(root, workers):
    def scan(path):
        pages = read_pages(path)
        low = [i for i, page in enumerate(pages, 1) if len(re.findall(r"[A-Za-z]{3,}", page)) < 8]
        if low:
            pdf = path.with_suffix(".pdf")
            return Counter(recognize(root, str(pdf.relative_to(root)), digest(pdf.read_bytes()), pages, low).values())
        return Counter()

    with ThreadPoolExecutor(max_workers=workers) as pool:
        counts = Counter()
        for result in pool.map(scan, sorted((root / "records").glob("*/*.txt"))):
            counts.update(result)
    print(f"OCR cache pass: {dict(counts)}", flush=True)


def load_document(root, document, use_ocr):
    pages = read_pages(root / document["local_text"])
    low = document["low_text_pages"]
    outcomes = {i: "low_text" for i in low}
    if use_ocr:
        outcomes = recognize(root, document["local_pdf"], document["sha256"], pages, low)
    document["ocr_pages"] = [i for i, status in outcomes.items() if status == "ocr"]
    document["remaining_low_text_pages"] = [
        i for i, status in outcomes.items() if status in ("low_text", "ocr_error")
    ]
    document["ocr_error_pages"] = [i for i, status in outcomes.items() if status == "ocr_error"]
    if document["status"] == "needs_ocr" and document["ocr_pages"]:
        document["status"] = "ocr_text_extracted"
    texts = [clean(page) for page in pages]
    document["spatial_signals"] = {
        name: [i for i, text in enumerate(texts, 1) if re.search(pattern, text, re.I)]
        for name, pattern in TEXT_SIGNALS.items()
    }
    return document, [
        (i, outcomes.get(i, "native"), text) for i, text in enumerate(texts, 1)
    ]


def index_corpus(root, workers, use_ocr, output):
    corpus = json.loads((root / "corpus.json").read_text())
    records = corpus["records"]
    catalog = {}
    for record in records:
        record["register_signals"] = register_signals(record)
        match = re.match(r"\s*(\d{4})(?!\d)", record["number"])
        if match:
            catalog.setdefault(match[1], []).append(record)
    database = root / "search.sqlite"
    next_database = database.with_suffix(".next.sqlite")
    next_database.unlink(missing_ok=True)
    links = {}
    with ThreadPoolExecutor(max_workers=workers) as pool, sqlite3.connect(next_database) as db:
        db.executescript("""
            CREATE VIRTUAL TABLE pages USING fts5(
                title, body, number UNINDEXED, record_id UNINDEXED, url UNINDEXED,
                sha256 UNINDEXED, pdf_page UNINDEXED, text_source UNINDEXED
            );
        """)
        work = [(record, doc) for record in records for doc in record["documents"] if "local_text" in doc]
        jobs = pool.map(lambda item: load_document(root, item[1], use_ocr), work)
        for count, ((record, target), (document, pages)) in enumerate(zip(work, jobs, strict=True), 1):
            target.update(document)
            db.executemany(
                "INSERT INTO pages VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                ((record["title"], body, record["number"], record["record_id"],
                  document["url"], document["sha256"], page, status) for page, status, body in pages),
            )
            for page, status, body in pages:
                for number in set(BYLAW_NUMBER.findall(body)):
                    for other in catalog.get(number, []):
                        if other is record:
                            continue
                        key = (record["record_id"], other["record_id"], document["url"])
                        links.setdefault(key, {
                            "source_id": record["record_id"], "source_title": record["title"],
                            "target_id": other["record_id"], "target_title": other["title"],
                            "relation": "candidate amendment reference" if (
                                record["instrument_kind"] == "amendment" and page == 1
                            ) else "citation candidate",
                            "pdf_url": document["url"], "pages": [], "evidence": set(),
                        })
                        links[key]["pages"].append(page)
                        links[key]["evidence"].add(status)
            if count % 100 == 0:
                print(f"Indexed {count}/{len(work)} PDFs", flush=True)
    db.close()
    next_database.replace(database)
    enriched = root / "corpus-indexed.json"
    json_file(enriched, corpus)
    write_index(output / "bylaws.csv", records)
    links_path = output / "bylaw-links.csv"
    with links_path.open("w", newline="", encoding="utf-8") as file:
        fields = ["source_id", "source_title", "target_id", "target_title", "relation", "pdf_url", "pages", "evidence"]
        writer = csv.DictWriter(file, fieldnames=fields)
        writer.writeheader()
        for key, row in sorted(links.items()):
            writer.writerow({**row, "pages": "; ".join(map(str, row["pages"])), "evidence": "; ".join(sorted(row["evidence"]))})
    with (output / "source-gaps.csv").open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow(["record_id", "number", "title", "page", "issue", "url"])
        for record in records:
            identity = [record["record_id"], record["number"], record["title"]]
            if record["status"] != "indexed":
                writer.writerow([*identity, "", record["status"], record["record_url"]])
            for doc in record["documents"]:
                if doc["status"] == "document_error":
                    writer.writerow([*identity, "", doc["status"], doc["url"]])
                for page in doc.get("remaining_low_text_pages", []):
                    issue = "ocr_error" if page in doc["ocr_error_pages"] else "low_text"
                    writer.writerow([*identity, page, issue, f'{doc["url"]}#page={page}'])
    docs = [doc for record in records for doc in record["documents"]]
    counts = {
        "snapshot_date": corpus["snapshot_date"],
        "register_pages": corpus["register_pages"],
        "register_records": len(records),
        "records_by_status": dict(Counter(r["status"] for r in records)),
        "pdfs_by_status": dict(Counter(d["status"] for d in docs)),
        "pdf_pages_indexed": sum(d.get("pages", 0) for d in docs),
        "pages_with_ocr_text": sum(len(d.get("ocr_pages", [])) for d in docs),
        "pages_with_little_text_after_indexing": sum(len(d.get("remaining_low_text_pages", [])) for d in docs),
        "ocr_error_pages": sum(len(d.get("ocr_error_pages", [])) for d in docs),
        "records_with_register_spatial_signals": sum(bool(r["register_signals"]) for r in records),
        "records_with_document_spatial_signals": sum(any(any(d.get("spatial_signals", {}).values()) for d in r["documents"]) for r in records),
        "gis_review_hints": dict(Counter(gis_review_hint(r) for r in records)),
        "record_links": len(links),
    }
    json_file(output / "coverage.json", counts)
    print(json.dumps(counts, indent=2))


def search(root, query, limit):
    with sqlite3.connect(f"file:{root / 'search.sqlite'}?mode=ro", uri=True) as db:
        for title, number, url, page, source, excerpt in db.execute(
            "SELECT title, number, url, pdf_page, text_source, snippet(pages, 1, '[', ']', ' … ', 22) "
            "FROM pages WHERE pages MATCH ? ORDER BY rank LIMIT ?", (query, limit),
        ):
            print(f"{number} | {title}\n{url}#page={page} ({source})\n{excerpt}\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("work"))
    sub = parser.add_subparsers(dest="command", required=True)
    warm = sub.add_parser("prewarm", help="Cache OCR for PDFs currently in the download folder")
    warm.add_argument("--workers", type=int, default=3)
    index = sub.add_parser("build")
    index.add_argument("--workers", type=int, default=3)
    index.add_argument("--ocr", action="store_true")
    index.add_argument("--output", type=Path, default=Path("data"))
    lookup = sub.add_parser("find")
    lookup.add_argument("query")
    lookup.add_argument("--limit", type=int, default=12)
    args = parser.parse_args()
    if args.command == "prewarm":
        prewarm(args.root, args.workers)
    elif args.command == "build":
        index_corpus(args.root, args.workers, args.ocr, args.output)
    else:
        search(args.root, args.query, args.limit)


if __name__ == "__main__":
    main()
