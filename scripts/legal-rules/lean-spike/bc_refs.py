"""Feasibility spike: the Lexifina/lean-canadian-law 'reference layer' over BC Acts (a2aj snapshot).
Executable only (no Lean). Counts internal and named-Act section citations and how many resolve.

Input: a directory holding LEGISLATION-BC.parquet from huggingface.co/datasets/a2aj/canadian-laws.
Output: a CSV of candidates (missing target, or target marked repealed). A candidate is not a fault:
it still needs the triage reading described in docs/bc-law-lean-pipeline.md.

    pip install pandas pyarrow
    python3 -I scripts/legal-rules/lean-spike/bc_refs.py /path/to/a2aj /path/to/bc-ref-candidates.csv
"""
import pandas as pd, json, re, sys, collections
d = sys.argv[1]
L = pd.read_parquet(f"{d}/LEGISLATION-BC.parquet")
acts = {}
for r in L.itertuples():
    try: s = json.loads(r.unofficial_sections_en)
    except Exception: continue
    acts[r.name_en.strip()] = s
REPEALED = re.compile(r"^\s*\[(Repealed|Spent)", re.I)
num = r"\d+(?:\.\d+)*"
cite = re.compile(rf"\bsections? ({num})((?:\s*\(\w+\))*)((?:(?:,| and| or| to) {num}(?:\s*\(\w+\))*)*)(?P<tail>[^.;:]{{0,120}})")
named = re.compile(r"^\s*(?:\([^)]*\)\s*)*of (?:the )?(?P<act>[A-Z][\w'’,\- ]*?(?:Act|Code)(?:, \d{4})?)\b")
stats = collections.Counter(); faults = []
for name, secs in acts.items():
    for sid, text in secs.items():
        if REPEALED.match(text): continue
        for m in cite.finditer(text):
            targets = [m.group(1)] + re.findall(rf"(?:,| and| or) ({num})", m.group(3))
            rng = re.search(rf" to ({num})", m.group(3))
            tail = m.group("tail"); nm = named.match(tail)
            if nm:
                tgt_act = nm.group("act").strip()
                if tgt_act in ("Act",): continue
                tsecs = acts.get(tgt_act); kind = "named"
                if tsecs is None: stats["named:act-not-in-BC-corpus"] += 1; continue
            elif re.match(r"^\s*(?:\([^)]*\)\s*)*of (that|the|an|a|this Act's)\b", tail) and not re.match(r"^\s*(?:\([^)]*\)\s*)*of this Act", tail):
                stats["unresolved-context"] += 1; continue
            else:
                tsecs, tgt_act, kind = secs, name, "internal"
            for t in targets:
                stats[f"{kind}:total"] += 1
                if t not in tsecs:
                    stats[f"{kind}:missing"] += 1; faults.append((kind, name, sid, tgt_act, t, "missing", m.group(0)[:100]))
                elif REPEALED.match(tsecs[t]):
                    stats[f"{kind}:to-repealed"] += 1; faults.append((kind, name, sid, tgt_act, t, "repealed", m.group(0)[:100]))
                else: stats[f"{kind}:ok"] += 1
print(len(acts), "Acts"); [print(f"  {k}: {v}") for k, v in sorted(stats.items())]
out = pd.DataFrame(faults, columns=["kind","act","section","target_act","target_section","why","context"])
out.to_csv(sys.argv[2], index=False)
for a in ["Forest and Range Practices Act","Forest Act","Wildfire Act","Income Tax Act","Water Sustainability Act"]:
    print(a, out[out.act==a].why.value_counts().to_dict())
print(out.sample(12, random_state=1).to_string())
