"""Photo against pictures of the model: draw the model from a guess, match the two, fit the camera to where the matches are on the model, draw again."""

import sys, json, os, time, numpy as np, cv2, torch, poselib
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Ro
from cam import *

D = os.environ.get("MATCH_DEVICE", "mps")
_M = {}
FAR = 900


def draw(c, level, W, H):
    m = mesh(level)
    u, v = np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5)
    d = rays(c, np.stack([u.ravel(), v.ravel()], 1), (W, H))
    e = eye(c)
    t, k = cast(m, e, d)
    n = m.n[k]
    col = np.clip(m.rgb[k] * (0.5 + 0.5 * np.abs(n @ np.array([0.45, 0.8, 0.4])))[:, None], 0, 1)
    col[k < 0] = (0.8, 0.88, 0.96)
    X = e + t[:, None] * d
    return (col.reshape(H, W, 3) * 255).astype(np.uint8), X.reshape(H, W, 3).astype(np.float32), t.reshape(H, W)


def lgm(n=2000):
    from lightglue import ALIKED, LightGlue

    if "lg" not in _M:
        _M["lg"] = LightGlue(features="aliked", depth_confidence=-1, width_confidence=-1).eval().to(D)
    if n not in _M:
        _M[n] = ALIKED(max_num_keypoints=n, detection_threshold=0.02).eval().to(D)
    return _M[n], _M["lg"]


_P = {}


def feats(x, n):
    with torch.no_grad():
        return lgm(n)[0].extract((torch.from_numpy(x.copy()).permute(2, 0, 1).float() / 255).to(D), resize=None)


def by_lg(a, b, n=2000):
    """The photo's own points are kept: only the drawing changes from round to round."""
    from lightglue.utils import rbd

    _, lg = lgm(n)
    key = (n, a.shape, hash(a[::7, ::7].tobytes()))
    if key not in _P:
        if len(_P) > 8:
            _P.clear()
        _P[key] = feats(a, n)
    with torch.no_grad():
        p, q = _P[key], feats(b, n)
        y = rbd(lg({"image0": p, "image1": q}))
        mm = y["matches"].cpu().numpy()
        s = y["scores"].cpu().numpy()
        return p["keypoints"][0].cpu().numpy()[mm[:, 0]], q["keypoints"][0].cpu().numpy()[mm[:, 1]], s


def by_few(a, b):
    return by_lg(a, b, 1200)


def by_roma(a, b, n=3000):
    from PIL import Image

    if "ro" not in _M:
        from romatch import roma_outdoor

        _M["ro"] = roma_outdoor(
            device=torch.device(D), coarse_res=420, upsample_res=(560, 560), amp_dtype=torch.float32, use_custom_corr=False
        )
    r = _M["ro"]
    with torch.no_grad():
        w, c = r.match(Image.fromarray(a), Image.fromarray(b), device=torch.device(D))
        w, c = w.cpu(), c.cpu()
        m, s = r.sample(w, c, num=n)
        p, q = r.to_pixel_coordinates(m, a.shape[0], a.shape[1], b.shape[0], b.shape[1])
        return p.numpy(), q.numpy(), s.numpy()


# Where a person said the photo was taken: x, z, metres it may be out, height of the eye or None, metres that may be out.
PRIOR = None


def held(x, O):
    if PRIOR is None:
        return np.zeros(0)
    e = O - Ro.from_rotvec(x[:3]).inv().apply(x[3:6])
    a, b, s, y, sy = PRIOR
    o = [(e[0] - a) / s, (e[2] - b) / s]
    if y is not None:
        o.append((e[1] - y) / sy)
    return 4 * np.array(o)


def solve(uv, X, wh, start=None, shift=False, thr=0.006, lens=None):
    W, H = wh
    O = X.mean(0)
    th = W * thr
    best = None
    if start is None:
        for h in (lens,) if lens else (24, 32, 40, 50, 60, 72, 86):
            f = W / 2 / np.tan(np.radians(h / 2))
            pose, inf = poselib.estimate_absolute_pose(
                uv.astype(float),
                (X - O).astype(float),
                dict(model="SIMPLE_PINHOLE", width=W, height=H, params=[f, W / 2, H / 2]),
                dict(max_reproj_error=th * 1.6, max_iterations=4000, min_iterations=400),
                {},
            )
            k = np.array(inf["inliers"], bool)
            if best is None or k.sum() > best[0]:
                best = (k.sum(), f, pose, k)
        if best[0] < 10:
            return
        _, f, pose, k = best
        x = np.r_[Ro.from_matrix(pose.R).as_rotvec(), pose.t, np.log(f), 0, 0]
    else:
        R = rot(start["bearing"], start["pitch"], start["roll"])
        x = np.r_[
            Ro.from_matrix(R).as_rotvec(),
            R @ (O - eye(start)),
            np.log(W / 2 / np.tan(np.radians(start["hfov"] / 2))),
            start.get("shiftX", 0) * 20,
            start.get("shiftY", 0) * 20,
        ]
        k = np.ones(len(X), bool)

    def res(x):
        Y = Ro.from_rotvec(x[:3]).apply(X - O) + x[3:6]
        g = np.exp(x[6])
        z = np.maximum(Y[:, 2], 0.05)
        return np.stack([Y[:, 0] / z * g + W / 2 + x[7] / 20 * W - uv[:, 0], Y[:, 1] / z * g + H / 2 + x[8] / 20 * H - uv[:, 1]], 1), Y[
            :, 2
        ]

    w = 0.4 if shift else 1e-3
    # Every part of the picture counts alike, however many matches it has: the near things tell how far away one stands.
    ij = np.floor(uv / np.array([W / 12, H / 9])).astype(int)
    key = ij[:, 0] * 100 + ij[:, 1]
    lf = np.log(W / 2 / np.tan(np.radians((lens or 54) / 2)))
    lw = 0.002 if lens else 0.8
    for it in range(6):
        cnt = dict(zip(*np.unique(key[k], return_counts=True)))
        q = np.sqrt(np.array([min(1, 4 / cnt[a]) for a in key[k]]))[:, None]
        s = least_squares(lambda y: np.r_[(q * res(y)[0][k]).ravel() / th, (y[6] - lf) / lw, y[7:] / w, held(y, O)], x, loss="soft_l1")
        x = s.x
        r, z = res(x)
        r = np.linalg.norm(r, axis=1)
        k = (r < th) & (z > 0.3)
        if k.sum() < 10:
            return
    R = Ro.from_rotvec(x[:3]).as_matrix()
    c = back(O - R.T @ x[3:6], R, float(np.degrees(2 * np.arctan(W / 2 / np.exp(x[6])))))
    if shift:
        c.update(shiftX=float(x[7] / 20), shiftY=float(x[8] / 20))
    return c, k, r / W


