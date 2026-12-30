"""Photo against pictures of the model: draw the model from a guess, match the two, fit the camera to where the matches are on the model, draw again."""

import sys, json, os, time, numpy as np, cv2, torch, poselib
from scipy.spatial.transform import Rotation as Ro
import gl
from cam import *

D = os.environ.get("MATCH_DEVICE", "mps")
_M = {}
FAR = 900


def seen(c, level, W, H):
    """The model from a camera: the picture, and how far along its ray each pixel's surface is."""
    m = mesh(level)
    e = eye(c)
    if gl.ready() and np.isfinite(e).all():
        return gl.draw(c, e, rot(c["bearing"], c["pitch"], c["roll"]), level, m, W, H)
    u, v = np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5)
    t, k = cast(m, e, rays(c, np.stack([u.ravel(), v.ravel()], 1), (W, H)))
    n = m.n[k]
    col = np.clip(m.rgb[k] * (0.5 + 0.5 * np.abs(n @ np.array([0.45, 0.8, 0.4])))[:, None], 0, 1)
    col[k < 0] = (0.8, 0.88, 0.96)
    return (col.reshape(H, W, 3) * 255).astype(np.uint8), t.reshape(H, W)


def draw(c, level, W, H):
    """The same, with where on the model each pixel is."""
    g, t = seen(c, level, W, H)
    u, v = np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5)
    X = eye(c) + t.reshape(-1, 1) * rays(c, np.stack([u.ravel(), v.ravel()], 1), (W, H))
    return g, X.reshape(H, W, 3).astype(np.float32), t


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


