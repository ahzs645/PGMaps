"""Where a photo was taken, from the model alone: the pictures of the model that look most like it, matched, then the camera worked out."""

from rm import *
import rm

CAMS = json.load(open("v/cams.json"))
DESC = np.load("v/desc.npy").astype(np.float32)
NG = json.load(open("v/n.json"))
LEV = ["outdoors"] * len(CAMS)
FILES = [f"v/{i:05d}.png" for i in range(len(CAMS))]
NOUT = len(CAMS)


def inside():
    "Adds the pictures from inside each floor."
    global CAMS, DESC, LEV, FILES
    if len(CAMS) > NOUT:
        return
    I = json.load(open("iv/cams.json"))
    CAMS = CAMS + [x["camera"] for x in I]
    LEV = LEV + [x["level"] for x in I]
    FILES = FILES + [f"iv/{i:05d}.jpg" for i in range(len(I))]
    DESC = np.concatenate([DESC, np.load("iv/desc.npy").astype(np.float32)])


def views(im, n=60, only=None):
    from vidx import desc
    from PIL import Image
    import io

    b = io.BytesIO()
    Image.fromarray(im).save(b, "PNG")
    b.seek(0)
    q = desc([b])[0].astype(np.float32)
    s = DESC @ q
    s = s if only is None else np.where(only, s, -9)
    return np.argsort(-s)[:n], s


_F = {}


def stored(name, n, read):
    """The points of a picture that never changes: from the disk when they were worked out before. name says which picture and size."""
    f = f"fs/{n}/{name}.npz"
    if os.path.exists(f):
        try:
            z = np.load(f)
            return {
                "keypoints": torch.from_numpy(z["k"])[None].to(rm.D),
                "descriptors": torch.from_numpy(z["d"].astype(np.float32))[None].to(rm.D),
                "image_size": torch.from_numpy(z["s"]).to(rm.D),
                "keypoint_scores": torch.from_numpy(z["c"])[None].to(rm.D),
            }
        except Exception:
            pass
    q = feats(read(), n)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    t = f"{f}.{os.getpid()}.tmp.npz"
    np.savez(
        t,
        k=q["keypoints"][0].cpu().numpy(),
        d=q["descriptors"][0].cpu().numpy().astype(np.float16),
        s=q["image_size"].cpu().numpy(),
        c=q["keypoint_scores"][0].cpu().numpy(),
    )
    os.replace(t, f)
    return q


def fv(i):
    if i not in _F:
        _F[i] = stored(
            ("v" if i < NOUT else "i") + f"{i if i < NOUT else i - NOUT:05d}", 1000, lambda: cv2.imread(FILES[i])[..., ::-1].copy()
        )
        if len(_F) > 250:
            _F.pop(next(iter(_F)))
    return _F[i]


def coarse(im, cand, keep=4):
    """The model views that share most with the photo, by how many matches fit one camera."""
    from lightglue.utils import rbd

    lg = lgm()[1]
    W = 704
    H = round(W * im.shape[0] / im.shape[1])
    if H > 1000:
        H = 1000
        W = round(H * im.shape[1] / im.shape[0])
    a = cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA)
    R = []
    with torch.no_grad():
        p = feats(a, 1200)
        kp = p["keypoints"][0].cpu().numpy()
        for i in cand:
            q = fv(int(i))
            y = rbd(lg({"image0": p, "image1": q}))
            s = y["scores"] > 0.15
            mm = y["matches"][s].cpu().numpy()
            if len(mm) >= 12:
                R.append((len(mm), int(i), mm, q["keypoints"][0].cpu().numpy()[mm[:, 1]]))
    R.sort(key=lambda r: -r[0])
    O = []
    for n, i, mm, kq in R[:14]:
        m = mesh(LEV[i])
        c = CAMS[i]
        d = rays(c, kq, (640, 480) if i < NOUT else (480, 360))
        t, _ = cast(m, eye(c), d)
        k = np.isfinite(t) & (t < rm.FAR)
        X = eye(c) + t[:, None] * d
        uv = kp[mm[:, 0]]
        if k.sum() < 12:
            continue
        z = solve(uv[k], X[k], (W, H), thr=0.01)
        if not z:
            continue
        cam, kk, r = z
        if abs(cam["roll"]) > 25 or abs(cam["pitch"]) > 55:
            continue
        cc = np.unique(np.floor(uv[k][kk] / np.array([W / 12, H / 9])).astype(int), axis=0, return_counts=True)[1]
        O.append((int(np.minimum(cc, 4).sum()), i, cam))
    O.sort(key=lambda o: -o[0])
    return O[:keep], [(r[0], r[1]) for r in R[:3]]


def find(im, n=60, polish=False, cand=None, say=False, indoor=False):
    t = time.time()
    if indoor:
        inside()
        cand = views(im, n, np.arange(len(CAMS)) >= NOUT)[0]
    c = views(im, n)[0] if cand is None else cand
    O, top = coarse(im, c)
    best = None
    tried = []
    for s, i, cam in O[:3]:
        o = refine(im, cam, LEV[i], rounds=2, how=by_few)
        if o:
            tried.append((o["score"], i))
        if o and (best is None or o["score"] > best["score"]):
            best = o
    if best and best["score"] >= 30:
        b = (
            lenses(
                im,
                best["camera"],
                best["level"],
                grid=[h for h in (18, 22, 28, 36, 44, 52, 60, 68, 78, 90) if 0.6 < h / best["camera"]["hfov"] < 1.6]
                or [best["camera"]["hfov"]],
            )
            if best["agree"] >= 30
            else None
        )
        if b and b["score"] >= best["score"] * 0.9:
            best = b
    if best and best["score"] >= 30:
        b = refine(im, best["camera"], best["level"], how=lambda a, g: by_lg(a, g, 2000), rounds=3)
        if b and b["score"] >= best["score"] * 0.9:
            b["lenses"] = best.get("lenses")
            best = b
    if best and polish:
        b = refine(im, best["camera"], best["level"], how=by_roma, rounds=3)
        if b:
            b["lg"] = best["score"]
            best = b
    if best:
        best.update(start=O[0][0], tried=tried, top=top, secs=round(time.time() - t))
    return best


def off(c, t):
    return float(np.linalg.norm(eye(c) - eye(t))), float(
        np.degrees(np.arccos(np.clip(rot(c["bearing"], c["pitch"], c["roll"])[2] @ rot(t["bearing"], t["pitch"], t["roll"])[2], -1, 1)))
    )
