"""The reference layer of the Lexifina / lean-canadian-law method over BC Acts (a2aj snapshot).
Executable only (no Lean). Finds every "section N" citation, decides which instrument it points into,
and sorts each one into a class before anything is counted as a candidate fault.

Context resolution, in the order applied:
  1. "section N of the X Act" names the Act directly.
  2. "of that Act" is the last Act named earlier in the same section.
  3. A list item takes the Act its chapeau names: "The following provisions of the Administrative
     Tribunals Act apply ...: (e) Part 6, except sections 47.1 and 47.2".
  4. "of the federal Act", an Act outside the BC corpus, and "of the Agreement", "of the Schedule",
     "of the regulations" and the like are outside this check.
  5. Otherwise the citation is internal ("of this Act" or no instrument named).
A citation "as it read immediately before its repeal", or similar, is intended (transitional).

Classes written: ok, candidate:missing, candidate:repealed, intended:transitional, external,
other-instrument, unresolved. A candidate is not a fault: it still needs the triage reading in
docs/bc-law-lean-pipeline.md, and `--sample N` writes a random sample of candidates for a person to read.

    pip install pandas pyarrow
    python3 -I scripts/legal-rules/lean-spike/bc_refs.py /path/to/a2aj out.csv [--sample 60 sample.csv]
"""
import collections
import json
import re
import sys

import pandas as pd

d, out_path = sys.argv[1], sys.argv[2]
L = pd.read_parquet(f"{d}/LEGISLATION-BC.parquet")
acts = {}
# a2aj keys a repealed run ("60-60.95 [Repealed 2021-38-34.]") by its two ends only.
repealed_runs = collections.defaultdict(list)
RUN = re.compile(r"^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?) \[(?:Repealed|Spent)", re.M)
for r in L.itertuples():
    try:
        acts[r.name_en.strip()] = json.loads(r.unofficial_sections_en)
    except Exception:
        continue
    for a, b in RUN.findall(r.unofficial_text_en or ""):
        repealed_runs[r.name_en.strip()].append((float(a), float(b)))


def in_repealed_run(act, section):
    try:
        x = float(".".join(section.split(".")[:2]))
    except ValueError:
        return False
    return any(a <= x <= b for a, b in repealed_runs[act])


REPEALED = re.compile(r"^\s*\[(Repealed|Spent)", re.I)
NUM = r"\d+(?:\.\d+)*(?:[A-Za-z]{1,3}(?![\w]))?"
CITE = re.compile(
    rf"\bsections? ({NUM})((?:\s*\(\w+\))*)((?:\s*(?:,|and|or|to) {NUM}(?:\s*\(\w+\))*)*)(?P<tail>(?:[^.;:]|\.(?=\d)){{0,140}})"
)
ACT_NAME = r"[A-Z][\w'’,\-() ]*?(?:Act|Code|Charter)(?:, \d{4})?(?: \((?:Canada|British Columbia)\))?"
# What may stand between the cited sections and "of the X Act": subsections, lists, Parts, Divisions.
BETWEEN = rf"^(?:\s*(?:\([^)]*\)|,|and|or|to|or both|{NUM}(?![\d.])|(?:of )?(?:Division|Part|Schedule|Chapter) [\w.]+))*\s*"
NAMED = re.compile(rf"{BETWEEN}of (?:the )?(?P<act>{ACT_NAME})(?![\w])")
THAT_ACT = re.compile(rf"{BETWEEN}of that Act\b")
FEDERAL = re.compile(rf"{BETWEEN}of the federal Act\b")
THIS_ACT = re.compile(rf"{BETWEEN}of this Act\b")
OTHER = re.compile(rf"{BETWEEN}of (?:the|an|a|that|any|each|item|Appendix|Article|Annex|Form)\b")
# "any of the following provisions of the Forest Act: section 75.2 ; section 75.41 ;"
INLINE_LIST = re.compile(r"(?:provisions|sections|enactments) of (?:the )?(?P<act>[^:;]*?):[^:]*$")
# "the Water Sustainability Act except sections 17, 19 (3), ..." and "the Business Corporations Act other than sections 10 to 41"
EXCEPT_WORDS = re.compile(r",? (?:other than|except(?: for)?)(?: (?:sections?|the following)\b)?\s*$|,? (?:other than|except(?: for)?) the following\b")


def except_act(text):
    """The Act in "the X Act except sections ..." or "the X Act, other than the following", if the citation follows it."""
    hits = list(EXCEPT_WORDS.finditer(text))
    if not hits or any(c in text[hits[-1].end() :] for c in ";:"):
        return None
    names = act_names(text[max(0, hits[-1].start() - 160) : hits[-1].start()])
    return names[-1] if names else None
