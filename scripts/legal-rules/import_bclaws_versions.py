#!/usr/bin/env python3
"""Store BC Laws' archived whole copies of a statute or regulation. No legal interpretation.

BC Laws keeps archived consolidations of every Act (`consol<N>`, about twice a year since 1997)
and of every regulation (`loo<N>`, three times a year to 2017, then each December 31), as CiviX
XML. This script reads them; it never stitches the point-in-time record's "BEFORE amended"
fragments into today's text.

  --history   For one catalogue source, index every archived consolidation since --since (each
              section's printed text as a short SHA-256) and the dates the point-in-time record
              (`<id>_pit`) lists a change to each section. Written to
              catalogue/generated/history/<source>.history.json. Holds no text.
  --store D   Store the whole consolidation dated D (YYYY-MM-DD) as
              catalogue/generated/versions/<source>.<from>_<through>.sections.json, the same shape
              as import_bclaws.py writes, named by the dates its whole text was in force: from the
              point-in-time record's change dates, narrowed to the neighbouring consolidations where
              they print a change the record does not list (see `whole_window`).

A version no consolidation holds (a window between two consolidations that print different
words, such as the FPPR's from 25 June to 9 December 2018) has an official whole-version PDF
(`crbc/crbc/<id>_pit_<yyyy_mm_dd>`), which this script does not read yet: those dates stay
uncovered (docs/research/point-in-time-backtest-2026-11-28.md).

Downloads are cached under --cache so a rerun reads nothing twice. The section index is
import_bclaws.index_xml, so a stored version prints exactly as the current text does.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import re
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
CATALOGUE = ROOT / "packages/legal-rules/catalogue"
HISTORY = CATALOGUE / "generated/history"
VERSIONS = CATALOGUE / "generated/versions"
BASE = "https://www.bclaws.gov.bc.ca/civix/"
AGENT = {"User-Agent": "PGMapsLegalRuleIndexer/0.1 (public data; contact via repository)"}

spec = importlib.util.spec_from_file_location("import_bclaws", Path(__file__).with_name("import_bclaws.py"))
bclaws = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bclaws)

# Archived consolidations: Acts are `consol<N>`, regulations `loo<N>`.
COLLECTIONS = {"act": "consol", "regulation": "loo"}
FPPR_CONSOLIDATION = "https://free.bcpublications.ca/civix/document/id/crbc/crbc/14_2004"
MONTHS = "January February March April May June July August September October November December".split()


def fetch(url: str, cache: Path, limit: int = 15_000_000) -> bytes | None:
    """GET once, cached by address. None for a 404, a 500 (CiviX's answer to an id it does not
    hold) or an empty answer; a 500 is not cached, so a rerun asks again."""
    if not url.startswith(BASE) and url != FPPR_CONSOLIDATION:
        raise ValueError("Refusing unexpected host: " + url)
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / hashlib.sha256(url.encode()).hexdigest()[:24]
    if path.exists():
        data = path.read_bytes()
        return data or None
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=90) as r:
            data = r.read(limit + 1)
    except urllib.error.HTTPError as e:
        if e.code == 500:
            return None
        if e.code != 404:
            raise
        data = b""
    if len(data) > limit:
        raise ValueError("Excessive size; inspect " + url)
    path.write_bytes(data)
    return data or None


def parse_date(text: str) -> str | None:
    m = re.search(r"(" + "|".join(MONTHS) + r")\s+(\d{1,2}),\s+(\d{4})", text)
    if not m:
        return None
    return date(int(m.group(3)), MONTHS.index(m.group(1)) + 1, int(m.group(2))).isoformat()


def collections(kind: str, cache: Path) -> list[dict]:
    """Every archived consolidation of one kind, with the date it is current to."""
    prefix = COLLECTIONS[kind]
    out, misses = [], 0
    n = 0
    # Numbering starts wherever BC Laws' archive does (`loo` has nothing below the 50s): stop only
    # after a run of misses past the first hit.
    while n < 300 and (not out or misses < 4):
        n += 1
        data = fetch(f"{BASE}content/{prefix}{n}", cache)
        title = re.search(rb"<CIVIX_DOCUMENT_TITLE>([^<]*)", data or b"")
        if not title:
            misses += 1
            continue
        misses = 0
        text = title.group(1).decode()
        when = parse_date(text)
        # "Consolidation 35 - September 18, 2019 (Part A)": a split consolidation is left out.
        if when and "(Part" not in text:
            out.append({"collection": f"{prefix}{n}", "title": text, "date": when})
    return sorted(out, key=lambda c: c["date"])


def document_ids(source: dict) -> list[str]:
    """The ids a consolidation may give the source's document: Acts carry a `00_` prefix there."""
    doc = source["civix"]["documentId"]
    ids = [doc, "00_" + doc, doc + "_01", "00_" + doc + "_01"]
    return list(dict.fromkeys(ids))


