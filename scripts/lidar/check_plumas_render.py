"""Measure the two WebGL views against independent Sentinel-2 dates in display RGB."""

import argparse
import json
import math
import shutil
from io import BytesIO
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
from landscape import brightness_score
from PIL import Image
from playwright.sync_api import sync_playwright
from plumas_views import CENTER, COMPOSITES


def measure(page, url, cache, year):
    # North up, 2.5 m per CSS pixel. The 1920 m square fills 768 px.
    longitude, latitude = CENTER
    zoom = math.log2(40075016.68557849 * math.cos(math.radians(latitude)) / (512 * 2.5))
    flight = 2021 if year == "2022" else 2018
    params = {
        "site": "forest",
        "left": f"{flight}-photo",
        "right": f"{flight}-landscape",
        "leftImage": year,
        "rightImage": year,
        "mode": "split",
        "detail": 0,
        "camera": f"{longitude},{latitude},{zoom},0,0,0",
    }
    page.goto(url.rstrip("/") + "/dev/lidar/change/?" + urlencode(params), wait_until="domcontentloaded")
    page.wait_for_selector('[data-testid="survey-comparison"][data-ready="true"]')
    host = page.get_by_test_id("survey-comparison")
    host.locator("canvas[data-tree-count]").nth(1).wait_for()
    counts = host.locator("canvas").evaluate_all("(nodes)=>nodes.map(n=>Number(n.dataset.treeCount))")
    assert counts[0] == 0 and counts[1] > 0, counts
    box = host.bounding_box()
    assert min(box["width"], box["height"]) >= 768
    clip = {
        axis: round(box[axis] + box[dim] / 2 - 384) for axis, dim in [("x", "width"), ("y", "height")]
    }
    clip.update(width=768, height=768)
    check = np.load(cache / f"check-{year}.npy")
    # Group by pre-fire peak density and report the later scene separately.
    # These are proxies for cover, not land-cover or fire-severity labels.
    with np.load(cache / "surface0.npz") as src:
        trees = src["t"]
        density = np.histogram2d(trees[:, 1], trees[:, 0], bins=np.arange(-900, 901, 300))[0]
    dense = density >= np.median(density)
    groups = np.pad(dense.repeat(30, 0).repeat(30, 1), 6)
    result = {"year": year, "holdout": COMPOSITES[year][1], "trees": counts[1]}
    slider = host.get_by_role("slider")
    # Use the actual comparison control to reveal one full canvas per capture.
    for key, mode, count in zip(["End", "Home"], ["terrain", "with trees"], counts, strict=True):
        slider.press(key)
        hide = page.add_style_tag(
            content='[data-testid="survey-comparison"] * {visibility:hidden!important} [data-testid="survey-comparison"] canvas {visibility:visible!important}'
        )
        rgb = np.asarray(Image.open(BytesIO(page.screenshot(clip=clip))))[:, :, :3]
        hide.evaluate("el=>el.remove()")
        # The builder and reference grids start at the southwest corner.
        averaged = rgb[::-1].reshape(192, 4, 192, 4, 3).mean((1, 3))
        cells, bias, error = brightness_score(averaged, check)
        scores = {"all": [cells, bias, error]}
        for name, mask in [("denser", groups), ("sparser", ~groups)]:
            subset = check.copy()
            subset[:, :, 3] *= mask
            scores[name] = brightness_score(averaged, subset)
        result["terrain" if count == 0 else "stand"] = scores
        print(
            f"{year} vs {COMPOSITES[year][1]} | {mode:10} | {count} trees | {cells} plots | mean signed {bias:+.2f}% | median absolute {error:.2f}%",
            flush=True,
        )
        assert cells > 0 and averaged.std() > 5, "Missing render or reference coverage"

    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:5173")
    parser.add_argument("--cache", type=Path, default=Path(".lidar-work/plumas"))
    parser.add_argument("--output", type=Path, help="Optional JSON report")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
        )
        page = browser.new_page(
            viewport={"width": 1360, "height": 1280}, device_scale_factor=1, service_workers="block"
        )
        page.set_default_timeout(60000)
        results = [measure(page, args.url, args.cache, year) for year in COMPOSITES]
        if args.output:
            args.output.write_text(json.dumps(results, indent=2) + "\n")
        browser.close()
