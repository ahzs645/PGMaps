"""Where photos were taken, from the placed photos of the library and the model of the campus (docs/photo-library-server.md, Matching on Colab).

    python match.py <photos.json> <results.json> <folder for the pictures> <seconds>

photos.json has rows of {id, file beside it, inside?, floor?, spot?: {lng, lat}, error?, without?}. A photo with no spot there has the one its phone wrote in it,
if any. `without` names placed photos to do as if they were not there, for a trial. Each photo is held against the placed photos that look most like
it: those near its spot, where it has one, or any on its side of the walls. Their shared points are put on the model, a camera is
worked out from all of them of one floor together, and then drawn and matched again with the model itself. `floor` is the one that was
noted: a few more of its photos are looked at, but the floor that agrees best is the answer. Outdoors the model's own pictures are tried too.
`panoramas` names street panoramas near it, which panoramas.json has the cameras of and the folder `panoramas` the pictures, and `hfov` is the phone's lens: where
these are sent they are held against the photo beside the placed ones.
It runs in the kit's folder: the model, its pictures and the placed photos are there. Started again, it goes on after the
last photo it did, and one that hung or ended the program is not tried twice.
"""

import faulthandler
import json
import os
import sys
import time

import around
import cv2
import find2
import numpy as np
import rm
import torch
from cam import I as MODEL
from cam import cast, eye, mesh, rays
from find2 import CAMS, NG, find, stored, views
from lightglue.utils import rbd
from place import places
from PIL import Image, ImageOps
from rm import by_lg, feats, lgm, refine, seen, solve

LONGEST = 832
"""Seconds one photo may take. The drawing has hung before."""
STUCK = 180
PHOTOS = os.path.dirname(os.path.abspath(sys.argv[1]))
rows, out, pictures, seconds = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3], float(sys.argv[4])
began = time.time()
LOOK = f"/tmp/look-{os.getpid()}.png"
results = json.load(open(out)) if os.path.exists(out) else {}
for one in results.values():
    # The program ended in the middle of it.
    if one.get("fail") == "going on":
        one["fail"] = "did not finish"
records = {one["id"]: one for one in json.load(open("data/kit-records.json"))["photos"]}
refs = [
    records[one] for one in json.load(open("data/kit-refs.json")) if os.path.exists(f"rf/p{one}.jpg") and os.path.exists(f"rf/f{one}.jpg")
]
refs = [one for one in refs if one.get("level") == "outdoors" or str(one.get("level")) in MODEL["parts"]]
stand = np.array([eye(one["camera"]) for one in refs])
within = np.array([one.get("level") != "outdoors" for one in refs])
if not os.path.exists("rf/places.npy") or len(looks := np.load("rf/places.npy")) != len(refs):
    looks = places([f"rf/p{one['id']}.jpg" for one in refs])
    np.save("rf/next.npy", looks)
    os.replace("rf/next.npy", "rf/places.npy")
outside_eyes = np.array([eye(one) for one in CAMS[:NG]])
PANORAMAS = f"{PHOTOS}/panoramas.json"
panoramas = json.load(open(PANORAMAS)) if os.path.exists(PANORAMAS) else {}


def keep():
    json.dump(results, open(out + ".next", "w"), default=float)
    os.replace(out + ".next", out)


def small(image, most=LONGEST):
    by = most / max(image.shape[:2])
    return cv2.resize(image, None, fx=by, fy=by, interpolation=cv2.INTER_AREA) if by < 1 else image


def read(file):
    return cv2.imread(file)[..., ::-1].copy()


def phone_spot(file):
    """Where the phone says it was, if it wrote that in the file."""
    said = Image.open(file).getexif().get_ifd(0x8825)
    try:
        lat, lng = (float(d) + float(m) / 60 + float(s) / 3600 for d, m, s in (said[2], said[4]))
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return None, 0
    spot = {"lng": -lng if said.get(3) == "W" else lng, "lat": -lat if said.get(1) == "S" else lat}
    return (spot if lat or lng else None), float(said.get(31) or 0)


def spread(uv, wide, high):
    """How many matches count, when no part of the picture may count for more than four, and in how many parts there are any."""
    parts = np.unique(np.floor(uv / np.array([wide / 12, high / 9])).astype(int), axis=0, return_counts=True)[1]
    return int(np.minimum(parts, 4).sum()), len(parts)


