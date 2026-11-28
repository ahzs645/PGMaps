#!/usr/bin/env python3
"""Store a WHOLE official BC Laws point-in-time regulation PDF and its section index.

The XML consolidation archive does not hold every short-lived version. BC Laws' `crbc`
collection publishes whole PDFs with a printed, bounded "Point in time from ... to ..."
window. This reader keeps the complete extracted text (including schedules and the separately
labelled amendments not in force), indexes only the main regulation, and checks its active
section headings against its own contents. It never reconstructs law from BEFORE fragments.

Uses Poppler's `pdftotext -layout`; the original downloaded bytes stay in the caller's cache.
The original PDF URL and SHA-256 are recorded. Read the original PDF for tables and layout.
The optional `--no-index` lets independent source imports leave the common index to one caller.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path

import import_bclaws_versions as versions

MONTHS = versions.MONTHS
MONTH = "(?:" + "|".join(MONTHS) + ")"
WINDOW = re.compile(
    rf"Point in time from ({MONTH}) (\d{{1,2}})(?:, (\d{{4}}))? to "
    rf"({MONTH}) (\d{{1,2}}), (\d{{4}})"
)
SECTION = re.compile(r"^\s{0,8}(\d+(?:\.\d+)*)(?:\s+(?:and|to|–)\s+(\d+(?:\.\d+)*))?\s+(.+)$")
LABEL = re.compile(r"^\s*\(([0-9a-zA-Z.]+)\)\s+(.*)$")


def printed_window(text: str) -> dict[str, str]:
    """Only the PDF's own bounded date statement can authorize a coverage window."""
    hits = WINDOW.findall(" ".join(text.split()))
    if not hits:
        raise ValueError("The PDF has no bounded point-in-time window")
    values = set()
    for fm, fd, fy, tm, td, ty in hits:
        end = date(int(ty), MONTHS.index(tm) + 1, int(td))
        start = date(int(fy or ty), MONTHS.index(fm) + 1, int(fd))
        if start > end:
            raise ValueError("The PDF's point-in-time dates are reversed")
        values.add((start.isoformat(), end.isoformat()))
    if len(values) != 1:
        raise ValueError("The PDF prints conflicting point-in-time windows")
    start, end = values.pop()
    return {"from": start, "through": end}


def page_content(text: str) -> list[str]:
    """Remove recurring page furniture, keeping the full unmodified extraction separately."""
    out = []
    for page in text.split("\f"):
        for line in page.splitlines():
            s = line.strip()
            if ("Last amended " in s or s.startswith("Point in time from ")
                    or re.match(r"^(?:B\.C\. Reg\.|FOREST AND RANGE PRACTICES ACT|FOREST PLANNING AND PRACTICES REGULATION)", s)
                    or re.fullmatch(r"\d+", s)):
                continue
            out.append(line)
    return out


def blocks(lines: list[str]) -> list[dict]:
    """Keep numbered prose as one block per paragraph; never infer a numeric table from its layout."""
    out: list[dict] = []
    refs: list[str] = []
    paragraph_indent: int | None = None
    current: list[str] = []
    current_ref = ""
    current_depth = 0
    in_history = False

    def flush() -> None:
        nonlocal current
        if current:
            out.append({"ref": current_ref, "depth": current_depth, "text": " ".join(" ".join(current).split())})
        current = []

    for line in lines:
        s = line.strip()
        if not s:
            continue
        # Bracketed editorial amendment notes are not operative paragraphs.
        if s.startswith(("[am.", "[en.", "[rep.")):
            in_history = not s.endswith("]")
            continue
        if in_history:
            in_history = not s.endswith("]")
            continue
        if re.match(r"^(?:PART \d|Part \d|Division \d|SCHEDULE \d|Schedule \d)", s):
            continue
        m = LABEL.match(line)
        if m:
            label, body = m.groups()
            indent = len(line) - len(line.lstrip())
            if label[0].isdigit():
                depth = 1
                paragraph_indent = None
            elif label[0].isupper():
                depth = 4
            elif re.fullmatch(r"[ivx]+", label) and paragraph_indent is not None and indent > paragraph_indent + 2:
                depth = 3
            else:
                depth = 2
                paragraph_indent = indent
            flush()
            refs = refs[:depth - 1] + [label]
            current_ref, current_depth = "".join(f"({p})" for p in refs), depth
            current = [body]
        else:
            current.append(s)
    flush()
    return out


