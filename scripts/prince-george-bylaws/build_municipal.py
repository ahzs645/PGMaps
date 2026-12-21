"""Compile facts, use names and simple dimensional baselines from the checked Zoning 7850 PDF."""

import argparse
import json
import re
from hashlib import sha256
from pathlib import Path

from monitor import OUT, TRACKED, inventory, source_id

FIELDS = {
    "total combined gross floor area of accessory buildings and structures on a site": "accessoryGross",
    "setback between principal buildings on a site": "separation",
    "site area": "area",
    "site width": "width",
    "number of dwellings in one building": "perBuilding",
    "total combined ground floor area of accessory buildings and structures on a site": "accessoryArea",
    "ground floor area": "floor",
    "lot area": "area",
    "lot width": "width",
    "site coverage": "coverage",
    "building site coverage": "coverage",
    "height": "height",
    "building height": "height",
    "number of storeys": "storeys",
    "front yard": "front",
    "rear yard": "rear",
    "exterior side yard": "exterior",
    "interior side yard": "interior",
    "setback between principal buildings": "separation",
    "setback between buildings": "separation",
    "setback between principal buildings on the site": "separation",
    "density": "density",
    "residential density": "density",
    "floor area ratio": "far",
}
UNITS = {
    "accessoryGross": "m²",
    "area": "m²",
    "perBuilding": "",
    "accessoryArea": "m²",
    "floor": "m²",
    "coverage": "%",
    "density": "dwellings/ha",
    "storeys": "",
    "far": "",
}
HEAD = re.compile(r"^(?:[0-9]{1,2}\.){2}[0-9]{1,2}(?=\s|$)")
LIMIT = re.compile(
    r"(?:the )?(minimum|maximum) (.*?) is ([0-9,]+(?:\.[0-9]+)?)\s*(dwellings/ha|dwelling units/ha|ha|m²|m2|m|%)?(?![a-z])",
    re.IGNORECASE,
)


def numeric(row):
    text = (
        row["text"]
        .lower()
        .replace("units/ha", "dwellings/ha")
        .replace("dwelling dwellings/ha", "dwellings/ha")
    )
    pair = re.fullmatch(
        r"(the minimum .*? is [0-9,.]+ ?(?:m²|m)) and (the (?:maximum|minimum) .*? is [0-9,.]+ ?(?:m²|m))\.",
        " ".join(text.split()),
    )
    if pair:
        return numeric(dict(row, text=pair[1])) + numeric(dict(row, text=pair[2]))
    text = text.replace("the total maximum combined", "the maximum total combined")
    text = text.replace("front, side, and, rear yard", "front, side and rear yard")
    text = text.replace(
        "front yard, side yard, and rear yard", "front, side and rear yard"
    )
    text = text.replace(
        "front, side, and rear yards are", "front, side and rear yards is"
    )
    if (
        row["scope"] == "secondary"
        and text.startswith("in addition to ")
        and ", the maximum ground floor" in text
    ):
        text = text.split(", the maximum", 1)[-1]
        text = "maximum" + text
    match = LIMIT.match(text)
    if not match:
        return []
    bound, subject, raw, unit = match.groups()
    scope = row["scope"]
    if subject in (
        "front, side and rear",
        "front, side and rear yard",
        "front, side, and rear yard",
        "front, side and rear yards",
    ):
        fields = ["front", "interior", "exterior", "rear"]
    elif subject == "front and side yard":
        fields = ["front", "interior", "exterior"]
    elif subject == "side yard":
        fields = ["interior", "exterior"]
    elif subject in FIELDS:
        fields = [FIELDS[subject]]
    else:
        return []
    value = float(raw.replace(",", ""))
    unit = (unit or "").replace("m2", "m²").replace("dwelling units/ha", "dwellings/ha")
    if unit == "ha":
        unit, value = "m²", value * 10000
    if UNITS.get(fields[0], "m") != unit:
        return []
    suffix = text[match.end() :].strip(" .")
    # A conditional number is a comparison with the printed baseline only.
    # Never silently strip the qualification or apply it as an unconditional limit.
    if suffix.startswith(("for ", "when ", "in ", "or ", "to ", "per ", "if ", "on ")):
        return []
    return [
        dict(
            field=f,
            op="min" if bound == "minimum" else "max",
            value=value,
            scope=scope,
            clause=row["clause"],
            page=row["page"],
            conditional=bool(suffix),
            **({"condition": " ".join(suffix.split())[:210]} if suffix else {}),
        )
        for f in fields
    ]


