"""Turns score.py's results.json and the plots' metadata into the benchmark's tables (Markdown).

    python3 build_report.py DATA/plots.json results.json OUT.md

Each plot is a 100 m processing square (1 ha) round a 60 m core; times are for the processing
square, agreement and stand figures for the core. "Tile" scales a method's median s/M returns to
the whole tile's returns (no overlap or tiling overhead counted).
"""
import json
import statistics as st
import sys
from pathlib import Path

LABEL = {
    "faib_chm_mean": "FAIB rule on FAIB's CHM (control)",
    "faib_chm_raw": "FAIB rule on FAIB's CHM, no smoothing",
    "faib_lmf": "FAIB-style local maxima (our CHM)",
    "lidr_dalponte2016": "lidR Dalponte 2016",
    "lidr_silva2016": "lidR Silva 2016",
    "lidr_li2012": "lidR Li 2012 (points)",
    "foresttools_small": "ForestTools vwf+mcws, 0.04x+0.5",
    "foresttools_ref": "ForestTools vwf+mcws, 0.06x+0.5",
    "foresttools_large": "ForestTools vwf+mcws, 0.10x+0.5",
    "treeiso": "Treeiso (cut-pursuit, TLS defaults)",
    "scatr_als20": "SCATR-ITS, ALS-XL-20 weights",
    "satv2_v3": "SegmentAnyTreeV2, v3 weights",
    "satv2_v2": "SegmentAnyTreeV2, v2 weights",
    "forestformer3d": "ForestFormer3D, released weights",
}
GPU = {"scatr_als20", "satv2_v3", "satv2_v2", "forestformer3d"}


def fmt(v, nd=0):
    if v is None:
        return "–"
    return f"{v:,.{nd}f}" if isinstance(v, (int, float)) else str(v)


def med(xs):
    xs = [x for x in xs if x is not None]
    return st.median(xs) if xs else None