def pit_id(source: dict) -> str:
    doc = source["civix"]["documentId"]
    doc = re.sub(r"^00_", "", doc)
    doc = re.sub(r"_00_multi$|_01$", "", doc)
    return doc + "_pit"


def tidy(text: str) -> str:
    """Older consolidations end an inline element (an Act's name, a defined term) with a line break,
    which import_bclaws prints as a space before the next punctuation mark ("the Forest Act ;").
    Today's XML does not. The space is dropped so the words compare and quote as printed."""
    return re.sub(r"([(\[])\s+", r"\1", re.sub(r"\s+([,;:.)\]])", r"\1", text))


def index(data: bytes, source_id: str) -> list[dict]:
    """import_bclaws.index_xml, with `tidy` applied to every block (and table cell)."""
    sections = bclaws.index_xml(data, source_id)
    for s in sections:
        for b in s["blocks"]:
            if "rows" in b:
                # A table's text is its cells joined as import_bclaws joins them.
                b["rows"] = [[tidy(c) for c in row] for row in b["rows"]]
                b["text"] = " | ".join(" ; ".join(r) for r in b["rows"])
            else:
                b["text"] = tidy(b["text"])
    return sections


def section_hashes(sections: list[dict]) -> dict[str, str]:
    """Each section's printed text (its blocks, as quotes are checked) as a short SHA-256."""
    return {
        s["number"]: hashlib.sha256(" ".join(b["text"] for b in s["blocks"]).encode("utf-8")).hexdigest()[:16]
        for s in sections
    }


def listing(path: str, cache: Path) -> list[tuple[str, str]]:
    """A content folder's entries: (id, title)."""
    data = (fetch(f"{BASE}content/{path}", cache) or b"").decode("utf-8", "replace")
    out = []
    for kind, body in re.findall(r"<(document|dir)>(.*?)</\1>", data, re.S):
        got = lambda k: (re.search(f"<{k}>([^<]*)", body) or [None, ""])[1]
        out.append((got("CIVIX_DOCUMENT_ID"), got("CIVIX_DOCUMENT_TITLE")))
    return out


def walked_id(source: dict, c: dict, act: str, cache: Path) -> str | None:
    """A regulation's id inside a consolidation, found under its Act's folder: some carry a
    numbered prefix there ("11_182_2007")."""
    col = c["collection"]
    letter = next((i for i, t in listing(f"{col}/{col}/", cache) if t.strip("- ") == act[:1].upper()), None)
    if not letter:
        return None
    folder = next((i for i, t in listing(f"{col}/{col}/{letter}/", cache) if t.startswith(act + " [")), None)
    if not folder:
        return None
    doc = source["civix"]["documentId"]
    return next((i for i, _ in listing(f"{col}/{col}/{letter}/{folder}/", cache) if re.fullmatch(r"(\d+_)?" + re.escape(doc), i)), None)


def read_consolidation(source: dict, c: dict, cache: Path, act: str | None = None) -> tuple[str, bytes] | None:
    ids = document_ids(source)
    if act:
        found = walked_id(source, c, act, cache)
        if found:
            ids = [found] + ids
    for doc in ids:
        url = f"{BASE}document/id/{c['collection']}/{c['collection']}/{doc}/xml"
        data = fetch(url, cache)
        if not data or not data.lstrip().startswith(b"<?xml") or b"<html" in data[:2000]:
            continue
        try:
            # An id may name the Act's contents page rather than its text: that one has no sections.
            index(data, source["id"])
        except ValueError:
            continue
        return url, data
    return None