def extract(pdf, section, begin, end):
    uses, rows, headings = [], [], []
    active = group = item = None
    heading = ""
    for page in range(begin, end):
        lines = [s.strip() for s in pdf[page - 1].get_text().splitlines() if s.strip()]
        for line in lines[2:]:
            if re.fullmatch(
                r"(?:Bylaw(?: No\.)? [0-9]{4}|Amending|Bylaws|Z18|Z13|Deleted.*)",
                line,
                re.IGNORECASE,
            ):
                continue
            match = HEAD.match(line)
            if match and match[0].startswith(section + "."):
                active = match[0]
                heading = ""
                group = item = None
                line = line[match.end() :].strip()
                if not line:
                    continue
            if not active:
                continue
            if line.startswith("Regulations for Secondary Dwellings"):
                group, item = "secondary", None
                continue
            if not heading:
                heading = line
                if "Principal Uses" in line:
                    group = "principalUse"
                elif "Secondary Uses" in line or "Secondary to" in line:
                    group = "secondaryUse"
                elif "Subdivision" in line:
                    group = "subdivision"
                elif "Accessory" in line:
                    group = "accessory"
                elif "Development" in line:
                    group = "principal"
                else:
                    group = None
                if group in ("principal", "subdivision", "accessory"):
                    headings.append({"scope": group, "clause": active, "page": page})
                continue
            if group in ("principalUse", "secondaryUse"):
                if line.startswith("•") or (
                    not item and line.lower().startswith("residential security")
                ):
                    item = {"text": "", "role": group, "clause": active, "page": page}
                    uses.append(item)
                    line = line.lstrip("• ")
                if item and line:
                    item["text"] = (item["text"] + " " + line).strip()
                continue
            if group:
                number = re.match(r"^(\d{1,2})(?:\.\s*|\s+)(?=[A-Za-z*]|$)", line)
                if number:
                    item = {
                        "clause": f"{active}({number[1]})",
                        "scope": group,
                        "page": page,
                        "text": "",
                    }
                    rows.append(item)
                    line = line[number.end() :]
                if item:
                    item["text"] = (item["text"] + " " + line).strip()
    # Some wrapped lines omit or insert a bullet in the published PDF.
    corrected = []
    splits = {
        "retail, farmers market retail, flea market": 22,
        "retail, convenience retail, flea market": 19,
        "vehicle wash, minor service station, minor": 19,
        "housing, stacked row housing, two-unit": 20,
        "health service, minor housing, supportive": 21,
    }
    for u in uses:
        text = u["text"].lower()
        if text in splits:
            cut = splits[text]
            corrected.extend(
                [
                    dict(u, text=text[:cut].strip(), ambiguous=True),
                    dict(u, text=text[cut:].strip(), ambiguous=True),
                ]
            )
        elif (
            text.startswith(("specialized only", "security/operator unit"))
            and corrected
            and corrected[-1]["text"].lower()
            in ("community care facility,", "residential")
        ):
            corrected[-1]["text"] += " " + u["text"]
            corrected[-1]["ambiguous"] = True
        else:
            corrected.append(u)
    uses = corrected
    for u in uses:
        label = re.sub(r"(?<=[a-z])- (?=[a-z])", "-", u.pop("text"))
        label = re.sub(r"\s+Bylaw.*$", "", label).strip(" .")
        name = re.split(
            r"\s+(?:only\b|on (?:lot|site|parcel)|in (?:zone |[a-z]{1,3}\d)|except\b|provided\b|subject to\b|where\b|limited to\b|but\b|if\b|with a\b)",
            label,
            flags=re.IGNORECASE,
        )[0].strip(" ,")
        name = re.sub(
            r" (?:permitted|of|to housing,? transitional|\([a-c](?: and b)?\))$",
            "",
            name,
            flags=re.IGNORECASE,
        )
        key = (
            name.lower()
            .replace(" and boarding", " & boarding")
            .replace("fourplex", "four-plex")
            .replace("center", "centre")
            .replace("daycare", "day care")
        )
        key = re.sub(r"\s*/\s*", "/", key)
        key = {
            "religious, assembly": "religious assembly",
            "health, service, community outreach": "health service, community outreach",
            "housing supportive": "housing, supportive",
            "vehicle repair major": "vehicle repair, major",
            "vehicle wash minor": "vehicle wash, minor",
            "secondary dwellings": "secondary dwelling",
            "community care facility. specialized": "community care facility, specialized",
        }.get(key, key)
        u.update(
            name=key,
            qualified=u.pop("ambiguous", False)
            or name != label
            or len(label) > 64
            or u["clause"] == "12.1.4",
        )
        if u["qualified"]:
            u["qualification"] = label[:118]
    return {
        "section": section,
        "page": begin,
        "uses": uses,
        "limits": [v for r in rows for v in numeric(r)],
        "headings": headings,
    }, rows


