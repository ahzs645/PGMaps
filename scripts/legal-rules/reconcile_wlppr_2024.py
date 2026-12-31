"""Reproduce the December 2024 WLPPR from two stored BC Laws transcriptions.

The archive's independently recorded fingerprints cover the printed blocks, not
the headings or XML. Refuse any missing, extra or non-matching section. A fresh
download with the original XML digest can replace this reconciliation.
"""
import json

from import_bclaws_versions import HISTORY, VERSIONS, bclaws, section_hashes, window, write_index


def main() -> None:
    history = json.loads((HISTORY / "bc.wlppr.history.json").read_text(encoding="utf-8"))
    row = next(r for r in history["consolidations"] if r["collection"] == "loo110")
    earlier = "bc.wlppr.2017-12-31_2023-06-25.sections.json"
    archived = json.loads((VERSIONS / earlier).read_text(encoding="utf-8"))
    current = json.loads((VERSIONS.parent / "bc.wlppr.sections.json").read_text(encoding="utf-8"))
    old = {s["number"]: s for s in archived["sections"]}
    # The amendments on 27 October 2025 changed exactly these three sections.
    sections = [old[s["number"]] if s["number"] in ("10", "39", "60") else s for s in current["sections"]]
    if len(sections) != row["sectionCount"] or section_hashes(sections) != row["sections"]:
        raise ValueError("The complete WLPPR text no longer matches loo110")
    whole = window(history, row["date"])
    report = {
        "schemaVersion": history["schemaVersion"],
        "sourceId": history["sourceId"],
        "officialUrl": row["documentUrl"],
        "method": "archived-section-reconciliation",
        "retrievedAt": history["retrievedAt"],
        "version": {
            "of": history["sourceId"],
            "consolidation": {k: row[k] for k in ("collection", "title", "date")},
            "xmlSha256": row["xmlSha256"],
            "inForce": {k: whole[k] for k in ("from", "through", "basis")},
            "note": "The retrieval date and XML checksum refer to the stored BC Laws archive history. "
                    "No fresh XML was retrieved. Printed blocks for sections 10, 39 and 60 come from loo108 "
                    "and the rest from the November 2026 transcription. All 109 section texts match the "
                    "loo110 fingerprints. Headings and formatting are outside that comparison.",
        },
        "sectionCount": len(sections),
        "sections": sections,
        "legalStatus": current["legalStatus"],
        "licence": current["licence"],
    }
    out = VERSIONS / f"bc.wlppr.{whole['from']}_{whole['through']}.sections.json"
    out.write_text(bclaws.dump(report), encoding="utf-8")
    write_index()
    print(out)


if __name__ == "__main__":
    main()