def main(plots_json: Path, results_json: Path, out: Path) -> None:
    meta = json.loads(plots_json.read_text())
    r = json.loads(results_json.read_text())
    tile_returns = meta.get("meta", {}).get("tile_returns") or meta.get("tile_returns")
    plots = r["plots"]
    order = [m for m in LABEL if m in r["methods"]] + sorted(set(r["methods"]) - set(LABEL))
    L = []
    w = L.append

    w("## Run time and memory\n")
    w("One job per plot (1 ha processing square), measured from outside: wall time includes start-up, "
      "file reading and the model's own preparation. *Method's own s* is the time the script measured round the "
      "method itself (ground normalisation and CHM included for the R methods; data preparation and inference for "
      "the models), without interpreter start-up and file reading. *Tile* scales the wall time per million returns "
      "to the whole tile, single process, no tiling overhead. Medians over the plots that finished.\n")
    w("| Method | Plots ok | Wall s per plot (1 ha) | Method's own s | s / M returns | Peak RAM MB | Peak GPU MB | Tile (h) |")
    w("|---|---|---|---|---|---|---|---|")
    for m in order:
        recs = [rec for rec in r["methods"][m].values() if rec.get("measured")]
        ok = [rec for rec in recs if rec["measured"]["returncode"] == 0]
        walls = [rec["measured"]["wall_s"] for rec in ok]
        per_m = [rec["measured"]["wall_s"] / (plots[pid]["returns"] / 1e6)
                 for pid, rec in r["methods"][m].items() if rec in ok]
        tile = med(per_m) * tile_returns / 1e6 / 3600 if (per_m and tile_returns) else None
        own = med([(rec.get("inner") or {}).get("prep_s", 0) + (rec.get("inner") or {}).get("method_s", 0)
                   for rec in ok if (rec.get("inner") or {}).get("method_s") is not None])
        w(f"| {LABEL.get(m, m)} | {len(ok)}/{len(recs)} | {fmt(med(walls), 1)} | {fmt(own, 1)} | "
          f"{fmt(med(per_m), 1)} | {fmt(max((x['measured']['peak_rss_mb'] for x in ok), default=None))} | "
          f"{fmt(max((x['measured']['peak_gpu_mb'] for x in ok), default=None)) if m in GPU else '–'} | {fmt(tile, 1)} |")

    w("\n## Agreement with FAIB's treetops\n")
    w("One-to-one matches within 3 m between each method's trees (top at or above 5 m in the core) and FAIB's "
      "eVRI treetops. This is agreement with FAIB's CHM product, not accuracy: FAIB's treetops cannot see "
      "trees under the canopy, so a method that finds them is counted as wrong here. Pooled over all plots.\n")
    w("| Method | FAIB tops | Method trees | Matched | Precision | Recall | F1 | Height bias m | Height MAE m |")
    w("|---|---|---|---|---|---|---|---|---|")
    for m in order:
        tp = n_ref = n_m = 0
        bias, mae = [], []
        for pid, rec in r["methods"][m].items():
            v = rec.get("vs_faib")
            if not v:
                continue
            ref = plots[pid]["faib_treetops"]
            tp += v["tp"]; n_ref += ref
            n_m += round(v["tp"] / v["precision"]) if v["precision"] else 0
            if v.get("height_bias_m") is not None:
                bias.append((v["height_bias_m"], v["tp"])); mae.append((v["height_mae_m"], v["tp"]))
        if not n_ref:
            continue
        p = tp / n_m if n_m else 0.0
        rc = tp / n_ref
        f1 = 2 * p * rc / (p + rc) if p + rc else 0.0
        wb = sum(b * k for b, k in bias) / max(1, sum(k for _, k in bias)) if bias else None
        wm = sum(b * k for b, k in mae) / max(1, sum(k for _, k in mae)) if mae else None
        w(f"| {LABEL.get(m, m)} | {n_ref} | {n_m} | {tp} | {p:.2f} | {rc:.2f} | {f1:.2f} | {fmt(wb, 2)} | {fmt(wm, 2)} |")

    w("\n## Stand figures beside VRI and FAIB's enhanced inventory\n")
    w("Per plot core (0.36 ha). VRI is the rank-1 polygon holding the core, projected to 2025; FAIB eVRI is "
      "the 20 m metrics (chm_p95, treetops per ha from TTall) over the core's nine cells. Methods' volume uses "
      "Jucker crown-to-DBH and Nigh's interior equations with the polygon's leading species, as the inventory "
      "page does. Stems are trees with tops at or above 5 m.\n")
    for pid, pl in plots.items():
        v = pl["vri"]
        mp = next(q for q in meta["plots"] if q["id"] == pid)
        w(f"### {pid}: {pl['group']}, {mp.get('hclass', '')} (p95 {pl['p95']} m)\n")
        w(f"VRI: {v.get('SPECIES_CD_1')} {v.get('SPECIES_PCT_1')}%"
          f"{', ' + str(v.get('SPECIES_CD_2')) + ' ' + str(v.get('SPECIES_PCT_2')) + '%' if v.get('SPECIES_CD_2') else ''}, "
          f"age {v.get('PROJ_AGE_1')}, height {v.get('PROJ_HEIGHT_1')} m, {v.get('VRI_LIVE_STEMS_PER_HA')} stems/ha, "
          f"{fmt(v.get('LIVE_STAND_VOLUME_125'))} m³/ha (12.5 cm+), crown closure {v.get('CROWN_CLOSURE')}%, "
          f"reference year {v.get('REFERENCE_YEAR')}.  ")
        w(f"FAIB eVRI: p95 {pl['p95']} m, {fmt(mp.get('faib_tt_per_ha'))} treetops/ha (TTall), "
          f"{pl['faib_treetops']} treetops in the core ({pl['faib_stems_per_ha']}/ha), "
          f"top height {fmt(pl['faib_top_height_m'], 1)} m.\n")
        w("| Method | Stems / ha | Top height m | Merch m³/ha | Total m³/ha | F1 vs FAIB tops |")
        w("|---|---|---|---|---|---|")
        w(f"| VRI | {fmt(v.get('VRI_LIVE_STEMS_PER_HA'))} | {fmt(v.get('PROJ_HEIGHT_1'), 1)} | "
          f"{fmt(v.get('LIVE_STAND_VOLUME_125'))} (12.5 cm+) | – | – |")
        w(f"| FAIB eVRI treetops | {pl['faib_stems_per_ha']} | {fmt(pl['faib_top_height_m'], 1)} | – | – | – |")
        for m in order:
            rec = r["methods"][m].get(pid)
            if not rec:
                continue
            s, vf = rec.get("stand") or {}, rec.get("vs_faib") or {}
            if rec.get("error") or not s:
                rc = rec["measured"]["returncode"] if rec.get("measured") else "?"
                w(f"| {LABEL.get(m, m)} | failed (rc {rc}) | | | | |")
                continue
            w(f"| {LABEL.get(m, m)} | {fmt(s.get('stems_per_ha'))} | {fmt(s.get('top_height_m'), 1)} | "
              f"{fmt(s.get('merch_m3_ha'))} | {fmt(s.get('total_m3_ha'))} | {fmt(vf.get('f1'), 2)} |")
        w("")
    out.write_text("\n".join(L) + "\n")
    print(f"wrote {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