SECTION_LIST = re.compile(r"^(?:Sections?)\s+((?:[0-9]+(?:\.[0-9]+)*(?:\s*\([^)]*\))*(?:,\s*|\s+and\s+|\s+to\s+)?)+)")


def changed_sections(note: str) -> list[str]:
    """The section numbers a point-in-time note names ("Section 64 (1) …", "Sections 2 and 3 …")."""
    m = SECTION_LIST.match(note)
    if not m:
        return ["*"]
    listed = re.sub(r"\([^)]*\)", " ", m.group(1))
    return re.findall(r"\d+(?:\.\d+)*", listed) or ["*"]


def pit_changes(source: dict, cache: Path) -> tuple[str, str, dict[str, list[str]], str | None]:
    """The dates the point-in-time record lists a change, with the sections each names ("*": none)."""
    url = f"{BASE}document/id/complete/statreg/{pit_id(source)}/xml"
    data = fetch(url, cache)
    if not data:
        raise ValueError("No point-in-time record at " + url)
    root = ET.fromstring(data)
    # A regulation's record names the Act it is made under, whose folder holds it in a consolidation.
    act = next((" ".join("".join(n.itertext()).split()) for n in root if bclaws.local(n.tag) == "acttitle"), None)
    changes: dict[str, set[str]] = {}
    for node in root.iter():
        if bclaws.local(node.tag) != "changenote":
            continue
        note = " ".join("".join(node.itertext()).split())
        when = parse_date(node.get("eff") or "") or parse_date(note.split("effective", 1)[-1])
        if not when:
            continue
        changes.setdefault(when, set()).update(changed_sections(note))
    return url, hashlib.sha256(data).hexdigest(), {d: sorted(s) for d, s in sorted(changes.items())}, act


def build_history(source: dict, since: str, cache: Path) -> dict:
    kind = "act" if source["kind"] in ("act", "statute") else "regulation"
    pit_url, pit_sha, changes, act = pit_changes(source, cache)
    rows = []
    for c in collections(kind, cache):
        if c["date"] < since:
            continue
        got = read_consolidation(source, c, cache, act if kind == "regulation" else None)
        if not got:
            rows.append({**c, "documentUrl": None, "note": "Not in this consolidation"})
            continue
        url, data = got
        sections = index(data, source["id"])
        rows.append({
            **c,
            "documentUrl": url.removesuffix("/xml"),
            "xmlSha256": hashlib.sha256(data).hexdigest(),
            "sectionCount": len(sections),
            "sections": section_hashes(sections),
        })
    return {
        "schemaVersion": "1.0.0",
        "sourceId": source["id"],
        "officialUrl": source["url"],
        "method": "archived-consolidation-xml",
        "retrievedAt": datetime.now(timezone.utc).isoformat(),
        "legalStatus": "DATES AND SECTION FINGERPRINTS ONLY — NO TEXT, NO SECTIONS INTERPRETED",
        "pointInTime": {"url": pit_url.removesuffix("/xml"), "xmlSha256": pit_sha, "changes": changes},
        "consolidations": rows,
        "licence": {"name": "King's Printer Licence – British Columbia",
                    "url": "https://www.bclaws.gov.bc.ca/standards/Licence.html", "notice": bclaws.NOTICE},
    }


def dump_history(history: dict) -> str:
    """One consolidation per line, so a new one shows as one added line."""
    head = {k: v for k, v in history.items() if k != "consolidations"}
    lines = json.dumps(head, indent=2, ensure_ascii=False)[:-2]
    rows = ",\n".join("    " + json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in history["consolidations"])
    return lines + ',\n  "consolidations": [\n' + rows + "\n  ]\n}\n"


def day(iso: str, delta: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=delta)).isoformat()