# One-off Acts that cite other Acts as they read when enacted.
HISTORICAL = re.compile(r"Enabling and Validating|Statutes Amendment|Amendment Act|Miscellaneous|Transitional")
# Words that put a citation in another instrument's or an earlier text's numbering.
READ_AS = re.compile(r"(?:the |a )?references? to\s*$|(?:previous|former|new) $")
REPEAL_POWER = re.compile(r"\brepeal\s*$")
REVISION = re.compile(r"^\s*,? ((?:R\.)?S\.B\.C\. \d{4}, c\. \d+)")
citation_of = {r.name_en.strip(): (r.citation_en or "").replace(".", "") for r in L.itertuples()}
QUOTES = re.compile(r"[\"“”]")
TRANSITIONAL = re.compile(
    r"immediately before|(?:before|prior to|despite) (?:its|their|the) repeal|as (?:it|they|those provisions|that provision|the section|those sections) reads?\b"
    r"|before the coming into force|as it was on|(?:is|was|are|were) repealed|repeal of (?:that|the) section",
    re.I,
)
# An Act's name in running text: capitalised words, with the small words titles keep in lower case.
TITLE_WORD = r"(?:[A-Z][\w'’\-.]*|\([A-Z][\w ]*\)),?"
SMALL = r"(?:and|of|the|for|in|on|to|by|a|an)"
TITLED_ACT = rf"{TITLE_WORD}(?: (?:{SMALL} )*{TITLE_WORD})*? (?:Act|Code|Charter)(?:, \d{{4}})?(?: \((?:Canada|British Columbia)\))?"
ACT_ANYWHERE = re.compile(rf"(?<![\w])(?:the )?({TITLED_ACT}|federal Act)(?![\w])")
LEADING = re.compile(r"^(?:(?:The|For|In|Without|Subject|Despite|If|Under|Section|Sections|Part|Parts|This|That|Any|An|A) )+")
MARKER = re.compile(r"^\(([0-9]+(?:\.[0-9]+)?|[a-z]+(?:\.[0-9]+)?|[A-Z](?:\.[0-9]+)?)\)")
ROMAN = {"i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"}


def level(line, previous_letter):
    """0 unmarked, 1 (1), 2 (a), 3 (i), 4 (A)."""
    m = MARKER.match(line.strip())
    if not m:
        return 0, previous_letter
    mk = m.group(1).split(".")[0]
    if mk.isdigit():
        return 1, previous_letter
    if mk.isupper():
        return 4, previous_letter
    if mk in ROMAN and not (len(mk) == 1 and previous_letter == chr(ord(mk) - 1)):
        return 3, previous_letter
    return 2, mk


def act_names(text):
    """Acts named in running text, "this Act" excluded; "the federal Act" is kept as "(federal Act)"."""
    out = []
    for n in ACT_ANYWHERE.findall(text):
        n = LEADING.sub("", n.strip())
        if n == "federal Act":
            out.append("(federal Act)")
        elif n not in ("Act", "Code") and len(n.split()) > 1:
            out.append(n)
    return out


def chapeau_lines(lines, i):
    """The chapeau chain of line i, innermost first: (line number, text) of each line introducing a list."""
    letters, levels = None, []
    for ln in lines[: i + 1]:
        lv, letters = level(ln, letters)
        levels.append(lv)
    want, out = levels[i], []
    for j in range(i - 1, -1, -1):
        if levels[j] < want:
            if lines[j].rstrip().endswith((":", ",")) or "following" in lines[j]:
                out.append((j, lines[j]))
            want = levels[j]
            if want == 0:
                break
    return out


INSTRUMENT_WORDS = re.compile(r"^(?:the )?[A-Z][^,:;]*?(?:Regulations?|Rules|Bylaw|Agreement|Convention)\b")


def chapeau_act(lines, i):
    """The instrument a list item's chapeau chain names as the source of its provisions, if any:
    an Act's name, "(federal Act)", "(other instrument)" or None for this Act."""
    for j, ch in chapeau_lines(lines, i):
        if m := re.search(r"following (?:provisions|sections|enactments) of (?:the )?(.*?)(?:,|:| apply| as| before| do| does| in | is |$)", ch):
            src = m.group(1)
            if src.startswith("this Act"):
                return None
            if src.startswith("that Act"):
                before = act_names("\n".join(lines[:j]) + " " + ch[: m.start()])
                return before[-1] if before else None
            if src.startswith("federal Act"):
                return "(federal Act)"
            if INSTRUMENT_WORDS.match(src):
                return "(other instrument)"
            names = act_names("the " + src)
            if names:
                return names[0]
            continue  # "of Part 13": look further out
        if ea := except_act(ch.rstrip(":, ")):
            return ea
    return None