def index_text(text: str, source_id: str) -> list[dict]:
    """Index the main regulation, checked against its own non-repealed contents entries.

    Schedules and future amendments remain whole in `wholeText`, deliberately outside the
    active section index: their numbers must never masquerade as sections of the regulation.
    """
    lines = page_content(text)
    start = next((i for i, line in enumerate(lines) if re.match(r"^\s{0,8}1\s+\(1\)", line)), None)
    if start is None:
        raise ValueError("No opening section 1 (1) in the PDF")
    end = next((i for i in range(start, len(lines)) if re.match(r"^\s*SCHEDULE\s+1\s*$", lines[i])), len(lines))
    end = min(end, next((i for i in range(start, len(lines)) if "AMENDMENTS NOT IN FORCE" in lines[i]), len(lines)))
    toc: dict[str, str] = {}
    for line in lines[:start]:
        m = SECTION.match(line)
        if m and "Repealed" not in m[3]:
            toc[m[1]] = re.sub(r"\s+\d+\s*$", "", m[3]).strip()
    if not toc or "1" not in toc:
        raise ValueError("No contents against which to verify the section index")
    starts = []
    for i in range(start, end):
        m = SECTION.match(lines[i])
        if not m or not re.match(r"(?:\(\d+|[A-Z“\[])", m[3]):
            continue
        numbers = [m[1]]
        if m[2]:
            # A grouped repealed range is kept as the printed range, never made operative.
            if not m[3].startswith("Repealed"):
                raise ValueError("An operative grouped section needs review: " + lines[i])
            numbers = [m[1] + "–" + m[2]]
        heading_start = i
        title = "Repealed" if m[3].startswith("Repealed") else toc.get(m[1], "")
        if not m[3].startswith("Repealed"):
            j = i - 1
            heading = []
            while j >= start - 1 and not lines[j].strip():
                j -= 1
            while j >= start - 1 and lines[j].strip() and len(lines[j]) - len(lines[j].lstrip()) < 8:
                heading.insert(0, lines[j].strip())
                j -= 1
            if heading:
                title = " ".join(heading)
                heading_start = j + 1
            if not title:
                raise ValueError("No heading for section " + m[1])
        starts.append((i, heading_start, numbers[0], title, m[3]))
    seen = {r[2] for r in starts}
    missing = set(toc) - seen
    if missing:
        raise ValueError("Contents sections missing from the body: " + ", ".join(sorted(missing)))
    if len(seen) != len(starts):
        raise ValueError("Repeated main-section numbers: inspect PDF extraction")
    sections = []
    for k, (i, _, number, title, first) in enumerate(starts):
        stop = starts[k + 1][1] if k + 1 < len(starts) else end
        prose = blocks([first, *lines[i + 1:stop]])
        if not prose:
            raise ValueError("Empty section " + number)
        joined = " ".join(b["text"] for b in prose)
        sections.append({
            "id": source_id + "." + number, "number": number, "title": title,
            "hierarchy": [], "repealed": first.startswith("Repealed"), "blocks": prose,
            "canonicalTextSha256": hashlib.sha256(joined.encode()).hexdigest(),
            "reviewStatus": "not-interpreted",
            "extractionMethod": "Whole point-in-time PDF; pdftotext -layout; main section headings and numbered paragraphs",
        })
    return sections


