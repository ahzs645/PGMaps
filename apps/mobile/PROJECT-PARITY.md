# Checking Field against the mobile website

Start with the same project, chapter, stop and viewport on both clients. A desktop
screenshot misses the mobile website's chapter bar, stacked article, sheet and full-map
modes. Check the behaviour as well as the picture. A project that appears in search can
still have missing interactions, different data or a layer that never draws.

## Where to make a change

| Concern | Shared source | Field integration |
| --- | --- | --- |
| Identity, defaults and ordering | Project package, `src/lib/projectPackages.ts`, `src/lib/projectCollections.ts` | `src/maps/projects.ts`, `src/projects/book.ts` |
| Translated content and stable chapter IDs | `packages/geo-toolkit/src/stories/storyLanguage.ts` | `src/tools/story.ts`, `src/tools/Stories.tsx` |
| Layout options, reading line, swipe direction and transition policy | `src/lib/mapApps/storyNavigation.ts` | `src/projects/reading.ts`, `ChapterReader.tsx`, `components/native/StoryStage.tsx` |
| Chapter cameras, actions, feature styles and highlights | `src/lib/mapApps/projectScene.ts` and toolkit story types | `src/projects/SceneControls.tsx`, `documents.ts`, `projectFrame.ts` |
| Sharing a story at a specific paragraph | `src/lib/mapApps/links.ts`, project scene IDs and document anchor IDs | `src/projects/storyLink.ts`, `src/tools/Stories.tsx` |
| Place labels and tour markers | `storyPlaces`, `storyPin` and `tourMarker` in `src/lib/mapApps/storyNavigation.ts` | `src/projects/StoryPins.tsx` and `components/native/StoryStage.tsx` |
| Saved story layouts and layer availability | Project package, story options and scene layer selectors | `src/projects/archive.ts`, `SceneControls.tsx`, `DownloadedScene.tsx` |
| Map metadata, legends and links | `packages/map-apps/src/catalogue.ts`, `src/lib/mapApps` | `src/maps`, `src/projects/legend.ts` |
| Lab scoring, missing values and ranks | `src/maps/scorebuilder/lib` and the toolkit | `src/projects/model.ts`, `ModelEditor.tsx` and dated inputs |

Paths in the middle column start at the repository root. Field paths start under
`apps/mobile`. Extend the shared model first. Keep gesture recognizers, native sheet
presentation and camera calls in the platform adapters. Follow the [mobile import
rules](../../docs/agent-rules/mobile-app.md) when adding a shared module.

## Layout and feature checks

| Fixture | What to compare on a phone |
| --- | --- |
| `example-prague` | Jump by tab, on-map stop and map marker. Scroll forward and back across a historical pair. Drag the divider, pan, tap Full map, return to Story, open and close tools. Check chapter, active stop, labels and reading position. Check source credit and unavailable imagery separately. |
| `example-sidecar-mixed` | Check the labels above Prince George and Williams Lake in chapter 2. Save both maps in chapter 4. Reopen offline and check the divider and each individual side. |
| `example-docked`, `example-scrolly`, `example-slides` | Compare the selected chapter after scrolling, horizontal navigation and a jump to the last short section. Check the same highlighted feature and legend. |
| `example-comparison`, `example-relationships`, `example-hierarchy` | Follow choices, percentage links and grouped links in the text. Verify the target chapter and the chart in tools agree. |
| `ddcnorth-from-map-to-decision` on the published site | Check the road and reach layers. Choose French in Map tools, then return to English. The chapter and geometry should stay selected as the story text changes. |
| Lab presets and specialist projects | Compare selected area, scores and data dates, change a filter, open a record and return. Test joined data separately from a public recipe link. |

Repeat with larger type, Reduce Motion, VoiceOver, a narrow device, a wide screen,
rotation and interrupted connectivity. Check the current selection after leaving
a full-screen tool. Use the installed client when a rebuild is out of scope.

### Check a second link without closing the reader

On the mobile website open `/projects/example-prague#n-iIeE6e`. Use **Open in
PGMaps Field** from the main menu. In the development client the same destination
is `pgmaps-field-dev://map/projects?project=example-prague&section=n-iIeE6e`.
Check that the selected chapter is visible in the tab strip and that stop three
opens at the 1938 paragraph. Drag the comparison divider and switch to **Map**,
then back to **Story**. The divider and paragraph should stay in place.

Leave the story open and change the section ID to `n-IVQYSN`. The first chapter
should show stop two, Vinohrady, including its image and map. Check again after
the media load. Check that the selected map marker and the second on-map button
show the same number. Expand the map, zoom out to show Old Town and tap its
marker directly. Return to Story and check that marker 1 stays in view above
the Old Town photo. A stale scroll event can otherwise select a different stop.
The browser regression tests are in `tests/e2e/project-story-links.spec.ts`.

## What still needs checking

1. **Carrier coverage**

   Check the discovery file, nonempty catalogue and a real tile
   separately. Sites and national coverage can work while individual providers are
   unavailable. Confirm publication rights, attribution, release and capture dates
   before publishing. See the [coverage guide](../../scripts/carrier-worker/README.md).
2. **Reading and navigation**

   The shared layout policy covers panel, scrolly, slides,
   sidecar and linked documents. Compare on a narrow phone with larger type and
   VoiceOver, then repeat after rotation and on a wide device. Check a direct link
   to a stop outside the first visible tabs, a second link to the same story and a
   return from full map. Include the French translation. Older archives may lack
   the IDs required to share a chapter.
3. **Offline and Labs**

   Saved layers can draw other chapters that reuse them.
   Compare the pre-save availability list with airplane mode on a device.
   Save a linked story with media and check the cover, carousel, captions, video
   and numbered stops. Repeat with text only and check the diagram and captions.
   A data-only comparison keeps its interactive layers on a plain background.
   Streamed historical scans are excluded.
   Check input dates when comparing a Lab to fresh web data. A public recipe link
   cannot reproduce private joined data. Use ranked exports for those results.
4. **Specialist actions**

   The Outdoors stage and filters are shared. An online
   handoff carries the step without private plans or locations. The Forestry
   shortcuts open online tools. Keep full terrain engineering, imagery analysis,
   legal review and unsupported ArcGIS workflows available until each native
   replacement has representative device evidence.

## Reproducible evidence

Run from the repository root with the data submodules available. See the
[Field setup and project guide](README.md#project-maps) for input preparation.

```sh
PGMAPS_PROJECT_REPORT=/tmp/field-projects.json npm --prefix apps/mobile test -- projectParity projectScores projectScenes projectArcgis
PGMAPS_LIVE_MAPS=1 npm --prefix apps/mobile test -- test/liveMaps.test.ts
PGMAPS_LIVE_PROJECT_VIEWS=1 PGMAPS_VIEW_ONLY=example-prague,example-scrolly,example-sidecar-mixed PGMAPS_VIEW_REPORT=/tmp/field-views.jsonl npm --prefix apps/mobile test -- projectParity projectArcgis
npx playwright test tests/e2e/project-story-layouts.spec.ts --grep phone
```

The first command checks the indexed packages and captured scores. The second checks
published map inputs. The third exercises Field's data and layer logic, including
linked maps. A tile template can pass without painting a pixel. The fourth exercises
the website at phone width. Only a device or simulator run tests native gestures.

For a published project that differs from the checkout, add
`PGMAPS_PUBLISHED_PROJECTS=1` to the third command and set `PGMAPS_VIEW_ONLY` to
its slug. This loads the index and package through Field's online reader. The run
fails if any requested slug has no views to test.