stats = collections.Counter()
rows = []
for name, secs in acts.items():
    for sid, text in secs.items():
        if REPEALED.match(text):
            continue
        lines = text.split("\n")
        offsets, pos = [], 0
        for ln in lines:
            offsets.append(pos)
            pos += len(ln) + 1
        for m in CITE.finditer(text):
            li = max(k for k, o in enumerate(offsets) if o <= m.start())
            targets = [m.group(1)] + re.findall(rf"(?:,|and|or) ({NUM})", m.group(3))
            tail = m.group("tail")
            after = text[m.end() - len(tail) : m.end() + 160]
            line = lines[li]
            in_line = text[offsets[li] : m.start()]
            if not re.fullmatch(r"\d+(?:\.\d+)*", sid):
                # An appendix or schedule printing an agreement's own numbering.
                stats["other-instrument"] += len(targets)
                rows.extend(("other-instrument", "appendix", name, sid, None, t, line.strip()[:200]) for t in targets)
                continue
            if len(QUOTES.findall(in_line)) % 2 == 1:
                # Inside quoted words ("... were a reference to “section 151 (2)”").
                stats["quoted"] += len(targets)
                rows.extend(("quoted", "quoted", name, sid, None, t, line.strip()[:200]) for t in targets)
                continue
            if READ_AS.search(in_line) or REPEAL_POWER.search(in_line):
                # "the reference to section 163 (3)", "the previous section 553", "may ... repeal sections 196 to 203"
                cls = "intended:read-as" if READ_AS.search(in_line) else "intended:repeal-power"
                stats[cls] += len(targets)
                rows.extend((cls, "context", name, sid, None, t, line.strip()[:200]) for t in targets)
                continue
            if (nm := NAMED.match(tail)) and nm.group("act") not in ("Act",):
                tgt_act, how = nm.group("act").strip(), "named"
                rev = REVISION.match(tail[nm.end() :])
                if rev and rev.group(1).replace(".", "") != citation_of.get(tgt_act, ""):
                    # "the Insurance Act, R.S.B.C. 1979, c. 200": an earlier revision of the Act.
                    stats["intended:historical"] += len(targets)
                    rows.extend(("intended:historical", "revision", name, sid, tgt_act, t, line.strip()[:200]) for t in targets)
                    continue
            elif THAT_ACT.match(tail):
                before = act_names(text[: m.start()])
                tgt_act, how = (before[-1], "that-act") if before else (None, "that-act")
            elif FEDERAL.match(tail):
                tgt_act, how = "(federal Act)", "federal"
            elif THIS_ACT.match(tail):
                tgt_act, how = name, "internal"
            elif OTHER.match(tail):
                stats["other-instrument"] += len(targets)
                for t in targets:
                    rows.append(("other-instrument", "other", name, sid, None, t, line.strip()[:200]))
                continue
            elif (il := INLINE_LIST.search(in_line)) and (names := act_names("the " + il.group("act"))):
                tgt_act, how = names[0], "inline-list"
            elif ea := except_act(in_line):
                tgt_act, how = ea, "except-list"
            elif (ca := chapeau_act(lines, li)) and ca != name:
                tgt_act, how = ca, "chapeau"
                if ca == "(other instrument)":
                    stats["other-instrument"] += len(targets)
                    rows.extend(("other-instrument", "chapeau", name, sid, None, t, line.strip()[:200]) for t in targets)
                    continue
            else:
                tgt_act, how = name, "internal"
            context = " ".join([after, line, *(ch for _, ch in chapeau_lines(lines, li))])
            transitional = bool(TRANSITIONAL.search(context))
            is_range = " to " in m.group(3)
            for k, t in enumerate(targets):
                if tgt_act is None:
                    cls = "unresolved"
                elif tgt_act not in acts:
                    cls = "external"
                elif transitional:
                    cls = "intended:transitional"
                elif tgt_act != name and HISTORICAL.search(name) and (t not in acts[tgt_act] or REPEALED.match(acts[tgt_act][t])):
                    cls = "intended:historical"
                elif t not in acts[tgt_act] and in_repealed_run(tgt_act, t):
                    cls = "candidate:repealed"
                elif t not in acts[tgt_act]:
                    cls = "candidate:missing"
                elif REPEALED.match(acts[tgt_act][t]) and not (is_range and k == 0):
                    cls = "candidate:repealed"
                else:
                    cls = "ok"
                stats[cls] += 1
                stats[f"how:{how}"] += 1
                rows.append((cls, how, name, sid, tgt_act, t, line.strip()[:200]))

print(len(acts), "Acts")
for k, v in sorted(stats.items()):
    print(f"  {k}: {v}")
out = pd.DataFrame(rows, columns=["class", "how", "act", "section", "target_act", "target_section", "line"])
out.to_csv(out_path, index=False)
cands = out[out["class"].str.startswith("candidate")]
for a in ["Forest and Range Practices Act", "Forest Act", "Wildfire Act", "Income Tax Act", "Water Sustainability Act"]:
    print(a, cands[cands.act == a]["class"].value_counts().to_dict())
if "--sample" in sys.argv:
    i = sys.argv.index("--sample")
    n, path = int(sys.argv[i + 1]), sys.argv[i + 2]
    s = cands.sample(min(n, len(cands)), random_state=20261209).copy()
    s["verdict"] = ""  # misread / intended / fault, read against the official consolidation
    s["note"] = ""
    s.to_csv(path, index=False)
    print(f"Wrote a sample of {len(s)} candidates to {path}")
