# Painted trail map (prototype)

Draws a ski area's painted trail map from the files the ski hills page already has, with no setting for any one hill.
Nothing on the site uses it yet, and it is not in the hill build.

```sh
python3 scripts/ski-hills/panorama/paint.py troll            # the ground, sky and trees; add `graphic` for the flat style
node scripts/ski-hills/panorama/overlay.mjs troll-painted    # runs, lifts, names, legend and run list
```

The pictures go to `tmp/ski-hills/panorama/`. It needs numpy, Pillow and Playwright's Chromium.

- `view.py` tries bearings, tilts and stretches and keeps the one that shows the most run, best spread, with the lifts
  going up the page. Near ground is tipped up and far ground lies flat, as painters do.
- `paint.py` lights the snow, stands trees where the cover picture has woods, and puts `<hill>-land.bin` behind.
- `overlay.mjs` writes an SVG whose lines carry the run and lift ids.

Still to do: Revelstoke's summit bowls are tangled, lifts are drawn straight, there are no buildings, roads or water, and
the cover's source is not yet in the credit.
