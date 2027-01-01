"""Train a small, independent 5 m U-Net from scratch. No Ladysmith weights or labels.

Method reference https://arxiv.org/abs/1505.04597. Labels are proximity to mapped
roads only. Keep the folds and sampling grid of the tabular comparisons.
"""

import time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F
from terrain import lab, output, read, save, sites
from fit import eval_score


def pair(a, b):
    return nn.Sequential(
        nn.Conv2d(a, b, 3, padding=1),
        nn.GroupNorm(4, b),
        nn.SiLU(),
        nn.Conv2d(b, b, 3, padding=1),
        nn.GroupNorm(4, b),
        nn.SiLU(),
    )


class Small(nn.Module):
    def __init__(self):
        super().__init__()
        self.early = pair(25, 12)
        self.mid = pair(12, 20)
        self.deep = pair(20, 32)
        self.restore = pair(52, 20)
        self.end = nn.Sequential(pair(32, 12), nn.Conv2d(12, 1, 1))

    def forward(self, x):
        a = self.early(x)
        b = self.mid(F.avg_pool2d(a, 2))
        c = self.deep(F.avg_pool2d(b, 2))
        d = self.restore(
            torch.cat((b, F.interpolate(c, size=b.shape[-2:], mode="nearest")), 1)
        )
        return self.end(
            torch.cat((a, F.interpolate(d, size=a.shape[-2:], mode="nearest")), 1)
        )[:, 0]


def learn(fold):
    start = time.perf_counter()
    torch.set_num_threads(1)
    torch.manual_seed(2401)
    rng = np.random.default_rng(2401)
    train = [i for i in sites() if i not in fold]
    samples = []
    for i in train:
        with np.load(lab / "features" / f"{i}.npz") as f:
            samples.append(f["x"][::20])
    norm = np.vstack(samples)
    mean = norm.mean(0)
    std = np.maximum(norm.std(0), 0.0001)

    def data(i):
        with np.load(lab / "features" / f"{i}.npz") as f:
            m = f["mask"]
            y = f["y"]
            x = np.zeros((*m.shape, 27), dtype="f")
            x[m, :25] = np.clip((f["x"] - mean) / std, -5, 5)
            x[m, 25] = y
            x[m, 26] = 1
            return x

    arrays = [data(i) for i in train]
    net = Small().to(memory_format=torch.channels_last)
    opt = torch.optim.AdamW(net.parameters(), lr=0.002)

    def patches():
        batch = []
        while len(batch) < 8:
            a = arrays[rng.integers(len(arrays))]
            r, c = [rng.integers(s - 63) for s in a.shape[:2]]
            p = a[r : r + 64, c : c + 64]
            if p[:, :, 26].mean() < 0.7:
                continue
            if rng.random() < 0.5:
                p = p[::-1]
            batch.append(np.rot90(p, int(rng.integers(4))))
        return torch.from_numpy(np.stack(batch))

    t = time.perf_counter()
    for step in range(160):
        z = patches()
        x = z[:, :, :, :25].permute(0, 3, 1, 2)
        y = z[:, :, :, 25]
        ok = z[:, :, :, 26]
        opt.zero_grad(set_to_none=True)
        loss = (
            F.binary_cross_entropy_with_logits(
                net(x), y, pos_weight=torch.tensor(20.0), reduction="none"
            )
            * ok
        ).sum() / ok.sum()
        loss.backward()
        opt.step()
        if step % 40 == 0:
            print("step", fold[0], step, round(loss.item(), 4), flush=True)
    fit = time.perf_counter() - t
    torch.save(
        dict(
            parameters=net.state_dict(),
            mean=torch.from_numpy(mean),
            std=torch.from_numpy(std),
            exclude=fold,
        ),
        output / f"local-{fold[0]}.pt",
    )
    t = time.perf_counter()
    rows = []
    net.eval()
    with torch.inference_mode():
        for i in fold:
            a = data(i)
            m = a[:, :, 26].astype(bool)
            y = a[m, 25].astype(bool)
            logits = net(torch.from_numpy(a[:, :, :25]).permute(2, 0, 1)[None])[
                0
            ].numpy()
            scores = logits[m]
            assert np.isfinite(scores).all()
            empty = np.zeros(len(y), bool)
            row = dict(i=i, local=eval_score(y, scores, empty, empty))
            with np.load(output / f"net-{i}.npz") as f:
                r, c = np.nonzero(m)
                r = 5 * r + 2 - int(f["top"])
                c = 5 * c + 2 - int(f["left"])
                mask = (r >= 0) & (c >= 0) & (r < 768) & (c < 768)
                row["window_local"] = eval_score(
                    y[mask], scores[mask], empty[mask], empty[mask]
                )
            # No retirement or canopy labels were used in this diagnostic.
            for rec in [row["local"], row["window_local"]]:
                for k in ["retired", "retired_hits", "covered", "covered_hits"]:
                    rec.pop(k)
            rows.append(row)
    save(
        output / f"local-{fold[0]}.json",
        dict(
            fold=fold,
            rows=rows,
            fit=fit,
            predict=time.perf_counter() - t,
            wall=time.perf_counter() - start,
        ),
    )
    print("finished", fold, fit, flush=True)


if __name__ == "__main__":
    folds = [read(p)["ids"] for p in sorted(lab.glob("fold-*.json"))]
    assert sorted(i for f in folds for i in f) == sites()
    with ProcessPoolExecutor(2) as pool:
        list(pool.map(learn, folds))
