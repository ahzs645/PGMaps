"""Independent U-Net inference using only the tensor data in the Ladysmith checkpoint.

Architecture follows Ronneberger et al. (2015) and tensor dimensions. The ten
terrain inputs approximate the published channels, not the original Whitebox
preprocessing. This is a transfer experiment, not a replication of its scores.
The weights and any third-party source remain outside PGMaps.
"""

import hashlib
import sys
import time
import numpy as np
import torch
from torch import nn
from scipy import ndimage as ndi
from terrain import scratch, sites, output, load, route, save
from affine import Affine
import rasterio as rio


def block(a, b):
    return nn.Sequential(
        nn.Conv2d(a, b, 3, padding=1, bias=False),
        nn.BatchNorm2d(b),
        nn.ReLU(),
        nn.Conv2d(b, b, 3, padding=1, bias=False),
        nn.BatchNorm2d(b),
        nn.ReLU(),
    )


class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.down = nn.ModuleList(
            [
                block(left, r)
                for left, r in [(10, 32), (32, 64), (64, 128), (128, 256), (256, 512)]
            ]
        )
        self.expand = nn.ModuleList(
            [nn.ConvTranspose2d(i, i // 2, 2, 2) for i in (512, 256, 128, 64)]
        )
        self.fuse = nn.ModuleList([block(i, i // 2) for i in (512, 256, 128, 64)])
        self.last = nn.Conv2d(32, 1, 1)

    def forward(self, x, skip_first):
        skips = []
        for layer in self.down[:-1]:
            x = layer(x)
            skips.append(x)
            x = nn.functional.max_pool2d(x, 2)
        x = self.down[-1](x)
        for layer, up, skip in zip(self.fuse, self.expand, reversed(skips)):
            y = up(x)
            x = layer(torch.cat((skip, y) if skip_first else (y, skip), dim=1))
        return self.last(x)


def model():
    file = scratch / "model.pt"
    expected = "5083552c915687f0466098858322e2e4e20dc4e2"
    # Check the public Git blob ID and never allow an unrestricted pickle loader.
    assert (
        hashlib.sha1(
            f"blob {file.stat().st_size}\0".encode() + file.read_bytes()
        ).hexdigest()
        == expected
    )
    state = torch.load(file, map_location="cpu", weights_only=True)
    assert state["feature_names"] == [
        "slope",
        "tpi_5m",
        "tpi_20m",
        "roughness_5m",
        "roughness_20m",
        "curvature_1",
        "curvature_3",
        "curvature_4",
        "curvature_5",
        "flow_accumulation",
    ]
    net = Net()
    mapping = {"head": "last", "bottleneck.net": "down.4"}
    for j in range(4):
        mapping[f"enc{j + 1}.net"] = f"down.{j}"
        mapping[f"up{4 - j}"] = f"expand.{j}"
        mapping[f"dec{4 - j}.net"] = f"fuse.{j}"
    remap = {
        mapping[name.rsplit(".", 2)[0] if ".net." in name else name.split(".")[0]]
        + "."
        + (
            ".".join(name.split(".")[-2:]) if ".net." in name else name.split(".")[-1]
        ): v
        for name, v in state["model"].items()
    }
    net.load_state_dict(remap, strict=True)
    return net.eval().to(memory_format=torch.channels_last), np.array(
        state["feature_stats"], dtype="f"
    )


def channels(b, acc, stats):
    ok = np.isfinite(b)
    if not ok.all():
        b = b[
            tuple(
                ndi.distance_transform_edt(
                    ~ok, return_distances=False, return_indices=True
                )
            )
        ]
    b = b.astype("d")
    y, x = np.gradient(b)
    yy, xy = np.gradient(y)
    xx = np.gradient(x, axis=1)
    p = x * x + y * y
    norm = 1 + p
    v = [np.degrees(np.arctan(np.sqrt(p)))]
    # Relative elevation and local standard deviation of terrain.
    for r in [5, 20]:
        v.append(b - ndi.uniform_filter(b, 2 * r + 1))
    for r in [5, 20]:
        size = 2 * r + 1
        v.append(
            np.sqrt(
                np.maximum(
                    0,
                    ndi.uniform_filter(b * b, size) - ndi.uniform_filter(b, size) ** 2,
                )
            )
        )
    v.extend(
        [
            -(xx * x * x + 2 * xy * x * y + yy * y * y)
            / (np.maximum(p, 1e-10) * norm**1.5),
            -(xx * y * y - 2 * xy * x * y + yy * x * x)
            / (np.maximum(p, 1e-10) * np.sqrt(norm)),
            -((1 + y * y) * xx - 2 * x * y * xy + (1 + x * x) * yy) / (2 * norm**1.5),
            (xx * yy - xy**2) / norm**2,
            np.log1p(acc),
        ]
    )
    z = (np.stack(v, axis=-1).astype("f") - stats[:, 0]) / stats[:, 1]
    z[~ok] = 0
    return torch.from_numpy(z).permute(2, 0, 1).unsqueeze(0)


def decoder_order(net, tile):
    # Resolve concatenation convention without consulting road labels. Compare
    # early decoder activation means to the checkpoint's batch norm statistics.
    diffs = []
    for flag in [False, True]:
        values = []

        def observe(mod, args):
            x = args[0]
            values.append(
                (
                    (x.mean((0, 2, 3)) - mod.running_mean) ** 2
                    / (mod.running_var + mod.eps)
                )
                .mean()
                .item()
            )

        hooks = [m[1].register_forward_pre_hook(observe) for m in net.fuse]
        net(tile, flag)
        for h in hooks:
            h.remove()
        diffs.append(sum(values))
    return bool(np.argmin(diffs)), diffs


@torch.inference_mode()
def main():
    torch.set_num_threads(3)
    torch.set_num_interop_threads(1)
    net, stats = model()
    flag = None
    for i in sites()[: int(sys.argv[1])]:
        t = time.perf_counter()
        b, c, g, _ = load(i)
        # Fixed 768 m window centred on greatest valid coverage among nine
        # candidate centres. Deterministic, independent of road and stream labels.
        h, w = b.shape

        def support(rc):
            r, left = rc
            return np.isfinite(b[r : r + 768, left : left + 768]).sum()

        r, left = max(
            (
                (int((h - 768) * p), int((w - 768) * q))
                for p in (0.5, 0.25, 0.75)
                for q in (0.5, 0.25, 0.75)
            ),
            key=support,
        )
        assert r >= 64 and left >= 64
        a, _ = route(b)
        sl = np.s_[r - 64 : r + 832, left - 64 : left + 832]
        z = channels(b[sl], a[sl], stats)
        if flag is None:
            flag, errors = decoder_order(net, z[:, :, :320, :320])
            print("decoder", flag, errors, flush=True)
        start = time.perf_counter()
        y = net(z, flag)[0, 0, 64:-64, 64:-64].numpy()
        stop = time.perf_counter()
        assert y.shape == (768, 768) and np.isfinite(y).all()
        np.savez_compressed(output / f"net-{i}.npz", logit=y, top=r, left=left)
        prob = np.rint(100 / (1 + np.exp(-np.clip(y, -40, 40)))).astype("uint8") + 1
        prob[~np.isfinite(b[r : r + 768, left : left + 768])] = 0
        with rio.open(
            output / f"ladysmith-{i}.tif",
            "w",
            driver="GTiff",
            dtype="uint8",
            width=768,
            height=768,
            crs="EPSG:3153",
            transform=g * Affine.translation(left, r),
            count=1,
            nodata=0,
            compress="deflate",
        ) as f:
            f.write(prob, 1)
            f.set_band_description(1, "Transfer score x100 plus 1, exploratory only")
        save(
            output / f"net-{i}.json",
            dict(
                area=i,
                top=r,
                left=left,
                valid=support((r, left)),
                skip_first=flag,
                decoder_errors=errors,
                inference=stop - start,
                wall=stop - t,
            ),
        )
        print(
            i,
            round(stop - start, 2),
            round(stop - t, 2),
            int((y > 0).sum()),
            flush=True,
        )


if __name__ == "__main__":
    main()