def likeliest(near, like, floor):
    """The 24 placed photos that look most like it. Of a floor that was noted there are 12 at least, if it has them."""
    order = sorted(near, key=lambda one: -like[one])
    own = [one for one in order if floor and refs[one]["level"] == floor][:12]
    return own + [one for one in order if one not in own][: 24 - len(own)]


def from_photos(image, near, like, floor=None, street=(), lens=None):
    """Cameras from the placed photos that look most like it, by the places on the model that they share: one for each floor
    they are of, the best first. Floors that look alike would otherwise each pull the camera their way. The panoramas of the
    street are outdoors."""
    high, wide = image.shape[:2]
    mine = feats(image, 1300)
    points = mine["keypoints"][0].cpu().numpy()
    shared = []
    for ref in [refs[at] for at in likeliest(near, like, floor)]:
        file = f"rf/f{ref['id']}.jpg"
        theirs = stored("r" + ref["id"], 1300, lambda: small(read(file)))
        found = rbd(lgm(1300)[1]({"image0": mine, "image1": theirs}))
        pairs = found["matches"][found["scores"] > 0.2].cpu().numpy()
        if len(pairs) < 18:
            continue
        there = theirs["image_size"][0].cpu().numpy()
        ahead = rays(ref["camera"], theirs["keypoints"][0].cpu().numpy()[pairs[:, 1]], there)
        far, _ = cast(mesh(ref["level"]), eye(ref["camera"]), ahead)
        good = np.isfinite(far) & (far < 400)
        if good.sum() >= 10:
            shared.append((ref["id"], points[pairs[:, 0]][good], (eye(ref["camera"]) + far[:, None] * ahead)[good], ref["level"]))
    shared.sort(key=lambda one: -len(one[1]))
    round_it = [(name, *around.shared(mine, name, f"{PHOTOS}/panoramas/{name}.jpg", panoramas[name]), "outdoors") for name in street]
    by_level = {level: [one for one in shared if one[3] == level][:12] for level in dict.fromkeys(one[3] for one in shared)}
    if some := [one for one in round_it if len(one[1]) >= 10]:
        by_level["outdoors"] = by_level.get("outdoors", []) + some
    answers = [on_floor(some, level, wide, high, lens) for level, some in by_level.items()]
    return sorted((one for one in answers if one), key=lambda one: -one["score"])


def on_floor(shared, level, wide, high, lens=None):
    if sum(len(one[1]) for one in shared) < 20:
        return None
    uv, places = np.concatenate([one[1] for one in shared]), np.concatenate([one[2] for one in shared])
    whose = np.concatenate([[n] * len(one[1]) for n, one in enumerate(shared)])
    answer = solve(uv, places, (wide, high), thr=0.012, lens=lens)
    if not answer:
        return None
    camera, agrees, _ = answer
    counts = [int((agrees & (whose == n)).sum()) for n in range(len(shared))]
    order = [n for n in np.argsort(counts)[::-1] if counts[n] >= 8]
    if not order:
        return None
    score, parts = spread(uv[agrees], wide, high)
    return {
        "camera": camera, "level": level, "by": "photos", "score": score, "cells": parts,
        "agree": int(agrees.sum()), "share": float(agrees.mean()), "from": [(shared[n][0], counts[n]) for n in order],
    }  # fmt: skip