def capture(source: dict, url: str, data: bytes, text: str) -> tuple[dict, dict]:
    # Page furniture, contents and schedule boundaries are verified for this regulation only.
    # A new document needs its own parser checks before it can be labelled as that source.
    if source.get("id") != "bc.fppr":
        raise ValueError("Whole PDF section indexing currently supports only bc.fppr")
    if not url.startswith(versions.BASE + "document/id/crbc/crbc/") or not data.startswith(b"%PDF-"):
        raise ValueError("Expected a whole official BC Laws regulation PDF")
    window = printed_window(text)
    suffix = "_pit_" + window["from"].replace("-", "_")
    if url != versions.BASE + "document/id/crbc/crbc/14_2004" + suffix:
        raise ValueError("PDF identity or date does not match its official URL")
    if "FOREST PLANNING AND PRACTICES REGULATION" not in text or "B.C. Reg. 14/2004" not in text:
        raise ValueError("The PDF does not identify the Forest Planning and Practices Regulation")
    sections = index_text(text, source["id"])
    sha = hashlib.sha256(data).hexdigest()
    consolidation = {"collection": "pit-" + window["from"], "date": window["from"],
                     "title": "Point in time " + window["from"] + " to " + window["through"]}
    report = {
        "schemaVersion": "1.0.0", "sourceId": source["id"], "officialUrl": url,
        "method": "point-in-time-pdf", "retrievedAt": datetime.now(timezone.utc).isoformat(),
        "version": {"of": source["id"], "consolidation": consolidation, "pdfSha256": sha,
                    "inForce": {**window, "basis": {"from": "printed PDF window", "through": "printed PDF window"}},
                    "note": "Whole official point-in-time PDF, including its schedules and future amendments in wholeText. Only the main regulation is indexed as operative sections. The PDF is the authority for layout and tables."},
        "sectionCount": len(sections), "sections": sections, "wholeText": text,
        "legalStatus": "TEXT AND INDEX ONLY — NO SECTIONS INTERPRETED",
        "licence": {"name": "King's Printer Licence – British Columbia",
                    "url": "https://www.bclaws.gov.bc.ca/standards/Licence.html", "notice": versions.bclaws.NOTICE},
    }
    row = {**consolidation, "method": "point-in-time-pdf", "documentUrl": url,
           "pdfSha256": sha, "inForce": window, "sectionCount": len(sections),
           "sections": versions.section_hashes(sections)}
    return report, row


def refuse_replacement(out: Path, report: dict) -> None:
    """A printed PDF window can share a key with an already installed XML source."""
    if not out.exists():
        return
    previous = json.loads(out.read_text(encoding="utf-8"))
    version = previous.get("version", {})
    if (previous.get("method") != "point-in-time-pdf"
            or previous.get("officialUrl") != report["officialUrl"]
            or version.get("pdfSha256") != report["version"]["pdfSha256"]):
        raise ValueError("Existing source has a different edition or format; refusing to replace " + out.name)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", required=True)
    p.add_argument("--from", dest="start", required=True)
    p.add_argument("--cache", required=True, type=Path)
    p.add_argument("--no-index", action="store_true")
    p.add_argument("--keep-parallel", action="store_true",
                   help="Store the dated PDF beside an existing same-window XML archive, with a distinct key")
    args = p.parse_args()
    if args.source != "bc.fppr":
        p.error("whole PDF section indexing currently supports only bc.fppr")
    source = next(s for s in json.loads((versions.CATALOGUE / "sources.json").read_text())["sources"] if s["id"] == args.source)
    doc = source["civix"]["documentId"]
    url = versions.BASE + f"document/id/crbc/crbc/{doc}_pit_{args.start.replace('-', '_')}"
    data = versions.fetch(url, args.cache)
    if not data:
        raise ValueError("No PDF at " + url)
    with tempfile.TemporaryDirectory() as td:
        pdf, txt = Path(td) / "source.pdf", Path(td) / "source.txt"
        pdf.write_bytes(data)
        subprocess.run(["pdftotext", "-layout", str(pdf), str(txt)], check=True)
        text = txt.read_text()
    report, row = capture(source, url, data, text)
    window = row["inForce"]
    key = f"{source['id']}.{window['from']}_{window['through']}"
    out = versions.VERSIONS / (key + ".sections.json")
    if args.keep_parallel:
        if not out.exists() or json.loads(out.read_text(encoding="utf-8")).get("method") != "archived-consolidation-xml":
            raise ValueError("Parallel PDF storage requires the existing XML for this same date key")
        out = versions.VERSIONS / (key + "-pit-pdf.sections.json")
    refuse_replacement(out, report)
    out.write_text(versions.bclaws.dump(report), encoding="utf-8")
    path = versions.HISTORY / f"{source['id']}.history.json"
    history = json.loads(path.read_text())
    history["consolidations"] = sorted([r for r in history["consolidations"] if r["collection"] != row["collection"]] + [row], key=lambda r: r["date"])
    path.write_text(versions.dump_history(history), encoding="utf-8")
    if not args.no_index:
        versions.write_index()
    print("Stored", out, "from", url)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
