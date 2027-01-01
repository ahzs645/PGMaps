"""Prepare a private, temporary worker benchmark from a local six-raster package."""

from pathlib import Path
import shutil
import sys

from products import Products, gdal, np


def prepare(folder, out):
    gdal.UseExceptions()
    ds = Products(folder)
    extra = [
        gdal.Open(str(folder / (k + ".tif")))
        for k in ("slope_pct", "hillshade", "slope_class", "chm_class")
    ]
    if any(
        d.GetGeoTransform() != ds.gt or (d.RasterXSize, d.RasterYSize) != ds.shape
        for d in extra
    ):
        raise ValueError("Reference grid mismatch")
    out.mkdir(mode=0o700)
    for script in ("window.mjs", "client.mjs"):
        shutil.copyfile(Path(__file__).with_name(script), out / script)
    (out / "index.html").write_text("""<!doctype html><meta charset="utf-8">
<title>Native window test</title><pre>Checking 128 windows in a local worker…</pre>
<script type="module">
const worker=new Worker("./worker.mjs",{type:"module"})
worker.onmessage=e=>document.querySelector("pre").textContent=JSON.stringify(e.data,null,2)
worker.onerror=e=>document.querySelector("pre").textContent=e.message
</script>""")
    (out / "worker.mjs").write_text("""import {run} from './client.mjs'
postMessage(await run(async i => (await fetch(i+'.bin')).arrayBuffer()))""")
    n = 0
    for y in range(512, ds.shape[1] - 513, 512):
        for x in range(512, ds.shape[0] - 513, 512):
            rect = x, y, 512, 512
            z = ds.bem.ReadAsArray(x - 1, y - 1, 514, 514)
            if np.isfinite(z).sum() < 131072:
                continue
            with (out / f"{n}.bin").open("xb") as f:
                z.astype("<f4", copy=False).tofile(f)
                ds.chm.ReadAsArray(*rect).astype("<f4", copy=False).tofile(f)
                for index, d in enumerate(extra):
                    d.ReadAsArray(*rect).astype(
                        "<f4" if index == 0 else "u1", copy=False
                    ).tofile(f)
            n += 1
            if n == 128:
                return
    raise ValueError("Need 128 qualifying windows")


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
