"""Extra province-wide search for connected drainage shorthand and descriptions."""

import re
from pathlib import Path

from bc_search import SOURCES, query

PATTERN = re.compile(
    r"\bH[ ._–-]*C[ ._–-]*N[ ._–-]*C[ ._–-]*D\b|\bhydrol\w*[- ]+(?:\w+ ){0,2}connect|\bconnected (?:non[- ]?classified )?drainage|\bNCD\b.{0,80}permanent barrier",
    re.IGNORECASE,
)


def main():
    Path("source").mkdir(exist_ok=True)
    for k, (table, field, date, ident, _) in SOURCES.items():
        terms = [
            "HC%NCD",
            "H.C.%N.C.D",
            "HC%N-C-D",
            "HC%N C D",
            "hydrol%connect",
            "connect%drain",
            "NCD%barrier",
            "non%class%connect",
        ]
        where = " OR ".join(f"{field} ILIKE '%{part}%'" for part in terms)
        rows = list(
            query(k, table, "connected", where, f"OBJECTID,{field},{date},{ident}")
        )
        print(k, len(rows))
        for r in rows:
            p = r["properties"]
            note = " ".join((p[field] or "").split())
            if PATTERN.search(note):
                print(k, p[ident], p[date], note[:240])


if __name__ == "__main__":
    main()