def refine(im, c, level, rounds=4, W=704, how=by_lg, shift=False, say=False, thr=0.006, lens=None):
    H = round(W * im.shape[0] / im.shape[1])
    a = cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA)
    o = None
    for i in range(rounds):
        g, X, t = draw(c, level, W, H)
        p, q, s = how(a, g)
        qi = np.clip(np.round(q).astype(int), 0, [W - 1, H - 1])
        x = X[qi[:, 1], qi[:, 0]]
        k = (s > 0.05) & np.isfinite(x).all(1) & (t[qi[:, 1], qi[:, 0]] < FAR)
        if k.sum() < 15:
            return
        z = solve(p[k], x[k], (W, H), shift=shift, thr=thr, lens=lens)
        if not z:
            return
        n, kk, r = z
        moved = np.linalg.norm(eye(n) - eye(c))
        cc = np.unique(np.floor(p[k][kk] / np.array([W / 12, H / 9])).astype(int), axis=0, return_counts=True)[1]
        cell = len(cc)
        score = int(np.minimum(cc, 4).sum())
        if say:
            print(
                i,
                "matches",
                int(k.sum()),
                "agree",
                int(kk.sum()),
                "cells",
                cell,
                "median %.2f%%" % (np.median(r[kk]) * 100),
                "moved %.1f" % moved,
                {a: round(b, 3) for a, b in n.items() if a not in ("lng", "lat")},
            )
        c = n
        o = dict(
            camera=c,
            level=level,
            n=int(k.sum()),
            agree=int(kk.sum()),
            share=float(kk.mean()),
            cells=cell,
            score=score,
            median=float(np.median(r[kk]) * 100),
            moved=float(moved),
        )
        if moved < 0.05:
            break
    return o


def lenses(im, c, level, grid=(28, 36, 44, 52, 60, 68, 78), rounds=2, say=False, **k):
    """The near-far line: a lens at a time, each followed from the one before, then set free from the best few."""
    from math import tan, radians

    G = sorted(grid, key=lambda h: abs(np.log(tan(radians(h / 2)) / tan(radians(c["hfov"] / 2)))))
    out = []
    quick = {"how": by_few, **k}
    base = refine(im, c, level, rounds=2, **quick) or dict(camera=c)
    done = {}
    mid = min(grid, key=lambda h: abs(h - base["camera"]["hfov"]))
    for side in ([h for h in grid if h >= mid], [h for h in reversed(grid) if h < mid]):
        at = base["camera"]
        for h in side:
            # Step back or forward along the view as the lens changes, so the middle of the scene keeps its size.
            t = draw(at, level, 48, 36)[2]
            d = np.nanmedian(np.where(t < 400, t, np.nan)) if np.isfinite(t).any() else 30
            r = tan(radians(at["hfov"] / 2)) / tan(radians(h / 2))
            e = eye(at) + rot(at["bearing"], at["pitch"], at["roll"])[2] * d * (1 - r)
            g = {**back(e, rot(at["bearing"], at["pitch"], at["roll"]), h)}
            o = refine(im, g, level, rounds=rounds, lens=h, **quick)
            if not o:
                continue
            done[h] = o
            at = o["camera"]
            if say:
                print("  lens", h, "score", o["score"], "cells", o["cells"], "agree", o["agree"], "of", o["n"], "at", np.round(eye(at), 1))
    best = None
    for o in sorted(done.values(), key=lambda o: -o["score"])[:2]:
        f = refine(im, o["camera"], level, rounds=4, **k)
        for z in (f,):
            if z and (best is None or z["score"] > best["score"]):
                best = z
    if best:
        best["lenses"] = {h: o["score"] for h, o in sorted(done.items())}
    return best
