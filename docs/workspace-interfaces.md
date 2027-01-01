# Workspace interfaces

A tool with workspace interfaces lets the person choose how its controls are arranged (a guided
sidebar, a tabbed ribbon, a dashboard) without the tool becoming two tools. Each interface is an
arrangement of the same commands, the same panels and the same project. Every forestry tool where
a person works on something opens in the **Ribbon**, as road design does, unless they chose another
interface before (visual quality starts in Guided mode on a phone):

| Tool                                                           | Layout file                          | Kit                                                  | Interfaces                                 |
| -------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------- | ------------------------------------------ |
| Block planning (`/dev/forestry/block-planning`)                | `public/block-planning-layouts.json` | `src/pages/block-planning/interface/`                | Guided mode, Ribbon, Guided map, Dashboard |
| Road design (`/dev/forestry/road-design`)                      | `public/workspace-layouts.json`      | `src/pages/dev-forestry-roads/interface/roadKit.tsx` | Ribbon, Guided map, Guided mode, Dashboard |
| Visual quality (`/dev/forestry/visual-quality`)                | `public/visuals-layouts.json`        | `src/pages/dev-forestry/interface/visualsKit.tsx`    | Guided mode, Ribbon                        |
| Legal review (`/dev/forestry/legal-review`)                    | `public/legal-review-layouts.json`   | `src/pages/legal-review/interface/`                  | Guided mode, Ribbon                        |
| Timber volume (`/dev/forestry/timber-volume`)                  | `public/timber-volume-layouts.json`  | `src/pages/dev-forestry-volume/interface/`           | Ribbon, Guided mode                        |
| Cutblock editor and Standards unit builder                     | `public/cutblock-layouts.json`       | `src/pages/dev-cutblock/interface/tool.ts`           | Ribbon, Guided mode                        |
| THLB impact (`/dev/forestry/thlb-impact`)                      | `public/thlb-layouts.json`           | `src/pages/dev-thlb/interface/tool.ts`               | Ribbon, Guided mode                        |
| Fuel types (`/dev/forestry/fuel-types`)                        | `public/fuel-types-layouts.json`     | `src/pages/dev-fuel-types/interface/tool.ts`         | Ribbon, Guided mode                        |
| Watershed ECA (`/dev/forestry/eca`)                            | `public/eca-layouts.json`            | `src/pages/eca/interface/tool.ts`                    | Ribbon, Guided mode                        |
| UNBC campus editor (`/dev/indoor-maps?edit=paths`)             | `public/campus-editor-layouts.json`  | `src/pages/dev-indoor-maps/editor/tool.ts`           | Ribbon, Guided map, Guided mode, Dashboard |
| UNBC photo workplace (`/dev/indoor-maps?view=photos&desk=all`) | `public/photo-desk-layouts.json`     | `src/pages/dev-indoor-maps/photos/desk/tool.ts`      | Ribbon, Guided mode                        |
| UNBC photo matching (`/dev/indoor-maps?view=photo`)            | `public/photo-match-layouts.json`    | `src/pages/dev-indoor-maps/matching/tool.ts`         | Ribbon, Guided mode                        |

The road designer's guide to its own file is
[forestry-road-design/workspace-layouts.md](forestry-road-design/workspace-layouts.md); the
format and the renderers described there are this kit's, so everything it says about sections,
`primary`, `more`, `rows`, the compact ribbon, Find tools, Customize ribbon and the header strip
holds for every tool.