def window(history: dict, at: str, sections: list[str] | None = None, collection: str | None = None) -> dict:
    """The dates the text printed at consolidation `at` was in force: the whole text, or only `sections`.

    A boundary is a change date the point-in-time record lists (for those sections, or the whole
    document). Where a neighbouring consolidation prints a change the record does not list (a section
    added by a Part, an enactment brought into force), the change fell between the two consolidations
    and its date is unknown: the window then stops at the last consolidation that prints the same text.
    """
    # A whole point-in-time PDF supplies its own printed period. Its extracted blocks have a
    # different layout from CiviX XML, so never compare their fingerprints as XML neighbours.
    def is_pdf(row):
        return row.get("method") in ("point-in-time-pdf", "verified-consolidation-pdf")
    has_other = any(r["date"] == at and r.get("sections") and not is_pdf(r) for r in history["consolidations"])
    dated_pdf = next((r for r in history["consolidations"] if r["date"] == at and is_pdf(r)
                      and (r["collection"] == collection if collection else not has_other)), None)
    if dated_pdf:
        span = dated_pdf.get("inForce")
        if not span or not span["from"] <= at <= span["through"]:
            raise ValueError(f"{history['sourceId']} has no valid printed PDF window dated {at}")
        confirmation = dated_pdf.get("confirmedSections")
        through = span["through"]
        if (dated_pdf.get("method") == "verified-consolidation-pdf" and confirmation and sections
                and confirmation["through"] > through
                and all(re.fullmatch(r"[a-f0-9]{64}", confirmation["sections"].get(n, "")) for n in sections)
                and not any(span["from"] < d <= confirmation["through"] and ("*" in ids or any(n in ids for n in sections))
                            for d, ids in history["pointInTime"]["changes"].items())):
            through = confirmation["through"]
        if dated_pdf.get("method") == "verified-consolidation-pdf":
            basis = {"from": "printed last amendment verified by PIT",
                     "through": "verified cited sections" if through > span["through"] else "printed currency date"}
        else:
            basis = {"from": "printed whole PDF period", "through": "printed whole PDF period"}
        return {**span, "through": through, "basis": basis, "consolidations": [dated_pdf["collection"]]}
    rows = [r for r in history["consolidations"] if r.get("sections") and r.get("method") not in ("point-in-time-pdf", "verified-consolidation-pdf")]
    here = next(r for r in rows if r["date"] == at and (not collection or r["collection"] == collection))
    names = sections if sections is not None else sorted(set().union(*(r["sections"] for r in rows)))
    same = lambda r: all(r["sections"].get(n) == here["sections"].get(n) for n in names)
    touches = lambda listed: sections is None or "*" in listed or any(n in listed for n in names)
    dates = [d for d, listed in history["pointInTime"]["changes"].items() if touches(listed)]
    i = rows.index(here)
    lo = i
    while lo > 0 and same(rows[lo - 1]):
        lo -= 1
    hi = i
    while hi < len(rows) - 1 and same(rows[hi + 1]):
        hi += 1
    # A recorded date is an edge only where a consolidation on its far side confirms nothing else
    # changed in between; past the first or last consolidation read, the consolidation is the edge.
    # A change recorded between two consolidations that print the same words did not touch them.
    before = [d for d in dates if d <= rows[lo]["date"]]
    after = [d for d in dates if d > rows[hi]["date"]]
    recorded_from = before[-1] if before else None
    if recorded_from and lo > 0 and rows[lo - 1]["date"] < recorded_from:
        start, start_basis = recorded_from, "point-in-time record"
    else:
        start, start_basis = rows[lo]["date"], "consolidation"
    recorded_to = day(after[0], -1) if after else None
    if recorded_to and hi < len(rows) - 1 and rows[hi + 1]["date"] > recorded_to:
        end, end_basis = recorded_to, "point-in-time record"
    else:
        end, end_basis = rows[hi]["date"], "consolidation"
    return {
        "from": start,
        "through": end,
        "basis": {"from": start_basis, "through": end_basis},
        "consolidations": [r["collection"] for r in rows[lo : hi + 1]],
    }


