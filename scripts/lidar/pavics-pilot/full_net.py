"""Score every supported 5 m validation location using tiled 1 m inference."""

import time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import torch
from torch.nn.functional import pad
import rasterio as rio
from terrain import output, lab, read, save, load, sites, route
from transfer import model, channels


@torch.inference_mode()
def batch(ids):
    torch.set_num_threads(2)
    torch.set_num_interop_threads(1)
    net, stats = model()
    skip = read(output / f"net-{sites()[0]}.json")["skip_first"]
    for i in ids:
        path = output / f"full-{i}.json"
        if path.exists():
            continue
        start = time.perf_counter()
        b, c, g, _ = load(i)
        h, w = b.shape
        with np.load(lab / "features" / f"{i}.npz") as f:
            mask = f["mask"]
        acc, _ = route(b)
        t = time.perf_counter()
        z = channels(b, acc, stats)
        halo = 64
        stride = 768
        y = np.full(b.shape, np.nan, "f")
        t1 = time.perf_counter()
        for r in range(0, h, stride):
            for left in range(0, w, stride):
                y2, x2 = min(h, r + stride), min(w, left + stride)
                if not np.isfinite(b[r:y2, left:x2]).any():
                    continue
                top, left = max(0, r - halo), max(0, left - halo)
                tile = z[:, :, top : y2 + halo, left : x2 + halo]
                # Pooling stage alignment remains the same for each tile.
                tile = pad(tile, (0, -tile.shape[3] % 16, 0, -tile.shape[2] % 16))
                data = net(tile.contiguous(memory_format=torch.channels_last), skip)[
                    0, 0
                ].numpy()
                y[r:y2, left:x2] = data[r - top : y2 - top, left - left : x2 - left]
        t2 = time.perf_counter()
        score = y[2::5, 2::5][mask]
        if not np.isfinite(score).all():
            raise ValueError("incomplete prediction coverage")
        np.save(output / f"score-{i}.npy", score)
        # Size experiment only. The byte score is deliberately rounded; rankings
        # always use the original FP32 values. No third-party weights are exported.
        a = np.zeros(b.shape, "u1")
        ok = np.isfinite(b)
        a[ok] = 1 + np.rint(100 / (1 + np.exp(-np.clip(y[ok], -50, 50)))).astype("u1")
        tif = output / f"transfer-{i}.tif"
        with rio.open(
            tif,
            "w",
            driver="GTiff",
            count=1,
            crs="EPSG:3153",
            width=w,
            height=h,
            transform=g,
            dtype="uint8",
            nodata=0,
            tiled=True,
            compress="deflate",
        ) as f:
            f.write(a, 1)
            f.set_band_description(1, "Transfer score x100 plus 1, uncalibrated")
        with rio.open(tif) as f:
            assert np.array_equal(f.read(1), a)
        result = dict(
            i=i,
            n=len(score),
            prep=t - start,
            features=t1 - t,
            inference=t2 - t1,
            wall=time.perf_counter() - start,
            bytes=tif.stat().st_size,
        )
        save(path, result)
        print(i, len(score), round(result["wall"], 1), flush=True)


if __name__ == "__main__":
    t = time.perf_counter()
    workers = 3
    with ProcessPoolExecutor(workers) as pool:
        list(pool.map(batch, [sites()[i::workers] for i in range(workers)]))
    print("wall", time.perf_counter() - t)