The kit has no keyboard shortcuts of its own. A command's `shortcut` only shows its keys in the
tooltip. The campus editor listens for its keys in `editor/useEditorKeys.ts`, decides what they
mean in `editor/editorKeys.ts` (no DOM), and gives the single letters to the map's own list with
`MapPageKeyBindings`. Its search, checks and selection come from the steps through
`editor/registry.ts`; see [indoor-maps.md](indoor-maps.md#the-campus-editor). The photo workplace has
keys that a person can set (`photos/desk/deskKeys.ts`, `useDeskKeys.ts`, `KeysDialog.tsx`).

## What is shared and what each tool brings

The shared pieces live in `src/components/interfaces/` and name no tool:

- `workspaceKit.tsx`: the `CommandDef` shape, `CommandState`, `resolveCommandIn`, the
  `WorkspaceKit` a tool hands its renderers through `WorkspaceKitProvider`, the default header
  groups and the layout icons.
- `workspaceLayoutSchema.ts`: the layout file's types and its hand-written parser. A tool passes
  its vocabulary: icons, command IDs, widget IDs, its workflow `editors`, its screen `presets` (the
  first is the default) and the named tool lists a section can `collect`. `resolveToolbar`
  expands those lists.
- `layoutCatalog.ts` reads a tool's file and falls back to its built-in layout; `interfacePreference.ts`
  (`interfacePreferences(storage, defaultId)`) decides which interface opens: `?interface=`, then
  the one this browser last used for this tool, then the tool's default.
- `useWorkspaceLayout` (the interface in use, its screen preset per interface, the controls'
  collapse), `useWorkflowPlacement` (which workflow editor shows, and whether it is in the sidebar
  or a ribbon tab's task pane), `useRibbonPreferences` (personal ribbon arrangements).
- The renderers: `CommandButton`, `CommandMenu`, `WorkspaceTools` (ribbon or side guide),
  `WorkspaceHeader` (the two-line header), `InterfaceChooser`, `CustomizeRibbonPane`,
  `RibbonFinder`, `RibbonTaskPane` / `RibbonPaneColumns` / `RibbonPaneHost`.
- `workspaceFrame.ts`: `workspaceFrameProps(active)` puts the interface's panel canvas
  (`panelFrame`) and dock on the workspace root, which carries the `lp-workspace` class the shared
  styles (`workspaceFrame.css`, `interfaces.css`, `workspaceHeader.css`, `panel-corner.css`) read.

A tool brings, in its own folder:

- a command registry: one entry per command (label, icon, optional description, `altLabels`,
  `kind`, `editor`), every icon its own (a test per tool pins it);
- a layout vocabulary and loader (its widgets, editors, presets and collections) and its layout file;
- a `WorkspaceKit`: its `storage` name (browser keys are `pgmaps-<storage>-…`), the registry,
  widget captions, which widgets are ribbon fields, and optionally its brand, lesson anchors,
  help link, header groups and phone header tools;
- in its page: one handler and one `CommandState` per command, one node per widget, and the
  editors' content, portalled into the stable `editorHost` that `useWorkflowPlacement` returns, so
  an editor keeps its state when it moves between the sidebar and a task pane.

Commands that mean the same thing in both tools share an ID (`controls`, `open`, `export`,
`chooseInterface`, `customizeRibbon`, `fullscreen`), so their header group and phone placement
come from the defaults.

## Rules

- Never import one tool from the kit. A tool's names go through its `WorkspaceKit` or its
  vocabulary; `road-design:check-boundary` holds the road designer to it, and the kit must stay
  usable by a tool that is not the road designer.
- Render a registry command only through `CommandButton`, wherever it appears. A page keeps its own
  forms; it does not hand-build a second button for a command the registry has.
- Opening a tool never stops at the chooser, and a link's `?interface=` is rewritten to the
  interface chosen (`storeInterface`), so a reload opens what was chosen.
- An interface only arranges. Switching keeps the project, the run, the selection and the edit
  history; nothing a person made is stored per interface. Screen presets and ribbon arrangements
  are browser preferences, kept per tool and per interface.
- A layout file is fetched network-first (`public/sw.js`) and listed in its tool's offline group
  (`vite.config.ts`, `extras`). An entry that fails validation makes the whole file fall back to
  the tool's built-in layout, with the reason in the console.
- Panels end on one line. The canvas body carries `lp-canvas-body`, and a pane docked beside it takes the same
  8px inset (`ribbonTaskPane.css`); a phone gets one 8px side margin and 8px inside each panel
  (`workspaceFrame.css`). A tool adds no side padding of its own.

## Load a theme from a page link

Copy the link to [Arcer](https://projects.ahmadjalil.com/arcer/). Open **Switch workspace**
in the tool, paste the page address under **Workspace theme** and choose **Load theme**.
The choice applies to every layout of this tool, including the map controls and dialogs.
It follows the site's light or dark mode. Choose **Use site theme** to go back to the colours
in Appearance. Project data, map symbols and the site's own theme stay as they were.

Arcer's [Open Road design](https://pgmaps.ahmadjalil.com/dev/forestry/road-design?interface=ribbon&workspaceTheme=https%3A%2F%2Fprojects.ahmadjalil.com%2Farcer%2F)
link opens Ribbon with the ArcGIS Pro desktop design for this visit. Choose **Keep for this tool**
to remember it. Loading the page address by hand leaves the current layout in place.
The same parameter works alongside `interface` and project parameters in other tools using
`WorkspaceKitProvider`. An address on another host waits for **Load theme** in the chooser
before contacting it.

### How Arcer maps to PGMaps

Arcer's Pages build reads `src/theme/tokens.css`. PGMaps reads the published colour roles and
uses `WorkspaceThemeProvider` and `arcgisPro.css` to apply them to the existing workspace controls.
The source names below are relative to each app's `src/` directory.

| Arcer desktop                                          | PGMaps                                                              | What the user can do                                                                                                  |
| ------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `workspace/ProHeader.tsx`                              | `WorkspaceTools`, `RibbonFinder`                                    | See the project, status and Quick Access commands. Press Alt+Q to search this tool.                                   |
| `workspace/NativeRibbon.tsx`, `workspace/controls.tsx` | `RibbonTabs`, `RibbonStrip`, `CommandButton`, `RibbonGroupSettings` | Switch tabs, run a command, open its settings or minimize the ribbon.                                                 |
| `workspace/Panes.tsx`, `workspace/ContentsSearch.tsx`  | `RoadSummary`, map layers, `RibbonTaskPane`                         | Inspect the active road, turn layers on and off and open settings beside the work area.                               |
| `workspace/DockLayout.tsx`, `workspace/DockTabs.tsx`   | `FullscreenPanel`, panel window controls                            | Switch plan, profile, section and detail views. Resize, detach, maximize and close panels.                            |
| `table/TableWindow.tsx`, `table/Grid.tsx`              | `TableFrame`, `EngineeringTable`                                    | Read a ruled, banded table. Selecting a station highlights the row in cyan and updates the other views.               |
| `ui/Fields.tsx`, `ui/Menu.tsx`, `ui/Dialog.tsx`        | Shared fields, lists, menus and dialog portals                      | Use the same desktop colours for the current workspace's inputs, focus, menus and scrollbars.                         |
| `map/StatusBar.tsx`                                    | `MapScaleBar`, `MapStatusBar`, `PlanLegend`, station bar            | Check the scale, coordinates and station. Open the credits above the information button, including in a narrow panel. |

**Scope.** A tool supplies its own labels, icons, data and commands. The desktop layout is available
on Ribbon. Guided map, Guided mode and Dashboard keep their layouts. A phone or short screen uses
the single-line header and More menu. Site navigation, notifications, map symbols and exports retain
their own styles. Arcer's practice projects, tutorials and add-ins stay in Arcer. The desktop
presentation adds no ArcGIS services or sign-in.

**Other road tools.** Use the same page address in any workspace listed above. A standalone
[Road design build](forestry-road-design/standalone-build.md) also uses the road kit. A new
tool gets the chooser and the theme scope when it uses the shared kit and interface chooser.
Define that tool's commands and layouts as described in [Adding a tool](#adding-a-tool).

### Publish a theme

Serve [a theme file like Arcer's](https://projects.ahmadjalil.com/arcer/theme.json) as
`theme.json` next to the page's `index.html`. A public HTTPS JSON URL also works directly.
Allow cross-origin GET requests from PGMaps. The loader omits credentials and referrers,
follows no redirects and accepts up to 16 KiB. Page links work with or without a trailing
slash. The loader drops query parameters and fragments and reads only JSON.

| Field              | Value                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schema`           | `pgmaps-workspace-theme-v1`                                                                                                                                                                            |
| `name`             | 1–48 characters                                                                                                                                                                                        |
| `style`            | `standard` (default), `desktop` for the font stack and panel surround, or `arcgis-pro` for the full desktop component mapping                                                                          |
| `pro`              | Required only for `arcgis-pro`. The `light` and `dark` objects supply the additional desktop control and attribute table colours in the [Arcer example](../tests/fixtures/arcer-workspace-theme.json). |
| `radius`           | Whole pixels from 4 to 24                                                                                                                                                                              |
| `light` and `dark` | Define `primary`, `accent`, `background`, `card`, `popover`, `secondary`, `muted` and `border` as `#RRGGBB`. The `arcgis-pro` style also needs `text`.                                                 |

When supplied, `text` and `mutedText` must reach 4.5 to 1 contrast on every text surface.
For the desktop style, the loader also checks table rows, selected text and active tabs.

The file can only supply known roles. PGMaps never runs scripts or loads a stylesheet from a
theme link. The shared provider stores the checked colours and link in
`pgmaps-<storage>-workspace-theme-v1` on this browser. A saved theme renders immediately
and refreshes when the workspace opens. If a refresh fails or a new file is invalid,
the last working colours stay in place. The chooser shows the error.

## The header's name, place, status and notice

The header draws a tool's name and what it reports, so a fix made there reaches every tool on the
kit. It has two forms: two lines (a project line over a toolbar strip) from the tablet width up,
and the phone's one icon row below it **and on any short screen** (`ONE_LINE_HEADER_QUERY`,
`(max-width: 767px), (max-height: 480px)`). At 844 × 320, a phone on its side, the site's bar and
the two lines left the road plan 70 px tall. "On a phone" below means the one-line form. Its styles
key to the form the header chose (`[data-one-line]`), never to a width; a tool whose own `heading`
changes with the form reads `useOneLineHeader()`, as the road designer does. A tool's page layout
(a sheet or panes) still follows the width: only the header changes on a short screen.

A tool inside the site passes words, never markup of its own:

- `title` and `back` (the way out, `ForestryBackLink` for the forestry tools) are the heading from
  the tablet width up. On a phone the site's menu floats over the header's start and stands in for
  them, so the title is only announced there (`sr-only`), as the road designer's brand stands in
  for its name. The road designer, whose phone header keeps its brand and road switcher, passes
  `heading` and `crumb` instead.
- `place` is what the tool has open (a plan's unit, an area, a site, a review's title), after a
  chevron. On a phone the tool's name, `place` and a text `status` head the More panel.
- `status` is where the work stands when nothing is being reported (a schedule's year, the
  rating), in the strip's quiet type when it is text.
- `notice` (`WorkspaceNoticeValue`, `WorkspaceNotice.tsx`) is what the workspace reports about
  the last thing it did, with its Undo and close button. From the tablet width up it takes the
  strip's message area; on a phone, where the header's line has no room, it joins the
  application's notification stack (`Notification`), full width along the bottom and above the
  sheet. Pass the same value to `WorkspaceTools`: a top ribbon has no message area, so under one it
  joins the stack too; a side guide and a ribbon carrying the project's header leave it to the
  header. `workspaceNotice({ text, error })` turns a page's notice into one (a text ending in an
  ellipsis is a job under way), and `noticeTestId` names its line and its card alike.

On a phone the header also keeps its own buttons clear of the site's floating menu and search
(`useClearOfSiteToolbar`, which measures the row marked `data-map-mobile-toolbar`): a header that
shares that row had its More button under the site's search. A tool renders the header first in
its interface root, the page's top row, on a phone as on a desktop: never inside a map's content.
A phone sheet opened all the way stops just below the site's row, so a header drawn in the map
under that row was covered by it (visual quality's was, until it took the top row like the rest).

Never hand-build a heading, a notice line or a copy of the notice for the phone in a page: the
phone overlap and the missing phone notices were each fixed once, here, for every tool.

## Adding an interface to a tool

Add an entry to the tool's layout file. A ribbon (`toolbar.dock: "top"`) with `header: "controls"`
takes the header's place; give each workflow editor one tab (`editor`, optionally `editorTitle`,
the task pane's title) and the tab's **All settings** opens that editor in the task pane beside
the views. An entry without a toolbar keeps the editors in the sidebar and draws the two-line
header from `headerTools`. Add a preview picture under `public/interface-previews/` for the
chooser, or the layout's icon stands in.

## Adding a tool

A tool that is a few steps beside a map or a result (the last six in the table) needs no page
shell of its own. It takes the step shell, which does everything in the longer list below:

1. `defineStepTool({ storage, title, file, commands, widgets, steps, workspace, columns, … })`
   (`stepTool.ts`) in `interface/tool.ts`. `sharedCommands` adds the commands every tool has and
   `stepCommand` the one that opens a step, whose ID is the step's.
2. The layout file, with one ribbon tab per step. `settingsOpen: true` on the ribbon opens a tab's
   settings with it from 768 px up, for a tool whose steps are mostly forms; closing them holds
   across the tabs.
3. The page: `<StepToolGate tool={TOOL}>{(opened) => <Page {...opened} />}</StepToolGate>`, and in it
   `useStepWorkspace(TOOL, opened)` and one `<StepWorkspace>` given the steps' content, the views,
   the widgets, each command's state and one `onCommand`. `interlude` replaces the steps while a
   change has to be kept or left first; `offer` holds the plan's block,
   one line under the toolbar (`PlanBlockOffer`).
4. Add the tool to `src/pages/forestryTools.test.ts` and its file to `public/sw.js`. Browser tests
   open a step with `tests/e2e/step-tools.ts`.

A tool with panes, dialogs or an opening flow of its own does it in the page:

1. Write its registry, vocabulary, loader and kit beside the tool (visual quality's four files in
   `src/pages/dev-forestry/interface/` are the smallest example).
2. Load the layouts before the page renders and wrap it in `WorkspaceKitProvider`
   (`ForestryVisualsWorkspace.tsx`).
3. In the page, call `useWorkspaceLayout`, `useRibbonPreferences` and `useWorkflowPlacement`;
   render `WorkspaceHeader` or `WorkspaceTools` from the active layout; give the root
   `lp-workspace` and `workspaceFrameProps(active)`; wrap the views in `RibbonPaneColumns` under a
   `RibbonPaneHost.Provider`; portal the editors into `editorHost` and mount `attachEditor` where
   the sidebar should hold them.
4. Network-first and offline: add the file to `public/sw.js` and to the tool's `offlinePrecache`
   group.

## How the kit came to be shared (20 November 2026)

The ribbon, header and chooser were written for the road designer and imported its registry,
field captions, lesson anchors, brand and storage keys directly. They were made tool-neutral in
two steps: the road's vocabulary moved to `src/pages/dev-forestry-roads/interface/` behind
`ROAD_KIT`, with every browser key (`pgmaps-road-*`) and every lesson anchor unchanged, and
visual quality became the second tool on the kit. The header's and panel frame's styles moved
from the road's `workspace.css` to the kit, keyed on `.lp-workspace` (the road's root carries both
`lp-workspace` and `road-workspace`; the header's class names keep their `road-` prefix because
the road's tests and lessons read them).

What changed in the shared pieces, for anyone extending them:

- `LayoutVocabulary` gained `editors`, `presets` and `collections`; `LayoutGroup` gained
  `editorTitle` (the task pane's title, else "<label> settings").
- `useWorkflowPlacement(layout, investigation, defaultEditor)`; its `selectWorkflow(editor,
{ reveal: false })` changes the tab without opening or closing the pane.
- `useWorkspaceLayout(initial, { defaultPane, storeInterface, legacyPresetKey })`.
- `WorkspaceHeader`'s `roadSwitcher` prop is now `crumb`; `RibbonPaneColumns` takes `viewsLabel`
  for its divider's name.
- `ToolbarPopover` gained an opt-in `caption`, for a popover button placed in a ribbon group.

## Known limits

- **Pop-out panels in visual quality.** Every pane opens in another window or tab, but a moved road
  view rebuilds its map and terrain once (about 1.4 s), cannot move while another engine draws it,
  and is not offered on a phone (`docs/forestry-visual-quality.md`, the panels paragraph).
- **Visual quality's Ribbon on a phone.** The ribbon keeps its tab row and opens a step in a side
  sheet, but the plan map's tool column is taller than the map pane at 390 × 844 and its last
  tools need the pane enlarged. A phone therefore starts in Guided mode, which keeps the sheet.
- **Corner grips in visual quality.** Only the plan map has one. The road view's pane has none: the
  grip's 20 px reserve pushed the road view's bar into its status card at 1280 × 720.
- **Find tools in visual quality** searches the ribbon's commands and every step's sections (each
  step panel is a `data-workflow-editor`); it does not search the road view's own bar or popovers.

## The combined forestry workspace

`WorkspaceMode` (`src/pages/forestry-plan/workspace/`) is the layout route of every `/dev/forestry` page. Off, it adds
nothing. On, for one browser tab, it draws `WorkspaceBar` above the page. A tool joins through
`src/components/forestry/PlanWorkspace.ts`, which knows nothing of the plan's store:

- `useWorkspaceTool({ leave, pick, open })` is what the bar calls. `leave` saves before the bar moves on; it throws to
  hold the person there and returns a sentence to tell them something. `PlanBlockOffer` already does this for a check.
- `automatic` on `PlanBlockOffer` lets the block come in as the tool opens. Set it only where that replaces no one's work.
  Nothing is asked if the person leaves while it is still opening, so the read must stop with the tool.
- `resume` on `PlanBlockOffer` reopens work already started on the block.

One map serves the tools (`WorkspaceMap.tsx`). A tool joins with `shared` on the application's `Map`; outside the
workspace the prop does nothing and the map is the tool's own. The map's element moves into the open tool, whose layers
and controls come and go with it, so every layer must clean up on a live map. `shared={{ ownView: true }}` opens on the
tool's own `bounds` and gives the last view back; `drawsPlan` leaves out the plan's outlines. A tool that frames
something by itself asks `keepsView` (`map-carrier.ts`) first, and a Fit button never does. Roads and Views do not join:
the one has its own plan engine, the other 3D terrain and captures.

The bar reads the saved plan, so it is loaded only when the mode is on and stays out of the offline tools. Keep the
element structure of `WorkspaceMode` the same in both modes, or switching will reopen the tool. A new tab is a row in
`tabs.ts`. `tests/e2e/forestry-workspace.spec.ts` covers the bar, and the other forestry specs run with it off.
