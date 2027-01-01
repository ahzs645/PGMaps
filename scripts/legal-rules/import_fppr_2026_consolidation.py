#!/usr/bin/env python3
"""Capture the reviewed 2026 FPPR PDF and verify the cited sections against BC Laws XML.

The PDF prints a currency date and last-amendment date, not a point-in-time window.
Only the compared sections can be used beyond the PDF's printed currency date.
Inputs are cached outside Git. No dates are inferred from file metadata or retrieval time.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import unicodedata
from pathlib import Path

import import_bclaws_pdf_versions as pdf_reader
import import_bclaws_versions as versions

PDF_URL = versions.FPPR_CONSOLIDATION
PDF_SHA = "c980191a8d4616198e8cd0603d7de9c55451b73953a68624aa6deba3b7d1b9a6"
CURRENT_XML_SHA = "7cfc994c0eeceae81021d38ebe1f6a744b67f2f36f2ab02b5ac5601eb2722cfa"
PIT_SHA = "f028f97b10b0d01b247d024257f8e67631766d5e618d3217dfe50582357fc419"
CURRENCY = "Consolidation current to February 10, 2026"
AMENDMENT = "Last amended January 1, 2026 by B.C. Reg. 163/2023"
SECTION_IDS = ("14", "33", "34.2", "34.5", "34.7", "34.9")
BASE_SPAN = {"from": "2026-01-01", "through": "2026-02-10"}
CITED_THROUGH = "2026-11-17"


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def tokens(text: str) -> list[str]:
    text = unicodedata.normalize("NFKC", text).translate(str.maketrans("’“”–—", "'\"\"--")).replace("\u00ad", "")
    return re.findall(r"[\w']+|[^\s\w]", text)


def compare(pdf_sections: list[dict], xml_sections: list[dict], changes: dict[str, list[str]]) -> dict[str, str]:
    if "14" not in changes.get(BASE_SPAN["from"], []):
        raise ValueError("Point-in-time history does not confirm the January section 14 amendment")
    fingerprints = {}
    for section_id in SECTION_IDS:
        if any(BASE_SPAN["from"] < date <= CITED_THROUGH and (section_id in ids or "*" in ids)
               for date, ids in changes.items()):
            raise ValueError(f"FPPR {section_id} has a recorded change after January 1")
        found = [next((s for s in rows if s["number"] == section_id), None)
                 for rows in (pdf_sections, xml_sections)]
        if not all(found) or any(not s["blocks"] or s["repealed"] for s in found):
            raise ValueError(f"FPPR {section_id} is missing or inactive")
        streams = [tokens(" ".join(b.get("ref", "") + " " + b["text"] for b in s["blocks"])) for s in found]
        if streams[0] != streams[1]:
            raise ValueError(f"FPPR {section_id} differs between the PDF and the confirmation XML")
        fingerprints[section_id] = sha(" ".join(streams[0]).encode())
    return fingerprints


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    source = next(s for s in json.loads((versions.CATALOGUE / "sources.json").read_text())["sources"] if s["id"] == "bc.fppr")
    data = versions.fetch(PDF_URL, args.cache)
    xml = versions.fetch(source["civix"]["xmlUrl"], args.cache)
    html = versions.fetch(source["url"], args.cache)
    pit_url, pit_sha, changes, _ = versions.pit_changes(source, args.cache)
    if not data or not data.startswith(b"%PDF-") or sha(data) != PDF_SHA:
        raise ValueError("The publisher returned a different FPPR PDF edition")
    if not xml or sha(xml) != CURRENT_XML_SHA or pit_sha != PIT_SHA:
        raise ValueError("The confirmation XML or point-in-time history changed; use the originally reviewed cache or review again")
    page = " ".join(re.sub(r"<[^>]*>", " ", (html or b"").decode()).split())
    if "current to November 17, 2026" not in page or "Last amended January 1, 2026" not in page:
        raise ValueError("The FPPR HTML no longer confirms the November currency and January last-amendment dates")
    body = subprocess.run(["pdftotext", "-layout", "-", "-"], input=data, capture_output=True, check=True).stdout.decode()
    cover = " ".join(body.split("\f", 1)[0].split())
    if AMENDMENT not in cover or CURRENCY not in cover or "B.C. Reg. 14/2004" not in cover:
        raise ValueError("Wrong FPPR number, currency or amendment date on the cover")
    sections = pdf_reader.index_text(body.replace(CURRENCY, ""), source["id"])
    checked = compare(sections, versions.index(xml, source["id"]), changes)
    consolidation = {"collection": "verified-fppr-pdf-2026-02-10", "date": BASE_SPAN["through"],
                     "title": "FPPR whole consolidation current to February 10, 2026"}
    confirmation = {"through": CITED_THROUGH, "sections": checked, "xmlUrl": source["civix"]["xmlUrl"],
                    "xmlSha256": sha(xml), "htmlUrl": source["url"], "htmlSha256": sha(html or b"")}
    row = {**consolidation, "method": "verified-consolidation-pdf", "documentUrl": PDF_URL,
           "pdfSha256": PDF_SHA, "inForce": BASE_SPAN, "confirmedSections": confirmation,
           "sectionCount": len(sections), "sections": versions.section_hashes(sections)}
    report = {"schemaVersion": "1.0.0", "sourceId": source["id"], "officialUrl": PDF_URL,
              "method": row["method"], "version": {"of": source["id"], "consolidation": consolidation,
              "pdfSha256": PDF_SHA, "inForce": {**BASE_SPAN, "basis": {"from": "printed last amendment verified by PIT",
              "through": "printed currency date"}}, "confirmedSections": confirmation,
              "note": "Whole PDF snapshot; only sections separately compared to follow-up XML extend past the printed currency date."},
              "sectionCount": len(sections), "sections": sections, "wholeText": body,
              "legalStatus": "TEXT AND INDEX ONLY — NO SECTIONS INTERPRETED",
              "licence": {"name": "King's Printer Licence – British Columbia",
                          "url": "https://www.bclaws.gov.bc.ca/standards/Licence.html", "notice": versions.bclaws.NOTICE}}
    key = f"bc.fppr.{BASE_SPAN['from']}_{BASE_SPAN['through']}"
    path = versions.HISTORY / "bc.fppr.history.json"
    history = json.loads(path.read_text())
    history["pointInTime"] = {"url": pit_url.removesuffix("/xml"), "xmlSha256": pit_sha, "changes": changes}
    history["consolidations"] = sorted([r for r in history["consolidations"] if r["collection"] != row["collection"]] + [row],
                                       key=lambda r: r["date"])
    (versions.VERSIONS / f"{key}.sections.json").write_text(versions.bclaws.dump(report), encoding="utf-8")
    path.write_text(versions.dump_history(history), encoding="utf-8")
    versions.write_index()
    print(f"Stored {key}; verified cited sections {', '.join(checked)} through {CITED_THROUGH}")


if __name__ == "__main__":
    main()
