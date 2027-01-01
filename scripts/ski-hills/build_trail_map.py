#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""Paint a hill's trail map: the whole hill standing up on one page, as a resort's painted map shows it.

    uv run scripts/ski-hills/build_trail_map.py [hill ...] [--summer] [--lines-only]

Run it after build_hills.py, build_forest.py and build_land.py, and after build_summer.py for the summer pages. It draws from their files, Mapterhorn's ground near the
hill and, where there is a ride package, its roads and buildings. No setting is a hill's own: `trail_map/view.py` tries where
to look from and keeps the view that shows the most run, best spread, with the lifts going up the page.

Writes, in `src/pages/dev-ski-hills/data`:
- `<hill>-trail-map.webp` and `<hill>-trail-map-simple.webp`, the page in each style of `trail_map/paint.py`, with no run
  or lift on it, and both again after dark (`-night`) and in the last sun (`-sunset`). Runs that page hides, or crowds too
  closely to tell apart, get a second page from their own best side (`<hill>-trail-map-closer.webp` and its others).
- `<hill>-trail-map.json`, where the runs, lifts, areas and boundary fall on each page. The page draws them, so they stay
  the map's own lines. A line is `xy`, tenths of a pixel at even steps along the ground, and `off`, the point numbers at
  which it goes out of sight and comes back, in turn. `places` is where the named peaks and places in sight stand, and
  `floodlights` where the lamp posts do.

--summer paints the hill with the snow gone and its summer trails in place of the runs, as `<hill>-trail-map-summer…`, the
same files with the same styles in them. Its view is chosen by the ski runs and the trails together.

--lines-only writes the .json alone, for a change to what is drawn over pictures that stay as they are.
"""

import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "trail_map"))

from ground import DATA, ROOT  # noqa: E402
from layout import Page  # noqa: E402
from paint import STYLES, SUMMER, Ground, paint  # noqa: E402

VERSION = 1


def draw(page, base):
    images = {style: f"{base}{('-' + style).replace('-painted', '')}.webp" for style in STYLES}
    if "--lines-only" not in sys.argv:
        ground = Ground(page)
        for style, file in images.items():
            paint(ground, style).save(DATA / file, quality=80, method=6)
    lines, _ = page.lines()
    out = dict(w=page.W, h=page.H, bearing=page.v.b, images=images, **lines, places=page.places())
    lights = page.floodlights()
    return dict(out, floodlights=lights) if lights else out


def build(name):
    began = time.time()
    summer = "--summer" in sys.argv
    base, styles = f"{name}-trail-map" + "-summer" * summer, SUMMER if summer else STYLES
    page = Page(name, summer=summer)
    unclear = page.unclear()
    pictures = [dict(id="hill", **draw(page, base))]
    if unclear:
        closer = Page(name, only=set(unclear), summer=summer)
        detail = draw(closer, f"{base}-closer")
        # The closer angle can hide a short section the whole hill shows. Keep its selection on the whole hill.
        clearer = [run for run in unclear if run in detail["runs"]]
        pictures.append(dict(id="closer", clearer=clearer, **detail))
    colors = {style: dict(sky=st["sky"][0], foot=st["foot"]) for style, st in styles.items()}
    out = dict(version=VERSION, hill=name, osmDate=page.h.whole["osmDate"], colors=colors, pictures=pictures)
    file = DATA / f"{base}.json"
    file.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(
        f"{name}: {len(pictures)} picture(s), {file.stat().st_size / 1024:.0f} KB of lines, {time.time() - began:.0f} s"
    )


if __name__ == "__main__":
    catalogues = (ROOT / "scripts/ski-hills" / file for file in ("hills.json", "nordic.json"))
    for hill in [a for a in sys.argv[1:] if not a.startswith("--")] or [name for file in catalogues for name in json.loads(file.read_text())]:
        build(hill)
