# Prince George performance and QA

## Results inside PGMaps

Two sessions of three passes each used the production PGMaps Vite build at
`/projects/prince-george-census`. Playwright drove Chromium 154.0.8037.57
headlessly on a Linux host with a four-CPU quota. The table gives the
median and range across all six passes. Frame rates are rounded.

| Gesture | Viewport and maps | Median fps | Range in fps | Median p95 frame time |
| --- | --- | ---: | ---: | ---: |
| Mouse tracking | 1440 × 900, 16 maps, 1× pixel ratio | 40.0 | 21.9–54.0 | 33.4 ms |
| Dragging the map | 1440 × 900, 16 maps, 1× pixel ratio | 42.9 | 24.7–52.0 | 33.4 ms |
| Emulated touch tracking | 390 × 844, 4 maps, 2× pixel ratio | 58.6 | 56.0–60.0 | 16.8 ms |

These are animation-frame callbacks during interaction. They measure browser
scheduling and rendering work. They cannot predict a particular handset's
frame rate or measure input-to-screen latency. The first desktop session
had several long stalls, including one gap of 1.43 seconds during a pan.
The longest pan interval in the second session was 267 ms. The cause of
the variation is unconfirmed. Longer drags can cross the buffered extent
and force a redraw. Use the grid menu to reduce the number of maps drawn
at once while keeping all 16 selections.

All twelve mouse and touch tracking passes had zero canvas pixel-buffer rewrites. In each
pass the visible markers used identical transforms. Browser checks covered
pin and release, keyboard input, two-finger zoom, page continuity, expand
and restore, place jumps, dataset selection, search, filters, cancellation,
the 1–16 limit and reload. Additional viewport checks used 320 × 568,
844 × 390, 768 × 1024, 1024 × 640, 1280 × 720 and 1920 × 1080.
A separate catalog walkthrough covered desktop and touch, adding a map
from an empty grid cell, returning to Projects, stale bookmarks and retry
after invalid map data.

## How to reproduce

Build and serve PGMaps with the Prince George snapshot. From the standalone
directory run `npm ci`, `npm run build` and the following command, adjusting
the URL for your local server.

```sh
ATLAS_RUNS=3 ATLAS_URL=http://127.0.0.1:4173/projects/prince-george-census npm run test:browser
```

Run twice and take the median of the six passes for each statistic. To test the
offline web build over a loopback HTTP server, omit the URL variable. The
harness logs standalone HTML size even when testing the PGMaps host. It
sends a changing position for 2.5 seconds, using a browser-emulated touch
contact for touch tracking. It also drags across 55% of a panel and back in
140 mouse steps.

## Rendering cost

The data snapshot is 91,506 bytes compressed. The standalone HTML is
665,871 bytes or 248,251 bytes gzipped. The PGMaps route loads the comparison
component on demand. Its own chunk is about 40 kB gzipped, excluding shared
dependencies. The first render fits up to 16 panels when the available
content box is at least 860 × 530 logical pixels. Phones
normally mount four at a time. Offscreen pages share state without keeping
extra drawing surfaces alive.

There is one camera, one area lookup for the current pointer and one update
per animation frame. The sidebar subscribes to area changes separately
from the project layout. The web renderer caches the polygon spans, roads,
labels and boundaries for all panels. A 26% buffer on each edge accommodates
small camera movements. The renderer prepares new artwork near an edge or
after 140 ms at rest. The native renderer batches same-colour areas into
SVG paths.

## Native status

Expo SDK 55 exported both production Hermes bundles. The Android bundle was
2,970,198 bytes and the iOS bundle was 2,958,581 bytes. Both contained the
Prince George snapshot and native SVG paths. The browser canvas renderer
and Atlanta snapshot were absent. These are JavaScript exports. No signed
device build or physical device timing was performed.

For device profiling, run the same scrolling, tracing and pinch sequence
in a release build. Capture frame intervals and memory with Android Studio
or Xcode Instruments. Include a sustained pan across multiple buffer edges,
a rotation, a picker change and a return from single-map focus.
