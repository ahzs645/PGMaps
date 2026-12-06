"""Control: FAIB's treetop rule run on FAIB's own 1 m CHM (the bem_chm product's CHM band) rather
than one made here, so a disagreement with FAIB's treetops can be split between the CHM and the
rule. Tops are 3 x 3 local maxima of the CHM (raw, or after a 3 x 3 mean with "mean") at or above
5 m, with the raw CHM height at the top (as FAIB's treetops carry), written in the plot file's coordinates like lidr_one.R's tops.csv.
    python3 faib_chm_tops.py PLOT.laz OUT [raw|mean]
"""
import csv, glob, json, sys, time
from pathlib import Path
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from scipy.ndimage import maximum_filter, uniform_filter
from pyproj import CRS, Transformer

plot, out = Path(sys.argv[1]), Path(sys.argv[2])
mode = sys.argv[3] if len(sys.argv) > 3 else "raw"
data = plot.parent.parent
meta = json.loads((data / "plots.json").read_text())
p = next(q for q in meta["plots"] if q["id"] == plot.stem)
out.mkdir(parents=True, exist_ok=True)
t0 = time.time()
tif = [f for f in glob.glob(str(data / "faib" / "**" / "*.tif"), recursive=True) if "bem_chm" in f.lower()][0]
with rasterio.open(tif) as r:
    band = [i + 1 for i, d in enumerate(r.descriptions) if d and d.upper() == "CHM"][0]
    x0, y0, x1, y1 = p["processing"]
    w = from_bounds(x0, y0, x1, y1, r.transform).round_offsets().round_lengths()
    chm = r.read(band, window=w).astype(np.float64)
    tr = r.window_transform(w)
    nod = r.nodata
if nod is not None:
    chm[chm == nod] = np.nan
raw = np.nan_to_num(chm, nan=0.0)
chm = uniform_filter(raw, 3, mode="nearest") if mode == "mean" else raw
peak = (chm == maximum_filter(chm, 3, mode="nearest")) & (chm >= 5)
rr, cc = np.nonzero(peak)
xs, ys = rasterio.transform.xy(tr, rr, cc)
back = Transformer.from_crs(meta["albers"], CRS.from_user_input(meta["laz_crs"]).to_2d(), always_xy=True)
ux, uy = back.transform(np.asarray(xs), np.asarray(ys))
with open(out / "tops.csv", "w", newline="") as f:
    wr = csv.writer(f); wr.writerow(["id", "x", "y", "h"])
    for k, (x, y, h) in enumerate(zip(ux, uy, raw[rr, cc]), 1):
        wr.writerow([k, x, y, round(float(h), 2)])
json.dump({"method_s": time.time() - t0, "tops": int(len(rr)), "chm": Path(tif).name, "mode": mode},
          open(out / "inner.json", "w"))
print("tops", len(rr))
