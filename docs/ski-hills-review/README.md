# PGMaps Ski Hills · Fall lines

[Watch the 29-second walkthrough](walkthrough.mp4?raw=true) · [See all 141 sections](sections.csv) · [Read the method](../ski-hills.md#fall-lines) · [Compare eight related projects](../ski-hills.md#the-reference)

This branch includes the [PGMaps feature through 8371e741d](https://github.com/ahzs645/PGMaps/tree/8371e741d7ae36d18f9f7ec6d8fc1b4399e3e54d). The images and recording show the [production build at a6b2170c4](https://github.com/ahzs645/PGMaps/tree/a6b2170c4f1191d2b2406ef58aaf66b22559cd30) in Chromium. The current winter map also has the trail-sign editor from PGMaps and keeps the Layers button accessible on wide maps. The recording highlights the pointer and uses a fixed frame interval to show the motion clearly.

## Try a run

On a winter downhill map, choose **Explore fall lines**. Selecting a run first opens it directly. Try **007** at Revelstoke. Purple ground falls toward the skier’s left, orange falls toward the right, and pale ground has little sideways tilt. Drag along the strip to inspect a cross section, then try **Drop balls** and **Follow run**.

![Revelstoke’s 007 with left and right pull, paths of steepest descent and a strip showing the full section](revelstoke.png)

On bare ground, 48% of the centre line on 007 pulls left and 32% pulls right. The remaining 20% tilts less than 4° across the run. Only one of 105 simulated balls stayed within the estimated run edges for its entire path. Each ball follows gravity for up to 100 metres. A skier can turn, slow down and steer.

## Coverage checked on 30 December 2026

| Hill | Runs | Sections | Ground spacing | Bare-ground paths |
| --- | ---: | ---: | ---: | ---: |
| Hart Ski Hill | 12 | 12 | 2 m | 345 |
| Troll Resort | 38 | 39 | 30 m | 4,675 |
| Revelstoke Mountain Resort | 71 | 90 | 4 m | 10,505 |
| **Total** | **121** | **141** | | **15,525** |

The browser loaded each hill’s static files, went offline, then selected every run and section. The counts of paths staying inside matched the calculations for every section. Chromium and Node also agreed on the model results across 92,805 paths covering bare ground and the available simulated depths. A temporary fourth package with new identifiers worked on all 12 of its runs.

The CSV covers unnamed runs and separate branches. Shape shares apply to a whole run, while centre tilt and ball counts apply to one section. Each PGMaps path opens relative to the site running this version. New registered downhill packages use the same calculations.

## On a phone

**Details** opens the measurements and rankings. In PGMaps Field, **Map options → Explore fall lines** opens the hosted page, which needs a connection to load. The phone layouts and Field handoff were tested in emulation. The browser has a plan view for devices without WebGL.

![Hart Ski Hill on a 390-pixel-wide touch screen](hart.png)

## Limits and sources

About 65% of the total edge length uses assumed widths, marked with dashes. Troll’s 4 m simulation grid interpolates ground measured at 30 m. The snow setting models a cover depth, with a dated resort reading available at some hills. The results describe terrain. Check current closures, local signs and avalanche guidance before skiing.

Inspired by [Brian Busch’s Utah Ski Runs in 3D](https://buschbrian.github.io/projects/utah-ski-runs-3d/). PGMaps computes its own measurements from the selected hill. The [section data](sections.csv) gives the credits and licence links for each hill.

Mapped features © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. Elevations include LiDARBC under the Open Government Licence – British Columbia and Natural Resources Canada HRDEM and MRDEM under the Open Government Licence – Canada. Troll’s canopy data includes Meta and World Resources Institute (WRI), 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