def store(source: dict, history: dict, at: str, cache: Path) -> Path:
    row = next((r for r in history["consolidations"] if r["date"] == at and r.get("sections")), None)
    if row is None:
        raise ValueError(f"No consolidation of {source['id']} dated {at} in its history")
    if row.get("method") in ("point-in-time-pdf", "verified-consolidation-pdf", "current-whole-xml-confirmation"):
        raise ValueError("Use the PDF importer for PDF sources; current confirmations are not archives")
    data = fetch(row["documentUrl"] + "/xml", cache)
    if not data or hashlib.sha256(data).hexdigest() != row["xmlSha256"]:
        raise ValueError("The consolidation changed since the history was read; read the history again")
    sections = index(data, source["id"])
    whole = window(history, at)
    report = {
        "schemaVersion": "1.0.0",
        "sourceId": source["id"],
        "officialUrl": row["documentUrl"],
        "xmlUrl": row["documentUrl"] + "/xml",
        "method": "archived-consolidation-xml",
        "retrievedAt": datetime.now(timezone.utc).isoformat(),
        "version": {
            "of": source["id"],
            "consolidation": {"collection": row["collection"], "title": row["title"], "date": row["date"]},
            "xmlSha256": row["xmlSha256"],
            "inForce": {"from": whole["from"], "through": whole["through"], "basis": whole["basis"]},
            "note": "BC Laws' archived consolidation, whole, as it printed on its date. Its window runs between "
            "the point-in-time record's change dates, narrowed to the neighbouring consolidations where they "
            "print a change the record does not list.",
        },
        "sectionCount": len(sections),
        "sections": sections,
        "legalStatus": "TEXT AND INDEX ONLY — NO SECTIONS INTERPRETED",
        "licence": {"name": "King's Printer Licence – British Columbia",
                    "url": "https://www.bclaws.gov.bc.ca/standards/Licence.html", "notice": bclaws.NOTICE},
    }
    VERSIONS.mkdir(parents=True, exist_ok=True)
    out = VERSIONS / f"{source['id']}.{whole['from']}_{whole['through']}.sections.json"
    out.write_text(bclaws.dump(report), encoding="utf-8")
    write_index()
    return out


def write_index() -> None:
    """versions/index.json: each stored version's key, source, window and address, read without the text."""
    rows = []
    for path in sorted(VERSIONS.glob("*.sections.json")):
        head = json.loads(path.read_text(encoding="utf-8"))
        rows.append({
            "key": path.name.removesuffix(".sections.json"),
            "sourceId": head["sourceId"],
            "url": head["officialUrl"],
            "consolidation": head["version"]["consolidation"],
            "inForce": {k: head["version"]["inForce"][k] for k in ("from", "through")},
        })
    (VERSIONS / "index.json").write_text(json.dumps({"versions": rows}, indent=2, ensure_ascii=False) + "\n",
                                         encoding="utf-8")


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--source", required=True, help="Catalogue source id, e.g. bc.fppr")
    p.add_argument("--history", action="store_true", help="Index every consolidation since --since")
    p.add_argument("--since", default="2014-01-01")
    p.add_argument("--store", action="append", default=[], help="Store the consolidation of this date")
    p.add_argument("--cache", type=Path, required=True, help="Download cache, outside the repository")
    args = p.parse_args()
    catalog = json.loads((CATALOGUE / "sources.json").read_text(encoding="utf-8"))
    source = next((s for s in catalog["sources"] if s["id"] == args.source), None)
    if source is None or "civix" not in source:
        p.error("Source lacks a CiviX document")
    path = HISTORY / f"{args.source}.history.json"
    if args.history:
        history = build_history(source, args.since, args.cache)
        HISTORY.mkdir(parents=True, exist_ok=True)
        path.write_text(dump_history(history), encoding="utf-8")
        print("Indexed", len(history["consolidations"]), "consolidations of", args.source, "=>", path)
    for at in args.store:
        history = json.loads(path.read_text(encoding="utf-8"))
        print("Stored", store(source, history, at, args.cache))
    return 0


if __name__ == "__main__":
    sys.exit(main())