def compile_zones(path, debug):
    import fitz

    pdf = fitz.open(path)
    starts = sorted(
        (int(page), code, section)
        for code, section, page in re.findall(
            r"^\s*([A-Z]+\d*): \['([0-9.]+)', (\d+)\]",
            (OUT.parent / "zoneSections.ts").read_text(),
            re.MULTILINE,
        )
    )
    zones = {}
    for i, (begin, code, section) in enumerate(starts):
        end = starts[i + 1][0] if i + 1 < len(starts) else 227
        zone, rows = extract(pdf, section, begin, end)
        if debug:
            for row in rows:
                if not numeric(row):
                    print(code, row["clause"], row["text"][:104])
        # These two tables have separate development-type columns, handled in the evaluator.
        if code in ("Z9", "Z19"):
            zone["limits"] = []
        if not zone["uses"] or not zone["headings"]:
            raise ValueError("Incomplete zoning section " + code)
        zones[code] = zone
    return zones


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zoning_pdf", type=Path)
    parser.add_argument("--debug", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    data = inventory()
    sources = {
        source_id(r): {"url": r["document_urls"], "sha256": r["document_sha256"]}
        for r in data
        if source_id(r) in TRACKED
    }
    if sha256(args.zoning_pdf.read_bytes()).hexdigest() != sources["7850"]["sha256"]:
        raise ValueError(
            "Review the new PDF edition and section starts before rebuilding."
        )
    zones = compile_zones(args.zoning_pdf, args.debug)
    register = [
        {
            "id": r["record_id"],
            "number": r["number"],
            "title": r["title"],
            "adopted": r["adopted"],
            "missing": r["status"] != "indexed",
            "weak": bool(int(r["remaining_low_text_pages"] or 0)),
        }
        for r in data
    ]
    target = OUT / "catalogue.json"
    encoded = (
        json.dumps(
            {"sources": sources, "zones": zones, "register": register},
            ensure_ascii=False,
            indent=2,
        )
        + "\n"
    )
    if args.check:
        if target.read_text() != encoded:
            raise ValueError("Municipal catalogue is stale")
    else:
        target.write_text(encoded)
    print(
        len(zones),
        "zones",
        sum(len(z["uses"]) for z in zones.values()),
        "uses",
        sum(len(z["limits"]) for z in zones.values()),
        "limits",
    )


if __name__ == "__main__":
    main()