def fit(uv, X, wh, R, t, f, shift, weight, th, lens, w, prior):
    """The camera that puts the places X on the points uv, from one near it: turn, place, lens and shift of the middle, all at once.

    Residuals far out count less (soft L1). The derivatives are written out, which is many times faster than trying each number.
    """
    (W, H), (lf, lw) = wh, lens
    centre = np.array([W / 2, H / 2])
    size = np.array([W, H]) / 20
    n = len(X)

    def look(R, t, f, shift, slopes=False):
        turned = X @ R.T
        Y = turned + t
        z = np.maximum(Y[:, 2], 0.05)
        g = np.exp(f)
        at = Y[:, :2] / z[:, None] * g
        e = [(weight * (at + centre + shift * size - uv) / th).ravel(), [(f - lf) / lw], shift / w]
        if prior is not None:
            x0, z0, off, y0, high = prior
            eye = -R.T @ t
            e.append([4 * (eye[0] - x0) / off, 4 * (eye[2] - z0) / off] + ([] if y0 is None else [4 * (eye[1] - y0) / high]))
        e = np.concatenate(e)
        if not slopes:
            return e
        J = np.zeros((len(e), 9))
        ahead = np.zeros((n, 2, 3))
        ahead[:, 0, 0] = ahead[:, 1, 1] = g / z
        ahead[:, :, 2] = np.where(Y[:, 2:] > 0.05, -at / z[:, None], 0)
        # Turning by a little v moves each place by v x (where it is, turned).
        x, y, d = turned.T
        cross = np.zeros((n, 3, 3))
        cross[:, 0, 1], cross[:, 0, 2], cross[:, 1, 0], cross[:, 1, 2], cross[:, 2, 0], cross[:, 2, 1] = d, -y, -d, x, y, -x
        scale = (weight / th)[:, :, None]
        J[: 2 * n, :3] = (scale * (ahead @ cross)).reshape(-1, 3)
        J[: 2 * n, 3:6] = (scale * ahead).reshape(-1, 3)
        J[: 2 * n, 6] = (weight / th * at).ravel()
        J[: 2 * n : 2, 7] = (weight / th)[:, 0] * size[0]
        J[1 : 2 * n : 2, 8] = (weight / th)[:, 0] * size[1]
        J[2 * n, 6] = 1 / lw
        J[2 * n + 1, 7] = J[2 * n + 2, 8] = 1 / w
        if prior is not None:
            # The eye is at -R't, and R't turns the other way.
            a, b, c = t
            by_turn = R.T @ np.array([[0, c, -b], [-c, 0, a], [b, -a, 0]])
            rows = [(0, off), (2, off)] + ([] if y0 is None else [(1, high)])
            for i, (axis, much) in enumerate(rows):
                J[2 * n + 3 + i, :3] = 4 * by_turn[axis] / much
                J[2 * n + 3 + i, 3:6] = -4 * R.T[axis] / much
        return e, J

    def cost(e):
        return 2 * np.sum(np.sqrt(1 + e * e) - 1)

    damp = 1e-4
    e, J = look(R, t, f, shift, True)
    now = cost(e)
    for _ in range(40):
        inner = 1 / np.sqrt(1 + e * e)
        A = J.T @ (J * inner[:, None])
        b = J.T @ (e * inner)
        better = False
        while damp < 1e8:
            step = -np.linalg.solve(A + np.diag(damp * np.diag(A) + 1e-12), b)
            turn = Ro.from_rotvec(step[:3]).as_matrix() @ R
            next_one = turn, t + step[3:6], f + step[6], shift + step[7:]
            new = cost(look(*next_one))
            if new < now:
                better = True
                break
            damp *= 8
        if not better:
            break
        small = now - new < 1e-7 * now
        R, t, f, shift = next_one
        now = new
        if small:
            break
        damp = max(damp / 8, 1e-9)
        e, J = look(R, t, f, shift, True)
    return R, t, f, shift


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
        R, t, f, middle = np.array(pose.R), np.array(pose.t), np.log(f), np.zeros(2)
    else:
        R = rot(start["bearing"], start["pitch"], start["roll"])
        t = R @ (O - eye(start))
        f = np.log(W / 2 / np.tan(np.radians(start["hfov"] / 2)))
        middle = np.array([start.get("shiftX", 0) * 20, start.get("shiftY", 0) * 20])
        k = np.ones(len(X), bool)

    w = 0.4 if shift else 1e-3
    # Every part of the picture counts alike, however many matches it has: the near things tell how far away one stands.
    ij = np.floor(uv / np.array([W / 12, H / 9])).astype(int)
    key = ij[:, 0] * 100 + ij[:, 1]
    lf = np.log(W / 2 / np.tan(np.radians((lens or 54) / 2)))
    lw = 0.002 if lens else 0.8
    # The places are taken from their middle, and so is where a person said it was.
    prior = PRIOR and (PRIOR[0] - O[0], PRIOR[1] - O[2], PRIOR[2], PRIOR[3] if PRIOR[3] is None else PRIOR[3] - O[1], PRIOR[4])
    for it in range(6):
        cnt = dict(zip(*np.unique(key[k], return_counts=True)))
        q = np.sqrt(np.array([min(1, 4 / cnt[a]) for a in key[k]]))[:, None]
        R, t, f, middle = fit(uv[k], X[k] - O, wh, R, t, f, middle, q, th, (lf, lw), w, prior)
        Y = (X - O) @ R.T + t
        z = Y[:, 2]
        r = Y[:, :2] / np.maximum(z, 0.05)[:, None] * np.exp(f) + np.array([W, H]) * (0.5 + middle / 20) - uv
        r = np.linalg.norm(r, axis=1)
        k = (r < th) & (z > 0.3)
        if k.sum() < 10:
            return
    c = back(O - R.T @ t, R, float(np.degrees(2 * np.arctan(W / 2 / np.exp(f)))))
    if shift:
        c.update(shiftX=float(middle[0] / 20), shiftY=float(middle[1] / 20))
    return c, k, r / W


def refine(im, c, level, rounds=4, W=704, how=by_lg, shift=False, say=False, thr=0.006, lens=None):
    H = round(W * im.shape[0] / im.shape[1])
    a = cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA)
    o = None
    for i in range(rounds):
        g, t = seen(c, level, W, H)
        p, q, s = how(a, g)
        qi = np.clip(np.round(q).astype(int), 0, [W - 1, H - 1])
        x = eye(c) + t[qi[:, 1], qi[:, 0]][:, None] * rays(c, qi + 0.5, (W, H))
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
            t = seen(at, level, 48, 36)[1]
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
