import json, math, os, numpy as np

# The folder it is run in: the kit, with the model and its pictures.
S = os.getcwd() + "/"
I = json.load(open(S + "model/index.json"))
a0, a1 = np.array(I["at0"]), np.array(I["at1"])
M = (a1 - a0) / 0.001


def rot(b, p, r):
    b, p, r = map(math.radians, (b, p, r))
    f = np.array([math.sin(b) * math.cos(p), math.sin(p), -math.cos(b) * math.cos(p)])
    q = np.array([math.cos(b), 0, math.sin(b)])
    u = np.cross(q, f)
    R = math.cos(r) * q + math.sin(r) * u
    return np.array([R, -np.cross(R, f), f])


def eye(c):
    e = a0 + M * np.array([c["lng"] + 122.8138, c["lat"] - 53.8925])
    return np.array([e[0], c["altitudeMeters"], e[1]])


def back(e, R, hfov):
    x = (np.array([e[0], e[2]]) - a0) / M
    f = R[2]
    b = math.degrees(math.atan2(f[0], -f[2])) % 360
    p = math.degrees(math.asin(np.clip(f[1], -1, 1)))
    q = np.array([math.cos(math.radians(b)), 0, math.sin(math.radians(b))])
    u = np.cross(q, f)
    return dict(
        lng=x[0] - 122.8138,
        lat=x[1] + 53.8925,
        altitudeMeters=float(e[1]),
        bearing=b,
        pitch=p,
        roll=math.degrees(math.atan2(R[0] @ u, R[0] @ q)),
        hfov=hfov,
    )


def rays(c, uv, wh):
    W, H = wh
    fl = W / 2 / math.tan(math.radians(c["hfov"] / 2))
    cx = W / 2 + c.get("shiftX", 0) * W
    cy = H / 2 + c.get("shiftY", 0) * W
    d = np.stack([(uv[:, 0] - cx) / fl, (uv[:, 1] - cy) / fl, np.ones(len(uv))], 1) @ rot(c["bearing"], c["pitch"], c["roll"])
    return d / np.linalg.norm(d, axis=1)[:, None]


_m = {}
MD = "model"


def mesh(level):
    k = {"outdoors": "out"}.get(str(level), str(level))
    if k not in I["parts"]:
        return
    if k not in _m:
        import trimesh, os

        V = []
        C = []
        for i, p in enumerate(I["parts"][k]):
            if p.get("clear") or p.get("months"):
                continue
            v = np.fromfile(S + MD + f"/{k}-{i}.f32", np.float32).reshape(-1, 3)
            c = np.fromfile(S + MD + f"/{k}-{i}.rgb", np.float32).reshape(-1, 3)
            u = S + MD + f"/{k}-{i}.u32"
            if os.path.exists(u):
                t = np.fromfile(u, np.uint32)
                v, c = v[t], c[t]
            V.append(v)
            C.append(c[::3])
        from types import SimpleNamespace
        from embreex import rtcore_scene
        from embreex.mesh_construction import TriangleMesh

        V = np.concatenate(V).astype(np.float32).reshape(-1, 3, 3)
        C = np.concatenate([(x / 255 if len(x) and x.max() > 1.5 else x).astype(np.float32) for x in C])
        n = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]).astype(np.float32)
        n /= np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]
        sc = rtcore_scene.EmbreeScene()
        TriangleMesh(sc, V)
        m = SimpleNamespace(V=V, rgb=C, n=n, look=sc)
        _m[k] = m
        while len(_m) > 6:
            _m.pop(next(iter(_m)))
        import gc

        gc.collect()
    return _m[k]


def cast(m, e, d):
    # distance to the first face, NaN where none
    # Embree never comes back from a ray that is not a number, or from very far off.
    if not (np.isfinite(e).all() and np.isfinite(d).all() and np.abs(e).max() < 1e5):
        return np.full(len(d), np.nan), np.full(len(d), -1, np.int64)
    e = np.asarray(e, float)
    t = m.look.run(np.broadcast_to(e, d.shape).astype(np.float32).copy(), np.asarray(d, np.float32).copy()).astype(np.int64)
    o = np.full(len(d), np.nan)
    k = t >= 0
    tri = m.V[t[k]]
    n = m.n[t[k]]
    den = (n * d[k]).sum(1)
    o[k] = ((tri[:, 0] - e) * n).sum(1) / np.where(abs(den) < 1e-9, np.nan, den)
    return o, t
