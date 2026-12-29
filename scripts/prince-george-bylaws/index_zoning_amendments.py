#!/usr/bin/env python3
"""Index the public zoning amendment register and join conservative current cadastre matches."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import re
from urllib.parse import urlencode
from urllib.request import urlopen

import pymupdf

PDF_SHA256 = "d109033e003f332f2014a92f1dd95ae4ff7729572870610ad6d8fb1dd158361a"
STREET_TYPES = dict(AVENUE="AVE", STREET="ST", ROAD="RD", DRIVE="DR", BOULEVARD="BLVD",
                    PLACE="PL", COURT="CRT", CRESCENT="CRES", HIGHWAY="HWY", LANE="LN")
DIRECTIONS = dict(NORTH="N", SOUTH="S", EAST="E", WEST="W")
PARCEL_DESCRIPTION = re.compile(
    r"\bLot ([A-Z0-9]+)(?:,? Block ([A-Z0-9]+))?,? District Lot (\d+),?"
    r" (?:Cariboo District|C\.?D\.?|Cariboo Land District),? Plan ((?:[A-Z]{2,3}\s*)?\d{3,})\b",
    re.I,
)
COMPLEX_SCOPE = re.compile(r"\b(?:portion|portions|parts? of|lots |parcels |district lots |within a |as shown|both lots)\b", re.I)
PID_IN_TEXT = re.compile(r"\bPID\s*[:#]?\s*(\d{3}[- ]?\d{3}[- ]?\d{3})\b", re.I)
CADASTRE = "https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Cadastre/FeatureServer/6/query"
PAGE_SIZE = 1000


def clean(text):
    return " ".join((text or "").split())


def normalized(value):
    return re.sub(r"[^A-Z0-9]", "", str(value or "").upper())


def plan_key(value):
    return re.sub(r"^PGP(?=\d+$)", "", normalized(value))


def address_key(value):
    words = re.sub(r"[^A-Z0-9 ]", " ", clean(value).upper()).split()
    if words[-2:] == ["PRINCE", "GEORGE"]:
        words = words[:-2]
    if not words or not words[0].isdigit() or len(words) < 3:
        return ""
    words = [STREET_TYPES.get(word, word) for word in words]
    words[-1] = DIRECTIONS.get(words[-1], words[-1])
    return " ".join(words)


def legal_key(row):
    return (normalized(row["LotID"]), normalized(row["BlockID"]),
            normalized(row["DistrictLotID"]), plan_key(row["LegalPlanID"]))


def cadastre_attributes(path):
    if path.exists():
        return json.loads(path.read_text())

    def fetch(**params):
        query = urlencode({"f": "json", "where": "ParcelID IS NOT NULL", **params})
        with urlopen(f"{CADASTRE}?{query}", timeout=30) as response:
            payload = json.load(response)
        if "error" in payload:
            raise ValueError(payload["error"])
        return payload

    def page(offset):
        return [feature["attributes"] for feature in fetch(
            resultOffset=offset, resultRecordCount=PAGE_SIZE, orderByFields="OBJECTID",
            returnGeometry="false", outFields="OBJECTID,ParcelID,CivicAddress,LegalPlanID,LotID,BlockID,DistrictLotID",
        )["features"]]

    count = fetch(returnCountOnly="true")["count"]
    with ThreadPoolExecutor(max_workers=4) as pool:
        rows = [row for batch in pool.map(page, range(0, count, PAGE_SIZE)) for row in batch]
    if len(rows) != count or len({row["OBJECTID"] for row in rows}) != count:
        raise ValueError("The City cadastre attribute pages changed or were incomplete.")
    path.write_text(json.dumps(rows) + "\n")
    return rows


def build_lookup(cadastre):
    by_legal, by_address, by_pid = defaultdict(list), defaultdict(set), defaultdict(list)
    for row in cadastre:
        pid = normalized(row.get("ParcelID"))
        if not re.fullmatch(r"\d{9}", pid):
            continue
        by_legal[legal_key(row)].append(pid)
        by_pid[pid].append(row)
        for address in (row.get("CivicAddress") or "").split(";"):
            if key := address_key(address):
                by_address[key].add(pid)
    return by_legal, by_address, by_pid


def resolve(subject, purpose, lookup):
    by_legal, by_address, by_pid = lookup
    exact = address_key(subject)
    address_pids = by_address.get(exact, set()) if exact else set()
    stated = normalized(pid.group(1)) if (pid := PID_IN_TEXT.search(subject + " " + purpose)) else ""
    simple = not COMPLEX_SCOPE.search(purpose) and len(list(PARCEL_DESCRIPTION.finditer(purpose))) == 1
    if simple and (legal := PARCEL_DESCRIPTION.search(purpose)):
        lot, block, district, plan = legal.groups()
        key = (normalized(lot), normalized(block), normalized(district), plan_key(plan))
        matches = by_legal.get(key, [])
        if len(matches) == 1 and len(by_pid[matches[0]]) == 1 and (not address_pids or matches[0] in address_pids):
            if not stated or stated == matches[0]:
                return [{"pid": matches[0], "basis": "legal-description"}]

    if stated and len(by_pid.get(stated, [])) == 1:
        return [{"pid": stated, "basis": "published-pid"}]
    if len(address_pids) == 1:
        return [{"pid": next(iter(address_pids)), "basis": "address"}]
    return []


def register(pdf, cadastre):
    if sha256(pdf.read_bytes()).hexdigest() != PDF_SHA256:
        raise ValueError("Zoning PDF edition changed. Verify the amendment tables before rebuilding.")
    lookup = build_lookup(cadastre)
    rows = []
    with pymupdf.open(pdf) as document:
        for index in range(1, 32):
            tables = document[index].find_tables().tables
            candidates = [table for table in tables if table.col_count == 6]
            if len(candidates) != 1:
                raise ValueError(f"Expected one amendment table on PDF page {index + 1}.")
            for number, adopted, kind, subject, purpose, sections in candidates[0].extract()[1:]:
                number, adopted, kind, subject, purpose, sections = map(clean, (number, adopted, kind, subject, purpose, sections))
                if not re.fullmatch(r"\d{4}", number) or not adopted:
                    raise ValueError(f"Unreadable amendment row on PDF page {index + 1}: {number} {adopted}")
                date = datetime.strptime(adopted, "%B %d, %Y").date().isoformat()
                rows.append({
                    "number": number, "adopted": date, "page": index + 1, "kind": kind, "subject": subject,
                    "purpose": purpose, "sections": sections, "matches": resolve(subject, purpose, lookup),
                })
    if len({row["number"] for row in rows}) != len(rows):
        raise ValueError("Duplicate bylaw numbers in the amendment register.")
    return sorted(rows, key=lambda row: (row["adopted"], row["number"]), reverse=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("cadastre_attributes", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = register(args.pdf, cadastre_attributes(args.cadastre_attributes))
    args.output.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False) + "\n")
    print("Rows", len(result), "matches", dict(Counter(item["basis"] for row in result for item in row["matches"])))