def match(row):
    photo = os.path.join(PHOTOS, row["file"])
    # Upright, as the camera was held.
    image = np.asarray(ImageOps.exif_transpose(Image.open(photo)).convert("RGB")).copy()
    view = small(image)
    inside = row.get("inside")
    spot, error = (row["spot"], row.get("error") or 0) if row.get("spot") else phone_spot(photo)
    at = eye({**spot, "altitudeMeters": 0})[[0, 2]] if spot else None
    # A phone's own place is worst indoors.
    loose = max(error, 12 if inside is False else 20)
    away = np.linalg.norm(stand[:, [0, 2]] - at, axis=1) if spot else np.zeros(len(refs))
    apart_from = np.isin([one["id"] for one in refs], row.get("without") or [])
    near = np.flatnonzero((within == inside if inside is not None else True) & (away < 45 + loose) & ~apart_from)
    rm.PRIOR = (float(at[0]), float(at[1]), float(loose), None, 1.5) if spot else None
    cv2.imwrite(LOOK, small(image, 640)[..., ::-1])
    like = looks @ places([LOOK])[0]
    # What each floor says, the best first. A second floor that says nearly as much is told of: the two may look alike.
    street = [] if inside else row.get("panoramas") or []
    lens = row.get("hfov") if street else None
    floors = from_photos(view, near, like, row.get("floor"), street, lens) if len(near) or street else []
    photos = floors[0] if floors else None
    tries = []
    if photos:
        again = refine(image, photos["camera"], photos["level"], rounds=3, how=lambda a, b: by_lg(a, b, 1600), lens=lens)
        if again:
            tries.append({**again, "by": "photos, then the model"})
    if not inside and (not tries or tries[0]["score"] < 80):
        only = np.zeros(len(find2.CAMS), bool)
        only[:NG] = np.linalg.norm(outside_eyes[:, [0, 2]] - at, axis=1) < 60 if spot else True
        likely = views(image, 48, only)[0][: int(only.sum())]
        alone = find(image, cand=likely) if len(likely) else None
        if alone:
            tries.append({**alone, "by": "the model"})
    model = max(tries, key=lambda one: one["score"], default=None)
    # The model is the surer witness when it says nearly as much.
    use = model if model and model["score"] >= 0.7 * (photos["score"] if photos else 0) else photos
    if not use:
        return {"fail": "no match", "near": len(near)}
    stands = eye(use["camera"])
    wide = 560
    high = round(wide * image.shape[0] / image.shape[1])
    shown, far = seen(use["camera"], use["level"], wide, high)
    sheet = [cv2.resize(image, (wide, high), interpolation=cv2.INTER_AREA), shown]
    if photos:
        name = photos["from"][0][0]
        # A panorama is shown as the photo would have it, from where it was taken itself.
        best = around.flat(f"{PHOTOS}/panoramas/{name}.jpg", panoramas[name], use["camera"], wide, high) if name in panoramas else read(f"rf/f{name}.jpg")
        sheet.append(cv2.resize(best, (round(best.shape[1] * high / best.shape[0]), high), interpolation=cv2.INTER_AREA))
    cv2.imwrite(f"{pictures}/{row['id']}.jpg", np.hstack(sheet)[..., ::-1], [1, 80])
    said = {name: use.get(name) for name in ("camera", "level", "by", "score", "cells", "agree", "share")}
    # What the two ways say by themselves, and how far apart they are: two that agree are worth more than one high score.
    apart = float(np.linalg.norm(eye(photos["camera"]) - eye(model["camera"]))) if photos and model else None
    # Under the ground the points can agree as well, but there is nothing of the model below.
    under = use["level"] == "outdoors" and not np.isfinite(cast(mesh("outdoors"), stands, np.array([[0.0, -1.0, 0.0]]))[0][0])
    return {
        **said, "under": bool(under), "ahead": float(np.median(np.where(np.isfinite(far), far, 1e3))), "photos": photos and photos["score"], "model": model and model["score"], "apart": apart, "near": len(near),
        "floors": [(one["level"], one["score"]) for one in floors], "from": photos and photos["from"][:5], "panoramas": sum(count for name, count in photos["from"] if name in panoramas) if photos else 0, "off": float(np.hypot(stands[0] - at[0], stands[2] - at[1])) if spot else None,
    }  # fmt: skip


with torch.no_grad():
    for row in rows:
        if row["id"] in results:
            continue
        if time.time() - began > seconds:
            print("out of time", flush=True)
            break
        results[row["id"]] = {"fail": "going on"}
        keep()
        faulthandler.dump_traceback_later(STUCK, exit=True)
        start = time.time()
        try:
            answer = match(row)
        except Exception as error:
            answer = {"fail": repr(error)[:200]}
        faulthandler.cancel_dump_traceback_later()
        results[row["id"]] = {**answer, "secs": round(time.time() - start, 1)}
        keep()
        print(
            row["id"],
            {name: answer.get(name) for name in ("fail", "score", "by", "photos", "model", "apart", "off")},
            results[row["id"]]["secs"],
            flush=True,
        )
print("done", len(results), "of", len(rows), flush=True)
